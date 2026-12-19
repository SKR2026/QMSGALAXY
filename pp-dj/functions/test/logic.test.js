const assert = require('assert');
const L = require('../logic');
let n = 0; const t = (name, f) => { f(); n++; console.log('  ✓', name); };

t('addDays crosses month/year boundaries', () => { assert.strictEqual(L.addDays('2026-12-30', 5), '2027-01-04'); assert.strictEqual(L.addDays('2026-03-01', -1), '2026-02-28'); });
t('shouldRun: daily always, weekly only Mondays, monthly only 1st, off never', () => {
  assert.ok(L.shouldRun('daily', '2026-12-19')); assert.ok(L.shouldRun('immediate', '2026-12-19'));
  assert.ok(L.shouldRun('weekly', '2026-12-21')); assert.ok(!L.shouldRun('weekly', '2026-12-19'));
  assert.ok(L.shouldRun('monthly', '2027-01-01')); assert.ok(!L.shouldRun('monthly', '2027-01-02')); assert.ok(!L.shouldRun('off', '2027-01-01'));
});
const Q = [{ id: 'q1', marks: 1 }, { id: 'q2', marks: 2 }, { id: 'q3', marks: 1 }], KEY = { q1: 0, q2: 2, q3: 1 };
t('gradeMcq scores by marks and ignores unanswered', () => {
  assert.deepStrictEqual(L.gradeMcq(Q, { q1: 0, q2: 2, q3: 1 }, KEY), { got: 4, max: 4, pct: 100 });
  assert.deepStrictEqual(L.gradeMcq(Q, { q1: 0, q2: 1 }, KEY), { got: 1, max: 4, pct: 25 });
  assert.strictEqual(L.gradeMcq([], {}, {}).pct, 0);
});
t('answer 0 is a valid answer (not treated as missing)', () => assert.strictEqual(L.gradeMcq([{ id: 'a', marks: 1 }], { a: 0 }, { a: 0 }).pct, 100));
t('nextState: pass completes; fail → reassessment until attempts exhausted', () => {
  assert.deepStrictEqual(L.nextState({ attempts: 0, maxAttempts: 3, pct: 80, passPct: 70 }), { attempt: 1, result: 'Pass', status: 'Completed' });
  assert.strictEqual(L.nextState({ attempts: 0, maxAttempts: 3, pct: 50, passPct: 70 }).status, 'Reassessment Required');
  assert.strictEqual(L.nextState({ attempts: 2, maxAttempts: 3, pct: 50, passPct: 70 }).status, 'Failed');
  assert.strictEqual(L.nextState({ attempts: 2, maxAttempts: 3, pct: 70, passPct: 70 }).status, 'Completed');   // pass mark is inclusive
});
t('moduleApplies respects plant, department, active and new-joiner flag', () => {
  const e = { plantId: 'P1', departmentId: 'D1' };
  assert.ok(L.moduleApplies({ newJoinerApplies: true, plantId: 'ALL' }, e)); assert.ok(L.moduleApplies({ newJoinerApplies: true, plantId: 'P1', departmentId: 'D1' }, e));
  assert.ok(!L.moduleApplies({ newJoinerApplies: true, plantId: 'P2' }, e)); assert.ok(!L.moduleApplies({ newJoinerApplies: true, plantId: 'ALL', departmentId: 'D2' }, e));
  assert.ok(!L.moduleApplies({ newJoinerApplies: false, plantId: 'ALL' }, e)); assert.ok(!L.moduleApplies({ newJoinerApplies: true, active: false, plantId: 'ALL' }, e));
});
t('dueDateFor = joining date + configured days', () => assert.strictEqual(L.dueDateFor({ doj: '2026-12-01' }, { dueAfterDays: 14 }), '2026-12-15'));
t('isNewJoiner uses configurable window and only Active employees', () => {
  assert.ok(L.isNewJoiner({ status: 'Active', doj: '2026-12-01' }, 90, '2026-12-19')); assert.ok(!L.isNewJoiner({ status: 'Active', doj: '2020-01-01' }, 90, '2026-12-19')); assert.ok(!L.isNewJoiner({ status: 'Separated', doj: '2026-12-01' }, 90, '2026-12-19'));
});
t('refresherDue from frequency', () => { assert.strictEqual(L.refresherDue('2026-01-10', 365), '2027-01-10'); assert.strictEqual(L.refresherDue('2026-01-10', 0), null); assert.strictEqual(L.refresherDue(null, 90), null); });
t('Gmail app password: 16 chars, spaces ignored', () => {
  assert.strictEqual(L.normalizeAppPassword('abcd efgh ijkl mnop'), 'abcdefghijklmnop');
  assert.ok(L.isValidAppPassword('abcd efgh ijkl mnop')); assert.ok(L.isValidAppPassword('abcdefghijklmnop'));
  assert.ok(!L.isValidAppPassword('abcdefghijklmno')); assert.ok(!L.isValidAppPassword('abcdefghijklmnopq')); assert.ok(!L.isValidAppPassword('abcd-efgh-ijkl-mn!')); assert.ok(!L.isValidAppPassword(''));
});
t('e-mail validation', () => { assert.ok(L.isValidEmail('a@gmail.com')); assert.ok(!L.isValidEmail('a@b')); assert.ok(!L.isValidEmail('a b@c.com')); });
console.log(`${n} tests passed`);
