import { BRACKETS, cardTypes as typesFor, isBasicLand, parseEuroQuote, rulesIdentity, zoneFor } from './core.js';
import { esc, money } from './view-utils.js';

const cardTypes = ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Instant', 'Kindred', 'Land', 'Planeswalker', 'Sorcery'];
const compareText = (a, b) => a.localeCompare(b, 'en') || (a < b ? -1 : Number(a > b));
const canonical = name => name.trim().normalize('NFC').toLowerCase();
const commanderKey = names => JSON.stringify(names.map(canonical).sort());
const isText = value => typeof value === 'string' && value.trim() !== '';
const isTextList = value => Array.isArray(value) && value.every(isText);
const isCents = value => value === null || (Number.isSafeInteger(value) && value >= 0);
const isDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function recommendationCommander(deck) {
  if (deck.format !== 'commander') return { message: 'Recommendations are available for Commander decks.' };
  const names = [...new Set(deck.cards.filter(entry => zoneFor(entry) === 'command').map(entry => entry.card.name))];
  if (!names.length) return { message: 'Choose a commander to see card usage.' };
  if (names.length > 2) return { message: 'Recommendations support one commander or a commander pair.' };
  return { names, key: commanderKey(names) };
}

export function parseRecommendationSnapshot(raw) {
  const { version, source, asOf, expiresOn, cards, decks } = JSON.parse(raw) ?? {};
  if (version !== 1 || !isText(source) || !isDay(asOf) || !isDay(expiresOn) || asOf > expiresOn ||
      !cards || typeof cards !== 'object' || Array.isArray(cards) || !Array.isArray(decks)) {
    throw new Error('Invalid recommendation snapshot header.');
  }
  const catalog = new Map();
  for (const [name, card] of Object.entries(cards)) {
    const key = canonical(name);
    if (!key || catalog.has(key) || !card || !isTextList(card.types) || !card.types.length ||
        !card.types.every(type => cardTypes.includes(type)) || !isCents(card.priceUsdCents) || !isDay(card.availableOn)) {
      throw new Error('Invalid card in recommendation snapshot.');
    }
    const { types, priceUsdCents, availableOn } = card;
    catalog.set(key, { name, types, priceUsdCents, availableOn });
  }
  const identifiers = new Set();
  const cohorts = new Map();
  for (const deck of decks) {
    if (!deck || !isText(deck.id) || identifiers.has(deck.id) || !isTextList(deck.commanders) ||
        deck.commanders.length < 1 || deck.commanders.length > 2 ||
        new Set(deck.commanders.map(canonical)).size !== deck.commanders.length ||
        (deck.bracket !== null && (!Number.isInteger(deck.bracket) || !Object.hasOwn(BRACKETS, deck.bracket))) ||
        !isCents(deck.priceUsdCents) || !isTextList(deck.tags) || !isTextList(deck.cards) ||
        !isDay(deck.updatedOn) || deck.updatedOn > asOf) {
      throw new Error('Invalid deck in recommendation snapshot.');
    }
    identifiers.add(deck.id);
    const key = commanderKey(deck.commanders);
    const commanders = new Set(deck.commanders.map(canonical));
    const included = [...new Set(deck.cards.map(canonical))].filter(name => !commanders.has(name));
    if (included.some(name => !catalog.has(name) || catalog.get(name).availableOn > deck.updatedOn)) {
      throw new Error('A recommendation deck includes a card with missing or inconsistent metadata.');
    }
    if (!cohorts.has(key)) cohorts.set(key, []);
    const { updatedOn, bracket, priceUsdCents } = deck;
    cohorts.get(key).push({ updatedOn, bracket, priceUsdCents, tags: [...new Set(deck.tags.map(tag => tag.trim()))], cards: included });
  }
  return { source: source.trim(), asOf, expiresOn, catalog, cohorts };
}

function eligibleDecks(dates, firstAvailable) {
  let low = 0, high = dates.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (dates[middle] < firstAvailable) low = middle + 1;
    else high = middle;
  }
  return dates.length - low;
}

export function rankRecommendations(snapshot, commander, { bracket = '', budget = '', tag = '', type = '' } = {}) {
  const matching = snapshot.cohorts.get(commander) ?? [];
  const tags = new Map(matching.flatMap(deck => deck.tags.map(name => [name, 0])));
  const counts = new Map();
  const dates = [];
  for (const deck of matching) {
    if (bracket && deck.bracket !== Number(bracket)) continue;
    if (budget && (deck.priceUsdCents === null || deck.priceUsdCents > Number(budget))) continue;
    for (const name of deck.tags) tags.set(name, tags.get(name) + 1);
    if (tag && !deck.tags.includes(tag)) continue;
    dates.push(deck.updatedOn);
    for (const name of deck.cards) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  dates.sort();
  const cards = [...counts].map(([key, count]) => {
    const card = snapshot.catalog.get(key);
    const eligible = eligibleDecks(dates, card.availableOn);
    return { ...card, count, eligible, inclusion: count / eligible };
  });
  cards.sort((a, b) => b.inclusion - a.inclusion || b.count - a.count || compareText(a.name, b.name));
  return {
    matches: matching.length,
    total: dates.length,
    tags: [...tags].sort(([a], [b]) => compareText(a, b)),
    cards: cards.map((card, index) => ({ ...card, rank: index + 1 })).filter(card => !type || card.types.includes(type)),
  };
}

const integer = new Intl.NumberFormat('en');
const percentage = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 });
function filterSelect(key, label, options, value) {
  return `<label>${label}<select id="recommendation-${key}">${options.map(([id, name]) =>
    `<option value="${esc(id)}"${id === value ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`;
}

const typeSelect = value => filterSelect('type', 'Card type', [['', 'Top cards'], ...cardTypes.map(name => [name, name])], value);

export function recommendationsPanel(deck, snapshot, filters, status, { source = 'snapshot', live = {} } = {}) {
  const commander = recommendationCommander(deck);
  if (!commander.key) return `<p class="hint">${commander.message}</p>`;
  const sourceSelect = filterSelect('source', 'Source', [['live', 'Live recommendations'], ['snapshot', 'Usage snapshot']], source);
  return `<section class="recommendations"><h2>${esc(commander.names.join(' + '))}</h2>
    <div class="editor-controls recommendations-source">${sourceSelect}</div>
    ${source === 'live' ? liveRecommendations(deck, live, filters) : snapshotRecommendations(commander.key, snapshot, filters, status)}</section>`;
}

function liveRecommendations(deck, live, filters) {
  const source = `<p class="hint">Ranked for this commander selection by <a href="https://recommander.cards/" target="_blank" rel="noreferrer">Recommander</a> using public Commander decks.</p>`;
  const retry = `<button id="recommendation-retry" class="secondary" type="button">Retry recommendations</button>`;
  if (live.error) return `${source}<p class="hint" role="status">${esc(live.error)}</p>${retry}`;
  if (!live.result) return `${source}<p class="hint" role="status">Loading recommendations…</p>`;

  const playing = deck.cards.filter(entry => ['main', 'command'].includes(zoneFor(entry)));
  const usedNames = new Set(playing.map(({ card }) => canonical(card.name)));
  const usedIds = new Set(playing.map(({ card }) => rulesIdentity(card)?.toLowerCase()).filter(Boolean));
  const pool = live.result.recommendations.filter(({ oracleId, name, card }) => !usedIds.has(oracleId) &&
    !usedNames.has(canonical(card?.name ?? name)) && !usedNames.has(canonical(name)) &&
    (!card || (!isBasicLand(card) && card.legalities?.commander === 'legal')));
  const prices = pool.map(entry => ({ ...entry, cents: parseEuroQuote(entry.card?.prices?.usd) }));
  const cards = prices.filter(({ card, cents }) => (!filters.type || card && typesFor(card).includes(filters.type)) &&
    (!filters.price || cents !== null && cents <= Number(filters.price)));
  const price = filterSelect('price', 'Card price (USD)', [['', 'Any price'], ...[2, 5, 10, 25].map(amount =>
    [String(amount * 100), money(amount * 100, 'USD') + ' or less'])], filters.price);
  const controls = `<div class="editor-controls recommendations-filters">${typeSelect(filters.type)}${price}</div>`;
  const message = live.result.detailsUnavailable ? `<p class="hint" role="status">Scryfall card details are temporarily unavailable.</p>${retry}` :
    pool.some(({ card }) => !card) ? '<p class="hint">Some recommendations have no matching Scryfall card details.</p>' : '';
  if (!cards.length) return `${source}${controls}${message}<p class="hint" role="status">${pool.length ? 'No recommendations match these filters.' : 'No new recommendations for this commander selection.'}</p>`;
  return `${source}${controls}${message}<p class="hint" role="status">${integer.format(cards.length)} ${cards.length === 1 ? 'recommendation' : 'recommendations'} · Scryfall nonfoil prices</p>
    <table class="recommendations-table live-recommendations-table" aria-label="Ranked recommendations">
      <thead><tr><th scope="col">Rank</th><th scope="col">Card</th><th scope="col">Price (USD)</th></tr></thead>
      <tbody>${cards.map(({ card, name, rank, cents }) => `<tr><td>${integer.format(rank)}</td><th scope="row">${card?.id ?
        `<button class="text-button" type="button" data-inspect="${esc(card.id)}">${esc(card.name)}</button>` : esc(name)}</th>
        <td>${cents === null ? 'No quote' : money(cents, 'USD')}</td></tr>`).join('')}</tbody>
    </table>`;
}

function snapshotRecommendations(key, snapshot, filters, status) {
  const file = `<button id="recommendation-choose" class="secondary" type="button">${snapshot ? 'Replace snapshot' : 'Load snapshot'}</button>
    <input id="recommendation-file" type="file" accept=".json,application/json" hidden>`;
  const loading = status.loading ? 'Reading recommendation snapshot…' : '';
  const error = status.error ? 'Snapshot could not be loaded. Choose a valid recommendation snapshot (up to 10 MB).' +
    (snapshot ? ' The previous snapshot is still displayed.' : '') : '';
  const feedback = `<div role="status">${loading || error ? `<p class="hint">${loading || error}</p>` : ''}</div>`;
  if (!snapshot) {
    return `<p class="hint">Load a recommendation snapshot to see card usage for this commander.</p>${file}${feedback}`;
  }
  const { matches, total, tags, cards } = rankRecommendations(snapshot, key, filters);
  const stale = snapshot.expiresOn < new Date().toISOString().slice(0, 10);
  const summary = `<p class="hint">${esc(snapshot.source)} · USD prices as of ${snapshot.asOf}${stale ? ' · Snapshot out of date' : ''}</p>`;
  if (!matches) return `${summary}${file}${feedback}<p class="hint">This snapshot has no decks for this commander selection.</p>`;
  const bracket = filterSelect('bracket', 'Bracket', [['', 'Any bracket'], ...Object.entries(BRACKETS)], filters.bracket);
  const budget = filterSelect('budget', 'Deck budget (USD)', [['', 'Any budget'], ...[50, 100, 250, 500].map(amount =>
    [String(amount * 100), money(amount * 100, 'USD') + ' or less'])], filters.budget);
  const tag = filterSelect('tag', 'Theme', [['', 'Any theme'], ...tags.map(([name, count]) =>
    [name, `${name} (${integer.format(count)})`])], filters.tag);
  const controls = `<div class="editor-controls recommendations-filters">${bracket}${budget}${tag}${typeSelect(filters.type)}</div>`;
  const count = `<p class="hint" role="status">${integer.format(total)} matching ${total === 1 ? 'deck' : 'decks'}${cards.length > 50 ? ' · Showing the first 50 cards' : ''}</p>`;
  const results = !cards.length ? `<p class="hint">${total ? 'No cards match this view.' : 'No decks match these filters.'}</p>` :
    `<table class="recommendations-table" aria-label="Ranked card usage"><thead><tr><th scope="col">Rank</th><th scope="col">Card</th><th scope="col">Decks</th><th scope="col">Inclusion</th><th scope="col">Price</th></tr></thead><tbody>${
      cards.slice(0, 50).map(card => `<tr><td>${integer.format(card.rank)}</td><th scope="row">${esc(card.name)}</th><td>${integer.format(card.count)}</td><td>${percentage.format(card.inclusion)}<small>of ${integer.format(card.eligible)}</small></td><td>${card.priceUsdCents === null ? 'No quote' : money(card.priceUsdCents, 'USD')}</td></tr>`).join('')
    }</tbody></table>`;
  return `${summary}${file}${feedback}${controls}${count}${results}`;
}
