// Firestore data layer: plant-scoped queries, saves with audit, uploads, callable functions
import {
  db, storage, functions, collection, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, query, where, onSnapshot,
  serverTimestamp, writeBatch, orderBy, limit, httpsCallable, ref as sref, uploadBytes, getDownloadURL
} from './fb.js';
import { state, ref, indexRef, isSuper, myPlant, activePlant, deptScope } from './state.js';

export const col = n => collection(db, n);
const withId = d => ({ id: d.id, ...d.data() });

/** Plant isolation on the client: non-super users always filter by their own plantId (rules enforce it again). */
export async function list(name, cons = [], { shared = false, scoped = true } = {}) {
  const p = scoped ? activePlant() : null;
  const base = p ? [where('plantId', '==', p)] : [];
  const qs = [query(col(name), ...base, ...cons)];
  if (shared && p) qs.push(query(col(name), where('plantId', '==', 'ALL'), ...cons));
  return deptScope((await Promise.all(qs.map(q => getDocs(q)))).flatMap(s => s.docs.map(withId)));
}
/** newest n docs by createdAt. Uses the plantId+createdAt index when it is deployed; otherwise falls back to a client-side sort so the page still works. */
export async function latest(name, n = 300) {
  try { return await list(name, [orderBy('createdAt', 'desc'), limit(n)]); }
  catch (e) {
    if (!/index|failed-precondition/i.test(`${e.code} ${e.message}`)) throw e;
    const ms = d => d.createdAt?.toMillis?.() ?? 0;
    return (await list(name)).sort((a, b) => ms(b) - ms(a)).slice(0, n);
  }
}
export function subscribe(name, cons, cb, { scoped = true } = {}) {
  const p = scoped ? activePlant() : null;
  const q = query(col(name), ...(p ? [where('plantId', '==', p)] : []), ...cons);
  const un = onSnapshot(q, s => cb(deptScope(s.docs.map(withId))), e => console.error('subscribe', name, e));
  state.unsubs.push(un); return un;
}
/** all docs of a collection where field == value (e.g. all assignments of one employee) */
export async function listBy(name, field, value, extra = []) {
  // plantId constraint is required for non-super users: security rules can only prove a query is plant-scoped if the query says so
  const p = activePlant(), base = p ? [where('plantId', '==', p)] : [];
  return deptScope((await getDocs(query(col(name), where(field, '==', value), ...base, ...extra))).docs.map(withId));
}
export async function getOne(name, id) { const s = await getDoc(doc(db, name, id)); return s.exists() ? withId(s) : null; }

export async function log(action, entity, entityId, detail = '', plantId = null) {
  try {
    await addDoc(col('activityLogs'), {
      userId: state.user.uid, userName: state.profile.name, role: state.profile.role,
      plantId: isSuper() ? (plantId || activePlant() || 'ALL') : myPlant(),
      action, entity, entityId: entityId || '', detail: String(detail || '').slice(0, 300), createdAt: serverTimestamp()
    });
  } catch (e) { console.warn('audit log failed', e); }
}

/** Create (id omitted / newId) or merge-update. Server timestamps are always used for transaction metadata. */
export async function save(name, id, data, { newId = null, label = '', audit = true } = {}) {
  const uid = state.user.uid, payload = { ...data, updatedAt: serverTimestamp(), updatedBy: uid };
  if (!isSuper() && name !== 'plants') payload.plantId = myPlant();
  let finalId = id, isNew = !id;
  if (isNew) {
    payload.createdAt = serverTimestamp(); payload.createdBy = uid;
    if (newId) { await setDoc(doc(db, name, newId), payload); finalId = newId; }
    else finalId = (await addDoc(col(name), payload)).id;
  } else await setDoc(doc(db, name, id), payload, { merge: true });
  if (audit) log(isNew ? 'CREATE' : 'UPDATE', name, finalId, label || data.name || data.title || data.code || '', payload.plantId);
  return finalId;
}
export async function remove(name, id, label = '', plantId) {
  await deleteDoc(doc(db, name, id)); log('DELETE', name, id, label, plantId);
}
export async function batchWrite(ops, size = 400) {          // ops: [{col,id?,data,merge?}]
  for (let i = 0; i < ops.length; i += size) {
    const b = writeBatch(db);
    for (const o of ops.slice(i, i + size)) {
      const r = o.id ? doc(db, o.col, o.id) : doc(col(o.col));
      const born = o.update ? {} : { createdAt: serverTimestamp(), createdBy: state.user.uid };   // update: true keeps the original creation stamp
      b.set(r, { ...o.data, ...born, updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: !!(o.merge || o.update) });
    }
    await b.commit();
  }
}

export async function uploadFile(file, folder = 'misc', plantId) {
  const pid = plantId || (isSuper() ? 'ALL' : myPlant());
  const safe = file.name.replace(/[^\w.\-]+/g, '_');
  const path = `plants/${pid}/${folder}/${Date.now()}_${safe}`;
  const r = sref(storage, path); await uploadBytes(r, file);
  return { url: await getDownloadURL(r), path, name: file.name, size: file.size, type: file.type };
}

/** Trusted backend operations (user mgmt, grading, completion, transfers) */
export async function callFn(name, data = {}) {
  try { return (await httpsCallable(functions, name)(data)).data; }
  catch (e) {
    // a function that is not deployed (or not public) is blocked by the browser and arrives only as "internal"
    if (e.message === 'internal' && name !== 'getGmailConfig') throw new Error(`The server function "${name}" could not be reached or stopped with an error. Check that Cloud Functions are deployed (GitHub → Actions).`);
    throw new Error(e.message?.replace(/^.*?:\s*/, '') || 'Server error');
  }
}

// ---------- reference data ----------
export async function loadRef() {
  const names = ['departments', 'sections', 'designations', 'trainingCategories', 'trainingModules', 'masters'];
  ref.plants = (await getDocs(col('plants'))).docs.map(withId).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  await Promise.all(names.map(async n => {
    const qs = isSuper() ? [col(n)] : [query(col(n), where('plantId', '==', myPlant())), query(col(n), where('plantId', '==', 'ALL'))];
    ref[n] = (await Promise.all(qs.map(q => getDocs(q)))).flatMap(s => s.docs.map(withId));
  }));
  indexRef();
  for (const k of ['general', 'competency', 'notifications']) {
    const s = await getDoc(doc(db, 'systemSettings', k)); state.settings[k] = s.exists() ? s.data() : {};
  }
}
export const general = () => ({ newJoinerWindowDays: 90, defaultPassPct: 70, maxAttempts: 3, effectivenessReviewDays: 30, effectivenessThresholdPct: 10, fyStartMonth: 4, hiringLeadMonths: 2, ...state.settings.general });

/** employees of the active plant selection (cached per call-site; small enough to hold in memory) */
export const getEmployees = () => list('employees');
