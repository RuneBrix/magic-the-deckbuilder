const COUNT_TTL = 300_000;
const CACHE_LIMIT = 128;

// Let one request finish before starting another. A cancelled browser fetch would
// still leave the upstream request in the server's shared Scryfall queue.
export function createFunctionCounts(fetchCount) {
  const cache = new Map();
  let targets = new Map(), unavailable = new Set(), key = '', timer, ready = false, running = false, pausedUntil = 0;

  function paint() {
    const now = Date.now();
    for (const [query, labels] of targets) {
      const cached = cache.get(query);
      if (cached?.expires <= now) cache.delete(query);
      const count = cache.get(query)?.count;
      for (const { node, selected } of labels) {
        let text = 'Checking matches…';
        if (count !== undefined) text = `${count.toLocaleString()} ${count === 1 ? 'match' : 'matches'}${selected ? '' : ' if added'}`;
        else if (unavailable.has(query) || pausedUntil > now) text = 'Count unavailable';
        if (node.textContent !== text) node.textContent = text;
      }
    }
  }

  async function load() {
    if (!ready || running || pausedUntil > Date.now()) return;
    const query = [...targets.keys()].find(q => !cache.has(q) && !unavailable.has(q));
    if (!query) return;
    const startedFor = key;
    running = true;
    try {
      const count = await fetchCount(query);
      if (!Number.isSafeInteger(count) || count < 0) throw Error('Search count unavailable.');
      cache.set(query, { count, expires: Date.now() + COUNT_TTL });
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    } catch (error) {
      if (error.status === 429) pausedUntil = Date.now() + 1000 * (Number(error.retryAfter) || 60);
      // Stop after a transport or gateway failure until the player changes the view.
      if (error.status === undefined || error.status >= 500) {
        if (key === startedFor) unavailable = new Set(targets.keys());
      } else if (targets.has(query)) unavailable.add(query);
    } finally {
      running = false;
      paint();
      void load();
    }
  }

  return function show(next) {
    targets = next;
    const nextKey = JSON.stringify([...targets.keys()]);
    if (key !== nextKey) {
      key = nextKey;
      unavailable = new Set();
      ready = false;
      clearTimeout(timer);
      if (targets.size) timer = setTimeout(() => { ready = true; void load(); }, 280);
    }
    paint();
    void load();
  };
}
