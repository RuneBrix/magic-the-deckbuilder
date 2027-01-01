import { FORMATS, BRACKETS, COMMANDER_BRACKETS, bracketReport, TAGS, TAG_CATALOG, tagById, findTags, resolveTag, count, exportDeckText, ZONES, DEFAULT_BUDGET_ZONES, zoneFor, zoneCount, entryKey, moveEntry, setCompanion, companionCapable, assignEntryFunction, addDeckCopies, deckCardCopies, deckFinishOptions, copyEntryToDeck, removeCardCopies, validatePrinting, setEntryPrinting, legalityReport, imageFor, oracle, relaxationOptions, relaxSearch, stats, collectionReport, parseImport, parseCollectionImport, prepareCollectionUpload, collectionUploadFormat, normalizeEdition, COLLECTION_COLUMNS, resolveImport, validateBackup, validateCollection, workspaceFile, readWorkspaceFile, compactStoredWorkspace, readStoredWorkspace, safeUrl, category, primaryRole, deckEntries, deckIdentity, parseQuery, replaceCondition, conditionQuery, SEARCH_FAMILIES } from './core.js';
import { esc, mana, printingLabel, icon, money, currencySymbol } from './view-utils.js';
import { collectionPage, CONDITION_LABELS, collectionChoices } from './collection-view.js';
import { bindStatistics, statPanel } from './statistics-view.js';
import { budgetPanel } from './budget-view.js';
import { deckPrintingPrice, deckCurrency, isBasicLand, parseEuroQuote, COST_SYMBOLS, MAX_COST_AMOUNT, functionMemberships, suggestedFunctions, unassignedFunctionSuggestions, ownedPrintingPlan } from './core.js';
import { isReservedFunctionGroup, renameFunctionGroup, deckExport, DECK_EXPORT_FIELDS, EXPORT_SECTIONS } from './core.js';
import { addEntriesToCollection, deckCollectionReview, selectionCollectionFinish } from './core.js';
import { cheapestPrintings, refreshPriceQuotes, cheapestDeckPlan, priceIdentity } from './deck-prices.js';
import { boosterDeck, buyingCards, buyingPanel, rankBoosterSets } from './booster-overlap.js';
import { recommendationCommander, recommendationInDeck, recommendationsPanel } from './deck-recommendations.js';
import { TYPE_CATALOG, KEYWORD_CATALOG } from './filter-catalog.js';
import { comboDeck, staleComboData } from './core.js';
import { effectiveSearchQuery } from './search.js';
import { createFunctionCounts } from './function-counts.js';
import { basicLandContext, basicLandPlan, missingBasicPrintings, stageBasicLands } from './basic-lands.js';

const $ = s => document.querySelector(s);
const blankDeck = (name = 'Untitled deck', format = 'commander') => ({ id: crypto.randomUUID(), name, format, cards: [], updated: new Date().toISOString() });
const PALETTES = [['green','Forest'],['blue','Blue'],['white','Monochrome'],['orange','Amber'],['rose','Rose'],['teal','Teal'],['sepia','Sepia']];
const validPalette = value => PALETTES.some(([key])=>key===value);
let palettes = { light: 'green', dark: 'green' };
try {
  const legacy=localStorage.getItem('arcana.palette.v1');
  if(validPalette(legacy))palettes.dark=legacy;
  const saved=JSON.parse(localStorage.getItem('arcana.palettes.v2'));
  for(const mode of ['light','dark'])if(validPalette(saved?.[mode]))palettes[mode]=saved[mode];
} catch {}
let theme = 'system';
try { const saved = localStorage.getItem('arcana.theme.v1'); if (['light','dark','system'].includes(saved)) theme = saved; } catch {}
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const appearance = () => theme === 'dark' || (theme === 'system' && systemTheme.matches) ? 'dark' : 'light';
function applyTheme() {
  const mode=appearance();
  document.documentElement.dataset.theme=mode;
  document.documentElement.dataset.palette=palettes[mode];
  const grounds={light:{green:'#f4f1e9',blue:'#eef2f7',white:'#f2f2f2',orange:'#faf0e3',rose:'#f8eff0',teal:'#edf4f1',sepia:'#f3eddf'},dark:{green:'#171e1b',blue:'#141c29',white:'#101010',orange:'#101010',rose:'#25191f',teal:'#122321',sepia:'#241e16'}};
  document.querySelector('meta[name="theme-color"]').content=grounds[mode][palettes[mode]];
}
systemTheme.addEventListener('change',()=>{applyTheme();if(view==='settings')syncAppearanceControls();});
applyTheme();
let storageError = '';
let requestedExportSnapshot=null, requestedExportAt='', downloadError='';
const storedWorkspaceValue = () => globalThis.arcana ? globalThis.arcana.readWorkspace() : localStorage.getItem('arcana.workspace.v2') || localStorage.getItem('arcana.decks.v1');
let decks, collection=[], knownStoredWorkspace;
try {
  knownStoredWorkspace = storedWorkspaceValue();
  const parsed=knownStoredWorkspace?readStoredWorkspace(knownStoredWorkspace):{decks:[],collection:null};
  decks=parsed.decks;collection=parsed.collection||[];
}
catch { decks = []; collection=[];storageError = 'Saved workspace could not be read. Restore a JSON backup before making changes.'; }
for (const deck of decks) for (const entry of deck.cards) entry.zone = zoneFor(entry);
let active = decks[0]?.id;
let tracker = { id: active || '', visible: true, width: 340 };
try {
  const saved = JSON.parse(localStorage.getItem('arcana.explorer.v1'));
  if (saved && typeof saved === 'object') {
    if (typeof saved.id === 'string') tracker.id = decks.some(d=>d.id===saved.id) ? saved.id : '';
    if (typeof saved.visible === 'boolean') tracker.visible = saved.visible;
    if (Number.isFinite(saved.width)) tracker.width = Math.max(280,Math.min(480,saved.width));
  }
} catch {}
let settingsReturn='decks', settingsScroll=0;
let view = 'decks', deckTab = 'cards', results = [], total = 0, page = 1, more = false, loading = false, error = '', requestId = 0, searched = false;
let filters = parseQuery('');
let colorTarget = '';
let searchToolsOpen = false;
const addedFilterFamilies = new Set();
let guidedFilterOrder = [];
const SEARCH_SORTS = {
  edhrec: { label: 'Popular first', params: { order: 'edhrec' } },
  cmc: { label: 'Mana value', params: { order: 'cmc' } },
  name: { label: 'Name A–Z', params: { order: 'name' } },
  'usd-asc': { label: '$: low first', params: { order: 'usd', dir: 'asc' } },
  'usd-desc': { label: '$: high first', params: { order: 'usd', dir: 'desc' } },
};
let order = 'edhrec', tagSearch = '', visibleLimit = 24;
const TAG_PAGE_SIZE = 10;
const startingFunctionIds = [...new Set([
  ...[...TAGS.map(([id]) => id), 'landfall', 'treasure', 'discard', 'lifelink', 'proliferate']
    .map(id => resolveTag(id)?.id).filter(Boolean),
  ...tagById.keys(),
])];
let tagPage = 1;
let startingFunctionSlots = [];
const showFunctionCounts = createFunctionCounts(async q => (await api('/api/search-count?' + new URLSearchParams({ q }))).total_cards);
let broadeningOpen = false, broadening = null, resultContext = null;
let editorOptions = { layout: 'visual-horizontal', group: 'type', search: '', order: 'name' };
let selectionDeck = null;
const selectedDeckEntries = new Map();
let showDeckOwnership = false;
const collapsedDeckSections = new WeakMap();
let previewKey = '', previewDeck = '', cardActionTrigger = null, cardActionContext = null;
let cardDrag = null, cardDragPress = null, suppressCardClick = false;
const legalityStates = new Map();
const comboChecks = new WeakMap();
let legalityQueue = Promise.resolve();
const costSorts = new WeakMap();
const priceStates = new WeakMap();
const cheapestPriceStates = new WeakMap();
const boosterStates = new WeakMap();
let liveRecommendation, recommendationPreviewId, recommendationScope = '';
let recommendationFilters = {};
let runningCheapest, runningBooster;
const current = () => decks.find(d => d.id === (view === 'explore' ? tracker.id : active));
function saveTracker() {
  try { localStorage.setItem('arcana.explorer.v1', JSON.stringify(tracker)); }
  catch { toast('Tracker changed for this session. Browser preferences could not be saved.'); }
}
function trackDeck(id) {
  tracker.id = decks.some(d=>d.id===id) ? id : '';
  if (tracker.id) tracker.visible = true;
  saveTracker(); render();
}
const cardKey = c => c.oracle_id || c.id;
function writeStoredWorkspace(json) {
  try {
    if (globalThis.arcana) globalThis.arcana.saveWorkspace(json);
    else localStorage.setItem('arcana.workspace.v2', json);
    knownStoredWorkspace = json;
  } catch (error) {
    if (error.name !== 'QuotaExceededError') throw error;
    const compact = compactStoredWorkspace(json);
    if (compact === json) throw error;
    localStorage.setItem('arcana.workspace.v2', compact);
    knownStoredWorkspace = compact;
  }
}
function save() {
  updateBackupStatus();
  if (storageError) { toast(storageError); return; }
  try { writeStoredWorkspace(JSON.stringify(workspaceFile(decks,collection))); }
  catch { storageError = globalThis.arcana ? 'Cannot save on this device. Export a JSON backup before closing.' : 'Local storage is full or unavailable. Export a JSON backup now to keep your changes.'; toast(storageError); }
}
if (globalThis.arcana) window.addEventListener('beforeunload', event => {
  if (storageError) { event.preventDefault(); event.returnValue = false; }
});
let toastTimer;
function toast(message) { $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 4500); }
function download(name, content, type) { const url = URL.createObjectURL(new Blob([content], { type })); try { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); } }
function saveWorkspaceCopy(source=decks,name='arcana-workspace.json') {
  try {
    const complete=source===decks,content=JSON.stringify(workspaceFile(source,complete?collection:null),null,2);
    if(new Blob([content]).size>15_000_000)throw Error('Workspace file exceeds the 15 MB import limit. Export individual decks instead.');
    download(name,content,'application/json');
    if(complete){requestedExportSnapshot=JSON.stringify({decks,collection});requestedExportAt=new Date().toLocaleString();}
    downloadError='';updateBackupStatus();
    toast('JSON download requested. Check the saved file and keep a dated copy.');
    return true;
  } catch(error) { downloadError='Could not request a JSON download. '+error.message;updateBackupStatus();toast(downloadError);return false; }
}
function changeNamedDeck(d,fn){if(!decks.includes(d))throw Error('That deck is no longer available.');const result=fn(d);d.updated=new Date().toISOString();save();render();return result;}
function changeDeck(fn) { const d=current();if(d)return changeNamedDeck(d,fn); }
function commitDeckSnapshot(d,staged,{updateTimestamp=true}={}) {
  if(!decks.includes(d))throw Error('That deck is no longer available.');
  if(updateTimestamp)staged.updated=new Date().toISOString();
  const content=JSON.stringify(workspaceFile(decks.map(deck=>deck===d?staged:deck),collection));
  try{writeStoredWorkspace(content);}
  catch{throw Error('Local storage is full or unavailable. Save a workspace copy or free storage space, then try again.');}
  Object.assign(d,staged);storageError='';updateBackupStatus();
}
function commitNewDeck(d) {
  if(decks.length>=200)throw Error('Maximum 200 decks per workspace.');
  try{writeStoredWorkspace(JSON.stringify(workspaceFile([...decks,d],collection)));}
  catch{throw Error('Could not save the deck. Workspace unchanged. Save a workspace copy or free storage space, then retry.');}
  decks.push(d);storageError='';updateBackupStatus();
}
function commitCollection(next) {
  try { writeStoredWorkspace(JSON.stringify(workspaceFile(decks,next))); }
  catch { throw Error('Could not save Collection. Free storage space or save a workspace copy, then retry.'); }
  collection = next;
  storageError = '';
  updateBackupStatus();
}

function updateStickyHeights() {
  document.documentElement.style?.setProperty('--nav-height',Math.ceil($('.workspace-nav').getBoundingClientRect().height)+'px');
  const form=$('#search-form');
  form?.parentElement?.style.setProperty('--search-form-height',form.offsetHeight+'px');
  if (selectionDeck) {
    const bar = $('#batch-actions');
    document.documentElement.style?.setProperty('--batch-actions-height',(bar && !bar.hidden ? bar.offsetHeight : 0)+'px');
  }
}
const stickyObserver=typeof ResizeObserver==='undefined'?null:new ResizeObserver(updateStickyHeights);
function render() {
  finishCardDrag();
  closeCardActions(false);
  const focused=document.activeElement;
  let focusSelector='';
  if(focused && $('#app').contains(focused)) {
    if(focused.id) focusSelector='#'+CSS.escape(focused.id);
    else if(focused.name) focusSelector='[name="'+CSS.escape(focused.name)+'"]';
    else {const attribute=[...focused.attributes].find(a=>a.name.startsWith('data-'));if(attribute)focusSelector='['+attribute.name+'="'+CSS.escape(attribute.value)+'"]';}
  }
  const d = current();
  if (runningCheapest && (runningCheapest.deck !== d || runningCheapest.key !== cheapestScanKey(d))) {
    runningCheapest.controller.abort();
    runningCheapest.status = 'cancelled';
    runningCheapest = null;
  }
  if (runningBooster && (view !== 'deck' || deckTab !== 'buying' || runningBooster.deck !== d || runningBooster.key !== boosterDeck(d).key)) {
    runningBooster.controller.abort();
    runningBooster.status = 'cancelled';
    runningBooster = null;
  }
  const previousCombos = $('#combo-results');
  const openCombos = d && previousCombos?.dataset.deck === d.id
    ? [...previousCombos.querySelectorAll('details[open]')].map(details => details.id) : [];
  if (selectionDeck && (view !== 'deck' || deckTab !== 'cards' || selectionDeck !== d)) {
    selectionDeck = null;
    selectedDeckEntries.clear();
  }
  if(view==='deck' && deckTab==='checks' && d){
    scheduleLegality(d);
    scheduleComboCheck(d);
  }
  const statistics = view === 'deck' && d && deckTab === 'stats' ? stats(d, { detailed: true }) : null;
  const previousStatistics = statistics ? $('#deck-statistics') : null;
  $('#app').style.setProperty('--tracker-width', tracker.width+'px');
  $('#app').classList.toggle('has-tracker', view==='explore' && Boolean(d) && tracker.visible);
  $('#app').innerHTML = `<header class="workspace-nav"><a class="brand" href="/" data-view="decks" aria-label="Arcana home — My decks"><span class="brand-mark">${icon('cards',25)}</span>arcana</a><nav aria-label="Main navigation"><button data-view="decks" class="nav-item ${view==='decks'||view==='deck'?'selected':''}" ${view==='deck'?'aria-current="location"':view==='decks'?'aria-current="page"':''}>My decks</button><button data-view="explore" class="nav-item ${view==='explore'?'selected':''}" ${view==='explore'?'aria-current="page"':''}>Search cards</button><button data-view="collection" class="nav-item ${view==='collection'?'selected':''}" ${view==='collection'?'aria-current="page"':''}>Collection</button><button class="nav-item ${view==='settings'?'selected':''}" data-action="settings" ${view==='settings'?'aria-current="page"':''}>Settings</button></nav><span class="local-status">${storageError?'Unsaved changes':globalThis.arcana?'Saved on this device':'Saved in this browser'}</span><button class="icon-button" data-action="help" aria-label="Help">${icon('book',17)}</button></header>
  <main>${storageError ? `<div class="storage-warning" role="alert">${esc(storageError)} <button data-action="backup">Export backup</button></div>` : ''}${view === 'decks' ? library() : view === 'deck' ? deckWorkspace(d, statistics, previousStatistics) : view==='collection'?collectionPage(collection,collectionOptions):view==='settings'?settingsPage():explorer()}</main>${view === 'explore' && d && tracker.visible ? `<button class="mobile-deck-jump primary" data-action="jump-deck">View tracker · ${esc(d.name)}</button><aside id="deck-tracker" class="deck-panel" aria-label="Tracked deck: ${esc(d.name)}"><div id="tracker-resize" role="separator" tabindex="0" aria-label="Resize deck tracker" aria-orientation="vertical" aria-controls="deck-tracker" aria-valuemin="280" aria-valuemax="480" aria-valuenow="${tracker.width}" aria-valuetext="${tracker.width} pixels, subject to available space" title="Drag to resize. Left widens; Right narrows; Home and End set limits."></div>${deckPanel(d)}</aside>` : ''}`;
  updateStickyHeights();
  stickyObserver?.disconnect();
  stickyObserver?.observe($('.workspace-nav'));
  const searchForm=document.querySelector('#search-form');
  if(searchForm)stickyObserver?.observe(searchForm);
  const batchActions = $('#batch-actions');
  if (batchActions) stickyObserver?.observe(batchActions);
  bind();
  refreshFunctionCounts();
  for (const id of openCombos) {
    const details = $(`#${id}`);
    if (details) details.open = true;
  }
  if(view==='settings')bindSettings();
  if (statistics) bindStatistics($('#deck-statistics'), statistics,
    async (ids, isCurrent) => (await fetchCollection(ids, 'ids', isCurrent)).cards);
  if(focusSelector) {const target=document.querySelector(focusSelector)||document.querySelector('.deck-tabs [aria-selected="true"]');target?.focus({preventScroll:true});}
}
function queryError() {
  return filters.error?filters.error+' Guided edits are paused. Edit the query to continue.':'';
}
function queryNotes() {
  if(filters.error||!filters.opaque.length)return '';
  return `<details class="query-help"><summary>Query-only expressions · ${filters.opaque.length}</summary><p>These expressions stay verbatim in the search. Complex or unsupported expressions cannot be edited with guided controls${filters.locked.length?'; affected controls are disabled':''}.</p>${filters.opaque.map(text=>`<code>${esc(text)}</code>`).join('')}<p>Guided controls support type groups and exclusions, keyword abilities, function tags, mana comparisons, colors, Oracle phrases, one name and one format. Edit other expressions directly above.</p></details>`;
}
function refreshQueryNotes() {
  const errorNode=$('#query-error'),message=queryError(),notes=$('#query-notes');
  if(errorNode.textContent!==message)errorNode.textContent=message;
  const wasOpen=notes.firstElementChild?.open;
  notes.innerHTML=queryNotes();
  if(wasOpen&&notes.firstElementChild)notes.firstElementChild.open=true;
}
function appliedFiltersSummary() {
  if(filters.error)return '';
  const labels=relaxationOptions(filters,current()).filter(option=>option.key!=='tags').map(option=>option.label);
  const opaque=filters.parts.filter(part=>!part.onlyFunctionTags&&(!part.condition||filters.locked.includes(part.condition.family))).length;
  if(opaque)labels.push(`${opaque} query-only ${opaque===1?'expression':'expressions'}`);
  return labels.join(' · ');
}
const appliedFunctionsSummary = () => filters.tags.map(tagName).join(' · ');
function searchPanelSummaries() {
  const guided = appliedFiltersSummary(), functions = appliedFunctionsSummary();
  return {
    'applied-filter-summary': guided ? `Filters · ${guided}` : '',
    'applied-function-summary': functions ? `Functions · ${functions}` : '',
  };
}
function refreshPanelSummaries() {
  const summaries = searchPanelSummaries();
  for (const [id, value] of Object.entries(summaries)) {
    const node = $('#'+id);
    if (node.textContent !== value) node.textContent = value;
  }
  const heading = $('#search-tools-heading');
  const describedBy = Object.keys(summaries).filter(id => summaries[id]).join(' ');
  if (!$('#search-tools').open && describedBy) heading.setAttribute('aria-describedby', describedBy);
  else heading.removeAttribute('aria-describedby');
}
const clearFilterButton = (name, label) => `<button type="button" class="guided-clear" data-clear-filter="${name}" aria-label="Clear ${esc(label)}" title="Clear ${esc(label)}">${icon('close',16)}</button>`;
const clearable = (name, label, control) => `<div class="guided-entry">${control}${clearFilterButton(name,label)}</div>`;
const colorNames = {W:'White',U:'Blue',B:'Black',R:'Red',G:'Green'};
const colorTargets = [['color','Card color'],['identity','Color identity']];
const colorOptions = [['all','Contains all selected colors'],['any','Contains any selected color'],['exact','Exactly the selected colors'],['subset','Only these colors, including colorless'],['multi','Multicolor only'],['colorless','Colorless only']];
const colorSelectionDisabled = mode => mode==='multi'||mode==='colorless';
const guidedFamilies = {
  name: 'Card name', type: 'Types and subtypes', keyword: 'Keywords', mv: 'Mana value', colors: 'Colors',
  oracle: 'Oracle text', activation: 'Activated abilities', cost: 'Mana cost', legal: 'Format legality',
};
const queryFamilies = panel => panel === 'colors' ? ['color', 'identity'] : [panel];
const activeGuidedFamily = family => !filters.locked.includes(family) && filters.parts.some(part => part.condition?.family === family);
const visibleGuidedFamily = panel => addedFilterFamilies.has(panel) || queryFamilies(panel).some(activeGuidedFamily);
const visibleGuidedFamilies = () => [...new Set([...guidedFilterOrder, ...Object.keys(guidedFamilies)])].filter(visibleGuidedFamily);
const availableGuidedFamilies = () => Object.keys(guidedFamilies).filter(panel =>
  !visibleGuidedFamily(panel) && queryFamilies(panel).some(family => !filters.locked.includes(family)));
const repeatableFilters = {
  mv:{key:'values',label:'mana value',empty:()=>({op:'>=',value:''})},
  oracle:{key:'oracle',label:'oracle',empty:()=>({mode:'o',text:''})},
  cost:{key:'cost',label:'mana cost',empty:()=>({symbol:'generic',op:'>=',amount:''})},
};
const chipFields = {
  types: { catalog: TYPE_CATALOG, label: 'Types and subtypes', placeholder: 'e.g. Elf' },
  excludedTypes: { catalog: TYPE_CATALOG, label: 'Do not include', placeholder: 'e.g. Artifact' },
  keywords: { catalog: KEYWORD_CATALOG, label: 'Keyword abilities', placeholder: 'e.g. First strike' },
};
function chipPicker(name) {
  const { catalog, label, placeholder } = chipFields[name];
  const selected = filters[name].map(value => {
    const display = catalog.find(choice => choice.toLowerCase() === value) || value;
    return `<button type="button" class="tag-option selected" data-remove-chip="${esc(value)}" aria-label="Remove ${esc(display)} from ${esc(label)}">${esc(display)} ${icon('close',12)}</button>`;
  }).join('');
  const input = `<label>${label}<input type="text" name="${name}" data-chip-input autocomplete="off" maxlength="80" placeholder="${placeholder}" aria-controls="${name}-suggestions"></label>`;
  return `<div class="chip-picker" data-chip-picker="${name}">${clearable(name,label+' search text',input)}<div class="chip-suggestions" id="${name}-suggestions" role="group" aria-label="${label} suggestions" hidden></div>${selected?`<div class="filter-chips">${selected}</div><button type="button" class="text-button" data-clear-chips="${name}">Clear selected ${label.toLowerCase()}</button>`:''}</div>`;
}
function guidedControls() {
  const selected=(value,current)=>value===current?'selected':'';
  const mode=(name,current,options,label='')=>`<select name="${name}" ${label?`aria-label="${label}"`: ''}>${options.map(([v,l])=>`<option value="${v}" ${selected(v,current)}>${l}</option>`).join('')}</select>`;
  const match=(name,current)=>mode(name,current,[['all','Matching all (AND)'],['any','Matching any (OR)']]);
  const field=(family,content,{panel=family,before=''}={})=>{
    if (!visibleGuidedFamily(panel)) return '';
    const locked=filters.locked.includes(family),summaryId=`filter-heading-${panel}`;
    const title = guidedFamilies[panel];
    return `<section class="guided-family" data-guided-family="${panel}"><header class="guided-family-heading"><h3 id="${summaryId}">${title}</h3><button type="button" class="icon-button remove-guided-family" data-clear-category="${panel}" aria-label="Remove ${title.toLowerCase()} filter" title="Remove ${title.toLowerCase()} filter" ${filters.error?'disabled':''}>${icon('close',18)}</button></header>${before}${locked?'<p class="hint guided-locked">Edit this condition in the query above.</p>':''}<fieldset data-family="${family}" aria-labelledby="${summaryId}" ${locked?'disabled':''}>${content}</fieldset></section>`;
  };
  const removeRow=(family,i,total)=>`<button type="button" class="remove-filter-row" data-remove-filter="${family}" data-filter-index="${i}" aria-label="Remove ${repeatableFilters[family].label} filter ${i+1}" title="Remove ${repeatableFilters[family].label} filter ${i+1}" ${total===1?'disabled':''}>${icon('close',16)}</button>`;
  const values=filters.values.length?filters.values:[repeatableFilters.mv.empty()],phrases=filters.oracle.length?filters.oracle:[repeatableFilters.oracle.empty()];
  const valueRows=`<div class="filter-rows" role="region" aria-label="Mana-value comparisons" tabindex="0"><div class="filter-column-head mana-columns" aria-hidden="true"><span>Comparison</span><span>Mana value</span><span></span></div>${values.map((row,i)=>`<div class="repeatable-filter-row mana-columns">${mode('mv-op-'+i,row.op,[['<=','At most (≤)'],['<','Less than (<)'],['=','Exactly (=)'],['>=','At least (≥)'],['>','More than (>)'],['!=','Not equal (≠)']],'Comparison '+(i+1))}${clearable('mv-'+i,'mana value '+(i+1),`<input type="number" min="0" step="any" name="mv-${i}" value="${esc(row.value)}" aria-label="Mana value ${i+1}" placeholder="Any">`)}${removeRow('mv',i,values.length)}</div>`).join('')}</div>`;
  const oracleRows=`<div class="filter-rows" role="region" aria-label="Oracle phrases" tabindex="0"><div class="filter-column-head oracle-columns" aria-hidden="true"><span>Text source</span><span>Rules-text phrase</span><span></span></div>${phrases.map((row,i)=>`<div class="repeatable-filter-row oracle-columns"><label class="oracle-source"><span class="filter-row-label">Text source</span>${mode('oracle-mode-'+i,row.mode,[['o','Oracle'],['fo','Full oracle']],'Text source '+(i+1))}</label>${clearable('oracle-'+i,'rules-text phrase '+(i+1),`<label><span class="filter-row-label">Rules-text phrase</span><input name="oracle-${i}" value="${esc(row.text)}" aria-label="Rules-text phrase ${i+1}" maxlength="300" placeholder="e.g. whenever ~ attacks"></label>`)}${removeRow('oracle',i,phrases.length)}</div>`).join('')}</div><p class="hint">Full oracle includes reminder text.</p>`;
  const colorFamily=colorTarget||queryFamilies('colors').find(activeGuidedFamily)||queryFamilies('colors').find(family=>!filters.locked.includes(family))||'color';
  const colorTitle=colorTargets.find(([family])=>family===colorFamily)[1];
  const {mode:colorMode,values:colors}=filters[colorFamily];
  const colorPanel=field(colorFamily,`${clearable(colorFamily+'-mode',colorTitle,`<label>Matching mode${mode(colorFamily+'-mode',colorMode,colorOptions)}</label>`)}
    <div class="guided-colors">${Object.entries(colorNames).map(([color,label])=>`<label><input type="checkbox" name="${colorFamily}-${color}" ${colors.includes(color)?'checked':''} ${colorSelectionDisabled(colorMode)?'disabled':''}>${mana('{'+color+'}',true)} ${label}</label>`).join('')}</div>`,
    {panel:'colors',before:`<label class="color-target">Match by${mode('color-target',colorFamily,colorTargets)}</label>`});
  const costs=filters.cost.length?filters.cost:[repeatableFilters.cost.empty()];
  const costSymbols=COST_SYMBOLS.map(symbol=>[symbol,symbol==='generic'?'Generic':symbol==='C'?'Colorless':colorNames[symbol]||`{${symbol}}`]);
  const costRows=`<div class="filter-rows" role="region" aria-label="Mana-cost comparisons" tabindex="0">
    <div class="filter-column-head cost-columns" aria-hidden="true"><span>Symbol</span><span>Comparison</span><span>Amount</span><span></span></div>
    ${costs.map((row,i)=>`<div class="repeatable-filter-row cost-columns">
      ${mode('cost-symbol-'+i,row.symbol,costSymbols,'Mana symbol '+(i+1))}
      ${mode('cost-op-'+i,row.op,[['>=','At least'],['<=','At most'],['=','Exactly']],'Mana cost comparison '+(i+1))}
      ${clearable('cost-'+i,'mana amount '+(i+1),`<input type="number" min="0" max="${MAX_COST_AMOUNT}" step="1" name="cost-${i}" value="${esc(row.amount)}" aria-label="Mana amount ${i+1}" placeholder="Any">`)}
      ${removeRow('cost',i,costs.length)}
    </div>`).join('')}</div>`;
  const formats=uniqueFormats().map(f=>`<option value="${esc(f)}" ${selected(f,filters.legal)}>${esc(f)}</option>`).join('');
  const fields = {
    name: field('name',clearable('name','name phrase',`<label>Name phrase<input name="name" value="${esc(filters.name)}" maxlength="200" placeholder="e.g. Sol Ring"></label>`)),
    type: field('type',`${chipPicker('types')}<label>Combine types by${match('type-match',filters.typeMatch)}</label>${chipPicker('excludedTypes')}`),
    keyword: field('keyword',`${chipPicker('keywords')}<label>Combine keywords by${match('keyword-match',filters.keywordMatch)}</label>`),
    mv: field('mv',`${valueRows}<button type="button" class="text-button" data-add-filter="mv">Add additional mana value filter</button><label>Combine mana value filter by${match('value-match',filters.valueMatch)}</label>`),
    colors: colorPanel,
    oracle: field('oracle',`${oracleRows}<button type="button" class="text-button" data-add-filter="oracle">Add additional oracle filter</button><label>Combine oracle filter by${match('oracle-match',filters.oracleMatch)}</label>`),
    activation: field('activation',`<label>Activation cost includes${mode('activation-kind',filters.activation.kind,[['','Any'],['tap','Tap'],['mana','Mana payment'],['both','Tap and mana payment']])}</label><label>Mana symbols in cost (optional)<input name="activation-mana" value="${esc(filters.activation.mana)}" maxlength="40" placeholder="e.g. 3U or GG" ${['mana','both'].includes(filters.activation.kind)?'':'disabled'} aria-describedby="activation-help"></label><details class="query-help"><summary>About ability cost search</summary><p id="activation-help">Leave mana symbols blank for any mana payment. 3U matches {3}{U} within a cost; additional costs may apply. Searches symbols before the first colon in an Oracle paragraph. Keyword costs without a colon, reminder text and granted abilities in quotes are outside this aid.</p></details>`),
    cost: field('cost',`${costRows}<button type="button" class="text-button" data-add-filter="cost">Add mana cost</button><label>Combine mana cost filter by${match('cost-match',filters.costMatch)}</label>
      <p class="hint"><span class="generic-mana" aria-hidden="true">X</span> Generic counts the printed number. ${mana('{C}',true)} Colorless counts {C} symbols. Choose {X} for a variable cost. Hybrid and Phyrexian symbols count separately.</p>`),
    legal: field('legal',`${clearable('legal','format legality',`<label>Legal in format<select name="legal"><option value="">Any format</option>${formats}</select></label>`)}<p class="hint">Chosen independently of the tracked deck.</p>`),
  };
  const visible = visibleGuidedFamilies();
  const choices = availableGuidedFamilies();
  const addLabel = `<span class="add-guided-filter-label">${icon('plus',22)} Add a filter</span>`;
  const addFilter = choices.length ? `<details class="deck-menu guided-filter-picker">
      <summary id="add-guided-filter" class="add-guided-filter">${addLabel}</summary>
      <div class="deck-menu-actions" role="group" aria-label="Filter types">
        ${choices.map(panel=>`<button type="button" data-guided-choice="${panel}">${guidedFamilies[panel]}</button>`).join('')}
      </div>
    </details>` : `<button type="button" id="add-guided-filter" class="add-guided-filter" disabled>${addLabel}</button>`;
  return `<form id="guided-form"><div class="guided-grid">${visible.map(panel=>fields[panel]).join('')}
    ${visible.length<Object.keys(guidedFamilies).length?addFilter:''}
    </div><p id="guided-error" role="alert"></p>${visible.length?`<button type="button" class="text-button" data-clear-category="guided" ${filters.error?'disabled':''}>Clear all guided filters</button>`:''}</form>`;
}
function uniqueFormats(){return [...new Set([...FORMATS,...(filters.legal?[filters.legal]:[])])];}
function selectedFunctions() {
  const disabled = !filters.tags.length || filters.locked.includes('tags');
  const unlisted = filters.tags.some(tag => !resolveTag(tag));
  return `<section class="selected-functions" aria-label="Selected function filters"><div class="selected-functions-heading"><h3>Selected functions</h3><label>Combine functions by<select id="tag-match" ${disabled?'disabled':''}><option value="all" ${filters.match==='all'?'selected':''}>Matching all (AND)</option><option value="any" ${filters.match==='any'?'selected':''}>Matching any (OR)</option></select></label></div>
    <div class="active-tags" role="group" aria-label="Applied functions">${filters.tags.map(t=>`<button class="tag-option selected" data-tag="${esc(t)}" aria-label="Remove ${esc(t)} filter">${esc(t.replaceAll('-',' '))} ${icon('close',12)}</button>`).join('') || '<p class="hint">No functions selected.</p>'}${unlisted?'<p class="hint selected-unlisted">Functions outside this snapshot may return no cards.</p>':''}</div>
    <button type="button" class="text-button" data-clear-category="tags" ${disabled?'disabled':''}>Clear function filters</button></section>`;
}
function searchPanels() {
  const { available, hasCatalogMatches } = tagMatches();
  const summaries = searchPanelSummaries();
  const describedBy = Object.keys(summaries).filter(id => summaries[id]).join(' ');
  return `<details id="search-tools" class="search-panel" ${searchToolsOpen?'open':''}>
    <summary id="search-tools-heading" aria-labelledby="search-tools-label"${!searchToolsOpen&&describedBy?` aria-describedby="${describedBy}"`:''}><span id="search-tools-label" class="search-panel-title">Filters and functions</span><span class="search-panel-summaries">${Object.entries(summaries).map(([id, value])=>`<span id="${id}" class="search-panel-summary">${esc(value)}</span>`).join('')}</span></summary>
    <div class="search-panel-columns">
    <section id="search-filters" aria-labelledby="filters-heading"><h2 id="filters-heading">Filters</h2><div id="guided-controls">${guidedControls()}</div></section>
    <section id="function-tags" aria-labelledby="function-tags-heading"><h2 id="function-tags-heading">Browse by function</h2>
    <div class="tag-browser-content">
      <div id="selected-functions">${selectedFunctions()}</div>
      <label class="tag-search-label" for="tag-search">Find a function</label>
      <input id="tag-search" type="search" value="${esc(tagSearch)}" maxlength="200" placeholder="e.g. ramp or removal" aria-describedby="tag-match-count">
      <p id="tag-match-count" role="status">${tagMatchCount(available)}</p>
      <div id="tag-options">${tagOptions(available, hasCatalogMatches)}</div>
    </div>
    </section></div></details>`;
}
function explorer() {
  const d=current();
  return `<div class="explorer"><div class="page-heading"><div><h1>Search cards</h1><p>Search by name, rules text, types or function.</p></div></div><div class="exploration-target"><label for="tracked-deck">Track deck<select id="tracked-deck" ${d?'':'aria-describedby="tracker-hint"'}><option value="">No tracked deck</option>${decks.map(deck=>`<option value="${esc(deck.id)}" ${deck.id===tracker.id?'selected':''}>${esc(deck.name)}</option>`).join('')}</select></label>${d?`<span>Default destination: <strong>${esc(d.name)}</strong> · Main deck</span><button id="toggle-tracker" class="text-button" data-action="toggle-tracker" aria-expanded="${tracker.visible}" aria-controls="deck-tracker">${tracker.visible?'Hide':'Show'} tracker</button>`:'<p id="tracker-hint">Browse freely. Choose a destination when adding a card.</p>'}</div>
  <div class="search-setup">
    <form id="search-form"><label class="search-label" for="raw">Scryfall query</label><div class="search-box">${icon('search',22)}<input id="raw" name="raw" aria-label="Search cards or use Scryfall syntax" placeholder="Card name or Scryfall query…" value="${esc(filters.query)}" maxlength="1500" aria-describedby="query-error query-notes"><button id="search-submit" class="primary" type="submit">Search ${icon('arrow',16)}</button></div><p id="query-error" class="query-error" role="alert">${esc(queryError())}</p><button type="button" class="text-button reset-query" data-action="reset">Clear search and filters</button></form>
    <div id="query-notes">${queryNotes()}</div>${searchPanels()}
  </div>
  <div id="search-output">${searchResults()}${broadeningTools()}</div></div>`;
}
function searchResults(){
  if(!searched&&!loading&&!error)return `<div id="results-area" class="search-idle" data-state="initial"><p>${icon('search',22)}<span>Add a query to view search results here</span></p></div>`;
  const noMatch=Boolean(error)&&error.startsWith('No cards');
  const status=loading?'Searching Scryfall…':error?(noMatch?'0 cards found':'Search failed'):total.toLocaleString()+(total===1?' card found':' cards found');
  const sortOptions = Object.entries(SEARCH_SORTS).map(([value, { label }]) => `<option value="${value}" ${order===value?'selected':''}>${label}</option>`).join('');
  return `<section id="results-area" aria-labelledby="result-heading" data-state="${loading?'loading':error?(noMatch?'no-match':'error'):'populated'}"><div class="results-heading"><div><h2 id="result-heading" tabindex="-1">Cards</h2><span id="result-count" role="status" aria-live="polite">${status}</span></div><div class="results-controls"><label>Sort results<select id="sort" aria-label="Sort cards">${sortOptions}</select></label></div></div>
  ${resultContext&&resultContext.query!==filters.query.trim()?`<p class="query-stale" role="status">These results are from the previous query.${filters.query.trim()?' Press Search to update them.':''}</p>`:''}
  ${error?`<div class="empty-state" role="alert"><h3>${noMatch?'No cards matched':'Search couldn’t finish'}</h3><p>${esc(error)}</p><div><button class="secondary" data-action="reset">Clear search and filters</button>${!noMatch?'<button class="primary" data-action="retry">Try again</button>':''}</div></div>`:loading&&!results.length?'<div class="loading-state" role="status"><p>Loading cards…</p></div>':`<div class="card-grid" aria-busy="${loading}">${results.slice(0,visibleLimit).map(cardTile).join('')}</div>`}
  ${(more||visibleLimit<results.length)&&!error?`<button class="load-more secondary" data-action="more" ${loading?'disabled':''}>${loading?'Loading…':'Load more cards'}</button>`:''}<footer>Card data and images by <a href="https://scryfall.com" target="_blank" rel="noreferrer">Scryfall</a>. Magic: The Gathering © Wizards of the Coast.</footer></section>`;
}
function tagMatches() {
  const selected = new Set(filters.tags.map(tag => resolveTag(tag)?.id ?? tag));
  if (!tagSearch.trim()) {
    const retained = new Set(startingFunctionSlots.filter(id => !selected.has(id)));
    let index = 0;
    startingFunctionSlots = Array.from({ length: TAG_PAGE_SIZE }, (_, slot) => {
      const current = startingFunctionSlots[slot];
      if (retained.has(current)) return current;
      while (index < startingFunctionIds.length && (selected.has(startingFunctionIds[index]) || retained.has(startingFunctionIds[index]))) index++;
      const replacement = startingFunctionIds[index++];
      if (replacement) retained.add(replacement);
      return replacement;
    });
    return { available: startingFunctionSlots.filter(Boolean).map(id => tagById.get(id)), hasCatalogMatches: true };
  }
  const matches = findTags(tagSearch);
  return { available: matches.filter(tag => !selected.has(tag.id)), hasCatalogMatches: matches.length > 0 };
}
function tagMatchCount(matches) {
  return tagSearch.trim()?`${matches.length.toLocaleString()} matching ${matches.length===1?'tag':'tags'}`:'';
}
function unlistedFunctionOption(locked) {
  const value=tagSearch.trim(),slug=value.toLowerCase().replace(/\s+/g,'-');
  if(slug.length>80||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return '<p class="hint">Use up to 80 letters, numbers, spaces or single hyphens for an unlisted function.</p>';
  if(filters.tags.includes(slug))return '<p class="hint">This unlisted function is already applied.</p>';
  return `<div class="unlisted-function"><button type="button" class="secondary" data-tag="${esc(slug)}" aria-describedby="function-count-${esc(slug)}" ${locked?'disabled':''}>Add “${esc(value)}” as an unlisted function</button>${functionCountLabel(slug)}<p class="hint">This tag may be unsupported or return no cards.</p></div>`;
}
function refreshTagOptions() {
  const { available, hasCatalogMatches } = tagMatches();
  $('#tag-match-count').textContent = tagMatchCount(available);
  $('#tag-options').innerHTML = tagOptions(available, hasCatalogMatches);
  refreshFunctionCounts();
}
function refreshFunctionFilters() {
  $('#selected-functions').innerHTML = selectedFunctions();
  refreshTagOptions();
}
function applySelectedFunctions(model, focusSelector) {
  if (!setCondition('tags', model, true, true)) return;
  refreshFunctionFilters();
  ($(focusSelector) ?? $('#tag-search'))?.focus({ preventScroll: focusSelector !== '#tag-search' });
}
const tagName = id => TAGS.find(([slug])=>slug===id)?.[1] || id.replaceAll('-',' ');
const selectedTag = id => filters.tags.includes(id) ? id : filters.tags.find(tag => resolveTag(tag)?.id === id);
const tagFilterAction = id => selectedTag(id) ? 'Remove' : 'Add';
function toggleFunction(id) {
  const selected = selectedTag(id);
  return { ...filters, tags: selected ? filters.tags.filter(tag => tag !== selected) : [...filters.tags, id] };
}
function tagCardCount(tag) {
  return Number.isSafeInteger(tag.cardCount) && tag.cardCount>=0 ? `${tag.cardCount.toLocaleString()} directly tagged` : 'Count unavailable';
}
function functionCountLabel(id, inDialog = false) {
  const element = inDialog ? 'p' : 'span';
  return `<${element} id="${inDialog?'related-function-count':`function-count-${esc(id)}`}" class="tag-card-count" data-function-count="${esc(id)}"${inDialog?' role="status"':''}>${filters.locked.includes('tags')?'Count unavailable':'Checking matches…'}</${element}>`;
}
function refreshFunctionCounts() {
  const targets = new Map(), related = $('#related-dialog');
  const scope = related.open ? related : view === 'explore' && $('#search-tools')?.open ? $('#tag-options') : null;
  for (const node of scope?.querySelectorAll('[data-function-count]') ?? []) {
    if (filters.locked.includes('tags')) {
      node.textContent = 'Count unavailable';
      continue;
    }
    const id = node.dataset.functionCount, selected = Boolean(selectedTag(id));
    const projected = selected ? filters : replaceCondition(filters, 'tags', conditionQuery(toggleFunction(id), 'tags'));
    const query = projected.error ? null : effectiveSearchQuery(projected.query.trim(), { count: true });
    if (!query) {
      node.textContent = 'Count unavailable';
      continue;
    }
    if (!targets.has(query)) targets.set(query, []);
    targets.get(query).push(node);
  }
  showFunctionCounts(targets);
}
function tagOptions(matches, hasCatalogMatches) {
  const pages=Math.max(1,Math.ceil(matches.length/TAG_PAGE_SIZE));
  tagPage=Math.min(tagPage,pages);
  const start=(tagPage-1)*TAG_PAGE_SIZE,shown=matches.slice(start,start+TAG_PAGE_SIZE);
  const locked=filters.locked.includes('tags');
  return `<div class="tag-results">${locked?'<p class="hint">Edit complex function expressions in the query above.</p>':''}
    ${shown.length?`<ul class="tag-options">${shown.map(tag=>`<li class="tag-choice"><strong title="${esc(tagName(tag.id))}">${esc(tagName(tag.id))}</strong>${functionCountLabel(tag.id)}
        <div class="tag-choice-actions"><button class="primary" data-tag="${esc(tag.id)}" aria-label="Add ${esc(tag.id)} filter" aria-describedby="function-count-${esc(tag.id)}" ${locked?'disabled':''}>Add</button>
        <button class="text-button tag-browse" data-browse-tag="${esc(tag.id)}" aria-label="Browse ${esc(tag.id)} relationships">Related ${icon('arrow',14)}</button></div></li>`).join('')}</ul>`
      : hasCatalogMatches ? '<p class="hint">All matching functions are selected.</p>' : unlistedFunctionOption(locked)}
    </div><div class="tag-pagination-slot">${pages>1?`
      <form id="tag-pagination" aria-label="Function pages" novalidate>
        <button type="button" class="icon-button" data-tag-page-step="-1" aria-label="Previous page" title="Previous page" ${tagPage===1?'disabled':''}>${icon('arrow',18)}</button>
        <label>Page <input id="tag-page-number" type="number" min="1" max="${pages}" step="1" value="${tagPage}" enterkeyhint="go"> <span>of ${pages}</span></label>
        <button type="submit" class="text-button">Go</button>
        <button type="button" class="icon-button" data-tag-page-step="1" aria-label="Next page" title="Next page" ${tagPage===pages?'disabled':''}>${icon('arrow',18)}</button>
        <select id="tag-page" aria-label="Jump to function page"><option value="" selected disabled>Jump to page</option>${Array.from({length:pages},(_,i)=>`<option value="${i+1}">${i+1} of ${pages}</option>`).join('')}</select>
      </form>`:''}</div>`;
}

function goToTagPage(value, focusSelector) {
  if (Number.isInteger(value)) tagPage = Math.max(1, value);
  refreshTagOptions();
  ($(focusSelector + ':enabled') ?? $('#tag-page-number') ?? $('#tag-search'))?.focus({ preventScroll: true });
}

function browseFunctions(id) {
  if (!tagById.has(id)) return;
  const dialog=$('#related-dialog');
  showDialog(`<h2>Related functions</h2><section class="function-discovery">
    <h3 id="browsed-function" tabindex="-1"></h3>
    <nav class="tag-history" aria-label="Function browsing history"><button class="secondary" data-tag-step="-1">Back</button><button class="secondary" data-tag-step="1">Forward</button></nav>
    <div id="tag-relationships"></div>
    <section aria-label="Example cards"><h4>Example cards</h4><p class="hint">Examples use this function alone and can include related tags.</p>
      <p id="tag-example-status" role="status"></p><div id="tag-examples"></div></section></section>`,dialog);
  const overlay=$('.function-discovery'),heading=$('#browsed-function');
  const examples=$('#tag-examples'),status=$('#tag-example-status');
  const back=overlay.querySelector('[data-tag-step="-1"]'),forward=overlay.querySelector('[data-tag-step="1"]');
  const history=[id];
  let index=0,controller,timer,exampleCards=[];
  function cancelExamples() {
    clearTimeout(timer);
    controller?.abort();
  }
  function loadExamples(tag) {
    cancelExamples();
    const {signal}=controller=new AbortController();
    exampleCards=[];
    examples.innerHTML='';
    status.textContent='Loading example cards…';
    timer=setTimeout(async()=>{
      const isCurrent=()=>!signal.aborted && dialog.open && overlay.isConnected;
      try {
        const {data}=await api('/api/search?'+new URLSearchParams({q:effectiveSearchQuery('otag:'+tag),page:1,order:'edhrec'}),{signal});
        if (!isCurrent()) return;
        status.textContent=data.length?'':'No paper cards matched this function.';
        exampleCards=data.slice(0,8);
        examples.innerHTML=exampleCards.length?`<ul class="tag-example-grid">${exampleCards.map((card,i)=>{
          const image=safeUrl(imageFor(card),true)||safeUrl(card.image_uris?.small||card.card_faces?.[0]?.image_uris?.small,true);
          return `<li><button type="button" class="tag-example" data-tag-example="${i}">${image?`<img src="${esc(image)}" alt="" width="488" height="680">`:'<span class="tag-example-missing" aria-hidden="true">Artwork unavailable</span>'}<span>${esc(card.name)}</span></button></li>`;
        }).join('')}</ul>`:'';
      } catch (error) {
        if (!isCurrent()) return;
        const empty=noCardsFound(error);
        status.textContent=empty?'No paper cards matched this function.':'Example cards are unavailable.';
        if (!empty) examples.innerHTML='<button class="secondary" data-tag-retry>Try again</button>';
      }
    },150);
  }
  function showTag() {
    const tag=tagById.get(history[index]);
    heading.textContent=tagName(tag.id);
    back.disabled=index===0;
    forward.disabled=index===history.length-1;
    $('#tag-relationships').innerHTML=`${functionCountLabel(tag.id, true)}<p class="tag-snapshot-count">${tagCardCount(tag)} in the ${esc(TAG_CATALOG.updated.slice(0,10))} snapshot.</p>
      <div class="tag-relations"><div><h4>Broader functions</h4>${tag.parents.length?`<ul>${tag.parents.map(parent=>`<li><button class="text-button" data-tag-navigate="${esc(parent)}">${esc(tagName(parent))}</button></li>`).join('')}</ul>`:'<p class="hint">None recorded.</p>'}</div>
      <label>Narrower functions<select id="tag-child" ${tag.children.length?'':'disabled'}><option value="">${tag.children.length?'Choose a narrower function':'None recorded'}</option>${tag.children.map(child=>`<option value="${esc(child)}">${esc(tagName(child))}</option>`).join('')}</select></label></div>
      ${tag.aliases.length?`<p>Aliases: ${esc(tag.aliases.join(', '))}</p>`:''}
      <div class="tag-discovery-actions"><button class="primary" id="tag-apply" ${selectedTag(tag.id)?'':'aria-describedby="related-function-count"'} ${filters.locked.includes('tags')?'disabled':''}>${tagFilterAction(tag.id)} filter</button>
      <a href="https://tagger.scryfall.com/tags/card/${encodeURIComponent(tag.id)}" target="_blank" rel="noreferrer">View on Tagger</a></div>
      ${filters.locked.includes('tags')?'<p class="hint">Edit complex function expressions in the Scryfall query.</p>':''}`;
    loadExamples(tag.id);
    refreshFunctionCounts();
    dialog.scrollTop=0;
    heading.focus({preventScroll:true});
  }
  function navigate(tag) {
    index+=1;
    history.splice(index,history.length-index,tag);
    showTag();
  }
  overlay.onchange=e=>{if(e.target.id==='tag-child'&&e.target.value)navigate(e.target.value);};
  overlay.onclick=e=>{
    const button=e.target.closest('button');
    if (!button) return;
    if (button.dataset.tagStep) {index+=Number(button.dataset.tagStep);showTag();}
    else if (button.dataset.tagNavigate) navigate(button.dataset.tagNavigate);
    else if (button.dataset.tagExample!==undefined) {
      const card=exampleCards[Number(button.dataset.tagExample)];
      if(card)showCardDetails({...printingState(card),zone:'main',relatedExample:button});
    } else if (button.hasAttribute('data-tag-retry')) {loadExamples(history[index]);heading.focus();}
    else if (button.id==='tag-apply'&&setCondition('tags',toggleFunction(history[index]),true,true)) {
      refreshFunctionFilters();
      dialog.close();
    }
  };
  dialog.onclose=()=>{
    if(dialog.open)return;
    cancelExamples();
    refreshFunctionCounts();
    (document.querySelector(`[data-browse-tag="${id}"]`) || $('#tag-search'))?.focus();
  };
  showTag();
}
function broadeningTools() {
  const options=relaxationOptions(broadening?.original || filters,current());
  if(!options.length&&!broadening)return '';
  return `<details id="broadening-tools" class="search-disclosure" ${broadeningOpen?'open':''}><summary>Broaden this search</summary><div class="broadening-content">
    ${options.length ? `<div class="relax-options">${options.map(o => `<button class="secondary" data-relax="${esc(o.key)}" ${broadening?.label === o.label ? 'disabled' : ''}>Ignore ${esc(o.label)}</button>`).join('')}</div>` : ''}
    ${broadening ? `<div class="broadening-note" role="status"><p><strong>Why these results:</strong> Ignored ${esc(broadening.label)}. Other original conditions were retained. A match does not guarantee the same effect.</p><p>Original query: <code>${esc(broadening.originalQuery)}</code></p><p>Alternative query: <code>${esc(broadening.query)}</code></p><button class="secondary" data-action="restore-search">Return to original search</button><p class="hint">Applying other search controls starts a new search.</p></div>` : ''}
  </div></details>`;
}
function broaden(key) {
  readFilters();
  const result = relaxSearch(broadening?.original || filters, current(), key);
  broadening = result; filters = result.filters.query.trim()?result.filters:parseQuery(result.query); broadeningOpen = true;view='explore';
  return search(false, true).then(()=>$('#result-heading')?.focus());
}
function restoreSearch() {
  if (!broadening) return;
  filters = broadening.original; broadening = null;
  return search().then(()=>$('#result-heading')?.focus());
}
function cardTile(c) {
  const copies = deckCardCopies(current(),c,'main');
  const image = imageFor(c);
  const quote=deckPrintingPrice(c,'regular','USD');
  const price = quote.cents===null ? 'Price unavailable' : money(quote.cents,'USD');
  return `<article class="card-tile"><button class="card-image-button" data-inspect="${esc(c.id)}" aria-label="Inspect ${esc(c.name)}">${image ? `<img src="${esc(safeUrl(image,true))}" alt="${esc(c.name)}" loading="lazy" width="488" height="680">` : `<div class="card-fallback">${esc(c.name)}<p>${esc(oracle(c))}</p></div>`}</button><div class="card-caption"><button data-inspect="${esc(c.id)}" class="card-name">${esc(c.name)}</button><button class="add-button ${copies ? 'added' : ''}" data-add="${esc(c.id)}" aria-label="${esc(addLabel(c))}" title="${esc(addLabel(c))}">${copies ? `<span>${copies}</span>` : icon('plus',17)}</button></div><div class="card-meta"><span>${esc(c.type_line?.split(' — ')[0])}</span><span>${price}</span></div>${current()?`<button class="text-button choose-deck" data-choose-add="${esc(c.id)}" aria-label="Choose another deck for ${esc(c.name)}">Add to…</button>`:''}</article>`;
}
function deckPanel(d) {
  return `<div class="panel-title"><span>Deck tracker</span><button class="text-button" data-action="toggle-tracker">Hide tracker</button></div><div class="deck-header"><h2 id="tracker-heading" tabindex="-1">${esc(d.name)}</h2><span class="format-badge">${esc(d.format)}</span>${identitySummary(d)}<p class="tracker-count"><strong>${stats(d).total}</strong> in playing deck · ${zoneCount(d,'sideboard')} sideboard</p><p class="hint">Adds default to Main deck.</p><button class="secondary" data-deck="${esc(d.id)}">Open full deck</button></div><div class="panel-content">${d.cards.length?deckList(d):'<p class="hint">No cards yet. Use Add on a result to choose copies for this deck.</p>'}</div>`;
}
function identitySummary(d, compact=false) {
  const colors=deckIdentity(d), names={W:'White',U:'Blue',B:'Black',R:'Red',G:'Green'};
  const missing=d.format==='commander'&&!d.cards.some(e=>zoneFor(e)==='command');
  return `<span class="identity-summary${compact?' compact-identity':''}" aria-label="${compact?'Color identity':d.format==='commander'?'Command-zone identity':'Main-deck identity'}: ${missing?'not designated':colors.map(c=>names[c]).join(', ')||'colorless'}">${missing?'Commander not designated':colors.length?mana(colors.map(c=>'{'+c+'}').join('')):'Colorless'}${compact?'':`<span>${d.format==='commander'?'Command-zone identity':'Main-deck identity'}</span>`}</span>`;
}
function openDeck(id) {
  if(!decks.some(d=>d.id===id))return;
  const changed=active!==id;active=id;view='deck';deckTab='cards';
  if(changed){editorOptions={layout:'visual-horizontal',group:'type',search:'',order:'name'};previewKey='';}
  render();$('#deck-title')?.focus();

}

const collectionOptions={view:'visual',group:'none',sort:'added',filter:'',page:1};
try{const saved=JSON.parse(localStorage.getItem('arcana.collection-view.v1'));for(const key of ['view','group','sort'])if(collectionChoices[key].some(([value])=>value===saved?.[key]))collectionOptions[key]=saved[key];if(['list','visual-vertical'].includes(saved?.view))collectionOptions.view=saved.view==='list'?'text':'visual';if(typeof saved?.filter==='string')collectionOptions.filter=saved.filter.slice(0,300);}catch{}
function saveCollectionOptions(){const {page,...preferences}=collectionOptions;try{localStorage.setItem('arcana.collection-view.v1',JSON.stringify(preferences));}catch{toast('Collection view kept for this session.');}}
function changeCollectionPage(page,step){
  collectionOptions.page=page;render();
  const nav=$('.collection-pagination');
  (nav?.querySelector(`[data-collection-page-step="${step}"]:not(:disabled)`)||nav?.querySelector('select'))?.focus({preventScroll:true});
  $('#collection-results')?.scrollIntoView({block:'start'});
}
function collectionLotDialog(card=null,index=null,back=null){
  if(index!==null){card=collection[index]?.card;if(!card){toast('This owned card is no longer available.');return;}}
  if(!card){
    showDialog('<h2>Add owned card</h2><div class="owned-search-wrap"><label>Search card names<input id="owned-search" type="search" role="combobox" aria-autocomplete="list" aria-controls="owned-matches" aria-describedby="owned-search-status" aria-expanded="false" autocomplete="off" placeholder="Type a card name"></label><div id="owned-matches" class="owned-suggestions" role="listbox" aria-label="Card name suggestions" tabindex="-1" hidden></div></div><p id="owned-search-status" role="status">Type a letter to search card names.</p><button class="secondary" id="owned-cancel">Cancel</button>');
    const input=$('#owned-search'),matches=$('#owned-matches'),status=$('#owned-search-status');let revision=0,timer,choices=[],activeOption=-1;
    const choose=id=>{const selected=choices.find(c=>c.id===id);if(selected){revision++;collectionLotDialog(selected);}};
    input.oninput=()=>{const version=++revision,value=input.value.trim();clearTimeout(timer);dismiss();matches.innerHTML='';choices=[];if(!value){status.textContent='Type a letter to search card names.';return;}status.textContent='Searching…';timer=setTimeout(async()=>{try{
      const literal=value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\//g,'\\/');
      const data=await api('/api/search?'+new URLSearchParams({q:'game:paper name:/^'+literal+'/',order:'name'}));
      if(version!==revision||!input.isConnected)return;choices=data.data;matches.innerHTML=choices.map((c,i)=>`<button type="button" role="option" tabindex="-1" id="owned-option-${i}" data-owned-choice="${esc(c.id)}" aria-selected="false">${esc(c.name)}</button>`).join('');matches.hidden=!choices.length||document.activeElement!==input;input.setAttribute('aria-expanded',String(!matches.hidden));status.textContent=choices.length+' matching card names.';
    }catch(error){if(version===revision&&input.isConnected)status.textContent=noCardsFound(error)?'No cards match that name.':error.message;}},250);};
    matches.onclick=e=>{const button=e.target.closest('[data-owned-choice]');if(button)choose(button.dataset.ownedChoice);};
    const dismiss=()=>{matches.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');matches.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected','false');activeOption=-1;};
    input.onfocus=()=>{if(choices.length){matches.hidden=false;input.setAttribute('aria-expanded','true');}};
    input.onblur=e=>{if(!matches.contains(e.relatedTarget))dismiss();};
    input.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();revision++;clearTimeout(timer);if(!matches.hidden)dismiss();else closeDialog();return;}
      if(['ArrowDown','ArrowUp'].includes(e.key)&&choices.length){
        e.preventDefault();matches.hidden=false;
        const step=e.key==='ArrowDown'?1:-1;
        activeOption=activeOption<0?(step===1?0:choices.length-1):(activeOption+step+choices.length)%choices.length;
        input.setAttribute('aria-activedescendant','owned-option-'+activeOption);input.setAttribute('aria-expanded','true');
        for(const [i,node] of [...matches.querySelectorAll('[role="option"]')].entries())node.setAttribute('aria-selected',String(i===activeOption));
        matches.querySelector('#owned-option-'+activeOption)?.scrollIntoView({block:'nearest'});
      }
      if(e.key==='Enter'&&activeOption>=0&&!matches.hidden){e.preventDefault();choose(choices[activeOption].id);}
    };
    $('#owned-cancel').onclick=()=>closeDialog();input.focus();return;
  }
  const original=collection[index],originalSnapshot=JSON.stringify(original),draft=new Map();let selected=card,printings=[card],page=0;
  const key=()=>[selected.id,$('#owned-finish').value,$('#owned-condition').value].join('|');
  showDialog(`<h2>${original?'Update card in collection':'Update collection'}</h2><div class="owned-editor"><div id="owned-art"></div><form id="owned-form"><h3>${esc(card.name)}</h3><label>Version<select id="owned-version"></select></label><button type="button" class="text-button" id="owned-load" hidden>Retry loading versions</button><p id="owned-status" role="status"></p><label>Finish<select id="owned-finish">${['regular','foil','etched'].map(f=>`<option value="${f}" ${original?.finish===f?'selected':''}>${f}</option>`).join('')}</select></label><label>Condition<select id="owned-condition"><option value="">Not recorded</option>${Object.entries(CONDITION_LABELS).map(([v,l])=>`<option value="${v}" ${original?.condition===v?'selected':''}>${l}</option>`).join('')}</select></label><p id="owned-existing"></p><label>${original?'Quantity':'Quantity of this version'}</label><div class="owned-quantity"><button type="button" class="secondary" id="owned-minus" aria-label="Subtract one owned copy">−</button><input id="owned-qty" aria-label="Owned quantity" type="number" min="0" max="9999" step="1"><button type="button" class="secondary" id="owned-plus" aria-label="Add one owned copy">+</button></div><p id="owned-error" role="alert"></p><div class="settings-actions"><button class="primary">${original?'Update card':'Update collection'}</button><button type="button" class="secondary" id="owned-cancel">Cancel</button></div></form></div>`);
  const form=$('#owned-form'),qty=$('#owned-qty');let currentKey='';
  const remember=()=>{if(currentKey)draft.set(currentKey,{card:selected,finish:$('#owned-finish').value,condition:$('#owned-condition').value,qty:Number(qty.value)});};
  const display=()=>{const first=!currentKey;currentKey=key();const lot=collection.find(l=>[l.card.id,l.finish,l.condition||''].join('|')===currentKey);if(original){if(first)qty.value=original.qty;$('#owned-existing').textContent=lot&&lot!==original?`These copies will combine with ${lot.qty} copies already recorded with this version, finish and condition.`:'Changes apply to the owned card you opened.';}else{qty.value=draft.get(currentKey)?.qty??lot?.qty??0;$('#owned-existing').textContent='Current quantity for this version, finish and condition: '+(lot?.qty||0);}const image=safeUrl(imageFor(selected),true);$('#owned-art').innerHTML=image?`<img src="${esc(image)}" alt="${esc(selected.name)}">`:'<p>Artwork unavailable.</p>';};
  const options=()=>{$('#owned-version').innerHTML=printings.map(c=>`<option value="${esc(c.id)}" ${c.id===selected.id?'selected':''}>${esc(printingLabel(c))}</option>`).join('');};
  const showFinishes=(preferred=$('#owned-finish').value)=>{
    const finishes=Array.isArray(selected.finishes)&&selected.finishes.length?deckFinishOptions(selected):['regular','foil','etched'];
    const unavailable=selected.id===original?.card.id&&preferred===original.finish&&!finishes.includes(preferred);
    $('#owned-finish').innerHTML=finishes.map(f=>`<option value="${f}">${f==='regular'?'Nonfoil':f==='foil'?'Foil':'Etched'}</option>`).join('')+(unavailable?`<option value="${esc(preferred)}">${esc(preferred)} (unavailable)</option>`:'');
    $('#owned-finish').value=finishes.includes(preferred)||unavailable?preferred:finishes[0]||'';
  };
  for(const id of ['owned-finish','owned-condition'])$('#'+id).onchange=()=>{if(!original&&currentKey)draft.set(currentKey,{card:selected,finish:currentKey.split('|')[1],condition:currentKey.split('|')[2],qty:Number(qty.value)});display();};
  $('#owned-version').onchange=()=>{if(!original)remember();selected=printings.find(c=>c.id===$('#owned-version').value)||selected;showFinishes();display();};
  $('#owned-minus').onclick=()=>qty.value=Math.max(0,Number(qty.value)-1);$('#owned-plus').onclick=()=>qty.value=Math.min(9999,Number(qty.value)+1);
  $('#owned-cancel').onclick=back || closeDialog;
  if(back){
    $('#owned-cancel').textContent='Back to card details';
    $('#dialog h2').textContent='Add this card to collection';
    $('#dialog').setAttribute('aria-label','Add this card to collection');
  }
  let versionsLoading=false,versionsComplete=false;
  $('#owned-load').onclick=async()=>{if(versionsLoading||versionsComplete)return;versionsLoading=true;const button=$('#owned-load');button.hidden=true;try{if(!card.oracle_id)throw Error('Versions unavailable for this stored card.');while(!versionsComplete&&form.isConnected&&$('#dialog').open!==false){$('#owned-status').textContent='Loading versions… '+printings.length+' available so far.';const data=await api('/api/printings?'+new URLSearchParams({oracle:card.oracle_id,page:page+1}));if(!form.isConnected||$('#dialog').open===false)return;if(!Array.isArray(data.data)||!data.data.length)throw Error('No printings were returned. Retry loading versions.');const verified=data.data.map(c=>validatePrinting(card,c));page++;printings=[...new Map([...printings,...verified].map(c=>[c.id,c])).values()];options();versionsComplete=!data.has_more;if(page>=1000&&!versionsComplete)throw Error('Version limit reached. Loaded versions remain available.');}if(form.isConnected)$('#owned-status').textContent=printings.length+' versions available in the dropdown.';}catch(error){if(form.isConnected){$('#owned-status').textContent=error.message;button.hidden=false;}}finally{versionsLoading=false;}};
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      const next=structuredClone(collection);
      if(original){
        if(collection[index]!==original||JSON.stringify(original)!==originalSnapshot)throw Error('This owned card changed while editing. Close this window and reopen the card.');
        const amount=Number(qty.value);
        if(!String(qty.value).trim()||!Number.isInteger(amount)||amount<0||amount>9999)throw Error('Enter a whole number from 0 to 9999.');
        const edited={...next.splice(index,1)[0],card:selected,finish:$('#owned-finish').value,condition:$('#owned-condition').value,qty:amount,updatedAt:new Date().toISOString()};
        if(!edited.condition)delete edited.condition;
        if(amount){
          if(selected.finishes?.length&&!deckFinishOptions(selected).includes(edited.finish))throw Error('Choose a finish available for this printing.');
          const target=next.find(lot=>lot.card.id===edited.card.id&&lot.finish===edited.finish&&(lot.condition||'')===(edited.condition||''));
          if(target){target.qty+=amount;target.updatedAt=edited.updatedAt;}
          else next.splice(index,0,edited);
        }
      }else{
        remember();
        for(const [lotKey,lot] of draft){
          if(!Number.isInteger(lot.qty)||lot.qty<0||lot.qty>9999)throw Error('Enter a whole number from 0 to 9999.');
          if(lot.qty&&lot.card.finishes?.length&&!deckFinishOptions(lot.card).includes(lot.finish))throw Error('Choose a finish available for this printing.');
          const position=next.findIndex(l=>[l.card.id,l.finish,l.condition||''].join('|')===lotKey);
          if(lot.qty){const previous=collection.find(l=>[l.card.id,l.finish,l.condition||''].join('|')===lotKey);lot.addedAt=previous?previous.addedAt:new Date().toISOString();lot.updatedAt=new Date().toISOString();if(!lot.condition)delete lot.condition;if(position>=0)next[position]=lot;else next.push(lot);}
          else if(position>=0)next.splice(position,1);
        }
      }
      validateCollection(next);
      if(storageError)throw Error('Resolve the workspace storage warning before updating this card. Save a workspace copy to protect your collection.');
      try{writeStoredWorkspace(JSON.stringify(workspaceFile(decks,next)));}
      catch(error){throw Error('Could not save this card. The original collection is unchanged. Save a workspace copy or free browser storage, then retry. '+error.message);}
      collection=next;updateBackupStatus();
      if(!back)closeDialog();render();if(back)back();
      toast(storageError?'Collection kept for this session; save a workspace copy.':original?'Owned card updated.':'Collection updated.');
    }catch(error){$('#owned-error').textContent=error.message;}
  };
  options();showFinishes(original?.finish);display();$('#owned-load').onclick();
}
const importCardPool=new Map();
function collectionImport(){
  showDialog(`<h2>Upload collection</h2><p>Choose a TXT or CSV file, or paste card data. Check the totals before uploading.</p>
    <form id="collection-import">
      <div id="collection-upload-inputs">
        <label>Upload action<select name="mode" id="collection-import-mode"><option value="add">Add copies to current inventory</option><option value="replace">Replace entire inventory</option></select></label>
        <div id="collection-impact" role="status"></div>
        <div id="collection-replace-review" hidden>
          <p>Replacement removes all current inventory lots and stores only this upload. Decks and prices on deck cards are retained.</p>
          <button type="button" class="secondary" id="collection-upload-backup">Save current workspace copy</button>
          <label class="import-confirm"><input type="checkbox" id="collection-confirm-replace"> I confirm replacing the entire inventory with this upload</label>
        </div>
        <label>TXT or CSV file<input id="collection-csv-file" type="file" accept=".txt,.csv,text/plain,text/csv"></label>
        <label>Card list or CSV<textarea name="list" rows="7" required placeholder="Paste your own card data here…"></textarea></label>
        <details class="import-examples">
          <summary>Examples of accepted text and CSV</summary>
          <figure><figcaption>Plain TXT</figcaption><pre>2 Sol Ring&#10;1x Arcane Signet (tmc)</pre></figure>
          <figure><figcaption>CSV</figcaption><pre>Quantity,Name,Finish,Condition&#10;1,&quot;Aang, Air Nomad&quot;,Normal,NM</pre></figure>
          <figure><figcaption>Tab-separated TXT</figcaption><pre>Quantity&#9;Card name&#9;Set&#10;1&#9;Arcane Signet&#9;SOC</pre></figure>
        </details>
        <div id="collection-mapping"></div>
        <div class="collection-upload-summary"><div id="collection-syntax" role="status"></div><div id="collection-notices"></div></div>
      </div>
      <section id="collection-upload-review" hidden></section>
      <div class="collection-upload-actions">
        <p id="collection-import-error" role="alert"></p>
        <div id="collection-import-preview" role="status"></div>
        <button type="submit" id="collection-upload-submit" class="primary" disabled>Upload</button>
      </div>
    </form>`);
  const form=$('#collection-import'),button=$('#collection-upload-submit'),responses=new Map(),cache=new Map();let review=null,plan=null,mapping=null,revision=0,pending=false,applied=false,cooldownUntil=0,inventoryReview='',issues=[],omitted=0;
  const mode=()=>$('#collection-import-mode').value==='replace'?'replace':'add';
  $('#collection-upload-backup').onclick=()=>saveWorkspaceCopy();
  const lookup=async(url,options)=>{if(!form.isConnected||$('#dialog').open===false)throw Error('Upload closed.');const key=url+(options?.body||'');if(responses.has(key))return responses.get(key);const data=await api(url,options);responses.set(key,data);return data;};
  const progress=message=>{if(form.isConnected)$('#collection-import-preview').textContent=message;};
  const issueLabels={
    Printing:'Can’t find the requested printing',
    Language:'Can’t find the requested language',
    Finish:'Requested finish unavailable',
    'Card name':'Can’t find card name',
    'Ambiguous name':'Card name matches multiple cards',
  };
  const issueTypes=Object.keys(issueLabels);
  const isNameIssue=type=>type==='Card name'||type==='Ambiguous name';
  const overReviewLimit=()=>issueTypes.some(type=>issues.filter(issue=>issue.category===type||isNameIssue(type)&&isNameIssue(issue.category)).length>20);
  const issueError=(category,message)=>Object.assign(Error(message),{category});
  const finishFor=(card,row)=>row.finishUnspecified&&!card.finishes?.includes('nonfoil')
    ? (card.finishes?.includes('foil')?'foil':card.finishes?.includes('etched')?'etched':'regular')
    : row.finish;
  const resolvedLot=(card,row,finish=finishFor(card,row))=>({card,qty:row.qty,finish,...(row.condition?{condition:row.condition}:{})});
  const reviewPanel=$('#collection-upload-review');
  const showReview=()=>{
    $('#collection-upload-inputs').hidden=true;
    reviewPanel.hidden=false;
    const counts=issueTypes.map(type=>[type,issues.filter(issue=>issue.category===type).length]).filter(([,n])=>n);
    const overLimit=overReviewLimit();
    const copies=review.reduce((sum,lot)=>sum+lot.qty,0);
    const summary=overLimit?`${copyCount(copies)} matched.`:`${copyCount(copies)} ready to ${mode()==='replace'?'replace the entire inventory':'add'}.`;
    reviewPanel.innerHTML='<h3 tabindex="-1" id="collection-review-heading">'+(overLimit?'Correct the list before importing':'Import check complete')+'</h3>'+
      (overLimit?'<div class="collection-upload-problems collection-upload-blocked"><p>More than 20 rows need help in at least one category.</p><p>Correct the card names or printing details in the source file, then upload it again. You can also split the list into smaller uploads.</p></div>':'')+
      '<p>'+issues.length+' '+(issues.length===1?'row needs':'rows need')+' attention. '+summary+'</p>'+
      (omitted?'<p class="collection-upload-problems">'+omitted+' '+(omitted===1?'row explicitly skipped.':'rows explicitly skipped.')+'</p>':'')+
      (counts.length?'<div class="collection-upload-problems"><h4>Lookup issues</h4><ul>'+counts.map(([type,n])=>'<li>'+issueLabels[type]+' · '+n+'</li>').join('')+'</ul></div>':'')+
      '<button type="button" class="secondary" id="collection-abort-upload">Abort import</button>';
    $('#collection-abort-upload').onclick=()=>closeDialog();
    button.textContent=issues.length?'Resolve errors':'Finish import';
    button.hidden=overLimit;
    $('#dialog .dialog-close').hidden=overLimit;
    button.disabled=overLimit||(!issues.length&&!review.length);
    progress('');
    $('#collection-review-heading').focus();
  };
  const showIssue=async()=>{
    const issue=issues[0],{row,card}=issue;
    $('#collection-import-error').textContent='';
    reviewPanel.innerHTML='<h3 tabindex="-1" id="collection-review-heading">'+issueLabels[issue.category]+'</h3>'+
      '<div class="collection-upload-problems"><p><strong>'+esc(issue.label)+'</strong></p><p>'+esc(issue.message)+'</p></div>'+
      '<p>'+esc([row.qty+' copies',row.language&&'Language '+row.language,row.collectorNumber&&'Collector number '+row.collectorNumber,!row.finishUnspecified&&'Finish '+row.finish].filter(Boolean).join(' · '))+'</p>'+
      '<p>'+issues.length+' '+(issues.length===1?'row':'rows')+' left to review.</p>'+
      '<div id="collection-resolution-art"></div><div id="collection-resolution-options"></div><div class="settings-actions"><button class="secondary" type="button" id="collection-skip-row">Skip row</button><button class="secondary" type="button" id="collection-abort-upload">Abort import</button></div>';
    $('#collection-review-heading').focus();
    button.disabled=true;
    const advance=()=>{
      issues.shift();
      if(issues.length)void showIssue();
      else showReview();
    };
    $('#collection-skip-row').onclick=()=>{omitted++;advance();};
    $('#collection-abort-upload').onclick=()=>closeDialog();
    if(!card?.oracle_id)return;
    const art=$('#collection-resolution-art');
    const showArt=printing=>{
      const src=safeUrl(imageFor(printing),true);
      art.innerHTML=src?'<img src="'+esc(src)+'" alt="'+esc(printing.name)+'">':'';
    };
    showArt(card);
    const options=$('#collection-resolution-options');
    options.textContent='Loading printings…';
    const choices=[];
    try{
      for(let page=1;;page++){
        if(!form.isConnected||issues[0]!==issue)return;
        const data=await lookup('/api/printings?'+new URLSearchParams({oracle:card.oracle_id,page,multilingual:'1'}));
        choices.push(...data.data.filter(printing=>printing.oracle_id===card.oracle_id));
        if(!data.has_more)break;
      }
    }catch(error){
      if(!form.isConnected||issues[0]!==issue)return;
      options.innerHTML='<p>Could not load all printings. '+(error.status===429?'Wait for the lookup cooldown, then retry.':'Check your connection and retry.')+'</p><button type="button" class="secondary" id="collection-retry-printings">Retry printings</button>';
      $('#collection-retry-printings').onclick=()=>void showIssue();
      return;
    }
    if(!form.isConnected||issues[0]!==issue)return;
    const variants=choices.flatMap(printing=>(printing.finishes||[]).map(finish=>({printing,finish:finish==='nonfoil'?'regular':finish})));
    if(!variants.length){options.textContent='No supported paper printings are available for this name.';return;}
    options.innerHTML='<label>Printing and finish<select id="collection-resolved-printing"><option value="">Choose a printing</option>'+
      variants.map(({printing,finish},i)=>'<option value="'+i+'">'+esc((printing.set_name||printing.set||'Unknown set')+' #'+(printing.collector_number||'—')+' · '+(printing.lang||'—')+' · '+(finish==='regular'?'nonfoil':finish))+'</option>').join('')+
      '</select></label><button type="button" class="primary" id="collection-use-printing" disabled>Use this printing</button>';
    const select=$('#collection-resolved-printing'),use=$('#collection-use-printing');
    select.onchange=()=>{use.disabled=select.value==='';showArt(use.disabled?card:variants[Number(select.value)].printing);};
    use.onclick=()=>{
      const choice=select.value===''?null:variants[Number(select.value)];
      if(!choice)return;
      review.push(resolvedLot(choice.printing,row,choice.finish));advance();
    };
  };
  const showMappingButton=format=>{
    const label=format==='tsv'?'Change tab-separated columns':'Change CSV columns';
    $('#collection-mapping').innerHTML='<button type="button" class="secondary" id="csv-edit-mapping">'+label+'</button>';
    $('#csv-edit-mapping').onclick=()=>{revision++;validate(true);$('#csv-has-header')?.focus();};
  };
  const validate=(editMapping=false)=>{
    const syntax=$('#collection-syntax');
    progress('');plan=null;button.disabled=true;$('#collection-import-error').textContent='';$('#collection-notices').innerHTML='';
    $('#collection-impact').textContent='';$('#collection-replace-review').hidden=true;
    delete syntax.dataset.valid;
    const text=String(new FormData(form).get('list')||'');
    try{
      const result=prepareCollectionUpload(text,mapping,editMapping);
      if(result.needsMapping){
        syntax.textContent='Waiting for column mappings. Assign Quantity and Name, then check syntax.';
        const label=result.format==='tsv'?'Define tab-separated columns':'Define CSV columns';
        const hasHeader=mapping?.header??result.suggestHeaders;
        const fields=Array.from({length:result.width},(_,i)=>{
          const sample=esc(result.preview.map(row=>row[i]||'').join(' / ').slice(0,120));
          const selected=mapping?.columns[i]??result.suggestedColumns[i];
          return `<label>Column ${i+1} · ${sample}<select data-csv-column="${i}"><option value="">Ignore this column</option>${COLLECTION_COLUMNS.map(c=>`<option${c===selected?' selected':''}>${c}</option>`).join('')}</select></label>`;
        }).join('');
        $('#collection-mapping').innerHTML=`<h3>${label}</h3><label class="import-confirm"><input type="checkbox" id="csv-has-header"${hasHeader?' checked':''}> First row contains column headings</label>${fields}<button type="button" class="secondary" id="csv-check-mapping">Check syntax</button>`;
        $('#csv-check-mapping').onclick=()=>{
          mapping={header:$('#csv-has-header').checked,columns:[...form.querySelectorAll('[data-csv-column]')].map(node=>node.value)};
          validate();
          $('#csv-edit-mapping')?.focus();
        };
        return;
      }
      if(result.format)showMappingButton(result.format);
      else $('#collection-mapping').innerHTML='';
      const replacing=mode()==='replace';
      const replacementBlocked=replacing&&result.skipped.length>0;
      const copies=result.rows.reduce((n,row)=>n+row.qty,0),current=count({cards:collection});
      if(!replacementBlocked){
        inventoryReview=JSON.stringify(collection);
        plan=result;
        $('#collection-replace-review').hidden=!replacing;
        $('#collection-impact').textContent=replacing?'Replace '+current+' current copies in '+collection.length+' lots with '+copies+' uploaded copies.':'Add '+copies+' copies: '+current+' → '+(current+copies)+' owned copies. Re-uploading this file adds them again.';
      }else $('#collection-import-error').textContent='Replacement requires every row to be valid. Correct or remove the listed rows.';
      syntax.textContent='Syntax valid · '+result.rows.length+' '+(result.rows.length===1?'card row':'card rows')+' · '+copyCount(copies)+'.';
      syntax.dataset.valid='';
      const needsConfirm=result.ignored.length||result.skipped.length;
      const notices=$('#collection-notices');
      notices.innerHTML=`<p class="collection-upload-columns"><strong>Processed columns</strong> ${result.accepted.map(esc).join(', ')}</p>`+
        (result.rows.some(row=>row.set&&!row.collectorNumber)?'<p>With no collector number, Arcana uses a matching printing from the specified edition.</p>':'')+
        (needsConfirm?`<div class="collection-upload-problems">
          ${result.ignored.length?`<p><strong>Columns to ignore</strong> ${result.ignored.map(esc).join(', ')}</p>`:''}
          ${result.skipped.length?`<h3>${replacementBlocked?'Rows to correct':'Rows to skip'}</h3><ul>${result.skipped.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>`:''}
          ${replacementBlocked?'':'<label class="import-confirm"><input type="checkbox" id="collection-accept-ignored"> Upload valid rows using only the processed columns</label>'}
        </div>`:'');
      const confirm=$('#collection-accept-ignored');
      if(confirm)confirm.onchange=()=>{button.disabled=!confirm.checked||pending||Date.now()<cooldownUntil;};
      button.disabled=Boolean(needsConfirm)||pending||Date.now()<cooldownUntil;button.textContent='Upload';
    }catch(error){
      syntax.textContent='';
      $('#collection-import-error').textContent=error.message;
      if(!editMapping&&!$('#collection-mapping').innerHTML){
        const format=collectionUploadFormat(text);
        if(format!=='txt')showMappingButton(format);
      }
    }
  };
  form.oninput=e=>{if(['collection-accept-ignored','collection-confirm-replace','collection-resolved-printing'].includes(e?.target?.id))return;if(e?.target?.id==='collection-import-mode'){revision++;review=null;$('#collection-confirm-replace').checked=false;validate();return;}if(e?.target?.dataset?.csvColumn!==undefined||e?.target?.id==='csv-has-header'){revision++;review=null;plan=null;button.disabled=true;$('#collection-syntax').textContent='Column mapping changed. Check syntax again.';return;}revision++;review=null;mapping=null;$('#collection-mapping').innerHTML='';$('#collection-import-preview').textContent='';validate();};
  $('#collection-csv-file').onchange=async e=>{revision++;review=null;plan=null;mapping=null;button.disabled=true;const version=revision,file=e.target.files[0];if(!file)return;try{if(!/\.(txt|csv)$/i.test(file.name))throw Error('Choose a .txt or .csv file.');if(file.size>15_000_000)throw Error('File exceeds 15 MB.');const text=await file.text();if(form.isConnected&&revision===version){form.querySelector('textarea').value=text;$('#collection-mapping').innerHTML='';validate();}}catch(error){if(form.isConnected)$('#collection-import-error').textContent=error.message;}};
  form.onsubmit=async e=>{e.preventDefault();if(applied||pending||Date.now()<cooldownUntil||!form.isConnected||$('#dialog').open===false)return;if(review&&issues.length){if(!overReviewLimit())await showIssue();return;}if(review&&!review.length)return;if(!plan)validate();if(!plan)return;if((plan.ignored.length||plan.skipped.length)&&!$('#collection-accept-ignored').checked)return;if(mode()==='replace' && inventoryReview!==JSON.stringify(collection)){revision++;review=null;$('#collection-confirm-replace').checked=false;validate();$('#collection-import-error').textContent='Inventory changed. Review the updated replacement totals and confirm again.';return;}if(mode()==='replace'&&!$('#collection-confirm-replace').checked){$('#collection-import-error').textContent='Confirm replacing the entire inventory before uploading.';return;}const operationMode=mode(),operationRevision=revision,inventorySnapshot=JSON.stringify(collection);pending=true;button.disabled=true;button.textContent='Uploading…';$('#collection-import-error').textContent='';try{
    if(storageError)throw Error('Resolve the workspace storage warning before uploading. '+storageError);
    if(!review){
      const version=revision,{rows:parsed,format,firstRow,rowNumbers}=plan;
      issues=[];omitted=plan.skipped.length;
      const pool=[...importCardPool.values(),...collection.map(l=>l.card),...decks.flatMap(d=>d.cards.map(e=>e.card))];
      const indexCards=values=>{const index=new Map();for(const c of values)for(const name of new Set([c.name,...(c.card_faces||[]).map(f=>f.name)].filter(Boolean))){const key=name.toLowerCase();if(!index.has(key))index.set(key,[]);index.get(key).push(c);}return index;};
      const localIndex=indexCards(pool);
      const printingKey=row=>JSON.stringify([row.name,row.set,row.language,row.finish,row.collectorNumber,row.finishUnspecified]);
      const sameNumber=(card,row)=>!row.collectorNumber||String(card.collector_number||'').localeCompare(row.collectorNumber,undefined,{numeric:true,sensitivity:'base'})===0;
      const matchesRow=(c,row)=>(c.name.toLowerCase()===row.name.toLowerCase()||c.card_faces?.some(f=>f.name?.toLowerCase()===row.name.toLowerCase()))&&(!row.language||c.lang===row.language)&&(!row.set||[c.set,c.set_name].some(v=>v&&normalizeEdition(v)===normalizeEdition(row.set)))&&sameNumber(c,row)&&(row.finishUnspecified||c.finishes?.includes(row.finish==='regular'?'nonfoil':row.finish));
      const local=new Map();
      for(const row of parsed){
        const matches=new Map((localIndex.get(row.name.toLowerCase())||[]).filter(c=>matchesRow(c,row)).map(c=>[c.id,c]));
        if(matches.size===1)local.set(printingKey(row),matches.values().next().value);
      }
      const names=[...new Set(parsed.filter(row=>!row.set&&!row.language&&!local.has(printingKey(row))).map(p=>p.name.split(' // ')[0]))],cards=[],resolved=[];
      for(let i=0;i<names.length;i+=75){
        if(!form.isConnected||$('#dialog').open===false)return;if(version!==revision)throw Error('List changed; review it again.');
        progress('Looking up names '+(i+1)+'–'+Math.min(i+75,names.length)+' of '+names.length+'. Completed lookups are retained for retry.');
        const data=await lookup('/api/collection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({names:names.slice(i,i+75)})}).catch(error=>{
          if(error.status===429)throw error;
          throw Error('Could not look up names '+(i+1)+'–'+Math.min(i+75,names.length)+' of '+names.length+'. Check your connection, then retry the upload.');
        });
        cards.push(...data.data);for(const c of data.data){importCardPool.set(c.id,c);if(importCardPool.size>5000)importCardPool.delete(importCardPool.keys().next().value);}
      }
      const remoteIndex=indexCards(cards);
      const printingResults=new Map();
      let editions;
      const setCode=row=>{
        const edition=normalizeEdition(row.set);
        const matches=editions.get(edition)||[];
        if(matches.length!==1)throw issueError('Printing',matches.length?'Set name is ambiguous. Use the set code in the upload.':'Set is unrecognized. Check the edition name or use its set code.');
        return matches[0];
      };
      const printingTerm=(row,set)=>'!"'+row.name.split(' // ')[0].replace(/["\\]/g,'\\$&')+'"'+(set?' set:'+set:'')+(row.language?' lang:'+row.language:'');
      const matchDefault=row=>resolveImport([{name:row.name,qty:1}],remoteIndex.get(row.name.toLowerCase())||[]);
      const needsAlternate=(row,card)=>!card||!row.finishUnspecified&&card.finishes&&!card.finishes.includes(row.finish==='regular'?'nonfoil':row.finish);
      const checkCurrentUpload=()=>{
        if(!form.isConnected||$('#dialog').open===false)throw Error('Upload closed.');
        if(version!==revision)throw Error('List changed; review it again.');
      };
      const lookupPrintings=async(rowIndex,constrained)=>{
        const row=parsed[rowIndex],key=printingKey(row);
        if(!printingResults.has(key)){
          const batch=new Map();
          let queryLength=32;
          for(let i=rowIndex;i<parsed.length&&batch.size<20;i++){
            const next=parsed[i],nextKey=printingKey(next);
            if(Boolean(next.set||next.language)!==constrained||local.has(nextKey)||cache.has(nextKey)||printingResults.has(nextKey)||batch.has(nextKey))continue;
            const codes=next.set?editions?.get(normalizeEdition(next.set)):[''];
            if(codes?.length!==1)continue;
            if(!constrained&&i!==rowIndex){
              const result=matchDefault(next);
              if(result.problems.some(entry=>entry.reason==='Ambiguous name')||!needsAlternate(next,result.entries[0]?.card))continue;
            }
            const term=printingTerm(next,codes[0]);
            if(batch.size&&queryLength+term.length+6>1450)break;
            batch.set(nextKey,term);
            queryLength+=term.length+6;
          }
          const q='game:paper unique:prints ('+[...new Set(batch.values())].map(term=>'('+term+')').join(' OR ')+')';
          const batchCards=[];
          progress('Resolving '+(rowIndex+1)+' of '+parsed.length+' card rows · Looking up '+batch.size+' together.');
          for(let page=1;;page++){
            checkCurrentUpload();
            const result=await lookup('/api/search?'+new URLSearchParams({q,order:'name',page})).catch(error=>{
              if(noCardsFound(error)){if(page===1)return {data:[]};throw Error('Printing lookup stopped before all pages returned. Retry the upload.');}
              throw error;
            });
            batchCards.push(...result.data);
            if(!result.has_more)break;
            if(page>=1000)throw Error('Printing lookup is incomplete. No changes applied.');
          }
          const index=indexCards(batchCards);
          for(const batchKey of batch.keys())printingResults.set(batchKey,index);
        }
        return printingResults.get(key).get(row.name.toLowerCase())||[];
      };
      for(const [rowIndex,row] of parsed.entries()){
        if(!form.isConnected||$('#dialog').open===false)return;
        if(version!==revision)throw Error('List changed; review it again.');
        const sourceRow=format==='tsv'?'Tab-separated row '+rowNumbers[rowIndex]:format==='csv'?'CSV row '+(firstRow+rowIndex):'';
        const label=[sourceRow,row.name,row.set].filter(Boolean).join(' · ');
        progress('Resolving '+(rowIndex+1)+' of '+parsed.length+' card rows · '+row.name);
        let card=local.get(printingKey(row));
        try {
          if(card){/* Reuse the already verified local printing. */}
          else if(row.set||row.language){
            const cacheKey=printingKey(row);
            if(cache.has(cacheKey))card=cache.get(cacheKey);else{
              if(row.set&&!editions){
                const sets=await lookup('/api/collection-sets').catch(error=>{
                  if(error.status===404)throw Error('The running Arcana server could not load the edition catalog. Restart the Arcana CMD server, refresh this page and try the upload again.');
                  throw error;
                });
                editions=new Map();
                for(const {code,name} of sets){
                  const key=normalizeEdition(name);
                  editions.set(key,[...(editions.get(key)||[]),code]);
                }
                for(const {code} of sets)editions.set(code,[code]);
              }
              const set=row.set?setCode(row):'';
              const editionMatches=(await lookupPrintings(rowIndex,true)).filter(c=>(!set||c.set===set)&&sameNumber(c,row));
              const languageMatches=editionMatches.filter(c=>!row.language||c.lang===row.language);
              const candidates=languageMatches.filter(c=>row.finishUnspecified||!c.finishes||c.finishes.includes(row.finish==='regular'?'nonfoil':row.finish));
              if(!candidates.length){
                if(languageMatches.length)throw issueError('Finish','This printing does not support the requested finish.');
                if(row.language)throw issueError('Language','No printing matched the requested language and edition.');
                throw issueError('Printing','No compatible printing found for the requested edition or collector number.');
              }
              if(new Set(candidates.map(c=>c.oracle_id||c.id)).size!==1)throw issueError('Ambiguous name','This exact name matches more than one rules identity.');
              candidates.sort((a,b)=>(row.finishUnspecified?Number(finishFor(a,row)!=='regular')-Number(finishFor(b,row)!=='regular'):0)||String(a.collector_number||'').localeCompare(String(b.collector_number||''),undefined,{numeric:true})||a.id.localeCompare(b.id));
              card=candidates[0];cache.set(cacheKey,card);
            }
          }else{
            const result=matchDefault(row);
            if(result.problems.some(entry=>entry.reason==='Ambiguous name'))throw issueError('Ambiguous name','This exact name matches more than one rules identity.');
            card=result.entries[0]?.card;
            if(needsAlternate(row,card)){
              const cacheKey=printingKey(row);
              if(cache.has(cacheKey))card=cache.get(cacheKey);else{
                const matches=await lookupPrintings(rowIndex,false);
                if(new Set([...matches,...(card?[card]:[])].map(c=>c.oracle_id||c.id)).size>1)throw issueError('Ambiguous name','This exact name matches more than one rules identity.');
                const chosen=row.finishUnspecified?(matches.find(c=>c.finishes?.includes('nonfoil'))||matches[0]):matches.find(c=>c.finishes?.includes(row.finish==='regular'?'nonfoil':row.finish));
                if(!chosen){card ||= matches[0];throw issueError(card?'Finish':'Card name',card?'No printing supports the requested finish.':'No card matched the exact name.');}
                card=chosen;cache.set(cacheKey,card);
              }
            }
          }
        } catch (error) {
          if(error.category||noCardsFound(error)){
            issues.push({row,label,category:error.category||'Card name',message:error.category?error.message:'No card matched the exact name.',card});
            continue;
          }
          if(error.status===429)throw error;
          const detail=error.status?'Lookup failed. Check your connection or try again shortly.':error.message;
          throw Error(label+' — '+detail);
        }
        importCardPool.set(card.id,card);if(importCardPool.size>5000)importCardPool.delete(importCardPool.keys().next().value);
        resolved.push(resolvedLot(card,row));
      }
      if(!form.isConnected||$('#dialog').open===false)return;if(version!==revision)throw Error('List changed; review it again.');
      const namesToCheck=[...new Set(issues.filter(issue=>!issue.card&&!isNameIssue(issue.category)).map(({row})=>row.name.split(' // ')[0]))];
      const fallback=[];
      for(let i=0;i<namesToCheck.length;i+=75){
        if(!form.isConnected||$('#dialog').open===false)return;
        if(version!==revision)throw Error('List changed; review it again.');
        progress('Checking exact names for rows with printing issues…');
        const batch=await lookup('/api/collection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({names:namesToCheck.slice(i,i+75)})});
        fallback.push(...batch.data);
      }
      const fallbackIndex=indexCards(fallback);
      for(const issue of issues){
        if(issue.card||isNameIssue(issue.category))continue;
        const matches=resolveImport([issue.row],fallbackIndex.get(issue.row.name.toLowerCase())||[]);
        issue.card=matches.entries[0]?.card;
        if(!issue.card){
          const ambiguous=matches.problems[0]?.reason==='Ambiguous name';
          issue.category=ambiguous?'Ambiguous name':'Card name';
          issue.message=ambiguous?'This exact name matches more than one rules identity.':'No card matched the exact name.';
        }
      }
      if(!form.isConnected||$('#dialog').open===false)return;
      if(version!==revision)throw Error('List changed; review it again.');
      issues.sort((a,b)=>issueTypes.indexOf(a.category)-issueTypes.indexOf(b.category));
      review=resolved;
      showReview();
      return;
    }
    if(!form.isConnected||$('#dialog').open===false)return;
    if(operationRevision!==revision)throw Error('Upload changed. Check it again before applying.');
    if(operationMode==='replace' && JSON.stringify(collection)!==inventorySnapshot)throw Error('Inventory changed during lookup. Review the replacement summary again.');
    const next=operationMode==='replace'?[]:structuredClone(collection);
    for(const e of review){const found=next.find(l=>l.card.id===e.card.id&&l.finish===e.finish&&(l.condition||'')===(e.condition||''));if(found){found.qty+=e.qty;found.updatedAt=new Date().toISOString();}else next.push({...e,addedAt:new Date().toISOString(),updatedAt:new Date().toISOString()});}
    validateCollection(next);
    progress('Saving collection…');
    try{writeStoredWorkspace(JSON.stringify(workspaceFile(decks,next)));}
    catch(error){
      if(error.name==='QuotaExceededError')throw Error('Browser storage is full. Save a workspace backup, free storage space or reduce the upload, then retry. Your collection was kept.');
      throw Error('Browser storage is unavailable. Check the browser’s storage settings, then retry. Your collection was kept.');
    }
    applied=true;collection=next;storageError='';updateBackupStatus();closeDialog();render();toast(operationMode==='replace'?'Collection replaced and saved.':'Collection copies added and saved.');
  }catch(error){if(form.isConnected){progress('');$('#collection-import-error').textContent=error.message;if(error.status===429){cooldownUntil=Date.now()+Math.max(60,Number(error.retryAfter)||60)*1000;const tick=()=>{if(!form.isConnected)return;const left=Math.max(0,Math.ceil((cooldownUntil-Date.now())/1000));button.disabled=left>0||!plan||Boolean((plan.ignored.length||plan.skipped.length)&&!$('#collection-accept-ignored').checked);button.textContent=left?'Paused · '+left+'s remaining':'Resume upload';progress(left?'Rate limit reached. Completed lookups are retained for retry.':'Cooldown ended. Resume upload when ready.');if(left)setTimeout(tick,1000);};tick();}else button.textContent='Retry upload';if(operationRevision===revision)button.scrollIntoView({block:'nearest'});}}finally{pending=false;if(!(review&&issues.length)&&Date.now()>=cooldownUntil)button.disabled=applied||Boolean(review&&!review.length)||!plan||Boolean((plan.ignored.length||plan.skipped.length)&&!$('#collection-accept-ignored').checked);}};
}
function removeCollectionLot(index){
  const lot=collection[index];if(!lot)return;
  showDialog(`<h2>Remove owned lot?</h2><p>This removes ${lot.qty} ${esc(lot.card.name)} ${lot.qty===1?'copy':'copies'} from local collection planning.</p><div class="settings-actions"><button class="danger" id="confirm-remove-owned">Remove lot</button><button class="secondary" id="cancel-remove-owned">Cancel</button></div>`);
  $('#cancel-remove-owned').onclick=()=>$('#dialog').close();$('#confirm-remove-owned').onclick=()=>{collection=collection.filter((_,i)=>i!==index);save();$('#dialog').close();render();toast('Owned lot removed.');};
}
function updateOwnedQuantity(index,value){
  const lot=collection[index];if(!lot)return;
  const qty=Number(value);if(!String(value).trim()||!Number.isInteger(qty)||qty<0||qty>9999){toast('Quantity must be a whole number from 0 to 9999.');render();return;}
  if(qty===0){removeCollectionLot(index);render();return;}
  if(qty===lot.qty)return;lot.qty=qty;lot.updatedAt=new Date().toISOString();save();render();
}
function clearCollection(){
  showDialog('<h2>Delete entire collection?</h2><p>This removes all owned-card quantities from this workspace. Your decks stay intact. This cannot be undone here; save a workspace copy first if you want to restore it later.</p><button class="secondary" id="clear-collection-backup">Save workspace copy</button><label>Type DELETE to confirm<input id="clear-collection-confirm" autocomplete="off"></label><p id="clear-collection-error" role="alert"></p><div class="settings-actions"><button class="danger" id="clear-collection-apply" disabled>Delete entire collection</button><button class="secondary" id="clear-collection-cancel">Keep collection</button></div>');
  $('#clear-collection-backup').onclick=()=>saveWorkspaceCopy();$('#clear-collection-cancel').onclick=()=>closeDialog();
  $('#clear-collection-confirm').oninput=e=>$('#clear-collection-apply').disabled=e.target.value!=='DELETE';
  $('#clear-collection-apply').onclick=()=>{if($('#clear-collection-confirm').value!=='DELETE')return;try{writeStoredWorkspace(JSON.stringify(workspaceFile(decks,[])));collection=[];storageError='';updateBackupStatus();closeDialog();render();toast('Collection deleted. Decks retained.');}catch(error){$('#clear-collection-error').textContent='Collection was not deleted. '+error.message;}};
  $('#clear-collection-cancel').focus();
}
function deckWorkspace(d, statistics, previousStatistics) {
  if(!d)return `<div class="library"><h1>No deck selected</h1><button class="secondary" data-view="decks">Back to My decks</button></div>`;
  const s=statistics ?? stats(d), report=legalityReport(d);
  const tabs=[['cards','Cards'],['recommendations','Deck Recommendations'],['stats','Statistics'],['planning','Ownership & costs'],['buying','Buying'],['checks','Checks']];
  const buying = deckTab === 'buying' ? boosterDeck(d) : null;
  let recommendations;
  if (deckTab === 'recommendations') {
    const commander = recommendationCommander(d);
    const scope = JSON.stringify([d.id, commander.key]);
    if (scope !== recommendationScope) {
      liveRecommendation?.controller.abort();
      liveRecommendation = undefined;
      recommendationScope = scope;
      recommendationFilters = { view: recommendationFilters.view };
      recommendationPreviewId = undefined;
    }
    if (commander.key && !liveRecommendation) loadLiveRecommendations(commander.names);
    recommendations = recommendationsPanel(d, commander, liveRecommendation, recommendationFilters,
      recommendationPreview, recommendationPreviewId);
  }
  const select=(key,label,values)=>`<label>${label}<select id="editor-${key}">${values.map(([v,l])=>`<option value="${esc(v)}" ${editorOptions[key]===v?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
  return `<div class="deck-workspace"><header class="deck-editor-header"><button class="text-button library-back" data-view="decks">${icon('arrow',16)} Back to library</button><div class="deck-title-row"><h1 id="deck-title" tabindex="-1">${esc(d.name)}</h1><div class="workspace-actions">${deckMenu(d)}</div></div><div class="deck-editor-meta"><span class="format-badge">${esc(formatLabel(d.format))}</span><span aria-label="Deck zone counts">${s.total} in playing deck${d.format==='commander'?` (${zoneCount(d,'command')} command + ${zoneCount(d,'main')} main)`:` · ${zoneCount(d,'main')} main · ${zoneCount(d,'command')} command`} · ${zoneCount(d,'sideboard')} sideboard · ${zoneCount(d,'maybeboard')} maybeboard</span>${identitySummary(d,true)}${bracketControl(d)}</div></header><div class="deck-tabs" role="tablist" aria-label="Deck sections">${tabs.map(([key,label])=>`<button role="tab" id="deck-tab-${key}" aria-controls="deck-panel-${key}" aria-selected="${deckTab===key}" tabindex="${deckTab===key?0:-1}" data-tab="${key}">${label}</button>`).join('')}</div><div class="editor-content" id="deck-panel-${deckTab}" role="tabpanel" aria-labelledby="deck-tab-${deckTab}" tabindex="0">${deckTab==='stats'?statPanel(s, d, previousStatistics?.dataset.statisticsDeck === d.id ? previousStatistics : null):deckTab==='planning'?budgetPanel(d,collection,priceStates.get(d),cheapestPriceStates.get(d),costSorts.get(d)):deckTab==='recommendations'?recommendations:buying?buyingPanel(buying,boosterStates.get(d)?.key===buying.key?boosterStates.get(d):null):deckTab==='checks'?checksPanel(d,report):`${quickAddMarkup(d)}<div class="editor-controls">${select('layout','View',[['visual-horizontal','Horizontal visual cards'],['visual-vertical','Vertical visual cards'],['text-horizontal','Horizontal text'],['text-vertical','Vertical text']])}${select('group','Group by',[['type','Type'],['role','Function'],['none','No grouping']])}${select('order','Sort by',[['name','Name (A–Z)'],['mana','Mana value (low first)'],['quantity','Quantity (most first)'],['price','Price '+currencySymbol(deckCurrency(d))+' (low first)'],['price-desc','Price '+currencySymbol(deckCurrency(d))+' (high first)'],['power','Power (low first)'],['power-desc','Power (high first)'],['toughness','Toughness (low first)'],['toughness-desc','Toughness (high first)']])}<div class="deck-filter-mode"><label class="deck-text-filter" for="editor-search">Filter cards<input id="editor-search" type="search" value="${esc(editorOptions.search)}" placeholder="Name, type or function" maxlength="300"></label><label class="deck-mode">Mode<select id="editor-mode"><option value="default">Default</option><option value="select"${selectionDeck === d ? ' selected' : ''}>Select</option></select></label></div><button class="text-button" data-action="clear-deck-filters">Clear filter</button>${editorOptions.layout.startsWith('visual') ? deckOwnershipControl() : ''}</div>${selectionDeck === d ? '<p class="hint deck-selection-hint" id="deck-selection-hint">Select cards to include all copies of each entry, across any zone.</p>' : ''}${deckCards(d)}${selectionDeck === d ? batchBar() : ''}`}</div>${tabs.filter(([key])=>key!==deckTab).map(([key])=>`<div id="deck-panel-${key}" role="tabpanel" aria-labelledby="deck-tab-${key}" tabindex="0" hidden></div>`).join('')}</div>`;
}
function quickAddMarkup(d) {
  return `<section class="quick-add" aria-label="Quick add to ${esc(d.name)}"><div class="owned-search-wrap"><label for="quick-add-name">Quick add card<input id="quick-add-name" type="search" role="combobox" aria-autocomplete="list" aria-controls="quick-add-matches" aria-expanded="false" aria-describedby="quick-add-status" autocomplete="off" maxlength="200" placeholder="e.g. Sol Ring"></label><div id="quick-add-matches" class="owned-suggestions" role="listbox" aria-label="Card name suggestions" hidden></div></div><p id="quick-add-status" class="hint" role="status"></p></section>`;
}
function addNonfoilToMain(deck, card) {
  const staged = structuredClone(deck);
  addDeckCopies(staged, card, 1, 'main', 'regular');
  commitDeckSnapshot(deck, staged);
  render();
}
function bindQuickAdd(deck) {
  const input=$('#quick-add-name'),matches=$('#quick-add-matches'),status=$('#quick-add-status');
  let revision=0,timer,controller,choices=[],activeOption=-1;
  const option=index=>matches.querySelector('#quick-add-option-'+index);
  const expanded=value=>{
    matches.hidden=!value;input.setAttribute('aria-expanded',String(value));
    if(!value){option(activeOption)?.setAttribute('aria-selected','false');activeOption=-1;input.removeAttribute('aria-activedescendant');}
  };
  const reset=()=>{
    revision++;clearTimeout(timer);controller?.abort();expanded(false);choices=[];matches.innerHTML='';
  };
  const choose=card=>{
    if(!card || !input.isConnected || view!=='deck' || deckTab!=='cards' || current()!==deck || !decks.includes(deck))return;
    reset();status.textContent='';
    if(!deckFinishOptions(card).includes('regular')){
      deckCardDialog(card,{deck});
      $('#deck-card-error').textContent='This printing has no nonfoil version. Choose a printing and finish to add it.';
      $('#dialog').onclose=()=>{if(view==='deck' && current()===deck)$('#quick-add-name')?.focus();};
      return;
    }
    try{
      addNonfoilToMain(deck, card);
      $('#quick-add-name').focus();$('#quick-add-status').textContent=`Added ${card.name} to Main deck.`;
      toast(`Added ${card.name}`);
    }catch(error){status.textContent='Card was not added. '+error.message;status.classList.add('query-error');input.focus();}
  };
  input.oninput=e=>{
    reset();
    const value=input.value.trim();
    status.textContent='';status.classList.remove('query-error');
    if(e.isComposing || value.length<3)return;
    const version=revision;
    const live=()=>version===revision && input.isConnected && view==='deck' && deckTab==='cards' && current()===deck;
    status.textContent='Searching card names…';
    timer=setTimeout(async()=>{
      if(!live())return;
      controller=new AbortController();
      try{
        const literal=value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\//g,'\\/');
        const data=await api('/api/search?'+new URLSearchParams({q:'game:paper name:/'+literal+'/',order:'name'}),{signal:controller.signal});
        if(!live())return;
        choices=data.data.slice(0,8);
        matches.innerHTML=choices.map((card,i)=>`<button type="button" role="option" tabindex="-1" id="quick-add-option-${i}" data-quick-add-option="${i}" aria-selected="false">${esc(card.name)}</button>`).join('');
        expanded(choices.length>0 && document.activeElement===input);
        status.textContent=choices.length?`${choices.length} suggestions. Use Up or Down, then Enter to choose.`:'No cards match that name.';
      }catch(error){if(live())status.textContent=noCardsFound(error)?'No cards match that name.':'Could not search card names. Edit the name to try again.';}
    },250);
  };
  input.onfocus=()=>{if(choices.length)expanded(true);};
  input.onblur=e=>{if(!matches.contains(e.relatedTarget))expanded(false);};
  matches.onclick=e=>{
    const button=e.target.closest('[data-quick-add-option]');
    if(button)choose(choices[Number(button.dataset.quickAddOption)]);
  };
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();reset();status.textContent='Suggestions dismissed. Edit the name to search again.';}
    if(e.key==='Enter'){e.preventDefault();if(!matches.hidden && activeOption>=0)choose(choices[activeOption]);}
    if(['ArrowDown','ArrowUp'].includes(e.key) && choices.length){
      e.preventDefault();option(activeOption)?.setAttribute('aria-selected','false');
      const step=e.key==='ArrowDown'?1:-1;
      activeOption=activeOption<0?(step===1?0:choices.length-1):(activeOption+step+choices.length)%choices.length;
      expanded(true);const selected=option(activeOption);selected.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',selected.id);selected.scrollIntoView({block:'nearest'});
    }
  };
}
function bracketControl(d) {
  if(d.format!=='commander')return '';
  return `<div class="bracket-tools"><label class="bracket-control" for="assigned-bracket">Commander bracket<select id="assigned-bracket"><option value="">Not assigned</option>${Object.entries(BRACKETS).map(([n,label])=>`<option value="${n}" ${d.bracket===Number(n)?'selected':''}>${n} · ${label}</option>`).join('')}</select></label><a href="#bracket-discussion" data-action="bracket-guidance">Bracket discussion guidance</a></div>`;
}
function bracketPanel(d) {
  if(d.format!=='commander')return '';
  const input=comboDeck(d), saved=comboChecks.get(d);
  const state=saved?.key===JSON.stringify(input)?saved:null, combos=state?.result;
  const report=bracketReport(d,COMMANDER_BRACKETS,Date.now(),combos), proposed=report.suggestion;
  let suggestion='Bracket suggestion is inconclusive.';
  if(!report.available)suggestion='Bracket data is unavailable.';
  else if(report.stale)suggestion='Bracket data is outdated.';
  else if(report.missing)suggestion='Some stored card data is incomplete.';
  else if(!report.hasPlayingCards)suggestion='Add playing cards to see bracket guidance.';
  else if(proposed)suggestion=`<strong>Suggested Bracket ${proposed.bracket===4?'4+':'3'}</strong> · ${proposed.reason}`;
  else if(report.provisional)suggestion=`<strong>Provisional Bracket 3</strong> · Based on Game Changers ${state?.loading?'while combo results load.':'only.'}`;
  const countLabel=report.available
    ? `${report.count}${report.missing?' known':''} Game Changer${report.count===1?'':'s'} in deck`
    : 'Game Changer count unavailable';
  return `<section class="bracket-review" id="bracket-discussion" tabindex="-1" aria-label="Commander bracket discussion">
    <h3>Commander bracket discussion</h3>
    <p><strong>Player assigned:</strong> ${d.bracket?'Bracket '+d.bracket+' · '+BRACKETS[d.bracket]:'Not assigned'}.</p>
    <p class="check-info bracket-suggestion">${suggestion}</p>
    <p>${countLabel}</p>
    ${report.matches.length?`<ul>${report.matches.map(m=>`<li>${esc(m.name)} · ${m.qty} ${m.qty===1?'copy':'copies'} · ${m.zones.map(z=>ZONES[z]).join(', ')}</li>`).join('')}</ul>`:''}
    ${proposed&&d.bracket&&d.bracket<proposed.bracket?'<p class="bracket-conflict">Your assigned bracket is below this suggestion.</p>':''}
    ${report.hasPlayingCards?comboPanel(d.id,input,state):''}
  </section>`;
}
function comboPanel(deckId, input, state) {
  const result=state?.result, outdated=result && staleComboData(result.timestamp);
  const matches=result?.matches.filter(combo=>!combo.templates.length) ?? [];
  const conditional=result?.matches.filter(combo=>combo.templates.length) ?? [];
  let status='Checking for infinite combos…';
  if(state?.error)status=state.error;
  else if(result) {
    const count=matches.length;
    status=count ? `${result.total>result.matches.length?'At least ':''}${count} infinite ${count===1?'combo found.':'combos found.'}`
      : result.total>result.matches.length?'Review the additional card requirements below.':'No infinite combos found.';
    if(input.missing && !count)status='No matches among cards with a known identity.';
    if(outdated)status='Combo data is outdated. '+status;
  }
  if(input.missing)status=(input.cards.length?status+' ':'')+'Some playing cards lack a usable rules identity or quantity.';
  if(input.cards.length>1000)status='Combo checks support up to 1,000 distinct playing cards.';
  return `<section class="combo-review" aria-labelledby="combo-heading">
    <h4 id="combo-heading" tabindex="-1">Infinite combos in deck</h4>
    <p id="combo-status" role="status">${esc(status)}</p>
    ${state?.canRetry?'<button class="secondary" data-action="retry-combos" aria-describedby="combo-status">Retry combo check</button>':''}
    ${result?.matches.length?`<div id="combo-results" data-deck="${esc(deckId)}">
      ${matches.length?`<ul>${matches.map(comboMatch).join('')}</ul>`:''}
      ${conditional.length?`<h5>Additional cards to verify</h5><ul>${conditional.map(comboMatch).join('')}</ul>`:''}
    </div>`:''}
    ${result?.total>result?.matches.length?`<p class="hint">Showing ${result.matches.length} of ${result.total} recipes.</p>`:''}
    ${result?`<p class="hint">Source <a href="https://commanderspellbook.com/" target="_blank" rel="noreferrer">Commander Spellbook</a> · <time datetime="${esc(result.timestamp)}">${esc(result.timestamp.slice(0,10))}</time></p>`:''}
  </section>`;
}
function comboMatch(combo) {
  const title=combo.cards.map(card=>`${card.name}${card.quantity>1?` ×${card.quantity}`:''}${card.commander?' (commander)':''}`).join(' + ');
  const timing=combo.cardCount===2?` · ${combo.timing==='early'?'Early combo evidence':combo.timing==='late'?'Late-game combo evidence':'Timing unclear'}`:'';
  const extra=combo.templates.map(template=>`${template.quantity} × ${template.name}`).join(', ');
  const zones={B:'battlefield',H:'hand',G:'graveyard',E:'exile',L:'library',C:'command zone'};
  const conditions=combo.cards.flatMap(card=>{
    const places=card.zones.map(zone=>zones[zone]).filter(Boolean).join(' or ');
    return [places?`${card.name} starts in ${places}.`:'',card.state];
  });
  return `<li><details class="combo-match" id="combo-details-${esc(combo.id)}"><summary id="combo-summary-${esc(combo.id)}">${esc(title)} · ${combo.cardCount} ${combo.cardCount===1?'card':'cards'}${timing}${extra?' · Additional requirement':''}</summary>
    ${extra?`<p>Verify additional cards: ${esc(extra)}.</p>`:''}
    <p>${esc(combo.effects.join(', '))}.</p>${combo.manaNeeded?`<p>Mana needed: ${esc(combo.manaNeeded)}</p>`:''}
    ${[...conditions,combo.notablePrerequisites,combo.easyPrerequisites].filter(Boolean).map(text=>`<p>${esc(text)}</p>`).join('')}
    <p><a id="combo-link-${esc(combo.id)}" href="https://commanderspellbook.com/combo/${esc(combo.id)}/" target="_blank" rel="noreferrer">View combo steps</a></p>
  </details></li>`;
}
function scheduleComboCheck(d) {
  if(d?.format!=='commander')return;
  const input=comboDeck(d), key=JSON.stringify(input), previous=comboChecks.get(d);
  if(!input.cards.length || input.cards.length>1000 || previous?.key===key)return;
  const state={key,loading:true};
  comboChecks.set(d,state);
  setTimeout(async()=>{
    if(comboChecks.get(d)!==state)return;
    try {
      const result=await api('/api/commander-combos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cards:input.cards})});
      state.result={...result,incomplete:input.missing};
    } catch (error) {
      state.canRetry=error.status!==404;
      state.error=error.status===404?'Restart the Arcana server and refresh to load combo data.'
        :error.status===503?error.message:'Combo data is temporarily unavailable.';
    }
    state.loading=false;
    if(comboChecks.get(d)===state && view==='deck' && deckTab==='checks' && current()===d && d.format==='commander' && JSON.stringify(comboDeck(d))===key)render();
  },0);
}
function checksPanel(d, report) {
  const section = (label, items, status, symbol) => items.length ? `<section class="check-section check-${status}"><h3>${icon(symbol,18)} ${label} · ${items.length}</h3><ul>${items.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></section>` : '';
  const refreshStatus = legalityStatus(d);
  let status = 'success', title = 'Supported checks passed';
  if(refreshStatus==='refreshing') { status='info'; title='Checking card legality…'; }
  else if(report.failed.length) { status='failure'; title='Deck legality issues found'; }
  else if(report.unavailable.length) { status='warning'; title='Checks incomplete'; }
  else if(refreshStatus==='failed') { status='info'; title='Checks based on saved data'; }
  else if(report.manual.length) { status='info'; title='Manual review needed'; }
  const recovery = refreshStatus==='failed' && hasLegalityCards(d)
    ? `<div class="freshness check-info"><p>Couldn’t update card legality.</p><p>${esc(legalityStates.get(d.id).error)}</p><button class="text-button" data-action="refresh">Retry legality refresh</button></div>`
    : '';
  const companion=d.cards.find(entry=>entry.companion);
  const scope = d.format==='commander'
    ? 'Checks cover deck size, commander eligibility and color identity, copy limits, and card legality.'
    : 'Checks cover deck size, sideboard size, copy limits, and card legality.';
  return `<div class="checks"><h2>Deck legality checks</h2><h3 class="check-summary check-${status}" aria-live="polite">${icon(status==='success'?'check':status==='failure'?'close':'book',18)} ${title}</h3>${recovery}${companion?`<p><strong>Companion</strong> · ${esc(companion.card.name)}</p>`:''}${section('Failed checks',report.failed,'failure','close')}${section('Data unavailable',report.unavailable,'warning','book')}${section('Manual review',report.manual,'info','book')}<details class="backup-help"><summary>About these checks</summary><p>${scope} Special construction rules may need manual review.</p><p>On Cards, open the card options for a Sideboard entry to designate it as a companion.</p></details>${bracketPanel(d)}</div>`;
}

function deckPriceTotal(entries, d=current()) {
  let total = 0, unpriced = 0, priced = 0;
  for (const entry of entries) {
    if(isBasicLand(entry.card))continue;
    const { cents } = deckPrintingPrice(entry.card,entry.finish,deckCurrency(d));
    if (cents === null) unpriced += entry.qty;
    else { total += cents * entry.qty; priced += entry.qty; }
  }
  const unknownCopies = `${unpriced} ${unpriced === 1 ? 'copy' : 'copies'} unpriced`;
  if (!Number.isSafeInteger(total)) return unpriced ? `Price total unavailable · ${unknownCopies}` : 'Price total unavailable';
  if (!entries.some(entry=>!isBasicLand(entry.card)) && entries.length) return 'Basic lands excluded';
  if (!unpriced) return money(total,deckCurrency(d));
  return priced ? `${money(total,deckCurrency(d))} · ${unknownCopies}` : unknownCopies;
}
function stackCardMeta({card,finish}) {
  const currency=deckCurrency(current()), { cents } = deckPrintingPrice(card,finish,currency);
  const price=cents === null ? 'Price unavailable' : money(cents,currency);
  return `<div class="stack-card-meta" aria-label="${esc('Price: '+price)}" title="${esc(price)}">${esc(price)}</div>`;
}
function deckOwnershipControl() {
  return `<div class="deck-ownership-controls">
    <label class="deck-ownership-toggle"><input id="show-deck-ownership" type="checkbox" ${showDeckOwnership ? 'checked' : ''}> Show ownership</label>
    <ul class="deck-ownership-legend" role="list" aria-label="Ownership colors">
      <li><span class="entry-quantity" data-ownership="owned" aria-hidden="true"></span> All in this printing</li>
      <li><span class="entry-quantity" data-ownership="alternate" aria-hidden="true"></span> Covered with other printings</li>
      <li><span class="entry-quantity" data-ownership="missing" aria-hidden="true"></span> Copies missing</li>
    </ul>
  </div>`;
}
function ownershipBadge(row) {
  if(row.owned===null)return {state:'excluded',description:'Outside ownership scope'};
  if(!row.identityResolved)return {state:'unavailable',description:'Ownership unavailable: card identity missing'};
  const state=row.missing ? (row.owned?'partial':'missing') : row.otherOwned?'alternate':'owned';
  const breakdown=[
    row.exactOwned ? `${row.exactOwned} in the stored printing` : '',
    row.otherOwned ? `${row.otherOwned} in other printings` : '',
    row.missing ? `${row.missing} missing` : '',
  ].filter(Boolean).join(', ');
  return {state,description:`${row.owned} of ${row.demand} owned (${breakdown})`};
}
function entryBadge(e, visual, ownership) {
  const copies=`${e.qty} ${e.qty===1?'copy':'copies'}`;
  if(!visual)return `<span class="entry-quantity" aria-label="${copies}">${e.qty}</span>`;
  return `<span class="entry-quantity" role="img"${ownership?` data-ownership="${ownership.state}"`:''} aria-label="${copies}${ownership?` · ${esc(ownership.description)}`:''}">${e.qty}</span>`;
}
function faceAttributes(card, enabled=true) {
  const front=safeUrl(imageFor(card),true), back=safeUrl(card.card_faces?.[1]?.image_uris?.normal,true);
  return enabled && front && back ? ` data-card-faces data-front="${esc(front)}" data-back="${esc(back)}" data-front-name="${esc(card.card_faces?.[0]?.name||card.name)}" data-back-name="${esc(card.card_faces[1].name||card.name)}"` : '';
}
function flipControl(card) {
  return `<button type="button" class="card-flip" data-flip-card aria-label="Flip ${esc(card.name)}" aria-pressed="false" title="View other face">${icon('flip',18)}</button>`;
}
function showCardFace(container, reversed) {
  const image=container.querySelector('img'), button=container.querySelector('[data-flip-card]');
  image.src=reversed?container.dataset.back:container.dataset.front;
  image.alt=reversed?container.dataset.backName:container.dataset.frontName;
  button.setAttribute('aria-pressed',String(reversed));
}
function recommendationPreview(entry) {
  if (!entry?.card) return '<p class="hint">Card preview unavailable.</p>';
  const { card } = entry;
  const image = safeUrl(imageFor(card), true);
  const faces = faceAttributes(card);
  return `<figure data-previewing="${esc(entry.oracleId)}"${faces}>${faces ? flipControl(card) : ''}${image ?
    `<img src="${esc(image)}" alt="${esc(card.name)}" width="488" height="680">` : `<p>${esc(oracle(card))}</p>`}
    <figcaption>${esc(card.name)}</figcaption></figure>`;
}

function bindRecommendationPreview() {
  const list = $('#recommendation-list'), preview = $('#recommendation-preview');
  if (!list || !preview) return;
  const show = event => {
    const id = event.target.closest('[data-recommendation-row]')?.dataset.recommendationRow;
    if (!id || preview.querySelector('[data-previewing]')?.dataset.previewing === id) return;
    recommendationPreviewId = id;
    preview.removeAttribute('data-dismissed');
    preview.innerHTML = recommendationPreview(liveRecommendation.result.recommendations.find(entry => entry.oracleId === id));
  };
  list.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return;
    preview.dataset.edge = event.clientY > innerHeight / 2 ? 'top' : 'bottom';
    show(event);
  });
  list.addEventListener('pointerleave', () => preview.removeAttribute('data-dismissed'));
  list.addEventListener('keydown', event => { if (event.key === 'Escape') preview.setAttribute('data-dismissed', ''); });
  list.addEventListener('focusin', show);
}

function addRecommendation(id) {
  const deck = current();
  if (view !== 'deck' || deckTab !== 'recommendations' || !deck) return;
  const entry = liveRecommendation?.result?.recommendations.find(entry => entry.oracleId === id);
  if (!entry?.card || recommendationInDeck(deck, entry)) return;
  const { card } = entry;
  if (!deckFinishOptions(card).includes('regular')) {
    deckCardDialog(card, { deck });
    $('#deck-card-error').textContent = 'This printing has no nonfoil version. Choose a printing and finish to add it.';
    const restoreFocus = () => $('#recommendation-add-' + CSS.escape(id))?.focus({ preventScroll: true });
    $('#dialog').addEventListener('close', restoreFocus, { once: true });
    return;
  }
  try {
    addNonfoilToMain(deck, card);
    toast(`Added ${card.name} to Main deck.`);
  } catch (error) { toast(error.message); }
}

function previewMarkup(d) {
  const entry=deckEntries(d,editorOptions).find(e=>entryKey(e)===previewKey);
  if(!entry)return '<p class="hint">Point to a card or focus its name to preview.</p>';
  const image=safeUrl(imageFor(entry.card),true);
  const { cents, finish } = deckPrintingPrice(entry.card,entry.finish,deckCurrency(d));
  const price = cents === null ? 'Price unavailable' : money(cents,deckCurrency(d));
  const faces=faceAttributes(entry.card,editorOptions.layout.startsWith('visual'));
  return `<figure${faces}>${faces?flipControl(entry.card):''}${image?`<div class="preview-art" data-finish="${esc(finish||'')}"><img src="${esc(image)}" alt="${esc(entry.card.name)}${finish&&finish!=='regular'?' · '+finish:''}"></div>`:'<p class="hint">Artwork unavailable for this printing.</p>'}<figcaption>${esc(entry.card.name)} · ${ZONES[zoneFor(entry)]}<span>${esc(primaryRole(entry))}</span><span>${price}</span></figcaption></figure>`;
}
function deckCards(d) {
  if (selectionDeck === d) syncDeckSelection(d);
  if(previewDeck!==d.id || !deckEntries(d,editorOptions).some(e=>entryKey(e)===previewKey)){previewKey='';previewDeck=d.id;}
  return `<div id="editor-card-area"><div class="deck-card-area"><aside class="deck-hover-preview" aria-label="Card preview"><div id="deck-card-preview">${previewMarkup(d)}</div></aside><div class="deck-rows">${deckList(d,true)}</div></div><div id="deck-drag-targets" hidden><p id="deck-drag-label" role="status"></p><div class="drag-zone-targets" role="group" aria-label="Card drop destinations"><div data-drop-new-function>Add to new function</div>${Object.entries(ZONES).map(([zone,label])=>`<div data-drop-zone="${zone}">Move to ${label}</div>`).join('')}</div><div class="drag-trash" data-drop-trash title="Confirm deletion of all copies across all zones"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg><span>Delete card…</span><small>All zones · asks first</small></div></div></div>`;
}
function previewEntry(key) {
  const d=current();if(view!=='deck' || deckTab!=='cards' || !d || previewKey===key)return;
  if(!deckEntries(d,editorOptions).some(e=>entryKey(e)===key))return;
  previewDeck=d.id;
  updateDeckPreview(d,key);
}
function updateDeckPreview(d, key) {
  previewKey=key;$('#deck-card-preview').innerHTML=previewMarkup(d);
  for(const row of document.querySelectorAll('[data-preview-entry]'))row.classList.toggle('is-previewed',row.dataset.previewEntry===key);
}
function deckEntry(e, atLimit, coverage) {
  const key=entryKey(e),visual=editorOptions.layout.startsWith('visual'),image=safeUrl(imageFor(e.card),true),zone=ZONES[zoneFor(e)];
  const faces=faceAttributes(e.card,visual);
  const finish=e.finish ?? (e.card.finishes?.length?deckPrintingPrice(e.card).finish:null);
  const finishLabel=({regular:'Nonfoil',foil:'Foil',etched:'Etched'})[finish] || 'Finish unknown';
  const printingTitle=` · ${esc(printingLabel(e.card))} · ${finishLabel}`;
  const variant=e.finish?printingTitle:'';
  const edition=[String(e.card.set||'').toUpperCase()||e.card.set_name||'Set unknown',e.card.collector_number?'#'+e.card.collector_number:'',finish==='regular'?'':finishLabel].filter(Boolean).join(' · ');
  const minus=`<button data-zone-minus="${esc(key)}" aria-label="Remove one ${esc(e.card.name)} from ${zone}">${icon('minus',14)}</button>`,plus=`<button data-zone-plus="${esc(key)}" aria-label="Add one ${esc(e.card.name)} to ${zone}" ${atLimit?'disabled':''}>${icon('plus',14)}</button>`;
  const quantity=`<div class="card-quantity">${visual?plus+minus:minus+plus}</div>`;
  const menu=`<button class="card-menu-trigger" data-card-menu="${esc(key)}" aria-label="Card actions for ${esc(e.card.name)} in ${zone}${variant}" aria-haspopup="menu" aria-controls="card-actions" aria-expanded="false">${icon('more',18)}</button>`;
  const ownership=coverage ? ownershipBadge(coverage) : null;
  const badge=entryBadge(e,visual,ownership);
  const nameTitle = `title="${esc(e.card.name)}${printingTitle}"`;
  const action = selectionDeck
    ? `data-select-entry="${esc(key)}" aria-pressed="${selectedDeckEntries.has(key)}" aria-label="Select ${esc(e.card.name)} · ${zone} · ${copyCount(e.qty)}${printingTitle}"${visual ? '' : ' '+nameTitle}`
    : `aria-label="${visual ? `Inspect ${esc(e.card.name)} in ${zone}` : esc(e.card.name)}"${visual ? '' : ' '+nameTitle} data-inspect="${esc(e.card.id)}" data-entry="${esc(key)}"`;
  const mark = selectionDeck ? `<span class="deck-selection-mark" aria-hidden="true">${icon('check',14)}</span>` : '';
  const art=`<button class="card-art" ${action} data-finish="${esc(finish||'')}"${ownership?` title="${esc(ownership.description)}" aria-description="${esc(ownership.description)}"`:''}>${image?`<img draggable="false" src="${esc(image)}" alt="${esc(e.card.name)}" loading="lazy" width="488" height="680">`:`<span class="entry-art-fallback">${esc(e.card.name)}<small>${esc(e.card.type_line)}</small></span>`}${mark}</button>`;
  return `<article class="deck-entry ${visual?'visual-card':'text-card'}${key===previewKey?' is-previewed':''}"${selectionDeck ? '' : ' data-card-draggable'}${faces} data-preview-entry="${esc(key)}"${visual&&!selectionDeck?` tabindex="0" aria-label="${esc(e.card.name)} · ${zone} · ${copyCount(e.qty)}${variant||' · '+finishLabel}"`: ''}>${visual?`${badge}<div class="card-side-controls">${quantity}${menu}${faces?flipControl(e.card):''}</div>${art}${stackCardMeta(e)}`:`${badge}<button class="deck-card-name" ${action}>${mark}${esc(e.card.name)}<small class="deck-card-variant">${esc(edition)}</small></button><span class="row-mana">${mana(e.card.mana_cost||e.card.card_faces?.[0]?.mana_cost)}</span>${quantity}${menu}`}</article>`;
}
function deckGroupName(entry, grouping) {
  if (grouping === 'role') return primaryRole(entry);
  return grouping === 'type' ? category(entry.card) : '';
}
const deckGroupKey = (zone, grouping, name) => JSON.stringify([zone, grouping, name]);

const batchActions = { assign:'Assign to function…', move:'Move to zone…', copy:'Copy card names', collection:'Add to Collection…', remove:'Remove from deck…' };
const selectionSignature = entry => JSON.stringify([entry.card.id,entry.qty,entry.tags,entry.companion]);
const entryCount = qty => `${qty} ${qty === 1 ? 'entry' : 'entries'}`;
const copyCount = qty => `${qty} ${qty === 1 ? 'copy' : 'copies'}`;

function syncDeckSelection(deck) {
  if (!selectedDeckEntries.size) return [];
  const collapsed = collapsedDeckSections.get(deck);
  const entries = deckEntries(deck,editorOptions).filter(entry => {
    if (selectedDeckEntries.get(entryKey(entry)) !== selectionSignature(entry)) return false;
    const zone = zoneFor(entry), grouping = editorOptions.group;
    if (collapsed?.has(zone)) return false;
    return zone === 'command' || !collapsed?.has(deckGroupKey(zone,grouping,deckGroupName(entry,grouping)));
  });
  const visible = new Set(entries.map(entryKey));
  for (const key of selectedDeckEntries.keys()) if (!visible.has(key)) selectedDeckEntries.delete(key);
  return entries;
}

function selectionSummary(entries) {
  return `${entryCount(entries.length)} · ${copyCount(count({cards:entries}))} selected`;
}

function batchBar() {
  const entries = syncDeckSelection(selectionDeck);
  return `<div id="batch-actions" role="group" aria-label="Selected card actions"${entries.length ? '' : ' hidden'}>
    <p id="batch-count" role="status">${selectionSummary(entries)}</p>
    <button type="button" class="primary" id="batch-menu-button" popovertarget="batch-menu">Actions ${icon('down',14)}</button>
    <button type="button" class="text-button" data-batch-control="clear">Clear selection</button>
    <button type="button" class="text-button" data-batch-control="done">Done</button>
    <div id="batch-menu" class="deck-group-actions" popover>${Object.entries(batchActions).map(([key,label],i) => `<button type="button" data-batch-action="${key}"${i === 0 ? ' autofocus' : ''}${key === 'remove' ? ' class="danger"' : ''}>${label}</button>`).join('')}</div>
  </div>`;
}

function updateBatchControls(deck) {
  const entries = syncDeckSelection(deck), bar = $('#batch-actions');
  bar.hidden = !entries.length;
  if (bar.hidden && $('#batch-menu').matches(':popover-open')) $('#batch-menu').hidePopover();
  $('#batch-count').textContent = selectionSummary(entries);
  for (const card of document.querySelectorAll('[data-select-entry]')) {
    card.setAttribute('aria-pressed',String(selectedDeckEntries.has(card.dataset.selectEntry)));
  }
  updateStickyHeights();
}

function revealFromBatchBar(target) {
  if (!selectionDeck || !target || target.closest('#batch-actions')) return;
  const bar = $('#batch-actions');
  if (!bar || bar.hidden) return;
  const rect = target.getBoundingClientRect(), bounds = bar.getBoundingClientRect();
  if (rect.bottom+4>bounds.top && rect.top<bounds.bottom && rect.left<bounds.right && rect.right>bounds.left) {
    target.scrollIntoView({block:'center'});
  }
}

function setDeckSelectionMode(selecting) {
  selectionDeck = selecting ? current() : null;
  selectedDeckEntries.clear();
  render();
  $('#editor-mode')?.focus();
}

async function useBatchAction(action) {
  const deck = current();
  if (!deck || selectionDeck !== deck || !Object.hasOwn(batchActions,action)) return;
  $('#batch-menu').hidePopover();
  $('#batch-menu-button').focus({preventScroll:true});
  const previousSize = selectedDeckEntries.size;
  const entries = syncDeckSelection(deck);
  if (!entries.length || entries.length !== previousSize) {
    updateBatchControls(deck);
    if (!entries.length) $('#editor-mode')?.focus();
    toast('The selection changed. Review the selected cards and try again.');
    return;
  }
  if (action === 'copy') {
    try {
      await navigator.clipboard.writeText(exportDeckText({cards:entries}));
      toast(`Copied ${copyCount(count({cards:entries}))} with their zone headings.`);
    } catch {
      toast('Could not copy cards. Allow clipboard access in your browser and try again.');
    }
    return;
  }
  batchActionDialog(deck,entries,action);
}

function batchActionDialog(deck, entries, action) {
  const reviewed = new Map(entries.map(entry => [entryKey(entry),selectionSignature(entry)]));
  const chosenCollection = collection;
  const functions = [...new Set(deck.cards.map(entry => entry.tags[0]).filter(Boolean))].sort((a,b) => a.localeCompare(b,'en'));
  const zones = Object.keys(ZONES).filter(zone => entries.some(entry => zoneFor(entry) !== zone));
  const titles = {assign:'Assign selected cards to a function',move:'Move selected cards',collection:'Add selected cards to Collection',remove:'Remove selected cards?'};
  const labels = {assign:'Assign function',move:'Move cards',collection:'Add copies',remove:'Remove copies'};
  const scope = Object.entries(ZONES).flatMap(([zone,label]) => {
    const copies = count({cards:entries.filter(entry => zoneFor(entry) === zone)});
    return copies ? [`${label} · ${copyCount(copies)}`] : [];
  }).join(' / ');
  const controls = action === 'assign' ? `<label>Function<select id="batch-function" name="function" autofocus>
      ${functions.map((name,index) => `<option value="${index}">${esc(name)}</option>`).join('')}<option value="new">New function…</option>
    </select></label><label id="batch-function-name"${functions.length ? ' hidden' : ''}>New function name<input name="name" maxlength="80"${functions.length ? ' disabled' : ' required'}></label>` : action === 'move'
    ? `<label>Destination zone<select name="zone" id="batch-zone" autofocus>${zones.map(zone => `<option value="${zone}">${ZONES[zone]}</option>`).join('')}</select></label><p id="batch-move-scope" role="status"></p>` : '';
  showDialog(`<h2>${titles[action]}</h2><p class="batch-scope">${esc(deck.name)} · ${esc(selectionSummary(entries))}</p><p>${scope}</p>
    ${action === 'collection' ? '<p>Add these exact printings and quantities to lots with condition unrecorded. Review the finishes below.</p>' : ''}
    <details class="planning-help"${action === 'collection' ? ' open' : ''}><summary>Review selected entries</summary><ul class="batch-review">${entries.map(entry => {
      const finish = action === 'collection' ? selectionCollectionFinish(entry) : entry.finish;
      const label = ({regular:'Nonfoil',foil:'Foil',etched:'Etched'})[finish] || 'Finish unavailable';
      return `<li>${entry.qty} × ${esc(entry.card.name)}<small>${ZONES[zoneFor(entry)]} · ${esc(printingLabel(entry.card))} · ${label}</small></li>`;
    }).join('')}</ul></details>
    <form id="batch-action-form">${controls}<p class="query-error" id="batch-action-error" role="alert" hidden></p><div class="workspace-actions">
      <button type="button" class="secondary" id="batch-cancel"${controls ? '' : ' autofocus'}>${action === 'remove' ? 'Keep cards' : 'Cancel'}</button>
      <button class="${action === 'remove' ? 'danger' : 'primary'}">${labels[action]}</button></div></form>`);
  $('#batch-cancel').onclick = closeDialog;
  $('#dialog').onclose = () => {
    if (selectionDeck === deck && !selectedDeckEntries.size) $('#editor-mode')?.focus();
  };
  if (action === 'move') {
    const destination = $('#batch-zone');
    destination.onchange = () => {
      const moving = entries.filter(entry => zoneFor(entry) !== destination.value);
      $('#batch-move-scope').textContent = `Move ${copyCount(count({cards:moving}))} to ${ZONES[destination.value]}.`;
    };
    destination.onchange();
  }
  if (action === 'assign') $('#batch-function').onchange = event => {
    const name = $('#batch-function-name'), creating = event.target.value === 'new';
    name.hidden = !creating;
    name.querySelector('input').disabled = !creating;
    name.querySelector('input').required = creating;
  };
  $('#batch-action-form').onsubmit = event => {
    event.preventDefault();
    const values = new FormData(event.target);
    try {
      const selected = syncDeckSelection(deck);
      if (selectionDeck !== deck || current() !== deck || selected.length !== reviewed.size || selected.some(entry => reviewed.get(entryKey(entry)) !== selectionSignature(entry))) {
        if (selectionDeck === deck) updateBatchControls(deck);
        throw Error('The selection changed. Close this dialog and review the selected cards again.');
      }
      let affected = selected;
      if (action === 'collection') {
        if (collection !== chosenCollection) throw Error('Collection changed. Close this dialog and review the addition again.');
        commitCollection(addEntriesToCollection(collection,selected));
      } else {
        const staged = structuredClone(deck);
        if (action === 'move') {
          const zone = values.get('zone');
          if (!zones.includes(zone)) throw Error('Choose a destination zone.');
          affected = selected.filter(entry => zoneFor(entry) !== zone);
          for (const entry of affected) moveEntry(staged,entryKey(entry),zone,{preservePrinting:true});
        } else if (action === 'assign') {
          const group = values.get('function');
          const name = group === 'new' ? String(values.get('name') || '').trim() : functions[group];
          if (!name) throw Error('Choose or enter a function name.');
          if (group !== 'new' && !deck.cards.some(entry => entry.tags[0] === name)) throw Error('That function group changed. Close this dialog and choose a function again.');
          for (const key of reviewed.keys()) assignEntryFunction(staged,key,name);
        } else {
          staged.cards = staged.cards.filter(entry => !reviewed.has(entryKey(entry)));
        }
        commitDeckSnapshot(deck,staged);
      }
      selectedDeckEntries.clear();
      closeDialog();
      render();
      $('#editor-mode')?.focus();
      const result = {assign:'Function assigned',move:'Moved',collection:'Added to Collection',remove:'Removed'};
      toast(`${result[action]} · ${copyCount(count({cards:affected}))}`);
    } catch (error) {
      const feedback = $('#batch-action-error');
      feedback.hidden = false;
      feedback.textContent = error.message;
    }
  };
}

function deckList(d, full=false) {
  const filtered = full ? deckEntries(d, editorOptions) : d.cards;
  const filtering = full && Boolean(editorOptions.search.trim());
  const visual = full && editorOptions.layout.startsWith('visual');
  const ownership=visual && showDeckOwnership ? new Map(collectionReport(d,collection).rows.map(row=>[entryKey(row.entry),row])) : null;
  const zones = ['command', 'main', 'sideboard', 'maybeboard'].map(zone => [zone, ZONES[zone], zoneCount(d, zone)]);
  const zoneCounts = zones.map(([,label,qty]) => `<span>${label}: ${qty}</span>`).join('');
  const zoneSections = zones.map(([zone,label,qty]) => {
    if (qty === 0 && ['sideboard', 'maybeboard'].includes(zone)) return '';
    const entries = filtered.filter(e => zoneFor(e) === zone);
    const grouping = full && zone !== 'command' ? editorOptions.group : 'none';
    const groups = new Map();
    for (const entry of entries) {
      const group = deckGroupName(entry, grouping);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(entry);
    }
    const orderedGroups = [...groups].sort(([a], [b]) => a.localeCompare(b,'en'));
    const groupSections = orderedGroups.map(([group,items], index) => {
      const cards = items.map(e => {
        const atLimit=deckCardCopies(d,e.card,zone)>=500;
        if (visual) return `<div class="card-slot">${deckEntry(e,atLimit,ownership?.get(entryKey(e)))}</div>`;
        if (full) return deckEntry(e,atLimit);
        const key = esc(entryKey(e)), name = esc(e.card.name);
        return `<div class="deck-row"><span class="qty">${e.qty}</span><span class="deck-name-wrap"><button class="deck-card-name" data-inspect="${esc(e.card.id)}" data-entry="${key}">${name}</button></span><div class="row-actions"><button data-zone-minus="${key}" aria-label="Remove one ${name} from ${label}">−</button><button data-zone-plus="${key}" aria-label="Add one ${name} to ${label}" ${atLimit?'disabled':''}>+</button></div></div>`;
      }).join('');
      const target = grouping === 'role' && items.some(e => e.tags[0] === group)
        ? ` data-drop-zone="${zone}" data-drop-function="${esc(group)}" data-drop-label="Add to ${esc(group)}"` : '';
      if (!group) return `<section class="deck-group"><div class="deck-group-items">${cards}</div></section>`;
      const id = `deck-group-${zone}-${index}`;
      const key = deckGroupKey(zone, grouping, group);
      const collapsed = collapsedDeckSections.get(d)?.has(key) ?? false;
      const groupQty = count({ cards: items });
      const scope = `${esc(group)} · ${label}`;
      return `<section class="deck-group" data-deck-group="${esc(key)}"${target}>
        <header class="deck-group-header">
          <div class="deck-group-controls">
            <h4><button type="button" data-toggle-deck-group aria-expanded="${!collapsed}" aria-controls="${id}-cards">${icon('down',16)}<span class="deck-group-name">${esc(group)} <span class="deck-group-count">· ${groupQty} ${filtering ? 'shown' : groupQty === 1 ? 'card' : 'cards'}</span></span></button></h4>
            <button type="button" class="card-menu-trigger" aria-label="Group actions for ${scope}" popovertarget="${id}-actions">${icon('more',18)}</button>
            <div id="${id}-actions" class="deck-group-actions" popover>
              <p>${scope}</p>
              <button type="button" data-deck-group-action="copy" autofocus>${filtering ? 'Copy shown cards' : 'Copy cards'}</button>
              ${grouping === 'role' && !isReservedFunctionGroup(group) ? '<button type="button" data-deck-group-action="rename">Rename function group…</button>' : ''}
              <button type="button" data-deck-group-action="export">${filtering ? 'Export shown cards…' : 'Export group…'}</button>
              <button type="button" data-deck-group-action="grid">${filtering ? 'View shown cards as grid' : 'View group as grid'}</button>
              <button type="button" class="danger" data-deck-group-action="remove">Remove group cards…</button>
            </div>
          </div>
          <p class="deck-group-price">${deckPriceTotal(items,d)}</p>
        </header>
        <div class="deck-group-items" id="${id}-cards"${collapsed ? ' hidden' : ''}>${cards}</div>
      </section>`;
    }).join('');
    const shown = filtering ? ` · ${count({ cards: entries })} shown` : '';
    const price = full ? `<span class="deck-zone-price"> · ${deckPriceTotal(entries,d)}${filtering ? ' for shown cards' : ''}</span>` : '';
    const empty = `<p class="hint">${full && qty ? 'No cards match these filters.' : 'No cards in this zone.'}</p>`;
    const summary = `${label} · ${qty}${shown}${price}`;
    const contents = groupSections || empty;
    if (!full) return `<section class="deck-zone"><h3>${summary}</h3><div class="deck-group-list">${contents}</div></section>`;
    const id = `deck-zone-${zone}-cards`;
    const collapsed = collapsedDeckSections.get(d)?.has(zone) ?? false;
    return `<section class="deck-zone" data-drop-zone="${zone}"><h3><button type="button" data-toggle-deck-zone="${zone}" aria-expanded="${!collapsed}" aria-controls="${id}">${icon('down',16)}<span>${summary}</span></button></h3><div class="deck-group-list" id="${id}"${collapsed ? ' hidden' : ''}>${contents}</div></section>`;
  }).join('');
  return `${full ? '' : `<div class="zone-counts" aria-label="Deck zone counts">${zoneCounts}</div>`}<div class="deck-zones ${full ? esc(editorOptions.layout) : 'tracker-zones'}">${zoneSections}</div>`;
}
function toggleDeckSection(button) {
  const deck = current();
  const key = button.dataset.toggleDeckZone ?? button.closest('[data-deck-group]').dataset.deckGroup;
  const collapse = button.getAttribute('aria-expanded') === 'true';
  const sections = collapsedDeckSections.get(deck) ?? new Set();
  if (collapse) sections.add(key);
  else sections.delete(key);
  collapsedDeckSections.set(deck, sections);
  const contents = $(`#${button.getAttribute('aria-controls')}`);
  if (collapse) {
    if (cardActionTrigger && contents.contains(cardActionTrigger)) closeCardActions(false);
    contents.querySelector(':popover-open')?.hidePopover();
    if (contents.querySelector('.is-previewed')) updateDeckPreview(deck,'');
  }
  button.setAttribute('aria-expanded', String(!collapse));
  contents.hidden = collapse;
  if (selectionDeck === deck) updateBatchControls(deck);
}
async function useDeckGroupControl(button) {
  const deck = current();
  const group = button.closest('[data-deck-group]');
  const key = group.dataset.deckGroup;
  const [zone, grouping, name] = JSON.parse(key);
  const action = button.dataset.deckGroupAction;
  group.querySelector('.deck-group-actions').hidePopover();
  group.querySelector('[popovertarget]').focus({preventScroll:true});
  if (action === 'rename') {
    renameFunctionGroupDialog(deck, zone, name);
    return;
  }
  const matches = entry => zoneFor(entry) === zone && deckGroupName(entry, grouping) === name;
  const options = {...editorOptions};
  const shown = () => deckEntries(deck, options).filter(matches);
  const whole = () => deck.cards.filter(matches);
  const entries = shown(), filtered = Boolean(options.search.trim());
  if (action === 'export') return exportDialog(deck,{zone,grouping,name,entries,filtered});
  if (action === 'grid') return deckGroupGrid(zone,name,entries,filtered);
  if (action === 'remove') return removeDeckGroupDialog(deck,key,shown,whole);
  try {
    await navigator.clipboard.writeText(exportDeckText({cards:entries}, {zones:[zone], headings:false}));
    const copies = count({cards:entries});
    toast(`Copied ${copies} ${copies === 1 ? 'copy' : 'copies'} from ${name} · ${ZONES[zone]}`);
  } catch {
    toast('Could not copy cards. Allow clipboard access in your browser and try again.');
  }
}
function deckGroupGrid(zone, name, entries, filtered) {
  const copies = count({cards:entries});
  showDialog(`<h2>${esc(name)} card grid</h2><p>${ZONES[zone]} · ${copies} ${copies === 1 ? 'copy' : 'copies'}${filtered ? ' matching the filter' : ''}</p>
    <div class="deck-group-grid">${entries.map(({card,qty,finish}) => {
      const image = safeUrl(imageFor(card),true);
      const faces = faceAttributes(card);
      const printing = [printingLabel(card),{regular:'Nonfoil',foil:'Foil',etched:'Etched'}[finish]].filter(Boolean).join(' · ');
      return `<figure${faces}>${faces ? flipControl(card) : ''}
        <div class="card-art">${image ? `<img src="${esc(image)}" alt="${esc(card.name)}" loading="lazy" draggable="false" width="488" height="680">` : `<span class="entry-art-fallback">Artwork unavailable</span>`}</div>
        <figcaption>${qty} × ${esc(card.name)}<small>${esc(printing)}</small></figcaption>
      </figure>`;
    }).join('')}</div>`);
  for (const flip of $('#dialog').querySelectorAll('[data-flip-card]')) {
    flip.onclick = () => showCardFace(flip.closest('figure'),flip.getAttribute('aria-pressed') !== 'true');
  }
}
function removeDeckGroupDialog(deck, key, shown, whole) {
  const [zone,,name] = JSON.parse(key);
  const shownEntries = shown(), wholeEntries = whole();
  const shownCount = count({cards:shownEntries}), wholeCount = count({cards:wholeEntries});
  const copyLabel = qty => `${qty} ${qty === 1 ? 'copy' : 'copies'}`;
  const signature = entries => JSON.stringify(entries.map(entry => [entryKey(entry),entry.card.id,entry.qty]));
  const shownSignature = signature(shownEntries), wholeSignature = signature(wholeEntries);
  showDialog(`<h2>Remove group cards?</h2><p class="group-remove-target">${esc(name)} · ${ZONES[zone]} · ${esc(deck.name)}</p>
    ${shownCount === wholeCount ? `<p>Remove ${copyLabel(wholeCount)} from the whole group.</p>` : `<label>Cards to remove<select id="group-remove-scope">
      <option value="shown">Shown cards (${copyLabel(shownCount)})</option>
      <option value="whole">Whole group (${copyLabel(wholeCount)})</option>
    </select></label>`}
    <div class="workspace-actions"><button id="keep-group-cards" class="secondary" autofocus>Keep cards</button>
    <button id="remove-group-cards" class="danger">Remove ${copyLabel(shownCount)}</button></div>
    <p id="remove-group-error" class="query-error" role="alert" hidden></p>`);
  const scope = $('#group-remove-scope');
  const button = $('#remove-group-cards');
  $('#keep-group-cards').onclick = closeDialog;
  if (scope) scope.onchange = () => { button.textContent = `Remove ${copyLabel(scope.value === 'whole' ? wholeCount : shownCount)}`; };
  button.onclick = () => {
    const all = !scope || scope.value === 'whole';
    try {
      const currentEntries = all ? whole() : shown();
      if (current() !== deck || signature(currentEntries) !== (all ? wholeSignature : shownSignature)) {
        throw Error('This group changed. Close this dialog and review the group again.');
      }
      const removed = new Set(currentEntries);
      const staged = {...deck,cards:deck.cards.filter(entry => !removed.has(entry))};
      commitDeckSnapshot(deck,staged);
      closeDialog();
      render();
      const trigger = $(`[data-deck-group="${CSS.escape(key)}"] [popovertarget]`) ?? $('#editor-search');
      trigger?.focus();
      toast(`Removed ${copyLabel(all ? wholeCount : shownCount)} from ${name} · ${ZONES[zone]}.`);
    } catch (error) {
      const feedback = $('#remove-group-error');
      feedback.hidden = false;
      feedback.textContent = error.message;
    }
  };
}
function renameFunctionGroupDialog(deck, zone, name) {
  const members = () => deck.cards.filter(entry => zoneFor(entry) === zone && entry.tags[0] === name);
  const signature = entries => JSON.stringify(entries.map(entry => [entryKey(entry), entry.qty]));
  const entries = members();
  const reviewed = signature(entries);
  const copies = count({cards:entries});
  const hiddenScope = editorOptions.search.trim() ? ', including cards hidden by the filter' : '';
  showDialog(`<h2>Rename function group</h2>
    <p>${ZONES[zone]} · ${copies} ${copies === 1 ? 'copy' : 'copies'} in the whole group${hiddenScope}.</p>
    <form id="rename-function-group-form">
      <label>Function name<input name="name" required maxlength="80" value="${esc(name)}" autofocus></label>
      <p id="rename-function-group-error" class="query-error" role="alert" hidden></p>
      <div class="settings-actions"><button class="primary">Rename group</button>
      <button id="rename-function-group-cancel" type="button" class="secondary">Cancel</button></div>
    </form>`);
  $('#rename-function-group-cancel').onclick = closeDialog;
  $('#rename-function-group-form input').select();
  $('#rename-function-group-form').onsubmit = event => {
    event.preventDefault();
    if ($('#dialog').open === false) return;
    try {
      if (current() !== deck || signature(members()) !== reviewed) {
        throw Error('This group changed. Close the dialog and open Rename function group again.');
      }
      const staged = structuredClone(deck);
      const renamed = renameFunctionGroup(staged, zone, name, new FormData(event.target).get('name'));
      commitDeckSnapshot(deck, staged);
      const groups = collapsedDeckSections.get(deck);
      const newKey = deckGroupKey(zone, 'role', renamed);
      if (groups?.delete(deckGroupKey(zone, 'role', name))) groups.add(newKey);
      closeDialog();
      render();
      const trigger = $(`[data-deck-group="${CSS.escape(newKey)}"] [popovertarget]`) ?? $('#editor-search');
      trigger?.focus();
      toast(`Renamed ${name} to ${renamed} in ${ZONES[zone]}.`);
    } catch (error) {
      const feedback = $('#rename-function-group-error');
      feedback.hidden = false;
      feedback.textContent = error.message;
    }
  };
}
function finishCardDrag() {
  cardDragPress=null;
  if(!cardDrag)return;
  suppressCardClick=true;
  if(cardDrag.source.hasPointerCapture?.(cardDrag.pointerId))cardDrag.source.releasePointerCapture(cardDrag.pointerId);
  cancelAnimationFrame(cardDrag.frame);
  cardDrag.target?.classList.remove('is-drop-target');
  cardDrag.source.classList.remove('is-dragging');
  cardDrag.originGroup?.classList.remove('is-drag-origin');
  cardDrag.ghost?.remove();
  if(cardDrag.source.contains(document.activeElement))document.activeElement.blur();
  cardDrag=null;
  delete document.documentElement.dataset.cardDragging;
  $('#deck-drag-targets').hidden=true;
}
function cardDropTarget(node) {
  if(!cardDrag || view!=='deck' || deckTab!=='cards' || current()!==cardDrag.deck)return null;
  const target=node?.closest('[data-drop-trash], [data-drop-new-function], [data-drop-function], [data-drop-zone]');
  if(!target || !$('#editor-card-area').contains(target))return null;
  const zone=target.dataset.dropZone,entry=cardDrag.deck.cards.find(e=>entryKey(e)===cardDrag.key);
  if(!entry || (zone!==undefined && !Object.hasOwn(ZONES,zone)))return null;
  if(target.dataset.dropFunction!==undefined) {
    if(zone==='command' || editorOptions.group!=='role' || !cardDrag.deck.cards.some(e=>zoneFor(e)===zone && e.tags[0]===target.dataset.dropFunction))return null;
    if(zone===cardDrag.zone && primaryRole(entry)===target.dataset.dropFunction)return null;
  }else if(zone===cardDrag.zone)return null;
  return target;
}
function positionDraggedCard(x,y) {
  const {ghost,offsetX,offsetY}=cardDrag;
  ghost.style.transform=`translate(${x-offsetX}px,${y-offsetY}px)`;
}
function highlightCardDrop(node) {
  const target=cardDropTarget(node);
  if(target!==cardDrag.target){cardDrag.target?.classList.remove('is-drop-target');target?.classList.add('is-drop-target');cardDrag.target=target;}
  return target;
}
function scrollCardDrag() {
  if(!cardDrag)return;
  const {x,y}=cardDrag;
  if(x!==null && x>=0 && x<innerWidth && y>=0 && y<innerHeight) {
    const node=document.elementFromPoint(x,y);
    if(!node?.closest('#deck-drag-targets')) {
      const top=$('.workspace-nav').getBoundingClientRect().bottom+56;
      const speed=y<top?-Math.min(16,(top-y)/4):y>innerHeight-64?Math.min(16,(y-innerHeight+64)/4):0;
      if(speed)scrollBy({top:speed,behavior:'instant'});
    }
    highlightCardDrop(document.elementFromPoint(x,y));
  }
  cardDrag.frame=requestAnimationFrame(scrollCardDrag);
}
function pointerOnText(target,x,y) {
  const node=document.caretPositionFromPoint?.(x,y)?.offsetNode??document.caretRangeFromPoint?.(x,y)?.startContainer;
  if(node?.nodeType!==3||!node.textContent.trim()||!target.contains(node))return false;
  const range=document.createRange();
  range.selectNodeContents(node);
  return [...range.getClientRects()].some(rect=>x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom);
}
// Caret lookup can snap across blank space. Check the text's rendered bounds
// before allowing a mouse selection to start there.
addEventListener('pointerdown',e=>{
  if(e.pointerType!=='mouse'||e.button!==0)return;
  const target=e.target;
  if(!target.closest?.('input,textarea,[contenteditable]')&&!pointerOnText(target,e.clientX,e.clientY)){
    document.documentElement.dataset.blankSelection='';
  }
});
function finishBlankSelection(){delete document.documentElement.dataset.blankSelection;}
addEventListener('dragstart',e=>{if(e.target.closest('img,svg,[data-card-draggable]'))e.preventDefault();});
// Leave touch scrolling and keyboard controls native. Deck cards keep their
// custom mouse drag targets instead of starting a browser image drag.
$('#app').addEventListener('pointerdown',e=>{
  suppressCardClick=false;
  if(e.pointerType!=='mouse' || e.button!==0)return;
  const source=e.target.closest('[data-card-draggable]'),button=e.target.closest('button');
  if(!source || (button&&!button.matches('[data-inspect]')) || view!=='deck' || deckTab!=='cards')return;
  const d=current(),key=source.dataset.previewEntry,entry=d?.cards.find(e=>entryKey(e)===key);
  if(entry)cardDragPress={deck:d,key,zone:zoneFor(entry),source,pointerId:e.pointerId,x:e.clientX,y:e.clientY};
});
addEventListener('pointermove',e=>{
  if(!cardDrag && cardDragPress && e.pointerId===cardDragPress.pointerId) {
    if(Math.hypot(e.clientX-cardDragPress.x,e.clientY-cardDragPress.y)<6)return;
    cardDrag={...cardDragPress,target:null,frame:0};cardDragPress=null;
    closeCardActions(false);
    cardDrag.source.setPointerCapture(e.pointerId);
    cardDrag.source.classList.add('is-dragging');document.documentElement.dataset.cardDragging='true';
    const entry=cardDrag.deck.cards.find(entry=>entryKey(entry)===cardDrag.key);
    if(!entry){finishCardDrag();return;}
    cardDrag.originGroup=cardDrag.source.closest('[data-drop-function]');
    cardDrag.originGroup?.classList.add('is-drag-origin');
    const rect=cardDrag.source.getBoundingClientRect(),ghost=cardDrag.source.cloneNode(true);
    ghost.id='dragged-card';ghost.inert=true;ghost.setAttribute('aria-hidden','true');
    ghost.classList.remove('is-dragging','is-previewed');ghost.classList.add('card-drag-ghost');
    ghost.style.width=rect.width+'px';ghost.style.height=rect.height+'px';
    cardDrag.ghost=ghost;cardDrag.offsetX=cardDrag.x-rect.left;cardDrag.offsetY=cardDrag.y-rect.top;
    document.body.append(ghost);positionDraggedCard(e.clientX,e.clientY);
    $('#deck-drag-label').textContent=`${entry.card.name} · ${entry.qty} ${entry.qty===1?'copy':'copies'} · ${ZONES[zoneFor(entry)]}`;
    $('#deck-drag-targets').hidden=false;
    cardDrag.frame=requestAnimationFrame(scrollCardDrag);
  }
  if(!cardDrag || e.pointerId!==cardDrag.pointerId)return;
  e.preventDefault();cardDrag.x=e.clientX;cardDrag.y=e.clientY;
  positionDraggedCard(e.clientX,e.clientY);
  highlightCardDrop(document.elementFromPoint(e.clientX,e.clientY));
});
addEventListener('pointerup',e=>{
  finishBlankSelection();
  if(!cardDrag){cardDragPress=null;return;}
  if(e.pointerId!==cardDrag.pointerId)return;
  e.preventDefault();
  const target=cardDropTarget(document.elementFromPoint(e.clientX,e.clientY)),{deck:d,key}=cardDrag;
  finishCardDrag();
  if(!target)return;
  const entry=d.cards.find(e=>entryKey(e)===key);if(!entry)return;
  try {
    if(target.dataset.dropTrash!==undefined){removeCopiesDialog(d,key);return;}
    if(target.dataset.dropNewFunction!==undefined){assignFunctionDialog(d,key);return;}
    if(target.dataset.dropFunction!==undefined){
      const zone=target.dataset.dropZone,name=target.dataset.dropFunction;
      changeNamedDeck(d,deck=>{
        // Stage both operations: a Function validation failure must not leave a zone move behind.
        const staged={...deck,cards:deck.cards.map(e=>({...e,tags:[...e.tags]}))};
        const moved=moveEntry(staged,key,zone);
        assignEntryFunction(staged,entryKey(moved),name);
        deck.cards=staged.cards;
      });
      toast(`Added ${entry.card.name} to ${name}`);
    }
    else {const zone=target.dataset.dropZone;changeNamedDeck(d,deck=>moveEntry(deck,key,zone));toast('All entry copies moved to '+ZONES[zone]);}
  }catch(error){toast(error.message);}
});
function cancelPointerDrag(){finishBlankSelection();finishCardDrag();}
addEventListener('pointercancel',cancelPointerDrag);
addEventListener('blur',cancelPointerDrag);
addEventListener('keydown',e=>{if(e.key==='Escape'&&(cardDrag||cardDragPress)){e.preventDefault();finishCardDrag();}});

function closeCardSubmenu(restore=false) {
  const menu=$('#card-actions'),previous=menu.dataset.submenu,sub=$('#card-submenu');
  if(sub?.matches(':popover-open'))sub.hidePopover();
  menu.dataset.submenu='';menu.dataset.keyboard='false';
  menu.querySelectorAll('[aria-haspopup="menu"]').forEach(button=>button.setAttribute('aria-expanded','false'));
  if(restore&&previous)menu.querySelector(`[data-card-action="${previous}-menu"]`)?.focus();
}
function closeCardActions(restore=true) {
  closeCardSubmenu();
  const menu=$('#card-actions');
  if(menu.matches?.(':popover-open'))menu.hidePopover();
  cardActionTrigger?.setAttribute('aria-expanded','false');
  const returnFocus=cardActionContext?.focus ?? cardActionTrigger;
  if(restore && returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
  cardActionContext=null;
  delete menu.dataset.ownedIndex;
}
function positionCardSubmenu() {
  const menu=$('#card-actions');if(!menu.dataset.submenu)return;
  const parent=menu.querySelector(`[data-card-action="${menu.dataset.submenu}-menu"]`),sub=$('#card-submenu');
  const anchor=parent.getBoundingClientRect(),preferred=Math.min(270,Math.floor((innerWidth-32)/2));
  const right=innerWidth-16-anchor.right,left=anchor.left-16,opensLeft=right<preferred&&left>right;
  const width=Math.min(preferred,Math.max(left,right));
  sub.style.width=width+'px';
  sub.style.left=(opensLeft?anchor.left-width:anchor.right)+'px';
  sub.style.top=Math.max(16,Math.min(anchor.top,innerHeight-sub.getBoundingClientRect().height-16))+'px';
}
function positionCardActions() {
  const menu=$('#card-actions');
  menu.style.width=Math.min(270,Math.floor((innerWidth-32)/2))+'px';
  const anchor=cardActionTrigger.getBoundingClientRect(),{height,width}=menu.getBoundingClientRect();
  const point=cardActionContext?.point;
  const left=point?(point.x+width<=innerWidth-16?point.x:point.x-width):anchor.right-width;
  const top=point?(point.y+height<=innerHeight-16?point.y:point.y-height):anchor.bottom+6;
  menu.style.left=Math.max(16,Math.min(left,innerWidth-width-16))+'px';
  menu.style.top=Math.max(16,Math.min(top,innerHeight-height-16))+'px';
  positionCardSubmenu();
}
function showCardSubmenu(type,focus=false) {
  const menu=$('#card-actions'),sub=$('#card-submenu'),d=decks.find(d=>d.id===menu.dataset.deck),entry=d?.cards.find(e=>entryKey(e)===menu.dataset.entry);
  if(!entry || current()!==d){closeCardActions();toast('This card entry is no longer available in this view.');return;}
  if(menu.dataset.submenu!==type) {
    closeCardSubmenu();
    const action=(value,label,attributes='',role='menuitem')=>`<button role="${role}" data-card-action="${value}" ${attributes}>${label}</button>`;
    let items;
    if(type==='function') {
      const functions=[...new Set(d.cards.map(e=>e.tags[0]).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
      const suggestion=suggestedFunctions(entry.card)[0];
      items=action('new-function',icon('plus',14)+'Add new function…')
        +(suggestion && entry.tags[0]!==suggestion?action('suggested-function',`Use suggested function: ${esc(suggestion)}`):'')
        +functions.map(name=>action('assign-function',esc(name),`data-function="${esc(name)}" aria-checked="${primaryRole(entry)===name}"`,'menuitemradio')).join('')
        +action('clear-function','Unassigned',`aria-checked="${primaryRole(entry)==='Unassigned'}"`,'menuitemradio');
    } else {
      items=Object.entries(ZONES).filter(([z])=>z!==zoneFor(entry)).map(([z,label])=>action('move:'+z,label)).join('');
    }
    sub.innerHTML=items;sub.scrollTop=0;
    sub.setAttribute('aria-label',`${type==='function'?'Functions':'Move destinations'} for ${entry.card.name} in ${d.name} · ${ZONES[zoneFor(entry)]}`);
    menu.dataset.submenu=type;
    menu.querySelector(`[data-card-action="${type}-menu"]`).setAttribute('aria-expanded','true');
    sub.showPopover();positionCardSubmenu();
  }
  menu.dataset.keyboard=String(focus);
  if(focus)sub.querySelector('button:not(:disabled)')?.focus();
}
function openCardActions(key,trigger,context=null) {
  const d=current(),entry=d?.cards.find(e=>entryKey(e)===key);if(!entry)return false;
  closeCardActions(false);
  const menu=$('#card-actions');cardActionTrigger=trigger;cardActionContext=context;
  menu.dataset.deck=d.id;menu.dataset.entry=key;
  const action=(value,label,attributes='')=>`<button role="menuitem" data-card-action="${value}" ${attributes}>${label}</button>`;
  const submenu='aria-haspopup="menu" aria-expanded="false" aria-controls="card-submenu"';
  let companion='';
  if(entry.companion)companion=action('companion','Remove as companion');
  else if(companionCapable(entry.card))companion=zoneFor(entry)==='sideboard'
    ? action('companion','Designate as companion')
    : action('companion','Companion requires Sideboard','aria-disabled="true"');
  menu.setAttribute('aria-label',`Card actions for ${entry.card.name} in ${d.name} · ${ZONES[zoneFor(entry)]}`);
  menu.innerHTML=`<h3>${esc(entry.card.name)}</h3>`+action('details','Open details')+action('function-menu','Assign card to function… <span aria-hidden="true">›</span>',submenu)+action('move-menu','Move to… <span aria-hidden="true">›</span>',submenu)+companion+action('edit-printing','Change in-deck card details')+action('copy-name','Copy card name')+action('copy-deck','Add to another deck…',decks.length<2?'disabled':'')+action('remove','Delete card')+'<div id="card-submenu" popover="manual" role="menu"></div>';
  menu.scrollTop=0;
  menu.showPopover();positionCardActions();trigger.setAttribute('aria-expanded','true');
  menu.querySelector(':scope > button:not(:disabled)')?.focus();
  const {top,left}=trigger.getBoundingClientRect();menu.dataset.anchor=JSON.stringify([top,left]);
  return true;
}
function openOwnedActions(index,trigger,context=null) {
  const lot=collection[index];if(!lot||view!=='collection')return false;
  closeCardActions(false);
  const menu=$('#card-actions');cardActionTrigger=trigger;cardActionContext=context;menu.dataset.ownedIndex=String(index);
  menu.setAttribute('aria-label',`Card actions for owned ${lot.card.name}`);
  menu.innerHTML=`<h3>${esc(lot.card.name)}</h3><button role="menuitem" data-card-action="edit-owned">Edit</button><button role="menuitem" data-card-action="remove">Remove</button><div id="card-submenu" popover="manual" role="menu"></div>`;
  menu.scrollTop=0;menu.showPopover();positionCardActions();trigger.setAttribute('aria-expanded','true');
  menu.querySelector('button')?.focus();
  const {top,left}=trigger.getBoundingClientRect();menu.dataset.anchor=JSON.stringify([top,left]);
  return true;
}
function openCardContext(e,keyboard=false) {
  const target=e.target;
  if(e.defaultPrevented||cardDrag||cardDragPress||e.pointerType==='touch'||target.isContentEditable||
     target.closest('a,input,textarea,select'))return;
  const button=target.closest('button');
  if(button&&!button.matches('[data-inspect],[data-edit-owned],[data-card-menu],[data-owned-menu]'))return;
  const row=target.closest('[data-preview-entry],.collection-row[data-owned-row]');
  const trigger=row?.querySelector('[data-card-menu],[data-owned-menu]');
  if(!trigger)return;
  if(!keyboard){
    const selection=window.getSelection();
    if(selection&&!selection.isCollapsed&&selection.containsNode(target,true))return;
  }
  const context=keyboard?{focus:target}:{point:{x:e.clientX,y:e.clientY}};
  const opened=trigger.dataset.cardMenu
    ?openCardActions(trigger.dataset.cardMenu,trigger,context)
    :openOwnedActions(Number(trigger.dataset.ownedMenu),trigger,context);
  if(opened)e.preventDefault();
}
function focusCardEntry(d,key) {
  if(current()!==d || typeof CSS==='undefined')return;
  document.querySelector('[data-card-menu="'+CSS.escape(key)+'"]')?.focus();
}
function assignFunctionDialog(d,key) {
  const entry=d.cards.find(e=>entryKey(e)===key);if(!entry)return;
  showDialog(`<h2>Add a function</h2><p>${esc(entry.card.name)} · ${esc(d.name)} · ${ZONES[zoneFor(entry)]}. Choose the primary function for this card.</p><form id="function-form"><label>Function name<input name="new-function" required maxlength="80" placeholder="e.g. Graveyard setup"></label><p id="function-error" role="alert"></p><button class="primary">Create and assign</button></form>`);
  $('#function-form').onsubmit=e=>{
    e.preventDefault();
    try{
      const name=String(new FormData(e.target).get('new-function')||'').trim();
      if(!name)throw Error('Enter a function name.');
      const staged=structuredClone(d);
      assignEntryFunction(staged,key,name);
      commitDeckSnapshot(d,staged);
      closeDialog();render();focusCardEntry(d,key);
      toast(`Added ${entry.card.name} to ${name}`);
    }catch(error){$('#function-error').textContent=error.message;}
  };
  $('#function-form input').focus();
}
function removeCopiesDialog(d,key) {
  const entry=d.cards.find(e=>entryKey(e)===key);if(!entry)return;
  const matches=d.cards.filter(e=>cardKey(e.card)===cardKey(entry.card)),total=matches.reduce((n,e)=>n+e.qty,0);
  showDialog(`<h2>Delete ${esc(entry.card.name)}?</h2><p>Remove ${total} ${total===1?'copy':'copies'} from ${esc(d.name)} across all zones, including Maybeboard.</p><p>${matches.map(e=>`${ZONES[zoneFor(e)]}: ${e.qty}`).join(' · ')}</p><div class="workspace-actions"><button id="keep-copies" class="secondary">Keep cards</button><button id="remove-copies" class="danger">Delete ${total} ${total===1?'copy':'copies'}</button></div><p id="remove-copies-error" role="alert"></p>`);
  $('#keep-copies').onclick=()=>$('#dialog').close();$('#keep-copies').focus();
  $('#remove-copies').onclick=()=>{try{changeNamedDeck(d,deck=>removeCardCopies(deck,key));$('#dialog').close();$('#deck-title')?.focus();toast('All copies removed from '+d.name);}catch(error){$('#remove-copies-error').textContent=error.message;}};
}
function confirmCommanderRemoval(d,entry,remove) {
  if(zoneFor(entry)!=='command'||deckCardCopies(d,entry.card,'command')!==1)return false;
  const dialog=$('#commander-removal'),error=$('#commander-removal-error');
  $('#commander-removal-title').textContent=`Remove ${entry.card.name}?`;
  $('#commander-removal-description').textContent=`This removes the last copy of this commander from the Command zone in ${d.name}.`;
  error.hidden=true;error.textContent='';
  $('#confirm-commander-removal').onclick=()=>{
    if(!decks.includes(d)||!d.cards.includes(entry)||zoneFor(entry)!=='command'||deckCardCopies(d,entry.card,'command')!==1){
      error.hidden=false;error.textContent='This commander entry changed. Close this dialog and review the deck.';return;
    }
    dialog.close();remove();
  };
  dialog.showModal();
  return true;
}
$('#card-actions').addEventListener('click',async e=>{
  const button=e.target.closest('[data-card-action]');if(!button){if(!$('#card-submenu').contains(e.target))closeCardSubmenu();return;}if(button.disabled)return;
  if($('#card-actions').dataset.ownedIndex!==undefined){
    const index=Number($('#card-actions').dataset.ownedIndex);closeCardActions();
    if(view!=='collection'||!collection[index]){toast('This owned card is no longer available.');return;}
    if(button.dataset.cardAction==='edit-owned')collectionLotDialog(null,index);
    if(button.dataset.cardAction==='remove')removeCollectionLot(index);
    return;
  }
  const menu=$('#card-actions'),d=decks.find(x=>x.id===menu.dataset.deck),key=menu.dataset.entry,entry=d?.cards.find(e=>entryKey(e)===key);
  if(!d||!entry||current()!==d){closeCardActions();toast('This card entry is no longer available in this view.');return;}
  const action=button.dataset.cardAction;
  if(action==='companion'&&button.getAttribute('aria-disabled')==='true')return;
  if(action==='function-menu'||action==='move-menu'){showCardSubmenu(action==='function-menu'?'function':'move',e.detail===0);return;}
  closeCardActions();
  try{
    if(action==='details')inspect(entry.card.id,key);
    if(action==='companion'){
      const staged={...d,cards:d.cards.map(card=>({...card}))};
      setCompanion(staged,entry.companion?null:key);
      commitDeckSnapshot(d,staged);
      render();focusCardEntry(d,key);
      toast(entry.companion?'Companion designation removed.':`${entry.card.name} designated as companion.`);
    }
    if(action==='edit-printing')deckCardDialog(entry.card,{zone:zoneFor(entry),edit:{deck:d,entry,key}});
    if(action==='new-function')assignFunctionDialog(d,key);
    if(action==='suggested-function'){
      const suggestion=suggestedFunctions(entry.card)[0];
      if(!suggestion)throw Error('No suggested function is available for this card.');
      changeNamedDeck(d,deck=>assignEntryFunction(deck,key,suggestion));focusCardEntry(d,key);toast(`Added ${entry.card.name} to ${suggestion}`);
    }
    if(action==='clear-function'){
      changeNamedDeck(d,deck=>assignEntryFunction(deck,key,''));focusCardEntry(d,key);toast(`${entry.card.name} left Unassigned.`);
    }
    if(action==='assign-function'){
      if(!d.cards.some(e=>e.tags[0]===button.dataset.function))throw Error('This function is no longer in this deck. Reopen the menu.');
      changeNamedDeck(d,deck=>assignEntryFunction(deck,key,button.dataset.function));focusCardEntry(d,key);toast(`Added ${entry.card.name} to ${button.dataset.function}`);
    }
    if(action==='copy-deck')deckCardDialog(entry.card,{source:{deck:d,entry,key}});
    if(action==='remove')removeCopiesDialog(d,key);
    if(action==='copy-name'){await navigator.clipboard.writeText(entry.card.name);toast('Card name copied');}
    if(action.startsWith('move:')){const zone=action.slice(5),moved=changeNamedDeck(d,deck=>moveEntry(deck,key,zone));focusCardEntry(d,entryKey(moved));toast('All entry copies moved to '+ZONES[zone]);}
  }catch(error){toast(error.message);}
});
$('#card-actions').addEventListener('pointerover',e=>{
  if(e.pointerType==='touch')return;
  const action=e.target.closest('[data-card-action]')?.dataset.cardAction;
  if(action==='function-menu'||action==='move-menu')showCardSubmenu(action==='function-menu'?'function':'move');
});
$('#card-actions').addEventListener('pointerout',e=>{
  const menu=$('#card-actions');if(e.pointerType==='touch'||!menu.dataset.submenu||menu.dataset.keyboard==='true')return;
  const parent=menu.querySelector(`[data-card-action="${menu.dataset.submenu}-menu"]`),next=e.relatedTarget;
  if(parent.contains(next)||$('#card-submenu').contains(next))return;
  closeCardSubmenu();
});
$('#card-actions').addEventListener('keydown',e=>{
  const menu=$('#card-actions'),button=e.target.closest('[data-card-action]'),sub=$('#card-submenu');
  if(e.key==='Escape'||e.key==='ArrowLeft'&&menu.dataset.submenu){e.preventDefault();if(menu.dataset.submenu)closeCardSubmenu(true);else closeCardActions();return;}
  if(e.key==='ArrowRight'&&['function-menu','move-menu'].includes(button?.dataset.cardAction)){e.preventDefault();showCardSubmenu(button.dataset.cardAction==='function-menu'?'function':'move',true);return;}
  if(e.key==='Tab'){closeCardActions();return;}
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
    e.preventDefault();
    const scope=sub.contains(e.target)?sub:menu;
    if(scope===menu && menu.dataset.submenu)closeCardSubmenu();
    const buttons=[...scope.querySelectorAll(':scope > button:not(:disabled)')],i=buttons.indexOf(document.activeElement);
    buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:e.key==='ArrowDown'?(i+1)%buttons.length:(i+buttons.length-1)%buttons.length]?.focus();
  }
});
addEventListener('resize',()=>{if($('#card-actions').matches(':popover-open'))positionCardActions();});
$('#card-actions').addEventListener('toggle',e=>{if(e.target===$('#card-actions')&&e.newState==='closed'){closeCardSubmenu();cardActionTrigger?.setAttribute('aria-expanded','false');}});
addEventListener('scroll',e=>{
  const menu=$('#card-actions');
  if(!menu.matches(':popover-open'))return;
  if(!menu.contains(e.target)){
    // A queued focus/layout scroll can arrive after the menu already measured its final anchor.
    const {top,left}=cardActionTrigger.getBoundingClientRect();
    if(menu.dataset.anchor===JSON.stringify([top,left]))return;
    closeCardActions(false);
  }else if(e.target===menu)positionCardSubmenu();
},true);
const formatLabel = format => format.charAt(0).toUpperCase()+format.slice(1);
function deckMenu(d) {
  return `<details class="deck-menu" name="deck-actions"><summary data-deck-options="${esc(d.id)}" aria-label="Deck actions for ${esc(d.name)}" title="Deck actions">${icon('more',20)}</summary><div class="deck-menu-actions">${[['rename','Rename / format'],['import','Import cards'],...(view==='deck'?[['suggest-functions','Assign missing functions…']]:[]),['export','Export deck'],['add-to-collection','Add entire deck to Collection…'],['duplicate','Duplicate'],['delete','Delete deck…']].map(([action,label])=>`<button class="${action==='delete'?'danger':''}" data-manage="${action}" data-target="${esc(d.id)}">${label}</button>`).join('')}</div></details>`;
}
function deckCollectionRows(rows, showOwned) {
  return `<table class="deck-collection-rows"><colgroup><col><col class="collection-set-col"><col class="collection-count-col"><col class="collection-count-col"></colgroup>
    <thead><tr><th scope="col">Card</th><th scope="col">Set</th><th scope="col">Deck</th>${showOwned?'<th scope="col">Owned</th>':'<th aria-hidden="true"></th>'}</tr></thead>
    <tbody>${rows.map(({card,qty,finish,owned})=>`<tr><th scope="row"><details class="collection-printing-detail"><summary><span>${esc(card.name)}</span>${icon('down',14)}</summary>
      <small>${esc(card.set_name || card.set || 'Unknown set')} · #${esc(card.collector_number || '?')} · ${esc(printingLanguageName(printingLanguage(card)))} · ${{regular:'Nonfoil',foil:'Foil',etched:'Etched'}[finish]}</small></details></th>
      <td><span class="collection-set-code">${setSymbol(card)}<abbr title="${esc(card.set_name || 'Unknown set')}">${esc(printingSet(card).toUpperCase() || '—')}</abbr></span></td>
      <td>${qty}</td>${showOwned?`<td>${owned}</td>`:'<td aria-hidden="true"></td>'}</tr>`).join('')}</tbody></table>`;
}
function deckCollectionDialog(deck) {
  const deckSnapshot = JSON.stringify(deck.cards), inventorySnapshot = JSON.stringify(collection);
  const zones = Object.entries(ZONES).map(([zone,label])=>({zone,label,copies:zoneCount(deck,zone)}));
  const included = new Set(zones.filter(zone=>zone.copies).map(({zone})=>zone));
  const countText = rows => copyCount(count({cards:rows}));
  const list = (id,label) => `<details class="deck-collection-list" id="collection-review-${id}" hidden>
    <summary><span>${label}</span><small id="collection-count-${id}"></small>${icon('down',16)}</summary><div id="collection-rows-${id}"></div></details>`;
  showDialog(`<section class="deck-collection-review"><h2>Add entire deck to Collection</h2><p class="deck-collection-name">${esc(deck.name)}</p>
    ${included.size?`<fieldset class="deck-collection-options" id="deck-collection-zones"><legend>Zones to include</legend><div class="deck-collection-zone-grid">
      ${zones.map(({zone,label,copies})=>`<label><input type="checkbox" data-collection-zone="${zone}" ${copies?'checked':'disabled'}><span>${label}<small>${copyCount(copies)}</small></span></label>`).join('')}</div></fieldset>
      <p id="deck-collection-summary" role="status"></p>
      <fieldset class="deck-collection-options" id="deck-collection-choice" hidden><legend>Already owned printings</legend><div class="deck-collection-quantity-options">
        <label><input type="radio" name="deck-collection-duplicates" value="keep" checked><span>Keep amount<small id="deck-collection-keep-count"></small></span></label>
        <label><input type="radio" id="deck-collection-add-all" name="deck-collection-duplicates" value="add"><span>Add additional copies<small id="deck-collection-add-count"></small></span></label>
      </div></fieldset>
      <div class="deck-collection-lists">${list('owned','Already in Collection')}${list('new','Not in Collection')}${list('skipped','Skipped')}</div>`:'<p>This deck is empty.</p>'}
    <p class="query-error" id="deck-collection-error" role="alert" hidden></p>
    <div class="settings-actions"><button class="secondary" id="deck-collection-cancel" autofocus>Cancel</button>${included.size?'<button class="primary" id="deck-collection-apply">Add copies</button>':''}</div></section>`);
  $('#deck-collection-cancel').onclick = closeDialog;
  if (!included.size) return;
  const apply = $('#deck-collection-apply'), error = $('#deck-collection-error'), addAll = $('#deck-collection-add-all');
  const choice = $('#deck-collection-choice'), zonesField = $('#deck-collection-zones');
  const paintSymbols = mountSetSymbols($('.deck-collection-lists'));
  let applied = false, printings = [], additions = [];
  function updateReview() {
    const cards = deck.cards.filter(entry=>included.has(zoneFor(entry)));
    const review = deckCollectionReview({cards},collection);
    printings = review.printings;
    const owned = printings.filter(row=>row.owned);
    additions = printings.filter(row=>!row.owned);
    $('#deck-collection-summary').innerHTML = cards.length
      ? `<strong>${count({cards:owned})} of ${count({cards})}</strong> selected copies match a printing and finish you own.` : 'No zones selected.';
    choice.hidden = !owned.length;
    $('#deck-collection-keep-count').textContent = `Add ${countText(additions)}`;
    $('#deck-collection-add-count').textContent = `Add ${countText(printings)}`;
    for (const [id,rows] of [['owned',owned],['new',additions],['skipped',review.skipped]]) {
      $(`#collection-review-${id}`).hidden = !rows.length;
      $(`#collection-count-${id}`).textContent = id==='skipped' ? countText(rows) : `${rows.length} ${rows.length===1?'variant':'variants'}`;
      $(`#collection-rows-${id}`).innerHTML = !rows.length ? '' : id==='skipped'
        ? `<ul class="deck-collection-skips">${rows.map(row=>`<li><strong>${row.qty} × ${esc(row.card.name)}</strong><small>${ZONES[row.zone]} · ${row.problem}</small></li>`).join('')}</ul>`
        : deckCollectionRows(rows,id==='owned');
    }
    paintSymbols();
    apply.disabled = !printings.length;
    error.hidden = true;
  }
  zonesField.onchange = event => {
    const {collectionZone} = event.target.dataset;
    if (!collectionZone) return;
    if (event.target.checked) included.add(collectionZone);
    else included.delete(collectionZone);
    updateReview();
  };
  updateReview();
  apply.onclick = () => {
    if (applied || apply.disabled || $('#dialog').open===false) return;
    try {
      if (!decks.includes(deck) || JSON.stringify(deck.cards)!==deckSnapshot || JSON.stringify(collection)!==inventorySnapshot) {
        throw Error('The deck or Collection changed. Close this review and open it again.');
      }
      const entries = addAll.checked ? printings : additions;
      if (entries.length) commitCollection(addEntriesToCollection(collection,entries));
      applied = true;
      closeDialog();
      if (entries.length) {
        render();
        if (typeof CSS!=='undefined') $(`[data-deck-options="${CSS.escape(deck.id)}"]`)?.focus();
      }
      toast(entries.length?`${countText(entries)} added to Collection.`:'Kept the current Collection quantities.');
    } catch (failure) { error.hidden = false; error.textContent = failure.message; }
  };
}
function assignMissingFunctionsDialog(d) {
  const review=unassignedFunctionSuggestions(d),copies=review.reduce((sum,row)=>sum+row.qty,0);
  if(!review.length){toast('No suggestions for unassigned cards in '+d.name+'.');return;}
  showDialog(`<h2>Assign missing functions</h2><p>Assign functions to ${review.length} unassigned card ${review.length===1?'entry':'entries'} (${copies} ${copies===1?'copy':'copies'}) in ${esc(d.name)} across all zones. Existing functions and explicit Unassigned choices stay unchanged.</p><ul class="function-suggestions" tabindex="0" aria-label="Suggested function assignments">${review.map(row=>`<li>${row.qty} ${esc(row.name)} · ${ZONES[row.zone]} — <strong>${esc(row.primary)}</strong></li>`).join('')}</ul><p id="function-suggestions-error" class="query-error" role="alert"></p><div class="settings-actions"><button id="apply-function-suggestions" class="primary">Assign suggested functions</button><button id="cancel-function-suggestions" class="secondary">Cancel</button></div>`);
  $('#cancel-function-suggestions').onclick=closeDialog;
  $('#cancel-function-suggestions').focus();
  $('#apply-function-suggestions').onclick=()=>{
    if($('#dialog').open===false)return;
    try{
      const staged=structuredClone(d);
      if(JSON.stringify(unassignedFunctionSuggestions(staged))!==JSON.stringify(review))throw Error('Unassigned cards changed. Close this review and open Assign missing functions again.');
      for(const row of review)assignEntryFunction(staged,row.key,row.primary);
      commitDeckSnapshot(d,staged);closeDialog();render();$('.deck-menu>summary')?.focus();
      toast(`Assigned functions to ${copies} ${copies===1?'copy':'copies'}.`);
    }catch(error){$('#function-suggestions-error').textContent=error.message;}
  };
}
function deckCover(d) {
  const commander=d.cards.find(e=>zoneFor(e)==='command');
  const entry=commander || d.cards.find(e=>zoneFor(e)==='main' && safeUrl(imageFor(e.card),true));
  const card=entry?.card;
  const art=card && safeUrl(card.image_uris?.art_crop || card.card_faces?.[0]?.image_uris?.art_crop,true);
  const image=art || (card && safeUrl(imageFor(card),true));
  return `<button class="deck-cover${image&&!art?' cover-portrait':''}" data-deck="${esc(d.id)}" aria-label="Open ${esc(d.name)}">${image?`<img src="${esc(image)}" alt="${esc(card.name)}" loading="lazy">`:icon('cards',62)}<span>${esc(formatLabel(d.format))}</span></button>`;
}
function library() {
  return `<div class="library"><div class="page-heading"><div><h1 tabindex="-1" id="library-title">My decks</h1><p>Choose a deck to continue building.</p></div><div class="workspace-actions"><button class="primary" data-action="new">${icon('plus',17)} New deck</button><button class="secondary" data-action="import-new">Import deck</button></div></div>${decks.length?`<div class="deck-library">${decks.map(d=>`<article class="library-deck" aria-label="${esc(d.name)}">${deckCover(d)}<div class="library-deck-body"><h2><button data-deck="${esc(d.id)}">${esc(d.name)}</button></h2>${deckMenu(d)}${identitySummary(d,true)}${d.format==='commander'?`<p class="assigned-bracket">${d.bracket?'Bracket '+d.bracket+' · '+BRACKETS[d.bracket]:'No bracket assigned'}</p>`:''}</div></article>`).join('')}</div>`:`<div class="welcome-state"><h2>No decks yet.</h2><p>Create one, import a decklist, or try a small example.</p><button class="secondary" data-action="sample">Try an example deck</button></div>`}</div>`;
}

function duplicateDeck(deck) {
  if(decks.length>=200){toast('Maximum 200 decks per workspace.');return;}
  const copy=structuredClone(deck);copy.id=crypto.randomUUID();copy.name=(deck.name+' (copy)').slice(0,100);copy.updated=new Date().toISOString();
  decks.push(copy);save();render();toast(`${copy.name} created`);
}
function deleteDeck(deck) {
  showDialog(`<h2>Delete ${esc(deck.name)}?</h2><p>This removes only this deck from this workspace. Export a JSON backup first to keep a complete copy.</p><div class="workspace-actions"><button id="cancel-delete" class="secondary">Keep deck</button><button id="confirm-delete" class="danger">Delete ${esc(deck.name)}</button></div>`);
  $('#cancel-delete').onclick=()=>$('#dialog').close();
  $('#confirm-delete').onclick=()=>{decks=decks.filter(d=>d.id!==deck.id);if(active===deck.id){active=decks[0]?.id;if(view==='deck')view='decks';}if(tracker.id===deck.id){tracker.id='';saveTracker();}save();$('#dialog').close();render();$('#library-title')?.focus();toast('Deck deleted');};
  $('#cancel-delete').focus();
}
function exportDialog(deck, group) {
  const grouping = group?.grouping ?? (view === 'deck' && current() === deck ? editorOptions.group : 'type');
  const categoryKind = grouping === 'role' ? 'role' : 'type';
  const categories = [...new Set(deck.cards.map(entry => deckGroupName(entry,categoryKind)))].sort((a,b) => a.localeCompare(b,'en'));
  const title = group?.name ?? deck.name;
  const copies = group ? count({cards:group.entries}) : 0;
  showDialog(`<h2>Export ${esc(title)}</h2>${group ? `<p>${ZONES[group.zone]} · ${copies} ${copies === 1 ? 'copy' : 'copies'} ${group.filtered ? 'matching the filter' : 'in the whole group'}</p>` : ''}
    <form id="export-options">
      ${group ? '' : `<fieldset class="planning-scope"><legend>Include zones</legend><div>${Object.entries(ZONES).map(([zone,label]) => `<label><input type="checkbox" name="zone" value="${zone}" checked> ${label}</label>`).join('')}</div></fieldset>`}
      <div class="export-selectors">
        <label>Format<select id="export-file-format" autofocus><option value="txt"${group ? '' : ' selected'}>Text (.txt)</option><option value="csv"${group ? ' selected' : ''}>CSV (.csv)</option></select></label>
        <label>Collection status<select id="export-ownership"><option value="all">All copies</option><option value="owned">Owned copies</option><option value="missing">Missing copies</option></select></label>
        <label>Section headings<select id="export-section"><option value="none">None</option>${Object.entries(EXPORT_SECTIONS).map(([key,label]) => `<option value="${key}"${key === 'zone' && !group ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
        <label>Sort rows<select id="export-sort"><option value="stored">${group ? 'Group order' : 'Deck order'}</option><option value="name">Card name (A–Z)</option><option value="quantity">Most copies first</option></select></label>
        ${group ? '' : `<label>Categories by ${EXPORT_SECTIONS[categoryKind].toLowerCase()}<select id="export-category-mode"><option value="all">All categories</option><option value="include">Include selected</option><option value="exclude">Exclude selected</option></select></label>`}
      </div>
      ${group ? '' : `<fieldset class="planning-scope" id="export-categories" hidden><legend>Select categories</legend><div>${categories.map((label,i) => `<label><input type="checkbox" name="category" value="${i}"> ${esc(label)}</label>`).join('') || '<p class="hint">No categories in this deck.</p>'}</div></fieldset>`}
      <details class="planning-help export-fields"><summary>Fields to export</summary><fieldset class="planning-scope" aria-label="Fields to export"><div>${Object.entries(DECK_EXPORT_FIELDS).map(([key,label]) => `<label><input type="checkbox" name="field" value="${key}"${group || key === 'name' || key === 'quantity' ? ' checked' : ''}> ${label}</label>`).join('')}</div></fieldset></details>
      <div><label>Example row<textarea id="export-preview" rows="3" readonly></textarea></label>
      <p id="export-status" role="status"></p></div>
      <div class="workspace-actions"><button class="primary" id="export-download" type="button">Download ${group ? 'CSV' : 'TXT'}</button>${group ? '' : '<button class="text-button" id="export-json" type="button">Complete JSON backup</button>'}</div>
    </form>
    <details class="planning-help"><summary>Format and ownership help</summary><p>Sections set the outer order. Sorting applies within each section. CSV puts the section in its first column.</p><p>Owned and missing copies use this deck’s ownership matching across the selected cards and zones. Use complete JSON for recovery. The decklist importer reads plain text with card names, quantities and zone headings.</p></details>`);
  const form = $('#export-options');
  const checked = name => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map(input => input.value);
  const categoryMode = group ? null : $('#export-category-mode');
  const format = $('#export-file-format');
  const downloadButton = $('#export-download');
  let output;
  const update = () => {
    const zones = group ? [group.zone] : checked('zone');
    const selections = checked('category').map(index => categories[index]);
    const fields = checked('field'), ownership = $('#export-ownership').value;
    if (categoryMode) $('#export-categories').hidden = categoryMode.value === 'all';
    output = deckExport(deck, {zones,entries:group?.entries,categoryKind,categoryMode:categoryMode?.value ?? 'all',categories:selections,
      section:$('#export-section').value,sort:$('#export-sort').value,format:format.value,fields,ownership,collection});
    $('#export-preview').value = output.example;
    downloadButton.disabled = !output.text;
    downloadButton.textContent = format.value === 'csv' ? 'Download CSV' : 'Download TXT';
    const status = $('#export-status');
    status.textContent = output.text ? '' : !zones.length ? 'Select at least one zone.' : !fields.length ? 'Select at least one field.' :
      categoryMode?.value === 'include' && !selections.length ? 'Select at least one category to include.' :
      ownership === 'missing' ? 'No missing copies match this selection.' : ownership === 'owned' ? 'No owned copies match this selection.' : 'No cards match this selection.';
  };
  form.onchange = update;
  form.onsubmit = event => event.preventDefault();
  if (!group) $('#export-json').onclick = () => saveWorkspaceCopy([deck],deck.name+'.json');
  downloadButton.onclick = () => {
    update();
    if (output.text) download(`${group ? `${deck.name} - ${title}` : title}.${format.value}`,output.text,format.value === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8');
  };
  update();
}

function readFilters() {
  const input=$('#raw');if(view==='explore'&&typeof input?.value==='string'&&input.value!==filters.query){filters=parseQuery(input.value);colorTarget='';}
}
function resetResults(){++requestId;loading=false;results=[];total=0;more=false;searched=false;error='';resultContext=null;broadening=null;}
function clearSearch(){
  filters=parseQuery('');
  addedFilterFamilies.clear();
  guidedFilterOrder = [];
  startingFunctionSlots = [];
  colorTarget='';
  tagSearch='';
  tagPage=1;
  resetResults();
}
function resetExplore({keepTracker=false}={}){
  clearSearch();
  if(!keepTracker)tracker.id='';
  searchToolsOpen=broadeningOpen=false;
  page=1;
  visibleLimit=24;
  order='edhrec';
}
function runGuidedSearch(keepForm=false){if(!filters.query.trim()){resetResults();renderSearchState(keepForm);}else search(false,false,keepForm);}
const guidedFields = {
  type: ['types', 'excludedTypes', 'typeMatch'], keyword: ['keywords', 'keywordMatch'], mv: ['values', 'valueMatch'],
  oracle: ['oracle', 'oracleMatch'], cost: ['cost', 'costMatch'], tags: ['tags', 'match'],
};
function setCondition(family,model,run=true,keepForm=false){
  try{
    const previous=filters,clause=conditionQuery(model,family),next=replaceCondition(filters,family,clause);
    if(next.error)throw Error(next.error);
    filters=next;
    // One operand cannot encode AND versus OR; retain the player's equivalent guided intent.
    // Typing in the raw query still rebuilds projections solely from that query.
    for(const key of SEARCH_FAMILIES){
      if(filters.locked.includes(key))continue;
      const source=family===key?model:previous;
      for(const field of guidedFields[key] ?? [key]) filters[field]=source[field];
    }
    if (family !== 'tags') addedFilterFamilies.add(family === 'color' || family === 'identity' ? 'colors' : family);
    const guidedError=$('#guided-error');
    if(guidedError)guidedError.textContent='';
    if(run)runGuidedSearch(keepForm);
    else{if(!filters.query.trim())resetResults();++requestId;loading=false;error='';broadening=null;renderSearchState(true);}
    return true;
  }
  catch(error){const node=$('#guided-error');if(node)node.textContent=error.message;toast(error.message);return false;}
}
function applyGuided(family,run=true,keepForm=false){
  const data=new FormData($('#guided-form')),model=structuredClone(filters);
  if(family==='activation')model.activation={kind:String(data.get('activation-kind')||''),mana:String(data.get('activation-mana')||'')};
  if(['name','legal'].includes(family))model[family]=String(data.get(family)||'');
  if(family==='oracle'){model.oracle=Array.from({length:Math.max(1,filters.oracle.length)},(_,i)=>({mode:String(data.get('oracle-mode-'+i)),text:String(data.get('oracle-'+i)||'')}));model.oracleMatch=String(data.get('oracle-match'));}
  if(family==='type')model.typeMatch=String(data.get('type-match'));
  if(family==='keyword')model.keywordMatch=String(data.get('keyword-match'));
  if(family==='mv'){model.values=Array.from({length:Math.max(1,filters.values.length)},(_,i)=>({op:String(data.get('mv-op-'+i)),value:String(data.get('mv-'+i)||'')}));model.valueMatch=String(data.get('value-match'));}
  if(family==='color'||family==='identity'){
    const mode=String(data.get(family+'-mode'));
    colorTarget=family;
    model[family]={mode,values:colorSelectionDisabled(mode)?[]:Object.keys(colorNames).filter(c=>data.get(family+'-'+c))};
  }
  if(family==='cost'){
    model.cost=Array.from({length:Math.max(1,filters.cost.length)},(_,i)=>({
      symbol:String(data.get('cost-symbol-'+i)),op:String(data.get('cost-op-'+i)),amount:String(data.get('cost-'+i)||'')
    }));
    model.costMatch=String(data.get('cost-match'));
  }
  return setCondition(family,model,run,keepForm);
}
function clearFilterCategory(category) {
  const families=category==='guided'?SEARCH_FAMILIES.filter(key=>key!=='tags'):queryFamilies(category);
  if(filters.error)return;
  const previous = filters;
  for(const family of families){
    if(activeGuidedFamily(family))filters=replaceCondition(filters,family,'');
  }
  const defaults = parseQuery('');
  for (const family of SEARCH_FAMILIES) {
    if (filters.locked.includes(family)) continue;
    const source = families.includes(family) ? defaults : previous;
    for (const field of guidedFields[family] ?? [family]) filters[field] = source[field];
  }
  if (category === 'guided') {
    addedFilterFamilies.clear();
    guidedFilterOrder = [];
  } else {
    addedFilterFamilies.delete(category);
    guidedFilterOrder = guidedFilterOrder.filter(panel => panel !== category);
  }
  if (category === 'tags') startingFunctionSlots = [];
  if (category === 'guided' || category === 'colors') colorTarget='';
  renderSearchState();
  if (filters.query !== previous.query) runGuidedSearch(true);
  ($(category==='tags'?'#tag-search':'#add-guided-filter:not(:disabled)') ?? $('#raw'))?.focus();
}

function showChipSuggestions(input) {
  const list = document.getElementById(input.getAttribute('aria-controls'));
  const query = input.value.trim().toLowerCase();
  const { catalog } = chipFields[input.name];
  const selected = filters[input.name];
  if (!query) { list.hidden = true; return; }
  const available = catalog.filter(choice => !selected.includes(choice.toLowerCase()));
  const prefix = available.filter(choice => choice.toLowerCase().startsWith(query));
  const others = available.filter(choice => choice.toLowerCase().includes(query) && !prefix.includes(choice));
  const matches = [...prefix, ...others].slice(0, 12);
  list.innerHTML = matches.map(choice => `<button type="button" data-add-chip="${esc(choice.toLowerCase())}">${esc(choice)}</button>`).join('')
    || '<p class="hint" role="status">No matching suggestions.</p>';
  list.hidden = false;
}
function editChips(picker, values) {
  const name = picker.dataset.chipPicker;
  const family = picker.closest('[data-family]').dataset.family;
  const previous = filters.query;
  if (!setCondition(family,{ ...filters, [name]: values },false)) return;
  picker.outerHTML = chipPicker(name);
  $('#guided-form').elements.namedItem(name).focus();
  if (filters.query !== previous) runGuidedSearch(true);
}
function clearGuidedField(form, button, family) {
  const input = form.elements.namedItem(button.dataset.clearFilter);
  if (family === 'color' || family === 'identity') {
    input.value = 'all';
    for (const color of button.closest('fieldset').querySelectorAll('input[type="checkbox"]')) {
      color.checked = false;
      color.disabled = false;
    }
  } else input.value = '';
  const previous = filters.query;
  if (applyGuided(family,false) && filters.query !== previous) runGuidedSearch(true);
  input.focus();
}
function bindGuided(){
  $('#guided-form')?.addEventListener('input',e=>{
    if(e.target.hasAttribute('data-chip-input')){showChipSuggestions(e.target);return;}
    const family=e.target.closest('[data-family]')?.dataset.family;if(family)applyGuided(family,false);
  });
  $('#guided-form')?.addEventListener('change',e=>{
    if(e.target.hasAttribute('data-chip-input'))return;
    if(e.target.name==='color-target'){
      colorTarget=e.target.value;
      refreshSearchTools();
      $('#guided-form [name="color-target"]').focus();
      return;
    }
    const field=e.target.closest('[data-family]'),family=field?.dataset.family;
    const color=family==='color'||family==='identity';
    if(color&&e.target.name===family+'-mode'){
      const disabled=colorSelectionDisabled(e.target.value);
      for(const checkbox of field.querySelectorAll('input[type="checkbox"]')){
        checkbox.disabled=disabled;
        if(disabled)checkbox.checked=false;
      }
    }
    if(family)applyGuided(family,true,color||family==='cost'||e.target.tagName==='INPUT');
  });
  $('#guided-form')?.addEventListener('click',e=>{
    const button=e.target.closest('button[data-clear-filter],button[data-clear-chips],button[data-add-chip],button[data-remove-chip]');
    if(!button)return;
    const picker=button.closest('[data-chip-picker]');
    if(!picker){clearGuidedField(e.currentTarget,button,button.closest('[data-family]').dataset.family);return;}
    if(button.dataset.clearFilter){
      const input=picker.querySelector('[data-chip-input]');
      input.value='';picker.querySelector('.chip-suggestions').hidden=true;input.focus();return;
    }
    const selected=filters[picker.dataset.chipPicker];
    const values=button.dataset.addChip?[...selected,button.dataset.addChip]:button.dataset.removeChip?selected.filter(value=>value!==button.dataset.removeChip):[];
    editChips(picker,values);
  });
  $('#guided-form')?.addEventListener('focusout',e=>{
    const picker=e.target.closest('[data-chip-picker]');
    if(picker && e.relatedTarget && !picker.contains(e.relatedTarget))picker.querySelector('.chip-suggestions').hidden=true;
  });
  $('#guided-form')?.addEventListener('focusin',e=>{
    if(e.target.matches('[data-chip-input]'))showChipSuggestions(e.target);
  });
  $('#guided-form')?.addEventListener('keydown',e=>{
    const picker=e.target.closest('[data-chip-picker]');
    if(!picker){
      if(e.key==='Enter'&&!e.isComposing&&e.target.matches('input:not([type]),input[type="text"],input[type="number"]')){
        e.preventDefault();
        e.target.form.requestSubmit();
      }
      return;
    }
    const input=picker.querySelector('[data-chip-input]'),list=picker.querySelector('.chip-suggestions');
    if(e.key==='Escape'&&!list.hidden){e.preventDefault();input.focus();list.hidden=true;return;}
    if(e.key==='Enter'&&e.target===input){
      e.preventDefault();
      if(!list.hidden)list.querySelector('button')?.click();
      return;
    }
    if(list.hidden || !['ArrowDown','ArrowUp'].includes(e.key) || (e.target!==input&&!list.contains(e.target)))return;
    const options=[...list.querySelectorAll('button')],index=options.indexOf(e.target);
    e.preventDefault();
    const next=e.key==='ArrowDown'?Math.min(index+1,options.length-1):index-1;
    (options[next]||input).focus();
  });
  $('#guided-form')?.addEventListener('submit',e=>{e.preventDefault();const family=document.activeElement?.closest('[data-family]')?.dataset.family;if(family)applyGuided(family,true,true);else search(false,false,true);});
}
function refreshGuidedControls() {
  $('#guided-controls').innerHTML = guidedControls();
  bindGuided();
}
function refreshSearchTools(){
  refreshQueryNotes();refreshPanelSummaries();refreshGuidedControls();refreshFunctionFilters();
  refreshSearchOutput();
}
function refreshSearchOutput(){
  const focusSort = document.activeElement?.id === 'sort';
  $('#search-output').innerHTML=searchResults()+broadeningTools();
  bindSearchOutput();
  if (focusSort) $('#sort')?.focus({ preventScroll: true });
}
function bindSearchOutput(){
  $('#broadening-tools')?.addEventListener('toggle',e=>{if(e.target.isConnected)broadeningOpen=e.target.open;});
  $('#sort')?.addEventListener('change',e=>{readFilters();order=e.target.value;search(false,true,true,filters.query.trim()||resultContext?.query);});
}
function resizeTracker(width) {
  tracker.width = Math.round(Math.max(280,Math.min(480,width)));
  $('#app').style.setProperty('--tracker-width',tracker.width+'px');
  $('#tracker-resize')?.setAttribute('aria-valuenow',tracker.width);
  $('#tracker-resize')?.setAttribute('aria-valuetext',tracker.width+' pixels, subject to available space');
}
function bindTrackerResize() {
  const handle=$('#tracker-resize');if(!handle)return;
  handle.addEventListener('keydown',e=>{
    const width={ArrowLeft:tracker.width+20,ArrowRight:tracker.width-20,Home:280,End:480}[e.key];
    if(width===undefined)return;e.preventDefault();resizeTracker(width);saveTracker();
  });
  handle.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    e.preventDefault();const start=e.clientX,width=tracker.width;
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove=event=>resizeTracker(width+start-event.clientX);
    const finish=()=>{handle.onpointermove=null;handle.onpointerup=null;handle.onpointercancel=null;saveTracker();};
    handle.onpointerup=finish;handle.onpointercancel=finish;
  });
}
function bind() {
  if(view==='deck' && deckTab==='cards' && current())bindQuickAdd(current());
  if (view === 'deck' && deckTab === 'recommendations') bindRecommendationPreview();
  $('#recommendation-retry')?.addEventListener('click', () => {
    liveRecommendation = undefined;
    render();
  });
  for (const key of ['view', 'sort', 'type', 'price']) {
    $('#recommendation-' + key)?.addEventListener('change', event => {
      recommendationFilters[key] = event.target.value;
      render();
    });
  }
  if(view==='collection' && $('#collection-results')?.dataset.page)collectionOptions.page=Number($('#collection-results').dataset.page);
  for(const key of ['view','group','sort'])$('#collection-'+key)?.addEventListener('change',e=>{collectionOptions[key]=e.target.value;if(key!=='view')collectionOptions.page=1;saveCollectionOptions();render();});
  $('#collection-filter')?.addEventListener('input',e=>{collectionOptions.filter=e.target.value;collectionOptions.page=1;saveCollectionOptions();const container=document.createElement('div');container.innerHTML=collectionPage(collection,collectionOptions);$('#collection-results').outerHTML=container.querySelector('#collection-results').outerHTML;});
  $('#tracked-deck')?.addEventListener('change',e=>trackDeck(e.target.value));
  bindTrackerResize();
  $('#assigned-bracket')?.addEventListener('change',e=>{const d=current();if(!d || d.format!=='commander')return;const value=Number(e.target.value);if(e.target.value && !Object.hasOwn(BRACKETS,value))return;if(e.target.value)d.bracket=value;else delete d.bracket;d.updated=new Date().toISOString();save();render();$('#assigned-bracket')?.focus();});
  for(const key of ['layout','group','order'])$('#editor-'+key)?.addEventListener('change',e=>{editorOptions[key]=e.target.value;render();});
  $('#editor-mode')?.addEventListener('change',e=>setDeckSelectionMode(e.target.value === 'select'));
  $('#editor-search')?.addEventListener('input',e=>{
    editorOptions.search=e.target.value;
    const d=current();
    if(view==='deck' && d){
      $('#editor-card-area').outerHTML=deckCards(d);
      if(selectionDeck === d)updateBatchControls(d);
    }
  });
  $('#show-deck-ownership')?.addEventListener('change',e=>{
    showDeckOwnership=e.target.checked;
    $('#editor-card-area').outerHTML=deckCards(current());
  });
  for(const button of document.querySelectorAll('[data-cost-sort]'))button.addEventListener('click',()=>{
    const d=current();if(!d)return;
    const key=button.dataset.costSort,previous=costSorts.get(d)??{key:'card',direction:'asc'};
    costSorts.set(d,{key,direction:previous.key===key&&previous.direction==='asc'?'desc':'asc'});
    render();$('[data-cost-sort="'+key+'"]')?.focus();
  });
  for(const zone of Object.keys(ZONES))$('#budget-zone-'+zone)?.addEventListener('change',e=>{
    const d=current();if(!d)return;
    const zones=new Set(d.budgetZones??DEFAULT_BUDGET_ZONES);
    if(e.target.checked)zones.add(zone);else zones.delete(zone);
    d.budgetZones=[...zones];d.updated=new Date().toISOString();save();render();
  });
  $('#ownership-match')?.addEventListener('change',e=>{const d=current();if(!d)return;d.ownershipMatch=e.target.value;d.updated=new Date().toISOString();save();render();});
  $('#deck-currency')?.addEventListener('change',e=>{
    const d=current(),currency=e.target.value;
    if(!d || !['EUR','USD'].includes(currency) || currency===deckCurrency(d))return;
    try{
      commitDeckSnapshot(d,{...d,currency,updated:new Date().toISOString()});
      cheapestPriceStates.get(d)?.controller?.abort();
      cheapestPriceStates.delete(d);priceStates.delete(d);
    }catch(error){toast(error.message);}
    render();$('#deck-currency')?.focus();
  });
  $('#search-tools')?.addEventListener('toggle',e=>{if(e.target.isConnected){searchToolsOpen=e.target.open;refreshPanelSummaries();refreshFunctionCounts();}});
  $('#search-form')?.addEventListener('submit',e=>{e.preventDefault();readFilters();return search(false,false,true);});
  $('#raw')?.addEventListener('input',e=>{filters=parseQuery(e.target.value);colorTarget='';++requestId;loading=false;error='';broadening=null;refreshSearchTools();});
  $('#tag-search')?.addEventListener('input',e=>{tagSearch=e.target.value;tagPage=1;if(!tagSearch.trim())startingFunctionSlots=[];refreshTagOptions();});
  bindGuided();bindSearchOutput();
}
addEventListener('click',e=>{
  for(const menu of document.querySelectorAll('.deck-menu[open]'))if(!menu.contains(e.target))menu.open=false;
});
$('#app').addEventListener('contextmenu',e=>openCardContext(e,e.button===0&&!e.ctrlKey));
$('#app').addEventListener('keydown',e=>{
  if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey){openCardContext(e,true);return;}
  const tab=e.target.closest('.deck-tabs [role="tab"]');
  if(tab && ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    e.preventDefault();
    const tabs=[...tab.closest('.deck-tabs').querySelectorAll('[role="tab"]')],index=tabs.indexOf(tab);
    const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:tabs.length-1))%tabs.length;
    tabs[next].focus();tabs[next].click();return;
  }
  const menu=e.target.closest('.deck-menu');if(!menu)return;
  if(e.key==='Escape' && menu.open){e.preventDefault();menu.open=false;menu.querySelector('summary').focus();}
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
    e.preventDefault();menu.open=true;
    const buttons=[...menu.querySelectorAll('button')],index=buttons.indexOf(document.activeElement);
    const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:e.key==='ArrowDown'?(index+1)%buttons.length:(index<0?buttons.length-1:(index+buttons.length-1)%buttons.length);
    buttons[next]?.focus();
  }
});
$('#app').addEventListener('pointerover',e=>{if(e.pointerType==='touch')return;const row=e.target.closest('[data-preview-entry]');if(row)previewEntry(row.dataset.previewEntry);});
$('#app').addEventListener('focusin',e=>{
  const row=e.target.closest('[data-preview-entry]');
  if(row)previewEntry(row.dataset.previewEntry);
  if (selectionDeck && e.target.matches(':focus-visible')) revealFromBatchBar(e.target);
});
for(const event of ['pointerout','focusout'])$('#app').addEventListener(event,e=>{
  if(event==='pointerout' && e.pointerType==='touch')return;
  const container=e.target.closest('[data-card-faces]');
  if(container && !container.contains(e.relatedTarget))showCardFace(container,false);
});
$('#app').addEventListener('change',e=>{
  if(e.target.dataset?.collectionPageSelect){changeCollectionPage(Number(e.target.value));return;}
  if(e.target.id==='tag-page'){
    goToTagPage(Number(e.target.value), '#tag-page');
    return;
  }
  if(e.target.id==='tag-match'){
    applySelectedFunctions({...filters,match:e.target.value}, '#tag-match');
    return;
  }
  const key=e.target.dataset?.moveEntry;if(!key)return;
  try{changeDeck(d=>moveEntry(d,key,e.target.value));toast('All copies moved; roles preserved');}catch(error){toast(error.message);render();}
});
$('#app').addEventListener('submit', e => {
  if (e.target.id !== 'tag-pagination') return;
  e.preventDefault();
  goToTagPage($('#tag-page-number').valueAsNumber, '#tag-page-number');
});
$('#app').addEventListener('click',async e=>{
  if(e.detail>0 && suppressCardClick){suppressCardClick=false;e.preventDefault();return;}
  const ownedRow=e.target.closest('[data-owned-row]');
  if(ownedRow && !e.target.closest('button,a,input,select,textarea,label')){collectionLotDialog(null,Number(ownedRow.dataset.ownedRow));return;}
  const button=e.target.closest('button, a[data-view], a[data-action]');if(!button)return;
  if (button.dataset.selectEntry) {
    const deck = current(), key = button.dataset.selectEntry;
    if (!deck || deck !== selectionDeck) return;
    const entry = deck.cards.find(entry => entryKey(entry) === key);
    if (!entry) return;
    if (selectedDeckEntries.has(key)) selectedDeckEntries.delete(key);
    else selectedDeckEntries.set(key,selectionSignature(entry));
    updateBatchControls(deck);
    revealFromBatchBar(document.activeElement);
    return;
  }
  if (button.dataset.batchAction) { await useBatchAction(button.dataset.batchAction); return; }
  if (button.dataset.batchControl === 'done') { setDeckSelectionMode(false); return; }
  if (button.dataset.batchControl === 'clear' && selectionDeck) {
    const selected = $('[data-select-entry][aria-pressed="true"]');
    selectedDeckEntries.clear();
    updateBatchControls(selectionDeck);
    (selected ?? $('#editor-mode'))?.focus();
    return;
  }
  if(button.dataset.toggleDeckZone!==undefined || button.dataset.toggleDeckGroup!==undefined){toggleDeckSection(button);return;}
  if(button.dataset.deckGroupAction){await useDeckGroupControl(button);return;}
  if(button.dataset.flipCard!==undefined){showCardFace(button.closest('[data-card-faces]'),button.getAttribute('aria-pressed')!=='true');return;}
  readFilters();
  if (button.dataset.guidedChoice) {
    const panel = button.dataset.guidedChoice;
    if (!availableGuidedFamilies().includes(panel)) return;
    guidedFilterOrder = [...visibleGuidedFamilies(), panel];
    addedFilterFamilies.add(panel);
    refreshGuidedControls();
    $(`[data-guided-family="${panel}"] :is(input,select):enabled`)?.focus();
    return;
  }
  if (button.dataset.tagPageStep) {
    goToTagPage(tagPage + Number(button.dataset.tagPageStep), `[data-tag-page-step="${button.dataset.tagPageStep}"]`);
    return;
  }
  if(button.dataset.clearCategory){clearFilterCategory(button.dataset.clearCategory);return;}
  if(button.dataset.removeFilter){
    const family=button.dataset.removeFilter,key=repeatableFilters[family].key,index=Number(button.dataset.filterIndex);
    if(filters.locked.includes(family)||!Number.isInteger(index)||index<0||filters[key].length<2||index>=filters[key].length)return;
    const model=structuredClone(filters),previousQuery=filters.query;model[key].splice(index,1);
    if(setCondition(family,model,false)){
      render();$(`#guided-form [name="${family}-${Math.min(index,model[key].length-1)}"]`)?.focus();
      if(filters.query!==previousQuery)runGuidedSearch(true);
    }
    return;
  }
  if(button.dataset.addFilter){
    const family=button.dataset.addFilter,{key,empty}=repeatableFilters[family];
    if(filters.locked.includes(family))return;
    if(!filters[key].length)filters[key].push(empty());
    filters[key].push(empty());
    render();$(`#guided-form [name="${family}-${filters[key].length-1}"]`)?.focus();return;
  }
  if(button.dataset.collectionPageStep){changeCollectionPage(collectionOptions.page+(button.dataset.collectionPageStep==='next'?1:-1),button.dataset.collectionPageStep);return;}
  if(button.dataset.collectionSort){const key=button.dataset.collectionSort,current=collectionOptions.sort.replace(/-(asc|desc)$/,'');collectionOptions.sort=current!==key?key:collectionOptions.sort===key?key+(['added','updated','quantity'].includes(key)?'-asc':'-desc'):key;collectionOptions.page=1;saveCollectionOptions();render();return;}
  if(button.dataset.view){
    e.preventDefault?.();
    view=button.dataset.view;
    if(view==='explore')resetExplore();
    render();
    if(view==='decks')$('#library-title')?.focus();
    else if(view==='collection')$('#collection-title')?.focus();
    else $('#raw')?.focus();
    return;
  }
  if(button.dataset.ownedMenu!==undefined){openOwnedActions(Number(button.dataset.ownedMenu),button);return;}
  if(button.dataset.editOwned!==undefined){collectionLotDialog(null,Number(button.dataset.editOwned));return;}
  if(button.dataset.ownedMinus!==undefined||button.dataset.ownedPlus!==undefined){const index=Number(button.dataset.ownedMinus??button.dataset.ownedPlus),lot=collection[index];if(lot)updateOwnedQuantity(index,lot.qty+(button.dataset.ownedPlus!==undefined?1:-1));return;}
  if(button.dataset.removeOwned!==undefined){removeCollectionLot(Number(button.dataset.removeOwned));return;}
  if(button.dataset.cardMenu){openCardActions(button.dataset.cardMenu,button);return;}
  if(button.dataset.deck){openDeck(button.dataset.deck);return;}
  if(button.dataset.manage){const menu=button.closest?.('.deck-menu');if(menu){menu.open=false;menu.querySelector('summary').focus();}const d=decks.find(d=>d.id===button.dataset.target);if(!d)return;const action=button.dataset.manage;if(action==='rename')deckForm(d);if(action==='duplicate')duplicateDeck(d);if(action==='delete')deleteDeck(d);if(action==='import')importDialog(d);if(action==='suggest-functions')assignMissingFunctionsDialog(d);if(action==='export')exportDialog(d);if(action==='add-to-collection')deckCollectionDialog(d);return;}
  if(button.dataset.tab){deckTab=button.dataset.tab;render();return;}
  if(button.dataset.buyingSet){selectBoosterSet(button.dataset.buyingSet);return;}
  if(button.dataset.relax){await broaden(button.dataset.relax);return;}
  if(button.dataset.browseTag){browseFunctions(button.dataset.browseTag);return;}
  if(button.dataset.tag){
    const target = button.closest?.('.tag-choice');
    const slot = !tagSearch.trim() && target ? [...target.parentElement.children].indexOf(target) + 1 : 0;
    if (!tagSearch.trim() && button.closest?.('#selected-functions')) startingFunctionSlots = [];
    applySelectedFunctions(toggleFunction(button.dataset.tag), slot ? `.tag-choice:nth-child(${slot}) [data-tag]` : '#tag-search');
    return;
  }

  if(button.dataset.inspect){inspect(button.dataset.inspect,button.dataset.entry,button);return;}
  if(button.dataset.addRecommendation){addRecommendation(button.dataset.addRecommendation);return;}
  if(button.dataset.chooseAdd){chooseDestination(button.dataset.chooseAdd);return;}
  if(button.dataset.add){addCard(button.dataset.add);return;}
  if(button.dataset.zoneMinus || button.dataset.zonePlus){
    const d=current(),key=button.dataset.zoneMinus||button.dataset.zonePlus,entry=d?.cards.find(e=>entryKey(e)===key);
    if(!entry)return;
    if(button.dataset.zonePlus){
      if(deckCardCopies(d,entry.card,zoneFor(entry))<500)changeNamedDeck(d,()=>{entry.qty++;});
    }else{
      const remove=()=>{
        changeNamedDeck(d,()=>{if(--entry.qty===0)d.cards=d.cards.filter(e=>e!==entry);});
        if(entry.qty===0&&view==='explore')$('#tracker-heading')?.focus({preventScroll:true});
      };
      if(!confirmCommanderRemoval(d,entry,remove))remove();
    }
    return;
  }
  const action=button.dataset.action;
  if(action==='optimize-basic-lands' && view==='deck' && deckTab==='stats' && current()){optimizeBasicLands(current());return;}
  if(action==='bracket-guidance'){e.preventDefault();deckTab='checks';render();const section=$('#bracket-discussion');section?.scrollIntoView({block:'start'});section?.focus({preventScroll:true});return;}
  if(action==='retry-combos'){
    const d=current();
    if(comboChecks.get(d)?.canRetry){comboChecks.delete(d);render();$('#combo-heading')?.focus({preventScroll:true});}
    return;
  }
  if(action==='clear-deck-filters'){editorOptions.search='';render();}
  if(action==='toggle-tracker'){tracker.visible=!tracker.visible;saveTracker();render();$('#toggle-tracker')?.focus();}
  if(action==='jump-deck'){$('.deck-panel')?.scrollIntoView({behavior:'auto'});$('#tracker-heading')?.focus();}
  if(action==='new') deckForm();
  if(action==='edit'&&current()) openDeck(current().id);
  if(action==='rename') deckForm(current());
  if(action==='settings')settings();
  if(action==='settings-back'){view=settingsReturn;render();document.querySelector('[data-action="settings"]')?.focus({preventScroll:true});globalThis.scrollTo?.(0,settingsScroll);}
  if(action==='reset'){clearSearch();render();$('#raw')?.focus();}
  if(action==='retry'){$('#search-submit')?.focus();search(false,true);}
  if(action==='restore-search')await restoreSearch();
  if(action==='more')search(true);
  if(action==='sample')sample();
  if(action==='import')importDialog();
  if(action==='import-new')importDialog(null);
  if(action==='export'&&current())exportDialog(current());
  if(action==='backup')saveWorkspaceCopy();
  if(action==='restore')restore();
  if(action==='refresh')refresh();
  if(action==='refresh-prices')await refreshPrices();
  if(action==='cheapest-prices')await checkCheapestPrices();
  if(action==='scan-booster-sets')await checkBoosterSets();
  if(action==='apply-cheapest')applyCheapestDialog();
  if(action==='match-owned')matchOwnedDialog();
  if(action==='add-owned')collectionLotDialog();
  if(action==='import-collection')collectionImport();
  if(action==='clear-collection')clearCollection();
  if(action==='help')showDialog(`<h2>A little guide to Arcana</h2><p>Welcome to Arcana, a place to turn card ideas into decks and keep track of the cards you own.</p><p>Start in <strong>My decks</strong>: create a deck or import a decklist, then add cards and arrange them by type or function. Statistics and Checks help you review your build.</p><p>Use <strong>Search cards</strong> to find your next card by name, rules text or function. Open a card for a closer look, choose a printing and add it to your deck.</p><p>In <strong>Collection</strong>, record the copies you own or upload a card list. A deck’s Ownership &amp; costs shows what you have and what is missing.</p><p>Make Arcana your own in <strong>Settings</strong>. Save a workspace copy there to keep your decks and collection together or take them to another device.</p>`);
});
async function api(url, options) { const r=await fetch(url,options);const data=await r.json();if(!r.ok)throw Object.assign(new Error(data.error || 'Request failed.'),{status:r.status,retryAfter:data.retryAfter});return data; }
const noCardsFound=error=>error.status===404&&/no cards|0 cards|(?:didn.t|did not) match any cards/i.test(error.message);
// Input blur may happen while the next row is receiving focus. Keep that form in place
// during its search, including when the response arrives after the next keystroke.
function renderSearchState(keepForm=false){
  if(view!=='explore'){render();return;}
  if(!keepForm){
    // Read disclosures before replacing them. Their queued toggle events may still be pending.
    searchToolsOpen=$('#search-tools')?.open ?? searchToolsOpen;
    render();return;
  }
  $('#raw').value=filters.query;refreshQueryNotes();refreshPanelSummaries();
  refreshFunctionCounts();
  refreshSearchOutput();
}
async function search(append=false,keepBroadening=false,keepForm=false,query=filters.query.trim()) {
  if(filters.error){error=filters.error;loading=false;renderSearchState(keepForm);return;}
  if(!query&&(!append||!resultContext))return;
  if(!append && (!keepBroadening || (broadening && query!==broadening.query)))broadening=null;
  if(append && visibleLimit < results.length){visibleLimit+=24;renderSearchState(keepForm);return;}
  const context=append&&resultContext ? resultContext : {query,order};
  const id=++requestId;loading=true;error='';if(!append){page=1;results=[];visibleLimit=24;}else{visibleLimit+=24;}const requestedPage=append?page+1:1;renderSearchState(keepForm);
  try {const data=await api('/api/search?'+new URLSearchParams({q:effectiveSearchQuery(context.query),page:requestedPage,...SEARCH_SORTS[context.order].params}));if(id!==requestId)return;results=append?[...results,...data.data]:data.data;resultContext=context;total=data.total_cards;more=data.has_more;page=requestedPage;}
  catch(e){if(id!==requestId)return;error=noCardsFound(e)?'No cards matched these filters. A custom tag may be unsupported. Remove a tag, switch to Match any, or broaden your Oracle text.':e.message;more=false;}
  finally{if(id===requestId){loading=false;searched=true;renderSearchState(keepForm);}}
}
function findCard(id) {
  const recommendation = view === 'deck' && deckTab === 'recommendations'
    ? liveRecommendation?.result?.recommendations.find(({ card }) => card?.id === id)?.card : null;
  return recommendation || results.find(c=>c.id===id) || current()?.cards.find(e=>e.card.id===id)?.card;
}
function addLabel(c) {
  const d=current(), qty=deckCardCopies(d,c,'main');
  return d?`Add ${c.name} to ${d.name} · Main deck (${qty} currently in Main deck)`:`Add ${c.name} to a chosen deck`;
}
function addCard(id,zone='main') {
  const card=findCard(id);
  if(card)deckCardDialog(card,{deck:current(),zone});
}
function chooseDestination(id,zone='main') {
  const card=findCard(id);
  if(card)deckCardDialog(card,{zone});
}
function closeDialog() {$('#dialog').close();}
function showDialog(html,dialog=$('#dialog')) {
  dialog.onclose=null;
  dialog.innerHTML=`<button class="dialog-close icon-button" aria-label="Close dialog">${icon('close')}</button>${html}`;
  dialog.scrollTop=0;
  dialog.setAttribute('aria-label',dialog.querySelector('h2')?.textContent || 'Card details');
  if(!dialog.open)dialog.showModal();
  else dialog.querySelector('.dialog-close').focus();
  dialog.querySelector('.dialog-close').onclick=()=>dialog.close();
}
function optimizeBasicLands(deck) {
  const context = basicLandContext(deck);
  const { landCount, nonbasic, protectedBasics, basics } = context;
  const before = JSON.stringify(deck);
  const saved = knownStoredWorkspace;
  showDialog(`<h2>Optimize basic lands</h2><p class="basic-land-scope">${esc(deck.name)} · Main deck</p>
    <div class="stat-pair"><span>Current lands</span><b>${landCount}</b></div>
    <div class="stat-pair"><span>Nonbasic lands</span><b>${nonbasic}</b></div>
    <form id="basic-land-form">
      <label>Target total lands<input id="basic-land-target" type="number" min="0" step="1" required value="${landCount}"></label>
      <div id="basic-land-slots" class="stat-pair"><span>Basic-land slots</span><b>${landCount - nonbasic}</b></div>
      ${protectedBasics ? `<p>Kept special basics use ${protectedBasics} ${protectedBasics === 1 ? 'slot' : 'slots'}.</p>` : ''}
    </form>
    <div id="basic-land-mix" role="region" aria-label="Basic-land quantities" tabindex="-1"></div>
    <p id="basic-land-status" role="status"></p><p id="basic-land-error" role="alert"></p>
    <div class="settings-actions"><button class="secondary" id="basic-land-cancel">Cancel</button><button type="submit" form="basic-land-form" class="primary" id="basic-land-action">Preview changes</button></div>`);

  const dialog = $('#dialog'), form = $('#basic-land-form'), target = $('#basic-land-target');
  const table = $('#basic-land-mix'), status = $('#basic-land-status'), error = $('#basic-land-error'), action = $('#basic-land-action');
  let revision = 0, pending, staged;
  const isOpen = () => dialog.open && form.isConnected;
  const checkCurrent = () => {
    if (view !== 'deck' || deckTab !== 'stats' || current() !== deck || JSON.stringify(deck) !== before) {
      throw Error('The deck changed. Close this dialog and preview the current deck again.');
    }
    if (storedWorkspaceValue() !== saved) throw Error('The saved workspace changed. Reload Arcana and review the deck again.');
  };
  function showMix(rows) {
    const values = new Map([...basics].map(([name, qty]) => [name, { current: qty, proposed: qty, delta: 0 }]));
    for (const row of rows ?? []) if (row.current || row.proposed) values.set(row.name, row);
    table.innerHTML = values.size ? `<table class="basic-land-table"><thead><tr><th scope="col">Basic land</th>${rows ? '<th scope="col" aria-label="Current quantity">From</th><th scope="col" aria-label="Proposed quantity">To</th><th scope="col" aria-label="Copies to add or remove">+/−</th>' : '<th scope="col">Current</th>'}</tr></thead>
      <tbody>${[...values].map(([name, { current, proposed, delta }]) => `<tr><th scope="row">${esc(name)}</th><td>${current}</td>${rows ? `<td>${proposed}</td><td data-change="${Math.sign(delta)}">${delta > 0 ? '+' : ''}${delta || '—'}</td>` : ''}</tr>`).join('')}</tbody></table>` : '<p>No basic lands in the Main deck.</p>';
  }
  function setReview(next) {
    staged = next;
    action.type = staged ? 'button' : 'submit';
    action.textContent = staged ? 'Apply changes' : 'Preview changes';
  }
  showMix();
  dialog.onclose = () => $('#optimize-basic-lands')?.focus({ preventScroll: true });
  $('#basic-land-cancel').onclick = () => closeDialog();
  target.oninput = () => {
    revision++;
    setReview(null);
    action.removeAttribute('aria-disabled');
    status.textContent = error.textContent = '';
    $('#basic-land-slots b').textContent = Number.isSafeInteger(target.valueAsNumber) && target.valueAsNumber >= nonbasic ? target.valueAsNumber - nonbasic : '—';
    showMix();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (staged || pending === revision || !isOpen()) return;
    const request = pending = ++revision;
    const isCurrent = () => isOpen() && request === revision;
    status.textContent = error.textContent = '';
    showMix();
    try {
      checkCurrent();
      const rows = basicLandPlan(context, target.valueAsNumber);
      const names = missingBasicPrintings(deck, rows);
      if (names.length) {
        action.setAttribute('aria-disabled', 'true');
        status.textContent = 'Looking up basic-land printings…';
      }
      const printings = names.length ? (await fetchCollection(names, 'names', isCurrent)).cards : [];
      if (!isCurrent()) return;
      checkCurrent();
      if (rows.some(row => row.delta)) setReview(stageBasicLands(deck, rows, printings));
      showMix(rows);
      status.textContent = staged ? '' : 'The current basic-land mix already matches this proposal.';
      if (staged) table.focus();
    } catch (problem) {
      if (isCurrent()) { status.textContent = ''; error.textContent = problem.message; }
    } finally {
      if (isCurrent()) action.removeAttribute('aria-disabled');
      if (pending === request) pending = undefined;
    }
  };
  action.onclick = () => {
    if (!staged || !isOpen()) return;
    try {
      checkCurrent();
      commitDeckSnapshot(deck, staged);
      closeDialog();
      render();
      $('#optimize-basic-lands')?.focus({ preventScroll: true });
      toast('Basic-land changes saved.');
    } catch (problem) { error.textContent = problem.message; }
  };
  target.focus();
}
function onBackdrop(e) {
  if(e.target!==e.currentTarget)return false;
  const r=e.target.getBoundingClientRect();
  return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;
}
for (const id of ['#dialog','#related-dialog','#tag-search-confirmation']) {
  const dialog=$(id);
  let backdropPress=false;
  dialog.addEventListener('pointerdown',e=>{backdropPress=e.isPrimary&&e.button===0&&onBackdrop(e);});
  dialog.addEventListener('pointercancel',()=>{backdropPress=false;});
  dialog.addEventListener('click',e=>{
    if(backdropPress&&e.detail>0&&onBackdrop(e))dialog.close();
    backdropPress=false;
  });
}
function deckForm(deck,after) {
  if(!deck&&decks.length>=200){toast('Maximum 200 decks per workspace.');return;}
  let commander=null;
  showDialog(`<h2>${deck?'Rename / format':'Create a deck'}</h2><p>You can change the format later and build an incomplete deck.</p><form id="deck-form"><label>Deck name<input name="name" required maxlength="100" value="${esc(deck?.name||'')}" placeholder="e.g. The garden grows"></label><label>Format<select name="format" id="deck-format">${FORMATS.map(f=>`<option ${f===(deck?.format||'commander')?'selected':''}>${f}</option>`).join('')}</select></label>${!deck?`<fieldset id="commander-choice"><legend>Commander (optional)</legend>
    <label>Search commander names<input id="commander-name" role="combobox" aria-autocomplete="list" aria-controls="commander-matches" aria-expanded="false" autocomplete="off" placeholder="e.g. Tatyova" maxlength="200"></label>
    <div id="commander-matches" role="listbox" aria-label="Commander suggestions" hidden></div>
    <p id="commander-status" role="status"></p>
    <div class="commander-actions"><span class="hint">You can add pairings later.</span><button type="button" class="text-button" id="choose-commander-later">Choose later</button></div>
  </fieldset>`:''}<p id="deck-form-error" role="alert"></p><button class="primary" type="submit">${deck?'Save changes':'Create deck'}</button></form>`);
  if(!deck){
    const dialog=$('#dialog'),field=$('#commander-choice'),input=$('#commander-name');
    const matches=$('#commander-matches'),status=$('#commander-status');
    let revision=0,timer,choices=[],activeOption=-1;
    const option=index=>matches.querySelector('#commander-option-'+index);
    const setExpanded=expanded=>{
      matches.hidden=!expanded;
      input.setAttribute('aria-expanded',String(expanded));
      if(!expanded){
        option(activeOption)?.setAttribute('aria-selected','false');
        input.removeAttribute('aria-activedescendant');
        activeOption=-1;
      }
    };
    const resetSuggestions=()=>{
      revision++;
      clearTimeout(timer);
      setExpanded(false);
      choices=[];
      matches.innerHTML='';
      status.textContent='';
    };
    const choose=card=>{
      resetSuggestions();
      commander=card;
      input.value=card?.name??'';
      if(card)status.textContent='Commander selected.';
    };
    $('#deck-format').onchange=e=>{
      field.hidden=e.target.value!=='commander';
      if(field.hidden)choose(null);
    };
    input.oninput=e=>{
      resetSuggestions();
      commander=null;
      const value=input.value.trim();
      if(e.isComposing||!value)return;
      if(value.length<2){status.textContent='Type at least two characters.';return;}
      const version=revision;
      const current=()=>version===revision&&input.isConnected&&dialog.open;
      status.textContent='Searching…';
      timer=setTimeout(async()=>{
        if(!current())return;
        try{
          const literal=value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\//g,'\\/');
          const q='game:paper is:commander f:commander name:/'+literal+'/';
          const data=await api('/api/search?'+new URLSearchParams({q,order:'name'}));
          if(!current())return;
          choices=data.data.slice(0,8);
          matches.innerHTML=choices.map((card,i)=>`<button type="button" role="option" tabindex="-1" id="commander-option-${i}" data-commander-option="${i}" aria-selected="false">${esc(card.name)}</button>`).join('');
          setExpanded(choices.length>0&&document.activeElement===input);
          status.textContent=choices.length?'':'No commanders match that name.';
        }catch(error){
          if(current())status.textContent=noCardsFound(error)?'No commanders match that name.':'Could not search commanders. Edit the name to try again.';
        }
      },250);
    };
    input.onfocus=()=>{if(choices.length)setExpanded(true);};
    input.onblur=e=>{if(!matches.contains(e.relatedTarget))setExpanded(false);};
    matches.onclick=e=>{
      const button=e.target.closest('[data-commander-option]');
      if(button){choose(choices[Number(button.dataset.commanderOption)]);input.focus();}
    };
    input.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'&&!matches.hidden){e.preventDefault();e.stopPropagation();setExpanded(false);}
      if(e.key==='Enter'){
        e.preventDefault();
        if(activeOption>=0)choose(choices[activeOption]);
      }
      if((e.key==='ArrowDown'||e.key==='ArrowUp')&&choices.length){
        e.preventDefault();
        option(activeOption)?.setAttribute('aria-selected','false');
        const step=e.key==='ArrowDown'?1:-1;
        activeOption=activeOption<0?(step===1?0:choices.length-1):(activeOption+step+choices.length)%choices.length;
        setExpanded(true);
        const active=option(activeOption);
        active.setAttribute('aria-selected','true');
        input.setAttribute('aria-activedescendant',active.id);
        active.scrollIntoView({block:'nearest'});
      }
    };
    $('#choose-commander-later').onclick=()=>{choose(null);$('#deck-form button[type=submit]').focus();};
  }
  $('#deck-form').onsubmit=e=>{e.preventDefault();const data=new FormData(e.target),name=String(data.get('name')).trim(),format=String(data.get('format'));if(!name||!FORMATS.includes(format))return;
    try{
    if(deck){if(!decks.includes(deck))return;deck.name=name;deck.format=format;deck.updated=new Date().toISOString();save();$('#dialog').close();render();}
    else{const d=blankDeck(name,format);if(format==='commander'&&commander)addDeckCopies(d,commander,1,'command');commitNewDeck(d);$('#dialog').close();openDeck(d.id);}
    after?.(deck || decks.at(-1));
    }catch(error){$('#deck-form-error').textContent=error.message;}
  };
}
function backupStatus() {
  if(requestedExportSnapshot===null)return 'No workspace file requested this session.';
  return JSON.stringify({decks,collection})===requestedExportSnapshot
    ? 'No further workspace changes since the last file request ('+requestedExportAt+').'
    : 'Workspace changed since the last file request ('+requestedExportAt+'). Save another copy to include these edits.';
}
function updateBackupStatus() {
  const status=$('#backup-status');if(status)status.textContent=backupStatus();
  const error=$('#backup-download-error');if(error)error.textContent=downloadError;
}
function settings() {
  if(view!=='settings'){settingsReturn=view;settingsScroll=globalThis.scrollY||0;}
  view='settings';render();globalThis.scrollTo?.(0,0);$('#settings-title').focus();
}
function settingsPage() {
  const destination=settingsReturn==='deck' ? current()?.name||'My decks' : ({decks:'My decks',explore:'Search cards',collection:'Collection'})[settingsReturn]||'My decks';
  return `<div class="settings-page"><button class="text-button settings-back" data-action="settings-back">Back to ${esc(destination)}</button><header class="page-heading"><h1 id="settings-title" tabindex="-1">Settings</h1></header><section aria-labelledby="appearance-title"><h2 id="appearance-title">Appearance</h2><div class="appearance-controls"><label class="theme-setting">Appearance<select id="theme">${[['light','Light'],['dark','Dark']].map(([v,l])=>`<option value="${v}" ${appearance()===v?'selected':''}>${l}</option>`).join('')}</select></label><label class="theme-setting">Palette<select id="palette">${PALETTES.map(([v,l])=>`<option value="${v}" ${palettes[appearance()]===v?'selected':''}>${l}</option>`).join('')}</select></label></div></section><section class="workspace-files"><h2>Portable workspace files</h2><p>Local autosave keeps decks, collection and planning settings on this address and device. It does not update downloaded files.</p><p id="backup-status" role="status"></p><p id="backup-download-error" role="alert"></p><p>Check the saved file before moving or replacing your workspace. If you cancel or cannot find it, request another copy.</p><div class="settings-actions"><button class="secondary" id="settings-backup">${icon('download',16)} Save workspace copy</button><button class="secondary" id="settings-restore">${icon('upload',16)} Open workspace file…</button></div><details class="backup-help"><summary>Move files and recover decks</summary><p>Save a complete JSON copy, then move it to your other device and use Open workspace file. Opening adds independent deck copies. A complete version 2 file also lets you explicitly keep or replace the current collection; collections are never silently combined.</p><p>An older file restores only deck snapshots and leaves the current collection unchanged. If saving fails, keep this page open and save a workspace copy before leaving.</p><p>Once Arcana is running, editing stored cards and opening or saving JSON work offline. Search, text imports, printing lookups, uncached images, legality and price refresh need internet. No account or cloud sync is used; external file-sync conflicts remain yours to resolve.</p></details></section></div>`;
}
function syncAppearanceControls() {
  $('#theme').value=appearance();$('#palette').value=palettes[appearance()];
}
function bindSettings() {
  updateBackupStatus();
  $('#palette').onchange=e=>{
    if(!validPalette(e.target.value))return;
    palettes[appearance()]=e.target.value;applyTheme();
    try{localStorage.setItem('arcana.palettes.v2',JSON.stringify(palettes));}catch{toast('Palette changed for this session. Browser storage is unavailable.');}
  };
  $('#theme').onchange=e=>{
    if(!['light','dark'].includes(e.target.value))return;
    theme=e.target.value;applyTheme();syncAppearanceControls();
    try{localStorage.setItem('arcana.theme.v1',theme);}catch{toast('Appearance changed for this session. Browser storage is unavailable.');}
  };
  $('#settings-backup').onclick=()=>saveWorkspaceCopy();
  $('#settings-restore').onclick=restore;
}
const printingControls=`<div class="printing-fields"><div><span class="printing-field-label" id="printing-label">Set / printing</span>
  <button type="button" id="printing-selection" popovertarget="view-printing" aria-labelledby="printing-label printing-selection"></button>
  <div id="view-printing" class="printing-picker" popover><div id="printing-choices" role="group" aria-label="Available printings"></div>
  <p id="printing-status" role="status"></p><button type="button" id="load-printings" hidden>Load more printings</button></div></div>
  <div><label for="printing-language">Language</label><select id="printing-language"></select></div></div>`;

const printingSet = card => String(card.set || '').toLowerCase();
const printingGroupKey = card => card.set && card.collector_number ? JSON.stringify([printingSet(card),String(card.collector_number)]) : card.id;
function printingLanguage(card) { return typeof card.lang==='string' ? card.lang.trim().toLowerCase() : ''; }
const languageNames = new Intl.DisplayNames('en',{type:'language',fallback:'none'});
function printingLanguageName(code) {
  if (!code) return 'Unknown';
  const known = {zhs:'Chinese (Simplified)',zht:'Chinese (Traditional)',ph:'Phyrexian',qya:'Quenya'};
  return known[code] || (/^[a-z]{2,3}$/.test(code) && languageNames.of(code)) || code.toUpperCase();
}
let printingSetIcons;
function loadPrintingSetIcons() {
  return printingSetIcons ??= api('/api/collection-sets').then(sets=>new Map(sets.flatMap(set=>{
    const url = safeUrl(set.icon_svg_uri,true);
    return url ? [[set.code,url]] : [];
  }))).catch(()=>{printingSetIcons=undefined;return new Map();});
}
function setSymbol(card) {
  const code = printingSet(card);
  return `<span class="set-symbol" aria-hidden="true"${code?` data-set-symbol="${esc(code)}"`:''}></span>`;
}
function mountSetSymbols(root) {
  let icons;
  function paint() {
    if (!icons || !root.isConnected) return;
    for (const symbol of root.querySelectorAll('[data-set-symbol]:empty')) {
      const url = icons.get(symbol.dataset.setSymbol);
      if (url) symbol.innerHTML = `<img src="${esc(url)}" alt="" loading="lazy">`;
    }
  }
  root.addEventListener('error',event=>{if(event.target.parentElement?.dataset.setSymbol) event.target.hidden=true;},true);
  loadPrintingSetIcons().then(available=>{icons=available;paint();});
  return paint;
}

function mountPrintings(state, onSelect) {
  const picker=$('#view-printing'), trigger=$('#printing-selection'), choices=$('#printing-choices');
  const language=$('#printing-language'), status=$('#printing-status'), moreButton=$('#load-printings');
  const oracleId=state.source.oracle_id, owned=new Set(collection.map(lot=>lot.card.id));
  const live=()=>picker.isConnected && $('#dialog').open!==false;
  let groups, selected, paintSymbols, loadingPrintings=false;
  function row(card,lang) {
    return `${setSymbol(card)}<span class="printing-name">${esc(card.set_name || card.set || 'Unknown set')} · #${esc(card.collector_number || '?')}</span>${lang && owned.has(lang.id)?'<span class="printing-owned">Owned</span>':''}`;
  }
  function renderOptions() {
    const focused = document.activeElement?.dataset?.printingChoice, scroll = picker.scrollTop;
    const editions = new Map();
    for (const card of state.printings) {
      const key = printingGroupKey(card);
      if (!editions.has(key)) editions.set(key,[]);
      editions.get(key).push(card);
    }
    groups = [...editions.values()];
    selected = groups.find(group=>group.some(card=>card.id===state.card.id));
    const active = selected.find(card=>card.id===state.card.id);
    const code = printingLanguage(active);
    trigger.innerHTML = `${row(active,active)}${icon('down',16)}`;
    choices.innerHTML = groups.map((group,index)=>{
      const exact = group===selected ? active : group.find(card=>printingLanguage(card)===code);
      return `<button type="button" data-printing-choice="${index}"${group===selected?' aria-current="true"':''}>${row(group[0],exact)}</button>`;
    }).join('');
    const languages = new Map(selected.map(card=>[printingLanguage(card),card]));
    languages.set(code,active);
    language.innerHTML = [...languages].map(([value,card])=>`<option value="${esc(card.id)}">${esc(printingLanguageName(value))}</option>`).join('');
    language.value = active.id;
    if (focused!==undefined) choices.querySelector(`[data-printing-choice="${focused}"]`)?.focus({preventScroll:true});
    picker.scrollTop = scroll;
    paintSymbols?.();
  }
  function choose(card) {
    if (state.card.id!==card.id) state.card=card;
    renderOptions();
    onSelect();
  }
  choices.onclick=event=>{
    const option=event.target.closest('[data-printing-choice]');
    if (!option) return;
    const group=groups[Number(option.dataset.printingChoice)];
    const code=printingLanguage(selected.find(card=>card.id===state.card.id));
    choose(group===selected ? state.card : group.find(card=>printingLanguage(card)===code) || group.find(card=>printingLanguage(card)==='en') || group[0]);
    picker.hidePopover();
    trigger.focus({preventScroll:true});
  };
  choices.onkeydown=event=>{
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    const index=Number(event.target.dataset.printingChoice);
    if (!Number.isInteger(index)) return;
    event.preventDefault();
    if((event.key==='End' || event.key==='ArrowDown' && index===groups.length-1) && !moreButton.hidden){moreButton.focus();return;}
    const next=event.key==='Home'?0:event.key==='End'?groups.length-1:Math.max(0,Math.min(groups.length-1,index+(event.key==='ArrowDown'?1:-1)));
    choices.querySelector(`[data-printing-choice="${next}"]`)?.focus();
  };
  moreButton.onkeydown=event=>{
    if(event.key!=='ArrowUp' && event.key!=='Home')return;
    event.preventDefault();
    choices.querySelector(`[data-printing-choice="${event.key==='Home'?0:groups.length-1}"]`)?.focus();
  };
  language.onchange=()=>choose(selected.find(card=>card.id===language.value)||state.card);
  moreButton.onclick=async()=>{
    if(!oracleId || loadingPrintings || (state.page&&!state.more))return;
    const previousCount=groups.length;
    loadingPrintings=true;moreButton.setAttribute('aria-disabled','true');status.textContent='Loading printings…';
    try{
      const page=state.page+1,data=await api('/api/printings?'+new URLSearchParams({oracle:oracleId,page,multilingual:'1'}));
      if(!live())return;
      if(!Array.isArray(data.data)||!data.data.length)throw Error('No printings were returned.');
      const cards=data.data.map(card=>validatePrinting(state.source,card));
      state.printings=[...new Map([...state.printings,...cards].map(card=>[card.id,card])).values()];
      state.page=page;state.more=Boolean(data.has_more);
      renderOptions();
      onSelect();
      status.textContent='';
      if(document.activeElement===moreButton && picker.matches(':popover-open')) {
        choices.querySelector(`[data-printing-choice="${Math.min(previousCount,groups.length-1)}"]`)?.focus();
      }
      moreButton.hidden=!state.more;moreButton.textContent='Load more printings';
    }catch(error){
      if(live()){status.textContent=error.message;moreButton.hidden=false;moreButton.textContent='Retry loading printings';}
    }finally{loadingPrintings=false;moreButton.removeAttribute('aria-disabled');}
  };
  renderOptions();
  moreButton.hidden=!state.more;
  if(!oracleId)status.textContent='Other printings are unavailable for this stored card. Find it again in search.';
  if(!state.page && oracleId)moreButton.onclick();
  paintSymbols=mountSetSymbols($('.printing-fields'));
}

function printingState(card) {return {source:card,card,printings:[card],page:0,more:false};}

function cardSourceTags(card) {
  const tags=functionMemberships(card);
  return `<details class="detail-tags" id="detail-tags">
    <summary>Scryfall tags${tags.length?` · ${tags.length}`:''}</summary>
    <p>Direct Oracle tags from the ${esc(TAG_CATALOG.updated.slice(0,10))} snapshot.</p>
    ${tags.length?`<ul class="filter-chips" role="list">${tags.map(({id})=>`<li><button type="button" class="secondary" data-detail-tag="${esc(id)}" aria-label="Search cards tagged ${esc(tagName(id))}">${esc(tagName(id))}</button></li>`).join('')}</ul>`
      :`<p>${card.oracle_id?'No direct tags recorded for this card in the snapshot.':'The saved card has no Oracle ID. Find it in Search cards to check for tags.'}</p>`}
  </details>`;
}

function searchFromCardTag(trigger) {
  const id=trigger.dataset.detailTag;
  const start=()=>{
    $('#dialog').onclose=null;
    closeDialog();
    const related=$('#related-dialog');
    if(related.open)related.close();
    resetExplore({keepTracker:true});
    view='explore';
    filters=parseQuery('otag:'+id);
    render();
    globalThis.scrollTo?.(0,0);
    $('#raw').focus();
    search(false,false,true);
  };
  const draft=view==='explore'?($('#raw')?.value ?? filters.query):filters.query;
  if(!draft.trim()&&!tagSearch.trim()&&!loading&&!searched&&!resultContext){start();return;}

  const dialog=$('#tag-search-confirmation');
  showDialog(`<h2>Replace your current search?</h2><p id="tag-search-warning">Searching for <strong>${esc(tagName(id))}</strong> will clear your current query, filters and results.</p>
    <div class="settings-actions"><button type="button" class="secondary" id="cancel-tag-search" autofocus>Cancel</button><button type="button" class="primary" id="confirm-tag-search">Search by tag</button></div>`,dialog);
  $('#cancel-tag-search').onclick=()=>dialog.close();
  $('#confirm-tag-search').onclick=()=>{dialog.close();start();};
  dialog.onclose=()=>{
    if(!dialog.open && $('#dialog').open)trigger.focus({preventScroll:true});
  };
}

function showCardDetails(state, focus) {
  showDialog(`${state.relatedExample?'<button type="button" class="text-button detail-back" id="detail-back-related">Back to Related functions</button>':''}<div class="card-detail"><div id="detail-images" class="detail-images"></div>
    <div class="detail-information"><div id="detail-facts"></div>
      <section class="printing-browser" aria-label="Card printings"><h3>Sets and printings</h3>${printingControls}<p id="detail-scryfall"></p></section>
      <section class="detail-deck-context" aria-label="Collection and deck"><h3>Collection</h3><p id="detail-ownership"></p>
        <button class="secondary" id="detail-add-owned">Add this card to collection</button>
        <h3>Deck</h3><button class="primary" id="detail-add">Add card to deck</button></section>
      ${cardSourceTags(state.source)}
    </div></div>`);
  function renderCard() {
    const c=state.card;
    const artwork=card=>(card.image_uris?[{name:card.name,image:card.image_uris.normal}]:card.card_faces?.map(f=>({name:f.name,image:f.image_uris?.normal}))||[]).filter(f=>safeUrl(f.image,true));
    const selected=state.printings.find(card=>card.id===c.id)||c;
    const english=state.printings.find(card=>printingLanguage(card)==='en' && printingGroupKey(card)===printingGroupKey(selected));
    const original=artwork(c), englishArt=english?artwork(english):[];
    const images=englishArt.length>=original.length?englishArt:original;
    $('#detail-images').innerHTML=images.length?images.map(f=>`<img src="${esc(safeUrl(f.image,true))}" alt="${esc(f.name)}" width="488" height="680">`).join(''):'<p class="hint">Artwork unavailable for this printing.</p>';
    const date=typeof c.legalityUpdatedAt==='string' && Number.isFinite(Date.parse(c.legalityUpdatedAt))?c.legalityUpdatedAt.slice(0,10):null;
    $('#detail-facts').innerHTML=`<h2>${esc(c.name)}</h2><div class="detail-mana">${mana(c.mana_cost||c.card_faces?.map(f=>f.mana_cost||'').join(' // '))}</div>
      <p class="detail-type">${esc(c.type_line)}</p><p class="oracle-text">${esc(oracle(c))}</p>
      <dl class="card-facts">${c.power!==undefined?`<div><dt>Power / toughness</dt><dd>${esc(c.power)} / ${esc(c.toughness)}</dd></div>`:''}${c.loyalty!==undefined?`<div><dt>Loyalty</dt><dd>${esc(c.loyalty)}</dd></div>`:''}
      <div><dt>Release</dt><dd>${esc(printingLabel(c,{language:false}))}</dd></div><div><dt>Rarity</dt><dd>${esc(c.rarity||'Unavailable')}</dd></div><div><dt>Artist</dt><dd>${esc(c.artist||c.card_faces?.map(f=>f.artist).filter(Boolean).join(' / ')||'Unavailable')}</dd></div></dl>
      <section class="detail-legality" aria-label="Stored format legality"><h3>Stored format legality</h3>
      <div class="legality-badges">${FORMATS.map(f=>{
        const status=c.legalities?.[f];
        return `<span class="${status==='legal'?'is-legal':status?'':'is-unknown'}">${f}: ${esc(typeof status==='string'?status.replaceAll('_',' '):'unknown')}</span>`;
      }).join('')}</div>
      ${date?`<p class="hint">Last updated <time datetime="${esc(date)}">${esc(date)}</time></p>`:''}</section>`;
    const link=safeUrl(c.scryfall_uri);
    $('#detail-scryfall').innerHTML=link?`<a href="${esc(link)}" target="_blank" rel="noreferrer">View this printing on Scryfall</a>`:'';
    const owned=collection.reduce((qty,lot)=>qty+(lot.card.id===c.id?lot.qty:0),0);
    $('#detail-ownership').textContent=owned?`${owned} ${owned===1?'copy':'copies'} owned of this printing.`:'No copies owned of this printing.';
    $('#dialog').setAttribute('aria-label',c.name+' — Card details');
  }
  $('#detail-tags').onclick=e=>{
    const trigger=e.target.closest('[data-detail-tag]');
    if(trigger)searchFromCardTag(trigger);
  };
  $('#detail-add-owned').onclick=()=>collectionLotDialog(state.card,null,()=>showCardDetails(state,'#detail-add-owned'));
  $('#detail-add').onclick=()=>deckCardDialog(state.card,{
    deck:view==='deck'||view==='explore'?current():null,zone:state.zone,printings:state,back:()=>showCardDetails(state,'#detail-add'),
  });
  if(state.relatedExample)$('#detail-back-related').onclick=closeDialog;
  renderCard();
  mountPrintings(state,renderCard);
  if(focus)$(focus).focus();
  $('#dialog').onclose=()=>{
    if($('#dialog').open)return;
    if(state.relatedExample?.isConnected)state.relatedExample.focus({preventScroll:true});
    else if(state.origin && typeof CSS!=='undefined')document.querySelector(state.origin)?.focus({preventScroll:true});
  };
}

function inspect(id,key,trigger) {
  const row=key?current()?.cards.find(entry=>entryKey(entry)===key):null;
  const source=row?.card || findCard(id);
  if(!source)return;
  const origin=typeof CSS==='undefined'?null:trigger?.id?'#'+CSS.escape(trigger.id):row?'[data-entry="'+CSS.escape(key)+'"]':'[data-inspect="'+CSS.escape(id)+'"]';
  showCardDetails({...printingState(source),zone:row?zoneFor(row):'main',origin});
}

function deckCardDialog(card, {deck,zone='main',source,edit,back,printings}={}) {
  const state=printings?{...printings}:printingState(card);
  const suggestion=suggestedFunctions(card)[0];
  const selectedDeck=deck;
  const title=edit?'Change in-deck card details':'Add card to deck';
  if(!edit && !decks.length){
    showDialog(`<h2>${title}</h2><p>Create a destination deck for ${esc(card.name)}.</p><div class="settings-actions"><button class="primary" id="create-destination">Create deck…</button>${back?'<button class="secondary" id="deck-card-cancel">Back to card details</button>':''}</div>`);
    $('#create-destination').onclick=()=>deckForm(undefined,d=>deckCardDialog(card,{deck:d,zone,back,printings:state}));
    if(back)$('#deck-card-cancel').onclick=back;
    return;
  }
  const destinations=decks.filter(d=>d!==source?.deck);
  showDialog(`<h2>${title}</h2><p>${esc(card.name)}${edit?` · ${esc(edit.deck.name)} · ${ZONES[zone]} · ${edit.entry.qty} ${edit.entry.qty===1?'copy':'copies'}`:''}</p>
    <form id="deck-card-form">
      ${edit?'':`<label>Destination deck<select id="add-destination" required><option value="">Choose a deck…</option>${destinations.map(d=>`<option value="${esc(d.id)}" ${d===selectedDeck?'selected':''}>${esc(d.name)}</option>`).join('')}</select></label>
      <label>Destination zone<select id="add-zone">${Object.entries(ZONES).map(([id,label])=>`<option value="${id}" ${id===zone?'selected':''}>${label}</option>`).join('')}</select></label>
      <p id="add-existing" role="status"></p>`}
      <div class="deck-card-printings">${printingControls}</div>
      <div class="deck-card-printings"><label for="deck-card-finish">Finish</label><select id="deck-card-finish" required></select></div>
      <p id="deck-card-price" role="status"></p>
      ${edit?'':`<label>Primary function<input id="add-primary" maxlength="80" placeholder="e.g. Removal" value="${esc(source?.entry.tags[0]||'')}" aria-describedby="add-function-hint"></label>
      <p id="add-function-hint" class="hint">${suggestion?`Automatic primary: ${esc(suggestion)}. Enter a function to override it.`:'No automatic match for this card. Enter a primary function or leave it Unassigned.'} Existing assignments stay in place when left blank. <a href="${TAG_CATALOG.source}" target="_blank" rel="noreferrer">Scryfall function data</a>.</p>
      <label>Quantity to add<input id="add-quantity" type="number" min="1" max="500" step="1" value="1" required></label>`}
      <p id="deck-card-error" role="alert"></p><div class="settings-actions"><button class="primary">${edit?'Save printing and finish':'Add card(s) to deck'}</button>
      <button class="secondary" type="button" id="deck-card-cancel">${back?'Back to card details':'Cancel'}</button></div>
    </form>`);
  const finish=$('#deck-card-finish'), destination=()=>decks.find(d=>d.id===$('#add-destination').value);
  const showPrice=()=>{
    const currency=deckCurrency(edit?.deck || destination()),{cents}=deckPrintingPrice(state.card,finish.value,currency);
    $('#deck-card-price').textContent=cents===null?'Price unavailable for this printing and finish.':money(cents,currency)+' per copy';
  };
  const showFinishes=(preferred=finish.value)=>{
    const options=deckFinishOptions(state.card);
    finish.innerHTML=options.length?options.map(value=>`<option value="${value}">${{regular:'Nonfoil',foil:'Foil',etched:'Etched'}[value]}</option>`).join(''):'<option value="">No supported finish</option>';
    finish.value=options.includes(preferred)?preferred:options[0]||'';
    showPrice();
  };
  if(!edit){
    const showCopies=()=>{
      const d=destination();
      $('#add-existing').textContent=d?`Copies already in this deck across all zones and printings: ${deckCardCopies(d,card)}.`:'Choose a deck to see its existing copies.';
    };
    $('#add-destination').onchange=()=>{showCopies();showPrice();};
    showCopies();
  }
  $('#deck-card-cancel').onclick=back || closeDialog;
  finish.onchange=showPrice;
  showFinishes(edit?.entry.finish ?? source?.entry.finish);
  mountPrintings(state,()=>showFinishes());
  $('#deck-card-form').onsubmit=e=>{
    e.preventDefault();
    try{
      const d=edit?.deck || destination();
      if(!d)throw Error('Choose an available destination deck.');
      if(!finish.value)throw Error('Choose an available finish.');
      if(edit && (!d.cards.includes(edit.entry)||entryKey(edit.entry)!==edit.key))throw Error('This entry changed. Reopen it from the deck.');
      if(source && (!decks.includes(source.deck)||!source.deck.cards.includes(source.entry)))throw Error('The source entry is no longer available.');
      const qty=edit?0:Number($('#add-quantity').value);
      const targetZone=edit?zone:$('#add-zone').value;
      const primary=edit?'':$('#add-primary').value;
      const selection={card:state.card,finish:finish.value,primary};
      const staged=structuredClone(d);
      const changed=edit?setEntryPrinting(staged,edit.key,state.card.id===edit.entry.card.id?edit.entry.card:state.card,finish.value)
        :source?copyEntryToDeck(source.deck,source.key,staged,qty,targetZone,selection)
        :addDeckCopies(staged,state.card,qty,targetZone,finish.value,primary);
      commitDeckSnapshot(d,staged);render();
      if(back)back();
      else {
        closeDialog();
        if(edit)focusCardEntry(d,entryKey(changed));
        if(source)focusCardEntry(source.deck,source.key);
        if(!edit&&!source&&typeof CSS!=='undefined')document.querySelector('[data-add="'+CSS.escape(card.id)+'"]')?.focus();
      }
      toast(storageError || (edit?'Printing and finish saved.':`Added ${qty} ${qty===1?'copy':'copies'} to ${d.name} · ${ZONES[targetZone]}`));
    }catch(error){$('#deck-card-error').textContent=error.message;}
  };
}

async function fetchCollection(values,key='names',isCurrent=()=>true) {const cards=[],missing=[];for(let i=0;i<values.length&&isCurrent();i+=75){const data=await api('/api/collection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({[key]:values.slice(i,i+75)})});cards.push(...data.data);missing.push(...(data.not_found||[]).map(x=>x[key==='ids'?'id':'name']));}return {cards,missing};}
async function refreshPrices(d=current()){
  if(!d)return;
  if(priceStates.get(d)?.status==='refreshing')return;
  const currency=deckCurrency(d);
  const zones=d.budgetZones??DEFAULT_BUDGET_ZONES;
  const entries=d.cards.filter(entry=>zones.includes(zoneFor(entry))).map(entry=>({entry,id:entry.card.id})),ids=[...new Set(entries.map(snapshot=>snapshot.id))];
  if(!ids.length){toast('No scoped cards to refresh.');return;}
  const state={status:'refreshing'};
  priceStates.set(d,state);render();
  try{
    const {cards,missing}=await fetchCollection(ids,'ids'),byId=new Map(cards.map(card=>[card.id,card]));
    if(missing.length||ids.some(id=>!byId.has(id)))throw Error('Some stored printings could not be refreshed.');
    if(!decks.includes(d)||deckCurrency(d)!==currency||priceStates.get(d)!==state)return;
    const updates=entries.filter(snapshot=>d.cards.includes(snapshot.entry)&&snapshot.entry.card.id===snapshot.id);
    if(updates.some(({entry,id})=>{const source=byId.get(id);return source.oracle_id&&entry.card.oracle_id&&source.oracle_id!==entry.card.oracle_id||source.layout==='reversible_card'&&entry.card.oracle_id&&source.card_faces?.some(f=>f.oracle_id&&f.oracle_id!==entry.card.oracle_id);}))throw Error('Returned price data did not match the stored rules identity. Stored prices kept.');
    const staged=structuredClone(d);
    let kept=0;
    for(const {entry,id} of updates){
      const source=byId.get(id),{field,cents}=deckPrintingPrice(entry.card,entry.finish,currency);
      if(cents!==null&&parseEuroQuote(source.prices?.[field])===null)kept++;
      staged.cards[d.cards.indexOf(entry)].card=refreshPriceQuotes(entry.card,source,currency);
    }
    if(updates.length){staged.priceUpdatedAt=new Date().toISOString();commitDeckSnapshot(d,staged);}
    priceStates.set(d,{status:'fresh',kept});render();toast(storageError?'Prices kept for this session. Export a workspace copy.':'Stored '+currencySymbol(currency)+' prices checked.');
  }catch(error){if(deckCurrency(d)!==currency||priceStates.get(d)!==state)return;priceStates.set(d,{status:'failed',error:error.message});render();}
}
function fetchPrintingPage(scope, signal) {
  return (ids, page) => api('/api/printing-scan?' + new URLSearchParams({scope, oracles:ids.join(','), page}), {signal});
}

function selectBoosterSet(code) {
  const deck = current(), state = boosterStates.get(deck), list = $('#buying-card-list');
  const set = state?.rows?.find(row => row.code === code);
  if (!set || !list) return;
  state.selected = code;
  for (const button of document.querySelectorAll('[data-buying-set]')) {
    button.setAttribute('aria-pressed', String(button.dataset.buyingSet === code));
  }
  $('#buying-set-name').textContent = set.name;
  list.innerHTML = buyingCards(set, boosterDeck(deck).names);
}

async function loadLiveRecommendations(commanders) {
  const state = { controller: new AbortController() };
  liveRecommendation = state;
  try {
    const result = await api('/api/deck-recommendations', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commanders }), signal: state.controller.signal,
    });
    if (!Array.isArray(result?.recommendations)) throw Error('Incomplete recommendation response.');
    state.result = result;
  } catch (error) {
    if (state.controller.signal.aborted) return;
    state.error = error.status === 404 ? 'Restart the Arcana server to load live recommendations.' :
      error.status === 422 ? error.message : error.retryAfter ? `Recommander is busy. Try again in ${error.retryAfter} seconds.` :
      'Live recommendations are temporarily unavailable. Try again.';
  }
  if (liveRecommendation === state && view === 'deck' && deckTab === 'recommendations') render();
}

async function checkBoosterSets() {
  const deck = current();
  if (!deck || deckTab !== 'buying') return;
  if (runningBooster) {
    runningBooster.controller.abort();
    runningBooster.status = 'cancelled';
    runningBooster = null;
    render();
    return;
  }
  const { ids, key } = boosterDeck(deck);
  if (!ids.length) return;
  const previous = boosterStates.get(deck);
  const controller = new AbortController();
  const state = { deck, key, controller, status:'loading', completed:0, selected:previous?.key === key ? previous.selected : undefined };
  runningBooster = state;
  boosterStates.set(deck, state);
  render();
  try {
    const sets = await api('/api/booster-sets', { signal:controller.signal });
    controller.signal.throwIfAborted();
    const result = await rankBoosterSets(ids, sets, fetchPrintingPage('sets', controller.signal), {
      signal:controller.signal,
      onProgress: completed => {
        state.completed = completed;
        const progress = $('#buying-progress');
        if (progress && runningBooster === state) progress.textContent = `Checked ${completed} of ${ids.length} cards…`;
      },
    });
    if (runningBooster !== state) return;
    Object.assign(state, result, {status:'done'});
  } catch (error) {
    if (runningBooster !== state) return;
    Object.assign(state, {status:'failed', error:error.message});
  }
  runningBooster = null;
  render();
}

const cheapestCards = deck => deck.cards.map(entry => entry.card).filter(card => !isBasicLand(card));
const cheapestScanKey = deck => JSON.stringify([deckCurrency(deck), [...new Set(cheapestCards(deck).map(priceIdentity).filter(Boolean))].sort()]);

async function checkCheapestPrices(d=current()) {
  if (!d) return;
  const currency=deckCurrency(d),previous=cheapestPriceStates.get(d);
  if (previous?.status==='checking') {
    previous.controller.abort();
    previous.status='cancelled';
    runningCheapest=null;
    render();
    return;
  }
  const controller=new AbortController();
  const key=cheapestScanKey(d);
  const resume=previous?.key===key && ['cancelled','failed'].includes(previous.status);
  const state={deck:d,key,currency,quotes:new Map(previous?.currency===currency?previous.quotes:[]),completed:new Set(resume?previous.completed:[]),errors:new Map(resume?previous.errors:[]),status:'checking',controller};
  cheapestPriceStates.set(d,state);
  runningCheapest=state;
  render();
  try {
    const quotes=await cheapestPrintings(cheapestCards(d),fetchPrintingPage('prices', controller.signal),currency,{state,signal:controller.signal,onProgress:progress=>{
      if(controller.signal.aborted || cheapestPriceStates.get(d)!==state)return;
      state.progress=progress;
      if(view==='deck'&&current()===d&&deckTab==='planning'){
        const status=$('#cheapest-progress');
        if(status)status.textContent=`Checked ${progress.completed} of ${progress.total} cards.${progress.page?' Checking page '+progress.page+'…':''}`;
      }
    }});
    if(controller.signal.aborted||runningCheapest!==state||!decks.includes(d)||cheapestScanKey(d)!==key)return;
    Object.assign(state,{quotes,checkedAt:new Date().toISOString(),status:state.errors.size?'failed':'done',error:state.errors.values().next().value});
  } catch(error) {
    if(controller.signal.aborted||!decks.includes(d))return;
    Object.assign(state,{status:'failed',error:error.message});
  } finally { if (runningCheapest===state) runningCheapest=null; }
  if(view==='deck'&&current()===d&&deckTab==='planning')render();
}
function applyCheapestDialog(d=current()){
  if(!d)return;
  const comparison=cheapestPriceStates.get(d),snapshot=()=>JSON.stringify({cards:d.cards,currency:deckCurrency(d),zones:d.budgetZones??DEFAULT_BUDGET_ZONES});
  let plan;
  try{plan=cheapestDeckPlan(d,comparison);}catch(error){toast(error.message);return;}
  const before=snapshot(),zones=(d.budgetZones??DEFAULT_BUDGET_ZONES).map(zone=>ZONES[zone]).join(', ')||'None';
  const summary=`${plan.changed} copies to update · ${plan.already} already use these printings · ${plan.skipped} left unchanged`;
  showDialog(`<h2>Apply cheapest printings?</h2><p>${esc(d.name)} · ${esc(zones)}</p><p>Use verified regular English paper printings in ${currencySymbol(deckCurrency(d))}. Foil, etched, basic lands and cards without a completed result stay unchanged. Collection quantities stay intact.</p><p>${summary}</p>${plan.merged?`<p>${plan.merged} converging entries will combine their function lists in deck entry order.</p>`:''}${plan.changes.length?`<details><summary>Review ${plan.changes.length} printing changes</summary><ul>${plan.changes.map(change=>`<li>${change.qty} × ${esc(change.from)} · ${ZONES[change.zone]} · ${esc(change.fromSet?.toUpperCase()||'Unknown set')} → ${esc(change.toSet?.toUpperCase()||'Unknown set')}</li>`).join('')}</ul></details>`:''}<p id="apply-cheapest-error" role="alert"></p><div class="settings-actions"><button class="secondary" id="cancel-cheapest">Keep printings</button><button class="primary" id="confirm-cheapest" ${!plan.changed?'disabled':''}>Apply ${plan.changed} copies</button></div>`);
  $('#cancel-cheapest').onclick=()=>closeDialog();
  $('#confirm-cheapest').onclick=()=>{
    try{
      if(snapshot()!==before || cheapestPriceStates.get(d)!==comparison || !decks.includes(d))throw Error('The deck or price results changed. Close this review and try again.');
      commitDeckSnapshot(d,plan.deck);
      closeDialog();render();$('[data-action="apply-cheapest"]')?.focus();toast(`Updated ${plan.changed} copies; ${plan.already+plan.skipped} left unchanged.`);
    }catch(error){$('#apply-cheapest-error').textContent=error.message;}
  };
  $('#cancel-cheapest').focus();
}
function matchOwnedDialog(d=current()){
  if(!d)return;
  let plan;
  try{plan=ownedPrintingPlan(d,collection);}catch(error){toast(error.message);return;}
  const snapshot=()=>JSON.stringify({deck:d,collection}),before=snapshot();let applied=false;
  const zones=(d.budgetZones??DEFAULT_BUDGET_ZONES).map(zone=>ZONES[zone]).join(', ')||'None';
  showDialog(`<h2>Match owned printings?</h2><p>${esc(d.name)} · ${esc(zones)}</p><p>Adopt the owned printing, finish and language for available copies. Excess copies keep their current versions. Collection stays unchanged.</p><p>${plan.changed} ${plan.changed===1?'copy':'copies'} to update · ${plan.already} already match · ${plan.unmatched} without an eligible owned copy</p>${plan.merged?'<p>Converging entries combine their function lists in deck order.</p>':''}${plan.changes.length?`<details><summary>Review ${plan.changes.length} printing ${plan.changes.length===1?'change':'changes'}</summary><ul>${plan.changes.map(change=>`<li>${change.qty} × ${esc(change.name)} · ${ZONES[change.zone]} · ${esc(change.from.set?.toUpperCase()||'Unknown set')} ${esc(change.from.collector_number||'')} / ${esc(change.fromFinish||'unspecified')} / ${esc(change.from.lang||'unknown language')} → ${esc(change.to.set?.toUpperCase()||'Unknown set')} ${esc(change.to.collector_number||'')} / ${esc(change.finish)} / ${esc(change.to.lang||'unknown language')}</li>`).join('')}</ul></details>`:''}<details><summary>How copies are matched</summary><p>Verified rules identity is required. Selected zones allocate copies in Main deck, Command zone, Sideboard, Maybeboard order, then by current printing ID. Each entry prefers its current printing and finish, then owned printing ID and regular, foil, etched finish order. Condition lots share their available quantities. Unavailable finishes and cards without identity stay unchanged. Splits retain functions; merged entries retain ordered function memberships.</p></details><p id="match-owned-error" role="alert"></p><div class="settings-actions"><button class="secondary" id="cancel-owned-match">Keep printings</button><button class="primary" id="confirm-owned-match" ${!plan.changed?'disabled':''}>Apply ${plan.changed} copies</button></div>`);
  $('#cancel-owned-match').onclick=()=>closeDialog();
  $('#confirm-owned-match').onclick=()=>{
    if(applied || !plan.changed)return;
    try{
      if(snapshot()!==before || !decks.includes(d))throw Error('The deck or Collection changed. Close this review and try again.');
      commitDeckSnapshot(d,plan.deck);applied=true;
      closeDialog();render();$('[data-action="match-owned"]')?.focus();toast(`Updated ${plan.changed} copies; ${plan.unmatched} without an eligible owned copy.`);
    }catch(error){$('#match-owned-error').textContent=error.message;}
  };
  $('#cancel-owned-match').focus();
}
async function lookupDeckImport(parsed,isCurrent) {
  const names=new Map(parsed.map(({name})=>[name.toLowerCase(),name]));
  const {cards}=await fetchCollection([...names.values()],'names',isCurrent);
  for(const card of cards)names.delete(card.name.toLowerCase());

  // Bulk lookup can omit full double-faced names or return only a face match.
  const queries=[];
  let query='';
  for(const name of names.values()){
    const term='!"'+name.replace(/["\\]/g,'\\$&')+'"';
    if(query.length+4+term.length>1500){queries.push(query);query='';}
    query=query?query+' OR '+term:term;
  }
  if(query)queries.push(query);
  for(const q of queries){
    for(let page=1;isCurrent();page++){
      const params=new URLSearchParams({q,page});
      const data=await api('/api/search?'+params).catch(error=>{
        if(page===1&&noCardsFound(error))return {data:[],has_more:false};
        throw error;
      });
      if(!Array.isArray(data.data)||typeof data.has_more!=='boolean')throw Error('Incomplete card lookup.');
      cards.push(...data.data);
      if(!data.has_more)break;
      if(page===1000)throw Error('Incomplete card lookup.');
    }
  }
  if(isCurrent())return resolveImport(parsed,cards);
}

function importDialog(target=current()){
  showDialog(`<h2>${target?'Import cards':'Import a deck'}</h2>${target?`<p>Add cards to <strong>${esc(target.name)}</strong>.</p>`:''}<form id="import-form">${!target?`<label>Deck name<input name="name" required maxlength="100"></label><label>Format<select name="format">${FORMATS.map(f=>`<option>${f}</option>`).join('')}</select></label>`:''}<label>Decklist<textarea name="list" rows="9" required placeholder="1 Sol Ring&#10;1 Command Tower&#10;10 Forest"></textarea></label><details class="import-examples"><summary>Text import format</summary><p>Use “1 Card Name” on each line, with optional Commander, Mainboard, Sideboard or Maybeboard headings. Main deck and Command zone also work.</p><p>Text imports choose printings by name. Use an Arcana JSON file to keep specified printings, functions and bracket assignments.</p></details><div id="import-error" role="alert"></div><div id="import-preview" role="status"></div><button class="primary">Review import</button></form>`);
  const dialog=$('#dialog'),form=$('#import-form'),button=form.querySelector('button');
  const errorBox=form.querySelector('#import-error'),status=form.querySelector('#import-preview');
  const isOpen=()=>form.isConnected&&dialog.open!==false;
  let review=null,revision=0,pending=false,applied=false;
  form.oninput=()=>{
    revision++;
    review=null;
    errorBox.textContent='';
    status.textContent='';
    button.textContent='Review import';
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if(pending||applied||!isOpen())return;
    pending=true;
    button.setAttribute('aria-disabled','true');
    errorBox.textContent='';
    try{
      const data=new FormData(form),name=target?.name||String(data.get('name')).trim(),format=target?.format||String(data.get('format'));
      if(!name||name.length>100||!FORMATS.includes(format))throw Error('Enter a deck name and supported format.');
      if(!review){
        const parsed=parseImport(data.get('list')),version=revision;
        const isCurrent=()=>isOpen()&&version===revision;
        status.textContent='Finding cards…';
        let result;
        try{result=await lookupDeckImport(parsed,isCurrent);}
        catch(error){
          if(isCurrent())throw Error(error.status===429
            ?'Scryfall has paused card lookups. Wait a moment and review again.'
            :'Card lookup is unavailable. Check your connection and review again.');
        }
        if(!isOpen())return;
        status.textContent='';
        if(!isCurrent())throw Error('The import changed during lookup. Review it again.');
        if(result.problems.length){
          const problems=new Map(result.problems.map(problem=>[problem.name.toLowerCase(),problem]));
          errorBox.innerHTML=`Review blocked. Check these cards, then review again.<ul>${[...problems.values()].map(({name,reason})=>`<li><strong>${esc(name)}</strong> · ${reason==='Ambiguous name'?'More than one card matches. Use its full card name.':'No exact match. Check the spelling.'}</li>`).join('')}</ul>`;
          return;
        }
        review=result.entries;
        const copies=count({cards:review});
        status.innerHTML=`<p class="check-success">${copies} ${copies===1?'copy':'copies'} ready to import into <strong>${esc(name)}</strong>.</p>`;
        return;
      }
      if(target&&!decks.includes(target))throw Error('The destination deck no longer exists.');
      if(!target&&decks.length>=200)throw Error('Maximum 200 decks per workspace.');
      const destination=target||blankDeck(name,format),staged=structuredClone(destination);
      for(const {card,qty,zone} of review)addDeckCopies(staged,card,qty,zone);
      try{if(target)commitDeckSnapshot(target,staged);else commitNewDeck(staged);}
      catch{throw Error('Could not save the import. Workspace unchanged. Free up browser storage and try importing again.');}
      applied=true;
      const copies=count({cards:review});
      dialog.close();
      openDeck(destination.id);
      toast(`${copies} ${copies===1?'copy':'copies'} imported into ${name}.`);
    }catch(error){
      if(!review)status.textContent='';
      errorBox.textContent=error.message;
    }finally{
      pending=false;
      button.removeAttribute('aria-disabled');
      button.textContent=review?'Import reviewed cards':'Review import';
    }
  };
}
function restore(){
  showDialog('<h2>Open a workspace file</h2><p>Choose an Arcana JSON file or legacy backup. Review independent deck copies and any collection replacement before saving. Older deck-only files always keep your current collection.</p><input id="backup-file" type="file" accept="application/json,.json" aria-label="Workspace JSON file"><p id="restore-error" role="alert"></p><div id="restore-preview" aria-live="polite"></div><div class="settings-actions"><button id="restore-apply" class="primary" disabled>Apply reviewed workspace</button><button id="restore-current" class="secondary">Save current workspace copy</button><button id="restore-recovery" class="secondary" hidden>Save pending import copy</button></div>');
  const input=$('#backup-file'),apply=$('#restore-apply'),preview=$('#restore-preview'),errorNode=$('#restore-error'),recovery=$('#restore-recovery');
  let staged=null,revision=0;
  $('#restore-current').onclick=()=>saveWorkspaceCopy();
  recovery.onclick=()=>{if(!staged)return;const choice=$('#restore-collection')?.value||'keep',nextCollection=choice==='replace'&&staged.collection!==null?staged.collection:collection;download('arcana-pending-import.json',JSON.stringify(workspaceFile([...decks,...staged.decks],nextCollection),null,2),'application/json');};
  input.onchange=async e=>{
    const version=++revision,file=e.target.files[0];staged=null;apply.disabled=true;recovery.hidden=true;preview.innerHTML='';errorNode.textContent='';
    if(!file)return;
    try {
      if(file.size>15_000_000)throw Error('Backup is too large (maximum 15 MB).');
      const imported=structuredClone(readWorkspaceFile(JSON.parse(await file.text())));
      if(version!==revision||input.isConnected===false||$('#dialog').open===false)return;
      if(!imported.decks.length&&imported.collection===null)throw Error('This file contains no decks. Nothing was changed.');
      if(decks.length+imported.decks.length>200)throw Error('Maximum 200 decks per workspace.');
      for(const d of imported.decks){d.id=crypto.randomUUID();for(const entry of d.cards)entry.zone=zoneFor(entry);}
      staged=imported;
      preview.innerHTML=`<h3>${imported.decks.length?`Add ${imported.decks.length} independent deck ${imported.decks.length===1?'copy':'copies'}?`:'No deck copies in this file'}</h3>${imported.decks.length?`<ul>${imported.decks.map(d=>`<li>${esc(d.name)} · ${count(d)} playing cards</li>`).join('')}</ul><p>Names may repeat. Deck copies do not merge with existing decks.</p>`:''}${imported.collection!==null?`<label>Collection action<select id="restore-collection"><option value="keep">Keep current collection (${collection.reduce((sum,lot)=>sum+lot.qty,0)} copies)</option><option value="replace">Replace with file collection (${imported.collection.reduce((sum,lot)=>sum+lot.qty,0)} copies)</option></select></label><p>The collections are not added together. Review this choice before applying.</p>`:'<p>This older deck-only file leaves your current collection unchanged.</p>'}`;
      apply.disabled=false;apply.focus();
    } catch(error){if(version===revision&&input.isConnected!==false)errorNode.textContent=error.message;}
  };
  apply.onclick=()=>{
    if(!staged||apply.disabled||input.isConnected===false||$('#dialog').open===false)return;
    try {
      const next=validateBackup([...decks,...staged.decks]),choice=$('#restore-collection')?.value||'keep',nextCollection=choice==='replace'&&staged.collection!==null?validateCollection(staged.collection):collection;
      // Persist the staged copy first: a failed write leaves the live workspace untouched.
      writeStoredWorkspace(JSON.stringify(workspaceFile(next,nextCollection)));
      const first=staged.decks[0]?.id;decks=next;collection=nextCollection;staged=null;apply.disabled=true;storageError='';if(first)active=first;updateBackupStatus();
      $('#dialog').close();render();toast('Reviewed workspace changes saved locally.');
    }catch(error){
      errorNode.textContent='Nothing added. '+error.message+' Retry, save your current workspace, or save the pending import copy.';
      recovery.hidden=false;
    }
  };
}
const hasLegalityCards = d => d.cards.some(entry=>zoneFor(entry)!=='maybeboard');
function legalityStatus(d) {
  const state=legalityStates.get(d.id);
  if(state?.status==='refreshing')return 'refreshing';
  if(state?.format!==d.format)return 'stored';
  if(state.status==='failed'){
    const ids=new Set(d.cards.filter(entry=>zoneFor(entry)!=='maybeboard').map(entry=>entry.card.id));
    if(ids.size===state.printings.size && [...ids].every(id=>state.printings.has(id)))return 'failed';
  }
  if(state.status==='fresh' && d.cards.every(entry=>
    zoneFor(entry)==='maybeboard' || state.printings.has(entry.card.id) && entry.card.legalityUpdatedAt===state.updatedAt))return 'fresh';
  return 'stored';
}
function scheduleLegality(d) {
  if(!hasLegalityCards(d) || legalityStatus(d)!=='stored')return;
  const scheduled={status:'refreshing'};
  legalityStates.set(d.id,scheduled);
  setTimeout(()=>legalityStates.get(d.id)===scheduled && refresh(d),0);
}
function refresh(d=current()) {
  if (!decks.includes(d) || !hasLegalityCards(d)) return Promise.resolve();
  const previous=legalityStates.get(d.id);
  if (previous?.promise) return previous.promise;
  const entries=d.cards.filter(e=>zoneFor(e)!=='maybeboard').map(e=>({entry:e,card:e.card})), format=d.format;
  const state={status:'refreshing',format,printings:new Set(entries.map(({card})=>card.id))};
  legalityStates.set(d.id,state);
  const renderStatus=()=>{
    if(current()===d && view==='deck' && deckTab==='checks')render();
  };
  const task=legalityQueue.then(async()=>{
    try {
      if (!decks.includes(d) || d.format!==format) return;
      const {cards}=await fetchCollection([...state.printings].sort(),'ids');
      if (!decks.includes(d) || d.format!==format) return;
      const byId=new Map(cards.filter(c=>typeof c?.id==='string').map(c=>[c.id,c]));
      const relevant=entries.filter(({entry,card})=>d.cards.includes(entry) && entry.card===card && zoneFor(entry)!=='maybeboard');
      const problems=[];
      for(const {card} of relevant){
        const c=byId.get(card.id), label=card.name;
        if(!c){problems.push(label+': this printing was not returned.');continue;}
        if((c.oracle_id && card.oracle_id && c.oracle_id!==card.oracle_id) || (c.layout==='reversible_card' && card.oracle_id && c.card_faces?.some(f=>f.oracle_id && f.oracle_id!==card.oracle_id))){problems.push(label+': returned rules identity did not match.');continue;}
        const status=c.legalities?.[format];
        if(!['legal','not_legal','banned','restricted'].includes(status) || (status==='restricted' && format!=='vintage'))problems.push(label+': '+format+' legality was unavailable.');
      }
      if(problems.length)throw Error(problems.slice(0,6).join(' ')+(problems.length>6?' Plus '+(problems.length-6)+' more.':''));
      if(!relevant.length)return;
      const legalityUpdatedAt=new Date().toISOString();
      const staged=structuredClone(d);
      for (const {entry,card} of relevant) {
        // Only patch the surviving original card; quantities, roles, zones and printing stay live.
        staged.cards[d.cards.indexOf(entry)].card={...card,legalities:byId.get(card.id).legalities,legalityUpdatedAt};
      }
      commitDeckSnapshot(d,staged,{updateTimestamp:false});
      state.status='fresh';
      state.updatedAt=legalityUpdatedAt;
      state.printings=new Set(relevant.map(({card})=>card.id));
    } catch(error) {
      if(decks.includes(d) && d.format===format){state.status='failed';state.error=error.message;}
    } finally {
      if(state.status==='refreshing')state.status='stored';
      delete state.promise;
      renderStatus();
    }
  });
  state.promise=task;legalityQueue=task.catch(()=>{});
  if(previous?.status!=='refreshing')renderStatus();
  return task;
}

async function sample(){if(decks.length>=200){toast('Maximum 200 decks per workspace.');return;}toast('Loading a small example from Scryfall…');try{const names=['Tatyova, Benthic Druid','Sol Ring','Arcane Signet','Cultivate',"Kodama's Reach",'Llanowar Elves','Rampant Growth','Growth Spiral','Beast Within','Counterspell','Eternal Witness','Command Tower','Forest','Island'];const {cards,missing}=await fetchCollection(names);if(missing.length)throw new Error('Example cards could not be loaded. Try again.');const d=blankDeck('The garden grows');for(const card of cards)addDeckCopies(d,card,card.name==='Forest'?12:card.name==='Island'?10:1,card.name==='Tatyova, Benthic Druid'?'command':'main');decks.push(d);active=d.id;save();openDeck(d.id);toast('Example loaded — an unfinished Commander deck to build on');}catch(e){toast(e.message);}}
render();
const startupLegalityDeck=decks.find(d=>d.id===tracker.id && hasLegalityCards(d)) ?? decks.find(hasLegalityCards);
if(startupLegalityDeck)scheduleLegality(startupLegalityDeck);
