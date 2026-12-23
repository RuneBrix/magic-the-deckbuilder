import { test, expect } from '@playwright/test';
import { cards, prepareApp } from './fixtures.mjs';

const creature = { ...cards[1], name: 'New recommended creature with a long name // An equally long reverse face',
  id: '00000000-0000-4000-8000-000000000650', oracle_id: '00000000-0000-4000-8000-000000000651',
  layout: 'transform', image_uris: undefined, card_faces: [
    { name: 'New recommended creature with a long name', type_line: 'Creature', oracle_text: 'Draw a card.', image_uris: cards[1].image_uris },
    { name: 'An equally long reverse face', type_line: 'Creature', oracle_text: 'Gain 1 life.', image_uris: cards[2].image_uris },
  ] };
const spell = { ...cards[2], name: 'Another recommended spell', type_line: 'Sorcery', prices: {},
  id: '00000000-0000-4000-8000-000000000652', oracle_id: '00000000-0000-4000-8000-000000000653' };

async function openRecommendations(page) {
  await page.getByRole('button', { name: 'Smoke Garden', exact: true }).click();
  await page.getByRole('tab', { name: 'Deck Recommendations' }).click();
  return page.getByRole('tabpanel', { name: 'Deck Recommendations' });
}

test('Deck Recommendations filters published themes and shows the matching inclusion count', async ({ page }) => {
  await prepareApp(page);
  await page.route('**/api/deck-recommendations', route => route.fulfill({ json: {
    recommendations: [creature, spell].map(card => ({ oracleId: card.oracle_id, name: card.name, score: 0.4, card })),
    community: { total: 2, decks: [
      { name: 'Aura list', tags: ['auras'], url: 'https://cartheca.com/builder.html?deck=a', cards: [[creature.oracle_id, creature.name]] },
      { name: 'Hug list', tags: ['group hug'], url: 'https://cartheca.com/builder.html?deck=b', cards: [[spell.oracle_id, spell.name]] },
    ] },
  } }));
  const panel = await openRecommendations(page);
  const row = panel.getByRole('row', { name: /New recommended creature/ });
  await expect(row).toContainText('1 of 2 decks');
  const theme = panel.getByRole('combobox', { name: 'Published deck theme' });
  await theme.focus();
  await theme.selectOption('auras');
  await expect(row).toContainText('100%');
  await expect(row).toContainText('1 of 1 deck');
  await expect(panel.getByRole('row', { name: /Another recommended spell/ })).toHaveCount(0);
  await expect(theme).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Deck Recommendations ranks the live list, previews cards and adds one copy in place', async ({ page, isMobile }, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1600, height: 960 });
  await prepareApp(page);
  let requests = 0;
  await page.route('**/api/deck-recommendations', async route => {
    expect(route.request().postDataJSON()).toEqual({ commanders: ['Smoke Card 1'] });
    requests++;
    await route.fulfill({ json: { recommendations: [cards[1], creature, spell].map((card, index) => ({
      name: card.name, oracleId: card.oracle_id, score: [0.85, 0.6, 0.25][index], card,
    })) } });
  });
  const panel = await openRecommendations(page);
  await expect(panel.getByRole('link', { name: 'Recommander' })).toBeVisible();
  const creatureRow = panel.getByRole('row', { name: /New recommended creature/ });
  const spellRow = panel.getByRole('row', { name: /Another recommended spell/ });
  await expect(creatureRow).toContainText('0.6');
  await expect(creatureRow).toContainText('$1.50');
  const already = panel.getByRole('row', { name: /Smoke Card 2/ });
  await expect(already.getByRole('button', { name: /Smoke Card 2 is in Smoke Garden/ })).toBeDisabled();
  await expect(already).toContainText('In deck');

  if (!isMobile) {
    const preview = panel.getByRole('complementary', { name: 'Card preview' });
    const before = await creatureRow.boundingBox();
    await spellRow.hover();
    await expect(preview.getByRole('img', { name: spell.name })).toBeVisible();
    expect(await creatureRow.boundingBox()).toEqual(before);
    const width = await panel.boundingBox();
    const table = await panel.getByRole('table').boundingBox();
    const aside = await preview.boundingBox();
    expect(aside.x + aside.width).toBeGreaterThan(width.x + width.width - 4);
    expect(table.x + table.width).toBeLessThan(aside.x);
    await creatureRow.getByRole('button', { name: creature.name, exact: true }).focus();
    await expect(preview.getByRole('img', { name: creature.name })).toBeVisible();
    await preview.getByRole('button', { name: /^Flip / }).click();
    await expect(preview.getByRole('img', { name: creature.card_faces[1].name })).toBeVisible();
  }

  const type = panel.getByRole('combobox', { name: 'Card type', exact: true });
  await type.focus();
  await type.selectOption('Sorcery');
  await expect(type).toBeFocused();
  await expect(spellRow.getByRole('cell').first()).toHaveText('1');
  await expect(spellRow).toContainText('No quote');
  await expect(creatureRow).toHaveCount(0);
  await type.selectOption('');
  const sort = panel.getByLabel('Sort by');
  await sort.selectOption('type');
  await expect(creatureRow.getByRole('cell').first()).toHaveText('1');
  await sort.selectOption('name');
  await expect(spellRow.getByRole('cell').first()).toHaveText('1');
  await sort.selectOption('score');
  await panel.getByLabel('Card price (USD)').selectOption('200');
  await expect(spellRow).toHaveCount(0);
  await panel.getByLabel('Card price (USD)').selectOption('');

  const add = creatureRow.getByRole('button', { name: /Add New recommended creature/ });
  if (isMobile) await add.tap();
  else await add.click();
  const added = creatureRow.getByRole('button', { name: /New recommended creature.*is in Smoke Garden/ });
  await expect(added).toBeDisabled();
  await expect(added).toBeFocused();
  await expect(creatureRow).toContainText('In deck');
  const savedCopies = () => page.evaluate(name => JSON.parse(localStorage.getItem('arcana.workspace.v2')).decks[0].cards
    .filter(entry => entry.card.name === name).map(entry => [entry.qty, entry.zone, entry.finish]), creature.name);
  expect(await savedCopies()).toEqual([[1, 'main', 'regular']]);

  await page.addStyleTag({ content: 'html { font-size: 125%; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('#toast')).not.toHaveClass(/visible/);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath('recommendation-list.png'), fullPage: true });

  await panel.getByRole('combobox', { name: 'View', exact: true }).selectOption('grid');
  await expect(panel.getByRole('table')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /New recommended creature.*is in Smoke Garden/ })).toBeDisabled();
  const inspect = panel.getByRole('button', { name: `Inspect ${spell.name}` });
  await inspect.click();
  const details = page.getByRole('dialog', { name: spell.name + ' — Card details' });
  await expect(details.getByRole('button', { name: 'Add card to deck' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inspect).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath('recommendation-grid.png'), fullPage: true });
  expect(requests).toBe(1);

  await page.reload();
  const reopened = await openRecommendations(page);
  await expect(reopened.getByRole('row', { name: /New recommended creature/ })).toContainText('In deck');
  expect(await savedCopies()).toEqual([[1, 'main', 'regular']]);
});
