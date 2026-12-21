// Runs the real React app against the REAL Cloud Function handlers, backed by an in-memory Firestore.
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../App.jsx';
import { AppProvider } from '../lib/app.jsx';
import { setBackend } from '../lib/backend.js';
import { AppError } from '@functions/src/core.js';
import * as concerns from '@functions/src/handlers/concerns.js';
import * as meetings from '@functions/src/handlers/meetings.js';
import * as master from '@functions/src/handlers/master.js';
import * as users from '@functions/src/handlers/users.js';
import * as importer from '@functions/src/handlers/importer.js';
import { runReminders } from '@functions/src/handlers/jobs.js';
import { markRead } from '@functions/src/handlers/notifications.js';
import { FakeDb, fakeAuth, fakeMailer } from '@functions/test/helpers/fakeDb.js';

const H = { ...concerns, ...meetings, saveMaster: master.saveMaster, saveSettings: master.saveSettings, manageUser: users.manageUser, listUsers: users.listUsers, ...importer, markNotificationsRead: markRead, runRemindersNow: (c) => runReminders(c, { afterMeetingHours: true }) };

export function createWorld() {
  const db = new FakeDb(); const auth = fakeAuth(); const mailer = fakeMailer(); let uid = null; let listeners = [];
  const put = (c, id, d) => db.col(c).set(id, JSON.parse(JSON.stringify(d)));
  put('plants', 'ynr', { code: 'YNR', name: 'Yamuna Nagar', active: true }); put('plants', 'bwl', { code: 'BWL', name: 'Bawal', active: true });
  for (const [p, c, n] of [['ynr', 'MLD', 'Moulding'], ['ynr', 'QAF', 'Quality Assurance Final'], ['bwl', 'MLD', 'Moulding']]) put('departments', `${p}_${c.toLowerCase()}`, { plantId: p, code: c, name: n, active: true });
  const u = (id, role, plantIds, x = {}) => put('users', id, { email: `${id}@poly.test`, name: id, role, plantIds, active: true, ...x });
  u('sa', 'superAdmin', []); u('corp', 'corporateQms', []); u('qms', 'plantQms', ['ynr']); u('head', 'plantHead', ['ynr']); u('dh', 'deptHead', ['ynr'], { deptId: 'ynr_mld' }); u('part', 'participant', ['ynr']); u('qmsb', 'plantQms', ['bwl']); u('top', 'topManagement', []);
  put('employees', 'e1', { plantId: 'ynr', name: 'Krishan Kumar', deptId: 'ynr_qaf', deptCode: 'QAF', inFrm: true, active: true, email: 'k@poly.test' });
  put('employees', 'e2', { plantId: 'ynr', name: 'Rakesh', deptId: 'ynr_mld', deptCode: 'MLD', inFrm: true, active: true });
  put('customers', 'c1', { plantId: 'ynr', name: 'Maruti', active: true });
  put('application_settings', 'global', { email: { senderEmail: 'frm@poly.test', fromName: 'FRM', appBaseUrl: 'https://frm.test' } });
  const cmp = (o) => (a, b) => { const [k, dir] = o; const x = a[k], y = b[k]; return (x < y ? -1 : x > y ? 1 : 0) * (dir === 'desc' ? -1 : 1); };
  const impl = {
    onAuth: (cb) => { listeners.push(cb); Promise.resolve().then(() => cb(uid ? { uid, email: `${uid}@poly.test` } : null)); return () => { listeners = listeners.filter((x) => x !== cb); }; },
    signIn: async () => {}, signOut: async () => { uid = null; listeners.forEach((cb) => cb(null)); }, resetPassword: async () => {},
    async call(name, data) { if (!H[name]) throw new Error(`No handler ${name}`); try { return JSON.parse(JSON.stringify((await H[name]({ db, auth, mailer, uid, now: new Date() }, JSON.parse(JSON.stringify(data || {})))) ?? null)); } catch (e) { if (e instanceof AppError) { const x = new Error(e.message); x.code = e.code; throw x; } throw e; } },
    async get(col, id) { const s = await db.collection(col).doc(id).get(); return s.exists ? { id, ...s.data() } : null; },
    async list(col, { plantIds = null, where = [], orderBy: ob, limit: lim } = {}) {
      const run = async (pid) => { let q = db.collection(col); if (pid) q = q.where('plantId', '==', pid); for (const w of where) q = q.where(...w); if (ob) q = q.orderBy(...ob); if (lim) q = q.limit(lim); return (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() })); };
      const rows = plantIds ? (await Promise.all(plantIds.map(run))).flat() : await run(null); if (plantIds && plantIds.length > 1 && ob) rows.sort(cmp(ob)); return rows;
    },
    upload: async (path) => ({ path }), url: async () => 'about:blank',
  };
  setBackend(impl);
  return { db, auth, mailer, put, as: (id) => { uid = id; }, call: (name, data, as) => { const prev = uid; uid = as || uid; return impl.call(name, data).finally(() => { uid = prev; }); } };
}
export function mount(path = '/dashboard') { return render(<MemoryRouter initialEntries={[path]}><AppProvider><App /></AppProvider></MemoryRouter>); }
