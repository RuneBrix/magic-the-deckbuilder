import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createScryfallClient } from './scryfall-client.mjs';
import { createSpellbookClient, parseComboDeck } from './spellbook-client.mjs';
import { createBoosterSetLoader } from './booster-sets.mjs';
import { createRecommanderClient, parseRecommendationCommanders, resolveRecommendationCards } from './recommander-client.mjs';
import { createCarthecaClient } from './cartheca-client.mjs';
import { MAX_PRINTING_PAGES, ORACLE_ID, PRINTING_BATCH_SIZE } from './public/printing-scan.js';

const root = path.resolve(fileURLToPath(new URL('./public/', import.meta.url)));
const scryfall = createScryfallClient();
const findCombos = createSpellbookClient();
const boosterSets = createBoosterSetLoader();
const recommendCards = createRecommanderClient({ scryfall });
const communityUsage = createCarthecaClient();

async function deckRecommendations(commanders) {
  const [scores, usage] = await Promise.allSettled([recommendCards(commanders), communityUsage(commanders)]);
  const community = usage.status === 'fulfilled' ? usage.value : null;
  if (scores.status === 'rejected' && !community?.decks.length) throw scores.reason;
  const result = scores.status === 'fulfilled' ? scores.value : { recommendations: [], scoresUnavailable: true };
  if (!community?.decks.length) return { ...result, community };

  const known = new Set(result.recommendations.map(entry => entry.oracleId));
  const extra = new Map();
  for (const deck of community.decks) for (const [oracleId, name] of deck.cards) {
    if (known.has(oracleId)) continue;
    if (!extra.has(oracleId)) extra.set(oracleId, { oracleId, name, count: 0 });
    extra.get(oracleId).count++;
  }
  const additional = [...extra.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en'));
  const candidates = additional.slice(0, 200).map(({ oracleId, name }) => ({ oracleId, name }));
  const resolved = await resolveRecommendationCards(scryfall, candidates);
  return { ...result, community, usageLimited: additional.length > candidates.length,
    detailsUnavailable: Boolean(result.detailsUnavailable || resolved.detailsUnavailable),
    recommendations: [...result.recommendations, ...resolved.recommendations] };
}

async function scanPrintings(search) {
  const ids = (search.get('oracles') ?? '').toLowerCase().split(',');
  const page = Number(search.get('page') ?? 1);
  const scope = search.get('scope');
  if (!['prices', 'sets'].includes(scope) || ids.length > PRINTING_BATCH_SIZE || ids.some(id => !ORACLE_ID.test(id))
    || !Number.isInteger(page) || page < 1 || page > MAX_PRINTING_PAGES) {
    throw Object.assign(Error('Invalid printing scan parameters.'), { status: 400 });
  }
  const group = [...new Set(ids)].sort().map(id => 'oracleid:' + id).join(' OR ');
  const q = `game:paper (${group})` + (scope === 'prices' ? ' lang:en is:nonfoil' : '');
  const params = new URLSearchParams({ q, page, unique: 'prints', order: 'set' });
  if (scope === 'sets') {
    params.set('include_multilingual', 'true');
    params.set('include_variations', 'true');
  }
  try {
    const result = await scryfall('/cards/search?' + params);
    if (!Array.isArray(result?.data) || typeof result.has_more !== 'boolean') throw Error('Printing search returned an incomplete response.');
    return {
      has_more: result.has_more,
      data: scope === 'sets' ? result.data.map(card => ({
        oracle_id: card?.oracle_id,
        card_faces: !card?.oracle_id && Array.isArray(card?.card_faces)
          ? card.card_faces.map(face => ({ oracle_id: face?.oracle_id })) : undefined,
        set: card?.set,
        lang: card?.lang,
        image: card?.image_uris?.normal ?? card?.card_faces?.[0]?.image_uris?.normal,
      })) : result.data,
    };
  } catch (error) {
    if (page === 1 && error.status === 404 && /no cards|0 cards|(?:didn.t|did not) match any cards/i.test(error.message)) return { data: [], has_more: false };
    throw error;
  }
}

async function readApiJson(req, limit, tooLarge) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(Error(tooLarge), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(Error('Invalid JSON request.'), { status: 400 }); }
}

export const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (url.pathname.startsWith('/api/')) {
      res.setHeader('Content-Type', 'application/json');
      let data;
      if (['/api/search', '/api/search-count'].includes(url.pathname) && req.method === 'GET') {
        const q = url.searchParams.get('q')?.trim();
        const page = Number(url.searchParams.get('page') || 1);
        const order = url.searchParams.get('order') || 'edhrec';
        const dir = url.searchParams.get('dir') ?? (order === 'usd' ? 'asc' : null);
        if (!q || q.length > 1500 || !Number.isInteger(page) || page < 1 || page > 1000 || !['name', 'cmc', 'edhrec', 'usd'].includes(order) || (dir !== null && dir !== 'asc' && dir !== 'desc')) throw Object.assign(new Error('Invalid search parameters.'), { status: 400 });
        const params = new URLSearchParams({ q, page, order, unique: 'cards' });
        if (dir !== null) params.set('dir', dir);
        if (url.pathname === '/api/search-count') {
          params.set('page', '1');
          try {
            const result = await scryfall('/cards/search?' + params);
            if (!Number.isSafeInteger(result?.total_cards) || result.total_cards < 0) {
              throw Error('Scryfall did not return a search count.');
            }
            data = { total_cards: result.total_cards };
          } catch (error) {
            if (error.status !== 404 || !/no cards|0 cards|(?:didn.t|did not) match any cards/i.test(error.message)) throw error;
            data = { total_cards: 0 };
          }
        } else data = await scryfall('/cards/search?' + params);
      } else if (url.pathname === '/api/printing-scan' && req.method === 'GET') {
        data = await scanPrintings(url.searchParams);
      } else if (url.pathname === '/api/booster-sets' && req.method === 'GET') {
        data = await boosterSets();
      } else if (url.pathname === '/api/printings' && req.method === 'GET') {
        const oracle = url.searchParams.get('oracle');
        const page = Number(url.searchParams.get('page') || 1);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(oracle || '') || !Number.isInteger(page) || page < 1 || page > 1000) throw Object.assign(new Error('Invalid printing parameters.'), { status: 400 });
        const params = new URLSearchParams({ q: 'oracleid:' + oracle + ' game:paper', page, unique: 'prints', order: 'released', dir: 'desc' });
        if (url.searchParams.get('multilingual') === '1') params.set('include_multilingual','true');
        data = await scryfall('/cards/search?' + params);
      } else if (url.pathname === '/api/collection-sets' && req.method === 'GET') {
        const sets = await scryfall('/sets');
        data = sets.data.map(({code,name,icon_svg_uri})=>({code,name,icon_svg_uri}));
      } else if (url.pathname === '/api/collection' && req.method === 'POST') {
        const payload=await readApiJson(req, 32_000, 'Import is too large.'), key=payload && Object.hasOwn(payload,'ids')?'ids':'names', values=payload?.[key];
        if ((payload?.names!==undefined && payload?.ids!==undefined) || !Array.isArray(values) || !values.length || values.length>75 || values.some(value=>typeof value!=='string' || (key==='ids'?!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value):!value.trim() || value.length>200))) throw Object.assign(new Error('Send 1–75 card names or printing UUIDs, using exactly one list.'), {status:400});
        data = await scryfall('/cards/collection', { identifiers: values.map(value => key==='ids'?{id:value}:{name:value}) });
      } else if (url.pathname === '/api/deck-recommendations' && req.method === 'POST') {
        res.setHeader('Cache-Control', 'no-store');
        if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw Object.assign(Error('Expected a JSON request.'), { status: 415 });
        data = await deckRecommendations(parseRecommendationCommanders(await readApiJson(req, 4096, 'Commander lookup is too large.')));
      } else if (url.pathname === '/api/commander-combos' && req.method === 'POST') {
        res.setHeader('Cache-Control', 'no-store');
        if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw Object.assign(Error('Expected a JSON request.'), { status: 415 });
        const deck = parseComboDeck(await readApiJson(req, 72_000, 'Deck is too large to check for combos.'));
        if (!deck) throw Object.assign(Error('Invalid card identities or quantities for combo check.'), { status: 400 });
        data = await findCombos(deck);
      } else throw Object.assign(new Error('Endpoint not found.'), { status: 404 });
      res.end(JSON.stringify(data));
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    const content = await readFile(file);
    res.setHeader('Content-Type', ({ '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.ttf': 'font/ttf' })[path.extname(file)] || 'application/octet-stream');
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch (error) {
    if(error.retryAfter)res.setHeader('Retry-After',String(error.retryAfter));
    res.writeHead(error.status || (error.code === 'ENOENT' ? 404 : 502), { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: error.message === 'fetch failed' ? 'Cannot reach Scryfall. Check your internet connection, then try again.' : error.message,...(error.retryAfter?{retryAfter:error.retryAfter}:{}) }));
  }
}).listen(Number(process.env.PORT || 3000), '127.0.0.1', () => console.log('Arcana is ready at http://localhost:' + server.address().port));
