import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boosterDeck, rankBoosterSets } from '../public/booster-overlap.js';
import { createBoosterSetLoader } from '../booster-sets.mjs';

const id = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

test('booster overlap uses distinct verified playing identities and all pages of eligible sets', async () => {
  const card = (n, type_line = 'Creature') => ({ oracle_id:id(n), id:'selected-'+n, type_line });
  const scope = boosterDeck({cards:[
    {card:card(1), zone:'command', qty:1}, {card:{...card(1), id:'other-printing'}, qty:500},
    {card:card(2,'Land')}, {card:card(3,'Basic Land — Wastes')}, {card:card(4), zone:'sideboard'},
    {card:card(5), zone:'maybeboard'}, {card:{name:'Legacy card'}}, {card:{name:'Legacy card'}}, {card:card(6)},
  ]});
  assert.deepEqual(scope.ids,[id(1),id(2),id(6)]);
  assert.equal(scope.missing,1);
  const sets = [{code:'a',name:'Alpha'}, {code:'b',name:'Beta'}, {code:'c',name:'Charlie'}];
  const art = 'https://cards.scryfall.io/normal/test.jpg';
  const byPage = [
    [[1,'b',art+'?lang=ja','ja'],[1,'B',art,'en'],[1,'c','https://invalid.example/card.png'],[2,'plst'],[2,'precon'],[5,'a']],
    [[2,'b'],[2,'a'],[1,'b',art+'?variant=second','en']],
  ];
  const pages = [];
  const result = await rankBoosterSets(scope.ids,sets,async (ids,page)=>{
    assert.deepEqual(ids,scope.ids);pages.push(page);
    return { data:byPage[page-1].map(([n,set,image,lang])=>({oracle_id:id(n),set,image,lang})), has_more:page===1 };
  });
  assert.deepEqual(pages,[1,2]);
  assert.deepEqual(result,{rows:[
    {code:'b',name:'Beta',cards:[{id:id(1),image:art},{id:id(2),image:''}]},
    {code:'a',name:'Alpha',cards:[{id:id(2),image:''}]},
    {code:'c',name:'Charlie',cards:[{id:id(1),image:''}]},
  ],missing:1});
  await assert.rejects(rankBoosterSets(scope.ids,sets,async (_ids,page)=>{
    if (page===2) throw Error('Unavailable');
    return {data:[{oracle_id:id(1),set:'b'}],has_more:true};
  }),/Unavailable/);
});

test('booster eligibility requires a marketed paper pack and caches only successful data', async () => {
  const pack = { category:'booster_pack', subtype:'draft', purchaseUrls:{tcgplayer:'https://example.com/pack'} };
  const set = (code, product = pack, overrides) => ({code, name:code, sealedProduct:[product], ...overrides});
  let clock = 0, requests = 0;
  const data = [
    set('2ED'), set('PLST'), set('PMH3',pack,{type:'promo'}), set('ONLINE',pack,{isOnlineOnly:true}),
    set('M3C',{...pack,category:'deck'}), set('SAMPLE',{...pack,subtype:'promotional'}),
    set('NOURL',{...pack,purchaseUrls:{}}), set('BOX',{...pack,category:'booster_box'}),
  ];
  const load = createBoosterSetLoader({ now:()=>clock, fetchImpl:async url=>{
    assert.equal(url,'https://mtgjson.com/api/v5/SetList.json');
    requests++;
    return {ok:requests!==1,json:async()=>({data})};
  } });
  await assert.rejects(load(),/Booster set data is unavailable/);
  await Promise.all([load(),load()]).then(results=>assert.deepEqual(results,[[{code:'2ed',name:'2ED'}],[{code:'2ed',name:'2ED'}]]));
  await load();
  assert.equal(requests,2);
  clock += 24 * 60 * 60 * 1000;
  await load();
  assert.equal(requests,3);
});
