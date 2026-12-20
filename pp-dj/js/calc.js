// Pure business-logic helpers (no Firebase dependency → unit-testable in Node)
export const OPEN = ['Pending', 'In Progress', 'Assessment Pending', 'Reassessment Required'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const mkey = s => (s ? String(s).slice(0, 7) : '');
export const monthKeys = y => MONTHS.map((_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
export const isOpen = a => OPEN.includes(a.status) && !(a.type === 'learning' && a.ackAt && !a.examId && !a.assessmentRequired);
export const isOverdue = (a, t = today()) => isOpen(a) && !!a.dueDate && a.dueDate < t;
export const isPending = (a, t = today()) => isOpen(a) && !isOverdue(a, t);
export const pct = (n, d) => (d ? Math.round(1000 * n / d) / 10 : 0);
export const sum = (arr, f) => arr.reduce((s, x) => s + (Number(typeof f === 'function' ? f(x) : x[f]) || 0), 0);

export function inPeriod(dateStr, year, month) {
  if (!dateStr) return false;
  const s = String(dateStr);
  if (s.slice(0, 4) !== String(year)) return false;
  return month === 'ALL' || month == null || s.slice(5, 7) === String(month).padStart(2, '0');
}

/** completion % is computed from actually completed assignments, never from scheduled ones */
export const completionPct = list => {
  const valid = list.filter(a => a.status !== 'Cancelled');
  return pct(valid.filter(a => a.status === 'Completed').length, valid.length);
};

export const groupBy = (arr, fn) => { const m = new Map(); for (const x of arr) { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };

/** latest APPROVED competency record per employee+skill */
export function currentLevels(records) {
  const m = new Map();
  for (const r of records) {
    if (r.approvalStatus === 'Pending' || r.approvalStatus === 'Rejected') continue;
    const k = r.employeeId + '|' + r.skillId, p = m.get(k);
    if (!p || (r.assessedDate || '') >= (p.assessedDate || '')) m.set(k, r);
  }
  return m;
}

/** required vs actual competency for every applicable (employee, skill) cell */
export function skillCells(employees, skills, records) {
  const cur = currentLevels(records), out = [];
  for (const e of employees) {
    if (e.status && e.status !== 'Active') continue;
    for (const s of skills) {
      if (s.active === false) continue;
      if (s.plantId !== 'ALL' && s.plantId !== e.plantId) continue;
      if (s.departmentId && s.departmentId !== e.departmentId) continue;
      if (s.sectionId && s.sectionId !== e.sectionId) continue;
      const rec = cur.get(e.id + '|' + s.id), actual = rec ? Number(rec.level) : 0, required = Number(s.requiredLevel ?? 3);
      out.push({ employee: e, skill: s, required, actual, gap: Math.max(0, required - actual), rec });
    }
  }
  return out;
}

export const rate = (num, den) => pct(num, den);

/** effectiveness: average % improvement across the areas that were measured */
export const EFF_AREAS = [
  { key: 'competency', label: 'Competency level', higherBetter: true, before: 'preLevel', after: 'postLevel' },
  { key: 'score', label: 'Assessment score', higherBetter: true, before: 'preScore', after: 'postScore' },
  { key: 'customerDefects', label: 'Customer defects', higherBetter: false, before: 'custDefBefore', after: 'custDefAfter' },
  { key: 'internalRejection', label: 'Internal rejection', higherBetter: false, before: 'intRejBefore', after: 'intRejAfter' },
  { key: 'processErrors', label: 'Process errors', higherBetter: false, before: 'errBefore', after: 'errAfter' },
  { key: 'safety', label: 'Safety awareness', higherBetter: true, before: 'safetyBefore', after: 'safetyAfter' },
  { key: 'jobPerformance', label: 'Job performance', higherBetter: true, before: 'perfBefore', after: 'perfAfter' }
];
export function improvement(rev, area) {
  const b = rev[area.before], a = rev[area.after];
  if (b == null || b === '' || a == null || a === '') return null;
  const B = Number(b), A = Number(a);
  if (B === 0) return A === 0 ? 0 : (area.higherBetter ? 100 : -100);
  return Math.round(1000 * (area.higherBetter ? (A - B) : (B - A)) / Math.abs(B)) / 10;
}
export function effectivenessVerdict(rev, thresholdPct = 10) {
  const vals = EFF_AREAS.map(a => improvement(rev, a)).filter(v => v !== null);
  if (!vals.length) return { avg: null, verdict: 'Not Measured' };
  const avg = Math.round(10 * vals.reduce((s, v) => s + v, 0) / vals.length) / 10;
  return { avg, verdict: avg >= thresholdPct ? 'Effective' : avg > 0 ? 'Partially Effective' : 'Not Effective' };
}

/** a defect's learning counts as implemented when status says so or all linked assignments are completed */
export function defectImplemented(d, assignmentsByDefect) {
  if (d.trainingStatus === 'Completed') return true;
  const l = assignmentsByDefect.get(d.id);
  return !!(l && l.length && l.every(a => a.status === 'Completed' || a.status === 'Cancelled'));
}

export function grade(questions, answers, key) {
  let got = 0, max = 0;
  for (const q of questions) { const m = Number(q.marks || 1); max += m; if (answers && Number(answers[q.id]) === Number(key[q.id])) got += m; }
  return { got, max, pct: max ? Math.round(1000 * got / max) / 10 : 0 };
}

// ---------- financial-year helpers (FY starts in month `fyStart`, default April) ----------
export const fyKeysOf = (y, fyStart = 4) => Array.from({ length: 12 }, (_, i) => { const m0 = fyStart - 1 + i, yy = y + Math.floor(m0 / 12); return `${yy}-${String((m0 % 12) + 1).padStart(2, '0')}`; });
export const fyOfKey = (k, fyStart = 4) => { const yy = Number(k.slice(0, 4)), mm = Number(k.slice(5, 7)); return mm >= fyStart ? yy : yy - 1; };
export const currentFY = (fyStart = 4, t = today()) => fyOfKey(t.slice(0, 7), fyStart);
export const fyLabel = (y, fyStart = 4) => (fyStart === 1 ? String(y) : `${String(y).slice(2)}-${String(y + 1).slice(2)}`);
/** is the date/month-key inside FY y (and, when month is not 'ALL', that calendar month)? */
export function inFY(s, y, month = 'ALL', fyStart = 4) {
  const k = mkey(s); if (!/^\d{4}-\d{2}$/.test(k) || fyOfKey(k, fyStart) !== y) return false;
  return month === 'ALL' || Number(k.slice(5)) === Number(month);
}

// ---------- forecasting (transparent least-squares trend; no black box) ----------
/** Project the next `horizon` periods from a series that may contain nulls (months without data). Needs >= 3 real points, else null. */
export function linearForecast(values, horizon = 6, { min = 0, max = Infinity } = {}) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null && Number.isFinite(Number(v))).map(([i, v]) => [i, Number(v)]);
  if (pts.length < 3) return null;
  const n = pts.length, sx = sum(pts, p => p[0]), sy = sum(pts, p => p[1]), sxy = sum(pts, p => p[0] * p[1]), sxx = sum(pts, p => p[0] * p[0]);
  const den = n * sxx - sx * sx, slope = den ? (n * sxy - sx * sy) / den : 0, icpt = (sy - slope * sx) / n;
  return Array.from({ length: horizon }, (_, h) => Math.round(Math.min(max, Math.max(min, icpt + slope * (values.length + h))) * 10) / 10);
}
/**
 * New-manpower hiring alert. For each future month: projected requirement (volume-driven + extra operators for new models),
 * buffer need, and the workforce expected to remain after projected attrition → shortfall to recruit.
 * start = {available, bufferAvailable}; months = [{required, bufferRequired, attritionPct}]
 */
export function hiringPlan(start, months, leadMonths = 2) {
  let work = (start.available || 0) + (start.bufferAvailable || 0);
  return months.map((m, i) => {
    work *= 1 - Math.max(0, m.attritionPct || 0) / 100;
    const need = (m.required || 0) + (m.bufferRequired || 0), shortfall = Math.max(0, Math.ceil(need - work - 1e-9));
    return { index: i, need: Math.round(need * 10) / 10, projectedWorkforce: Math.round(work * 10) / 10, shortfall, recruitByIndex: i - leadMonths };
  });
}
