import { isBasicLand, rulesIdentity, zoneFor } from './core.js';
import { priceIdentity } from './deck-prices.js';
import { printingBatches } from './printing-scan.js';
import { esc } from './view-utils.js';

export function boosterDeck(deck) {
  const cards = new Set(), unresolved = new Set();
  for (const entry of deck.cards) {
    const { card } = entry;
    if (!['main', 'command'].includes(zoneFor(entry)) || isBasicLand(card)) continue;
    const id = priceIdentity(card);
    if (id) cards.add(id);
    else unresolved.add(rulesIdentity(card) ?? card.name);
  }
  const ids = [...cards].sort();
  return { ids, missing: unresolved.size, key: JSON.stringify([ids, unresolved.size]) };
}

export async function rankBoosterSets(ids, sets, fetchPage, { signal, onProgress = () => {} } = {}) {
  const eligible = new Map(sets.map(set => [set.code, set.name]));
  const counts = new Map();
  let completed = 0, missing = 0;
  for await (const { printings, error } of printingBatches(ids, fetchPage, { identity:priceIdentity, signal })) {
    if (error) throw error;
    for (const cards of printings.values()) {
      const sets = cards.map(card => typeof card.set === 'string' ? card.set.toLowerCase() : '');
      const codes = new Set(sets.filter(Boolean));
      if (!codes.size || sets.includes('')) missing++;
      for (const code of codes) if (eligible.has(code)) counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    completed += printings.size;
    onProgress(completed);
  }
  const rows = [...counts].map(([code, count]) => ({ code, name: eligible.get(code), count }));
  rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  return { rows, missing };
}

export function buyingPanel({ ids, missing }, scan) {
  const status = scan?.status;
  const error = status === 'failed' ? `<p class="query-error" role="alert">Couldn’t rank booster sets. ${esc(scan.error)}</p>` : '';
  const update = status === 'loading' ? `Checked ${scan.completed} of ${ids.length} cards…`
    : status === 'cancelled' ? 'Booster set check cancelled.'
    : !ids.length && !missing ? 'Add nonbasic cards to the playing deck to check set overlap.'
    : status === 'done' && !scan.rows.length && !scan.missing && !missing ? 'No booster sets overlap with these cards.' : '';
  const unavailable = missing + (scan?.missing ?? 0);
  const warning = unavailable ? `<p class="hint">Printing data unavailable for ${unavailable} ${unavailable === 1 ? 'card' : 'cards'}.${scan?.rows?.length ? ' Counts cover cards with known printings.' : ''}</p>` : '';
  const action = status === 'loading' ? 'Cancel check' : status === 'done' ? 'Check again'
    : ['cancelled', 'failed'].includes(status) ? 'Retry check' : 'Check booster sets';
  return `<section class="buying" aria-labelledby="buying-heading">
    <header class="planning-heading"><h2 id="buying-heading">Booster set overlap</h2>
      ${ids.length ? `<button class="secondary" data-action="scan-booster-sets">${action}</button>` : ''}
    </header>
    <p class="hint">Distinct nonbasic cards from Main deck and Command zone. Booster contents vary.</p>
    <div class="hint" id="buying-progress" role="status">${update}</div>
    ${error}${warning}
    ${scan?.rows?.length ? `<table class="planning-summary" aria-label="Booster set overlap">
      <thead><tr><th scope="col">Set</th><th scope="col">Matching cards</th></tr></thead>
      <tbody>${scan.rows.map(({ code, name, count }) => `<tr><th scope="row">${esc(name)} <small>${esc(code.toUpperCase())}</small></th><td>${count}</td></tr>`).join('')}</tbody>
    </table>` : ''}
  </section>`;
}
