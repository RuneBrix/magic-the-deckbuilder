import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { communityInclusion, recommendationCommander, recommendationInDeck, recommendationsPanel, visibleRecommendations } from '../public/deck-recommendations.js';
import { editorCard, editorDeck, workspace } from '../test-support/workspace.mjs';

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
    request.resolve({ ok: true, json: async () => ({ recommendations: [{ name, score: 0.25, oracleId: name }] }) });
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

test('scores are ordered by the provider value and displayed positions follow the current filtered list', () => {
  const entry = (name, score, type, usd) => ({ name, oracleId: name.toLowerCase(), score, card: { ...editorCard(name, type), prices: { usd } } });
  const entries = [entry('Ramp spell', 0.1, 'Sorcery', '0.50'), entry('B', 0.3, 'Artifact Creature', '5'),
    entry('Forest', 1, 'Basic Land'), entry('A', 0.2, 'Creature'), { name: 'Unknown', score: -0.02 }];
  const positions = filters => visibleRecommendations(entries, filters).map(({ name, position }) => [name, position]);
  assert.deepEqual(positions(), [['B', 1], ['A', 2], ['Ramp spell', 3], ['Unknown', 4]]);
  assert.deepEqual(positions({ type: 'Creature', sort: 'name' }), [['A', 1], ['B', 2]]);
  assert.deepEqual(positions({ price: '500', sort: 'price' }), [['Ramp spell', 1], ['B', 2]]);
  assert.deepEqual(positions({ sort: 'price' }), [['Ramp spell', 1], ['B', 2], ['A', 3], ['Unknown', 4]]);
  assert.equal(recommendationInDeck(editorDeck(), entries[0]), true);
  assert.equal(recommendationInDeck(editorDeck(), entries[1]), false);
  const maybeboard = editorDeck();
  maybeboard.cards[1].zone = 'maybeboard';
  assert.equal(recommendationInDeck(maybeboard, entries[0]), false);
});

test('published themes narrow the denominator and count each card once per deck', () => {
  const community = { decks: [
    { tags: ['tokens', 'tokens'], cards: [['a'], ['a'], ['b']] },
    { tags: ['tokens', 'auras'], cards: [['a']] },
    { tags: ['auras'], cards: [['b']] },
  ] };
  const usage = communityInclusion(community, 'tokens');
  assert.equal(usage.total, 2);
  assert.deepEqual([...usage.tags], [['tokens', 2], ['auras', 2]]);
  const entries = [{ name: 'A', oracleId: 'a', score: 1 }, { name: 'B', oracleId: 'b', score: 9 }, { name: 'C', oracleId: 'c', score: 8 }];
  assert.deepEqual(visibleRecommendations(entries, { deckTheme: 'tokens', sort: 'inclusion' }, usage).map(row => [row.oracleId, row.uses]), [['a', 2], ['b', 1]]);
  const card = { ...editorCard('a', 'Enchantment — Aura'), oracle_text: 'Enchanted creature is goaded.' };
  assert.equal(visibleRecommendations([{ ...entries[0], card }, entries[1]], { cardTheme: 'combat' }).length, 1);
  assert.equal(visibleRecommendations([{ ...entries[0], card }, entries[1]], { cardTheme: 'auras' }).length, 1);
});

test('selects unordered commander pairs and distinguishes missing commanders and formats', () => {
  const deck = editorDeck();
  deck.cards.unshift({ card: editorCard('partner'), qty: 1, commander: true });
  const { key } = recommendationCommander(deck);
  deck.cards.reverse();
  assert.equal(recommendationCommander(deck).key, key);
  for (const [candidate, message] of [[{ ...deck, format: 'modern' }, /available for Commander decks/],
    [{ ...deck, cards: [] }, /Choose a commander/]]) {
    assert.match(recommendationsPanel(candidate, recommendationCommander(candidate)), message);
  }
});
