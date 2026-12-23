import assert from 'node:assert/strict';
import test from 'node:test';
import { createCarthecaClient } from '../cartheca-client.mjs';

test('Cartheca walks the index and reads an exact unordered pair once', async () => {
  const identifier = suffix => `00000000-0000-4000-8000-00000000000${suffix}`;
  const [a, b, deckId, otherId, spell, sideboard] = Array.from({ length: 6 }, (_, index) => identifier(index + 1));
  const commanders = [{ name: 'A', oracleId: a }, { name: 'B', oracleId: b }];
  const paths = [];
  const get = createCarthecaClient({ pause: async () => {}, fetchImpl: async url => {
    paths.push(url);
    if (url.endsWith('page=1')) return Response.json({ data: [{ id: otherId, format: 'commander', commanders: commanders.slice(0, 1) }], meta: { hasMore: true } });
    if (url.endsWith('page=2')) return Response.json({ data: [{ id: deckId, format: 'commander', commanders }], meta: { hasMore: false } });
    assert.ok(url.endsWith('/' + deckId));
    const row = (oracleId, board = 'mainboard') => ({ oracleId, board, name: 'Card' });
    return Response.json({ data: { id: deckId, name: 'Food deck', commanders, tags: ['Food', 'FOOD'],
      cards: [row(a), row(b), row(spell), row(spell), row(sideboard, 'sideboard')] } });
  } });
  const usage = await get(['B', 'A']);
  assert.deepEqual(usage, { total: 1, decks: [{ name: 'Food deck', tags: ['food'],
    cards: [[spell, 'Card']], url: `https://cartheca.com/builder.html?deck=${deckId}` }] });
  assert.deepEqual(await get(['A', 'B']), usage);
  assert.equal(paths.length, 3);
});
