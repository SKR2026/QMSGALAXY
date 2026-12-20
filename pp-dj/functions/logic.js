// Pure server-side business rules (unit-tested in test/logic.test.js)
const TZ = 'Asia/Kolkata';
const OPEN = ['Pending', 'In Progress', 'Assessment Pending', 'Reassessment Required'];

const today = (tz = TZ) => new Date().toLocaleDateString('en-CA', { timeZone: tz });
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** daily job gating for daily / weekly (Mondays) / monthly (1st) notification frequencies */
function shouldRun(freq, dateStr) {
  if (freq === 'off') return false;
  const d = new Date(dateStr + 'T00:00:00Z');
  if (freq === 'weekly') return d.getUTCDay() === 1;
  if (freq === 'monthly') return d.getUTCDate() === 1;
  return true;                                           // immediate / daily
}

/** MCQ grading – answer key never leaves the server */
function gradeMcq(questions, answers, key) {
  let got = 0, max = 0;
  for (const q of questions) { const m = Number(q.marks || 1); max += m; if (answers && answers[q.id] !== undefined && Number(answers[q.id]) === Number(key[q.id])) got += m; }
  return { got, max, pct: max ? Math.round(1000 * got / max) / 10 : 0 };
}

/** Which new-joiner modules apply to an employee */
function moduleApplies(m, emp) {
  return m.active !== false && !!m.newJoinerApplies && (m.plantId === 'ALL' || m.plantId === emp.plantId) && (!m.departmentId || m.departmentId === emp.departmentId);
}
const dueDateFor = (emp, m) => addDays(emp.doj, Number(m.dueAfterDays ?? 30));
const isNewJoiner = (emp, windowDays, t = today()) => emp.status === 'Active' && !!emp.doj && emp.doj >= addDays(t, -windowDays);

/** result of an assessment attempt → new assignment state (failed → reassessment until attempts are exhausted) */
function nextState({ attempts = 0, maxAttempts = 3, pct, passPct }) {
  const attempt = attempts + 1, pass = pct >= passPct;
  return { attempt, result: pass ? 'Pass' : 'Fail', status: pass ? 'Completed' : attempt >= maxAttempts ? 'Failed' : 'Reassessment Required' };
}

/** next refresher due date for the latest completion, or null when the module has no frequency */
const refresherDue = (lastCompleted, frequencyDays) => (frequencyDays > 0 && lastCompleted ? addDays(lastCompleted, frequencyDays) : null);

/** Gmail app passwords are shown as 4 groups of 4 letters ("abcd efgh ijkl mnop"); accept with or without spaces */
const normalizeAppPassword = v => String(v ?? '').replace(/\s+/g, '');
const isValidAppPassword = v => /^[A-Za-z0-9]{16}$/.test(normalizeAppPassword(v));
const isValidEmail = v => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(v ?? '').trim());

/** Attendance status → 'present' | 'half' | 'absent' | 'off' (weekly off / holiday: not a working day) | null (unknown) */
const PRESENT = ['p', 'present', 'pp', 'od', 'wfh', '1'], HALF = ['hd', 'half', 'half day', 'h/d', '0.5'], OFF = ['wo', 'off', 'w/o', 'h', 'ph', 'hol', 'holiday', 'weekly off'];
const ABSENT = ['a', 'ab', 'absent', 'lwp', 'ul', 'l', 'leave', 'cl', 'sl', 'el', 'pl', 'ml', 'co', '0'];
const attendanceKind = v => { const s = String(v ?? '').trim().toLowerCase(); return PRESENT.includes(s) ? 'present' : HALF.includes(s) ? 'half' : ABSENT.includes(s) ? 'absent' : OFF.includes(s) ? 'off' : null; };
/** rows: [{employeeId, date, kind, permanent}] for one plant-month → absenteeism record fields (half day = 0.5 man-day absent) */
const summariseAttendance = rows => {
  const emp = new Map(), days = new Set(); let absent = 0, absentPerm = 0;
  for (const r of rows) {
    if (r.kind === 'off') continue; days.add(r.date); emp.set(r.employeeId, r.permanent);
    const a = r.kind === 'absent' ? 1 : r.kind === 'half' ? 0.5 : 0; absent += a; if (r.permanent) absentPerm += a;
  }
  const perm = [...emp.values()].filter(Boolean).length;
  return { headcount: emp.size, workingDays: days.size, absentManDays: absent, headcountPermanent: perm, absentPermanent: absentPerm, headcountContract: emp.size - perm, absentContract: absent - absentPerm };
};

module.exports = { attendanceKind, summariseAttendance, normalizeAppPassword, isValidAppPassword, isValidEmail, TZ, OPEN, today, addDays, shouldRun, gradeMcq, moduleApplies, dueDateFor, isNewJoiner, nextState, refresherDue };
