export * from '../bulk/stub_fb.js';
export const auth = { currentUser: null }; let cb = null;
export const onAuthStateChanged = (a, f) => { cb = f; globalThis.__authCb = f; }, signOut = async () => {}, signInWithEmailAndPassword = async () => { throw Object.assign(new Error('x'), { code: 'auth/invalid-credential' }); };
export const sendPasswordResetEmail = async () => {}, EmailAuthProvider = { credential: () => ({}) }, reauthenticateWithCredential = async () => {}, updatePassword = async () => {};
export const orderBy = () => ({}), limit = () => ({});
export const collection = () => ({}), query = () => ({}), onSnapshot = (q, next) => { next({ docs: [] }); return () => {}; };
