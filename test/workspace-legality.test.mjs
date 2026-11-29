import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import * as core from '../public/core.js';
import { workspace, editorCard, editorDeck, formValues, chooseWorkspaceFile, startCardDrag, dropCard } from '../test-support/workspace.mjs';

test('startup refreshes the default deck from the library and preserves concurrent edits',async()=>{
  const d=editorDeck();d.cards.push({...structuredClone(d.cards[1]),zone:'sideboard'});
  const w=workspace({savedDecks:JSON.stringify([d,{...editorDeck(),id:'other'}]),initialView:null});
  assert.equal(vm.runInContext('legalityStates.size',w.context),1);
  let release;const request=new Promise(resolve=>release=resolve);const batches=[];
  w.context.fetch=async(url,opts)=>{batches.push(JSON.parse(opts.body).ids);await request;return {ok:true,json:async()=>({data:d.cards.map(e=>({...e.card,legalities:{commander:'banned'}}))})};};
  const task=w.timers.find(t=>t.ms===0).fn();
  vm.runInContext("openDeck('editor');deckTab='checks';render()",w.context);
  assert.match(w.node('#app').innerHTML,/check-summary check-info[^>]*>.*Checking card legality/);
  assert.equal(vm.runInContext('refresh()',w.context),task);
  await Promise.resolve();await Promise.resolve();
  vm.runInContext("decks[0].cards[1].qty=7;decks[0].cards[1].tags=['New role'];decks[0].cards[1].zone='command';",w.context);
  release();await task;
  assert.deepEqual(batches,[['Leader','Ramp spell']]);
  const entry=vm.runInContext('decks[0].cards[1]',w.context);
  assert.equal(entry.qty,7);assert.equal(entry.tags[0],'New role');assert.equal(entry.zone,'command');
  assert.equal(entry.card.id,'Ramp spell');assert.equal(entry.card.legalities.commander,'banned');
  vm.runInContext("view='deck';deckTab='checks';render()",w.context);
  assert.match(w.node('#app').innerHTML,/check-failure/);
  assert.match(w.node('#app').innerHTML,/Ramp spell/);
  assert.doesNotMatch(w.node('#app').innerHTML,/Checking card legality|Retry legality refresh|cache/);
  assert.equal(vm.runInContext('legalityStates.size',w.context),1);
  vm.runInContext("openDeck('other');view='explore';render();openDeck('editor');deckTab='checks';render()",w.context);
  assert.equal(vm.runInContext('legalityStates.size',w.context),1);
  assert.equal(w.timers.filter(t=>t.ms===0).length,1);
  assert.equal(batches.length,1);
  vm.runInContext("openDeck('other');deckTab='checks';render();render()",w.context);
  assert.match(w.node('#app').innerHTML,/Checking card legality/);
  assert.equal(w.timers.filter(t=>t.ms===0).length,2);
  await w.timers.at(-1).fn();
  assert.deepEqual(batches,[['Leader','Ramp spell'],['Leader','Ramp spell']]);
  vm.runInContext("deckTab='cards';render();deckTab='checks';render()",w.context);
  assert.equal(w.timers.filter(t=>t.ms===0).length,2);
});

test('failed/partial refresh retains all usable data, exposes retry and cannot claim a fresh pass',async()=>{
  for(const response of ['offline','partial','invalid']) {
    const w=workspace({savedDecks:JSON.stringify([editorDeck()])});
    w.context.fetch=async()=>{if(response==='offline')throw Error('Offline');return {ok:true,json:async()=>({data:response==='partial'?[]:[{name:'Leader',legalities:null}]})};};
    const before=vm.runInContext('JSON.stringify(decks)',w.context);
    await vm.runInContext('refresh()',w.context);
    assert.equal(vm.runInContext('JSON.stringify(decks)',w.context),before);
    assert.equal(w.writes.length,0);
    vm.runInContext("view='deck';deckTab='checks';render()",w.context);
    const html=w.node('#app').innerHTML;
    assert.match(html,/Couldn’t update card legality/);assert.match(html,/Retry legality refresh/);
    assert.doesNotMatch(html,/Supported checks passed/);
    assert.match(html,/freshness check-info/);
    vm.runInContext("deckTab='cards';render();deckTab='checks';render()",w.context);
    assert.equal(w.timers.filter(t=>t.ms===0).length,1);
    w.context.newCard=editorCard('New printing');
    vm.runInContext("deckTab='cards';addDeckCopies(decks[0],newCard,1,'main');render();deckTab='checks';render()",w.context);
    assert.match(w.node('#app').innerHTML,/Checking card legality/);
    assert.equal(w.timers.filter(t=>t.ms===0).length,2);
  }
});

test('in-flight refresh never revives removed entries or deleted decks and serializes deck requests',async()=>{
  const a=editorDeck(),b={...editorDeck(),id:'second'};
  const w=workspace({savedDecks:JSON.stringify([a,b])});
  let release;const wait=new Promise(resolve=>release=resolve);let calls=0;
  w.context.fetch=async()=>{calls++;if(calls===1)await wait;return {ok:true,json:async()=>({data:a.cards.map(e=>({...e.card,legalities:{commander:'banned'}}))})};};
  const first=vm.runInContext('refresh(decks[0])',w.context),second=vm.runInContext('refresh(decks[1])',w.context);
  await Promise.resolve();await Promise.resolve();assert.equal(calls,1);
  vm.runInContext('decks.shift()',w.context);release();await first;await second;
  assert.equal(calls,2);assert.equal(vm.runInContext('decks.length',w.context),1);
  assert.equal(vm.runInContext('decks[0].id',w.context),'second');
});

test('successful Modern checks keep their session result without age-based retries',async()=>{
  const c={...editorCard('Forest','Basic Land — Forest'),cmc:0,oracle_text:'',legalities:{modern:'legal'}};
  const d={id:'modern',name:'Modern',format:'modern',cards:[{card:c,qty:60,tags:[],zone:'main'}]};
  const w=workspace({savedDecks:JSON.stringify([d])});
  w.context.fetch=async()=>({ok:true,json:async()=>({data:[c]})});
  vm.runInContext('globalThis.Date = class extends Date { static now() { return super.now() + elapsed; } }; globalThis.elapsed = 0;',w.context);
  await w.timers.find(t=>t.ms===0).fn();
  vm.runInContext("view='deck';deckTab='checks';render()",w.context);
  assert.match(w.node('#app').innerHTML,/Supported checks passed/);
  assert.match(w.node('#app').innerHTML,/check-summary check-success/);
  assert.match(w.node('#app').innerHTML,/<h2>Deck legality checks<\/h2>/);
  assert.doesNotMatch(w.node('#app').innerHTML,/Failed checks|Data unavailable|Manual review|None found/);
  vm.runInContext("elapsed=300_001;render()",w.context);
  assert.match(w.node('#app').innerHTML,/Supported checks passed/);
  assert.match(w.node('#app').innerHTML,/check-summary check-success/);
  assert.doesNotMatch(w.node('#app').innerHTML,/stale|Retry legality refresh|cache|Legality data options/);
  assert.equal(w.timers.some(t=>t.ms===300_000),false);
});

test('legality results distinguish stored violations, missing data and unsupported Commander rules',()=>{
  const d=editorDeck();
  d.cards.push({card:{...editorCard('<Unknown>','Instant'),color_identity:['U'],legalities:{}},qty:1,tags:[],zone:'main'});
  d.cards.push({card:{...editorCard('Banned spell','Instant'),legalities:{commander:'banned'}},qty:1,tags:[],zone:'main'});
  const w=workspace({savedDecks:JSON.stringify([d])});
  const before=vm.runInContext('JSON.stringify(decks)',w.context);
  vm.runInContext("view='deck';deckTab='checks';render()",w.context);
  const html=w.node('#app').innerHTML;
  assert.match(html,/Checking card legality/);
  assert.match(html,/Failed checks · [1-9]/);
  assert.match(html,/Banned spell \(Main deck\): banned in commander according to stored card legality/);
  assert.match(html,/&lt;Unknown&gt; is outside your commander&#39;s color identity \(Leader\)/);
  assert.match(html,/Data unavailable · 1/);
  assert.match(html,/legality data unavailable/);
  assert.doesNotMatch(html,/Manual review ·/);
  assert.match(html,/On Cards, open the card options for a Sideboard entry/);
  assert.doesNotMatch(html,/id="deck-companion"/);
  assert.match(html,/<summary>About these checks<\/summary>/);
  assert.ok(html.indexOf('Failed checks')<html.indexOf('Commander bracket discussion'));
  assert.doesNotMatch(html,/check-summary check-success|None found|<Unknown>/);
  assert.equal(vm.runInContext('JSON.stringify(decks)',w.context),before);
  assert.equal(w.writes.length,0);
});

test('Commander shows only deck-specific manual review when supported checks pass',async()=>{
  const d=editorDeck();d.cards[1]={card:editorCard('Forest','Basic Land — Forest'),qty:99,tags:[],zone:'main'};
  const w=workspace({savedDecks:JSON.stringify([d])});
  w.context.fetch=async()=>({ok:true,json:async()=>({data:d.cards.map(e=>e.card)})});
  await w.timers.find(t=>t.ms===0).fn();
  vm.runInContext("view='deck';deckTab='checks';render()",w.context);
  assert.match(w.node('#app').innerHTML,/check-summary check-success/);
  assert.doesNotMatch(w.node('#app').innerHTML,/Manual review ·|Failed checks|Data unavailable/);
  assert.match(w.node('#app').innerHTML,/About these checks/);
  vm.runInContext("decks[0].cards[0].card.oracle_text='Before the game begins, choose a color.';render()",w.context);
  assert.match(w.node('#app').innerHTML,/Manual review needed/);
  assert.match(w.node('#app').innerHTML,/Manual review · 1/);
  assert.match(w.node('#app').innerHTML,/pregame choice/);
});

test('checks refresh newly added printing coverage and keep batches bounded',async()=>{
  const d=editorDeck();d.cards=Array.from({length:80},(_,i)=>({card:editorCard('Card '+i),qty:1,tags:[],zone:'main'}));
  const w=workspace({savedDecks:JSON.stringify([d])}), batches=[];
  w.context.fetch=async(url,opts)=>{const names=JSON.parse(opts.body).ids;batches.push(names);return {ok:true,json:async()=>({data:names.map(name=>editorCard(name))})};};
  await w.timers.find(t=>t.ms===0).fn();
  assert.deepEqual(batches.map(b=>b.length),[75,5]);
  assert.equal(new Set(batches.flat()).size,80);
  assert.equal(vm.runInContext("legalityStates.get(decks[0].id).status",w.context),'fresh');
  vm.runInContext("view='deck';deckTab='checks';decks[0].cards[0].qty=2;render()",w.context);
  assert.equal(w.timers.filter(t=>t.ms===0).length,1);
  vm.runInContext("decks[0].cards.push({card:decks[0].cards[0].card,qty:1,tags:[],zone:'sideboard'});render()",w.context);
  assert.equal(w.timers.filter(t=>t.ms===0).length,1);
  w.context.newCard=editorCard('New');
  vm.runInContext("deckTab='cards';addDeckCopies(decks[0],newCard,1,'main');render()",w.context);
  assert.equal(w.timers.filter(t=>t.ms===0).length,1);
  assert.equal(batches.length,2);
  assert.equal(vm.runInContext("decks[0].cards.at(-1).card.legalities.commander",w.context),'legal');
  vm.runInContext("deckTab='checks';render();render()",w.context);
  assert.equal(w.timers.filter(t=>t.ms===0).length,2);
  assert.match(w.node('#app').innerHTML,/Checking card legality/);
  await w.timers.at(-1).fn();
  assert.deepEqual(batches.slice(2).map(b=>b.length),[75,6]);
  assert.ok(batches.flat().includes('New'));
  assert.doesNotMatch(w.node('#app').innerHTML,/Checking card legality|Retry legality refresh|Data unavailable/);
});

test('an import replacing entry objects during refresh keeps newer facts without a follow-up request',async()=>{
  const d=editorDeck(),w=workspace({savedDecks:JSON.stringify([d])});
  let release;const gate=new Promise(resolve=>release=resolve);
  w.context.fetch=async()=>{await gate;return {ok:true,json:async()=>({data:d.cards.map(e=>({...e.card,legalities:{commander:'banned'}}))})};};
  const task=vm.runInContext('refresh()',w.context);
  vm.runInContext("decks[0].cards=structuredClone(decks[0].cards);decks[0].cards[0].card.legalities.commander='restricted';",w.context);
  release();await task;
  assert.equal(vm.runInContext('decks[0].cards[0].card.legalities.commander',w.context),'restricted');
  assert.equal(vm.runInContext('legalityStatus(decks[0])',w.context),'stored');
  assert.equal(w.timers.filter(t=>t.ms===0).length,1);
  assert.equal(w.writes.length,0);
});

test('manual bracket assignment is preserved by duplication and displayed separately from suggestions',()=>{
  const w=workspace({savedDecks:JSON.stringify([editorDeck()])});
  w.context.bracketReport=d=>core.bracketReport(d,core.COMMANDER_BRACKETS,Date.parse('2026-10-29T12:00:00Z'));
  vm.runInContext("view='deck';deckTab='checks';render()",w.context);
  w.node('#assigned-bracket').change({target:{value:'2'}});
  assert.equal(vm.runInContext('decks[0].bracket',w.context),2);
  assert.match(w.node('#app').innerHTML,/Player assigned:<\/strong> Bracket 2/);
  vm.runInContext("decks[0].cards[1].card.name='Farewell';decks[0].cards[1].qty=4;render();duplicateDeck(decks[0])",w.context);
  assert.equal(vm.runInContext('decks[0].bracket',w.context),2);assert.equal(vm.runInContext('decks[1].bracket',w.context),2);
  assert.match(w.node('#app').innerHTML,/Suggested Bracket 4\+/);
  assert.match(w.node('#app').innerHTML,/below this suggestion/);
  assert.doesNotThrow(()=>core.validateBackup(JSON.parse(vm.runInContext('JSON.stringify(decks)',w.context))));
  vm.runInContext("view='decks';render()",w.context);assert.match(w.node('#app').innerHTML,/Bracket 2 · Core/);assert.doesNotMatch(w.node('#app').innerHTML,/Player assigned:/);
  vm.runInContext("view='deck';render()",w.context);w.node('#assigned-bracket').change({target:{value:''}});
  assert.equal(vm.runInContext('decks[0].bracket',w.context),undefined);
});

test('stale and missing bracket data stay visibly unavailable rather than producing a suggested bracket',()=>{
  const d=editorDeck();d.cards[1].card.name='Farewell';d.bracket=2;
  const w=workspace({savedDecks:JSON.stringify([d])});
  w.context.bracketReport=d=>core.bracketReport(d,null,Date.parse('2026-10-29'));
  vm.runInContext("view='deck';deckTab='checks';render()",w.context);
  assert.match(w.node('#app').innerHTML,/Bracket data is unavailable/);
  assert.doesNotMatch(w.node('#app').innerHTML,/Suggested Bracket/);
  w.context.bracketReport=d=>core.bracketReport(d,core.COMMANDER_BRACKETS,Date.parse('2027-02-01'));
  vm.runInContext('render()',w.context);assert.match(w.node('#app').innerHTML,/Bracket data is outdated/);
  assert.match(w.node('#app').innerHTML,/Player assigned:<\/strong> Bracket 2/);
  assert.equal(vm.runInContext('decks[0].bracket',w.context),2);
});

test('bracket guidance gives one truthful update date and preserves assignments through data-quality limits',()=>{
  const d=editorDeck();d.bracket=2;d.cards[1].card.name='Farewell';
  const w=workspace({savedDecks:JSON.stringify([d])});
  w.context.bracketReport=deck=>core.bracketReport(deck,core.COMMANDER_BRACKETS,Date.parse('2026-10-29'));
  const before=vm.runInContext('JSON.stringify(decks)',w.context);
  const panel=()=>vm.runInContext('bracketPanel(decks[0])',w.context);
  const html=panel();
  assert.match(html,/Player assigned:<\/strong> Bracket 2/);
  assert.match(html,/Bracket suggestion is inconclusive/);
  assert.match(html,/2 Game Changers in deck/);
  assert.match(html,/Farewell · 2 copies · Main deck/);
  assert.match(html,/Data reviewed <time datetime="2026-10-29">2026-10-29<\/time>/);
  assert.match(html,/href="https:\/\/magic.wizards.com\/en\/formats\/commander"/);
  assert.doesNotMatch(html,/Sideboard and Maybeboard excluded|Developer-maintained|Card-legality refresh|app versions/);
  w.context.bracketReport=deck=>core.bracketReport(deck,core.COMMANDER_BRACKETS,Date.parse('2027-02-01'));
  assert.match(panel(),/Bracket data is outdated/);
  assert.match(panel(),/2 Game Changers in deck/);
  assert.doesNotMatch(panel(),/Suggested Bracket/);
  w.context.bracketReport=deck=>core.bracketReport(deck,null);
  assert.match(panel(),/Bracket data is unavailable/);assert.match(panel(),/count unavailable/);
  assert.doesNotMatch(panel(),/Data reviewed|Suggested Bracket/);
  const reportWith=cards=>core.bracketReport({...d,cards},core.COMMANDER_BRACKETS,Date.parse('2026-10-29'));
  w.context.bracketReport=()=>reportWith([{...d.cards[1],qty:1},{card:{},qty:1,zone:'main'}]);
  assert.match(panel(),/stored card data is incomplete/);assert.match(panel(),/1 known Game Changer in deck/);
  assert.doesNotMatch(panel(),/Suggested Bracket/);
  w.context.bracketReport=()=>reportWith([d.cards[0],{...d.cards[1],zone:'sideboard'}]);
  assert.match(panel(),/0 Game Changers in deck/);assert.match(panel(),/Bracket suggestion is inconclusive/);
  assert.doesNotMatch(panel(),/Farewell/);
  w.context.bracketReport=()=>reportWith([]);
  assert.match(panel(),/Add playing cards to see bracket guidance/);
  assert.equal(vm.runInContext('JSON.stringify(decks)',w.context),before);assert.equal(w.writes.length,0);
});

test('combo checks ignore stale playing-deck results and keep assignments and storage untouched',async()=>{
  const d=editorDeck();d.bracket=5;
  d.cards[0].card.oracle_id='12345678-0000-0000-0000-00000000000a';
  d.cards[1].card.oracle_id='12345678-0000-0000-0000-00000000000b';
  d.cards.push({...d.cards[1],qty:14,zone:'sideboard'});
  const w=workspace({savedDecks:JSON.stringify([d])});
  const now=Date.parse('2026-11-29');
  w.context.bracketReport=(deck,snapshot,time,combos)=>core.bracketReport(deck,snapshot,now,combos);
  let send;
  w.context.fetch=(url,options)=>{
    assert.equal(url,'/api/commander-combos');
    assert.deepEqual(JSON.parse(options.body),{cards:[[d.cards[0].card.oracle_id,1,1],[d.cards[1].card.oracle_id,2,0]]});
    return new Promise(resolve=>{send=resolve;});
  };
  const pending=vm.runInContext("view='deck';deckTab='checks';checkCombos(decks[0])",w.context);
  assert.match(w.node('#app').innerHTML,/Checking for known infinite combos/);
  vm.runInContext("decks[0].cards[1].zone='maybeboard';render()",w.context);
  send({ok:true,json:async()=>({timestamp:new Date(now).toISOString(),total:0,matches:[],early:false,uncertain:false})});
  await pending;
  assert.doesNotMatch(w.node('#app').innerHTML,/No known infinite combo matches|Suggested Bracket/);
  assert.match(w.node('#app').innerHTML,/Bracket 5 · cEDH/);
  assert.equal(w.writes.length,0);
});

test('Maybeboard-only decks do not request legality and Maybeboard failures cannot poison active-deck refresh', async () => {
  const d=editorDeck();d.cards=d.cards.map(e=>({...e,zone:'maybeboard'}));
  const w=workspace({savedDecks:JSON.stringify([d])});assert.equal(w.timers.length,0);
  const active=editorDeck();active.cards.push({...structuredClone(active.cards[1]),zone:'maybeboard',card:{...structuredClone(active.cards[1].card),id:'maybe',oracle_id:'maybe',name:'Maybe missing'}});
  const v=workspace({savedDecks:JSON.stringify([active])});let requested=[];
  v.context.fetch=async(url,options)=>{requested=JSON.parse(options.body).ids;return {ok:true,json:async()=>({data:active.cards.filter(e=>e.zone!=='maybeboard').map(e=>e.card),not_found:[]})};};
  await vm.runInContext('refresh()',v.context);assert.deepEqual(requested,['Leader','Ramp spell']);assert.equal(vm.runInContext("legalityStates.get('editor').status",v.context),'fresh');
});

test('legacy stored printing without an Oracle id can refresh repeatedly without mismatched-data notices',async()=>{
  const card={...editorCard('Forest','Basic Land — Forest'),id:'stored-print',cmc:0,legalities:{}};delete card.oracle_id;
  const deck={id:'legacy',name:'Legacy',format:'modern',cards:[{card,qty:60,tags:[],zone:'main'}]};
  const w=workspace({savedDecks:JSON.stringify([deck])});let calls=0;
  w.context.fetch=async()=>{calls++;return {ok:true,json:async()=>({data:[{...card,name:'Forest // Forest',oracle_id:'forest-rules',legalities:{modern:'legal'}}]})};};
  await vm.runInContext('refresh()',w.context);
  assert.equal(vm.runInContext("legalityStates.get('legacy').status",w.context),'fresh');
  assert.equal(vm.runInContext('decks[0].cards[0].card.legalities.modern',w.context),'legal');
  assert.equal(vm.runInContext('decks[0].cards[0].card.id',w.context),'stored-print');
  vm.runInContext("view='deck';deckTab='checks';render()",w.context);
  assert.match(w.node('#app').innerHTML,/Supported checks passed/);
  await vm.runInContext('refresh()',w.context);
  assert.equal(vm.runInContext("legalityStates.get('legacy').status",w.context),'fresh');assert.equal(calls,2);
});

test('same-name rules variants refresh without permanently returning mismatched legality data',async()=>{
  const first={...editorCard('Shared name'),id:'printing-a',oracle_id:'rules-a',legalities:{}}, second={...editorCard('Shared name'),id:'printing-b',oracle_id:'rules-b',legalities:{}};
  const d={id:'variants',name:'Variants',format:'commander',cards:[{card:first,qty:1,tags:[],zone:'main'},{card:second,qty:1,tags:[],zone:'sideboard'}]};
  const w=workspace({savedDecks:JSON.stringify([d])});
  w.context.fetch=async()=>({ok:true,json:async()=>({data:[{...first,legalities:{commander:'not_legal'}},{...second,legalities:{commander:'not_legal'}}]})});
  for(let i=0;i<2;i++){
    await vm.runInContext('refresh()',w.context);
    assert.equal(vm.runInContext("legalityStates.get('variants').status",w.context),'fresh');
    assert.equal(vm.runInContext('decks[0].cards[0].card.legalities.commander',w.context),'not_legal');
  }
});

test('empty selected-format legality is a named retryable failure instead of a fresh unavailable loop',async()=>{
  const w=workspace({savedDecks:JSON.stringify([editorDeck()])});
  w.context.fetch=async()=>({ok:true,json:async()=>({data:editorDeck().cards.map(e=>({...e.card,legalities:{}}))})});
  const before=vm.runInContext('JSON.stringify(decks)',w.context);await vm.runInContext('refresh()',w.context);
  assert.equal(vm.runInContext("legalityStates.get('editor').status",w.context),'failed');
  assert.match(vm.runInContext("legalityStates.get('editor').error",w.context),/Leader/);
  assert.equal(vm.runInContext('JSON.stringify(decks)',w.context),before);
});

test('exact-printing refresh skips replaced and removed snapshots and recovers with the next request',async()=>{
  const w=workspace({savedDecks:JSON.stringify([editorDeck()])});let release;
  w.context.fetch=()=>new Promise(r=>release=r);
  const pending=vm.runInContext('refresh()',w.context);await Promise.resolve();await Promise.resolve();
  vm.runInContext("decks[0].cards.shift();decks[0].cards[0].card={...decks[0].cards[0].card,id:'new-print',legalities:{commander:'legal'}}",w.context);
  release({ok:true,json:async()=>({data:[]})});await pending;
  assert.equal(vm.runInContext('decks[0].cards[0].card.legalities.commander',w.context),'legal');
  w.context.fetch=async(url,opts)=>{assert.deepEqual(JSON.parse(opts.body),{ids:['new-print']});return {ok:true,json:async()=>({data:[{...editorCard('Ramp spell'),id:'new-print',legalities:{commander:'banned'}}]})};};
  await vm.runInContext('refresh()',w.context);
  assert.equal(vm.runInContext('decks[0].cards[0].card.legalities.commander',w.context),'banned');
  assert.equal(vm.runInContext("legalityStates.get('editor').status",w.context),'fresh');
});

test('explicit retry repairs missing data and an in-flight response cannot overwrite a format change',async()=>{
  const w=workspace({savedDecks:JSON.stringify([editorDeck()])});
  w.context.fetch=async()=>({ok:true,json:async()=>({data:[]})});await vm.runInContext('refresh()',w.context);
  assert.equal(vm.runInContext("legalityStates.get('editor').status",w.context),'failed');
  w.context.fetch=async()=>({ok:true,json:async()=>({data:editorDeck().cards.map(e=>({...e.card,legalities:{commander:'legal',modern:'banned'}}))})});
  await vm.runInContext('refresh()',w.context);
  assert.equal(vm.runInContext("legalityStatus(decks[0])",w.context),'fresh');
  let release;
  w.context.fetch=()=>new Promise(resolve=>{release=resolve;});
  const pending=vm.runInContext('refresh()',w.context);
  await Promise.resolve();await Promise.resolve();
  vm.runInContext("decks[0].format='modern';render()",w.context);
  release({ok:true,json:async()=>({data:editorDeck().cards.map(e=>({...e.card,legalities:{commander:'banned',modern:'legal'}}))})});
  await pending;
  assert.equal(vm.runInContext("decks[0].cards[0].card.legalities.modern",w.context),'banned');
  assert.equal(vm.runInContext("legalityStatus(decks[0])",w.context),'stored');
  assert.equal(w.timers.filter(t=>t.ms===0).length,1);
});

test('exact-id refresh retains rules-identity guards including normalized reversible printings',async()=>{
  for(const mode of ['mismatched-root','mismatched-face','matching-faces']){
    const d=editorDeck(),w=workspace({savedDecks:JSON.stringify([d])});
    w.context.fetch=async()=>({ok:true,json:async()=>({data:d.cards.map(e=>mode==='mismatched-root'?{...e.card,oracle_id:'other',legalities:{commander:'banned'}}:{...e.card,oracle_id:undefined,layout:'reversible_card',card_faces:[{oracle_id:e.card.oracle_id},{oracle_id:mode==='mismatched-face'?'other':e.card.oracle_id}],legalities:{commander:'banned'}})})});
    await vm.runInContext('refresh()',w.context);
    assert.equal(vm.runInContext("legalityStates.get('editor').status",w.context),mode==='matching-faces'?'fresh':'failed');
    assert.equal(vm.runInContext('decks[0].cards[0].card.legalities.commander',w.context),mode==='matching-faces'?'banned':'legal');
    if(mode!=='matching-faces')assert.match(vm.runInContext("legalityStates.get('editor').error",w.context),/Leader: returned rules identity/);
  }
});
