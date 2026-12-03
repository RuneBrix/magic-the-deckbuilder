import { test, expect } from '@playwright/test';
import { cards, prepareApp } from './fixtures.mjs';

test.beforeEach(async({page})=>prepareApp(page));
const openDeck=page=>page.getByRole('button',{name:'Smoke Garden',exact:true}).click();
const noOverflow=async page=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);

const testIsland = { ...cards[30], name: 'Island', type_line: 'Basic Land — Island', cmc: 0,
  color_identity: ['U'], colors: [], mana_cost: '', produced_mana: ['U'] };

async function openLandOptimizer(page, isMobile) {
  await page.evaluate(() => {
    const key = 'arcana.workspace.v2', data = JSON.parse(localStorage.getItem(key));
    const [leader, spell, land, forest, snow, side, maybe] = data.decks[0].cards;
    Object.assign(leader.card, { color_identity: ['U', 'G'], mana_cost: '{G}' });
    Object.assign(spell.card, { color_identity: ['U'], mana_cost: '{U}{U}' });
    const makeLand = (entry, name, type, color, qty) => {
      Object.assign(entry.card, { name, type_line: type, cmc: 0, mana_cost: '', produced_mana: [color], colors: [] });
      entry.qty = qty;
    };
    makeLand(land, 'Green source', 'Land', 'G', 25);
    makeLand(forest, 'Forest', 'Basic Land — Forest', 'G', 4);
    makeLand(snow, 'Snow-Covered Forest', 'Basic Snow Land — Forest', 'G', 1);
    side.zone = 'sideboard';
    maybe.zone = 'maybeboard';
    data.decks[0].cards = [leader, spell, land, forest, snow, side, maybe];
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.reload();
  await openDeck(page);
  await page.getByRole('tab', { name: 'Statistics' }).click();
  const action = page.getByRole('button', { name: 'Optimize basic lands' });
  if (isMobile) await action.tap();
  else await action.press('Enter');
  return page.getByRole('dialog', { name: 'Optimize basic lands' });
}

const storedWorkspace = page => page.evaluate(() => JSON.parse(localStorage.getItem('arcana.workspace.v2')));

test('basic-land optimizer previews quantities, cancels and retries a failed save', async ({ page, isMobile }, testInfo) => {
  let lookups = 0;
  await page.route('**/api/collection', route => {
    const { names } = route.request().postDataJSON();
    if (!names) return route.fallback();
    expect(names).toEqual(['Island']);
    lookups++;
    if (lookups === 1) return route.fulfill({ status: 503, json: { error: 'Scryfall is temporarily unavailable.' } });
    return route.fulfill({ json: { data: [testIsland] } });
  });
  const dialog = await openLandOptimizer(page, isMobile);
  const snapshot = await storedWorkspace(page);
  const action = page.getByRole('button', { name: 'Optimize basic lands' });
  const target = dialog.getByLabel('Target total lands');
  const preview = dialog.getByRole('button', { name: 'Preview changes' });
  const apply = dialog.getByRole('button', { name: 'Apply changes' });
  const primary = dialog.locator('#basic-land-action');
  const landNames = dialog.getByRole('rowheader');
  const activate = async (control) => isMobile ? control.tap() : control.press('Enter');
  await expect(target).toBeFocused();
  await expect(target).toHaveValue('30');
  await expect(primary).toHaveText('Preview changes');
  await expect(preview).toBeEnabled();
  if (!isMobile) await preview.hover();
  await expect(preview).toHaveCSS('cursor', 'pointer');
  await expect(apply).toHaveCount(0);
  await expect(landNames).toHaveText(['Forest', 'Snow-Covered Forest']);
  await expect(dialog.getByRole('row', { name: 'Forest 4', exact: true })).toBeVisible();
  await dialog.screenshot({ path: testInfo.outputPath('basic-land-before-preview.png') });
  await target.fill('25');
  await activate(preview);
  await expect(dialog.getByRole('alert')).toContainText('Choose at least 26 lands');
  await expect(apply).toHaveCount(0);
  await target.fill('36');
  await expect(dialog.locator('#basic-land-slots b')).toHaveText('11');
  await activate(preview);
  await expect(dialog.getByRole('alert')).toContainText('Scryfall is temporarily unavailable.');
  await expect(apply).toHaveCount(0);
  expect(await storedWorkspace(page)).toEqual(snapshot);
  await activate(preview);
  await expect(dialog.getByRole('row', { name: 'Island 0 10 +10' })).toBeVisible();
  await expect(dialog.getByRole('row', { name: 'Forest 4 0 -4', exact: true })).toBeVisible();
  await expect(dialog.getByRole('row', { name: 'Snow-Covered Forest 1 1 —', exact: true })).toBeVisible();
  await expect(landNames).toHaveText(['Forest', 'Snow-Covered Forest', 'Island']);
  await expect(primary).toHaveText('Apply changes');
  await expect(preview).toHaveCount(0);
  const dark = testInfo.project.name.endsWith('-dark');
  await expect(dialog.getByRole('cell', { name: '+10', exact: true })).toHaveCSS('color', dark ? 'rgb(180, 215, 173)' : 'rgb(48, 93, 67)');
  await expect(dialog.getByRole('cell', { name: '-4', exact: true })).toHaveCSS('color', dark ? 'rgb(240, 176, 171)' : 'rgb(162, 54, 62)');
  await expect(dialog.getByText('Review printing changes')).toHaveCount(0);
  await expect(dialog.getByText('Some mana or color identity data is missing.', { exact: false })).toHaveCount(0);
  await target.press('Enter');
  await expect(apply).toBeEnabled();
  expect(await storedWorkspace(page)).toEqual(snapshot);
  await page.keyboard.press('Escape');
  await expect(action).toBeFocused();
  expect(await storedWorkspace(page)).toEqual(snapshot);

  await activate(action);
  await target.fill('36');
  await activate(preview);
  await expect(apply).toBeEnabled();
  await dialog.screenshot({ path: testInfo.outputPath('basic-land-preview.png') });
  await page.addStyleTag({ content: ':root{font-size:200%}' });
  await noOverflow(page);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await dialog.getByRole('cell', { name: '+10', exact: true }).evaluate(cell => {
    const text = document.createRange();
    text.selectNodeContents(cell);
    return text.getClientRects().length;
  })).toBe(1);
  await dialog.screenshot({ path: testInfo.outputPath('basic-land-enlarged.png') });
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'arcana.workspace.v2') throw new DOMException('Write blocked by fixture', 'QuotaExceededError');
      return original.call(this, key, value);
    };
    window.restoreWorkspaceWrite = () => { Storage.prototype.setItem = original; };
  });
  await activate(apply);
  await expect(dialog.getByRole('alert')).toContainText('Browser storage is full or unavailable');
  expect(await storedWorkspace(page)).toEqual(snapshot);
  await page.evaluate(() => window.restoreWorkspaceWrite());
  await activate(apply);
  await expect(dialog).toBeHidden();
  await expect(action).toBeFocused();
  expect(lookups).toBe(3);
  const saved = await storedWorkspace(page);
  expect(saved.collection).toEqual(snapshot.collection);
  const applied = saved.decks[0].cards;
  expect(applied.filter(entry => entry.card.name !== 'Island')).toEqual(snapshot.decks[0].cards.filter(entry => entry.card.name !== 'Forest'));
  expect(applied.find(entry => entry.card.name === 'Island')).toMatchObject({ qty: 10, zone: 'main', finish: 'regular' });
  await page.reload();
  expect((await storedWorkspace(page)).decks[0].cards.map(({ card, qty }) => [card.name, qty])).toEqual(applied.map(({ card, qty }) => [card.name, qty]));
});

test('basic-land optimizer discards outdated previews and keeps workspace writes atomic', async ({ page, isMobile }) => {
  let release, lookups = 0;
  const delayed = new Promise(resolve => { release = resolve; });
  await page.route('**/api/collection', async route => {
    if (!route.request().postDataJSON().names) return route.fallback();
    lookups++;
    if (lookups === 1) await delayed;
    await route.fulfill({ json: { data: [testIsland] } });
  });
  const dialog = await openLandOptimizer(page, isMobile);
  const target = dialog.getByLabel('Target total lands');
  const preview = dialog.getByRole('button', { name: 'Preview changes' });
  const apply = dialog.getByRole('button', { name: 'Apply changes' });
  await target.fill('36');
  await preview.click();
  await expect(dialog.getByRole('status')).toContainText('Looking up');
  await expect(preview).toBeDisabled();
  await target.fill('26');
  await preview.click();
  await expect(dialog.getByRole('row', { name: 'Forest 4 0 -4', exact: true })).toBeVisible();
  const response = page.waitForResponse('**/api/collection');
  release();
  await response;
  await expect(dialog.getByRole('row', { name: /Island 0 10/ })).toHaveCount(0);
  await expect(apply).toBeEnabled();
  await target.fill('27');
  await expect(apply).toHaveCount(0);
  await expect(preview).toBeEnabled();
  await expect(dialog.getByRole('row', { name: 'Forest 4', exact: true })).toBeVisible();
  await target.fill('26');
  await preview.click();
  await expect(apply).toBeEnabled();
  await page.evaluate(() => {
    const key = 'arcana.workspace.v2', data = JSON.parse(localStorage.getItem(key));
    data.decks[0].name = 'Updated in another tab';
    localStorage.setItem(key, JSON.stringify(data));
  });
  const latest = await storedWorkspace(page);
  await apply.click();
  await expect(dialog.getByRole('alert')).toContainText('The saved workspace changed');
  expect(await storedWorkspace(page)).toEqual(latest);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Optimize basic lands' }).click();
  await target.fill('26');
  await preview.click();
  await expect(dialog.getByRole('alert')).toContainText('The saved workspace changed');
  await expect(apply).toHaveCount(0);
});

test('navigation geometry reserves touch targets in a shorter sticky header',async({page,isMobile},testInfo)=>{
  const nav=page.locator('.workspace-nav');
  const height=await nav.evaluate(el=>el.getBoundingClientRect().height);
  await testInfo.attach('navigation-height',{body:JSON.stringify({height,viewport:page.viewportSize()}),contentType:'application/json'});
  await page.screenshot({path:testInfo.outputPath('navigation-height.png')});
  expect(height).toBeLessThanOrEqual(isMobile?108:60);
  for(const name of ['My decks','Search cards','Collection','Settings','Help']) {
    const button=page.getByRole('button',{name,exact:true});
    const box=await button.boundingBox();expect(box.height).toBeGreaterThanOrEqual(44);
    if(isMobile)expect(box.width).toBeGreaterThanOrEqual(44);
    await button.focus();
    expect(await button.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);
  }
  await noOverflow(page);
});

test('statistics geometry centers a wider board and makes section headings primary',async({page,isMobile},testInfo)=>{
  await page.evaluate(()=>{
    const key='arcana.workspace.v2',data=JSON.parse(localStorage.getItem(key));
    data.decks[0].cards[1].qty=500;data.decks[0].cards[1].tags=['Long function name '.repeat(4).trim()];
    localStorage.setItem(key,JSON.stringify(data));
  });
  await page.reload();await openDeck(page);
  await page.getByRole('tab',{name:'Statistics',exact:true}).click();
  const board=page.locator('#deck-statistics');
  for(const width of isMobile?[390,600]:[1920,900]) {
    await page.setViewportSize({width,height:900});
    await page.screenshot({path:testInfo.outputPath(`statistics-${width}.png`),fullPage:true});
    const metrics=await board.evaluate(el=>{
      const r=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect();
      const heading=el.querySelector('h3'),label=el.querySelector('.stat-pair span');
      return {width:r.width,left:r.left-parent.left,right:parent.right-r.right,heading:parseFloat(getComputedStyle(heading).fontSize),label:parseFloat(getComputedStyle(label).fontSize)};
    });
    expect(Math.abs(metrics.left-metrics.right)).toBeLessThan(2);
    if(width===1920)expect(metrics.width).toBeGreaterThan(1200);
    expect(metrics.heading).toBeGreaterThan(metrics.label);
    await noOverflow(page);
  }
});

test('My decks opens and focuses the library from every top-level surface',async({page})=>{
  await page.evaluate(()=>{
    const key='arcana.workspace.v2',data=JSON.parse(localStorage.getItem(key));
    data.decks.push({...structuredClone(data.decks[0]),id:'other-deck',name:'Other Garden'});
    localStorage.setItem(key,JSON.stringify(data));
  });
  await page.reload();await openDeck(page);
  await page.getByRole('tab',{name:'Statistics',exact:true}).click();
  const library=page.locator('#library-title');
  const myDecks=page.getByRole('button',{name:'My decks',exact:true});
  const expectLibrary=async()=>{
    await expect(library).toBeFocused();
    await expect(myDecks).toHaveAttribute('aria-current','page');
    await expect(page.locator('#deck-title')).toHaveCount(0);
  };
  await myDecks.press('Enter');await expectLibrary();
  await myDecks.click();await expectLibrary();
  for(const destination of ['Collection','Search cards','Settings']) {
    await openDeck(page);
    await page.getByRole('button',{name:destination,exact:true}).click();
    if(destination==='Search cards') {
      await page.getByRole('combobox',{name:'Track deck',exact:true}).selectOption('other-deck');
      await page.locator('#raw').fill('otag:ramp');
    }
    await myDecks.click();await expectLibrary();
  }
  const tracker=await page.evaluate(()=>JSON.parse(localStorage.getItem('arcana.explorer.v1')));
  expect(tracker.id).toBe('other-deck');
  await page.getByRole('button',{name:'Other Garden',exact:true}).click();
  await expect(page.locator('#deck-title')).toHaveText('Other Garden');
  await expect(page.locator('#deck-title')).toBeFocused();
  await page.getByRole('link',{name:'Arcana home — My decks',exact:true}).click();
  await expectLibrary();
  await page.getByLabel('Deck actions for Other Garden',{exact:true}).click();
  await page.getByRole('article',{name:'Other Garden',exact:true}).getByRole('button',{name:'Delete deck…',exact:true}).click();
  await page.getByRole('button',{name:'Delete Other Garden',exact:true}).click();
  await page.getByRole('button',{name:'Collection',exact:true}).click();
  await myDecks.click();await expectLibrary();
  await expect(page.getByRole('button',{name:'Other Garden',exact:true})).toHaveCount(0);
  await openDeck(page);await page.reload();
  await expect(library).toBeVisible();
  await page.evaluate(()=>{
    const key='arcana.workspace.v2',data=JSON.parse(localStorage.getItem(key));
    data.decks=[];
    localStorage.setItem(key,JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Collection',exact:true}).click();
  await myDecks.press('Enter');await expectLibrary();
  await expect(page.getByRole('heading',{name:'No decks yet.'})).toBeVisible();
});


test('enlarged text keeps navigation, deck actions and Statistics tools reachable',async({page,isMobile},testInfo)=>{
  await page.evaluate(()=>{
    const key='arcana.workspace.v2',data=JSON.parse(localStorage.getItem(key));
    data.decks[0].name='A long deck title with creatures, artifacts and enchantments for many new ideas'.padEnd(100,'x');
    localStorage.setItem(key,JSON.stringify(data));
  });
  await page.reload();
  await page.locator('.library-deck h2 button').click();
  await page.setViewportSize({width:isMobile?390:900,height:900});
  await page.addStyleTag({content:'.workspace-nav .nav-item,.stats-view :is(p,label,input,select,.stat-pair,th,td){font-size:28px}.stats-view h3{font-size:36px}'});
  await page.getByRole('tab',{name:'Statistics',exact:true}).click();
  expect(await page.locator('.stat-pair').first().evaluate(el=>getComputedStyle(el).fontSize)).toBe('28px');
  await noOverflow(page);
  await page.locator('#draw-count').focus();
  expect(await page.locator('#draw-count').evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.workspace-nav').getBoundingClientRect().bottom)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('statistics-enlarged.png')});
  await page.getByRole('button',{name:'Back to library',exact:true}).press('Enter');
  await expect(page.locator('#library-title')).toBeFocused();
  await page.screenshot({path:testInfo.outputPath('navigation-enlarged.png')});
  await noOverflow(page);
});
