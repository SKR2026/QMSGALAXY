// Firestore security-rules tests (run with the emulator: see README "Testing")
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, addDoc, serverTimestamp } from 'firebase/firestore';
import fs from 'fs';
const env = await initializeTestEnvironment({ projectId: 'demo-dojo', firestore: { rules: fs.readFileSync(process.env.RULES || 'firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
const U = { sa: { role: 'superAdmin' }, pa1: { role: 'plantAdmin', plantId: 'p1' }, pa2: { role: 'plantAdmin', plantId: 'p2' }, tr1: { role: 'trainer', plantId: 'p1' }, hd1: { role: 'deptHead', plantId: 'p1', departmentId: 'd1' }, emp1: { role: 'employee', plantId: 'p1', employeeId: 'p1__E1' }, off: { role: 'plantAdmin', plantId: 'p3' }, gone: { role: 'plantAdmin', plantId: 'p1', _inactive: true } };
await env.withSecurityRulesDisabled(async c => {
  const d = c.firestore();
  for (const [id, u] of Object.entries(U)) await setDoc(doc(d, 'users', id), { name: id, email: id + '@x.com', active: !u._inactive, plantId: '', ...u });
  await setDoc(doc(d, 'plants/p1'), { name: 'P1', active: true }); await setDoc(doc(d, 'plants/p2'), { name: 'P2', active: true }); await setDoc(doc(d, 'plants/p3'), { name: 'P3', active: false });
  await setDoc(doc(d, 'employees/p1__E1'), { code: 'E1', name: 'One', plantId: 'p1' }); await setDoc(doc(d, 'employees/p2__E9'), { code: 'E9', name: 'Nine', plantId: 'p2' });
  await setDoc(doc(d, 'trainingAssignments/a1'), { plantId: 'p1', employeeId: 'p1__E1', status: 'Pending', moduleId: 'm1' }); await setDoc(doc(d, 'trainingAssignments/a2'), { plantId: 'p2', employeeId: 'p2__E9', status: 'Pending' });
  await setDoc(doc(d, 'trainingAssignments/a3'), { plantId: 'p1', employeeId: 'p1__E2', status: 'Pending' });
  await setDoc(doc(d, 'assessments/as1'), { plantId: 'p1', title: 'T', questions: [] }); await setDoc(doc(d, 'assessmentKeys/as1'), { plantId: 'p1', answers: { q1: 1 } });
  await setDoc(doc(d, 'certificates/c1'), { plantId: 'p1', employeeId: 'p1__E1', status: 'Pending Approval', score: 90 }); await setDoc(doc(d, 'masters/m'), { plantId: 'ALL', name: 'Operator' });
  await setDoc(doc(d, 'competencyRecords/r1'), { plantId: 'p1', employeeId: 'p1__E1', level: 2, approvalStatus: 'Pending' });
});
const as = id => env.authenticatedContext(id).firestore();
let n = 0, fail = 0; const T = async (name, p) => { try { await p(); n++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n    ', String(e.message).split('\n')[0]); } };
const ok = assertSucceeds, no = assertFails;

await T('anonymous users read nothing', () => no(getDoc(doc(env.unauthenticatedContext().firestore(), 'employees/p1__E1'))));
await T('Plant Admin reads own plant employees', () => ok(getDocs(query(collection(as('pa1'), 'employees'), where('plantId', '==', 'p1')))));
await T('Plant Admin CANNOT read another plant', () => no(getDocs(query(collection(as('pa1'), 'employees'), where('plantId', '==', 'p2')))));
await T('Plant Admin CANNOT run an unfiltered (cross-plant) query', () => no(getDocs(collection(as('pa1'), 'employees'))));
await T('Plant Admin CANNOT read single doc of another plant', () => no(getDoc(doc(as('pa1'), 'employees/p2__E9'))));
await T('Super Admin reads all plants without separate login', () => ok(getDocs(collection(as('sa'), 'employees'))));
await T('Plant Admin creates employee in own plant', () => ok(setDoc(doc(as('pa1'), 'employees/p1__E5'), { code: 'E5', name: 'Five', plantId: 'p1' })));
await T('Plant Admin CANNOT create employee in another plant', () => no(setDoc(doc(as('pa1'), 'employees/p2__E6'), { code: 'E6', name: 'Six', plantId: 'p2' })));
await T('Employee create requires code and name', () => no(setDoc(doc(as('pa1'), 'employees/p1__E7'), { plantId: 'p1' })));
await T('Plant Admin CANNOT move employee to another plant (transfer is Super-Admin function only)', () => no(updateDoc(doc(as('pa1'), 'employees/p1__E1'), { plantId: 'p2' })));
await T('Plant Admin CANNOT modify another plant employee', () => no(updateDoc(doc(as('pa1'), 'employees/p2__E9'), { name: 'x' })));
await T('Plant Admin cannot hard-delete employees', () => no(deleteDoc(doc(as('pa1'), 'employees/p1__E1'))));
await T('Trainer cannot create employees', () => no(setDoc(doc(as('tr1'), 'employees/p1__E8'), { code: 'E8', name: 'x', plantId: 'p1' })));
await T('Deactivated user is blocked everywhere', () => no(getDocs(query(collection(as('gone'), 'employees'), where('plantId', '==', 'p1')))));
await T('Users of a deactivated PLANT are blocked', () => no(getDocs(query(collection(as('off'), 'employees'), where('plantId', '==', 'p3')))));
await T('Assignments: create Completed directly is rejected', () => no(addDoc(collection(as('pa1'), 'trainingAssignments'), { plantId: 'p1', employeeId: 'p1__E1', status: 'Completed' })));
await T('Assignments: create Pending is allowed', () => ok(addDoc(collection(as('pa1'), 'trainingAssignments'), { plantId: 'p1', employeeId: 'p1__E1', status: 'Pending' })));
await T('Assignments: marking Completed from client is rejected (must use completeAssignments function)', () => no(updateDoc(doc(as('pa1'), 'trainingAssignments/a1'), { status: 'Completed' })));
await T('Assignments: In Progress update allowed', () => ok(updateDoc(doc(as('tr1'), 'trainingAssignments/a1'), { status: 'In Progress' })));
await T('Assignments: Plant Admin cannot touch other plant', () => no(updateDoc(doc(as('pa1'), 'trainingAssignments/a2'), { status: 'In Progress' })));
await T('Employee reads only OWN assignments', () => ok(getDocs(query(collection(as('emp1'), 'trainingAssignments'), where('employeeId', '==', 'p1__E1')))));
await T('Employee CANNOT read colleagues’ assignments', () => no(getDocs(query(collection(as('emp1'), 'trainingAssignments'), where('employeeId', '==', 'p1__E2')))));
await T('Employee CANNOT list all assignments', () => no(getDocs(collection(as('emp1'), 'trainingAssignments'))));
await T('Employee cannot change score/status of own assignment', () => no(updateDoc(doc(as('emp1'), 'trainingAssignments/a1'), { status: 'Completed', lastScore: 100 })));
await T('Employee can only acknowledge (ackAt)', () => ok(updateDoc(doc(as('emp1'), 'trainingAssignments/a1'), { ackAt: 'now' })));
await T('Employee reads own employee record only', async () => { await ok(getDoc(doc(as('emp1'), 'employees/p1__E1'))); await no(getDoc(doc(as('emp1'), 'employees/p1__E2'))); });
await T('Assessment results cannot be written by any client', async () => { await no(addDoc(collection(as('pa1'), 'assessmentResults'), { plantId: 'p1', employeeId: 'p1__E1', pct: 100 })); await no(addDoc(collection(as('sa'), 'assessmentResults'), { plantId: 'p1', pct: 100 })); });
await T('Answer keys are hidden from employees, visible to trainer', async () => { await no(getDoc(doc(as('emp1'), 'assessmentKeys/as1'))); await ok(getDoc(doc(as('tr1'), 'assessmentKeys/as1'))); });
await T('Employees can read assessment questions (no answers) of their plant', () => ok(getDoc(doc(as('emp1'), 'assessments/as1'))));
await T('Certificates cannot be created by clients', () => no(setDoc(doc(as('pa1'), 'certificates/c9'), { plantId: 'p1', status: 'Issued' })));
await T('Plant Admin can approve certificate (status fields only)', () => ok(updateDoc(doc(as('pa1'), 'certificates/c1'), { status: 'Issued', certNo: 'X/1' })));
await T('Certificate score cannot be tampered with', () => no(updateDoc(doc(as('pa1'), 'certificates/c1'), { score: 100 })));
await T('Trainer cannot approve certificates', () => no(updateDoc(doc(as('tr1'), 'certificates/c1'), { status: 'Issued' })));
await T('Trainer records competency (Pending); Dept Head approves; trainer cannot self-approve', async () => {
  await ok(addDoc(collection(as('tr1'), 'competencyRecords'), { plantId: 'p1', employeeId: 'p1__E1', level: 3, approvalStatus: 'Pending' }));
  await no(updateDoc(doc(as('tr1'), 'competencyRecords/r1'), { approvalStatus: 'Approved' })); await ok(updateDoc(doc(as('hd1'), 'competencyRecords/r1'), { approvalStatus: 'Approved' }));
});
await T('Masters: readable by everyone active, writable only by Super Admin', async () => { await ok(getDoc(doc(as('pa1'), 'masters/m'))); await no(setDoc(doc(as('pa1'), 'masters/n'), { plantId: 'ALL', name: 'x' })); await ok(setDoc(doc(as('sa'), 'masters/n'), { plantId: 'ALL', name: 'x' })); });
await T('Users collection: no client writes; Plant Admin sees own plant users only', async () => {
  await no(setDoc(doc(as('sa'), 'users/hack'), { role: 'superAdmin', active: true })); await no(updateDoc(doc(as('pa1'), 'users/pa1'), { role: 'superAdmin' }));
  await ok(getDocs(query(collection(as('pa1'), 'users'), where('plantId', '==', 'p1')))); await no(getDocs(query(collection(as('pa1'), 'users'), where('plantId', '==', 'p2'))));
});
await T('Audit log is append-only and cannot be forged for another plant', async () => {
  const r = await ok(addDoc(collection(as('pa1'), 'activityLogs'), { userId: 'pa1', plantId: 'p1', action: 'X' }));
  await no(addDoc(collection(as('pa1'), 'activityLogs'), { userId: 'pa1', plantId: 'p2', action: 'X' })); await no(addDoc(collection(as('pa1'), 'activityLogs'), { userId: 'sa', plantId: 'p1', action: 'X' }));
  await no(updateDoc(r, { action: 'Y' })); await no(deleteDoc(r));
});
await T('Notifications cannot be written by clients', () => no(addDoc(collection(as('sa'), 'notifications'), { to: ['a@b.c'] })));
await T('Branding (logo) is readable before sign-in', () => ok(getDoc(doc(env.unauthenticatedContext().firestore(), 'systemSettings/branding'))));
await T('Only Super Admin can change branding', () => no(setDoc(doc(as('pa1'), 'systemSettings/branding'), { logo: 'x' })));
await T('Super Admin can change branding', () => ok(setDoc(doc(as('sa'), 'systemSettings/branding'), { logo: 'x' })));
await T('other system settings still need sign-in', () => no(getDoc(doc(env.unauthenticatedContext().firestore(), 'systemSettings/general'))));
await T('Gmail credentials are unreadable and unwritable by clients (even Super Admin)', async () => { await no(getDoc(doc(as('sa'), 'mailConfig/gmail'))); await no(setDoc(doc(as('sa'), 'mailConfig/gmail'), { pass: 'x' })); });
await T('Unknown collections are denied', () => no(getDoc(doc(as('sa'), 'secret/x'))));
await T('Deactivated plant admin cannot read plants list', () => no(getDocs(collection(as('gone'), 'plants'))));
// ---------- training requests: Dept Head → Super Admin → Plant Admin ----------
const REQ = { plantId: 'p1', departmentId: 'd1', title: 'Open house', status: 'Pending Approval', requestedBy: 'hd1', employeeIds: ['p1__E1'] };
const rq = id => doc(as(id), 'trainingRequests/r1');
await T('Request: Dept Head cannot create one for another department', () => no(setDoc(rq('hd1'), { ...REQ, departmentId: 'd2' })));
await T('Request: Dept Head cannot create one already approved', () => no(setDoc(rq('hd1'), { ...REQ, status: 'Approved' })));
await T('Request: Plant Admin cannot create', () => no(setDoc(rq('pa1'), { ...REQ, requestedBy: 'pa1' })));
await T('Request: Dept Head creates', () => ok(setDoc(rq('hd1'), REQ)));
await T('Request: another plant cannot read it', () => no(getDoc(rq('pa2'))));
await T('Request: trainer cannot read it', () => no(getDoc(rq('tr1'))));
await T('Request: Dept Head lists own plant', () => ok(getDocs(query(collection(as('hd1'), 'trainingRequests'), where('plantId', '==', 'p1')))));
await T('Request: Dept Head cannot approve own request', () => no(updateDoc(rq('hd1'), { status: 'Approved' })));
await T('Request: Plant Admin cannot approve', () => no(updateDoc(rq('pa1'), { status: 'Approved' })));
await T('Request: Plant Admin cannot plan before approval', () => no(updateDoc(rq('pa1'), { status: 'Planned', planId: 'x' })));
await T('Request: Dept Head edits while pending', () => ok(updateDoc(rq('hd1'), { title: 'Open house 2' })));
await T('Request: Super Admin approves', () => ok(updateDoc(rq('sa'), { status: 'Approved', decidedByName: 'SA' })));
await T('Request: Dept Head cannot edit after approval', () => no(updateDoc(rq('hd1'), { title: 'z' })));
await T('Request: Dept Head cannot delete after approval', () => no(deleteDoc(rq('hd1'))));
await T('Request: Super Admin cannot plan (Plant Admin does)', () => no(updateDoc(rq('sa'), { status: 'Planned', planId: 'x' })));
await T('Request: other plant cannot plan it', () => no(updateDoc(rq('pa2'), { status: 'Planned', planId: 'x' })));
await T('Request: Plant Admin plans it', () => ok(updateDoc(rq('pa1'), { status: 'Planned', planId: 'tp_tr_r1', plannedDate: '2027-01-10', plannedByName: 'PA' })));
// ---------- further-training date after HOD signature ----------
await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'externalFeedback/x1'), { plantId: 'p1', employeeId: 'p1__E1', topic: 't', imparted: 'Yes', hodSign: { name: 'h' } }));
await T('Feedback: employee can record the further-training date after HOD signed', () => ok(updateDoc(doc(as('emp1'), 'externalFeedback/x1'), { furtherDone: '2027-01-01' })));
await T('Feedback: employee still cannot change anything else after HOD signed', () => no(updateDoc(doc(as('emp1'), 'externalFeedback/x1'), { topic: 'changed' })));

// ---------- role tightening: Trainer / Dept Head ----------
await env.withSecurityRulesDisabled(async c => { const db = c.firestore(); await setDoc(doc(db, 'certificates/c2'), { plantId: 'p1', departmentId: 'd2', status: 'Pending Approval' }); await setDoc(doc(db, 'certificates/c1'), { plantId: 'p1', departmentId: 'd1', status: 'Pending Approval' }); await setDoc(doc(db, 'trainingAssignments/a9'), { plantId: 'p1', employeeId: 'p1__E1', status: 'Pending' }); });
await T('Dept Head approves a certificate of his department only', async () => { await ok(updateDoc(doc(as('hd1'), 'certificates/c1'), { status: 'Issued' })); await no(updateDoc(doc(as('hd1'), 'certificates/c2'), { status: 'Issued' })); });
await T('Dept Head cannot change training progress', () => no(updateDoc(doc(as('hd1'), 'trainingAssignments/a9'), { status: 'In Progress' })));
await T('Dept Head cannot record attendance', () => no(setDoc(doc(as('hd1'), 'trainingAttendance/x'), { plantId: 'p1', present: true })));
await T('Trainer cannot raise a training need', () => no(setDoc(doc(as('tr1'), 'trainingNeeds/x'), { plantId: 'p1', departmentId: 'd1' })));
await T('Dept Head raises a need for his department only', async () => { await ok(setDoc(doc(as('hd1'), 'trainingNeeds/y'), { plantId: 'p1', departmentId: 'd1' })); await no(setDoc(doc(as('hd1'), 'trainingNeeds/z'), { plantId: 'p1', departmentId: 'd2' })); });

// ---------- learning library: trainer view only, Plant Admin adds, only Super Admin deletes ----------
await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'learningMaterials/lm1'), { plantId: 'p1', title: 'SOP', revisions: [{ version: '1' }] }); });
await T('Trainer can read but not add, edit or delete library material', async () => { await ok(getDoc(doc(as('tr1'), 'learningMaterials/lm1'))); await no(setDoc(doc(as('tr1'), 'learningMaterials/lm2'), { plantId: 'p1' })); await no(updateDoc(doc(as('tr1'), 'learningMaterials/lm1'), { title: 'x' })); await no(deleteDoc(doc(as('tr1'), 'learningMaterials/lm1'))); });
await T('Plant Admin adds and edits, cannot delete or drop revisions', async () => { await ok(setDoc(doc(as('pa1'), 'learningMaterials/lm3'), { plantId: 'p1' })); await ok(updateDoc(doc(as('pa1'), 'learningMaterials/lm1'), { title: 'SOP 2' })); await no(updateDoc(doc(as('pa1'), 'learningMaterials/lm1'), { revisions: [] })); await no(deleteDoc(doc(as('pa1'), 'learningMaterials/lm1'))); });
await T('Super Admin deletes library material', () => ok(deleteDoc(doc(as('sa'), 'learningMaterials/lm1'))));

console.log(`\n${n} passed, ${fail} failed`); await env.cleanup(); process.exit(fail ? 1 : 0);
