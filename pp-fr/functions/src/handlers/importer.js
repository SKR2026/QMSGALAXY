import { STAGES } from '../../shared/constants.js';
import { addMonths, daysInMonth, isYmd } from '../../shared/dates.js';
import { defaultStages, formatFrmNo } from '../../shared/frm.js';
import { audit, getDoc, invalid, loadSettings, need, nowIso, queryAll, requirePerm, str, strip, todayOf } from '../core.js';
import { refreshConcern } from './concerns.js';

// Legacy PRD-F-20 import. Rows are produced client-side by shared/importMap.js (mapQfrtbSheet).
export async function importHistorical(ctx, d) {
  need(d, ['plantId', 'rows']);
  const p = await requirePerm(ctx, 'import', d.plantId);
  if (!Array.isArray(d.rows) || d.rows.length > 100) invalid('Send at most 100 rows per call');
  const plant = await getDoc(ctx, 'plants', d.plantId, 'Plant');
  const cfg = await loadSettings(ctx, d.plantId);
  const depts = Object.fromEntries((await queryAll(ctx, 'departments', [['plantId', '==', d.plantId]])).map((x) => [x.code, x.id]));
  const ensureDept = async (code) => {
    const c = (code || 'UNK').toUpperCase().slice(0, 10);
    if (!depts[c]) { const id = `${d.plantId}_${c.toLowerCase()}`; await ctx.db.collection('departments').doc(id).set({ plantId: d.plantId, code: c, name: c === 'UNK' ? 'Unassigned (imported)' : c, active: true, createdAt: nowIso(ctx) }); depts[c] = id; }
    return depts[c];
  };
  const today = todayOf(ctx); const res = { imported: 0, duplicates: 0, invalid: 0, errors: [] };
  const fresh = [];
  for (const r of d.rows) {
    if (!isYmd(r.dateOpened) || r.dateOpened > today || !str(r.issueDescription)) { res.invalid++; continue; }
    const id = `imp_${d.plantId}_${String(r.legacyItemNo || 'x').replace(/[^\w-]/g, '')}_${r.dateOpened}`;
    if ((await ctx.db.collection('frm_concerns').doc(id).get()).exists) { res.duplicates++; continue; }
    fresh.push({ id, r });
  }
  fresh.sort((a, b) => (a.r.dateOpened < b.r.dateOpened ? -1 : 1));
  const byYear = {}; for (const f of fresh) (byYear[f.r.dateOpened.slice(0, 4)] ||= []).push(f);
  for (const [year, list] of Object.entries(byYear)) {
    const cref = ctx.db.collection('counters').doc(`${d.plantId}_${year}`); let start = 0;
    await ctx.db.runTransaction(async (t) => { const s = await t.get(cref); start = s.exists ? s.data().seq : 0; t.set(cref, { plantId: d.plantId, year, seq: start + list.length }); });
    let i = 0;
    for (const { id, r } of list) {
      const frmNo = formatFrmNo(plant.code, year, start + (++i));
      try {
        const deptId = await ensureDept(r.deptCode);
        const closed = !!r.actualCloseDate && isYmd(r.actualCloseDate);
        const stages = defaultStages(r.dateOpened, cfg);
        for (const sd of STAGES) {
          const m = (r.stages || {})[sd.key] || {}; const st = stages[sd.key];
          await ctx.db.collection('corrective_actions').doc(`${id}_${sd.key}`).set(strip({ ...st, ...(isYmd(m.actualDate) ? { actualDate: m.actualDate } : {}), initiated: !!m.initiated, remarks: str(m.remarks, 2000), concernId: id, plantId: d.plantId, stageKey: sd.key, frmNo, issueDescription: str(r.issueDescription, 2000), priority: 'Normal', deptId, responsibleName: str(r.ownerName, 200), responsibleEmail: '', done: isYmd(m.actualDate), status: 'G', concernStatus: closed ? 'closed' : 'open', createdAt: nowIso(ctx), imported: true }));
        }
        const eff = [1, 2, 3].map((m) => { const e = (r.effectiveness || [])[m - 1]; return closed ? { month: m, dueDate: addMonths(r.actualCloseDate, m), result: e?.result || null, checkedDate: e?.checkedDate || null } : null; });
        await ctx.db.collection('frm_concerns').doc(id).set(strip({ plantId: d.plantId, frmNo, year: Number(year), legacyItemNo: str(r.legacyItemNo, 20), dateOpened: r.dateOpened, whoCalled: str(r.whoCalled, 100), whoAnswered: str(r.whoAnswered, 100), source: r.source === 'CC' ? 'CC' : 'INT', productName: str(r.productName, 200), issueDescription: str(r.issueDescription, 2000), deptId, ownerName: str(r.ownerName, 200) || '—', ownerEmail: '', ownerUserId: null, priority: 'Normal', nextReportDate: isYmd(r.nextReportDate) ? r.nextReportDate : null, forecastCloseDate: isYmd(r.forecastCloseDate) ? r.forecastCloseDate : null, actualCloseDate: closed ? r.actualCloseDate : null, customerCloseDate: isYmd(r.customerCloseDate) ? r.customerCloseDate : null, status: closed ? 'closed' : 'open', closure: closed ? { verified: true, imported: true } : null, eff, deleted: false, imported: true, ryg: 'Y', createdBy: p.uid, createdAt: nowIso(ctx), updatedAt: nowIso(ctx) }));
        if (closed) for (const m of [1, 2, 3]) { const e = eff[m - 1]; await ctx.db.collection('effectiveness_checks').doc(`${id}_m${m}`).set(strip({ concernId: id, plantId: d.plantId, frmNo, month: m, dueDate: e.dueDate, result: e.result, checkedDate: e.checkedDate, remarks: '', status: e.result ? 'done' : 'pending', imported: true })); }
        await refreshConcern(ctx, id);
        res.imported++;
      } catch (e) { res.errors.push(`${frmNo}: ${e.message}`); }
    }
  }
  await audit(ctx, { plantId: d.plantId, entity: 'import', entityId: 'qfrtb', action: 'import', changes: { imported: { from: 0, to: res.imported }, duplicates: { from: 0, to: res.duplicates } } });
  return res;
}

export async function importAttendance(ctx, d) {
  need(d, ['plantId', 'month', 'people']);
  const p = await requirePerm(ctx, 'import', d.plantId);
  if (!/^\d{4}-\d{2}$/.test(d.month)) invalid('month must be YYYY-MM');
  if (!Array.isArray(d.people) || d.people.length > 200) invalid('Up to 200 people per call');
  const today = todayOf(ctx);
  const emps = await queryAll(ctx, 'employees', [['plantId', '==', d.plantId]]);
  const depts = Object.fromEntries((await queryAll(ctx, 'departments', [['plantId', '==', d.plantId]])).map((x) => [x.code, x.id]));
  const key = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
  const byName = Object.fromEntries(emps.map((e) => [key(e.name), e]));
  let created = 0; let marks = 0;
  for (const person of d.people) {
    if (!str(person.name)) continue;
    let e = byName[key(person.name)];
    if (!e) {
      if (d.createMissing === false) continue;
      const id = `${d.plantId}_e${Object.keys(byName).length + 1}_${key(person.name).replace(/[^a-z0-9]/g, '').slice(0, 12)}`;
      e = { id, name: str(person.name, 100), plantId: d.plantId, deptId: depts[person.deptCode] || null, deptCode: person.deptCode || '', inFrm: true, active: true };
      await ctx.db.collection('employees').doc(id).set({ ...e, createdAt: nowIso(ctx) }); byName[key(e.name)] = e; created++;
    }
    for (const [dayStr, code] of Object.entries(person.marks || {})) {
      const day = Number(dayStr); if (!(day >= 1 && day <= daysInMonth(d.month)) || !['P', 'A', 'D'].includes(code)) continue;
      const date = `${d.month}-${String(day).padStart(2, '0')}`; if (date > today) continue;
      await ctx.db.collection('meeting_attendance').doc(`${d.plantId}_${date}_${e.id}`).set({ plantId: d.plantId, meetingId: null, date, month: d.month, employeeId: e.id, employeeName: e.name, deptId: e.deptId || null, code, markedBy: p.uid, updatedAt: nowIso(ctx), imported: true });
      marks++;
    }
  }
  await audit(ctx, { plantId: d.plantId, entity: 'import', entityId: d.month, action: 'import-attendance', changes: { marks: { from: 0, to: marks }, employeesCreated: { from: 0, to: created } } });
  return { marks, employeesCreated: created };
}
