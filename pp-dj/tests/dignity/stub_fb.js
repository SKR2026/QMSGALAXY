export const db = {}, doc = (...a) => ({ path: a.slice(1).join('/') }), getDoc = async () => ({ exists: () => false, data: () => ({}) }), serverTimestamp = () => 0;
export const setDoc = async (d, v, o) => { (globalThis.__SET ||= []).push({ path: d.path, v, o }); };
export const where = (...a) => ['where', ...a];
