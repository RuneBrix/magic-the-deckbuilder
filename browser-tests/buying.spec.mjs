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
    localStorage.setItem(key, JSON.stringify(data));
  }, key);
  await page.reload();
  await page.route('**/api/booster-sets', route => route.fulfill({ json: [
    { code:'new', name:'Strixhaven: School of Mages' },
    { code:'old', name:'Adventures in the Forgotten Realms' },
  ] }));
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
      {oracle_id:first,set:'new'}, {oracle_id:first,set:'new'}, {oracle_id:second,set:'plst'},
    ] : [{oracle_id:second,set:'new'}, {oracle_id:land,set:'old'}];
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
  expect(pages).toEqual([1,1,2,1,2]);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(before);

  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(panel.getByRole('button', { name:'Check again' })).toBeInViewport();
  await page.screenshot({path:testInfo.outputPath('buying.png'),fullPage:true});
});
