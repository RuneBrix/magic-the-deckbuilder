import { test, expect } from '@playwright/test';
import { prepareApp } from './fixtures.mjs';
import { recommendationFixture } from '../test-support/recommendation-snapshot.mjs';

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
    const [bracket, budget, theme, type] = await panel.getByRole('combobox').evaluateAll(selects =>
      selects.map(select => select.getBoundingClientRect().top));
    expect(bracket).toBe(budget);
    expect(theme).toBe(type);
    expect(theme).toBeGreaterThan(bracket);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath('deck-recommendations.png'), fullPage: true });
});
