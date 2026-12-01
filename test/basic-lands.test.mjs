import assert from 'node:assert/strict';
import test from 'node:test';
import { basicLandContext, basicLandPlan, missingBasicPrintings, stageBasicLands } from '../public/basic-lands.js';

const card = (name, props = {}) => ({ id: name, oracle_id: name, name, object: 'card', type_line: 'Creature', cmc: 2,
  color_identity: [], mana_cost: '', legalities: { commander: 'legal', modern: 'legal' }, finishes: ['nonfoil', 'foil'], ...props });
const basic = (name, code, props = {}) => card(name, { type_line: 'Basic Land', cmc: 0,
  color_identity: code === 'C' ? [] : [code], produced_mana: [code], ...props });
const entry = (card, qty = 1, zone = 'main', extra = {}) => ({ card, qty, tags: ['Kept function'], zone, ...extra });
const deck = (cards, format = 'commander') => ({ id: 'garden', name: 'Garden', format, cards });
const mix = rows => Object.fromEntries(rows.filter(row => row.proposed).map(({ name, proposed }) => [name, proposed]));

test('basic-land optimizer balances demand against fixed sources and honors zone and identity scope', () => {
  const forest = basic('Forest', 'G');
  const snow = basic('Snow-Covered Island', 'U');
  const source = (name, produced_mana) => card(name, { type_line: 'Land', cmc: 0, produced_mana });
  const nonbasic = entry(source('Green source', ['G']), 23);
  const rainbow = entry(source('Any color', ['W', 'U', 'B', 'R', 'G']));
  const dual = entry(source('Dual source', ['U', 'G']));
  const commander = entry(card('Leader', { color_identity: ['G', 'U'], mana_cost: '{G/U}{U}{U}' }), 1, 'command');
  const mainSpell = entry(card('Green spell', { color_identity: ['G'], mana_cost: '{G}{G}', produced_mana: ['G'] }), 2);
  const side = entry(basic('Swamp', 'B'), 20, 'sideboard');
  const maybe = entry(basic('Mountain', 'R'), 20, 'maybeboard');
  const build = deck([nonbasic, rainbow, dual, commander, mainSpell, entry(forest, 6), entry(snow, 1), side, maybe]);
  const context = basicLandContext(build);
  assert.equal(context.nonbasic, 25);
  assert.equal(context.protectedBasics, 1);
  assert.equal(context.landCount, 32);
  assert.deepEqual(context.colors, ['U', 'G']);
  assert.deepEqual([context.demand.U, context.demand.G], [2.5, 4.5]);
  assert.deepEqual([context.sources.U, context.sources.G], [2, 26]);
  const plan = basicLandPlan(context, 36);
  assert.deepEqual(mix(plan), { Island: 10 });
  assert.deepEqual(missingBasicPrintings(build, plan), ['Island']);
  const island = basic('Island', 'U');
  const { staged, changes } = stageBasicLands(build, plan, [island]);
  assert.deepEqual(changes.map(({ card, delta }) => [card.name, delta]), [['Forest', -6], ['Island', 10]]);
  assert.equal(basicLandContext(staged).landCount, 36);
  assert.equal(basicLandContext(build).landCount, 32);
  assert.deepEqual(staged.cards.slice(0, -1), [nonbasic, rainbow, dual, commander, mainSpell, entry(snow, 1), side, maybe]);
  assert.throws(() => basicLandPlan(context, 25), /at least 26/);
  assert.throws(() => basicLandPlan(context, 36.5), /whole land count/);
});

test('single-color basics preserve surviving printings, finishes and functions', () => {
  const forest = basic('Forest', 'G');
  const original = entry(forest, 5, 'main', { finish: 'regular' });
  const foil = entry({ ...forest, id: 'other-forest' }, 4, 'main', { finish: 'foil', tags: ['Foil function'] });
  const build = deck([original, foil], 'modern');
  const context = basicLandContext(build);
  assert.deepEqual(mix(basicLandPlan(context, 9)), { Forest: 9 });
  assert.deepEqual(stageBasicLands(build, basicLandPlan(context, 9), []).changes, []);
  const reduced = stageBasicLands(build, basicLandPlan(context, 6), []);
  assert.deepEqual(reduced.staged.cards, [original, { ...foil, qty: 1 }]);
  assert.deepEqual(reduced.changes.map(({ finish, delta }) => [finish, delta]), [['foil', -3]]);
  const expanded = basicLandPlan(context, 12);
  assert.deepEqual(missingBasicPrintings(build, expanded), []);
  assert.deepEqual(stageBasicLands(build, expanded, []).staged.cards, [{ ...original, qty: 8 }, foil]);
  assert.throws(() => basicLandPlan(context, 501), /500-copy limit/);
});

test('colorless and incomplete decks verify printing legality before staging additions', () => {
  const leader = entry(card('Colorless leader', { mana_cost: '{2}{C}' }), 1, 'command');
  const missingData = entry(card('Unknown card', { mana_cost: undefined, object: undefined }));
  const build = deck([leader, missingData]);
  const context = basicLandContext(build);
  assert.equal(context.incomplete, true);
  const plan = basicLandPlan(context, 3);
  assert.deepEqual(mix(plan), { Wastes: 3 });
  const wastes = basic('Wastes', 'C');
  assert.throws(() => stageBasicLands(build, plan, [{ ...wastes, legalities: { commander: 'not_legal' } }]), /No verified Wastes/);
  assert.throws(() => stageBasicLands(build, plan, [{ ...wastes, name: 'Wastes of the Wild' }]), /No verified Wastes/);
  assert.deepEqual(stageBasicLands(build, plan, [wastes]).staged.cards.at(-1), { ...entry(wastes, 3), tags: ['Land'], finish: 'regular' });
  assert.throws(() => basicLandPlan(basicLandContext(deck([missingData])), 3), /Designate a commander/);
  assert.throws(() => basicLandPlan(basicLandContext(deck([], 'modern')), 3), /Add cards/);
});

test('basic-land optimizer assigns deterministic shares for hybrid, intensive and colorless costs', () => {
  const build = deck([
    entry(card('Hybrid spell', { color_identity: ['W', 'U'], mana_cost: '{W/U}{W}{W}{C}{2/U}' })),
  ], 'modern');
  const context = basicLandContext(build);
  assert.deepEqual([context.demand.W, context.demand.U, context.demand.C], [2.5, 1.5, 1]);
  assert.deepEqual(mix(basicLandPlan(context, 10)), { Plains: 5, Island: 3, Wastes: 2 });
  const tied = deck([entry(card('Hybrid', { color_identity: ['W', 'U'], mana_cost: '{W/U}' }))], 'modern');
  assert.deepEqual(mix(basicLandPlan(basicLandContext(tied), 3)), { Plains: 2, Island: 1 });
});
