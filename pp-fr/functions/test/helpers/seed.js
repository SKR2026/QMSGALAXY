import { FakeDb, fakeAuth, fakeMailer } from './fakeDb.js';

export const NOW = new Date('2026-12-21T05:00:00Z'); // 10:30 IST, Mon 21 Dec 2026
export function setup() {
  const db = new FakeDb(); const mailer = fakeMailer(); const auth = fakeAuth();
  const put = (c, id, d) => db.col(c).set(id, d);
  put('plants', 'ynr', { code: 'YNR', name: 'Yamuna Nagar', active: true });
  put('plants', 'bwl', { code: 'BWL', name: 'Bawal', active: true });
  put('departments', 'ynr_mld', { plantId: 'ynr', code: 'MLD', name: 'Moulding', active: true });
  put('departments', 'ynr_qaf', { plantId: 'ynr', code: 'QAF', name: 'Quality Assurance Final', active: true });
  put('departments', 'bwl_mld', { plantId: 'bwl', code: 'MLD', name: 'Moulding', active: true });
  const user = (uid, role, plantIds, extra = {}) => put('users', uid, { email: `${uid}@poly.test`, name: uid, role, plantIds, active: true, ...extra });
  user('sa', 'superAdmin', []); user('corp', 'corporateQms', []); user('top', 'topManagement', []);
  user('qms_y', 'plantQms', ['ynr']); user('qms_b', 'plantQms', ['bwl']);
  user('head_y', 'plantHead', ['ynr']); user('dh_y', 'deptHead', ['ynr'], { deptId: 'ynr_mld' }); user('dh_y2', 'deptHead', ['ynr'], { deptId: 'ynr_qaf' });
  user('part_y', 'participant', ['ynr']);
  put('application_settings', 'global', { email: { senderEmail: 'frm@poly.test', fromName: 'FRM', appBaseUrl: 'https://frm.example', ccAlways: ['mgmt@poly.test'] } });
  const ctxFor = (uid, now = NOW) => ({ db, auth, mailer, uid, now });
  return { db, mailer, auth, ctxFor, put };
}
