import { addDeckCopies, cardManaCosts, deckFinishOptions, isBasicLand, isLand, summarizeColorIdentity, validateBackup, zoneFor } from './core.js';

const names = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest', C: 'Wastes' };
const manaCodes = Object.keys(names);
const emptyCounts = () => Object.fromEntries(manaCodes.map(code => [code, 0]));
const isAdjustable = card => Object.values(names).includes(card.name) && isBasicLand(card);
const maxCopies = 500;

export function basicLandContext(deck) {
  const main = deck.cards.filter(entry => zoneFor(entry) === 'main');
  const commanders = deck.format === 'commander' ? deck.cards.filter(entry => zoneFor(entry) === 'command') : [];
  const identity = summarizeColorIdentity(commanders.length ? commanders : main);
  const basics = new Map();
  const current = emptyCounts();
  const demand = emptyCounts();
  let nonbasic = 0, protectedBasics = 0, incomplete = identity.incomplete;

  for (const { card, qty } of main) {
    if (!isLand(card)) continue;
    if (!isBasicLand(card)) {
      nonbasic += qty;
      continue;
    }
    basics.set(card.name, (basics.get(card.name) ?? 0) + qty);
    const code = manaCodes.find(code => names[code] === card.name);
    if (code) current[code] += qty;
    else protectedBasics += qty;
  }

  const playing = [...main, ...commanders];
  for (const { card, qty } of playing) {
    if (isLand(card)) continue;
    const costs = cardManaCosts(card);
    if (!costs.length || costs.some(cost => typeof cost !== 'string')) incomplete = true;
    for (const cost of costs.filter(value => typeof value === 'string')) {
      for (const [, symbol] of cost.matchAll(/\{([^{}]+)\}/g)) {
        const options = [...new Set(symbol.split('/').filter(code => Object.hasOwn(names, code)))];
        for (const code of options) demand[code] += qty / options.length;
      }
    }
  }

  const colors = [...identity.colors];
  if (!colors.length || demand.C || current.C) colors.push('C');
  const sources = emptyCounts();
  for (const entry of playing) {
    const { card, qty } = entry;
    if (zoneFor(entry) === 'main' && isAdjustable(card)) continue;
    if (!Array.isArray(card.produced_mana) || card.produced_mana.some(code => !Object.hasOwn(names, code))) {
      if (isLand(card) || card.produced_mana !== undefined || card.object !== 'card') incomplete = true;
      continue;
    }
    const options = [...new Set(card.produced_mana.filter(code => colors.includes(code)))];
    for (const code of options) sources[code] += qty / options.length;
  }

  const landCount = nonbasic + [...basics.values()].reduce((sum, qty) => sum + qty, 0);
  return { basics, current, demand, sources, nonbasic, protectedBasics, landCount, colors, incomplete,
    commanderIdentityMissing: deck.format === 'commander' && (!commanders.length || identity.incomplete), hasCards: playing.length > 0 };
}

export function basicLandPlan(context, target) {
  const { nonbasic, protectedBasics, colors, current, demand, sources } = context;
  const fixed = nonbasic + protectedBasics;
  if (!Number.isSafeInteger(target) || target < 0) throw Error('Enter a nonnegative whole land count.');
  if (target < fixed) throw Error(`Choose at least ${fixed} lands to keep the nonbasic and protected basic lands.`);
  if (target - fixed > maxCopies * colors.length) throw Error('The target exceeds the 500-copy limit per basic land.');
  if (target > fixed && context.commanderIdentityMissing) throw Error('Designate a commander with complete color identity to preview basic-land additions.');
  if (target > fixed && !context.hasCards) throw Error('Add cards to the deck before choosing a basic-land mix.');

  const proposed = emptyCounts();
  const sum = counts => colors.reduce((total, code) => total + counts[code], 0);
  const hasDemand = sum(demand) > 0;
  const weights = hasDemand ? demand : sum(current) ? current : Object.fromEntries(colors.map(code => [code, 1]));
  const weightTotal = sum(weights);
  const slots = target - fixed;
  const sourceTotal = hasDemand ? sum(sources) : 0;
  const deficits = Object.fromEntries(colors.map(code => [code,
    (sourceTotal + slots) * weights[code] / weightTotal - (hasDemand ? sources[code] : 0)]));
  // Each added copy fills one unit of the largest shortfall. Rules color order breaks ties.
  for (let i = 0; i < slots; i++) {
    const available = colors.filter(code => proposed[code] < maxCopies);
    const best = available.reduce((winner, code) => deficits[code] > deficits[winner] ? code : winner);
    proposed[best]++;
    deficits[best]--;
  }
  return manaCodes.map(code => ({ code, name: names[code], current: current[code], proposed: proposed[code], delta: proposed[code] - current[code] }));
}

function eligiblePrinting(card, { name, code }, format) {
  return card.name === name && isBasicLand(card) && card.legalities?.[format] === 'legal'
    && Array.isArray(card.color_identity) && card.color_identity.join('') === (code === 'C' ? '' : code);
}

export function missingBasicPrintings(deck, plan) {
  return plan.filter(row => row.delta > 0 && !deck.cards.some(entry => zoneFor(entry) === 'main'
    && eligiblePrinting(entry.card, row, deck.format))).map(row => row.name);
}

export function stageBasicLands(deck, plan, printings) {
  const staged = structuredClone(deck);
  const changes = [];
  for (const row of plan.filter(row => row.delta).sort((a, b) => a.delta - b.delta)) {
    const variants = staged.cards.filter(entry => zoneFor(entry) === 'main'
      && entry.card.name === row.name && isAdjustable(entry.card));
    if (row.delta < 0) {
      let remaining = -row.delta;
      for (const entry of variants.reverse()) {
        const removed = Math.min(remaining, entry.qty);
        entry.qty -= removed;
        changes.push({ ...entry, delta: -removed });
        remaining -= removed;
        if (!remaining) break;
      }
      staged.cards = staged.cards.filter(entry => entry.qty > 0);
    } else {
      const existing = variants.find(entry => eligiblePrinting(entry.card, row, deck.format));
      if (existing) {
        existing.qty += row.delta;
        changes.push({ ...existing, delta: row.delta });
      } else {
        const printing = printings.find(card => eligiblePrinting(card, row, deck.format) && deckFinishOptions(card).length);
        if (!printing) throw Error(`No verified ${row.name} printing is available for this format. Try another land count or add lands in Cards.`);
        const added = addDeckCopies(staged, printing, row.delta, 'main');
        changes.push({ ...added, delta: row.delta });
      }
    }
  }
  validateBackup([staged]);
  return { staged, changes };
}
