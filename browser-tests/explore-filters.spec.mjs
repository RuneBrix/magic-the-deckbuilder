import { test, expect } from '@playwright/test';
import { cards, chooseGuidedFilter, prepareApp } from './fixtures.mjs';
import { findTags } from '../public/core.js';

test.beforeEach(async ({ page }) => {
  await prepareApp(page);
  await page.getByRole('button', { name: 'Search cards', exact: true }).click();
});

test('function previews match submitted searches and stay aligned through loading', async ({ page, isMobile }, testInfo) => {
  const ramp = [cards[0], cards[1], { ...cards[1], id: cards[20].id }];
  const draw = [cards[1], cards[2], cards[3]];
  const matches = new Map([
    ['game:paper otag:ramp', ramp],
    ['game:paper (otag:ramp otag:draw)', ramp.filter(card => draw.some(other => other.oracle_id === card.oracle_id))],
    ['game:paper (otag:ramp OR otag:draw)', [...ramp, ...draw]],
    ['game:paper t:elf usd<5 otag:ramp', [cards[0]]],
    ['game:paper t:elf usd<5 otag:flicker', []],
    ['game:paper otag:flicker', [cards[4]]],
  ]);
  let releaseRamp;
  const waitForRamp = new Promise(resolve => { releaseRamp = resolve; });
  const requests = [];
  await page.route(/\/api\/search(?:-count)?\?/, async route => {
    const url = new URL(route.request().url()), q = url.searchParams.get('q');
    const count = url.pathname.endsWith('-count');
    requests.push({ q, count });
    if (count && q === 'game:paper otag:ramp') await waitForRamp;
    const data = [...new Map((matches.get(q) ?? []).map(card => [card.oracle_id, card])).values()];
    await route.fulfill({ json: count ? { total_cards: data.length } : { data, total_cards: data.length, has_more: false } });
  });
  const tools = page.locator('#search-tools-heading'), raw = page.locator('#raw');
  const lookup = page.getByLabel('Find a function');
  const candidate = slug => page.locator(`#tag-options [data-function-count="${slug}"]`);
  const add = slug => page.getByRole('button', { name: `Add ${slug} filter`, exact: true });
  const action = locator => isMobile ? locator.tap() : locator.press('Enter');
  const results = page.locator('#result-count');
  await page.locator('html').evaluate(node => { node.style.fontSize = '200%'; });
  await action(tools);
  await lookup.fill('ramp');
  await expect(candidate('ramp')).toHaveText('Checking matches…');
  if (!isMobile) await add('ramp').hover();
  await add('ramp').focus();
  const geometry = () => add('ramp').evaluate(node => {
    const boxes = [node, node.closest('.tag-choice'), document.querySelector('#search-output')];
    return boxes.map(element => {
      const {x,y,width,height} = element.getBoundingClientRect();
      return [x+scrollX,y+scrollY,width,height];
    });
  });
  const before = await geometry();
  releaseRamp();
  await expect(candidate('ramp')).toHaveText('2 matches');
  expect(await geometry()).toEqual(before);
  await expect(add('ramp')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  await expect(add('ramp')).toHaveAccessibleDescription('2 matches');
  await page.locator('.tag-choice').filter({ has: page.locator('[data-function-count="ramp"]') }).screenshot({ path: testInfo.outputPath('function-preview.png') });
  await action(add('ramp'));
  await expect(results).toHaveText('2 cards found');

  await lookup.fill('card draw');
  await expect(candidate('draw')).toHaveText('1 match');
  const related = page.getByRole('dialog', { name: 'Related functions' });
  const trigger = page.getByRole('button', { name: 'Browse draw relationships', exact: true });
  await action(trigger);
  await expect(related.locator('[data-function-count="draw"]')).toHaveText('1 match');
  await related.screenshot({ path: testInfo.outputPath('related-preview.png') });
  await action(related.getByRole('button', { name: 'Add filter', exact: true }));
  await expect(results).toHaveText('1 card found');
  await expect(lookup).toBeFocused();

  await action(page.getByRole('button', { name: 'Remove draw filter', exact: true }));
  await page.getByLabel('Combine functions by').selectOption('any');
  await expect(candidate('draw')).toHaveText('4 matches');
  await action(add('draw'));
  await expect(results).toHaveText('4 cards found');

  await raw.fill('t:elf usd<5');
  await lookup.fill('ramp');
  await expect(candidate('ramp')).toHaveText('1 match');
  await action(add('ramp'));
  await expect(results).toHaveText('1 card found');
  await raw.fill('t:elf usd<5');
  await lookup.fill('blink');
  await expect(candidate('flicker')).toHaveText('0 matches');
  await action(add('flicker'));
  await expect(results).toHaveText('0 cards found');
  for (const q of [...matches.keys()].slice(0, 5)) {
    expect(requests).toEqual(expect.arrayContaining([{q, count:true}, {q, count:false}]));
  }
});

test('function previews ignore old requests and stop counting during cooldown', async ({ page }) => {
  const calls = [];
  let finishOld;
  const hold = new Promise(resolve => { finishOld = resolve; });
  await page.route('**/api/search-count?**', async route => {
    const q = new URL(route.request().url()).searchParams.get('q');
    calls.push(q);
    if (q === 'game:paper otag:ramp') {
      await hold;
      await route.fulfill({ json: { total_cards: 2290 } });
    } else await route.fulfill({ status: 429, json: { error: 'Cooldown', retryAfter: 90 } });
  });
  const lookup = page.getByLabel('Find a function');
  const tools = page.locator('#search-tools-heading');
  await tools.press('Enter');
  await lookup.fill('ramp');
  await expect.poll(() => calls).toEqual(['game:paper otag:ramp']);
  await lookup.fill('blink');
  await lookup.fill('card draw');
  const draw = page.locator('#tag-options [data-function-count="draw"]');
  await expect(draw).toHaveText('Checking matches…');
  finishOld();
  await expect(draw).toHaveText('Count unavailable');
  await expect(lookup).toBeFocused();
  await lookup.fill('blink');
  await expect(page.locator('#tag-options [data-function-count="flicker"]')).toHaveText('Count unavailable');
  await tools.press('Enter');
  await tools.press('Enter');
  await expect(page.locator('#tag-options [data-function-count="flicker"]')).toHaveText('Count unavailable');
  await lookup.fill('ramp');
  await expect(page.locator('#tag-options [data-function-count="ramp"]')).toHaveText('2290 matches');
  expect(calls).toEqual(['game:paper otag:ramp', 'game:paper otag:draw']);
});

test('Explore keeps ten starter slots and a stable Selected functions area', async ({ page, isMobile }, testInfo) => {
  const raw = page.locator('#raw');
  const tools = page.locator('#search-tools-heading');
  await expect(page.locator('#applied-filter-summary')).toBeHidden();
  await tools.press('Enter');
  await expect(page.locator('#add-guided-filter')).toBeVisible();
  await expect(page.locator('.guided-family')).toHaveCount(0);
  const selections = page.locator('.selected-functions');
  await expect(selections.getByText('No functions selected.')).toBeVisible();
  await expect(selections.getByLabel('Combine functions by')).toBeDisabled();
  await expect(page.locator('#tag-match-count')).toBeHidden();
  await expect(page.locator('#function-tags')).not.toContainText(/starting points|Directly tagged cards/);

  const candidates = page.locator('.tag-choice [data-tag]');
  const geometry = () => page.locator('.search-panel-columns > section, .selected-functions, #tag-search, .tag-results')
    .evaluateAll(nodes => nodes.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [x + scrollX, y + scrollY, width, height];
    }));
  const before = await geometry();
  const initial = await candidates.evaluateAll(nodes => nodes.map(node => node.dataset.tag));
  expect(initial).toHaveLength(10);
  const starterBottomGap = await page.locator('#function-tags').evaluate(panel =>
    panel.getBoundingClientRect().bottom - panel.querySelector('.tag-options').getBoundingClientRect().bottom);
  expect(starterBottomGap).toBeLessThanOrEqual(20);
  for (const slot of [0, 1, 2, 3, 4]) {
    const add = candidates.nth(slot);
    const selected = await add.getAttribute('data-tag');
    await add.scrollIntoViewIfNeeded();
    const scrollBefore = await page.evaluate(() => scrollY);
    if (isMobile) await add.tap(); else await add.press('Enter');
    const chip = selections.getByRole('button', { name: `Remove ${selected} filter`, exact: true });
    await expect(chip).toBeAttached();
    if (slot === 0) {
      const clear = selections.getByRole('button', { name: 'Clear function filters' });
      const [chipBox, clearBox] = await Promise.all([chip.boundingBox(), clear.boundingBox()]);
      expect(clearBox.y - (chipBox.y + chipBox.height)).toBeLessThanOrEqual(16);
    }
    await expect(candidates).toHaveCount(10);
    await expect(add).not.toHaveAttribute('data-tag', selected);
    await expect(add).toBeFocused();
    expect(await geometry()).toEqual(before);
    expect(await page.evaluate(() => scrollY)).toBeCloseTo(scrollBefore, 0);
  }
  await selections.getByRole('button', { name: 'Clear function filters' }).click();
  await expect(selections.getByText('No functions selected.')).toBeVisible();
  expect(await geometry()).toEqual(before);
  await page.locator('#search-tools').evaluate(panel => panel.scrollIntoView({ block: 'end' }));
  await page.screenshot({ path: testInfo.outputPath('search-tools-bottom.png') });
  await raw.fill('usd<5 (otag:ramp OR otag:draw)');
  await expect(selections).toBeVisible();
  await expect(selections.getByLabel('Combine functions by')).toHaveValue('any');
  await selections.getByRole('button', { name: 'Remove ramp filter', exact: true }).press('Enter');
  await expect(raw).toHaveValue('usd<5 otag:draw');
  await selections.getByRole('button', { name: 'Remove draw filter', exact: true }).press('Enter');
  await expect(selections.getByText('No functions selected.')).toBeVisible();
  await expect(page.getByLabel('Find a function')).toBeFocused();
  await expect(raw).toHaveValue('usd<5');
  await page.locator('#function-tags').screenshot({ path: testInfo.outputPath('function-empty.png') });
  await tools.press('Enter');
  await tools.press('Enter');
  await expect(selections.getByText('No functions selected.')).toBeVisible();
  await expect(page.getByText('About function data', { exact: true })).toHaveCount(0);
});

test('one disclosure exposes both applied summaries when collapsed', async ({ page }, testInfo) => {
  const raw = page.locator('#raw');
  const tools = page.locator('#search-tools-heading');
  const filterSummary = page.locator('#applied-filter-summary');
  const functionSummary = page.locator('#applied-function-summary');
  await expect(tools).toHaveAccessibleDescription('');
  await raw.fill('otag:ramp');
  await expect(filterSummary).toBeHidden();
  await expect(tools).toHaveAccessibleDescription('Functions · Ramp');
  await raw.fill('t:elf (o:draw OR o:discard mv<=3) usd<5 otag:ramp otag:draw otag:very-long-unlisted-function-name');
  await expect(tools).toHaveAccessibleName('Filters and functions');
  await expect(tools).toHaveAccessibleDescription(/Filters · Types · 2 query-only expressions Functions · ramp.*draw.*very long unlisted function name/i);
  await expect(filterSummary).toBeVisible();
  await expect(functionSummary).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('collapsed-search-summaries.png') });
  await tools.press('Enter');
  await expect(tools).toHaveAccessibleDescription('');
  await expect(filterSummary).toBeHidden();
  await expect(functionSummary).toBeHidden();
  const add = page.locator('#add-guided-filter');
  await add.click();
  const picker = page.getByRole('group', { name: 'Filter types', exact: true });
  await expect(picker.locator('[data-guided-choice="oracle"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await expect(page.locator('#query-notes')).toContainText('Query-only expressions');
  await expect(page.locator('#selected-functions').getByRole('button', { name: 'Remove ramp filter' })).toBeVisible();
  await tools.press('Space');
  await expect(filterSummary).toBeVisible();
  await expect(functionSummary).toBeVisible();
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(filterSummary).toBeHidden();
  await expect(functionSummary).toBeHidden();
});

test('Add a filter opens an anchored menu and fills the next reserved slot', async ({ page, isMobile }, testInfo) => {
  const queries = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/search') queries.push(url.searchParams.get('q'));
  });
  const raw = page.locator('#raw');
  const toggle = page.locator('#search-tools-heading');
  const add = page.locator('#add-guided-filter');
  const panels = page.locator('.search-panel-columns > section');
  const boxes = () => panels.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
  await toggle.press('Enter');
  await toggle.press('Tab');
  await expect(add).toBeFocused();
  const layoutPosition = locator => locator.evaluate(element => {
    const { x, y, width } = element.getBoundingClientRect();
    return { x: x + scrollX, y: y + scrollY, width };
  });
  const beforeOpen = await boxes();
  await expect(add).toHaveAccessibleName('Add a filter');
  await add.press('ArrowDown');
  const menu = page.getByRole('group', { name: 'Filter types', exact: true });
  await expect(menu).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const [menuBox, labelBox] = await Promise.all([menu.boundingBox(), add.locator('.add-guided-filter-label').boundingBox()]);
  expect(menuBox.y).toBeCloseTo(labelBox.y + labelBox.height + 4, 0);
  expect(menuBox.x + menuBox.width / 2).toBeCloseTo(labelBox.x + labelBox.width / 2, 0);
  expect((await boxes()).map(({ width, height }) => [width, height])).toEqual(beforeOpen.map(({ width, height }) => [width, height]));
  await expect(menu.getByRole('button', { name: 'Card name', exact: true })).toBeFocused();
  await menu.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('filter-dropdown.png') });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(add).toBeFocused();
  if (isMobile) await add.tap(); else await add.click();
  await expect(menu).toBeVisible();
  await raw.click();
  await expect(menu).toBeHidden();
  await expect(raw).toBeFocused();
  const order = [];
  for (const [family, firstField] of [
    ['name', 'name'], ['type', 'types'], ['keyword', 'keywords'], ['mv', 'mv-op-0'], ['colors', 'color-target'],
    ['oracle', 'oracle-mode-0'], ['activation', 'activation-kind'], ['cost', 'cost-symbol-0'], ['legal', 'legal'],
  ]) {
    const slot = await layoutPosition(add);
    await chooseGuidedFilter(page, family);
    order.push(family);
    const filter = page.locator(`[data-guided-family="${family}"]`);
    await expect(filter.locator(`[name="${firstField}"]`)).toBeFocused();
    expect(await layoutPosition(filter)).toEqual(slot);
    expect(await page.locator('.guided-family').evaluateAll(nodes => nodes.map(node => node.dataset.guidedFamily))).toEqual(order);
  }
  await expect(page.locator('.guided-family > summary')).toHaveCount(0);
  await expect(add).toHaveCount(0);
  await expect(raw).toHaveValue('');
  expect(queries).toEqual([]);
  const [filters, functions] = await boxes();
  if (isMobile) {
    expect(functions.y).toBeGreaterThanOrEqual(filters.bottom - 1);
  } else {
    expect(functions.y).toBeCloseTo(filters.y, 0);
    expect(functions.height).toBeCloseTo(filters.height, 0);
    expect(functions.width).toBeCloseTo(filters.width, 0);
    expect(functions.x - filters.right).toBeGreaterThanOrEqual(12);
    const columns = await page.locator('.guided-grid').evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(' ').filter(width => width !== '0px').length);
    expect(columns).toBe(2);
    await page.setViewportSize({ width: 820, height: 900 });
    const [stackedFilters, stackedFunctions] = await boxes();
    expect(stackedFunctions.y).toBeGreaterThanOrEqual(stackedFilters.bottom - 1);
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('on-demand-filters.png'), fullPage: true });

  await raw.fill('otag:ramp    usd<5');
  await page.getByRole('button', { name: 'Remove card name filter', exact: true }).press('Enter');
  await expect(add).toBeFocused();
  await expect(add).toBeEnabled();
  await expect(raw).toHaveValue('otag:ramp    usd<5');
  expect(queries).toEqual([]);
  await raw.fill('(t:elf OR keyword:flying) f:modern otag:ramp usd<5');
  await expect(page.getByLabel('Legal in format')).toHaveValue('modern');
  await expect(page.locator('[name="types"]')).toBeDisabled();
  await page.getByRole('button', { name: 'Clear all guided filters', exact: true }).click();
  await expect(add).toBeFocused();
  await expect(raw).toHaveValue('(t:elf OR keyword:flying) otag:ramp usd<5');
  await expect(page.locator('.guided-family')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove ramp filter', exact: true })).toBeVisible();
  await raw.fill('(name:unfinished');
  await expect(add).toBeDisabled();
  await expect(page.locator('#query-error')).toContainText('Guided edits are paused');
});

test('Find a function excludes selections and recovers from an empty last page', async ({ page, isMobile }) => {
  const matches = findTags('ramp');
  const selected = matches.slice(0, matches.length - 11);
  const last = matches.at(-1).id;
  const raw = page.locator('#raw');
  await raw.fill(['t:artifact', ...selected.map(tag => `otag:${tag.id}`)].join(' '));
  await page.locator('#search-tools-heading').press('Enter');
  const lookup = page.getByLabel('Find a function', { exact: true });
  const pager = page.locator('#tag-page');
  await lookup.fill('ramp');
  await expect(page.locator('#tag-match-count')).toHaveText('11 matching tags');
  await pager.selectOption('2');
  const candidate = page.getByRole('button', { name: `Add ${last} filter`, exact: true });
  await expect(candidate).toHaveText('Add');
  const card = candidate.locator('xpath=../..');
  const related = card.getByRole('button', { name: `Browse ${last} relationships`, exact: true });
  await expect(related).toHaveText('Related');
  await expect(related.locator('svg')).toBeVisible();
  if (isMobile) await candidate.tap(); else await candidate.press('Enter');
  await expect(lookup).toBeFocused();
  await expect(pager).toHaveCount(0);
  await expect(page.locator('.tag-options li')).toHaveCount(10);
  await expect(candidate).toHaveCount(0);
  const chip = page.getByRole('button', { name: `Remove ${last} filter`, exact: true });
  await chip.press('Enter');
  await expect(lookup).toBeFocused();
  await pager.selectOption('2');
  await expect(candidate).toBeVisible();
  await raw.fill(`otag:${findTags('connive')[0].id}`);
  await lookup.fill('connive');
  await expect(page.getByText('All matching functions are selected.')).toBeVisible();
  await expect(page.getByRole('button', { name: /unlisted function/ })).toHaveCount(0);
});

test('Explore leaves scroll room for filters before a search and retains results until clear', async ({ page }, testInfo) => {
  const queries = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/search') queries.push(url.searchParams.get('q'));
  });
  const raw = page.locator('#raw');
  const search = page.locator('#search-submit');
  const idle = page.locator('#results-area[data-state="initial"]');
  const prompt = idle.getByText('Add a query to view search results here', { exact: true });
  await expect(prompt).toBeVisible();
  await expect(idle.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  await expect(idle).toHaveCSS('border-top-width', '1px');
  await expect(page.getByRole('button', { name: 'Search with these filters' })).toHaveCount(0);
  await search.click();
  await raw.fill('   ');
  await raw.press('Enter');
  await expect(prompt).toBeVisible();
  await page.locator('#search-tools-heading').press('Enter');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(prompt).toBeInViewport();
  expect(await page.locator('#search-tools').evaluate(node => node.getBoundingClientRect().bottom / innerHeight)).toBeLessThan(0.65);
  const promptGeometry = () => idle.evaluate(area => {
    const box = area.getBoundingClientRect();
    const line = area.querySelector('p');
    const promptBox = line.getBoundingClientRect();
    return {
      offset: Math.abs(box.top + box.height / 2 - promptBox.top - promptBox.height / 2),
      size: parseFloat(getComputedStyle(line).fontSize),
    };
  });
  const normal = await promptGeometry();
  expect(normal.offset).toBeLessThan(2);
  expect(normal.size).toBeGreaterThanOrEqual(24);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  await page.screenshot({ path: testInfo.outputPath('idle-search-space.png') });
  await page.locator('html').evaluate(node => {
    node.style.fontSize = `${parseFloat(getComputedStyle(node).fontSize) * 2}px`;
  });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(prompt).toBeInViewport();
  const large = await promptGeometry();
  expect(large.offset).toBeLessThan(2);
  expect(large.size).toBeCloseTo(normal.size * 2, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  await page.locator('html').evaluate(node => { node.style.removeProperty('font-size'); });
  await raw.fill('(t:elf');
  await raw.press('Enter');
  await expect(page.locator('#query-error')).toContainText('Guided edits are paused');
  await raw.fill('otag:ramp');
  await raw.press('Enter');
  await expect(page.locator('.card-tile')).toHaveCount(3);
  await expect(idle).toHaveCount(0);
  await raw.fill('');
  await search.click();
  await expect(page.locator('.card-tile')).toHaveCount(3);
  await expect(page.locator('.query-stale')).toContainText('previous query');
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await search.click();
  await expect(prompt).toBeVisible();
  expect(queries).toEqual(['game:paper otag:ramp']);
});

test('Explore pins the query within setup and leaves results and focused controls reachable', async ({ page }, testInfo) => {
  let finishFirstPage;
  const firstPage = new Promise(resolve => { finishFirstPage = resolve; });
  await page.route('**/api/search?*', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('q') === 'no-matches') {
      await route.fulfill({ status: 404, json: { error: 'No cards' } });
      return;
    }
    const next = Number(url.searchParams.get('page')) > 1;
    if (!next) await firstPage;
    await route.fulfill({ json: { data: next ? cards.slice(24) : cards.slice(0, 24), total_cards: 40, has_more: !next } });
  });
  const raw = page.locator('#raw');
  const queryForm = page.locator('#search-form');
  const tools = page.locator('#search-tools-heading');
  const results = page.locator('#search-output');
  const geometry = () => page.evaluate(() => ({
    form: document.querySelector('#search-form').getBoundingClientRect().toJSON(),
    nav: document.querySelector('.workspace-nav').getBoundingClientRect().bottom,
    results: document.querySelector('#search-output').getBoundingClientRect().top,
  }));
  const assertPinned = async () => {
    await expect.poll(async () => {
      const { form, nav } = await geometry();
      return Math.abs(form.top - nav);
    }).toBeLessThan(2);
  };
  await raw.fill('t:elf otag:ramp otag:draw usd<5');
  await tools.press('Enter');
  await page.evaluate(() => window.scrollTo(0, 0));
  const original = (await geometry()).form.top;
  await page.evaluate(() => {
    window.scrollTo(0, document.querySelector('#search-form').getBoundingClientRect().top + scrollY + 150);
  });
  await assertPinned();
  await raw.fill('(t:elf');
  await expect(queryForm.locator('#query-error')).toContainText('Guided edits are paused');
  await expect(queryForm.locator('#query-error')).toBeInViewport();
  await assertPinned();
  await raw.fill('t:elf otag:ramp otag:draw usd<5');
  await expect(queryForm.locator('#query-error')).toBeEmpty();
  await raw.press('Enter');
  await expect(results.locator('[data-state="loading"]')).toBeVisible();
  await assertPinned();
  finishFirstPage();
  await expect(results.locator('.card-tile')).toHaveCount(24);
  await assertPinned();
  await page.screenshot({ path: testInfo.outputPath('sticky-search-setup.png') });
  await results.locator('.card-tile').last().scrollIntoViewIfNeeded();
  await expect.poll(async () => (await geometry()).form.bottom).toBeLessThan((await geometry()).nav);
  await results.getByRole('button', { name: /more/i }).click();
  await expect(results.locator('.card-tile')).toHaveCount(40);
  const boundary = await geometry();
  expect(boundary.form.bottom).toBeLessThanOrEqual(boundary.results + 1);

  await page.evaluate(() => {
    const setup = document.querySelector('.search-setup');
    window.scrollTo(0, setup.getBoundingClientRect().top + scrollY + 150);
  });
  await assertPinned();
  await queryForm.locator('.reset-query').focus();
  await page.keyboard.press('Tab');
  const notes = page.locator('#query-notes summary');
  await expect(notes).toBeFocused();
  await expect.poll(async () => {
    const { form, nav } = await geometry();
    return (await notes.boundingBox()).y - Math.max(form.bottom, nav);
  }).toBeGreaterThanOrEqual(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(async () => Math.abs((await geometry()).form.top - original)).toBeLessThan(2);
  await raw.fill('no-matches');
  await raw.press('Enter');
  await expect(results.locator('[data-state="no-match"]')).toBeVisible();
});

test('populated guided filters leave room for focus rings and reachable repeated values', async ({ page }, testInfo) => {
  const query = '(t:creature OR t:elf OR t:druid OR t:legendary) -t:artifact (keyword:flying OR keyword:trample) (mv>=1 mv<=8) (o:"draw a card" fo:"add mana") (m>={U} m>={G}) otag:ramp usd<5';
  const raw = page.locator('#raw');
  await raw.fill(query);
  await page.locator('#search-tools-heading').press('Enter');
  await chooseGuidedFilter(page, 'colors');
  for (const family of ['mv', 'oracle', 'cost']) {
    const panel = page.locator(`[data-guided-family="${family}"]`);
    for (let i = 0; i < 5; i++) await panel.locator(`[data-add-filter="${family}"]`).click();
    const rows = panel.locator('.repeatable-filter-row');
    const positions = await rows.evaluateAll(nodes => nodes.map(el => {
      const rect = el.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    }));
    const inputs = panel.locator(`input[name^="${family}-"]`);
    for (const index of [0, 3, 6]) {
      const input = inputs.nth(index);
      await input.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(input).toBeFocused();
      const clipped = await input.evaluate(el => {
        const rect = el.getBoundingClientRect(), style = getComputedStyle(el);
        const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        const list = el.closest('.filter-rows'), box = list.getBoundingClientRect();
        return rect.left - ring < box.left - .5 || rect.right + ring > box.right + .5
          || rect.top - ring < box.top - .5 || rect.bottom + ring > box.bottom + .5;
      });
      expect(clipped, `${family} row ${index + 1} clips its focus outline`).toBe(false);
      await expect(input).toHaveCSS('outline-style', 'solid');
    }
    expect(positions[1].top - positions[0].bottom).toBeGreaterThanOrEqual(12);
    await inputs.last().fill(family === 'oracle' ? 'whenever ~ attacks' : '2');
    await expect(inputs.last()).toHaveValue(family === 'oracle' ? 'whenever ~ attacks' : '2');
    await panel.locator('[data-remove-filter]').last().press('Enter');
    await expect(rows).toHaveCount(6);
  }
  await expect(raw).toHaveValue(query);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#filter-heading-cost').scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('populated-filter-focus.png'), fullPage: true });
});

test('guided filters reflow at intermediate widths and enlarged text without changing the query', async ({ page, isMobile }, testInfo) => {
  test.skip(isMobile, 'Desktop reflow and zoom; phone interaction is covered separately.');
  const query = 't:"an extremely long custom type name for testing selected chips" (mv>=2 mv<=6) o:"whenever ~ attacks, draw a card" m>={U} otag:ramp';
  const raw = page.locator('#raw');
  await raw.fill(query);
  await page.locator('#search-tools-heading').press('Enter');
  const evidence = [];
  for (const width of [1920, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const zoom = width === 1280 ? 2 : 1;
    await page.evaluate(zoom => document.documentElement.style.zoom = zoom, zoom);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator('.filter-rows').evaluateAll(nodes => nodes.every(el => el.scrollWidth <= el.clientWidth))).toBe(true);
    expect(await page.locator('.guided-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBeLessThanOrEqual(2);
    await expect(raw).toHaveValue(query);
    const phrase = page.locator('[name="oracle-0"]');
    await phrase.focus();
    await expect(phrase).toBeFocused();
    const entry = page.locator('[data-guided-family="oracle"]');
    evidence.push({ width, zoom, columns: await page.locator('.guided-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns) });
    await entry.screenshot({ path: testInfo.outputPath(`oracle-${width}-${zoom}x.png`) });
  }
  await testInfo.attach('reflow-evidence', { body: JSON.stringify(evidence), contentType: 'application/json' });
  await raw.fill('(t:creature');
  await expect(page.locator('#query-error')).toContainText('Guided edits are paused');
  await expect(raw).toHaveValue('(t:creature');
});
