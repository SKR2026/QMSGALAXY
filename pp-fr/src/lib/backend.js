// Single seam between the UI and Firebase. Tests install an in-memory backend with setBackend().
let impl = null;
export const setBackend = (b) => { impl = b; };
export const backend = new Proxy({}, { get: (_, k) => (...a) => { if (!impl) throw new Error('Backend not initialised'); return impl[k](...a); } });

export async function createFirebaseBackend() {
  const { initializeApp } = await import('firebase/app');
  const A = await import('firebase/auth'); const F = await import('firebase/firestore'); const Fn = await import('firebase/functions'); const S = await import('firebase/storage');
  const env = import.meta.env;
  const app = initializeApp({ apiKey: env.VITE_FIREBASE_API_KEY, authDomain: env.VITE_FIREBASE_AUTH_DOMAIN, projectId: env.VITE_FIREBASE_PROJECT_ID, storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET, messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID, appId: env.VITE_FIREBASE_APP_ID });
  const auth = A.getAuth(app); const db = F.getFirestore(app); const fns = Fn.getFunctions(app, 'asia-south1'); const st = S.getStorage(app);
  if (env.VITE_USE_EMULATORS === 'true') { A.connectAuthEmulator(auth, 'http://127.0.0.1:9099'); F.connectFirestoreEmulator(db, '127.0.0.1', 8080); Fn.connectFunctionsEmulator(fns, '127.0.0.1', 5001); S.connectStorageEmulator(st, '127.0.0.1', 9199); }
  const cmp = (o) => (a, b) => { const [k, dir] = o; const x = a[k], y = b[k]; return (x < y ? -1 : x > y ? 1 : 0) * (dir === 'desc' ? -1 : 1); };
  return {
    onAuth: (cb) => A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null)),
    signIn: (e, p) => A.signInWithEmailAndPassword(auth, e, p),
    signOut: () => A.signOut(auth),
    resetPassword: (e) => A.sendPasswordResetEmail(auth, e),
    async call(name, data) { try { return (await Fn.httpsCallable(fns, name)(data)).data; } catch (e) { const err = new Error(e.message?.replace(/^.*?:\s*/, '') || 'Request failed'); err.code = e.code; throw err; } },
    async get(col, id) { const s = await F.getDoc(F.doc(db, col, id)); return s.exists() ? { id: s.id, ...s.data() } : null; },
    // plantIds: null = unrestricted (corporate roles) ; array = one equality query per plant (satisfies security rules)
    async list(col, { plantIds = null, where = [], orderBy: ob, limit: lim } = {}) {
      const run = async (pid) => {
        const c = []; if (pid) c.push(F.where('plantId', '==', pid));
        for (const [f, op, v] of where) c.push(F.where(f, op, v));
        if (ob) c.push(F.orderBy(ob[0], ob[1] || 'asc')); if (lim) c.push(F.limit(lim));
        return (await F.getDocs(F.query(F.collection(db, col), ...c))).docs.map((d) => ({ id: d.id, ...d.data() }));
      };
      let rows = plantIds ? (await Promise.all(plantIds.map(run))).flat() : await run(null);
      if (plantIds && plantIds.length > 1 && ob) rows.sort(cmp(ob));
      return lim ? rows.slice(0, lim) : rows;
    },
    async upload(path, file) { const r = S.ref(st, path); await S.uploadBytes(r, file, { contentType: file.type }); return { path }; },
    url: (path) => S.getDownloadURL(S.ref(st, path)),
  };
}
