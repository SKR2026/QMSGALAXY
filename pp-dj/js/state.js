// Global app state, reference-data cache and permission matrix
export const state = {
  user: null, profile: null,
  plantFilter: 'ALL',                       // Super Admin plant selector ("ALL" = consolidated)
  year: new Date().getFullYear(), month: 'ALL',
  unsubs: [],                               // onSnapshot listeners cleaned on route change
  settings: { general: {}, competency: {}, notifications: {} }
};
export const ref = {                        // reference data (small collections, cached after login)
  plants: [], departments: [], sections: [], designations: [], trainingCategories: [], trainingModules: [], masters: [],
  byId: {}
};

export const ROLES = {
  superAdmin: 'Super Admin', plantAdmin: 'Plant Admin', deptHead: 'Department Head', trainer: 'Trainer', employee: 'Employee'
};
/** selected Year/Month pills ('ALL' = no restriction) applied to a yyyy-mm-dd date; undated rows only pass when nothing is selected */
export function inSelPeriod(d) {
  if (state.year === 'ALL' && state.month === 'ALL') return true;
  const s = String(d || ''); if (!/^\d{4}-\d{2}/.test(s)) return false;
  return (state.year === 'ALL' || s.slice(0, 4) === String(state.year)) && (state.month === 'ALL' || s.slice(5, 7) === String(state.month).padStart(2, '0'));
}
export const periodYear = () => (state.year === 'ALL' ? new Date().getFullYear() : state.year);
export const role = () => state.profile?.role;
export const isSuper = () => role() === 'superAdmin';
export const isEmployee = () => role() === 'employee';
export const myPlant = () => state.profile?.plantId || null;
export const activePlant = () => (isSuper() ? (state.plantFilter === 'ALL' ? null : state.plantFilter) : myPlant());

// Menu + permissions. Hiding items is cosmetic only – real enforcement is in firestore.rules / functions.
const S = 'superAdmin', P = 'plantAdmin', H = 'deptHead', T = 'trainer', E = 'employee';
export const MENU = [
  { id: 'dashboard', label: 'Dashboard', icon: 'speedometer2', view: [S, P, H, T], write: [] },
  { id: 'mytraining', label: 'My Training', icon: 'person-badge', view: [S, P, H, T, E], write: [] },      // everyone is also a learner
  { id: 'employees', label: 'Employee Management', icon: 'people', view: [S, P, H], write: [S, P] },
  { id: 'newjoiner', label: 'New Joiner Training', icon: 'person-plus', view: [S, P, T], write: [S, P, T] },
  { id: 'existing', label: 'Existing Employee Training', icon: 'person-workspace', view: [S, P, T], write: [S, P, T] },
  { id: 'calendar', label: 'Training Calendar', icon: 'calendar3', view: [S, P, H, T, E], write: [] },
  { id: 'planning', label: 'Training Planning', icon: 'clipboard-check', view: [S, P, H, T], write: [S, P] },
  { id: 'skillmatrix', label: 'Skill Matrix', icon: 'grid-3x3-gap', view: [S, P, H, T, E], write: [S, P, H, T] },
  { id: 'dignity', label: 'Dignity Skill Matrix', icon: 'trophy', view: [S, P, H, T], write: [S, P, T] },
  { id: 'assessment', label: 'Competency Assessment', icon: 'ui-checks', view: [S, P, T], write: [S, P, T] },
  { id: 'certification', label: 'Certification', icon: 'award', view: [S, P, H, E], write: [S, P, H] },
  { id: 'tni', label: 'Training Need Identification', icon: 'bullseye', view: [S, P, H], write: [S, P, H] },
  { id: 'trainingrequest', label: 'Training Request', icon: 'send-check', view: [S, P, H], write: [S, P, H] },
  { id: 'effectiveness', label: 'Training Effectiveness', icon: 'graph-up-arrow', view: [S, P, H, T], write: [S, P, H, T] },
  { id: 'library', label: 'DOJO Learning Library', icon: 'journal-bookmark', view: [S, P, T, E], write: [S, P] },
  { id: 'defects', label: 'Defect-Based Learning', icon: 'bug', view: [S, P, H, T], write: [S, P, H, T] },
  { id: 'manpower', label: 'Manpower Planning', icon: 'diagram-3', view: [S, P], write: [S, P] },
  { id: 'reports', label: 'Reports', icon: 'file-earmark-bar-graph', view: [S, P, H], write: [] },
  { id: 'notifications', label: 'Notifications', icon: 'bell', view: [S], write: [S] },
  { id: 'master', label: 'Master Settings', icon: 'sliders', view: [S], write: [S] },
  { id: 'users', label: 'User Management', icon: 'shield-lock', view: [S, P], write: [S, P] },
  { id: 'audit', label: 'Audit Trail', icon: 'journal-text', view: [S], write: [] }
];
export const canView = id => !!MENU.find(m => m.id === id)?.view.includes(role());
export const canWrite = id => !!MENU.find(m => m.id === id)?.write.includes(role());

/** a Department Head works with his own department only ('' = no restriction) */
export const headDept = () => (role() === 'deptHead' && state.profile.departmentId) || '';
/** drop rows of other departments for a Department Head. Rows without a department, and his own personal records, stay. */
export function deptScope(rows) {
  const d = headDept(); if (!d) return rows;
  const me = state.profile.employeeId;
  return rows.filter(r => !r.departmentId || r.departmentId === d || (me && (r.employeeId === me || r.id === me)));
}

// ----- reference helpers -----
export function indexRef() {
  ref.byId = {};
  for (const k of ['plants', 'departments', 'sections', 'designations', 'trainingCategories', 'trainingModules', 'masters']) {
    ref.byId[k] = Object.fromEntries(ref[k].map(x => [x.id, x]));
  }
}
export const nm = (collection, id) => (id === 'ALL' ? 'All Plants' : ref.byId[collection]?.[id]?.name || id || '');
export const mod = id => ref.byId.trainingModules?.[id];
export const plantName = id => nm('plants', id);
export const masterOpts = type => ref.masters.filter(m => m.type === type && m.active !== false).map(m => ({ v: m.name, l: m.name }));
export const plantOpts = (withAll = false) =>
  [...(withAll ? [{ v: 'ALL', l: 'All Plants (Corporate)' }] : []), ...ref.plants.filter(p => p.active !== false).map(p => ({ v: p.id, l: p.name }))];
/** options for a ref collection, limited to a plant (plus corporate-shared items) */
export function opts(collection, { plantId, filter } = {}) {
  return ref[collection]
    .filter(x => (!headDept() || (collection !== 'departments' || x.id === headDept()) && (collection !== 'sections' || x.departmentId === headDept())) && x.active !== false && (!plantId || x.plantId === 'ALL' || x.plantId === plantId) && (!filter || filter(x)))
    .map(x => ({ v: x.id, l: x.name })).sort((a, b) => a.l.localeCompare(b.l));
}
const DEFAULT_SCALE = [
  { level: 1, name: 'Bronze', color: '#cd7f32' }, { level: 2, name: 'Silver', color: '#a8b0b9' },
  { level: 3, name: 'Gold', color: '#e0a800' }, { level: 4, name: 'Diamond', color: '#2f80ed' }];
export function competencyScale() {
  const lv = state.settings.competency?.levels;
  if (!(lv?.length === 4 && [1, 2, 3, 4].every(n => lv.some(x => Number(x.level) === n)))) return DEFAULT_SCALE;
  // a blank saved name would give empty dropdown entries – fall back to the default name / colour
  return DEFAULT_SCALE.map(d => { const x = lv.find(y => Number(y.level) === d.level); return { ...d, ...x, level: d.level, name: String(x.name ?? '').trim() || d.name, color: x.color || d.color }; });
}
/** Display name of a competency level: Bronze / Silver / Gold / Diamond; 0 or none = not yet assessed */
export const levelLabel = l => { const n = Number(l); if (!n) return 'Not assessed'; const s = competencyScale().find(x => Number(x.level) === n); return s ? s.name : `Level ${n}`; };
export const levelName = levelLabel;
/** manpower operator levels are stored as L1–L4 and map to Bronze–Diamond */
export const opLevelLabel = l => levelLabel(Number(String(l).replace(/\D/g, '')));
