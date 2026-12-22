import { rulesIdentity } from './public/core.js';
import { ORACLE_ID } from './public/printing-scan.js';

const endpoint = 'https://api.recommander.cards/public-release/api/decks/recommend/top';
const cacheAge = 5 * 60_000;
const cardLimit = 75;
const invalidCommanders = () => Object.assign(Error('Send one or two distinct commander names.'), { status: 400 });

export function parseRecommendationCommanders(payload) {
  const names = payload?.commanders;
  if (!Array.isArray(names) || names.length < 1 || names.length > 2 || Object.keys(payload).length !== 1 ||
      names.some(name => typeof name !== 'string' || !name.trim() || name.trim().length > 150)) throw invalidCommanders();
  const commanders = names.map(name => name.trim().normalize('NFC'));
  if (new Set(commanders.map(name => name.toLowerCase())).size !== commanders.length) throw invalidCommanders();
  return commanders;
}

export function createRecommanderClient({ scryfall, fetchImpl = fetch, now = Date.now }) {
  const cache = new Map(), pending = new Map();
  let blockedUntil = 0;
  let blockedStatus;
  const unavailable = () => Object.assign(Error('Recommander is temporarily unavailable.'), { status: 502 });
  const cooldown = () => Object.assign(Error('Recommander asked Arcana to wait before retrying.'), {
    status: blockedStatus, retryAfter: Math.ceil((blockedUntil - now()) / 1000),
  });

  async function fetchRanks([commander, partner]) {
    let response, body;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'ArcanaDeckbuilder/0.1' },
        body: JSON.stringify({ card_format: 'name', commander, ...(partner ? { partner } : {}) }),
        redirect: 'error', signal: AbortSignal.timeout(12_000),
      });
      if (response.status === 429 || response.status === 503) {
        const header = response.headers.get('Retry-After');
        const seconds = Number(header), date = Date.parse(header);
        blockedStatus = response.status;
        blockedUntil = now() + (seconds > 0 ? seconds * 1000 : date > now() ? date - now() : 60_000);
      } else body = await response.json();
    } catch { throw unavailable(); }
    if (response.status === 429 || response.status === 503) throw cooldown();
    if (response.status === 400 && body?.result_code === 'error_invalid_cards') {
      throw Object.assign(Error('Recommander does not recognize this commander selection yet.'), { status: 422 });
    }
    const list = body?.data?.recommendations;
    if (!response.ok || body?.result_code !== 'success' || !Array.isArray(list)) throw unavailable();
    const ranks = new Map();
    for (const [index, entry] of list.slice(0, cardLimit).entries()) {
      if (!ORACLE_ID.test(entry?.oracle_id ?? '') || typeof entry.name !== 'string' || !entry.name.trim()) throw unavailable();
      const oracleId = entry.oracle_id.toLowerCase();
      if (!ranks.has(oracleId)) ranks.set(oracleId, { oracleId, name: entry.name, rank: index + 1 });
    }
    return [...ranks.values()];
  }

  async function addCardDetails(ranks) {
    if (!ranks.length) return { recommendations: ranks };
    const identifiers = ranks.map(({ oracleId }) => ({ oracle_id: oracleId }));
    try {
      const { data } = await scryfall('/cards/collection', { identifiers });
      const cards = new Map(data.flatMap(card => {
        const id = rulesIdentity(card);
        return id ? [[id.toLowerCase(), card]] : (card.card_faces ?? [])
          .filter(face => face.oracle_id).map(face => [face.oracle_id.toLowerCase(), card]);
      }));
      return { recommendations: ranks.map(rank => ({ ...rank, card: cards.get(rank.oracleId) })) };
    } catch {
      return { recommendations: ranks, detailsUnavailable: true };
    }
  }

  return async function recommendations(commanders) {
    const key = JSON.stringify(commanders.map(name => name.toLowerCase()).sort());
    const hit = cache.get(key);
    if (hit && now() - hit.at < cacheAge) return addCardDetails(hit.ranks);
    if (blockedUntil > now()) throw cooldown();
    if (pending.has(key)) return pending.get(key);
    const request = fetchRanks(commanders).then(ranks => {
      cache.delete(key);
      cache.set(key, { ranks, at: now() });
      if (cache.size > 100) cache.delete(cache.keys().next().value);
      return addCardDetails(ranks);
    });
    pending.set(key, request);
    try { return await request; }
    finally { pending.delete(key); }
  };
}
