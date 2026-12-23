import { cardTypes, functionMemberships, imageFor, isBasicLand, oracle, parseEuroQuote, rulesIdentity, safeUrl, tagById, zoneFor } from './core.js';
import { esc, icon, money } from './view-utils.js';
import { ORACLE_ID } from './printing-scan.js';

const canonical = name => name.trim().normalize('NFC').toLowerCase();
const compareText = (a, b) => a.localeCompare(b, 'en');
const scoreFormat = new Intl.NumberFormat('en', { maximumSignificantDigits: 6 });
const integer = new Intl.NumberFormat('en');
const types = ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Instant', 'Kindred', 'Land', 'Planeswalker', 'Sorcery'];
const themes = [
  ['combat', 'Forced combat', ['synergy-goad', 'combat-manipulation'], /\bgoad(?:s|ed)?\b|attacks? each combat/i],
  ['auras', 'Auras', ['synergy-aura'], /\bAura\b/i],
  ['enchantments', 'Enchantress', ['synergy-enchantment'], /whenever you (?:cast|play) an enchantment/i],
  ['group-hug', 'Group hug', ['group-hug', 'selective-group-hug']],
  ['pillowfort', 'Pillow fort', ['pillowfort'], /can't attack you|attack you unless/i],
  ['tokens', 'Tokens', ['repeatable-token-generator', 'affinity-for-tokens']],
  ['sacrifice', 'Sacrifice', ['sacrifice-outlet', 'synergy-sacrifice']],
  ['graveyard', 'Graveyard', ['reanimate', 'synergy-graveyard']],
  ['ramp', 'Ramp', ['ramp']],
];

export function recommendationThemes(card) {
  if (!card) return [];
  const tags = new Set(functionMemberships(card).map(tag => tag.id));
  for (const id of tags) for (const parent of tagById.get(id)?.parents ?? []) tags.add(parent);
  const text = `${card.type_line ?? ''}\n${oracle(card)}`;
  return themes.filter(([, , ids, wording]) => ids.some(id => tags.has(id)) || wording?.test(text)).map(([id]) => id);
}

export function communityInclusion(community, theme) {
  const decks = community?.decks ?? [];
  const tags = new Map(), cards = new Map();
  let total = 0;
  for (const deck of decks) {
    for (const tag of new Set(deck.tags)) tags.set(tag, (tags.get(tag) ?? 0) + 1);
    if (theme && !deck.tags.includes(theme)) continue;
    total++;
    for (const id of new Set(deck.cards.map(([id]) => id))) cards.set(id, (cards.get(id) ?? 0) + 1);
  }
  return { tags, cards, total };
}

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

export function visibleRecommendations(recommendations, { type = '', price = '', sort = 'score', deckTheme = '', cardTheme = '' } = {}, usage = communityInclusion()) {
  const byScore = (a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity);
  const order = sort === 'name' ? (a, b) => compareText(a.name, b.name) :
    sort === 'type' ? (a, b) => compareText(a.types[0] ?? '\uffff', b.types[0] ?? '\uffff') || compareText(a.name, b.name) :
    sort === 'price' ? (a, b) => (a.cents ?? Infinity) - (b.cents ?? Infinity) :
    sort === 'inclusion' ? (a, b) => b.uses - a.uses : byScore;
  return recommendations.filter(({ card }) => !card || (!isBasicLand(card) && card.legalities?.commander === 'legal'))
    .map(entry => ({ ...entry, name: entry.card?.name ?? entry.name, types: entry.card ? cardTypes(entry.card) : [], cents: parseEuroQuote(entry.card?.prices?.usd), uses: usage.cards.get(entry.oracleId) ?? 0 }))
    .filter(entry => (!deckTheme || entry.uses > 0) && (!cardTheme || recommendationThemes(entry.card).includes(cardTheme)) &&
      (!type || entry.types.includes(type)) && (!price || entry.cents !== null && entry.cents <= Number(price)))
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
const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 });
const included = (entry, total) => `${percent.format(entry.uses / total)} <small>${entry.uses} of ${total} ${total === 1 ? 'deck' : 'decks'}</small>`;
const nameButton = ({ card, name, oracleId }) => card?.id
  ? `<button type="button" class="text-button" id="recommendation-card-${esc(oracleId)}" data-inspect="${esc(card.id)}">${esc(name)}</button>` : esc(name);

function recommendationList(deck, entries, preview, total) {
  return `<div class="recommendations-list-layout">
    <table class="recommendations-table" id="recommendation-list" aria-label="Ranked recommendations">
      <thead><tr><th scope="col">#</th><th scope="col">Card</th><th scope="col">Score</th>${total ? '<th scope="col" class="recommendation-inclusion">Inclusion</th>' : ''}<th scope="col" class="recommendation-price">Price (USD)</th><th scope="col" aria-label="Add to deck"></th></tr></thead>
      <tbody>${entries.map(entry => `<tr data-recommendation-row="${esc(entry.oracleId)}">
        <td>${integer.format(entry.position)}</td><th scope="row">${nameButton(entry)}${entry.types.length ? `<small>${esc(entry.types.join(' · '))}</small>` : ''}${total ? `<span class="recommendation-inclusion-inline">${included(entry, total)}</span>` : ''}</th>
        <td>${score(entry)}</td>${total ? `<td class="recommendation-inclusion">${included(entry, total)}</td>` : ''}<td>${quote(entry)}</td><td>${addControl(deck, entry)}</td></tr>`).join('')}</tbody>
    </table>
    <aside class="recommendation-preview deck-hover-preview" id="recommendation-preview" aria-label="Card preview">${preview}</aside>
  </div>`;
}

function recommendationGrid(deck, entries, total) {
  return `<div class="recommendations-grid">${entries.map(entry => {
    const { card, name } = entry;
    const image = card && safeUrl(imageFor(card), true);
    const art = image ? `<img src="${esc(image)}" alt="${esc(name)}" loading="lazy" width="488" height="680">` : `<span class="card-fallback">${esc(name)}</span>`;
    return `<article class="card-tile">${card?.id ? `<button type="button" class="card-image-button" id="recommendation-image-${esc(entry.oracleId)}" data-inspect="${esc(card.id)}" aria-label="Inspect ${esc(name)}">${art}</button>` : `<div class="card-image-button">${art}</div>`}
      <div class="recommendation-caption">${nameButton(entry)}${addControl(deck, entry)}</div>
      <div class="card-meta"><span>#${integer.format(entry.position)} · Score ${score(entry)}</span><span>${quote(entry)}</span>${total ? `<span>${included(entry, total)}</span>` : ''}</div></article>`;
  }).join('')}</div>`;
}

export function recommendationsPanel(deck, commander, live, filters, renderPreview, previewId) {
  if (!commander.key) return `<p class="hint">${commander.message}</p>`;
  const heading = `<header class="recommendations-heading"><h2>${esc(commander.names.join(' + '))}</h2><a href="${esc(commander.sourceUrl)}" target="_blank" rel="noreferrer">Recommander</a></header>`;
  const retry = `<button id="recommendation-retry" class="secondary" type="button">Retry recommendations</button>`;
  const panel = content => `<section class="recommendations">${heading}${content}</section>`;
  if (live.error) return panel(`<p class="hint" role="status">${esc(live.error)}</p>${retry}`);
  if (!live.result) return panel('<p class="hint" role="status">Loading recommendations…</p>');

  const community = live.result.community;
  const usage = communityInclusion(community, filters.deckTheme);
  const sortBy = filters.sort ?? (filters.deckTheme || live.result.scoresUnavailable ? 'inclusion' : 'score');
  const entries = visibleRecommendations(live.result.recommendations, { ...filters, sort: sortBy }, usage);
  const view = filterSelect('view', 'View', [['list', 'Text list'], ['grid', 'Card images']], filters.view ?? 'list');
  const usageSort = usage.total ? [['inclusion', 'Cartheca inclusion']] : [];
  const sort = filterSelect('sort', 'Sort by', [['score', 'Recommander score'], ...usageSort, ['name', 'Card name (A–Z)'], ['type', 'Card type'], ['price', 'Price (low first)']], sortBy);
  const type = filterSelect('type', 'Card type', [['', 'All types'], ...types.map(name => [name, name])], filters.type);
  const price = filterSelect('price', 'Card price (USD)', [['', 'Any price'], ...[2, 5, 10, 25].map(amount =>
    [String(amount * 100), money(amount * 100, 'USD') + ' or less'])], filters.price);
  const deckTheme = usage.tags.size ? filterSelect('deckTheme', 'Published deck theme', [['', 'All deck themes'],
    ...[...usage.tags].sort(([a], [b]) => compareText(a, b)).map(([tag, count]) => [tag, `${tag} (${count})`])], filters.deckTheme) : '';
  const cardTheme = filterSelect('cardTheme', 'Card theme', [['', 'All card themes'], ...themes.map(([id, label]) => [id, label])], filters.cardTheme);
  const controls = `<div class="editor-controls recommendations-filters">${view}${sort}${type}${price}${deckTheme}${cardTheme}</div>`;
  const details = live.result.detailsUnavailable ? `<p class="hint" role="status">Some Scryfall card details could not load.</p>${retry}` :
    entries.some(({ card }) => !card) ? '<p class="hint">Some recommendations have no matching Scryfall card details.</p>' : '';
  const count = `<p class="hint" role="status">${entries.length ? `${integer.format(entries.length)} ${entries.length === 1 ? 'recommendation' : 'recommendations'}` :
    filters.type || filters.price || filters.deckTheme || filters.cardTheme ? 'No recommendations match these filters.' : 'No recommendations for this commander selection.'}</p>`;
  const cohort = community?.decks.length ? `<details><summary>Cartheca · ${usage.total} ${usage.total === 1 ? 'deck' : 'decks'}${community.total > community.decks.length ? ` · ${community.decks.length} of ${community.total} sampled` : ''}</summary>
    <p>Inclusion is the share of the selected published decks that list a card in their mainboard.</p><ul>${community.decks.filter(deck => !filters.deckTheme || deck.tags.includes(filters.deckTheme)).map(deck =>
      `<li><a href="${esc(deck.url)}" target="_blank" rel="noreferrer">${esc(deck.name)}</a></li>`).join('')}</ul></details>` :
    community === undefined ? '' : `<p class="hint">${community ? 'Cartheca has no published decks for this commander selection.' : 'Published deck usage is temporarily unavailable.'}</p>`;
  const notices = `${live.result.scoresUnavailable ? '<p class="hint">Recommander scores are temporarily unavailable.</p>' : ''}${live.result.usageLimited ? '<p class="hint">Showing the first 200 additional cards by Cartheca deck count.</p>' : ''}`;
  const previewEntry = entries.find(entry => entry.oracleId === previewId) ?? entries.find(entry => entry.card);
  const results = !entries.length ? '' : filters.view === 'grid' ? recommendationGrid(deck, entries, usage.total) : recommendationList(deck, entries, renderPreview(previewEntry), usage.total);
  return panel(`${controls}${cohort}${notices}${details}${count}${results}`);
}
