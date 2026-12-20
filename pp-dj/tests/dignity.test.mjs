// Dignity score / workstation skill matrix rules (run: npm run test:dignity)
import assert from 'assert';
import * as D from '../public/js/lib/dignity.js';
let n = 0; const t = (name, f) => { f(); n++; console.log('  ✓', name); };

const emp = { id: 'E1', plantId: 'P1', departmentId: 'D1', sectionId: 'S1' };
const ws = (id, o = {}) => ({ id, plantId: 'P1', departmentId: 'D1', sectionId: 'S1', name: id, code: id, category: 2, active: true, ...o });
const th = (id, o = {}) => ({ id, plantId: 'ALL', name: id, category: 1, active: true, ...o });
const wr = (w, score, date = '2026-05-01') => ({ employeeId: 'E1', workstationId: w, score, date });
const tr = (x, score, date = '2026-05-01') => ({ employeeId: 'E1', topicId: x, score, date });
const FY = D.fyRange(2026, 4), opt = { from: FY.from, to: FY.to, today: '2026-12-20' };

t('financial year range runs 1-Apr to 31-Mar', () => { const r = D.fyRange(2022, 4); assert.strictEqual(r.from, '2022-04-01'); assert.strictEqual(r.to, '2023-03-31'); assert.strictEqual(r.keys.length, 12); assert.strictEqual(r.keys[0], '2022-04'); assert.strictEqual(D.fyRange(2024, 4).to, '2025-03-31'); });

t('sample sheet: practical 99, theory 97 → dignity score 98', () => {
  const W = ['w1', 'w2', 'w3'].map(i => ws(i)), T = ['t1', 't2', 't3'].map(i => th(i));
  const r = D.compute(emp, { workstations: W, topics: T, wsRecs: [wr('w1', 100), wr('w2', 100), wr('w3', 97)], thRecs: [tr('t1', 100), tr('t2', 100), tr('t3', 91)] }, opt);
  assert.strictEqual(r.P, 99); assert.strictEqual(r.T, 97); assert.strictEqual(r.dignity, 98);
});
t('100 % in every workstation and topic of the section → dignity 100', () => {
  const W = ['w1', 'w2'].map(i => ws(i)), T = [th('t1')];
  assert.strictEqual(D.compute(emp, { workstations: W, topics: T, wsRecs: [wr('w1', 100), wr('w2', 100)], thRecs: [tr('t1', 100)] }, opt).dignity, 100);
});
t('workstations / topics not yet assessed count as 0 (employee must cover the whole section)', () => {
  const W = Array.from({ length: 10 }, (_, i) => ws('w' + i)), T = [th('t1'), th('t2')];
  const r = D.compute(emp, { workstations: W, topics: T, wsRecs: [wr('w0', 100), wr('w1', 100), wr('w2', 100)], thRecs: [tr('t1', 100), tr('t2', 100)] }, opt);
  assert.strictEqual(r.P, 30); assert.strictEqual(r.T, 100); assert.strictEqual(r.dignity, 65); assert.deepStrictEqual(r.coverage, { ws: 3, wsTotal: 10, th: 2, thTotal: 2 });
});
t('Latest vs All toggle: 80, 90, 100 → latest 100, all 90; per item and in the dignity score', () => {
  const data = { workstations: [ws('w1')], topics: [], wsRecs: [wr('w1', 80, '2026-04-10'), wr('w1', 100, '2026-09-10'), wr('w1', 90, '2026-06-10')], thRecs: [] };
  assert.strictEqual(D.compute(emp, data, { ...opt, basis: 'latest' }).practical[0].score, 100);
  const a = D.compute(emp, data, { ...opt, basis: 'all' }); assert.strictEqual(a.practical[0].score, 90); assert.strictEqual(a.practical[0].count, 3); assert.strictEqual(a.dignity, 90);
});
t('only assessments inside the selected financial year are used', () => {
  const data = { workstations: [ws('w1')], topics: [], wsRecs: [wr('w1', 60, '2026-03-31'), wr('w1', 80, '2026-04-01'), wr('w1', 40, '2027-04-01')], thRecs: [] };
  assert.strictEqual(D.compute(emp, data, { ...opt, basis: 'all' }).practical[0].score, 80);
  assert.strictEqual(D.compute(emp, { ...data, wsRecs: [wr('w1', 60, '2026-03-31')] }, opt).practical[0].score, null);
});
t('only workstations / topics of the employee’s plant, department and section apply (blank = all)', () => {
  const W = [ws('a'), ws('b', { departmentId: 'D2' }), ws('c', { sectionId: 'S2' }), ws('d', { sectionId: '' }), ws('e', { plantId: 'P2' }), ws('f', { plantId: 'ALL' }), ws('g', { active: false })];
  assert.deepStrictEqual(D.workstationsFor(emp, W).map(x => x.id), ['a', 'd', 'f']);
  const T = [th('t1'), th('t2', { departmentId: 'D2' }), th('t3', { departmentId: 'D1', sectionId: 'S1' }), th('t4', { sectionId: 'S9' })];
  assert.deepStrictEqual(D.topicsFor(emp, T).map(x => x.id), ['t1', 't3']);
});
t('a section with no topics: dignity = practical only (and the reverse); nothing at all → null', () => {
  const only = D.compute(emp, { workstations: [ws('w1')], topics: [], wsRecs: [wr('w1', 80)], thRecs: [] }, opt); assert.strictEqual(only.dignity, 80); assert.strictEqual(only.T, null);
  const none = D.compute(emp, { workstations: [], topics: [], wsRecs: [], thRecs: [] }, opt); assert.strictEqual(none.dignity, null); assert.strictEqual(none.rating, '');
});
t('symbols: 4 levels from configurable score bands, 0 = not assessed', () => {
  assert.deepStrictEqual([null, 20, 49.9, 50, 74.9, 75, 92.4, 92.5, 100].map(s => D.symbolLevel(s)), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  assert.strictEqual(D.symbolLevel(80, { bandIndependent: 85 }), 2);
});
t('A / B / C / D rating bands', () => { assert.deepStrictEqual([100, 90, 89.9, 75, 74.9, 60, 59.9, 0].map(x => D.ratingFor(x)), ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D']); assert.strictEqual(D.ratingFor(null), ''); });
t('pass gate: a failed assessed item caps an A/B rating at C (can be switched off)', () => {
  const W = ['w1', 'w2'].map(i => ws(i)), data = { workstations: W, topics: [th('t1')], wsRecs: [wr('w1', 100), wr('w2', 90)], thRecs: [tr('t1', 100)] };
  const g = D.compute(emp, data, opt); assert.strictEqual(g.dignity, 97.5); assert.strictEqual(g.rating, 'C'); assert.ok(g.capped); assert.strictEqual(g.failed.length, 1); assert.strictEqual(g.failed[0].id, 'w2');
  const ng = D.compute(emp, data, { ...opt, rules: { gate: false } }); assert.strictEqual(ng.rating, 'A'); assert.ok(!ng.capped);
  assert.strictEqual(D.compute(emp, { ...data, wsRecs: [wr('w1', 100), wr('w2', 92.5)] }, opt).rating, 'A');       // exactly the pass mark passes
});
t('theory pass mark is 75 %, practical 92.5 % (per item)', () => {
  const r = D.compute(emp, { workstations: [ws('w1')], topics: [th('t1'), th('t2')], wsRecs: [wr('w1', 92.5)], thRecs: [tr('t1', 75), tr('t2', 74)] }, opt);
  assert.deepStrictEqual([r.practical[0].pass, r.theory[0].pass, r.theory[1].pass], [true, true, false]);
});
t('re-qualification: due when the last assessment is older than 6 months, only for a period that includes today', () => {
  const data = { workstations: [ws('w1'), ws('w2')], topics: [], wsRecs: [wr('w1', 100, '2026-05-01'), wr('w2', 100, '2026-06-30')], thRecs: [] };
  const r = D.compute(emp, data, opt); assert.deepStrictEqual(r.practical.map(x => x.due), [true, false]); assert.strictEqual(r.dueRows.length, 1);
  const past = D.compute(emp, data, { from: '2025-04-01', to: '2026-03-31', today: '2026-12-20', basis: 'all' }); assert.ok(past.practical.every(x => !x.due));
  assert.strictEqual(D.addMonths('2026-08-31', 6), '2027-02-28'); assert.strictEqual(D.addMonths('2026-12-20', 6), '2027-06-20');
});
t('multi-skill plan: actual = planned workstations now at/above the practical pass mark; compliance when actual ≥ plan', () => {
  const data = { workstations: ['w1', 'w2', 'w3'].map(i => ws(i)), topics: [], wsRecs: [wr('w1', 95), wr('w2', 80)], thRecs: [] }, r = D.compute(emp, data, opt);
  const plans = [{ employeeId: 'E1', workstationId: 'w1', month: '2026-05' }, { employeeId: 'E1', workstationId: 'w2', month: '2026-09' }, { employeeId: 'E1', workstationId: 'w3', month: '2027-06' }, { employeeId: 'E2', workstationId: 'w1', month: '2026-05' }];
  const s = D.planStats(emp, plans, r, FY.keys); assert.deepStrictEqual([s.plan, s.actual, s.pct, s.compliant], [2, 1, 50, false]);
  const s2 = D.planStats(emp, plans.slice(0, 1), r, FY.keys); assert.deepStrictEqual([s2.plan, s2.actual, s2.pct, s2.compliant], [1, 1, 100, true]);
  assert.deepStrictEqual(D.planStats(emp, [], r, FY.keys), { plan: 0, actual: 0, pct: 0, compliant: false, mine: [] });
});
t('rules: stored values override defaults; blanks / junk fall back to the defaults', () => {
  const R = D.rulesOf({ practicalPass: 90, theoryPass: '', requalMonths: null, unknown: 1 }); assert.strictEqual(R.practicalPass, 90); assert.strictEqual(R.theoryPass, 75); assert.strictEqual(R.requalMonths, 6); assert.ok(!('unknown' in R));
});
console.log(`${n} dignity tests passed`);
