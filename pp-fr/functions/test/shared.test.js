import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { addDays, addMonths, diffDays, istParts, parseLooseDate, weekNum } from '../shared/dates.js';
import { commitmentStatus, deptKpis, effectivenessStatus, overallRyg, stageStatus } from '../shared/ryg.js';
import { can, visiblePlantIds } from '../shared/rbac.js';
import { mapAttendanceSheet, mapQfrtbSheet } from '../shared/importMap.js';
import { setup } from './helpers/seed.js';
import { importAttendance, importHistorical } from '../src/handlers/importer.js';
const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

test('dates: IST day, Excel WEEKNUM parity, month arithmetic', () => {
  assert.equal(istParts(new Date('2026-12-20T20:00:00Z')).date, '2026-12-21'); // 01:30 IST next day
  assert.equal(weekNum('2013-02-01'), 5); assert.equal(weekNum('2013-01-01'), 1); assert.equal(weekNum('2013-12-31'), 53); assert.equal(weekNum('2026-12-20'), 52);
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28'); assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(diffDays('2026-12-01', '2026-12-21'), 20); assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
test('dates: parseLooseDate handles the messy legacy formats', () => {
  assert.equal(parseLooseDate('18-02-13'), '2013-02-18'); assert.equal(parseLooseDate('1-02.13'), '2013-02-01');
  assert.equal(parseLooseDate('2013-02-19 00:00:00'), '2013-02-19'); assert.equal(parseLooseDate(41324), '2013-02-19');
  assert.equal(parseLooseDate('garbage'), null); assert.equal(parseLooseDate('31-02-13'), null); assert.equal(parseLooseDate(''), null);
});
test('ryg: stage and overall rules from the spec', () => {
  const T = '2026-12-21';
  assert.equal(stageStatus({ actualDate: '2026-12-01', targetDate: '2026-12-02' }, T), 'G');
  assert.equal(stageStatus({ targetDate: '2026-12-20' }, T), 'R');                    // target missed
  assert.equal(stageStatus({ targetDate: '2026-12-30', initiated: true }, T), 'Y');   // initiated
  assert.equal(stageStatus({ targetDate: '2026-12-30' }, T), 'R');                    // not initiated
  assert.equal(stageStatus({ targetDate: '2026-12-30' }, T, { redIfNotInitiated: false }), 'Y');
  assert.equal(stageStatus({ na: true }, T), 'NA');
  const c = { dateOpened: '2026-11-11', status: 'open' };                              // exactly 40 days: not yet red
  assert.equal(overallRyg(c, [], T), 'Y'); assert.equal(overallRyg({ ...c, dateOpened: '2026-11-10' }, [], T), 'R');
  assert.equal(overallRyg({ ...c, status: 'closed', actualCloseDate: '2026-12-01' }, [], T), 'G');
  assert.equal(overallRyg({ ...c, rygOverride: { value: 'G' } }, [], T), 'Y'); // unapproved override ignored
  assert.equal(commitmentStatus({ forecastCloseDate: '2026-12-10', actualCloseDate: '2026-12-10' }), 'G'); assert.equal(commitmentStatus({ forecastCloseDate: '2026-12-10', actualCloseDate: '2026-12-11' }), 'D');
  assert.equal(effectivenessStatus({ dueDate: '2026-12-20' }, T), 'R'); assert.equal(effectivenessStatus({ dueDate: '2026-12-23' }, T), 'Y'); assert.equal(effectivenessStatus({ dueDate: '2027-02-01' }, T), ''); assert.equal(effectivenessStatus({ result: 'OK', dueDate: '2026-12-01' }, T), 'G');
  const k = deptKpis([{ status: 'closed', dateOpened: '2026-12-01', actualCloseDate: '2026-12-05', forecastCloseDate: '2026-12-06' }, { status: 'open', dateOpened: '2026-12-01' }]);
  assert.deepEqual([k.total, k.open, k.closed, k.commitmentPct, k.avgDaysToClose], [2, 1, 1, 50, 4]);
});
test('rbac: corporate sees all plants, plant roles only theirs', () => {
  const q = { role: 'plantQms', plantIds: ['a'], active: true }; const c = { role: 'corporateQms', plantIds: [], active: true };
  assert.ok(can(q, 'concern.create', 'a')); assert.ok(!can(q, 'concern.create', 'b')); assert.ok(can(c, 'concern.create', 'b'));
  assert.ok(!can({ role: 'topManagement', active: true }, 'concern.create', 'a')); assert.ok(!can({ ...q, active: false }, 'concern.create', 'a'));
  assert.deepEqual(visiblePlantIds(q, ['a', 'b']), ['a']); assert.deepEqual(visiblePlantIds(c, ['a', 'b']), ['a', 'b']);
});

const wb = XLSX.readFile(new URL('../../tests/fixtures/PRD-F-20_sample.xlsx', import.meta.url).pathname);
test('import: the real PRD-F-20 workbook maps cleanly', () => {
  const rows = XLSX.utils.sheet_to_json(wb.Sheets.QFRTB, { header: 1, range: 6, defval: null, raw: true });
  const { rows: mapped } = mapQfrtbSheet(rows, { deptByCode: {} });
  assert.equal(mapped.length, 8);
  const r1 = mapped[0];
  assert.equal(r1.dateOpened, '2013-02-01'); assert.equal(r1.actualCloseDate, '2013-02-19'); assert.equal(r1.issueDescription, 'SHORT MOLDING'); assert.equal(r1.deptCode, 'MLD'); assert.equal(r1.source, 'INT');
  assert.equal(r1.stages.rootCause.actualDate, '2013-02-08'); assert.equal(r1.stages.lessons.actualDate, '2013-02-11');
  const r2 = mapped[1]; assert.equal(r2.stages.containment.actualDate, '2013-02-18'); // legacy cell '18-02-13' (dd-mm-yy) assert.equal(r2.actualCloseDate, null);
  assert.ok(mapped.every((m) => m.dateOpened && m.deptCode));
});
test('import: attendance sheet maps month, people and P/A/D marks', () => {
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets.Attendance, { header: 1, defval: null, raw: true });
  const a = mapAttendanceSheet(aoa);
  assert.equal(a.month, '2013-01'); assert.ok(a.people.length >= 8);
  const k = a.people.find((p) => p.name === 'Krishan Kumar'); assert.equal(k.deptCode, 'QASP'); assert.equal(k.marks[1], 'P'); assert.equal(k.marks[8], 'A'); assert.equal(k.marks[3], undefined);
});
test('import handler: loads history, is idempotent, assigns FRM numbers, derives RYG and effectiveness', async () => {
  const s = setup();
  const rows = XLSX.utils.sheet_to_json(wb.Sheets.QFRTB, { header: 1, range: 6, defval: null, raw: true });
  const { rows: mapped } = mapQfrtbSheet(rows, { deptByCode: { MLD: 'ynr_mld' } });
  await assert.rejects(importHistorical(s.ctxFor('dh_y'), { plantId: 'ynr', rows: mapped }), (e) => e.code === 'permission-denied');
  const r = await importHistorical(s.ctxFor('qms_y'), { plantId: 'ynr', rows: mapped });
  assert.equal(r.imported, 8, JSON.stringify(r)); assert.deepEqual(r.errors, []);
  const again = await importHistorical(s.ctxFor('qms_y'), { plantId: 'ynr', rows: mapped });
  assert.equal(again.imported, 0); assert.equal(again.duplicates, 8);
  const cons = s.db.dump('frm_concerns'); const nClosed = mapped.filter((m) => m.actualCloseDate).length; assert.equal(nClosed, 5); assert.equal(cons.filter((c) => c.status === 'closed').length, nClosed);
  assert.ok(cons.find((c) => c.frmNo === 'FRM-YNR-2013-0001') || cons.find((c) => c.frmNo.startsWith('FRM-YNR-2013')));
  assert.ok(s.db.dump('departments').some((d) => d.code === 'TRG')); // auto-created from legacy code
  assert.equal(s.db.dump('effectiveness_checks').length, nClosed * 3);
  assert.ok(cons.every((c) => c.plantId === 'ynr'));
  const att = mapAttendanceSheet(XLSX.utils.sheet_to_json(wb.Sheets.Attendance, { header: 1, defval: null, raw: true }));
  const ar = await importAttendance(s.ctxFor('qms_y'), { plantId: 'ynr', month: att.month, people: att.people });
  assert.ok(ar.marks > 100); assert.ok(s.db.col('meeting_attendance').get('ynr_2013-01-08_' + s.db.dump('employees').find((e) => e.name === 'Krishan Kumar').id).code === 'A');
});
