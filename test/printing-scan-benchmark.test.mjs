import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cheapestPrintings } from '../public/deck-prices.js';
import { createScryfallClient } from '../scryfall-client.mjs';

test('a full-deck printing scan preserves minima and bounds upstream work', async t => {
  const cards = Array.from({ length: 96 }, (_, index) => ({
    oracle_id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    name: `Card ${index + 1}`,
    games: ['paper'],
    finishes: ['nonfoil'],
    lang: 'en',
  }));
  const catalog = cards.flatMap((card, index) => Array.from({ length: index === 0 ? 190 : index % 8 + 1 }, (_, copy) => ({
    ...card,
    id: `${card.oracle_id}-${copy}`,
    prices: { eur: index === 95 ? null : copy === 0 ? '0.25' : '9.00' },
  })).reverse());
  let now = 0, requests = 0, fetchTime = 0;
  const scryfall = createScryfallClient({
    now: () => now,
    sleep: async ms => { now += ms; },
    fetchImpl: async url => {
      requests++;
      now += 80;
      fetchTime += 80;
      const { searchParams } = new URL(url);
      const ids = new Set([...searchParams.get('q').matchAll(/oracleid:([\da-f-]+)/g)].map(([, id]) => id));
      const matching = catalog.filter(card => ids.has(card.oracle_id));
      const start = (Number(searchParams.get('page')) - 1) * 175;
      return { ok: true, json: async () => ({ data: matching.slice(start, start + 175), has_more: start + 175 < matching.length }) };
    },
  });
  const deck = [...cards, cards[0], cards[5]];
  const scan = async label => {
    const start = performance.now(), before = { now, requests, fetchTime };
    const quotes = await cheapestPrintings(deck, (query, page) => {
      const q = Array.isArray(query) ? query.map(id => `oracleid:${id}`).join(' OR ') : query;
      return scryfall('/cards/search?' + new URLSearchParams({ q, page }));
    });
    t.diagnostic(`${label}: ${requests - before.requests} upstream requests, ${now - before.now} ms modeled upstream time (${fetchTime - before.fetchTime} ms fetch + pacing), ${(performance.now() - start).toFixed(1)} ms local execution`);
    assert.equal(quotes.size, cards.length);
    for (const [index, card] of cards.entries()) assert.equal(quotes.get(card.oracle_id)?.cents, index === 95 ? undefined : 25);
  };
  await scan('cold');
  const coldRequests = requests;
  await scan('warm');
  assert.equal(requests, coldRequests);
  assert.ok(coldRequests <= 12, `Expected at most 12 cold requests, got ${coldRequests}`);
});
