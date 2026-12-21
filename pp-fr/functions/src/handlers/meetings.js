import { ATTENDANCE_CODES } from '../../shared/constants.js';
import { isEmail } from '../../shared/frm.js';
import { audit, denied, fail, getDoc, getProfile, invalid, need, nowIso, queryAll, requirePerm, str, strip, todayOf, ymd } from '../core.js';

export async function saveMeeting(ctx, d) {
  need(d, ['plantId', 'date']);
  const p = await requirePerm(ctx, 'meeting.manage', d.plantId);
  await getDoc(ctx, 'plants', d.plantId, 'Plant'); ymd(d.date, 'date');
  if (d.startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.startTime)) invalid('Start time must be HH:MM');
  if (d.coordinatorEmail && !isEmail(d.coordinatorEmail)) invalid('Coordinator e-mail is invalid');
  const existing = d.id ? await getDoc(ctx, 'meetings', d.id, 'Meeting') : null;
  if (existing && existing.plantId !== d.plantId) denied();
  let participantIds = d.participantIds;
  if (!Array.isArray(participantIds)) participantIds = existing ? existing.participantIds : (await queryAll(ctx, 'employees', [['plantId', '==', d.plantId], ['inFrm', '==', true], ['active', '==', true]])).map((e) => e.id);
  const doc = strip({ plantId: d.plantId, date: d.date, startTime: str(d.startTime, 5) || '09:00', venue: str(d.venue, 200), agenda: str(d.agenda, 3000), coordinatorUserId: d.coordinatorUserId || existing?.coordinatorUserId || p.uid, coordinatorEmail: str(d.coordinatorEmail, 200).toLowerCase() || existing?.coordinatorEmail || p.email || '', participantIds, status: d.status && ['scheduled', 'held', 'cancelled'].includes(d.status) ? d.status : existing?.status || 'scheduled', deleted: false, updatedAt: nowIso(ctx) });
  if (!existing) {
    const dup = await queryAll(ctx, 'meetings', [['plantId', '==', d.plantId], ['date', '==', d.date]]);
    if (dup.some((m) => m.status !== 'cancelled' && !m.deleted)) invalid('A meeting is already scheduled for this plant on that date');
  }
  const ref = existing ? ctx.db.collection('meetings').doc(existing.id) : ctx.db.collection('meetings').doc();
  if (existing) await ref.update(doc); else await ref.set({ ...doc, createdBy: p.uid, createdAt: nowIso(ctx) });
  await audit(ctx, { plantId: d.plantId, entity: 'meeting', entityId: ref.id, action: existing ? 'update' : 'create', changes: { date: { from: existing?.date || null, to: d.date }, status: { from: existing?.status || null, to: doc.status } }, reason: d.reason });
  return { id: ref.id };
}

export async function saveMinutes(ctx, d) {
  need(d, ['meetingId']);
  const m = await getDoc(ctx, 'meetings', d.meetingId, 'Meeting');
  const p = await requirePerm(ctx, 'minutes.save', m.plantId);
  const actionItems = (d.actionItems || []).slice(0, 100).map((a) => ({ text: str(a.text, 500), ownerName: str(a.ownerName, 100), dueDate: a.dueDate ? ymd(a.dueDate, 'dueDate') : null, concernId: a.concernId || null })).filter((a) => a.text);
  const doc = { meetingId: m.id, plantId: m.plantId, date: m.date, discussion: str(d.discussion, 8000), decisions: (d.decisions || []).map((x) => str(x, 500)).filter(Boolean).slice(0, 100), actionItems, updatedBy: p.uid, updatedByName: p.name, updatedAt: nowIso(ctx) };
  await ctx.db.collection('meeting_minutes').doc(m.id).set(doc);
  if (m.status === 'scheduled' && m.date <= todayOf(ctx)) await ctx.db.collection('meetings').doc(m.id).update({ status: 'held' });
  await audit(ctx, { plantId: m.plantId, entity: 'minutes', entityId: m.id, action: 'save' });
  return { ok: true };
}

const attId = (plantId, date, empId) => `${plantId}_${date}_${empId}`;

// First entry = mark. Changing an existing code = correction: needs correct-permission + reason, audited.
export async function saveAttendance(ctx, d) {
  need(d, ['plantId', 'date', 'entries']);
  const p = await requirePerm(ctx, 'attendance.mark', d.plantId);
  ymd(d.date, 'date'); if (d.date > todayOf(ctx)) invalid('Attendance cannot be recorded for a future date');
  if (!Array.isArray(d.entries) || d.entries.length > 500) invalid('entries must be a list of up to 500 rows');
  const emps = Object.fromEntries((await queryAll(ctx, 'employees', [['plantId', '==', d.plantId]])).map((e) => [e.id, e]));
  const meetings = await queryAll(ctx, 'meetings', [['plantId', '==', d.plantId], ['date', '==', d.date]]);
  const meeting = meetings.find((m) => m.status !== 'cancelled' && !m.deleted);
  let marked = 0; const corrections = [];
  for (const e of d.entries) {
    if (!ATTENDANCE_CODES[e.code]) invalid(`Invalid attendance code '${e.code}' (use P, A or D)`);
    const emp = emps[e.employeeId]; if (!emp) invalid('Unknown employee for this plant');
    const ref = ctx.db.collection('meeting_attendance').doc(attId(d.plantId, d.date, e.employeeId));
    const s = await ref.get();
    if (s.exists && s.data().code === e.code) continue;
    if (s.exists) {
      if (!['superAdmin', 'corporateQms', 'plantQms'].includes(p.role)) denied('Only QMS roles can correct an attendance entry');
      if (str(d.reason).length < 5) invalid('A reason is required to correct existing attendance');
      corrections.push({ employee: emp.name, from: s.data().code, to: e.code });
    }
    await ref.set(strip({ plantId: d.plantId, meetingId: meeting?.id || null, date: d.date, month: d.date.slice(0, 7), employeeId: e.employeeId, employeeName: emp.name, deptId: emp.deptId || null, code: e.code, markedBy: p.uid, updatedAt: nowIso(ctx), corrected: s.exists || undefined }));
    marked++;
  }
  if (marked) await audit(ctx, { plantId: d.plantId, entity: 'attendance', entityId: d.date, action: corrections.length ? 'correct' : 'mark', changes: corrections.length ? { corrections: { from: null, to: corrections } } : { marked: { from: 0, to: marked } }, reason: d.reason });
  return { marked, corrected: corrections.length };
}
export { fail, getProfile };
