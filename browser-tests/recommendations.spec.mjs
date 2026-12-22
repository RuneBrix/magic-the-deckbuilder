import { test, expect } from '@playwright/test';
import { cards, prepareApp } from './fixtures.mjs';
import { recommendationFixture } from '../test-support/recommendation-snapshot.mjs';

test('Deck Recommendations loads ranked cards without a file and lets players inspect a suggestion', async ({ page }, testInfo) => {
  await prepareApp(page);
  const creature = { ...cards[1], name: 'New recommended creature with a long name // An equally long reverse face', id: 'new-creature', oracle_id: 'new-creature' };
  const sorcery = { ...cards[2], name: 'New recommended spell', id: 'new-spell', oracle_id: 'new-spell', type_line: 'Sorcery', prices: {} };
  let requests = 0;
  await page.route('**/api/deck-recommendations', async route => {
    expect(route.request().postDataJSON()).toEqual({ commanders: ['Smoke Card 1'] });
    requests++;
    await route.fulfill({ json: { recommendations: [cards[1], creature, sorcery].map((card, index) => ({
      name: card.name, oracleId: card.oracle_id, rank: index + 1, card,
    })) } });
  });
  await page.getByRole('button', { name: 'Smoke Garden', exact: true }).click();
  await page.getByRole('tab', { name: 'Deck Recommendations' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Deck Recommendations' });
  await expect(panel.getByRole('link', { name: 'Recommander' })).toBeVisible();
  await expect(panel.getByRole('row', { name: /New recommended creature/ })).toContainText('$1.50');
  await expect(panel.getByRole('row', { name: /Smoke Card 2/ })).toHaveCount(0);
  const type = panel.getByLabel('Card type');
  await type.focus();
  await type.selectOption('Sorcery');
  await expect(type).toBeFocused();
  const spell = panel.getByRole('row', { name: /New recommended spell/ });
  await expect(spell.getByRole('cell').first()).toHaveText('3');
  await expect(spell).toContainText('No quote');
  await expect(panel.getByRole('row', { name: /New recommended creature/ })).toHaveCount(0);
  await spell.getByRole('button', { name: 'New recommended spell' }).click();
  const details = page.getByRole('dialog', { name: /New recommended spell/ });
  await expect(details.getByRole('button', { name: 'Add card to deck' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(spell.getByRole('button', { name: 'New recommended spell' })).toBeFocused();
  await page.addStyleTag({ content: 'html { font-size: 125%; }' });
  await type.selectOption('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(panel.getByRole('button', { name: creature.name })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath('live-recommendations.png'), fullPage: true });
  expect(requests).toBe(1);
});

test('Deck Recommendations shows the cohort, filters and missing prices without overflowing', async ({ page, isMobile }, testInfo) => {
  await prepareApp(page);
  await page.getByRole('button', { name: 'Smoke Garden', exact: true }).click();
  const tab = page.getByRole('tab', { name: 'Deck Recommendations' });
  if (isMobile) await tab.tap();
  else {
    const cards = page.getByRole('tab', { name: 'Cards', exact: true });
    await cards.focus();
    await cards.press('ArrowRight');
    await expect(tab).toBeFocused();
  }
  const panel = page.getByRole('tabpanel', { name: 'Deck Recommendations' });
  await panel.getByLabel('Source').selectOption('snapshot');
  const picker = panel.locator('input[type=file]');
  await expect(panel).toContainText('Load a recommendation snapshot');
  const file = contents => ({
    name: 'snapshot.json', mimeType: 'application/json', buffer: Buffer.from(contents),
  });
  const upload = contents => picker.setInputFiles(file(contents));
  const snapshot = recommendationFixture('Smoke Card 1');
  const chooser = page.waitForEvent('filechooser');
  await panel.getByRole('button', { name: 'Load snapshot' }).click();
  await (await chooser).setFiles(file(JSON.stringify({ ...snapshot, expiresOn: snapshot.asOf })));
  await expect(panel).toContainText('3 matching decks');
  await expect(panel.getByRole('button', { name: 'Replace snapshot' })).toBeFocused();
  await expect(panel).toContainText('Snapshot out of date');
  await expect(panel.getByRole('row', { name: /New draw spell/ })).toContainText('No quote');
  const type = panel.getByLabel('Card type');
  await type.focus();
  await type.selectOption('Sorcery');
  await expect(type).toBeFocused();
  await expect(panel.getByRole('table').getByRole('row')).toHaveCount(2);
  await expect(panel.getByRole('row', { name: /New draw spell/ }).getByRole('cell').first()).toHaveText('3');
  await panel.getByLabel('Bracket').selectOption('2');
  await panel.getByLabel('Deck budget').selectOption('5000');
  await expect(panel.getByLabel('Theme').getByRole('option', { name: 'Ramp (1)' })).toHaveCount(1);
  await panel.getByLabel('Theme').selectOption('Draw');
  await expect(panel).toContainText('No decks match these filters');
  await upload('{');
  await expect(panel).toContainText('The previous snapshot is still displayed');
  await upload(JSON.stringify(snapshot));
  await expect(panel).toContainText('3 matching decks');
  await expect(panel).not.toContainText('Snapshot out of date');

  await page.addStyleTag({ content: 'html { font-size: 125%; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(panel.getByRole('rowheader', { name: /equally long reverse face/ })).toBeVisible();
  if (isMobile) {
    const [, bracket, budget, theme, type] = await panel.getByRole('combobox').evaluateAll(selects =>
      selects.map(select => select.getBoundingClientRect().top));
    expect(bracket).toBe(budget);
    expect(theme).toBe(type);
    expect(theme).toBeGreaterThan(bracket);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath('deck-recommendations.png'), fullPage: true });
});
