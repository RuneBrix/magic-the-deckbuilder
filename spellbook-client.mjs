import { Readable } from 'node:stream';

const EXPORT_URL = 'https://json.commanderspellbook.com/variants.json.gz';
const ORACLE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const HOUR = 3_600_000;
const MAX_DECK_IDENTITIES = 1000;
const EARLY_RECIPES = new Map([
  ['4131-4684', ''], // Basalt Monolith + Mesmeric Orb
  ['129-4131', ''], // Kinnan, Bonder Prodigy + Basalt Monolith
  ['978-4762', 'Devoted Druid does not have summoning sickness.'],
]);

export function parseComboDeck(payload) {
  const cards = payload?.cards;
  if (!Array.isArray(cards) || cards.length < 1 || cards.length > MAX_DECK_IDENTITIES) return null;
  const deck = new Map();
  for (const row of cards) {
    if (!Array.isArray(row) || row.length !== 3) return null;
    const [id, quantity, commanders] = row;
    if (typeof id !== 'string' || !ORACLE_ID.test(id) || deck.has(id.toLowerCase()) ||
        !Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(commanders) || commanders < 0 || commanders > quantity) return null;
    deck.set(id.toLowerCase(), { quantity, commanders });
  }
  return deck;
}

function compactCombo(variant) {
  const { id, uses, requires, produces, manaNeeded, manaValueNeeded, bracketTag, notablePrerequisites, easyPrerequisites } = variant;
  if (!Array.isArray(uses) || !Array.isArray(requires) || !Array.isArray(produces)) throw Error('Invalid Spellbook variant.');
  const effects = produces.map(result => result.feature?.name);
  if (!effects.some(name => /^infinite\b/i.test(name ?? '')) || variant.spoiler || !uses.length) return null;
  if (typeof id !== 'string' || !/^[\d-]+$/.test(id)) throw Error('Invalid Spellbook variant ID.');
  const cards = uses.map(({ card, quantity, mustBeCommander, zoneLocations, battlefieldCardState, exileCardState, graveyardCardState, libraryCardState }) => ({
    oracle: card?.oracleId?.toLowerCase(), name: card?.name, quantity, commander: mustBeCommander,
    zones: zoneLocations ?? [], state: [battlefieldCardState, exileCardState, graveyardCardState, libraryCardState].filter(Boolean).join(' '),
  }));
  if (cards.some(card => !ORACLE_ID.test(card.oracle ?? '') || !card.name || !Number.isSafeInteger(card.quantity) || card.quantity < 1)) return null;
  const templates = requires.map(({ template, quantity }) => ({ name: template?.name ?? 'Additional card', quantity }));
  if (templates.some(template => !Number.isSafeInteger(template.quantity) || template.quantity < 1)) throw Error('Invalid Spellbook requirement.');
  const cardCount = [...cards, ...templates].reduce((total, card) => total + card.quantity, 0);
  let timing = 'unknown';
  // These reviewed lines anchor the timing labels. Other recipes need deck context
  // or stronger evidence than a Spellbook bracket tag or a cost estimate alone.
  if (cardCount === 2 && !templates.length) {
    if (EARLY_RECIPES.has(id) && manaValueNeeded === 0 && notablePrerequisites === EARLY_RECIPES.get(id)) timing = 'early';
    if (id === '953-3096' && manaValueNeeded === 12 && bracketTag === 'C' && !notablePrerequisites) timing = 'late';
  }
  return { id, cards, templates, cardCount, timing, manaNeeded, notablePrerequisites, easyPrerequisites, effects: effects.filter(Boolean) };
}

// The documented gzip export writes timestamp/version, then variants, then aliases.
// Parse one variant at a time to avoid holding hundreds of MB of JSON in memory.
async function readExport(chunks) {
  let header = '', variant = '', tail = '', timestamp, phase = 'header', depth = 0;
  let inString = false, escaped = false, separator = '', variantCount = 0, size = 0;
  const index = new Map();
  for await (let chunk of chunks) {
    size += chunk.length;
    if (size > 1_200_000_000) throw Error('Spellbook export exceeded its size limit.');
    if (phase === 'header') {
      header += chunk;
      const start = /,\s*"variants"\s*:\s*\[/.exec(header);
      if (!start) {
        if (header.length > 4096) throw Error('Invalid Spellbook export header.');
        continue;
      }
      timestamp = JSON.parse(header.slice(0, start.index) + '}').timestamp;
      if (!Number.isFinite(Date.parse(timestamp))) throw Error('Invalid Spellbook export date.');
      chunk = header.slice(start.index + start[0].length);
      header = '';
      phase = 'variants';
    }
    if (phase === 'variants') {
      let start = depth ? 0 : -1;
      for (let i = 0; i < chunk.length; i++) {
        const c = chunk[i];
        if (!depth) {
          if (/\s/.test(c)) continue;
          if (c === ',' && separator === 'end') { separator = 'next'; continue; }
          if (c === ']' && separator !== 'next') { tail = chunk.slice(i + 1); phase = 'tail'; break; }
          if (c !== '{' || separator === 'end') throw Error('Invalid Spellbook variants array.');
          depth = 1;
          start = i;
        } else if (inString) {
          if (escaped) escaped = false;
          else if (c === '\\') escaped = true;
          else if (c === '"') inString = false;
        } else if (c === '"') inString = true;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) {
          const combo = compactCombo(JSON.parse(variant + chunk.slice(start, i + 1)));
          variantCount++;
          if (combo) {
            const first = combo.cards[0].oracle;
            if (!index.has(first)) index.set(first, []);
            index.get(first).push(combo);
          }
          variant = '';
          separator = 'end';
        }
      }
      if (depth) {
        variant += chunk.slice(start);
        if (variant.length > 1_000_000) throw Error('Spellbook variant exceeded its size limit.');
      }
    } else tail += chunk;
    if (tail.length > 16_000_000) throw Error('Spellbook aliases exceeded their size limit.');
  }
  if (phase !== 'tail' || !variantCount || !Array.isArray(JSON.parse(tail.replace(/^\s*,/, '{')).aliases)) throw Error('Incomplete Spellbook export.');
  return { timestamp, index };
}

export function createSpellbookClient({ request = globalThis.fetch, now = Date.now } = {}) {
  let cached, pending, refreshAt = 0;
  return async function findCombos(deck) {
    if (!pending && now() >= refreshAt) {
      pending = (async () => {
        try {
          const response = await request(EXPORT_URL, {
            headers: { 'User-Agent': 'Arcana Deckbuilder', Accept: 'application/json' },
            redirect: 'error', signal: AbortSignal.timeout(60_000),
          });
          if (!response.ok) {
            await response.body?.cancel();
            throw Error('Could not download the Spellbook export.');
          }
          cached = await readExport(Readable.fromWeb(response.body).setEncoding('utf8'));
          refreshAt = now() + 6 * HOUR;
        } catch (error) {
          console.warn('Commander Spellbook export:', error.message);
          refreshAt = now() + 60_000;
        }
      })().finally(() => { pending = null; });
    }
    if (pending) await pending;
    if (!cached) throw Object.assign(Error('Commander Spellbook data is unavailable. Try again in a minute.'), { status: 503 });

    const matches = [];
    for (const oracle of deck.keys()) {
      for (const combo of cached.index.get(oracle) ?? []) {
        if (combo.cards.every(card => {
          const entry = deck.get(card.oracle);
          return entry && (card.commander ? entry.commanders : entry.quantity) >= card.quantity;
        })) matches.push(combo);
      }
    }
    matches.sort((a, b) => a.cardCount - b.cardCount || Number(b.timing === 'early') - Number(a.timing === 'early') || a.id.localeCompare(b.id));
    const twoCard = matches.filter(match => match.cardCount === 2);
    return {
      timestamp: cached.timestamp, total: matches.length, matches: matches.slice(0, 50),
      early: twoCard.some(match => match.timing === 'early'),
      uncertain: twoCard.some(match => match.timing === 'unknown'),
    };
  };
}
