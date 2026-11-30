import { test, expect } from '@playwright/test';
import { prepareApp, cards } from './fixtures.mjs';

test('Buying ranks complete set matches and handles cancellation, retry and missing data', async ({ page, isMobile }, testInfo) => {
  await prepareApp(page);
  const key = 'arcana.workspace.v2';
  await page.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key));
    const deck = data.decks[0];
    deck.cards = deck.cards.slice(0, 7);
    deck.cards[1].qty = 500;
    deck.cards[2].card.type_line = 'Basic Snow Land — Forest';
    deck.cards[3].zone = 'sideboard';
    deck.cards[4].zone = 'maybeboard';
    deck.cards[5].card.type_line = 'Land';
    deck.cards[1].card.name = 'A long double-faced deck card name // A second face with a long title';
    localStorage.setItem(key, JSON.stringify(data));
  }, key);
  await page.reload();
  const extraSets = Array.from({length:16}, (_, index) => {
    const number = String(index + 1).padStart(2, '0');
    return {code:'x'+number,name:'Test Set '+number};
  });
  await page.route('**/api/booster-sets', route => route.fulfill({ json: [
    { code:'new', name:'Strixhaven: School of Mages' },
    { code:'old', name:'Adventures in the Forgotten Realms' },
    ...extraSets,
  ] }));
  const firstArt = 'https://cards.scryfall.io/normal/new-first.jpg';
  const secondArt = 'https://cards.scryfall.io/normal/new-second.jpg';
  const first = cards[0].oracle_id, second = cards[1].oracle_id, land = cards[5].oracle_id, absent = cards[6].oracle_id;
  const pages = [];
  let release, hold = new Promise(resolve => { release = resolve; });
  await page.route('**/api/printing-scan?**', async route => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('scope')).toBe('sets');
    expect(params.get('oracles').split(',')).toEqual([first,second,land,absent]);
    const number = Number(params.get('page'));
    pages.push(number);
    if (pages.length === 1) await hold;
    if (pages.length === 3) {
      await route.fulfill({ status:503, json:{error:'Printing lookup unavailable.'} });
      return;
    }
    const data = number === 1 ? [
      {oracle_id:first,set:'new',lang:'en',image:firstArt}, {oracle_id:first,set:'new'}, {oracle_id:second,set:'plst'},
    ] : [{oracle_id:second,set:'new',image:secondArt}, {oracle_id:land,set:'old'},
      ...extraSets.map(({code})=>({oracle_id:first,set:code}))];
    await route.fulfill({ json:{ data, has_more:number === 1 } });
  });
  const activate = control => isMobile ? control.tap() : control.press('Enter');
  await page.getByRole('button', { name:'Smoke Garden', exact:true }).click();
  const costs = page.getByRole('tab', { name:'Ownership & costs' });
  await costs.focus();
  await costs.press('ArrowRight');
  await expect(page.getByRole('tab', { name:'Buying' })).toBeFocused();
  const panel = page.getByRole('tabpanel', { name:'Buying' });
  await expect(panel).toContainText('Main deck and Command zone');
  const before = await page.evaluate(key => localStorage.getItem(key), key);

  const request = page.waitForRequest('**/api/printing-scan?**');
  await activate(panel.getByRole('button', { name:'Check booster sets' }));
  await request;
  await expect(panel.getByRole('status')).toContainText('Checked 0 of 4');
  const cancel = panel.getByRole('button', { name:'Cancel check' });
  await expect(cancel).toBeFocused();
  await activate(cancel);
  await expect(panel.getByRole('status')).toContainText('cancelled');
  release();
  const retry = panel.getByRole('button', { name:'Retry check' });
  await activate(retry);
  await expect(panel.getByRole('alert')).toContainText('Printing lookup unavailable');
  await expect(panel.getByRole('table')).toHaveCount(0);
  await activate(retry);
  await expect(panel.getByRole('row').nth(1)).toHaveText(/Strixhaven.*NEW\s*2/);
  await expect(panel.getByRole('row').nth(2)).toHaveText(/Forgotten Realms.*OLD\s*1/);
  await expect(panel).toContainText('Printing data unavailable for 1 card.');

  const list = panel.getByRole('table', {name:'Booster set overlap'});
  const matches = panel.locator('#buying-matches');
  const older = list.getByRole('button', {name:/Forgotten Realms/});
  const newer = list.getByRole('button', {name:/Strixhaven/});
  await expect(newer).toHaveAttribute('aria-pressed','true');
  await expect(matches.getByRole('heading')).toHaveText('Strixhaven: School of Mages');
  await expect(matches.getByRole('listitem')).toHaveText([
    'A long double-faced deck card name // A second face with a long title',
    'Smoke Card 1',
  ]);
  expect(await matches.locator('img').evaluateAll(imgs=>imgs.map(img=>img.getAttribute('src')))).toEqual([secondArt,firstArt]);
  const setBox = await panel.locator('.buying-sets').boundingBox(), cardBox = await matches.boundingBox();
  if(isMobile) expect(cardBox.y).toBeGreaterThan(setBox.y + setBox.height);
  else {
    expect(cardBox.x).toBeGreaterThan(setBox.x + setBox.width);
    expect(cardBox.width).toBeGreaterThan(setBox.width);
    const beforeHover = await older.boundingBox();
    await newer.hover();
    expect(await older.boundingBox()).toEqual(beforeHover);
  }
  await activate(older);
  await expect(older).toBeFocused();
  await expect(older).toHaveAttribute('aria-pressed','true');
  await expect(newer).toHaveAttribute('aria-pressed','false');
  await expect(matches.getByRole('heading')).toHaveText('Adventures in the Forgotten Realms');
  await expect(matches.getByRole('listitem')).toHaveText(['Artwork unavailable Smoke Card 6']);
  const last = list.getByRole('button', {name:/Test Set 16/});
  await last.scrollIntoViewIfNeeded();
  const position = await panel.locator('.buying-sets').evaluate(element=>element.scrollTop);
  expect(position).toBeGreaterThan(0);
  await activate(last);
  await expect(matches.getByRole('listitem')).toHaveText(['Artwork unavailable Smoke Card 1']);
  expect(await panel.locator('.buying-sets').evaluate(element=>element.scrollTop)).toBe(position);
  await page.getByRole('tab', {name:'Statistics', exact:true}).click();
  await page.getByRole('tab', {name:'Buying', exact:true}).click();
  await expect(last).toHaveAttribute('aria-pressed','true');
  await expect(matches.getByRole('heading')).toHaveText('Test Set 16');
  await activate(newer);
  expect(pages).toEqual([1,1,2,1,2]);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(before);
  await page.screenshot({path:testInfo.outputPath('buying.png'),fullPage:true});

  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(matches.getByRole('listitem')).toHaveCount(2);
  await page.screenshot({path:testInfo.outputPath('buying-enlarged.png'),fullPage:true});
});
