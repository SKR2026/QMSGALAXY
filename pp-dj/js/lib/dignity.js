// Dignity score / workstation-wise skill matrix – PURE business rules (no Firebase, no DOM) so they can be unit-tested in Node.
//
//  Workstation  → belongs to a department (+ optional section); has a criticality category 1–4 (Bronze…Diamond).
//  Theory topic → mapped to a department / section, or to everything (blank).
//  An employee is measured against EVERY active workstation and topic that applies to his department / section:
//      Practical %  = Σ workstation scores ÷ (number of workstations × 100) × 100      (not assessed = 0)
//      Theory %     = Σ topic scores        ÷ (number of topics      × 100) × 100      (not assessed = 0)
//      Dignity      = (Practical % + Theory %) ÷ 2
//  Score basis per item:  'latest' = most recent assessment in the period · 'all' = average of all assessments in the period.
import { fyKeysOf, MONTHS } from '../calc.js';

export const DEFAULT_RULES = {
  practicalPass: 92.5,          // minimum practical observation score (%) for a workstation to count as passed
  theoryPass: 75,               // minimum written-test score (%) for a topic to count as passed
  requalMonths: 6,              // re-qualification interval
  basis: 'latest',              // default score basis: 'latest' | 'all'
  bandSupervision: 50,          // score ≥ this → "can work under supervision"   (below = under training)
  bandIndependent: 75,          // score ≥ this → "can work independently"
  bandTrainer: 92.5,            // score ≥ this → "can train others"
  ratingA: 90, ratingB: 75, ratingC: 60,   // dignity ≥ A → A, ≥ B → B, ≥ C → C, else D
  gate: true                    // A/B need every assessed item to pass; otherwise the rating is capped at C
};
export const SYMBOLS = ['Not assessed', 'Under training', 'Can work under supervision', 'Can work independently', 'Can train others'];
export const rulesOf = stored => ({ ...DEFAULT_RULES, ...Object.fromEntries(Object.entries(stored || {}).filter(([k, v]) => k in DEFAULT_RULES && v !== '' && v != null && !Number.isNaN(v))) });

const r1 = n => Math.round(n * 10) / 10;
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** financial-year date range: fy = calendar year in which the FY starts */
export function fyRange(fy, fyStart = 4) {
  const k = fyKeysOf(fy, fyStart), last = k[11], y = Number(last.slice(0, 4)), m = Number(last.slice(5));
  return { from: k[0] + '-01', to: ymd(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate()), keys: k };
}
export function addMonths(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z'); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString().slice(0, 10);
}

// ---------- which items apply to an employee ----------
const plantOk = (item, emp) => !item.plantId || item.plantId === 'ALL' || item.plantId === emp.plantId;
const scopeOk = (item, emp) => (!item.departmentId || item.departmentId === emp.departmentId) && (!item.sectionId || item.sectionId === emp.sectionId);
export const applies = (item, emp) => item.active !== false && plantOk(item, emp) && scopeOk(item, emp);
export const workstationsFor = (emp, all) => all.filter(w => applies(w, emp)).sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true }) || String(a.name).localeCompare(String(b.name)));
export const topicsFor = (emp, all) => all.filter(t => applies(t, emp)).sort((a, b) => String(a.name).localeCompare(String(b.name)));

// ---------- score of one item ----------
/** recs = assessments of ONE employee + ONE item. Returns { score|null, count, last } */
export function pickScore(recs, basis = 'latest', from = '', to = '9999-12-31') {
  const r = recs.filter(x => x.date && x.date >= from && x.date <= to && Number.isFinite(Number(x.score))).sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
  if (!r.length) return { score: null, count: 0, last: '' };
  const last = r[r.length - 1];
  return { score: basis === 'all' ? r1(r.reduce((s, x) => s + Number(x.score), 0) / r.length) : Number(last.score), count: r.length, last: last.date };
}
/** 0 = not assessed, 1 under training, 2 under supervision, 3 independent, 4 can train others */
export function symbolLevel(score, rules = DEFAULT_RULES) {
  if (score == null) return 0;
  const R = rulesOf(rules);
  return score >= R.bandTrainer ? 4 : score >= R.bandIndependent ? 3 : score >= R.bandSupervision ? 2 : 1;
}
export function ratingFor(dignity, rules = DEFAULT_RULES) {
  if (dignity == null) return '';
  const R = rulesOf(rules); return dignity >= R.ratingA ? 'A' : dignity >= R.ratingB ? 'B' : dignity >= R.ratingC ? 'C' : 'D';
}
/** index assessments by employee + item for fast look-ups: Map('employeeId|itemId' → records[]) */
export const groupRecs = (recs, key) => { const m = new Map(); for (const r of recs) { const k = r.employeeId + '|' + r[key]; (m.get(k) || m.set(k, []).get(k)).push(r); } return m; };

/**
 * Everything the skill matrix / skill card / multi-skill matrix show for one employee.
 * data = { workstations, topics, wsRecs, thRecs }  (all of the plant; filtered here)
 * opt  = { basis, from, to, rules, today }
 */
export function compute(emp, data, { basis = 'latest', from = '', to = '9999-12-31', rules = DEFAULT_RULES, today = '' } = {}) {
  const R = rulesOf(rules), wsG = data.wsGroups || groupRecs(data.wsRecs || [], 'workstationId'), thG = data.thGroups || groupRecs(data.thRecs || [], 'topicId');
  const current = !today || to >= today;                      // "re-qualification due" only makes sense for a period that includes today
  const row = (item, g, pass) => {
    const p = pickScore(g.get(emp.id + '|' + item.id) || [], basis, from, to), due = current && !!today && !!p.last && addMonths(p.last, R.requalMonths) < today;
    return { item, id: item.id, name: item.name, code: item.code || '', category: Number(item.category) || 0, critical: !!item.critical, score: p.score, count: p.count, last: p.last, symbol: symbolLevel(p.score, R), pass: p.score == null ? null : p.score >= pass, due };
  };
  const practical = workstationsFor(emp, data.workstations || []).map(w => row(w, wsG, R.practicalPass));
  const theory = topicsFor(emp, data.topics || []).map(t => row(t, thG, R.theoryPass));
  const avg = rows => rows.length ? r1(rows.reduce((s, x) => s + (x.score || 0), 0) / rows.length) : null;
  const P = avg(practical), T = avg(theory);
  const parts = [P, T].filter(x => x != null), dignity = parts.length ? r1(((P ?? 0) + (T ?? 0)) / parts.length) : null;
  const failed = [...practical, ...theory].filter(x => x.pass === false), dueRows = [...practical, ...theory].filter(x => x.due);
  let rating = ratingFor(dignity, R), capped = false;
  if (R.gate && failed.length && (rating === 'A' || rating === 'B')) { rating = 'C'; capped = true; }
  return {
    practical, theory, P, T, dignity, rating, capped, failed, dueRows,
    coverage: { ws: practical.filter(x => x.score != null).length, wsTotal: practical.length, th: theory.filter(x => x.score != null).length, thTotal: theory.length }
  };
}

// ---------- multi-skill plan ----------
/** plans = msPlans docs ({employeeId, workstationId, month 'yyyy-mm'}) ; result.practical rows come from compute() */
export function planStats(emp, plans, result, keys, rules = DEFAULT_RULES) {
  const R = rulesOf(rules), mine = plans.filter(p => p.employeeId === emp.id && keys.includes(p.month));
  const score = new Map(result.practical.map(r => [r.id, r.score]));
  const actual = mine.filter(p => (score.get(p.workstationId) ?? -1) >= R.practicalPass).length;
  return { plan: mine.length, actual, pct: mine.length ? Math.round(1000 * actual / mine.length) / 10 : 0, compliant: mine.length > 0 && actual >= mine.length, mine };
}
export const monthLabel = k => `${MONTHS[Number(k.slice(5)) - 1]} ${k.slice(2, 4)}`;
