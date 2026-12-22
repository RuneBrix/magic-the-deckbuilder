import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { parseRecommendationSnapshot, rankRecommendations, recommendationCommander, recommendationsPanel } from '../public/deck-recommendations.js';
import { recommendationFixture } from '../test-support/recommendation-snapshot.mjs';
import { editorCard, editorDeck, workspace } from '../test-support/workspace.mjs';

const read = value => parseRecommendationSnapshot(JSON.stringify(value));
const ranks = result => result.cards.map(({ name, rank, count, eligible, inclusion }) => [name, rank, count, eligible, inclusion]);

test('opening Recommendations requests only commander names and ignores a late response from another deck', async () => {
  const first = editorDeck();
  const second = { ...first, id: 'other', cards: [{ card: editorCard('Other'), qty: 1, tags: [], zone: 'command' }] };
  const w = workspace({ savedDecks: JSON.stringify([first, second]), initialView: null });
  const requests = [];
  w.context.fetch = (url, options) => {
    const pending = Promise.withResolvers();
    requests.push({ url, options, ...pending });
    return pending.promise;
  };
  const show = id => vm.runInContext(`active='${id}';view='deck';deckTab='recommendations';render()`, w.context);
  const html = () => w.node('#app').innerHTML;
  const reply = async (request, name) => {
    request.resolve({ ok: true, json: async () => ({ recommendations: [{ name, rank: 1, oracleId: name }] }) });
    await new Promise(resolve => setImmediate(resolve));
  };
  show(first.id);
  assert.match(html(), /Loading recommendations/);
  assert.equal(requests[0].url, '/api/deck-recommendations');
  assert.deepEqual(JSON.parse(requests[0].options.body), { commanders: ['Leader'] });
  show(second.id);
  assert.equal(requests[0].options.signal.aborted, true);
  await reply(requests[1], 'Current suggestion');
  await reply(requests[0], 'Stale suggestion');
  assert.match(html(), /Current suggestion/);
  assert.doesNotMatch(html(), /Stale suggestion/);
  show(first.id);
  requests[2].resolve({ ok: false, status: 503, json: async () => ({ retryAfter: 20 }) });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(html(), /Try again in 20 seconds/);
  w.node('#recommendation-retry').click();
  assert.match(html(), /Loading recommendations/);
  await reply(requests[3], 'Recovered suggestion');
  assert.match(html(), /Recovered suggestion/);
  assert.equal(w.writes.length, 0);
});

test('ranks distinct deck inclusion against eligible decks and preserves rank in each type view', () => {
  const snapshot = read(recommendationFixture());
  const { key } = recommendationCommander(editorDeck());
  const all = rankRecommendations(snapshot, key);
  assert.equal(all.total, 3);
  assert.deepEqual(all.tags, [['Draw', 2], ['Ramp', 2]]);
  assert.deepEqual(ranks(all).slice(0, 3), [
    ['Grove', 1, 3, 3, 1],
    ['Grove Annex', 2, 3, 3, 1],
    ['New draw spell', 3, 1, 2, 0.5],
  ]);
  assert.deepEqual(ranks(rankRecommendations(snapshot, key, { type: 'Sorcery' })), [['New draw spell', 3, 1, 2, 0.5]]);
  assert.equal(rankRecommendations(snapshot, key, { type: 'Artifact' }).cards[0].rank, 4);
  assert.equal(rankRecommendations(snapshot, key, { type: 'Creature' }).cards[0].rank, 4);

  const filtered = rankRecommendations(snapshot, key, { bracket: '3', budget: '10000', tag: 'Draw' });
  assert.equal(filtered.total, 1);
  assert.deepEqual(filtered.tags, [['Draw', 1], ['Ramp', 1]]);
  assert.deepEqual(ranks(filtered).find(row => row[0] === 'New draw spell'), ['New draw spell', 4, 1, 1, 1]);
  const withinBudget = rankRecommendations(snapshot, key, { bracket: '2', budget: '5000', tag: 'Draw' });
  assert.equal(withinBudget.total, 0);
  assert.deepEqual(withinBudget.tags, [['Draw', 0], ['Ramp', 1]]);
  assert.equal(rankRecommendations(snapshot, key, { bracket: '2' }).total, 2);
});

test('selects exact unordered commander pairs and distinguishes missing commanders, formats and cohorts', () => {
  const snapshot = read(recommendationFixture());
  const deck = editorDeck();
  deck.cards.unshift({ card: editorCard('partner'), qty: 1, commander: true });
  const { key } = recommendationCommander(deck);
  assert.deepEqual(ranks(rankRecommendations(snapshot, key)), [['New draw spell', 1, 1, 1, 1]]);
  deck.cards.reverse();
  assert.equal(recommendationCommander(deck).key, key);
  assert.match(recommendationsPanel({ ...deck, format: 'modern' }, snapshot, {}, {}), /available for Commander decks/);
  assert.match(recommendationsPanel({ ...deck, cards: [] }, snapshot, {}, {}), /Choose a commander/);
  deck.cards = [{ card: editorCard('Other leader'), qty: 1, zone: 'command' }];
  assert.match(recommendationsPanel(deck, snapshot, {}, {}), /snapshot has no decks/);
});

test('rejects invalid snapshots and shows prices, scope and expiration from valid snapshots', () => {
  const fixture = recommendationFixture();
  assert.throws(() => read({ ...fixture, asOf: '2026-02-30' }), /header/);
  assert.throws(() => read({ ...fixture, decks: [...fixture.decks, fixture.decks[0]] }), /Invalid deck/);
  assert.throws(() => read({ ...fixture, cards: { ...fixture.cards, Grove: { ...fixture.cards.Grove, availableOn: '2026-04-01' } } }), /inconsistent metadata/);
  const snapshot = read({ ...fixture, expiresOn: fixture.asOf });
  const html = recommendationsPanel(editorDeck(), snapshot, {}, { error: true });
  assert.match(html, /Snapshot out of date/);
  assert.match(html, /USD prices as of 2026-10-25/);
  assert.match(html, /<td>50%<small>of 2<\/small><\/td><td>No quote<\/td>/);
  assert.match(html, /previous snapshot is still displayed/);
  assert.match(html, /\$0\.00/);
});

test('a later file wins across deck changes and a failed replacement retains the valid snapshot', async () => {
  const original = editorDeck();
  const other = { ...original, id: 'other', cards: [{ card: editorCard('Other'), qty: 1, tags: [], zone: 'command' }] };
  const w = workspace({ savedDecks: JSON.stringify([original, other]), initialView: null });
  vm.runInContext("recommendationSource='snapshot'", w.context);
  const show = id => vm.runInContext(`active='${id}';view='deck';deckTab='recommendations';render()`, w.context);
  const choose = text => w.node('#recommendation-file').change({ target: { files: [{ text, size: 1024 }] } });
  const html = () => w.node('#app').innerHTML;
  show(original.id);
  const firstText = Promise.withResolvers();
  const first = choose(() => firstText.promise);
  assert.match(html(), /Reading recommendation snapshot/);
  show(other.id);
  await choose(async () => JSON.stringify(recommendationFixture('Other')));
  firstText.resolve(JSON.stringify(recommendationFixture()));
  await first;
  assert.match(html(), /3 matching decks/);
  await choose(async () => '{');
  assert.match(html(), /previous snapshot is still displayed/);
  assert.match(html(), /3 matching decks/);
  w.node('#recommendation-bracket').change({ target: { value: '3' } });
  w.node('#recommendation-budget').change({ target: { value: '5000' } });
  assert.match(html(), /No decks match these filters/);
  show(original.id);
  assert.match(html(), /snapshot has no decks/);
  assert.equal(w.writes.length, 0);
});
