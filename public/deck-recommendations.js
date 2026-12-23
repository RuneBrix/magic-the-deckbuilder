import { cardTypes, imageFor, isBasicLand, parseEuroQuote, rulesIdentity, safeUrl, zoneFor } from './core.js';
import { esc, icon, money } from './view-utils.js';
import { ORACLE_ID } from './printing-scan.js';

const canonical = name => name.trim().normalize('NFC').toLowerCase();
const compareText = (a, b) => a.localeCompare(b, 'en');
const scoreFormat = new Intl.NumberFormat('en', { maximumSignificantDigits: 6 });
const integer = new Intl.NumberFormat('en');
const types = ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Instant', 'Kindred', 'Land', 'Planeswalker', 'Sorcery'];

export function recommendationCommander(deck) {
  if (deck.format !== 'commander') return { message: 'Recommendations are available for Commander decks.' };
  const commanders = deck.cards.filter(entry => zoneFor(entry) === 'command').map(entry => entry.card);
  const names = [...new Set(commanders.map(card => card.name))];
  if (!names.length) return { message: 'Choose a commander to see recommendations.' };
  if (names.length > 2) return { message: 'Recommendations support one commander or a commander pair.' };
  const identity = names.length === 1 ? rulesIdentity(commanders[0]) : null;
  const sourceUrl = ORACLE_ID.test(identity ?? '') ? `https://recommander.cards/individual/${identity}` : 'https://recommander.cards/';
  return { names, key: JSON.stringify(names.map(canonical).sort()), sourceUrl };
}

export function recommendationInDeck(deck, { oracleId, name, card }) {
  return deck.cards.some(entry => {
    if (zoneFor(entry) !== 'main' && zoneFor(entry) !== 'command') return false;
    const identity = rulesIdentity(entry.card);
    return identity ? identity.toLowerCase() === oracleId : canonical(entry.card.name) === canonical(card?.name ?? name);
  });
}

export function visibleRecommendations(recommendations, { type = '', price = '', sort = 'score' } = {}) {
  const byScore = (a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity);
  const order = sort === 'name' ? (a, b) => compareText(a.name, b.name) :
    sort === 'type' ? (a, b) => compareText(a.types[0] ?? '\uffff', b.types[0] ?? '\uffff') || compareText(a.name, b.name) :
    sort === 'price' ? (a, b) => (a.cents ?? Infinity) - (b.cents ?? Infinity) : byScore;
  return recommendations.filter(({ card }) => !card || (!isBasicLand(card) && card.legalities?.commander === 'legal'))
    .map(entry => ({ ...entry, name: entry.card?.name ?? entry.name, types: entry.card ? cardTypes(entry.card) : [], cents: parseEuroQuote(entry.card?.prices?.usd) }))
    .filter(entry => (!type || entry.types.includes(type)) && (!price || entry.cents !== null && entry.cents <= Number(price)))
    .sort((a, b) => order(a, b) || byScore(a, b))
    .map((entry, index) => ({ ...entry, position: index + 1 }));
}

function filterSelect(key, label, options, value) {
  return `<label>${label}<select id="recommendation-${key}">${options.map(([id, name]) =>
    `<option value="${esc(id)}"${id === value ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`;
}

function addControl(deck, entry) {
  const { card, oracleId, name } = entry;
  const added = recommendationInDeck(deck, entry);
  if (!added && (!card?.id || rulesIdentity(card)?.toLowerCase() !== oracleId)) return '';
  const label = added ? `${name} is in ${deck.name}` : `Add ${name} to ${deck.name} · Main deck`;
  return `<div class="recommendation-action"><button type="button" class="add-button${added ? ' added' : ''}"
    id="recommendation-add-${esc(oracleId)}" data-add-recommendation="${esc(oracleId)}" ${added ? 'aria-disabled="true"' : ''}
    aria-label="${esc(label)}" title="${esc(label)}">${icon(added ? 'check' : 'plus', 17)}</button>${added ? '<small>In deck</small>' : ''}</div>`;
}

const quote = entry => entry.cents === null ? 'No quote' : money(entry.cents, 'USD');
const score = entry => Number.isFinite(entry.score) ? scoreFormat.format(entry.score) : '—';
const nameButton = ({ card, name, oracleId }) => card?.id
  ? `<button type="button" class="text-button" id="recommendation-card-${esc(oracleId)}" data-inspect="${esc(card.id)}">${esc(name)}</button>` : esc(name);

function recommendationList(deck, entries, preview) {
  return `<div class="recommendations-list-layout">
    <table class="recommendations-table" id="recommendation-list" aria-label="Ranked recommendations">
      <thead><tr><th scope="col">#</th><th scope="col">Card</th><th scope="col">Score</th><th scope="col">Price (USD)</th><th scope="col" aria-label="Add to deck"></th></tr></thead>
      <tbody>${entries.map(entry => `<tr data-recommendation-row="${esc(entry.oracleId)}">
        <td>${integer.format(entry.position)}</td><th scope="row">${nameButton(entry)}${entry.types.length ? `<small>${esc(entry.types.join(' · '))}</small>` : ''}</th>
        <td>${score(entry)}</td><td>${quote(entry)}</td><td>${addControl(deck, entry)}</td></tr>`).join('')}</tbody>
    </table>
    <aside class="recommendation-preview deck-hover-preview" id="recommendation-preview" aria-label="Card preview">${preview}</aside>
  </div>`;
}

function recommendationGrid(deck, entries) {
  return `<div class="recommendations-grid">${entries.map(entry => {
    const { card, name } = entry;
    const image = card && safeUrl(imageFor(card), true);
    const art = image ? `<img src="${esc(image)}" alt="${esc(name)}" loading="lazy" width="488" height="680">` : `<span class="card-fallback">${esc(name)}</span>`;
    return `<article class="card-tile">${card?.id ? `<button type="button" class="card-image-button" id="recommendation-image-${esc(entry.oracleId)}" data-inspect="${esc(card.id)}" aria-label="Inspect ${esc(name)}">${art}</button>` : `<div class="card-image-button">${art}</div>`}
      <div class="recommendation-caption">${nameButton(entry)}${addControl(deck, entry)}</div>
      <div class="card-meta"><span>#${integer.format(entry.position)} · Score ${score(entry)}</span><span>${quote(entry)}</span></div></article>`;
  }).join('')}</div>`;
}

export function recommendationsPanel(deck, commander, live, filters, renderPreview, previewId) {
  if (!commander.key) return `<p class="hint">${commander.message}</p>`;
  const heading = `<header class="recommendations-heading"><h2>${esc(commander.names.join(' + '))}</h2><a href="${esc(commander.sourceUrl)}" target="_blank" rel="noreferrer">Recommander</a></header>`;
  const retry = `<button id="recommendation-retry" class="secondary" type="button">Retry recommendations</button>`;
  const panel = content => `<section class="recommendations">${heading}${content}</section>`;
  if (live.error) return panel(`<p class="hint" role="status">${esc(live.error)}</p>${retry}`);
  if (!live.result) return panel('<p class="hint" role="status">Loading recommendations…</p>');

  const entries = visibleRecommendations(live.result.recommendations, filters);
  const view = filterSelect('view', 'View', [['list', 'Text list'], ['grid', 'Card images']], filters.view ?? 'list');
  const sort = filterSelect('sort', 'Sort by', [['score', 'Recommander score'], ['name', 'Card name (A–Z)'], ['type', 'Card type'], ['price', 'Price (low first)']], filters.sort ?? 'score');
  const type = filterSelect('type', 'Card type', [['', 'All types'], ...types.map(name => [name, name])], filters.type);
  const price = filterSelect('price', 'Card price (USD)', [['', 'Any price'], ...[2, 5, 10, 25].map(amount =>
    [String(amount * 100), money(amount * 100, 'USD') + ' or less'])], filters.price);
  const controls = `<div class="editor-controls recommendations-filters">${view}${sort}${type}${price}</div>`;
  const details = live.result.detailsUnavailable ? `<p class="hint" role="status">Some Scryfall card details could not load.</p>${retry}` :
    entries.some(({ card }) => !card) ? '<p class="hint">Some recommendations have no matching Scryfall card details.</p>' : '';
  const count = `<p class="hint" role="status">${entries.length ? `${integer.format(entries.length)} ${entries.length === 1 ? 'recommendation' : 'recommendations'}` :
    filters.type || filters.price ? 'No recommendations match these filters.' : 'No recommendations for this commander selection.'}</p>`;
  const previewEntry = entries.find(entry => entry.oracleId === previewId) ?? entries.find(entry => entry.card);
  const results = !entries.length ? '' : filters.view === 'grid' ? recommendationGrid(deck, entries) : recommendationList(deck, entries, renderPreview(previewEntry));
  return panel(`${controls}${details}${count}${results}`);
}
