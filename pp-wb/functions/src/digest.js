// Pure calculations on the wb_reports documents. Nothing here reads reporter identity: only id, category, plant, severity, status, date.
export const DEFAULT_SLA = { high: 3, medium: 7, low: 14 };
export const SEVERITIES = ['high', 'medium', 'low'];
const DAY = 86400000;

export const istDate = (ms) => new Date(ms + 330 * 60000).toISOString().slice(0, 10);       // YYYY-MM-DD in IST
export const istHour = (ms) => new Date(ms + 330 * 60000).getUTCHours();
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);

export function normaliseReport(id, d) {
  const t = Date.parse(d.date); const sev = SEVERITIES.includes(String(d.severity).toLowerCase()) ? String(d.severity).toLowerCase() : 'medium';
  const st = ['new', 'reviewing', 'resolved'].includes(d.status) ? d.status : 'new';
  return { id: String(d.id || id), category: String(d.category || 'Uncategorised'), plant: String(d.plantName || 'Unassigned'), severity: sev, status: st, t: Number.isFinite(t) ? t : null };
}

export function analyse(reports, { now = Date.now(), sla = DEFAULT_SLA } = {}) {
  const R = reports.map(r => normaliseReport(r.id, r)).filter(r => r.t !== null);
  const open = R.filter(r => r.status !== 'resolved');
  const age = r => Math.max(0, Math.floor((now - r.t) / DAY));
  const limit = r => Number(sla[r.severity] ?? DEFAULT_SLA[r.severity]);
  const overdue = open.map(r => ({ ...r, age: age(r), sla: limit(r), over: age(r) - limit(r) })).filter(r => r.over > 0).sort((a, b) => b.over - a.over || b.age - a.age);
  const count = (list, f) => { const m = new Map(); list.forEach(r => m.set(f(r), (m.get(f(r)) || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  return {
    total: R.length, open: open.length, newCount: R.filter(r => r.status === 'new').length, reviewing: R.filter(r => r.status === 'reviewing').length, resolved: R.filter(r => r.status === 'resolved').length,
    last24h: R.filter(r => now - r.t <= DAY).length, last7d: R.filter(r => now - r.t <= 7 * DAY).length,
    unacknowledged: open.filter(r => r.status === 'new' && age(r) >= 1).length,
    openBySeverity: Object.fromEntries(SEVERITIES.map(s => [s, open.filter(r => r.severity === s).length])),
    byPlant: count(open, r => r.plant).slice(0, 8), byCategory: count(open, r => r.category).slice(0, 6),
    overdue, overdueBySeverity: Object.fromEntries(SEVERITIES.map(s => [s, overdue.filter(r => r.severity === s).length])),
    oldestOpen: [...open].map(r => ({ ...r, age: age(r) })).sort((a, b) => b.age - a.age).slice(0, 5)
  };
}
