// Who must qualify which topic, and in what order. The same rules are enforced server-side (functions/logic.js).
export const STAGES = ['S1', 'S2', 'S3', 'S4'];
export const STAGE_NAMES = { S1: 'Induction', S2: 'Departmental', S3: 'Practical / OJT', S4: 'Final Assessment' };
export const GROUPS = [{ v: 'Associate', l: 'Associate (operators) – topics by Section / process' }, { v: 'STAMAN', l: 'STAMAN (staff & management) – topics by Department' }];
export const ATTEMPTS = [{ v: 'auto', l: 'As per group (Associate: once a day, STAMAN: once a month)' }, { v: 'day', l: 'Once a day' }, { v: 'week', l: 'Once a week' }, { v: 'month', l: 'Once a month' }, { v: 'none', l: 'No limit' }];
export const ATTEMPT_TEXT = { day: 'Once a day', week: 'Once a week', month: 'Once a month', none: 'No limit' };
export const AUDIENCE = [{ v: 'Both', l: 'Associates and STAMAN' }, { v: 'Associate', l: 'Associates only' }, { v: 'STAMAN', l: 'STAMAN only' }];

/** 'Associate' | 'STAMAN' for an employee category name. Set in Master Settings → Employee Categories; guessed from the name until then. */
export function groupOf(category, masters = [], keyword = 'operator') {
  const name = String(category || '').trim().toLowerCase();
  const m = masters.find(x => x.type === 'employeeCategory' && String(x.name || '').trim().toLowerCase() === name);
  if (m?.group) return m.group;
  return /associate|operator|trainee/.test(name) || (keyword && name.includes(String(keyword).toLowerCase())) ? 'Associate' : 'STAMAN';
}

/** how often a topic may be attempted: set per category in Master Settings; by default Associates daily, STAMAN monthly */
export const attemptEvery = (category, masters = [], keyword) => {
  const name = String(category || '').trim().toLowerCase();
  const set = masters.find(x => x.type === 'employeeCategory' && String(x.name || '').trim().toLowerCase() === name)?.attemptEvery;
  return ['day', 'week', 'month', 'none'].includes(set) ? set : groupOf(category, masters, keyword) === 'Associate' ? 'day' : 'month';
};
/** first date (yyyy-mm-dd) the next attempt is allowed, '' = any time. "month" means the next calendar month. */
export const nextAttemptDate = (last, every) => {
  if (!last || every === 'none') return '';
  const d = new Date(last + 'T00:00:00Z');
  if (every === 'month') d.setUTCMonth(d.getUTCMonth() + 1, 1); else d.setUTCDate(d.getUTCDate() + (every === 'week' ? 7 : 1));
  return d.toISOString().slice(0, 10);
};
/** the date to wait for, or '' when an attempt is allowed today */
export const waitUntil = (a, every, today) => { const n = nextAttemptDate(a?.lastAttemptDate, every); return n > today ? n : ''; };

/** Associates are matched by Section (= process), STAMAN by Department. A blank Section / Department on the topic means "everyone". */
export function topicMatches(m, emp, group) {
  if (m.active === false || !(m.plantId === 'ALL' || !m.plantId || m.plantId === emp.plantId)) return false;
  if (m.audience && m.audience !== 'Both' && m.audience !== group) return false;
  if (group === 'Associate' && m.sectionId) return m.sectionId === emp.sectionId;
  return !m.departmentId || m.departmentId === emp.departmentId;
}

export /** a new joiner's topics that are due to him but not assigned yet also hold back the later stages */
const notYetAssigned = (modules, assignments, emp, group, since) => !(emp.doj >= since) ? [] : modules
  .filter(m => m.newJoinerApplies && topicMatches(m, emp, group) && !assignments.some(a => a.moduleId === m.id))
  .map(m => ({ moduleId: m.id, status: 'Pending', stage: m.stage, assessmentRequired: m.assessmentRequired }));

export const stageOf = (a, modules) => modules[a.moduleId]?.stage || a.stage || '';

/**
 * Qualification order as a number (0 = no fixed order).
 * Associates: the stage S1 → S4. STAMAN: the Step No. of the topic (1, 2, 3 …); stages do not apply to them.
 */
export const orderOf = (a, modules, group) => group === 'Associate' ? STAGES.indexOf(stageOf(a, modules)) + 1 : Number(modules[a.moduleId]?.step) > 0 ? Number(modules[a.moduleId].step) : 0;
export const orderCode = (n, group) => !n ? '' : group === 'Associate' ? `S${n}` : `Step ${n}`;
export const orderTitle = (n, group) => !n ? 'Other topics' : group === 'Associate' ? `S${n} – ${STAGE_NAMES['S' + n]}` : `Step ${n}`;

/** lowest stage / step that still has a topic to qualify (0 = nothing pending). A topic passed once never blocks again (refreshers). */
export function lowestPending(assignments, modules, examModules, group) {
  const passed = new Set(assignments.filter(a => a.status === 'Completed').map(a => a.moduleId));
  const open = assignments.filter(a => !['Completed', 'Cancelled'].includes(a.status) && !passed.has(a.moduleId) && ((modules[a.moduleId]?.assessmentRequired ?? a.assessmentRequired) || examModules.has(a.moduleId)))
    .map(a => orderOf(a, modules, group)).filter(Boolean);
  return open.length ? Math.min(...open) : 0;
}
export const isLocked = (order, lowest) => !!order && !!lowest && order > lowest;

/** ascending stage (Associates) or step (STAMAN), topics without one last */
export const byOrder = (a, b) => (a.order || 999) - (b.order || 999) || String(a.name || a.moduleName || '').localeCompare(String(b.name || b.moduleName || ''));
