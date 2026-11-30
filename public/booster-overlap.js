import { isBasicLand, rulesIdentity, safeUrl, zoneFor } from './core.js';
import { priceIdentity } from './deck-prices.js';
import { printingBatches } from './printing-scan.js';
import { esc } from './view-utils.js';

export function boosterDeck(deck) {
  const names = new Map(), unresolved = new Set();
  for (const entry of deck.cards) {
    const { card } = entry;
    if (!['main', 'command'].includes(zoneFor(entry)) || isBasicLand(card)) continue;
    const id = priceIdentity(card);
    if (id) names.set(id, card.name);
    else unresolved.add(rulesIdentity(card) ?? card.name);
  }
  const ids = [...names.keys()].sort();
  return { ids, names, missing: unresolved.size, key: JSON.stringify([ids, unresolved.size]) };
}

export async function rankBoosterSets(ids, sets, fetchPage, { signal, onProgress = () => {} } = {}) {
  const eligible = new Map(sets.map(set => [set.code, set.name]));
  const bySet = new Map();
  let completed = 0, missing = 0;
  for await (const { printings, error } of printingBatches(ids, fetchPage, { identity:priceIdentity, signal })) {
    if (error) throw error;
    for (const [id, cards] of printings) {
      const previews = new Map();
      let missingSet = !cards.length;
      for (const card of cards) {
        const code = typeof card.set === 'string' ? card.set.toLowerCase() : '';
        if (!code) missingSet = true;
        if (!eligible.has(code)) continue;
        const image = safeUrl(card.image, true), english = card.lang === 'en';
        const previous = previews.get(code);
        if (!previous || image && (!previous.image || english && !previous.english)) previews.set(code, { image, english });
      }
      if (missingSet) missing++;
      for (const [code, { image }] of previews) {
        if (!bySet.has(code)) bySet.set(code, []);
        bySet.get(code).push({ id, image });
      }
    }
    completed += printings.size;
    onProgress(completed);
  }
  const rows = [...bySet].map(([code, cards]) => ({ code, name: eligible.get(code), cards }));
  rows.sort((a, b) => b.cards.length - a.cards.length || a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  return { rows, missing };
}

export function buyingCards(set, names) {
  const cards = set.cards.map(card => ({ ...card, name: names.get(card.id) ?? 'Unknown card' }));
  cards.sort((a, b) => a.name.localeCompare(b.name));
  return `<ul class="buying-cards">${cards.map(({ name, image }) => `<li>
      ${image ? `<img src="${esc(image)}" alt="" width="488" height="680" loading="lazy">` : '<div class="buying-no-art">Artwork unavailable</div>'}
      <span>${esc(name)}</span>
    </li>`).join('')}</ul>`;
}

export function buyingPanel({ ids, names, missing }, scan) {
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
  const selected = scan?.rows?.find(row => row.code === scan.selected) ?? scan?.rows?.[0];
  return `<section class="buying" aria-labelledby="buying-heading">
    <header class="planning-heading"><h2 id="buying-heading">Booster set overlap</h2>
      ${ids.length ? `<button class="secondary" data-action="scan-booster-sets">${action}</button>` : ''}
    </header>
    <p class="hint">Distinct nonbasic cards from Main deck and Command zone. Booster contents vary.</p>
    <div class="hint" id="buying-progress" role="status">${update}</div>
    ${error}${warning}
    ${selected ? `<div class="buying-results">
      <div class="buying-sets">
        <table class="planning-summary" aria-label="Booster set overlap">
          <thead><tr><th scope="col">Set</th><th scope="col">Matching cards</th></tr></thead>
          <tbody>${scan.rows.map(({ code, name, cards }) => `<tr><th scope="row">
            <button type="button" data-buying-set="${esc(code)}" aria-controls="buying-matches" aria-pressed="${code === selected.code}">${esc(name)}<small>${esc(code.toUpperCase())}</small></button>
          </th><td>${cards.length}</td></tr>`).join('')}</tbody>
        </table>
      </div>
      <section id="buying-matches" aria-labelledby="buying-set-name">
        <h3 id="buying-set-name" aria-live="polite">${esc(selected.name)}</h3>
        <div id="buying-card-list">${buyingCards(selected, names)}</div>
      </section>
    </div>` : ''}
  </section>`;
}
