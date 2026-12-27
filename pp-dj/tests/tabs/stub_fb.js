// In-memory Firestore + callable-function fake used by the all-tabs test. Implements the subset of the SDK that js/data.js and the modules use.
export const db = { __fake: true }, auth = { currentUser: { uid: 'u', email: 'a@b.c' } }, storage = {}, functions = {};
export const STORE = globalThis.__STORE = {};           // { collection: { id: data } }
export const CALLS = globalThis.__CALLS = [];           // every callable invoked
export const HANDLERS = globalThis.__FN = { sessionPin: () => ({ pin: '', expiresAt: 0 }) };                     // name → async (data) => result
const col = n => (STORE[n] ||= {});
const ts = () => { const ms = Date.now(); return { toMillis: () => ms, toDate: () => new Date(ms), __ts: true }; };
export const serverTimestamp = () => ({ __sentinel: 'ts' });
export const arrayUnion = (...v) => ({ __sentinel: 'union', v });
export const deleteField = () => ({ __sentinel: 'del' });
export const increment = n => ({ __sentinel: 'inc', n });
const resolve = (data, old = {}) => { const o = {}; for (const [k, v] of Object.entries(data)) {
  if (v && v.__sentinel === 'ts') o[k] = ts(); else if (v && v.__sentinel === 'union') o[k] = [...(old[k] || []), ...v.v]; else if (v && v.__sentinel === 'del') { /* drop */ } else if (v && v.__sentinel === 'inc') o[k] = (old[k] || 0) + v.n; else if (v !== undefined) o[k] = v; } return o; };

export const collection = (_db, name) => ({ kind: 'col', name });
export const doc = (a, ...p) => a.kind === 'col' ? { kind: 'doc', name: a.name, id: p[0] ?? ('auto' + Math.random().toString(36).slice(2, 10)) } : { kind: 'doc', name: p[0], id: p[1] ?? ('auto' + Math.random().toString(36).slice(2, 10)) };
export const where = (field, op, value) => ({ t: 'where', field, op, value });
export const orderBy = (field, dir = 'asc') => ({ t: 'order', field, dir });
export const limit = n => ({ t: 'limit', n });
export const query = (c, ...cons) => ({ kind: 'query', name: c.name, cons });
const get = (o, f) => f.split('.').reduce((x, k) => x?.[k], o);
const match = (d, { field, op, value }) => { const v = get(d, field); switch (op) { case '==': return v === value; case '!=': return v !== value; case 'in': return value.includes(v); case 'array-contains': return Array.isArray(v) && v.includes(value);
  case '>=': return v !== undefined && v >= value; case '<=': return v !== undefined && v <= value; case '>': return v !== undefined && v > value; case '<': return v !== undefined && v < value; default: throw new Error('op ' + op); } };
const run = q => {
  let rows = Object.entries(col(q.name)).map(([id, d]) => ({ id, d }));
  for (const c of q.cons) if (c.t === 'where') rows = rows.filter(r => match(r.d, c));
  for (const c of q.cons.filter(c => c.t === 'order').reverse()) rows.sort((a, b) => { const x = get(a.d, c.field), y = get(b.d, c.field), xm = x?.toMillis?.() ?? x, ym = y?.toMillis?.() ?? y; return (xm > ym ? 1 : xm < ym ? -1 : 0) * (c.dir === 'desc' ? -1 : 1); });
  const lim = q.cons.find(c => c.t === 'limit'); if (lim) rows = rows.slice(0, lim.n);
  return rows;
};
const clone = v => Array.isArray(v) ? v.map(clone) : v && typeof v === 'object' ? (v.__ts ? v : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]))) : v;
const snapDoc = r => ({ id: r.id, data: () => clone(r.d), exists: () => true, ref: { kind: 'doc', name: '', id: r.id } });
const asQuery = c => c.kind === 'col' ? { kind: 'query', name: c.name, cons: [] } : c;
export const getDocs = async q => { const rows = run(asQuery(q)); return { docs: rows.map(snapDoc), size: rows.length, empty: !rows.length, forEach(f) { this.docs.forEach(f); } }; };
export const getDoc = async r => { const d = col(r.name)[r.id]; return { id: r.id, exists: () => !!d, data: () => d && clone(d) }; };
export const setDoc = async (r, data, opts) => { const old = col(r.name)[r.id]; col(r.name)[r.id] = opts?.merge && old ? { ...old, ...resolve(data, old) } : resolve(data); };
export const addDoc = async (c, data) => { const id = 'auto' + Math.random().toString(36).slice(2, 10); col(c.name)[id] = resolve(data); return { id }; };
export const updateDoc = async (r, data) => { const old = col(r.name)[r.id]; if (!old) throw new Error('not found'); col(r.name)[r.id] = { ...old, ...resolve(data, old) }; };
export const deleteDoc = async r => { delete col(r.name)[r.id]; };
export const onSnapshot = (q, cb) => { getDocs(q).then(cb); return () => {}; };
export const writeBatch = () => { const ops = []; return { set(r, d, o) { ops.push(() => setDoc(r, d, o)); }, update(r, d) { ops.push(() => updateDoc(r, d)); }, delete(r) { ops.push(() => deleteDoc(r)); }, async commit() { for (const f of ops) await f(); } }; };
export const runTransaction = async (_d, f) => f({ get: getDoc, set: setDoc, update: updateDoc });
export const httpsCallable = (_f, name) => async data => { CALLS.push({ name, data }); const h = HANDLERS[name]; if (!h) { const e = new Error('functions/not-found: no fake for ' + name); throw e; } return { data: await h(data) }; };
export const ref = (_s, path) => ({ path }); export const uploadBytes = async () => ({}); export const getDownloadURL = async r => 'https://files.example/' + r.path;
// auth (unused here)
export const onAuthStateChanged = () => () => {}; export const signOut = async () => {}; export const signInWithEmailAndPassword = async () => {}; export const sendPasswordResetEmail = async () => {};
export const EmailAuthProvider = { credential: () => ({}) }; export const reauthenticateWithCredential = async () => {}; export const updatePassword = async () => {};
