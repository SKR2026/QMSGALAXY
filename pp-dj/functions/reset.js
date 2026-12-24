/**
 * "Make the app fresh" – deletes everything that was entered while testing (Super Admin only, see resetAppData in index.js).
 *   mode 'records' : transactions only; plants, departments, employees, modules, question papers, library and skill set-up stay
 *   mode 'all'     : transactions AND set-up / master lists
 *   logins: true   : also delete every login except Super Admins
 * Never touched: Super Admin logins, systemSettings (branding, rules), mailConfig (Gmail), attendanceKeys (API key).
 */
const RECORDS = ['trainingRequests', 'trainingAssignments', 'trainingAttendance', 'trainingPlans', 'trainingNeeds', 'assessmentResults', 'certificates', 'competencyRecords', 'theoryAssessments', 'wsAssessments', 'msPlans',
  'effectivenessReviews', 'effectivenessSheets', 'externalFeedback', 'defectLearning', 'productionVolume', 'manpowerPlanning', 'absenteeismRecords', 'attritionRecords', 'attendanceDaily', 'examSessions', 'notifications', 'userAlerts', 'activityLogs'];
const SETUP = ['employees', 'trainingModules', 'trainingCategories', 'assessments', 'assessmentKeys', 'examTranslations', 'skillMatrices', 'workstations', 'theoryTopics', 'learningMaterials',
  'departments', 'sections', 'designations', 'masters', 'empCodeConfig', 'plants'];

const colsFor = mode => (mode === 'all' ? [...RECORDS, ...SETUP] : RECORDS);

/** storage paths ("plants/…") of the files attached to a document, however deeply nested */
function filePaths(v, out = []) {
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === 'path' && typeof x === 'string' && x.startsWith('plants/')) out.push(x); else filePaths(x, out); }
  return out;
}

async function status(db) {
  const count = async c => (await db.collection(c).select().get()).size;
  const by = async cols => Object.fromEntries((await Promise.all(cols.map(async c => [c, await count(c)]))).filter(([, n]) => n));
  const [records, setup, users] = await Promise.all([by(RECORDS), by(SETUP), db.collection('users').get()]);
  return { records, setup, logins: users.docs.filter(d => d.data().role !== 'superAdmin').length };
}

async function run({ db, auth, bucket, mode, logins = false }) {
  if (!['records', 'all'].includes(mode)) throw new Error('Unknown reset type');
  const byCollection = {}, paths = new Set(); let deleted = 0, users = 0; const failed = [];
  for (const c of colsFor(mode)) {
    for (;;) {                                                                 // page through, 400 deletes per batch
      const s = await db.collection(c).limit(400).get(); if (!s.docs.length) break;
      const b = db.batch(); s.docs.forEach(d => { filePaths(d.data()).forEach(p => paths.add(p)); b.delete(d.ref); }); await b.commit();
      byCollection[c] = (byCollection[c] || 0) + s.docs.length; deleted += s.docs.length;
    }
  }
  if (logins) {
    for (const d of (await db.collection('users').get()).docs) {
      if (d.data().role === 'superAdmin') continue;
      try { await auth.deleteUser(d.id); } catch (e) { if (e.code !== 'auth/user-not-found') { failed.push(d.data().email || d.id); continue; } }
      await d.ref.delete(); users++;
    }
  }
  let files = 0;
  for (const p of paths) { try { await bucket.file(p).delete({ ignoreNotFound: true }); files++; } catch (e) { console.warn('file not deleted', p, e.message); } }
  return { deleted, byCollection, logins: users, loginsNotDeleted: failed, files };
}

module.exports = { RECORDS, SETUP, colsFor, filePaths, status, run };
