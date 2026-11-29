import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bracketReport,comboDeck,COMMANDER_BRACKETS,validateBackup,exportDeckText} from '../public/core.js';
const now=Date.parse('2026-10-29T12:00:00Z');
const entry=(name,zone='main',qty=1)=>({card:{id:name,oracle_id:name,name,type_line:'Artifact',cmc:1,color_identity:[],oracle_text:''},qty,zone,tags:[]});
const deck=cards=>({id:'brackets',name:'Brackets',format:'commander',cards,bracket:2});
test('official snapshot includes the 2026 additions, excludes removed cards and carries auditable dates',()=>{
  assert.equal(COMMANDER_BRACKETS.names.length,53);assert.equal(new Set(COMMANDER_BRACKETS.names).size,53);
  for(const name of ['Farewell','Biorhythm'])assert.ok(COMMANDER_BRACKETS.names.includes(name));
  for(const name of ['Lutri, the Spellchaser','Food Chain','Deflecting Swat'])assert.ok(!COMMANDER_BRACKETS.names.includes(name));
  assert.equal(COMMANDER_BRACKETS.verifiedAt,'2026-10-29');assert.match(COMMANDER_BRACKETS.source,/^https:\/\/magic.wizards.com/);
});
test('fresh combo and Game Changer evidence can suggest Bracket 3 or 4+ without changing an assignment',()=>{
  const d=deck([entry('Sol Ring')]);
  const verified={timestamp:new Date(now).toISOString(),early:false,uncertain:false};
  const report=(combos=verified)=>bracketReport(d,COMMANDER_BRACKETS,now,combos);
  assert.equal(report().suggestion.bracket,3);
  assert.equal(report(null).suggestion,null);assert.equal(report(null).provisional,true);
  d.cards=[entry('Farewell'),entry('Rhystic Study','command'),entry('Demonic Tutor')];
  assert.equal(report().count,3);assert.equal(report().suggestion.bracket,3);
  assert.equal(report({...verified,early:true,uncertain:true}).suggestion.bracket,4);
  assert.equal(report({...verified,uncertain:true}).suggestion,null);
  assert.equal(report({...verified,uncertain:true}).provisional,false);
  assert.equal(report({...verified,incomplete:true}).suggestion,null);
  assert.equal(report({...verified,incomplete:true}).provisional,true);
  assert.equal(report({...verified,timestamp:'2026-10-01',early:true}).suggestion,null);
  d.cards.push(entry('The One Ring'));assert.equal(report(null).suggestion.bracket,4);assert.equal(d.bracket,2);
  d.cards.push(entry('Force of Will','sideboard',5));assert.equal(bracketReport(d,COMMANDER_BRACKETS,now).count,4);
  d.cards=[entry('Tergrid, God of Fright // Tergrid’s Lantern','command',1),entry('Farewell','main',3)];
  const r=report();assert.equal(r.count,4);assert.equal(r.matches.length,2);assert.deepEqual(r.matches[0].zones,['command']);
});
test('missing/old list data and incomplete cards suppress suggestions while retaining named snapshot evidence',()=>{
  const d=deck([entry('Farewell')]);assert.equal(bracketReport(d,null,now).available,false);
  assert.equal(bracketReport(d,{...COMMANDER_BRACKETS,names:[]},now).suggestion,null);
  const stale=bracketReport(d,COMMANDER_BRACKETS,now+91*86_400_000);assert.equal(stale.stale,true);assert.equal(stale.count,1);assert.equal(stale.suggestion,null);
  assert.equal(bracketReport(deck([]),COMMANDER_BRACKETS,now).hasPlayingCards,false);
  assert.equal(bracketReport(deck([{...entry('Missing'),card:{}}]),COMMANDER_BRACKETS,now).missing,true);
  assert.equal(bracketReport({...d,format:'modern'},COMMANDER_BRACKETS,now,{timestamp:new Date(now).toISOString()}).suggestion,null);
});
test('combo input combines Oracle identities across playing zones and printings while preserving commander copies',()=>{
  const oracle='12345678-0000-0000-0000-00000000000a';
  const first=entry('First printing','main',2),second=entry('Second printing','command');
  first.card.oracle_id=oracle;second.card.oracle_id=oracle.toUpperCase();
  const side={...second,zone:'sideboard',qty:10}, maybe={...second,zone:'maybeboard',qty:10};
  assert.deepEqual(comboDeck(deck([first,second,side,maybe])),{cards:[[oracle,3,1]],missing:false});
  assert.deepEqual(comboDeck(deck([first,entry('Legacy card')])),{cards:[[oracle,2,0]],missing:true});
});
test('assigned bracket round trips without a migration, invalid values are rejected and text export makes no bracket promise',()=>{
  const d=deck([entry('Farewell')]);
  for(const bracket of [1,2,3,4,5])assert.equal(validateBackup(JSON.parse(JSON.stringify([{...d,bracket}])))[0].bracket,bracket);
  for(const bracket of [0,6,'3',2.5,null])assert.throws(()=>validateBackup([{...d,bracket}]));
  const legacy={...d};delete legacy.bracket;assert.doesNotThrow(()=>validateBackup([legacy]));assert.doesNotMatch(exportDeckText(d),/Bracket/);
});
