import { DEFAULT_SETTINGS } from '../../shared/constants.js';
import { addDays } from '../../shared/dates.js';
import { mergeSettings } from '../../shared/frm.js';
import { planReminders } from '../../shared/reminders.js';
import { deliver, senderResolver } from '../mail.js';
import { loadSettings, queryAll, todayOf } from '../core.js';
import { refreshConcern } from './concerns.js';

export async function runReminders(ctx, { only, afterMeetingHours = false } = {}) {
  const today = todayOf(ctx);
  const plantsArr = (await queryAll(ctx, 'plants', [['active', '==', true]]));
  const plants = Object.fromEntries(plantsArr.map((p) => [p.id, p]));
  const gs = await ctx.db.collection('application_settings').doc('global').get();
  const settingsByPlant = {};
  for (const p of plantsArr) { const s = await ctx.db.collection('application_settings').doc(p.id).get(); settingsByPlant[p.id] = mergeSettings(gs.exists ? gs.data() : {}, s.exists ? s.data() : {}); }
  const users = (await queryAll(ctx, 'users', [['active', '==', true]])).map((u) => ({ ...u, uid: u.id }));
  const employees = await queryAll(ctx, 'employees', [['inFrm', '==', true]]);
  const concerns = (await queryAll(ctx, 'frm_concerns', [['status', '==', 'open']], { limit: 5000 })).filter((c) => !c.deleted && plants[c.plantId]);
  const actions = (await queryAll(ctx, 'corrective_actions', [['done', '==', false]], { limit: 20000 })).filter((a) => a.concernStatus === 'open');
  const meetings = (await queryAll(ctx, 'meetings', [['date', '>=', addDays(today, -14)], ['date', '<=', addDays(today, 1)]])).filter((m) => plants[m.plantId]);
  const att = await queryAll(ctx, 'meeting_attendance', [['date', '>=', addDays(today, -14)]], { limit: 20000 });
  const attDays = new Set(att.map((a) => `${a.plantId}_${a.date}`));
  const attendanceMeetingIds = meetings.filter((m) => attDays.has(`${m.plantId}_${m.date}`)).map((m) => m.id);
  const checks = (await queryAll(ctx, 'effectiveness_checks', [['status', '==', 'pending'], ['dueDate', '<=', addDays(today, 7)]])).filter((k) => plants[k.plantId]);
  const closedConcernsById = {};
  for (const k of checks) { if (!closedConcernsById[k.concernId]) { const s = await ctx.db.collection('frm_concerns').doc(k.concernId).get(); if (s.exists) closedConcernsById[k.concernId] = { id: s.id, ...s.data() }; } }
  const msgs = planReminders({ today, plants, settingsByPlant, users, employees, concerns, actions, meetings, attendanceMeetingIds, effChecks: checks, closedConcernsById, only, afterMeetingHours });
  const senderOf = senderResolver(ctx, loadSettings);
  const out = { planned: msgs.length, sent: 0, skipped: 0, pending: 0, failed: 0 };
  for (const m of msgs) {
    const r = await deliver(ctx, { ...m, to: m.to.map((e) => e.toLowerCase()) }, { users, senderOf });
    if (r.skipped) out.skipped++; else if (r.status === 'sent') out.sent++; else if (r.status === 'pending-config') out.pending++; else out.failed++;
  }
  return out;
}

// Nightly: age / overdue / RYG change with time even when nobody edits a record.
export async function runRecompute(ctx) {
  const open = await queryAll(ctx, 'frm_concerns', [['status', '==', 'open']], { limit: 5000 });
  let n = 0;
  for (const c of open) { if (c.deleted) continue; await refreshConcern(ctx, c.id); n++; }
  return { recomputed: n };
}
export { DEFAULT_SETTINGS };
