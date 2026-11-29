import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpellbookClient, parseComboDeck } from '../spellbook-client.mjs';

const ids = ['a','b','c','d'].map(last => `12345678-0000-0000-0000-00000000000${last}`);
const [a,b,c,d] = ids;
const use = (oracleId, name, mustBeCommander=false, quantity=1) => ({
  card:{oracleId,name}, quantity, mustBeCommander, zoneLocations:['B'],
});
const variant = (id, uses, extra={}) => ({
  id, uses, requires:[], produces:[{feature:{name:'Infinite mana'}}],
  notablePrerequisites:'', easyPrerequisites:'', ...extra,
});
const timestamp='2026-11-29T00:00:00.000Z';
const exportText = variants => JSON.stringify({timestamp,version:'test',variants,aliases:[]});
const response = text => new Response(new ReadableStream({
  start(controller) {
    const bytes=new TextEncoder().encode(text);
    for(let i=0;i<bytes.length;i+=17)controller.enqueue(bytes.slice(i,i+17));
    controller.close();
  },
}));
const rows = (...entries) => parseComboDeck({cards:entries});

test('matches by identity and Commander designation, counts required cards, and preserves recipe conditions',async()=>{
  const variants=[
    variant('4131-4684',[use(a,'Basalt Monolith'),use(b,'Mesmeric Orb')],{manaValueNeeded:0,bracketTag:'R'}),
    variant('953-3096',[use(a,'Jace'),use(c,'Enter the Infinite')],{manaValueNeeded:12,bracketTag:'C'}),
    variant('1-2',[use(b,'Protector'),use(d,'Guide',true)],{notablePrerequisites:'Pay "cost" {mana}, then return it. É'}),
    variant('1-2-3',[use(a,'One'),use(b,'Two'),use(c,'Three')]),
    variant('1--4',[use(a,'One')],{requires:[{template:{name:'An untap effect'},quantity:1}]}),
    variant('8',[use(b,'Copy',false,2)]),
    variant('7',[use(a,'One'),use(b,'Two')],{produces:[{feature:{name:'Near-infinite damage'}}]}),
  ];
  let requests=0;
  const find=createSpellbookClient({request:async(url,options)=>{
    requests++;
    assert.equal(url,'https://json.commanderspellbook.com/variants.json.gz');
    assert.equal(options.body,undefined);
    assert.equal(options.method,undefined);
    return response(exportText(variants));
  },now:()=>Date.parse(timestamp)});
  const [full, absent] = await Promise.all([
    find(rows([a,1,0],[b,1,0],[c,1,0],[d,1,1])),
    find(rows([b,1,0],[d,1,0])),
  ]);
  assert.equal(requests,1);
  assert.equal(full.timestamp,timestamp);
  assert.equal(full.total,5);
  assert.equal(full.early,true);
  assert.equal(full.uncertain,true);
  assert.equal(absent.total,0);
  assert.equal(full.matches[0].id,'4131-4684');
  assert.equal(full.matches.find(match=>match.id==='953-3096').timing,'late');
  assert.equal(full.matches.find(match=>match.id==='1-2').cards[1].commander,true);
  assert.equal(full.matches.find(match=>match.id==='1-2').notablePrerequisites,variants[2].notablePrerequisites);
  assert.equal(full.matches.find(match=>match.id==='1-2-3').cardCount,3);
  assert.deepEqual(full.matches.find(match=>match.id==='1--4').templates,[{name:'An untap effect',quantity:1}]);
  assert.equal((await find(rows([b,2,0]))).total,1);
  assert.equal(requests,1);
});

test('a truncated export cannot appear as zero matches and retries wait for cooldown',async()=>{
  const complete=exportText([variant('1',[use(a,'One')])]);
  let requests=0, now=Date.parse(timestamp);
  const find=createSpellbookClient({request:async()=>response(++requests===1?complete.slice(0,-10):complete),now:()=>now});
  const deck=rows([a,1,0]);
  await assert.rejects(find(deck),{status:503});
  await assert.rejects(find(deck),{status:503});
  assert.equal(requests,1);
  now+=60_000;
  assert.equal((await find(deck)).total,1);
  assert.equal(requests,2);
});

test('rejects duplicate and malformed identity rows before lookup',()=>{
  for(const entries of [[],[[a,1,0],[a.toUpperCase(),1,0]],[[a,1,2]],[[a,0,0]], [['printing-id',1,0]]]) {
    assert.equal(rows(...entries),null);
  }
});
