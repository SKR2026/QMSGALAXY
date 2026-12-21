import { CORP_ROLES } from './constants.js';

const QMS = ['superAdmin', 'corporateQms', 'plantQms'];
const HEADS = [...QMS, 'plantHead'];
export const PERMS = {
  'concern.create': HEADS,
  'concern.edit': HEADS,
  'concern.close': HEADS,
  'concern.delete': HEADS,
  'concern.reopen': ['superAdmin', 'corporateQms', 'plantHead'],
  'ryg.override': ['superAdmin', 'corporateQms', 'plantHead'],
  'stage.manage': HEADS, // change target dates, verify, mark N/A for any stage
  'stage.update': [...HEADS, 'deptHead', 'participant'], // further limited to own actions in the handler
  'effectiveness.save': [...HEADS, 'deptHead'],
  'meeting.manage': HEADS,
  'attendance.mark': HEADS,
  'attendance.correct': QMS,
  'minutes.save': HEADS,
  'master.plants': ['superAdmin'],
  'master.data': QMS,
  'settings.global': ['superAdmin', 'corporateQms'],
  'settings.plant': QMS,
  'user.manage': QMS,
  'import': QMS,
  'audit.view': QMS,
  'emaillog.view': QMS,
};

export const isCorporate = (p) => !!p && CORP_ROLES.includes(p.role);
export const hasRole = (p, perm) => !!p && p.active !== false && (PERMS[perm] || []).includes(p.role);
export const plantAllowed = (p, plantId) => !!p && p.active !== false && (isCorporate(p) || (p.plantIds || []).includes(plantId));
// Permission AND plant scope. Plant roles act only on their own plants; corporate roles on all.
export const can = (p, perm, plantId) => hasRole(p, perm) && (plantId === undefined || plantAllowed(p, plantId));
export const visiblePlantIds = (p, allIds) => (isCorporate(p) ? allIds : (p?.plantIds || []).filter((i) => allIds.includes(i)));
export const MANAGEABLE_ROLES = {
  superAdmin: ['superAdmin', 'corporateQms', 'plantQms', 'plantHead', 'deptHead', 'participant', 'topManagement'],
  corporateQms: ['corporateQms', 'plantQms', 'plantHead', 'deptHead', 'participant', 'topManagement'],
  plantQms: ['deptHead', 'participant'],
};
