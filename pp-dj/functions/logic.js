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

const STAGES = ['S1', 'S2', 'S3', 'S4'];
/** 'Associate' | 'STAMAN' for an employee category name. Set in Master Settings → Employee Categories; guessed from the name until then. */
function groupOf(category, masters = [], keyword = 'operator') {
  const name = String(category || '').trim().toLowerCase();
  const m = masters.find(x => x.type === 'employeeCategory' && String(x.name || '').trim().toLowerCase() === name);
  if (m?.group) return m.group;
  return /associate|operator|trainee/.test(name) || (keyword && name.includes(String(keyword).toLowerCase())) ? 'Associate' : 'STAMAN';
}

/** Associates are matched by Section (= process), STAMAN by Department. A blank Section / Department on the topic means "everyone". */
function topicMatches(m, emp, group) {
  if (m.active === false || !(m.plantId === 'ALL' || !m.plantId || m.plantId === emp.plantId)) return false;
  if (m.audience && m.audience !== 'Both' && m.audience !== group) return false;
  if (group === 'Associate' && m.sectionId) return m.sectionId === emp.sectionId;
  return !m.departmentId || m.departmentId === emp.departmentId;
}

const stageOf = (a, modules) => modules[a.moduleId]?.stage || a.stage || '';

/** qualification order (0 = none): Associates by stage S1 → S4, STAMAN by the topic's Step No. */
const orderOf = (a, modules, group) => group === 'Associate' ? STAGES.indexOf(stageOf(a, modules)) + 1 : Number(modules[a.moduleId]?.step) > 0 ? Number(modules[a.moduleId].step) : 0;
const orderCode = (n, group) => !n ? '' : group === 'Associate' ? `S${n}` : `Step ${n}`;
/** lowest stage / step that still has a topic to qualify (0 = nothing pending). A topic passed once never blocks again (refreshers). */
function lowestPending(assignments, modules, examModules, group) {
  const passed = new Set(assignments.filter(a => a.status === 'Completed').map(a => a.moduleId));
  const open = assignments.filter(a => !['Completed', 'Cancelled'].includes(a.status) && !passed.has(a.moduleId) && ((modules[a.moduleId]?.assessmentRequired ?? a.assessmentRequired) || examModules.has(a.moduleId)))
    .map(a => orderOf(a, modules, group)).filter(Boolean);
  return open.length ? Math.min(...open) : 0;
}
const isLocked = (order, lowest) => !!order && !!lowest && order > lowest;

/** how often a topic may be attempted: set per category in Master Settings; by default Associates daily, STAMAN monthly */
const attemptEvery = (category, masters = [], keyword) => {
  const name = String(category || '').trim().toLowerCase();
  const set = masters.find(x => x.type === 'employeeCategory' && String(x.name || '').trim().toLowerCase() === name)?.attemptEvery;
  return ['day', 'week', 'month', 'none'].includes(set) ? set : groupOf(category, masters, keyword) === 'Associate' ? 'day' : 'month';
};
/** first date (yyyy-mm-dd) the next attempt is allowed, '' = any time. "month" means the next calendar month. */
const nextAttemptDate = (last, every) => {
  if (!last || every === 'none') return '';
  const d = new Date(last + 'T00:00:00Z');
  if (every === 'month') d.setUTCMonth(d.getUTCMonth() + 1, 1); else d.setUTCDate(d.getUTCDate() + (every === 'week' ? 7 : 1));
  return d.toISOString().slice(0, 10);
};
/** the date to wait for, or '' when an attempt is allowed today */
const waitUntil = (a, every, today) => { const n = nextAttemptDate(a?.lastAttemptDate, every); return n > today ? n : ''; };
/** a new joiner's topics that are due to him but not assigned yet also hold back the later stages */
const notYetAssigned = (modules, assignments, emp, group, since) => !(emp.doj >= since) ? [] : modules
  .filter(m => m.newJoinerApplies && topicMatches(m, emp, group) && !assignments.some(a => a.moduleId === m.id))
  .map(m => ({ moduleId: m.id, status: 'Pending', stage: m.stage, assessmentRequired: m.assessmentRequired }));
/** Which new-joiner modules apply to an employee */
const moduleApplies = (m, emp, group = 'Associate') => !!m.newJoinerApplies && topicMatches(m, emp, group);
/** an auto-generated assignment nobody has worked on yet – safe to remove when the topic or employee changes */
const untouched = a => a.status === 'Pending' && !a.attempts && !a.ackAt && !a.startedDate && !a.planId;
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

module.exports = { attemptEvery, nextAttemptDate, waitUntil, notYetAssigned, STAGES, groupOf, topicMatches, stageOf, orderOf, orderCode, lowestPending, isLocked, untouched, attendanceKind, summariseAttendance, normalizeAppPassword, isValidAppPassword, isValidEmail, TZ, OPEN, today, addDays, shouldRun, gradeMcq, moduleApplies, dueDateFor, isNewJoiner, nextState, refresherDue };
