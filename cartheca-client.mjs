import { ORACLE_ID } from './public/printing-scan.js';

const root = 'https://cartheca.com/api/v1/decks';
const ttl = 15 * 60_000;
const scope = names => JSON.stringify(names.map(name => name.trim().normalize('NFC').toLowerCase()).sort());

export function createCarthecaClient({ fetchImpl = fetch, now = Date.now, pause = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  let index, queue = Promise.resolve(), nextRequest = 0, cooldownUntil = 0;
  const cohorts = new Map();
  const request = suffix => {
    const task = queue.then(async () => {
      if (cooldownUntil > now()) throw Error('Cartheca rate limit.');
      if (nextRequest > now()) await pause(nextRequest - now());
      nextRequest = now() + 550;
      const response = await fetchImpl(root + suffix, { redirect: 'error', signal: AbortSignal.timeout(6000), headers: { Accept: 'application/json' } });
      if (response.status === 429) {
        const delay = Number(response.headers.get('Retry-After'));
        cooldownUntil = now() + (Number.isFinite(delay) && delay > 0 ? delay * 1000 : 60_000);
      }
      if (!response.ok) throw Error('Cartheca is unavailable.');
      return response.json();
    });
    queue = task.catch(() => {});
    return task;
  };

  function getIndex() {
    if (index && now() - index.at < ttl) return index.result;
    const result = (async () => {
      const decks = new Map();
      for (let page = 1; page <= 10; page++) {
        const { data, meta } = await request(`?format=commander&pageSize=200&page=${page}`);
        if (!Array.isArray(data) || typeof meta?.hasMore !== 'boolean') throw Error('Incomplete Cartheca index.');
        for (const deck of data) {
          if (deck?.format === 'commander' && ORACLE_ID.test(deck.id ?? '') && Array.isArray(deck.commanders) &&
              deck.commanders.every(card => typeof card?.name === 'string')) decks.set(deck.id, deck);
        }
        if (!meta.hasMore) return [...decks.values()];
      }
      throw Error('Cartheca index exceeds the scan limit.');
    })();
    index = { at: now(), result };
    return result;
  }

  return function commanderUsage(commanders) {
    const key = scope(commanders), cached = cohorts.get(key);
    if (cached && now() - cached.at < ttl) return cached.result;
    const result = (async () => {
      const matching = (await getIndex()).filter(deck => scope(deck.commanders.map(card => card.name)) === key);
      matching.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || a.id.localeCompare(b.id));
      const decks = [];
      for (const summary of matching.slice(0, 12)) {
        const { data } = await request('/' + summary.id);
        if (data?.id !== summary.id || !Array.isArray(data.cards) || !Array.isArray(data.commanders) ||
            scope(data.commanders.map(card => card.name)) !== key) throw Error('Cartheca cohort changed during lookup.');
        const leaders = new Set(data.commanders.map(card => card.oracleId?.toLowerCase()));
        const cards = new Map();
        for (const card of data.cards) {
          if (card?.board !== 'mainboard') continue;
          if (!ORACLE_ID.test(card.oracleId ?? '') || typeof card.name !== 'string' || !card.name.trim()) throw Error('Incomplete Cartheca deck.');
          const id = card.oracleId.toLowerCase();
          if (!leaders.has(id)) cards.set(id, card.name);
        }
        if (!cards.size) throw Error('Empty Cartheca mainboard.');
        const tags = Array.isArray(data.tags) ? [...new Set(data.tags.filter(tag => typeof tag === 'string' && tag.trim()).map(tag => tag.trim().toLowerCase()))] : [];
        decks.push({ name: typeof data.name === 'string' ? data.name : 'Published deck', tags,
          url: 'https://cartheca.com/builder.html?deck=' + summary.id, cards: [...cards] });
      }
      return { decks, total: matching.length };
    })();
    cohorts.set(key, { at: now(), result });
    if (cohorts.size > 100) cohorts.delete(cohorts.keys().next().value);
    return result;
  };
}
