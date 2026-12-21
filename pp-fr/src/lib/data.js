import { backend } from './backend.js';
import { deptKpis } from '@shared/ryg.js';

export const yearRange = (y) => [`${y}-01-01`, `${y}-12-31`];
export const loadConcerns = (scope, { from, to, limit } = {}) => backend.list('frm_concerns', { plantIds: scope, where: [['deleted', '==', false], ...(from ? [['dateOpened', '>=', from]] : []), ...(to ? [['dateOpened', '<=', to]] : [])], orderBy: ['dateOpened', 'desc'], limit });
export const loadAttendance = (scope, from, to) => backend.list('meeting_attendance', { plantIds: scope, where: [['date', '>=', from], ['date', '<=', to]] });
export const loadOpenActions = (scope) => backend.list('corrective_actions', { plantIds: scope, where: [['done', '==', false]], orderBy: ['targetDate', 'asc'], limit: 5000 }).then((r) => r.filter((a) => a.concernStatus === 'open' && !a.na));
export const loadMeetings = (scope, from, to) => backend.list('meetings', { plantIds: scope, where: [['date', '>=', from], ['date', '<=', to]], orderBy: ['date', 'asc'] }).then((r) => r.filter((m) => !m.deleted));

export function groupBy(list, f) { const m = {}; for (const x of list) (m[f(x)] ||= []).push(x); return m; }

export function attendanceStats(rows) {
  const t = { total: rows.length, P: 0, D: 0, A: 0 };
  for (const r of rows) t[r.code] += 1;
  return { ...t, present: t.P + t.D, pct: t.total ? Math.round(((t.P + t.D) / t.total) * 1000) / 10 : 0 };
}
// Per-department KPI table (mirrors Excel Sheet3): total / open / closed / commitment % / avg days
export function deptTable(concerns, depById, actions = [], today) {
  const g = groupBy(concerns, (c) => c.deptId || 'none');
  return Object.entries(g).map(([id, list]) => ({ id, code: depById[id]?.code || '—', name: depById[id]?.name || 'Unassigned', ...deptKpis(list), red: list.filter((c) => c.status === 'open' && c.ryg === 'R').length, overdueActions: actions.filter((a) => a.deptId === id && a.targetDate < today).length })).sort((a, b) => b.total - a.total);
}
export const overdueActions = (actions, today) => actions.filter((a) => a.targetDate && a.targetDate < today);
