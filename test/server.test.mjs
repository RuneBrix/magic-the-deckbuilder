import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('server serves the app, rejects traversal and validates API requests', async () => {
  const child = spawn(process.execPath, ['server.mjs'], { cwd: new URL('../', import.meta.url), env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const [output] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) });
    const port = output.toString().match(/localhost:(\d+)/)?.[1];
    assert.ok(port);
    const base = 'http://127.0.0.1:' + port;
    const home = await fetch(base);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Arcana/);
    assert.match((await fetch(base + '/app.js')).headers.get('content-type'), /javascript/);
    const font = await fetch(base + '/fonts/PublicSans.ttf');
    assert.equal(font.status, 200);
    assert.equal(font.headers.get('content-type'), 'font/ttf');
    assert.equal((await fetch(base + '/%2e%2e%2fpackage.json')).status, 403);
    assert.equal((await fetch(base + '/api/search?q=&page=-1')).status, 400);
    assert.equal((await fetch(base + '/api/collection', { method: 'POST', body: JSON.stringify({ names: [] }) })).status, 400);
    const comboURL = base + '/api/commander-combos';
    const invalidCombo = await fetch(comboURL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cards:[['not-an-oracle-id',1,1]]})});
    assert.equal(invalidCombo.status,400);
    assert.equal(invalidCombo.headers.get('cache-control'),'no-store');
    assert.equal((await fetch(comboURL,{method:'POST',body:'{}'})).status,415);
    for (const query of ['oracle=invalid', 'oracle=00000000-0000-0000-0000-000000000000&page=0', 'oracle=00000000-0000-0000-0000-000000000000&page=1.5', 'oracle=https://example.com']) assert.equal((await fetch(base+'/api/printings?'+query)).status,400);
    assert.equal((await fetch(base + '/api/nope')).status, 404);
  } finally { child.kill(); }
});

test('price search forwards the chosen direction and page to Scryfall', async () => {
  const stub = `globalThis.fetch = async url => ({ ok: true, json: async () => Object.fromEntries(new URL(url).searchParams) });
    await import('./server.mjs');`;
  const child = spawn(process.execPath, ['--input-type=module', '--eval', stub], { cwd: new URL('../', import.meta.url), env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const [output] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) });
    const port = output.toString().match(/localhost:(\d+)/)?.[1];
    assert.ok(port);
    const q = 't:artifact otag:ramp';
    const url = `http://127.0.0.1:${port}/api/search?`;
    assert.equal((await fetch(url + new URLSearchParams({ q, order: 'usd', dir: 'invalid' }))).status, 400);
    for (const [page, dir] of [['1', 'asc'], ['2', 'desc'], ['1', undefined]]) {
      const params = new URLSearchParams({ q, order: 'usd', page });
      if (dir !== undefined) params.set('dir', dir);
      const response = await fetch(url + params);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { q, order: 'usd', dir: dir ?? 'asc', page, unique: 'cards' });
    }
  } finally { child.kill(); }
});

test('search counts share the first unique-card page and distinguish zero from unavailable', async () => {
  const stub = `let calls = 0;
    globalThis.fetch = async url => {
      const {pathname, searchParams:p} = new URL(url);
      if (pathname !== '/cards/search' || p.get('unique') !== 'cards' || p.get('page') !== '1') throw Error('Unexpected search');
      calls++;
      switch (p.get('q')) {
        case 'otag:empty': return {ok:false,status:404,json:async()=>({details:'Your query did not match any cards.'})};
        case 'otag:missing': return {ok:false,status:404,json:async()=>({details:'Endpoint unavailable.'})};
        case 'otag:incomplete': return {ok:true,json:async()=>({data:[]})};
        case 'otag:limited': return {ok:false,status:429,headers:new Headers({'retry-after':'90'})};
        default: return {ok:true,json:async()=>({total_cards:123456,data:[{id:'one'}],has_more:true,calls})};
      }
    };
    await import('./server.mjs');`;
  const child = spawn(process.execPath, ['--input-type=module', '--eval', stub], { cwd:new URL('../',import.meta.url), env:{...process.env,PORT:'0'}, stdio:['ignore','pipe','pipe'] });
  try {
    const [output] = await once(child.stdout, 'data', {signal:AbortSignal.timeout(5000)});
    const base = 'http://127.0.0.1:' + output.toString().match(/localhost:(\d+)/)[1];
    const query = '?' + new URLSearchParams({q:'game:paper (otag:ramp OR otag:draw)'});
    const count = q => fetch(base + '/api/search-count?' + new URLSearchParams({q}));
    assert.deepEqual(await (await fetch(base + '/api/search-count' + query)).json(), {total_cards:123456});
    assert.equal((await (await fetch(base + '/api/search' + query)).json()).calls, 1);
    assert.deepEqual(await (await count('otag:empty')).json(), {total_cards:0});
    assert.equal((await count('otag:missing')).status, 404);
    assert.equal((await count('otag:incomplete')).status, 502);
    const limited = await count('otag:limited');
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '90');
    assert.equal((await count('otag:other')).status, 429);
  } finally { child.kill(); }
});

test('printing proxy fixes upstream identity/scope, supports pagination and shares the response cache',async()=>{
  const oracle='00000000-0000-0000-0000-000000000001';
  const stub=`let calls=0;globalThis.fetch=async(url,options)=>{
    const u=new URL(url);
    if(u.origin!=='https://api.scryfall.com'||u.pathname!=='/cards/search'||u.searchParams.get('q')!=='oracleid:${oracle} game:paper'||u.searchParams.get('unique')!=='prints'||u.searchParams.get('order')!=='released'||u.searchParams.get('dir')!=='desc')throw Error('Unexpected upstream request');
    if(!options.headers['User-Agent']||options.method!=='GET')throw Error('Missing request policy');
    calls++;return {ok:true,json:async()=>({data:[{id:'printing-'+u.searchParams.get('page')}],has_more:u.searchParams.get('page')==='1',multilingual:u.searchParams.get('include_multilingual'),calls})};
  };await import('./server.mjs');`;
  const child=spawn(process.execPath,['--input-type=module','--eval',stub],{cwd:new URL('../',import.meta.url),env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
  try {
    const [output]=await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)});
    const base='http://127.0.0.1:'+output.toString().match(/localhost:(\d+)/)[1];
    const response=await fetch(base+'/api/printings?oracle='+oracle);assert.equal(response.status,200);
    const first=await response.json();assert.equal(first.data[0].id,'printing-1');assert.equal(first.has_more,true);assert.equal(first.calls,1);
    const cached=await (await fetch(base+'/api/printings?oracle='+oracle)).json();assert.equal(cached.calls,1);
    const second=await (await fetch(base+'/api/printings?oracle='+oracle+'&page=2')).json();assert.equal(second.data[0].id,'printing-2');assert.equal(second.calls,2);
    const translated=await (await fetch(base+'/api/printings?oracle='+oracle+'&page=2&multilingual=1')).json();assert.equal(translated.multilingual,'true');assert.equal(translated.calls,3);
  }finally{child.kill();}
});

test('printing scans use bounded printing-unique searches and return genuine empty results', async () => {
  const first = '00000000-0000-4000-8000-000000000001', second = '00000000-0000-4000-8000-000000000002';
  const ids = Array.from({length:20}, (_, i) => '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'));
  const stub = `globalThis.fetch = async url => {
    const u = new URL(url), p = u.searchParams;
    if (u.origin !== 'https://api.scryfall.com' || u.pathname !== '/cards/search') throw Error('Unexpected upstream route');
    const q = p.get('q'), prices = q.endsWith(' lang:en is:nonfoil');
    if (q.length > 1000) return { ok:false, status:400, json:async()=>({ details:'Your search contains unclosed parentheses.' }) };
    if (q === 'game:paper (oracleid:${second}) lang:en is:nonfoil') return { ok:false, status:404, json:async()=>({ details:'Your query did not match any cards.' }) };
    const suffix = prices ? ' lang:en is:nonfoil' : '';
    const expected = 'game:paper (oracleid:${first} OR oracleid:${second})' + suffix;
    const fullBatch = 'game:paper (${ids.slice(0,19).map(id => 'oracleid:'+id).join(' OR ')})' + suffix;
    if (![expected,fullBatch].includes(q) || p.get('unique') !== 'prints' || p.get('order') !== 'set') throw Error('Unexpected scan query');
    if (['include_multilingual','include_variations'].some(key => p.get(key) !== (prices ? null : 'true'))) throw Error('Unexpected scan scope');
    if (p.get('page') !== '1') return { ok:false, status:404, json:async()=>({ details:'Your query did not match any cards.' }) };
    return { ok:true, json:async()=>({ has_more:true, data:[{oracle_id:'${first}',set:'tst',lang:'en',prices:{eur:'1.00'},card_faces:[{image_uris:{normal:'https://cards.scryfall.io/normal/test.jpg'}}]}] }) };
  }; await import('./server.mjs');`;
  const child = spawn(process.execPath, ['--input-type=module','--eval',stub], { cwd:new URL('../',import.meta.url), env:{...process.env,PORT:'0'}, stdio:['ignore','pipe','pipe'] });
  try {
    const [output] = await once(child.stdout, 'data', {signal:AbortSignal.timeout(5000)});
    const base = 'http://127.0.0.1:' + output.toString().match(/localhost:(\d+)/)[1] + '/api/printing-scan?';
    const oracles = [second, first, first].join(',');
    for (const invalid of [{oracles:'x'}, {oracles:ids.join(',')}, {page:1001}, {scope:'other'}]) {
      const response = await fetch(base + new URLSearchParams({oracles,scope:'prices',...invalid}));
      assert.equal(response.status,400);
      assert.deepEqual(await response.json(), {error:'Invalid printing scan parameters.'});
    }
    const prices = base + new URLSearchParams({oracles,scope:'prices'});
    const sets = base + new URLSearchParams({oracles,scope:'sets'});
    const image = 'https://cards.scryfall.io/normal/test.jpg';
    assert.deepEqual(await (await fetch(prices)).json(), {has_more:true,data:[{oracle_id:first,set:'tst',lang:'en',prices:{eur:'1.00'},card_faces:[{image_uris:{normal:image}}]}]});
    assert.deepEqual(await (await fetch(sets)).json(), {has_more:true,data:[{oracle_id:first,set:'tst',lang:'en',image}]});
    for (const scope of ['sets','prices']) {
      const full = await fetch(base + new URLSearchParams({oracles:ids.slice(0,19).join(','),scope}));
      assert.equal(full.status,200);
      assert.equal((await full.json()).has_more,true);
    }
    assert.equal((await fetch(prices+'&page=2')).status,404);
    const empty = await fetch(base + new URLSearchParams({oracles:second,scope:'prices'}));
    assert.equal(empty.status,200);
    assert.deepEqual(await empty.json(), {data:[],has_more:false});
  } finally { child.kill(); }
});


test('collection proxy forwards bounded exact printing ids without name substitution and shares caching',async()=>{
  const id='00000000-0000-0000-0000-000000000001';
  const stub=`let calls=0;globalThis.fetch=async(url,options)=>{
    const body=JSON.parse(options.body);
    if(new URL(url).pathname!=='/cards/collection'||JSON.stringify(body)!==JSON.stringify({identifiers:[{id:'${id}'}]}))throw Error('Wrong collection identity');
    calls++;return {ok:true,json:async()=>({data:[{id:'${id}',legalities:{modern:'legal'}}],calls})};
  };await import('./server.mjs');`;
  const child=spawn(process.execPath,['--input-type=module','--eval',stub],{cwd:new URL('../',import.meta.url),env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
  try{
    const [output]=await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)}),base='http://127.0.0.1:'+output.toString().match(/localhost:(\d+)/)[1];
    const post=body=>fetch(base+'/api/collection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    for(const body of [{ids:[]},{ids:['not-a-uuid']},{ids:[id],names:['Forest']},{ids:Array(76).fill(id)},null])assert.equal((await post(body)).status,400);
    for(let i=0;i<2;i++){const result=await post({ids:[id]});assert.equal(result.status,200);assert.equal((await result.json()).calls,1);}
  }finally{child.kill();}
});

test('collection set catalog returns names, codes and available symbols through the fixed upstream route', async () => {
  const stub = `globalThis.fetch=async(url,options)=>{
    if(url!=='https://api.scryfall.com/sets'||options.method!=='GET')throw Error('Unexpected upstream request');
    return {ok:true,json:async()=>({data:[{code:'fdn',name:'Foundations',icon_svg_uri:'https://svgs.scryfall.io/sets/fdn.svg'},{code:'none',name:'No symbol'}]})};
  };await import('./server.mjs');`;
  const child=spawn(process.execPath,['--input-type=module','--eval',stub],{cwd:new URL('../',import.meta.url),env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
  try {
    const [output]=await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)});
    const port=output.toString().match(/localhost:(\d+)/)[1];
    const response=await fetch('http://127.0.0.1:'+port+'/api/collection-sets');
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),[{code:'fdn',name:'Foundations',icon_svg_uri:'https://svgs.scryfall.io/sets/fdn.svg'},{code:'none',name:'No symbol'}]);
  } finally { child.kill(); }
});
