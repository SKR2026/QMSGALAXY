import assert from 'assert';
import * as C from '../public/js/calc.js';
let n = 0; const t = (name, f) => { f(); n++; console.log('  ✓', name); };

t('completion % counts only actually completed assignments (not scheduled/pending), ignoring cancelled', () => {
  const l = [{ status: 'Completed' }, { status: 'Pending' }, { status: 'In Progress' }, { status: 'Cancelled' }];
  assert.strictEqual(C.completionPct(l), 33.3);
});
t('overdue vs pending split by due date, completed never overdue', () => {
  const a = { status: 'Pending', dueDate: '2026-01-01' }, b = { status: 'Pending', dueDate: '2099-01-01' }, c = { status: 'Completed', dueDate: '2020-01-01' };
  assert.ok(C.isOverdue(a, '2026-06-01') && !C.isPending(a, '2026-06-01')); assert.ok(C.isPending(b, '2026-06-01') && !C.isOverdue(b)); assert.ok(!C.isOverdue(c) && !C.isOpen(c));
});
t('acknowledged learning assignment is no longer open', () => assert.ok(!C.isOpen({ type: 'learning', status: 'Pending', ackAt: 'x' })));
t('inPeriod: year and optional month', () => { assert.ok(C.inPeriod('2026-03-15', 2026, 'ALL')); assert.ok(C.inPeriod('2026-03-15', 2026, '3')); assert.ok(!C.inPeriod('2026-03-15', 2026, 4)); assert.ok(!C.inPeriod('2025-03-15', 2026, 'ALL')); assert.ok(!C.inPeriod('', 2026, 'ALL')); });
const emps = [{ id: 'e1', plantId: 'P1', departmentId: 'D1', status: 'Active' }, { id: 'e2', plantId: 'P1', departmentId: 'D2', status: 'Active' }, { id: 'e3', plantId: 'P2', departmentId: 'D1', status: 'Active' }, { id: 'e4', plantId: 'P1', departmentId: 'D1', status: 'Separated' }];
const skills = [{ id: 's1', plantId: 'ALL', departmentId: 'D1', requiredLevel: 3 }, { id: 's2', plantId: 'P2', departmentId: '', requiredLevel: 2 }];
t('skillCells: applicability by plant / department / status', () => {
  const k = C.skillCells(emps, skills, []).map(c => c.employee.id + c.skill.id).sort();
  assert.deepStrictEqual(k, ['e1s1', 'e3s1', 'e3s2']);
});
t('skillCells uses latest APPROVED record; pending/rejected ignored; gap computed', () => {
  const rec = [{ employeeId: 'e1', skillId: 's1', level: 1, assessedDate: '2026-01-01', approvalStatus: 'Approved' }, { employeeId: 'e1', skillId: 's1', level: 4, assessedDate: '2026-02-01', approvalStatus: 'Pending' }, { employeeId: 'e3', skillId: 's1', level: 3, assessedDate: '2026-01-01' }];
  const c = Object.fromEntries(C.skillCells(emps, skills, rec).map(x => [x.employee.id + x.skill.id, x]));
  assert.strictEqual(c.e1s1.actual, 1); assert.strictEqual(c.e1s1.gap, 2); assert.strictEqual(c.e3s1.gap, 0); assert.strictEqual(c.e3s2.actual, 0);
});
t('improvement: higher-is-better vs lower-is-better areas', () => {
  const lvl = C.EFF_AREAS.find(a => a.key === 'competency'), cust = C.EFF_AREAS.find(a => a.key === 'customerDefects');
  assert.strictEqual(C.improvement({ preLevel: 2, postLevel: 3 }, lvl), 50); assert.strictEqual(C.improvement({ custDefBefore: 10, custDefAfter: 4 }, cust), 60);
  assert.strictEqual(C.improvement({ custDefBefore: 4, custDefAfter: 10 }, cust), -150); assert.strictEqual(C.improvement({}, lvl), null);
});
t('effectiveness verdict thresholds', () => {
  assert.strictEqual(C.effectivenessVerdict({ preLevel: 2, postLevel: 3 }, 10).verdict, 'Effective'); assert.strictEqual(C.effectivenessVerdict({ preLevel: 10, postLevel: 10.5 }, 10).verdict, 'Partially Effective');
  assert.strictEqual(C.effectivenessVerdict({ preLevel: 3, postLevel: 2 }, 10).verdict, 'Not Effective'); assert.strictEqual(C.effectivenessVerdict({}, 10).verdict, 'Not Measured');
});
t('defect learning implemented via status or all linked assignments completed', () => {
  const by = new Map([['d1', [{ status: 'Completed' }, { status: 'Cancelled' }]], ['d2', [{ status: 'Completed' }, { status: 'Pending' }]]]);
  assert.ok(C.defectImplemented({ id: 'd1' }, by)); assert.ok(!C.defectImplemented({ id: 'd2' }, by)); assert.ok(C.defectImplemented({ id: 'x', trainingStatus: 'Completed' }, by)); assert.ok(!C.defectImplemented({ id: 'none' }, by));
});
t('client grade() matches server gradeMcq', async () => {
  const L = (await import('module')).createRequire(import.meta.url)('../functions/logic.js'), Q = [{ id: 'a', marks: 2 }, { id: 'b', marks: 1 }], K = { a: 1, b: 0 };
  for (const ans of [{ a: 1, b: 0 }, { a: 0, b: 0 }, {}]) assert.deepStrictEqual(C.grade(Q, ans, K), L.gradeMcq(Q, ans, K));
});
t('monthKeys / addDays / rate', () => { assert.strictEqual(C.monthKeys(2026).length, 12); assert.strictEqual(C.monthKeys(2026)[11], '2026-12'); assert.strictEqual(C.addDays('2026-02-27', 3), '2026-03-02'); assert.strictEqual(C.rate(1, 4), 25); assert.strictEqual(C.rate(1, 0), 0); });

t('financial year helpers: April start, Jan–Mar belong to the previous FY', () => {
  assert.deepStrictEqual(C.fyKeysOf(2024).slice(0, 2), ['2024-04', '2024-05']); assert.strictEqual(C.fyKeysOf(2024)[11], '2025-03');
  assert.strictEqual(C.fyOfKey('2025-03'), 2024); assert.strictEqual(C.fyOfKey('2025-04'), 2025); assert.strictEqual(C.fyLabel(2024), '24-25'); assert.strictEqual(C.fyLabel(2024, 1), '2024');
  assert.ok(C.inFY('2025-02-10', 2024)); assert.ok(!C.inFY('2025-04-01', 2024)); assert.ok(C.inFY('2025-02-10', 2024, 2)); assert.ok(!C.inFY('2025-02-10', 2024, 3)); assert.ok(!C.inFY('', 2024)); assert.ok(C.inFY('2025-02', 2024));
  assert.strictEqual(C.currentFY(4, '2026-12-19'), 2026); assert.strictEqual(C.currentFY(4, '2027-02-01'), 2026);
});
t('linearForecast: exact line is extended, nulls skipped, <3 points → null, clamped at 0', () => {
  assert.deepStrictEqual(C.linearForecast([1, 2, 3, 4], 2), [5, 6]);
  assert.deepStrictEqual(C.linearForecast([2, null, 6, null, 10], 1), [12]);
  assert.strictEqual(C.linearForecast([1, null, 2], 3), null);
  assert.deepStrictEqual(C.linearForecast([3, 2, 1], 3), [0, 0, 0]);
  assert.deepStrictEqual(C.linearForecast([5, 5, 5], 2), [5, 5]);
});
t('hiringPlan: attrition erodes workforce, shortfall = need − projected workforce, recruit-by lead time', () => {
  const r = C.hiringPlan({ available: 90, bufferAvailable: 10 }, [{ required: 90, bufferRequired: 9, attritionPct: 5 }, { required: 100, bufferRequired: 10, attritionPct: 5 }], 2);
  assert.strictEqual(r[0].projectedWorkforce, 95); assert.strictEqual(r[0].shortfall, 4); assert.strictEqual(r[1].projectedWorkforce, 90.3); assert.strictEqual(r[1].shortfall, 20); assert.strictEqual(r[1].recruitByIndex, -1);
  assert.strictEqual(C.hiringPlan({ available: 100, bufferAvailable: 10 }, [{ required: 90, bufferRequired: 9, attritionPct: 0 }])[0].shortfall, 0);
});
setTimeout(() => console.log(`${n} tests passed`), 50);
