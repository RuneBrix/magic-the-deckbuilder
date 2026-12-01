export { parseImport } from './deck-import.js';
export { readCollectionCsv, COLLECTION_COLUMNS, collectionUploadFormat, prepareCollectionUpload, parseCollectionImport, normalizeEdition } from './collection-import.js';
import { COMMANDER_BRACKETS } from './commander-brackets.js';
export { COMMANDER_BRACKETS };
import { TAG_CATALOG } from './tag-catalog.js';
import { replaceCondition, searchOptions } from './search.js';
import { commanderRules, companionRules, companionCapable } from './construction-rules.js';
export { companionCapable };
export { parseQuery, replaceCondition, conditionQuery, SEARCH_FAMILIES, COST_SYMBOLS, MAX_COST_AMOUNT } from './search.js';
export { TAG_CATALOG };
export const FORMATS = ['commander', 'standard', 'modern', 'pioneer', 'pauper', 'legacy', 'vintage'];
export const TAGS = [
  ['ramp', 'Ramp', 'Make more mana'],
  ['draw', 'Card draw', 'Keep your hand full'],
  ['removal', 'Removal', 'Answer a threat'],
  ['sweeper', 'Board wipes', 'Reset the battlefield'],
  ['counterspell', 'Counterspells', 'Stop a spell'],
  ['repeatable-token-generator', 'Repeatable tokens', 'Build a board over time'],
  ['lifegain', 'Lifegain', 'Gain life'],
  ['reanimate', 'Reanimation', 'Return cards from your graveyard'],
  ['sacrifice-outlet', 'Sacrifice', 'Turn permanents into value'],
  ['flicker', 'Blink', 'Exile and return'],
  ['tutor', 'Tutors', 'Find the right card'],
  ['protection', 'Protection', 'Keep your threats safe'],
];
export const tagById = new Map(TAG_CATALOG.tags.map(t => [t.id, t]));
const FUNCTION_LABELS = new Map([...TAGS.map(([id,label])=>[id,label]),
  ['pillowfort','Protection'],['cost-reducer','Ramp'],['card-advantage','Card advantage'],['combat-manipulation','Combat control'],['untapper','Untap']]);
const DESCRIPTIVE_TAGS = new Set(['activated-ability','card-names','cycle','draft-signpost','flavors-of-vanilla','triggered-ability','type-errata']);
const COLOR_EFFECT_TAG = /^(white|blue|black|red|green|colorless)-effect$/;
export function functionMemberships(card) {
  const identity = typeof card.oracle_id === 'string' && card.oracle_id.toLowerCase();
  const memberships = TAG_CATALOG.memberships ?? {};
  return Object.hasOwn(memberships, identity) ? memberships[identity].map(index => TAG_CATALOG.tags[index]) : [];
}
export function broadFunctionTags(memberships, tags = tagById) {
  const scores = new Map();
  for (const id of new Set(memberships)) {
    if (!tags.has(id)) continue;
    const pending = new Map([[id, 0]]), roots = new Map();
    // Insertion order visits parents breadth-first and counts each root once per direct tag.
    for (const [ancestor, distance] of pending) {
      const parents = tags.get(ancestor).parents.filter(parent => tags.has(parent) && !COLOR_EFFECT_TAG.test(parent));
      if (!parents.length) roots.set(ancestor, distance);
      for (const parent of parents) if (!pending.has(parent)) pending.set(parent, distance + 1);
    }
    if (!roots.size) roots.set(id, 0);
    for (const [root, distance] of roots) {
      const score = scores.get(root) ?? { id: root, support: Number(FUNCTION_LABELS.has(root)), depth: 0 };
      score.support++;
      score.depth = Math.max(score.depth, distance);
      scores.set(root, score);
    }
  }
  const descriptive = id => DESCRIPTIVE_TAGS.has(id) || COLOR_EFFECT_TAG.test(id);
  return [...scores.values()].sort((a,b) => Number(descriptive(a.id)) - Number(descriptive(b.id))
    || b.support - a.support || b.depth - a.depth || a.id.localeCompare(b.id, 'en')).map(({id})=>id);
}
export function suggestedFunctions(card) {
  if ((!card.layout || card.layout==='normal') && !card.card_faces?.length && !card.type_line?.includes('//') && isLand(card)) return ['Land'];
  const labels = broadFunctionTags(functionMemberships(card).map(({id})=>id)).map(id => {
    const name = id.replaceAll('-', ' ');
    return FUNCTION_LABELS.get(id) ?? name[0].toUpperCase() + name.slice(1);
  });
  return [...new Set(labels)];
}
export function unassignedFunctionSuggestions(deck) {
  return deck.cards.filter(entry=>entry.tags.length===0).flatMap(entry=>{
    const primary=suggestedFunctions(entry.card)[0];
    return primary?[{key:entryKey(entry),name:entry.card.name,primary,zone:zoneFor(entry),qty:entry.qty}]:[];
  });
}
const normalizeTag = value => value.trim().toLowerCase().replace(/[-_\s]+/g, ' ');
export function findTags(value) {
  const q = normalizeTag(value);
  const terms = t => [t.id, ...t.aliases, ...TAGS.filter(([id]) => id === t.id).flatMap(([,label,desc]) => [label, desc])];
  const rank = t => terms(t).some(s => normalizeTag(s) === q) ? 0 : 1;
  return TAG_CATALOG.tags.filter(t => terms(t).some(s => normalizeTag(s).includes(q)))
    .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id, 'en'));
}
export function resolveTag(value) {
  const q = normalizeTag(value);
  return tagById.get(value.trim().toLowerCase()) || TAG_CATALOG.tags.find(t => t.aliases.some(a => normalizeTag(a) === q));
}
export const count = deck => deck.cards.reduce((sum, e) => sum + e.qty, 0);
export const ZONES = { main: 'Main deck', sideboard: 'Sideboard', command: 'Command zone', maybeboard: 'Maybeboard' };
export const DEFAULT_BUDGET_ZONES = Object.freeze(['main','command','sideboard']);
const BUDGET_ZONE_ORDER = [...DEFAULT_BUDGET_ZONES,'maybeboard'];
export const zoneFor = entry => entry.zone ?? (entry.commander ? 'command' : 'main');
const deckCardIdentity = card => card.oracle_id || card.id;
export const entryKey = entry => JSON.stringify([deckCardIdentity(entry.card), zoneFor(entry), ...(entry.finish === undefined ? [] : [entry.card.id, entry.finish])]);
export const deckCardCopies = (deck, card, zone) => deck?.cards.reduce((total, entry) =>
  total + (deckCardIdentity(entry.card) === deckCardIdentity(card) && (zone === undefined || zoneFor(entry) === zone) ? entry.qty : 0), 0) ?? 0;
const variantKey = entry => JSON.stringify([deckCardIdentity(entry.card), zoneFor(entry), entry.card.id, entry.finish ?? defaultDeckFinish(entry.card)]);
function matchingEntry(deck, candidate, except, allowLegacyFallback=true) {
  const variant=variantKey(candidate);
  return deck.cards.find(entry=>entry!==except && variantKey(entry)===variant)
    || (allowLegacyFallback && candidate.finish===undefined && deck.cards.find(entry=>entry!==except && entryKey(entry)===entryKey(candidate)));
}
export const zoneCount = (deck, zone) => count({ cards: deck.cards.filter(e => zoneFor(e) === zone) });
export function setCompanion(deck, key) {
  const entry = key === null ? null : deck.cards.find(entry => entryKey(entry) === key);
  if (key !== null && (!entry || zoneFor(entry) !== 'sideboard' || !companionCapable(entry.card))) throw Error('Choose a companion-capable card from the Sideboard / outside-game area.');
  for (const card of deck.cards) delete card.companion;
  if (entry) entry.companion = true;
}
export function moveEntry(deck, key, zone, {preservePrinting=false}={}) {
  if (typeof zone !== 'string' || !Object.hasOwn(ZONES, zone)) throw Error('Unknown deck zone.');
  const entry = deck.cards.find(e => entryKey(e) === key);
  if (!entry || zoneFor(entry) === zone) return entry;
  const destination = {...entry,zone};
  const target = matchingEntry(deck, destination, entry, !preservePrinting);
  if (deckCardCopies(deck, entry.card, zone) + entry.qty > 500) throw Error('Maximum 500 copies per card in a zone. Nothing moved.');
  if (preservePrinting && !target && entry.finish === undefined && deck.cards.some(other => entryKey(other) === entryKey(destination))) {
    const finish = defaultDeckFinish(entry.card);
    if (!finish) throw Error(`Choose a finish for ${entry.card.name} in its card details before moving it.`);
    entry.finish = finish;
  }
  if (zone !== 'sideboard') delete entry.companion;
  if (target) { target.qty += entry.qty; target.tags = [...new Set([...target.tags, ...entry.tags])]; deck.cards = deck.cards.filter(e => e !== entry); }
  else { entry.zone = zone; entry.commander = zone === 'command'; }
  return target || entry;
}
export function editEntry(deck, key, roles, zone) {
  if (typeof roles !== 'string' || roles.length > 500) throw Error('Use at most 500 characters for functions.');
  const tags=[...new Set(roles.split(',').map(t=>t.trim()).filter(Boolean))];
  if (tags.some(t=>t.length>80)) throw Error('Each function must be 80 characters or fewer. Your text is kept for correction.');
  const entry=deck.cards.find(e=>entryKey(e)===key);
  if (!entry) throw Error('This deck entry no longer exists. Reopen the card from your deck.');
  const other=zoneFor(entry)===zone?null:matchingEntry(deck,{...entry,zone},entry);
  const otherTags=other?[...other.tags]:[];
  moveEntry(deck,key,zone);
  const moved=other || entry;
  moved.tags=other?[...new Set([...otherTags,...tags])]:tags;
  return moved;
}
export function assignEntryFunction(deck, key, name) {
  if(typeof name!=='string' || name.trim().length>80 || name.includes(','))throw Error('Use one function name of at most 80 characters, without commas.');
  const entry=deck.cards.find(e=>entryKey(e)===key);
  if(!entry)throw Error('This card entry no longer exists.');
  name=name.trim();
  if(name===entry.tags[0])return entry;
  entry.tags=[name,...entry.tags.filter(t=>t && t!==name)];
  return entry;
}
export const isReservedFunctionGroup = name => /^(unassigned|lands?)$/i.test(name.trim());
export function renameFunctionGroup(deck, zone, previous, name) {
  name = typeof name === 'string' ? name.trim() : '';
  if (!name || name.length > 80 || name.includes(',')) throw Error('Enter a function name of up to 80 characters, without commas.');
  if (isReservedFunctionGroup(previous) || isReservedFunctionGroup(name)) throw Error('Land, Lands and Unassigned are reserved group names.');
  if (name === previous) throw Error('Enter a different function name.');
  const inZone = deck.cards.filter(entry => zoneFor(entry) === zone);
  const group = inZone.filter(entry => entry.tags[0] === previous);
  if (!group.length || zone === 'command') throw Error('This function group is no longer available.');
  if (inZone.some(entry => entry.tags[0] !== previous && entry.tags[0]?.trim().toLowerCase() === name.toLowerCase())) {
    throw Error('That function group already exists in this zone. Choose a different name.');
  }
  for (const entry of group) entry.tags = [name, ...entry.tags.slice(1).filter(tag => tag !== name)];
  return name;
}
export function copyEntryToDeck(source, key, target, qty, zone, selection) {
  if(source===target || source.id===target.id)throw Error('Choose another deck.');
  const entry=source.cards.find(e=>entryKey(e)===key);
  if(!entry)throw Error('This card entry no longer exists.');
  const card=selection?.card && selection.card.id!==entry.card.id ? validatePrinting(entry.card,selection.card) : entry.card;
  return addDeckCopies(target,card,qty,zone,selection?.finish ?? entry.finish,selection?.primary,entry.tags);
}
export function addDeckCopies(deck, card, qty, zone, finish, primary='', inheritedTags=[]) {
  if(!Number.isInteger(qty) || qty<1 || qty>500)throw Error('Choose 1–500 copies.');
  if(typeof zone!=='string' || !Object.hasOwn(ZONES,zone))throw Error('Choose a destination zone.');
  finish ??= Array.isArray(card.finishes) && card.finishes.length ? deckFinishOptions(card)[0] : undefined;
  if(finish!==undefined && !deckFinishOptions(card).includes(finish))throw Error('Choose a finish available for this printing.');
  if(typeof primary!=='string' || primary.trim().length>80 || primary.includes(','))throw Error('Use one function name of up to 80 characters, without commas.');
  if(deckCardCopies(deck,card,zone)+qty>500)throw Error('Maximum 500 copies per card and zone. Nothing added.');
  const candidate={card,qty,tags:[],zone,...(finish===undefined?{}:{finish})};
  const found=matchingEntry(deck,candidate);
  if(!found && deck.cards.length>=1000)throw Error('Maximum 1000 card entries per deck. Nothing added.');
  const memberships=[...new Set([...(found?.tags ?? []),...inheritedTags])];
  if(!found && !memberships.length)memberships.push(...suggestedFunctions(card).slice(0,1));
  const tags=primary.trim()?[primary.trim(),...memberships.filter(tag=>tag && tag!==primary.trim())]:memberships;
  if(found){
    found.qty+=qty;found.tags=tags;
    if(finish!==undefined)found.finish=finish;
    return found;
  }
  candidate.card=structuredClone(card);
  candidate.tags=tags;
  deck.cards.push(candidate);
  return candidate;
}
export function removeCardCopies(deck, key) {
  const entry=deck.cards.find(e=>entryKey(e)===key);
  if(!entry)throw Error('This card entry no longer exists.');
  const identity=entry.card.oracle_id || entry.card.id;
  const matches=e=>(e.card.oracle_id || e.card.id)===identity;
  const removed=count({cards:deck.cards.filter(matches)});
  deck.cards=deck.cards.filter(e=>!matches(e));
  return removed;
}
export function validatePrinting(original, printing) {
  if (printing?.layout==='reversible_card' && !printing.oracle_id && printing.card_faces?.length && printing.card_faces.every(f=>f.oracle_id===original.oracle_id)) {
    const face=printing.card_faces[0];
    printing={...printing,oracle_id:original.oracle_id,name:original.name,type_line:face.type_line,cmc:face.cmc,colors:face.colors || original.colors,color_identity:original.color_identity,oracle_text:face.oracle_text,mana_cost:face.mana_cost,power:face.power,toughness:face.toughness,loyalty:face.loyalty};
  }
  if (!original.oracle_id || printing?.oracle_id!==original.oracle_id) throw Error('This printing does not match the card’s rules identity.');
  validateBackup([{id:'printing',name:'Printing',format:'commander',cards:[{card:printing,qty:1,tags:[],zone:'main'}]}]);
  return printing;
}
export function setEntryPrinting(deck, key, printing, finish) {
  const entry=deck.cards.find(e=>entryKey(e)===key);
  if (!entry) throw Error('This deck entry no longer exists. Reopen the card from your deck.');
  if(printing!==entry.card)printing=validatePrinting(entry.card,printing);
  finish ??= entry.finish;
  if(finish!==undefined && !deckFinishOptions(printing).includes(finish))throw Error('Choose a finish available for this printing.');
  if(matchingEntry(deck,{...entry,card:printing,finish},entry))throw Error('This printing and finish already has an entry in this zone. Choose a different version.');
  const {legalities,legalityUpdatedAt}=entry.card;
  const keepLegality=legalities && (!printing.legalityUpdatedAt || legalityUpdatedAt>=printing.legalityUpdatedAt);
  entry.card=keepLegality?{...printing,legalities,...(legalityUpdatedAt?{legalityUpdatedAt}:{})}:printing;
  if(finish!==undefined)entry.finish=finish;
  return entry;
}
export const BRACKETS = {1:'Exhibition',2:'Core',3:'Upgraded',4:'Optimized',5:'cEDH'};
const bracketEntries = deck => deck.cards.filter(entry => ['main','command'].includes(zoneFor(entry)));
export const staleComboData = (timestamp, now=Date.now()) => {
  const age = now - Date.parse(timestamp);
  return !Number.isFinite(age) || age < -86_400_000 || age > 7 * 86_400_000;
};
export function comboDeck(deck) {
  const counts = new Map();
  let missing = false;
  for (const entry of bracketEntries(deck)) {
    const id = entry.card?.oracle_id;
    if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || !Number.isSafeInteger(entry.qty) || entry.qty < 1) {
      missing = true;
      continue;
    }
    const oracle = id.toLowerCase();
    if (!counts.has(oracle)) counts.set(oracle, [oracle, 0, 0]);
    const row = counts.get(oracle);
    row[1] += entry.qty;
    if (zoneFor(entry) === 'command') row[2] += entry.qty;
  }
  return { cards: [...counts.values()].sort(([a], [b]) => a.localeCompare(b)), missing };
}
export function bracketReport(deck, snapshot=COMMANDER_BRACKETS, now=Date.now(), combos) {
  const verified=Date.parse(snapshot?.verifiedAt), age=(now-verified)/86_400_000;
  const available=Boolean(snapshot && Array.isArray(snapshot.names) && snapshot.names.length && snapshot.names.every(n=>typeof n==='string' && n.trim()) && Number.isFinite(age) && age>=-1 && Number.isFinite(snapshot.reviewAfterDays));
  const stale=available && age>snapshot.reviewAfterDays;
  const normalize=name=>name.trim().replaceAll('’',"'").toLowerCase();
  const names=new Map(available?snapshot.names.map(name=>[normalize(name),name]):[]), matches=new Map();
  const entries=bracketEntries(deck);
  for(const entry of entries) {
    if(typeof entry.card?.name!=='string' || !Number.isInteger(entry.qty) || entry.qty<1)continue;
    const name=names.get(normalize(entry.card.name.split(' // ')[0]));
    if(name){const item=matches.get(name)||{name,qty:0,zones:[]};item.qty+=entry.qty;if(!item.zones.includes(zoneFor(entry)))item.zones.push(zoneFor(entry));matches.set(name,item);}
  }
  const count=[...matches.values()].reduce((sum,m)=>sum+m.qty,0);
  const missing=entries.some(e=>typeof e.card?.name!=='string' || !e.card.name.trim() || !Number.isInteger(e.qty) || e.qty<1);
  const canSuggest=available && !stale && !missing && deck.format==='commander' && entries.length>0;
  const freshCombos=combos && !staleComboData(combos.timestamp,now);
  let suggestion=null;
  if(canSuggest) {
    if(count>3) suggestion={bracket:4,reason:'More than three Game Changers.'};
    else if(freshCombos && combos.early) suggestion={bracket:4,reason:'A known early two-card infinite combo.'};
    else if(freshCombos && !combos.incomplete && !combos.uncertain) suggestion={bracket:3,reason:'At most three Game Changers and no known early two-card infinite combo.'};
  }
  const provisional=canSuggest && !suggestion && (!freshCombos || (combos.incomplete===true && !combos.uncertain));
  return {available,stale,missing,count,matches:[...matches.values()],suggestion,provisional,hasPlayingCards:entries.length>0};
}
// One primary group per entry; multi-type filters still recognize every type on the deck-facing side.
const TYPE_PRIORITY=['Land','Creature','Planeswalker','Instant','Sorcery','Artifact','Enchantment','Battle','Conspiracy','Dungeon','Phenomenon','Plane','Scheme','Vanguard','Kindred'];
export function deckTypeLine(card) {
  if(card.layout==='split')return card.type_line || card.card_faces?.map(f=>f.type_line || '').join(' // ') || '';
  return card.card_faces?.[0]?.type_line || card.type_line?.split(' // ')[0] || '';
}
export function cardTypes(card) {
  const tokens=deckTypeLine(card).split(' // ').flatMap(line=>line.split(' — ')[0].split(/\s+/)).map(t=>t==='Tribal'?'Kindred':t);
  return TYPE_PRIORITY.filter(type=>tokens.includes(type));
}
export const isLand = card => cardTypes(card).includes('Land');
export const category = card => cardTypes(card)[0] || 'Other';
// The first personal role is primary; keeping the ordered tags preserves legacy backups.
export const primaryRole = entry => entry.tags[0] || 'Unassigned';
export function deckFinishOptions(card) {
  if (!Array.isArray(card.finishes) || !card.finishes.length) return ['regular'];
  return FINISHES.filter(finish=>card.finishes.includes(finish==='regular'?'nonfoil':finish));
}
function defaultDeckFinish(card) {
  const options=deckFinishOptions(card);
  return options.includes('regular')?'regular':options.length===1?options[0]:null;
}
export function selectionCollectionFinish(entry) {
  const finish = entry.finish ?? defaultDeckFinish(entry.card);
  return !entry.card.finishes?.length || deckFinishOptions(entry.card).includes(finish) ? finish : null;
}
const collectionPrintingKey = (card,finish) => JSON.stringify([card.id,finish]);

export function addEntriesToCollection(collection, entries, now=new Date().toISOString()) {
  const next = [...collection];
  const positions = new Map(collection.flatMap((lot,index) => lot.condition ? [] : [[collectionPrintingKey(lot.card,lot.finish),index]]));
  for (const entry of entries) {
    const {card,qty} = entry;
    const finish = selectionCollectionFinish(entry);
    if (!finish) throw Error(`Choose a finish for ${card.name} in its card details before adding it to Collection.`);
    const lotKey = collectionPrintingKey(card,finish), index = positions.get(lotKey);
    if (index !== undefined) {
      const lot = next[index];
      if (lot.qty+qty>9999) throw Error(`Collection can hold up to 9,999 copies of the same lot of ${card.name}.`);
      next[index] = {...lot,qty:lot.qty+qty,updatedAt:now};
    } else {
      if (next.length>=5000) throw Error('Collection can hold up to 5,000 lots.');
      positions.set(lotKey,next.length);
      next.push({card:structuredClone(card),qty,finish,addedAt:now,updatedAt:now});
    }
  }
  return next;
}

export function deckCollectionReview(deck, collection) {
  const owned = new Map(), printings = new Map(), skipped = [];
  for (const lot of collection) {
    const id = collectionPrintingKey(lot.card,lot.finish);
    owned.set(id,(owned.get(id) || 0)+lot.qty);
  }
  for (const entry of deck.cards) {
    const {card,qty} = entry, finish = selectionCollectionFinish(entry);
    const problem = !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(card.id) ? 'Exact printing unknown'
      : !finish ? 'Choose a supported finish in card details' : '';
    if (problem) {
      skipped.push({card,qty,zone:zoneFor(entry),problem});
      continue;
    }
    const id = collectionPrintingKey(card,finish);
    const row = printings.get(id) || {card,finish,qty:0,owned:owned.get(id) || 0};
    row.qty += qty;
    printings.set(id,row);
  }
  return {printings:[...printings.values()],skipped};
}
export const deckCurrency = deck => deck?.currency ?? 'EUR';
export const isBasicLand = card => /\bBasic\b/.test(deckTypeLine(card).split(' — ')[0]) && isLand(card);
export function deckPrintingPrice(card, finish=defaultDeckFinish(card), currency='USD') {
  const base = currency.toLowerCase();
  const field = finish === 'regular' ? base : finish === 'foil' ? base+'_foil' : finish === 'etched' && currency === 'USD' ? 'usd_etched' : null;
  const quote = field ? card.prices?.[field] : null;
  const cents = parseEuroQuote(typeof quote === 'number' ? String(quote) : quote);
  return { finish, field, cents };
}
const numeric = value => typeof value==='number' && Number.isFinite(value) ? value
  : typeof value==='string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim()) && Number.isFinite(Number(value)) ? Number(value) : null;
const combatValue = (card, field) => numeric(card[field] ?? card.card_faces?.[0]?.[field]);
export function deckEntries(deck, { type = '', role = '', search = '', order = 'name' } = {}) {
  const terms=search.trim().toLocaleLowerCase('en').split(/\s+/).filter(Boolean);
  const mode=order.replace(/-desc$/,''), descending=order.endsWith('-desc') || mode==='quantity';
  const value=entry=>{
    const c=entry.card;
    if(mode==='price')return deckPrintingPrice(c,entry.finish,deckCurrency(deck)).cents;
    if(mode==='power' || mode==='toughness')return combatValue(c,mode);
    return mode==='mana'?numeric(c.cmc):mode==='quantity'?entry.qty:null;
  };
  return deck.cards.filter(e=>{
    const text=[e.card.name,deckTypeLine(e.card),category(e.card),primaryRole(e)].join(' ').toLocaleLowerCase('en');
    return (!type || (TYPE_PRIORITY.includes(type)?cardTypes(e.card).includes(type):deckTypeLine(e.card).includes(type))) && (!role || primaryRole(e)===role) && terms.every(term=>text.includes(term));
  }).sort((a,b)=>{
    const av=value(a),bv=value(b);
    // Missing values always sort last, including in descending order.
    const compared=av===null?(bv===null?0:1):bv===null?-1:(av-bv)*(descending?-1:1);
    return compared || a.card.name.localeCompare(b.card.name,'en') || entryKey(a).localeCompare(entryKey(b),'en') || a.card.id.localeCompare(b.card.id,'en');
  });
}
const coloredMana = /^[WUBRG]$/;

export function summarizeColorIdentity(entries) {
  const known = new Set();
  let incomplete = false;
  for (const { card } of entries) {
    const identity = card.color_identity;
    if (Array.isArray(identity) && identity.every(color => typeof color === 'string' && coloredMana.test(color))) {
      for (const color of identity) known.add(color);
    } else {
      incomplete = true;
    }
  }
  return { colors: [...'WUBRG'].filter(color => known.has(color)), incomplete };
}

export function deckIdentity(deck) {
  const entries = deck.cards.filter(e => zoneFor(e) === (deck.format === 'commander' ? 'command' : 'main'));
  return summarizeColorIdentity(entries).colors;
}
export const imageFor = card => card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal;
export function safeUrl(value, image = false) {
  try { const u = new URL(value); return u.protocol === 'https:' && (image ? u.hostname.endsWith('.scryfall.io') || u.hostname === 'cards.scryfall.io' : u.hostname === 'scryfall.com') ? u.href : ''; }
  catch { return ''; }
}
export const oracle = card => card.oracle_text || card.card_faces?.map(f => f.oracle_text).join('\n\n') || '';
const hasOracle = card => typeof card.oracle_text === 'string' || Boolean(card.card_faces?.length && card.card_faces.every(f => typeof f.oracle_text === 'string'));
export function queryFor(f, deck) {
  if(typeof f.query==='string')return f.query.trim()||'game:paper';
  const bits = [f.raw.trim()];
  if (f.name.trim()) bits.push('name:' + JSON.stringify(f.name.trim()));
  if (f.oracle.trim()) bits.push('o:' + JSON.stringify(f.oracle.trim()));
  if (f.type) bits.push('t:' + f.type);
  if (f.mv !== '') bits.push('mv' + f.mvOp + Number(f.mv));
  if (f.cost.trim()) bits.push('m:' + f.cost.trim());
  if (f.colors.length) bits.push('id<=' + f.colors.join(''));
  if (f.tags.length) bits.push('(' + f.tags.map(t => 'otag:' + t).join(f.match === 'any' ? ' OR ' : ' ') + ')');
  if (f.legal && deck) bits.push('f:' + deck.format);
  return bits.filter(Boolean).join(' ') || 'game:paper';
}
export function relaxationOptions(f, deck) {
  if(typeof f.query==='string')return searchOptions(f);
  return [
    ['name', f.name.trim(), `Card name: ${f.name}`],
    ['oracle', f.oracle.trim(), `Oracle phrase: ${f.oracle}`],
    ['type', f.type, `Type: ${f.type}`],
    ['mv', f.mv !== '', `Mana value: ${f.mvOp}${f.mv}`],
    ['cost', f.cost.trim(), `Mana cost: ${f.cost}`],
    ['colors', f.colors.length, `Color identity: ${f.colors.join(', ')}`],
    ['tags', f.tags.length, `Function tags (${f.match}): ${f.tags.join(', ')}`],
    ['legal', f.legal && deck, `Format legality: ${deck?.format}`],
  ].filter(([, active]) => active).map(([key,, label]) => ({ key, label }));
}
export function relaxSearch(f, deck, key) {
  const option = relaxationOptions(f, deck).find(o => o.key === key);
  if (!option) throw Error('Choose an active guided condition to relax.');
  const original = structuredClone(f), relaxed = structuredClone(f);
  if(typeof f.query==='string')return {original,filters:replaceCondition(f,key,''),originalQuery:queryFor(f),query:queryFor(replaceCondition(f,key,'')),label:option.label};
  relaxed[key] = Array.isArray(f[key]) ? [] : key === 'legal' ? false : '';
  return { original, filters: relaxed, originalQuery: queryFor(original, deck), query: queryFor(relaxed, deck), label: option.label };
}
export function stats(deck, { detailed = false } = {}) {
  const result = { total: 0, lands: 0, spells: 0, average: 0, curve: Array(8).fill(0), types: {}, tags: Object.create(null), colors: Object.fromEntries('WUBRGC'.split('').map(c => [c, 0])) };
  const values = detailed ? new Map() : null;
  if (detailed) {
    result.breakdowns = Object.fromEntries(['color', 'type', 'function', 'power', 'toughness', 'rarity'].map(key => [key, new Map()]));
    result.draw = { total: 0, types: new Map(), functions: new Map() };
    result.functions = new Map();
    result.manaCosts = manaDistribution();
    const commanders = deck.format === 'commander' ? deck.cards.filter(entry => zoneFor(entry) === 'command') : [];
    const identityEntries = commanders.length ? commanders : deck.cards.filter(entry => zoneFor(entry) === 'main');
    const { colors, incomplete } = summarizeColorIdentity(identityEntries);
    result.manaSources = { ...manaDistribution(colors), zone: commanders.length ? 'command' : 'main', identityIncomplete: incomplete };
    result.tokens = { references: new Map(), unavailable: 0 };
  }
  let value = 0;
  for (const entry of deck.cards) {
    const zone = zoneFor(entry);
    if (zone !== 'main' && !(zone === 'command' && deck.format === 'commander')) continue;
    const { card, qty, tags = [] } = entry;
    const types = cardTypes(card), type = types[0] || 'Other';
    const storedColors = card.colors ?? card.card_faces?.[0]?.colors;
    const knownColors = Array.isArray(storedColors) ? storedColors.filter(color => typeof color === 'string' && /^[WUBRG]$/.test(color)) : [];
    const colors = knownColors.length ? knownColors : ['C'];
    result.types[type] = (result.types[type] || 0) + qty;
    if(tags[0]) result.tags[tags[0]] = (result.tags[tags[0]] || 0) + qty;
    for (const c of colors) result.colors[c] += qty;
    const primary = detailed ? primaryRole({ tags }) : null;
    if (detailed) {
      if (tags[0]) addWeight(result.functions, primary, qty);
      countMana(card, qty, result.manaCosts, result.manaSources);
      collectTokens(card, qty, result.tokens);
    }
    if (detailed && zone === 'main') {
      result.draw.total += qty;
      addWeight(result.draw.types, type, qty);
      addWeight(result.draw.functions, primary, qty);
    }
    if (type === 'Land') {
      result.lands += qty;
      continue;
    }
    result.spells += qty;
    value += card.cmc * qty;
    const bucket = Math.min(7, Math.max(0, Math.floor(card.cmc)));
    result.curve[bucket] += qty;
    if (detailed) {
      addWeight(values, card.cmc, qty);
      const groups = {
        color: [...new Set(colors)], type: types.length ? types : ['Other'], function: [primary],
        power: [combatValue(card, 'power') ?? 'No fixed value'], toughness: [combatValue(card, 'toughness') ?? 'No fixed value'],
        rarity: [typeof card.rarity === 'string' && card.rarity.trim() ? card.rarity.trim() : 'Unknown'],
      };
      for (const [key, labels] of Object.entries(groups)) {
        const breakdown = result.breakdowns[key];
        for (const label of labels) {
          if (!breakdown.has(label)) breakdown.set(label, Array(8).fill(0));
          breakdown.get(label)[bucket] += qty;
        }
      }
    }
  }
  result.total = result.lands + result.spells;
  result.average = result.spells ? value / result.spells : 0;
  if (detailed) {
    result.manaValue = value;
    result.median = weightedMedian(values, result.spells);
  }
  return result;
}

const manaDistribution = (colors = [...'WUBRG']) => ({ colors: Object.fromEntries(colors.map(color => [color, 0])), unavailable: 0 });

export function cardManaCosts(card) {
  return typeof card.mana_cost === 'string' ? [card.mana_cost] : card.card_faces?.map(face => face.mana_cost) ?? [];
}

function countMana(card, qty, costs, sources) {
  const manaCosts = cardManaCosts(card);
  if (!manaCosts.length || manaCosts.some(cost => typeof cost !== 'string')) costs.unavailable += qty;
  for (const cost of manaCosts.filter(value => typeof value === 'string')) {
    for (const [, symbol] of cost.matchAll(/\{([^{}]+)\}/g)) {
      const options = [...new Set(symbol.split('/').filter(part => coloredMana.test(part)))];
      for (const color of options) costs.colors[color] += qty / options.length;
    }
  }
  if (Array.isArray(card.produced_mana) && card.produced_mana.every(color => typeof color === 'string' && /^[WUBRGC]$/.test(color))) {
    for (const color of new Set(card.produced_mana)) {
      if (Object.hasOwn(sources.colors, color)) sources.colors[color] += qty;
    }
  } else if (card.produced_mana !== undefined || card.object !== 'card') {
    sources.unavailable += qty;
  }
}

function collectTokens(card, qty, tokens) {
  const parts = card.all_parts;
  if (parts === undefined && card.object === 'card') return;
  if (!Array.isArray(parts)) {
    tokens.unavailable += qty;
    return;
  }
  let incomplete = false;
  for (const part of parts) {
    if (typeof part?.component !== 'string') incomplete = true;
    if (part?.component !== 'token') continue;
    if (typeof part.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(part.id)
        || typeof part.name !== 'string' || !part.name.trim() || typeof part.type_line !== 'string' || !part.type_line.trim()) {
      incomplete = true;
      continue;
    }
    tokens.references.set(part.id.toLowerCase(), { name: part.name, type: part.type_line });
  }
  if (incomplete) tokens.unavailable += qty;
}

function addWeight(groups, key, qty) {
  groups.set(key, (groups.get(key) ?? 0) + qty);
}
function weightedMedian(values, total) {
  const lower = Math.floor((total - 1) / 2), upper = Math.floor(total / 2);
  let cumulative = 0, first;
  for (const [value, qty] of [...values].sort(([a], [b]) => a - b)) {
    cumulative += qty;
    if (cumulative > lower) first ??= value;
    if (cumulative > upper) return first / 2 + value / 2;
  }
  return null;
}
export function drawProbability(total, matching, draws, wanted, comparison) {
  const misses = total - matching;
  const min = Math.max(0, draws - misses), max = Math.min(draws, matching);
  const from = comparison === 'at-most' ? min : wanted;
  const to = comparison === 'at-least' ? max : wanted;
  if (from > max || to < min) return 0;
  if (from <= min && to >= max) return 1;

  // Start at the most likely outcome. Relative weights avoid huge binomial
  // coefficients and underflow from starting at an extreme tail.
  const mode = Math.floor((draws + 1) * (matching + 1) / (total + 2));
  const included = hits => hits >= from && hits <= to;
  let sum = 1, selected = included(mode) ? 1 : 0;
  for (let hits = mode, weight = 1; hits > min; hits--) {
    weight *= hits * (misses - draws + hits) / ((matching - hits + 1) * (draws - hits + 1));
    sum += weight;
    if (included(hits - 1)) selected += weight;
  }
  for (let hits = mode, weight = 1; hits < max; hits++) {
    weight *= (matching - hits) * (draws - hits) / ((hits + 1) * (misses - draws + hits + 1));
    sum += weight;
    if (included(hits + 1)) selected += weight;
  }
  return selected / sum;
}
export function legalityReport(deck) {
  const failed = [], unavailable = [], manual = [];
  const main = zoneCount(deck, 'main'), side = zoneCount(deck, 'sideboard'), command = zoneCount(deck, 'command');
  const commanders = deck.cards.filter(e => zoneFor(e) === 'command');
  if (deck.format === 'commander') {
    if (main + command !== 100) failed.push(`Commander needs exactly 100 cards including the command zone (${main + command}/100).`);
    if (!command) failed.push('Choose a commander from your deck and move it to the command zone.');
    if (commanders.some(e => e.qty !== 1)) failed.push('Each commander must have exactly one copy in the command zone.');
    if (deck.cards.some(entry => zoneFor(entry)==='sideboard' && !entry.companion)) manual.push('Commander has no sideboard. Undesignated outside-game cards are stored for reference and are excluded from construction checks.');
  } else {
    if (main < 60) failed.push(`Main deck needs at least 60 cards (${main}/60); sideboard and command-zone cards do not count.`);
    if (side > 15) failed.push(`Sideboard has ${side} cards; maximum 15.`);
    if (command) failed.push('This constructed format has no command zone. Move those cards to the main deck or sideboard.');
    if (deck.format !== 'modern') manual.push('Only Modern has a supported construction rule set. This format uses shared size and copy checks; verify its format-specific construction rules yourself.');
  }
  const groups = new Map();
  const companion = deck.cards.find(entry => entry.companion === true);
  const starting = deck.cards.filter(entry => zoneFor(entry)==='main' || deck.format==='commander' && zoneFor(entry)==='command');
  const checked = deck.cards.filter(e => zoneFor(e) !== 'maybeboard' && zoneFor(e) !== (deck.format === 'commander' ? 'sideboard' : 'command') || e===companion);
  if (deck.format==='commander') {
    commanderRules(commanders, checked, {failed, unavailable, manual});
    if (companion && starting.some(entry => entry.card.name===companion.card.name)) failed.push(`${companion.card.name}: a Commander companion cannot share a name with a card in the starting deck.`);
    if (companion && companion.qty!==1) failed.push('Store exactly one copy of the designated Commander companion outside the deck.');
  }
  companionRules(companion, starting, deck.format, {failed, unavailable, manual});
  for (const entry of checked) {
    const { card } = entry, name = card.name.toLowerCase();
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(entry);
    const status = card.legalities?.[deck.format];
    if (!status || !['legal','restricted','banned','not_legal'].includes(status) || (status === 'restricted' && deck.format !== 'vintage')) unavailable.push(`${card.name} (${ZONES[zoneFor(entry)]}): legality data unavailable.`);
    else if (status !== 'legal' && status !== 'restricted') failed.push(`${card.name} (${ZONES[zoneFor(entry)]}): ${status.replaceAll('_',' ')} in ${deck.format} according to stored card legality.`);
    if (!hasOracle(card)) unavailable.push(`${card.name}: Oracle text unavailable; copy exceptions and special restrictions cannot be fully checked.`);
  }
  for (const entries of groups.values()) {
    const qty = count({cards:entries}), card = (entries.find(e=>hasOracle(e.card)) || entries[0]).card, text = oracle(card);
    if (deck.format === 'vintage' && entries.some(e => e.card.legalities?.[deck.format] === 'restricted') && qty > 1) { failed.push(`${card.name} is restricted to one copy across zones.`); continue; }
    if (!hasOracle(card)) continue;
    if (/\bBasic\b/.test(card.type_line) || /A deck can have any number of cards named/i.test(text)) continue;
    const special = text.match(/A deck can have up to (\w+) cards named/i);
    let limit = deck.format === 'commander' ? 1 : 4;
    if (special) {
      limit = ({seven:7,nine:9})[special[1].toLowerCase()] || Number(special[1]);
      if (!Number.isInteger(limit) || limit < 1) { manual.push(`${card.name}: unrecognized copy exception requires manual review.`); continue; }
    }
    if (qty > limit) failed.push(`${card.name}: maximum ${limit} copies across ${deck.format === 'commander' ? 'main deck and command zone' : 'main deck and sideboard'} (${qty} stored).`);
  }
  return { failed:[...new Set(failed)], unavailable:[...new Set(unavailable)], manual:[...new Set(manual)] };
}
export function legality(deck) { const report = legalityReport(deck); return [...report.failed, ...report.unavailable]; }
export function exportDeckText(deck, { zones=Object.keys(ZONES), headings=true, quantities=true, missingOnly=false, collection=[] } = {}) {
  return deckExport(deck, {zones, section:headings?'zone':'none', fields:quantities?['quantity','name']:['name'], ownership:missingOnly?'missing':'all', collection}).text;
}

export const DECK_EXPORT_FIELDS = { quantity:'Quantity', name:'Card name', set:'Set', number:'Collector number', finish:'Finish', language:'Language' };
export const EXPORT_SECTIONS = { zone:'Zone', type:'Type', role:'Function' };
const exportCategory = (entry, kind) => kind === 'role' ? primaryRole(entry) : category(entry.card);

function delimitedExportRow(values, separator) {
  return values.map(value => {
    const text = String(value);
    return text.includes(separator) || /["\r\n]/.test(text) ? `"${text.replaceAll('"','""')}"` : text;
  }).join(separator);
}

export function deckExport(deck, {
  zones=Object.keys(ZONES), entries=deck.cards, categoryKind='type', categoryMode='all', categories=[],
  section='zone', sort='stored', format='txt', fields=['quantity','name'], ownership='all', collection=[]
} = {}) {
  if (!fields.length) return {text:'',example:''};
  const metadata = fields.filter(field => field !== 'quantity' && field !== 'name');
  const included = entries.filter(entry => {
    if (!zones.includes(zoneFor(entry))) return false;
    if (categoryMode === 'all') return true;
    return categories.includes(exportCategory(entry,categoryKind)) === (categoryMode === 'include');
  });
  const allocation = ownership === 'all' ? null : new Map(collectionReport({...deck,cards:included,budgetZones:zones},collection)
    .rows.map(row => [row.entry,row[ownership]]));
  const sectionRows = new Map();
  for (const zone of Object.keys(ZONES)) {
    for (const entry of included.filter(entry => zoneFor(entry) === zone)) {
      const qty = allocation ? allocation.get(entry) : entry.qty;
      if (!qty) continue;
      const {card} = entry;
      const label = section === 'zone' ? ZONES[zone] : section === 'none' ? '' : exportCategory(entry,section);
      const finish = entry.finish ?? (card.finishes?.length ? defaultDeckFinish(card) : null);
      const values = { name:card.name, set:String(card.set || '').toUpperCase() || card.set_name || '', number:card.collector_number || '',
        finish:finish === 'regular' ? 'nonfoil' : finish ?? '', language:card.lang || '' };
      const key = JSON.stringify([card.name,...metadata.map(field => values[field])]);
      if (!sectionRows.has(label)) sectionRows.set(label,new Map());
      const rows = sectionRows.get(label);
      if (rows.has(key)) rows.get(key).quantity += qty;
      else rows.set(key,{...values,quantity:qty});
    }
  }
  const sections = [...sectionRows].map(([label, rows]) => [label,[...rows.values()]]);
  if (!sections.length) return {text:'',example:''};
  if (section === 'type' || section === 'role') sections.sort(([a],[b]) => a.localeCompare(b,'en'));
  const byName = (a,b) => a.name.localeCompare(b.name,'en');
  for (const [,rows] of sections) {
    if (sort === 'name') rows.sort(byName);
    if (sort === 'quantity') rows.sort((a,b) => b.quantity-a.quantity || byName(a,b));
  }

  const csv = format === 'csv';
  const plain = !csv && !metadata.length;
  const sectionColumn = csv && section !== 'none';
  const delimiter = csv ? ',' : '\t';
  const newline = csv ? '\r\n' : '\n';
  const header = plain ? [] : [delimitedExportRow([
    ...(sectionColumn ? [EXPORT_SECTIONS[section]] : []), ...fields.map(field => DECK_EXPORT_FIELDS[field])
  ],delimiter)];
  const plainCell = value => /[\r\n]/.test(value) ? delimitedExportRow([value],delimiter) : value;
  const renderRow = (label,row) => {
    const values = fields.map(field => row[field]);
    if (plain) return values.map(plainCell).join(' ');
    return delimitedExportRow(sectionColumn ? [label,...values] : values,delimiter);
  };
  const renderSection = (label,rows) => [
    ...(!csv && label ? [plain ? plainCell(label) : delimitedExportRow([label],delimiter)] : []),
    ...(csv ? [] : header), ...rows.map(row => renderRow(label,row))
  ].join(newline);
  const [firstLabel,firstRows] = sections[0];
  const csvHeader = csv ? header : [];
  return {
    text:[...csvHeader,sections.map(([label,rows]) => renderSection(label,rows)).join(csv ? newline : '\n\n')].join(newline),
    example:[...csvHeader,renderSection(firstLabel,firstRows.slice(0,1))].join(newline)
  };
}
export function resolveImport(parsed, cards) {
  const entries=[], problems=[];
  for (const p of parsed) {
    const name=p.name.toLowerCase();
    const fullNames=cards.filter(c=>c.name.toLowerCase()===name);
    const matches=fullNames.length?fullNames:cards.filter(c=>c.card_faces?.some(f=>f?.name?.toLowerCase()===name));
    const identities=new Set(matches.map(c=>c.oracle_id||c.id));
    if (identities.size!==1) { problems.push({name:p.name,reason:identities.size?'Ambiguous name':'Not found'}); continue; }
    entries.push({card:matches[0],qty:p.qty,tags:[],zone:p.zone||'main'});
  }
  return {entries,problems};
}
export function validateBackup(data) {
  if (!Array.isArray(data) || data.length > 200) throw new Error('Invalid deck backup.');
  const ids = new Set();
  for (const d of data) {
    if (!d || typeof d.id !== 'string' || ids.has(d.id) || typeof d.name !== 'string' || d.name.length > 100 || !FORMATS.includes(d.format) || !Array.isArray(d.cards) || d.cards.length > 1000) throw new Error('Invalid deck backup.');
    if (d.bracket !== undefined && (!Number.isInteger(d.bracket) || !Object.hasOwn(BRACKETS,d.bracket))) throw Error('Invalid assigned Commander bracket.');
    if (d.budgetCents !== undefined && (!Number.isInteger(d.budgetCents) || d.budgetCents < 0 || d.budgetCents > 100_000_000)) throw Error('Invalid deck budget.');
    if (d.currency !== undefined && !['EUR','USD'].includes(d.currency)) throw Error('Invalid deck currency.');
    if (d.budgetBasis !== undefined && !['missing','full'].includes(d.budgetBasis)) throw Error('Invalid deck budget basis.');
    if (d.budgetZones !== undefined && (!Array.isArray(d.budgetZones) || new Set(d.budgetZones).size !== d.budgetZones.length || ![...d.budgetZones].every(zone=>BUDGET_ZONE_ORDER.includes(zone)))) throw Error('Invalid budget zones.');
    if (d.ownershipMatch !== undefined && !['rules','printing'].includes(d.ownershipMatch)) throw Error('Invalid ownership match mode.');
    if (d.priceUpdatedAt !== undefined && (typeof d.priceUpdatedAt !== 'string' || !Number.isFinite(Date.parse(d.priceUpdatedAt)))) throw Error('Invalid price refresh date.');
    ids.add(d.id);
    const cards = new Set(), variants = new Set(), copies = new Map();
    if (d.cards.filter(entry => entry?.companion === true).length > 1) throw Error('Designate at most one companion.');
    for (const e of d.cards) {
      if (!e || (e.zone !== undefined && (typeof e.zone !== 'string' || !Object.hasOwn(ZONES, e.zone))) || (e.commander !== undefined && typeof e.commander !== 'boolean') || (e.commander === true && e.zone !== undefined && e.zone !== 'command')) throw new Error('Invalid deck zone.');
      const c = e.card;
      if (e.companion !== undefined && (typeof e.companion !== 'boolean' || e.companion && zoneFor(e)!=='sideboard')) throw Error('Invalid companion designation.');
      if (!c || typeof c.id !== 'string' || cards.has(entryKey(e)) || typeof c.name !== 'string' || typeof c.type_line !== 'string' || !Number.isFinite(c.cmc) || !Number.isInteger(e.qty) || e.qty < 1 || e.qty > 500 || !Array.isArray(c.color_identity) || !Array.isArray(e.tags) || e.tags.some(t => typeof t !== 'string' || t.length > 80)) throw new Error('Invalid card in deck backup.');
      if (c.colors !== undefined && (!Array.isArray(c.colors) || c.colors.some(x => !'WUBRG'.includes(x)))) throw new Error('Invalid card colors.');
      if (c.color_identity.some(x => typeof x !== 'string' || !/^[WUBRG]$/.test(x))) throw new Error('Invalid card identity.');
      if (c.oracle_text !== undefined && typeof c.oracle_text !== 'string') throw new Error('Invalid Oracle text.');
      if (c.mana_cost !== undefined && typeof c.mana_cost !== 'string') throw new Error('Invalid mana cost.');
      if (c.card_faces !== undefined && (!Array.isArray(c.card_faces) || c.card_faces.some(f => !f || (f.oracle_text !== undefined && typeof f.oracle_text !== 'string')))) throw new Error('Invalid card faces.');
      if (e.finish !== undefined && !FINISHES.includes(e.finish)) throw Error('Invalid deck card finish.');
      if (variants.has(variantKey(e))) throw Error('Duplicate deck printing and finish.');
      const scope=JSON.stringify([deckCardIdentity(c),zoneFor(e)]), qty=(copies.get(scope)||0)+e.qty;
      if(qty>500)throw Error('Maximum 500 copies per card and zone.');
      copies.set(scope,qty);
      cards.add(entryKey(e));
      variants.add(variantKey(e));
    }
  }
  return data;
}

const FINISHES = ['regular','foil','etched'];
const CONDITIONS = ['near_mint','lightly_played','moderately_played','heavily_played','damaged'];

export function rulesIdentity(card) {
  if (typeof card?.oracle_id === 'string' && card.oracle_id) return card.oracle_id;
  const ids = [...new Set((card?.card_faces || []).map(face=>face?.oracle_id).filter(id=>typeof id==='string'&&id))];
  return ids.length===1 ? ids[0] : null;
}

export function validateCollection(data) {
  if (!Array.isArray(data) || data.length > 5000) throw Error('Invalid collection.');
  const keys=new Set();
  for (const lot of data) {
    if (!lot || !Number.isInteger(lot.qty) || lot.qty<1 || lot.qty>9999 || !FINISHES.includes(lot.finish) || (lot.condition!==undefined && !CONDITIONS.includes(lot.condition))) throw Error('Invalid collection lot.');
    validateBackup([{id:'collection',name:'Collection',format:'commander',cards:[{card:lot.card,qty:1,tags:[],zone:'main'}]}]);
    const key=[lot.card.id,lot.finish,lot.condition||''].join('|');
    if (keys.has(key)) throw Error('Duplicate collection lot.');
    keys.add(key);
  }
  return data;
}

function parseCurrencyCents(value) {
  if (typeof value !== 'string' || !/^\d+(?:[.,]\d{1,2})?$/.test(value.trim())) return null;
  const [units,cents=''] = value.trim().replace(',','.').split('.');
  const result=Number(units)*100+Number(cents.padEnd(2,'0'));
  return Number.isSafeInteger(result) ? result : null;
}
export const parseEuroCents = parseCurrencyCents;
export function parseEuroQuote(value) {
  const cents = parseEuroCents(value);
  // Keep totals exact even for a backup with 1,000 entries of 500 copies.
  return cents !== null && cents <= 1_000_000_000 ? cents : null;
}

export function storedEuroPrice(entry) {
  return deckPrintingPrice(entry.card,entry.finish,'EUR');
}

function takeOwnedCopies(printings, id, demand) {
  const available=printings.get(id)??0;
  const used=Math.min(demand,available);
  if(used===available)printings.delete(id);
  else printings.set(id,available-used);
  return used;
}

export function collectionReport(deck, collection) {
  validateBackup([deck]);validateCollection(collection);
  const mode=deck.ownershipMatch||'rules', zones=deck.budgetZones??DEFAULT_BUDGET_ZONES;
  const entries=[...deck.cards].sort((a,b)=>BUDGET_ZONE_ORDER.indexOf(zoneFor(a))-BUDGET_ZONE_ORDER.indexOf(zoneFor(b))||a.card.id.localeCompare(b.card.id));
  const matchKey=card=>mode==='printing'?card.id:rulesIdentity(card);
  const available=new Map();
  for(const lot of [...collection].sort((a,b)=>a.card.id.localeCompare(b.card.id))){
    const key=matchKey(lot.card);
    if(!key)continue;
    if(!available.has(key))available.set(key,new Map());
    const printings=available.get(key),id=lot.card.id;
    printings.set(id,(printings.get(id)??0)+lot.qty);
  }
  let demand=0,owned=0,missing=0,fullCents=0,missingCents=0,fullUnpriced=0,missingUnpriced=0,basicCopies=0;
  const rows=entries.map(entry=>{
    const key=matchKey(entry.card),zone=zoneFor(entry),included=zones.includes(zone);
    const { cents: unitCents, finish } = deckPrintingPrice(entry.card,entry.finish,deckCurrency(deck));
    const costExcluded=isBasicLand(entry.card);
    const row={entry,zone,included,costExcluded,demand:entry.qty,unitCents,finish,identityResolved:Boolean(key)};
    if(!included)return {...row,owned:null,missing:null};
    const printings=available.get(key);
    let exactOwned=0,otherOwned=0;
    if(printings){
      exactOwned=takeOwnedCopies(printings,entry.card.id,entry.qty);
      for(const id of printings.keys()){
        const remainder=entry.qty-exactOwned-otherOwned;
        if(!remainder)break;
        otherOwned+=takeOwnedCopies(printings,id,remainder);
      }
    }
    const used=exactOwned+otherOwned,needed=entry.qty-used;
    demand+=entry.qty;owned+=used;missing+=needed;
    if(costExcluded)basicCopies+=entry.qty;
    else if(unitCents===null){fullUnpriced+=entry.qty;missingUnpriced+=needed;}else{fullCents+=unitCents*entry.qty;missingCents+=unitCents*needed;}
    return {...row,owned:used,exactOwned,otherOwned,missing:needed};
  });
  return {mode,zones,rows,demand,owned,missing,fullCents,missingCents,fullUnpriced,missingUnpriced,basicCopies};
}

export function ownedPrintingPlan(deck, collection) {
  validateBackup([deck]);validateCollection(collection);
  const staged=structuredClone(deck),zones=deck.budgetZones??DEFAULT_BUDGET_ZONES;
  const lots=collection.filter(lot=>rulesIdentity(lot.card) && deckFinishOptions(lot.card).includes(lot.finish))
    .map(lot=>({...lot,remaining:lot.qty})).sort((a,b)=>a.card.id.localeCompare(b.card.id)||FINISHES.indexOf(a.finish)-FINISHES.indexOf(b.finish)||(a.condition||'').localeCompare(b.condition||''));
  const entries=[...staged.cards].sort((a,b)=>BUDGET_ZONE_ORDER.indexOf(zoneFor(a))-BUDGET_ZONE_ORDER.indexOf(zoneFor(b))||a.card.id.localeCompare(b.card.id));
  const replacements=new Map(),changes=[];
  let matched=0,already=0,unmatched=0;
  for(const entry of entries){
    if(!zones.includes(zoneFor(entry)))continue;
    const id=rulesIdentity(entry.card),finish=entry.finish??defaultDeckFinish(entry.card);
    const candidates=lots.filter(lot=>id && rulesIdentity(lot.card)===id).sort((a,b)=>Number(b.card.id===entry.card.id && b.finish===finish)-Number(a.card.id===entry.card.id && a.finish===finish));
    let remaining=entry.qty;
    const parts=[];
    for(const lot of candidates){
      const qty=Math.min(remaining,lot.remaining);
      if(!qty)continue;
      const part={...structuredClone(entry),qty};
      part.card.oracle_id=id;
      setEntryPrinting({cards:[part]},entryKey(part),validatePrinting({...entry.card,oracle_id:id},structuredClone(lot.card)),lot.finish);
      if(part.companion && parts.some(other=>other.companion))delete part.companion;
      parts.push(part);remaining-=qty;lot.remaining-=qty;matched+=qty;
      if(entry.card.id===part.card.id && finish===part.finish)already+=qty;
      else changes.push({name:entry.card.name,zone:zoneFor(entry),qty,from:entry.card,to:part.card,fromFinish:finish,finish:part.finish});
      if(!remaining)break;
    }
    if(remaining){const part={...entry,qty:remaining};if(parts.some(other=>other.companion))delete part.companion;parts.push(part);unmatched+=remaining;}
    replacements.set(entry,parts);
  }
  const merged=[];let mergedEntries=0;
  for(const entry of staged.cards.flatMap(entry=>replacements.get(entry)??[entry])){
    const same=matchingEntry({cards:merged},entry);
    if(same){
      same.qty+=entry.qty;same.tags=[...new Set([...same.tags,...entry.tags])];if(entry.companion)same.companion=true;mergedEntries++;
      if(entry.card.legalityUpdatedAt && (!same.card.legalityUpdatedAt || entry.card.legalityUpdatedAt>same.card.legalityUpdatedAt)){
        same.card.legalities=entry.card.legalities;same.card.legalityUpdatedAt=entry.card.legalityUpdatedAt;
      }
    }
    else merged.push(entry);
  }
  staged.cards=merged;validateBackup([staged]);
  return {deck:staged,changes,matched,already,unmatched,changed:matched-already,merged:mergedEntries};
}


export function workspaceFile(decks, collection=null) {
  const file={format:'arcana-workspace',version:collection===null?1:2,exportedAt:new Date().toISOString(),decks:validateBackup(decks)};
  if(collection!==null)file.collection=validateCollection(collection);
  return file;
}

const workspacePackingPrefix = 'arcana-packed-v2\t';
const packingWindow = 65536;

// JSON.stringify escapes NUL. Use it to mark a distance/length pair and
// preserve everything else as literal UTF-16, including card and face data.
export function compactStoredWorkspace(json) {
  const lastPositions = new Uint32Array(packingWindow);
  const parts = [workspacePackingPrefix];
  let literalStart = 0;
  for (let i = 0; i + 4 < json.length;) {
    const hash = (Math.imul(json.charCodeAt(i), 31 ** 3) + Math.imul(json.charCodeAt(i + 1), 31 ** 2)
      + Math.imul(json.charCodeAt(i + 2), 31) + json.charCodeAt(i + 3)) & (packingWindow - 1);
    const previous = lastPositions[hash] - 1;
    lastPositions[hash] = i + 1;
    const distance = i - previous;
    let length = 0;
    if (previous >= 0 && distance < packingWindow) {
      const limit = Math.min(packingWindow - 1, json.length - i);
      while (length < limit && json.charCodeAt(previous + length) === json.charCodeAt(i + length)) length++;
    }
    if (length < 5) {
      i++;
      continue;
    }
    parts.push(json.slice(literalStart, i), String.fromCharCode(0, distance, length));
    i += length;
    literalStart = i;
  }
  parts.push(json.slice(literalStart));
  const packed = parts.join('');
  return packed.length < json.length ? packed : json;
}

function unpackStoredWorkspace(packed) {
  const history = new Uint16Array(packingWindow);
  const chunk = new Uint16Array(8192);
  const parts = [];
  let written = 0, used = 0;
  const append = code => {
    history[written++ & (packingWindow - 1)] = code;
    chunk[used++] = code;
    if (used === chunk.length) {
      parts.push(String.fromCharCode(...chunk));
      used = 0;
    }
  };
  for (let i = workspacePackingPrefix.length; i < packed.length; i++) {
    const literal = packed.charCodeAt(i);
    if (literal) {
      append(literal);
      continue;
    }
    const distance = packed.charCodeAt(++i);
    const length = packed.charCodeAt(++i);
    if (!distance || distance > written || !(length >= 5)) throw Error('Invalid compressed workspace.');
    for (let step = 0; step < length; step++) append(history[(written - distance) & (packingWindow - 1)]);
  }
  parts.push(String.fromCharCode(...chunk.subarray(0, used)));
  return parts.join('');
}

export function readStoredWorkspace(value) {
  if (value.startsWith(workspacePackingPrefix)) value = unpackStoredWorkspace(value);
  const prefix = 'arcana-packed-v1\t';
  if (value.startsWith(prefix)) {
    const split = value.indexOf('\n');
    const table = JSON.parse(value.slice(prefix.length, split));
    value = value.slice(split + 1).replace(/\t([0-9a-z]+)\t/g, (_, index) => {
      const token = table[parseInt(index, 36)];
      if (typeof token !== 'string') throw Error('Invalid compressed workspace.');
      return token;
    });
  }
  return readWorkspaceFile(JSON.parse(value));
}
export function readWorkspaceFile(data) {
  if (Array.isArray(data)) return {decks:validateBackup(data),collection:null};
  if (!data || data.format!=='arcana-workspace') throw Error('Choose an Arcana workspace JSON file or legacy backup.');
  if (![1,2].includes(data.version)) throw Error('Unsupported workspace file version. Keep this file and open it with a compatible Arcana version.');
  if (typeof data.exportedAt!=='string' || !Number.isFinite(Date.parse(data.exportedAt))) throw Error('Invalid workspace export date.');
  return {decks:validateBackup(data.decks),collection:data.version===2?validateCollection(data.collection):null};
}
