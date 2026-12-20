// recording stand-in for data.js: reads come from globalThis.__FIX, writes are logged in globalThis.__W
export const FIX = globalThis.__FIX = {}; globalThis.__W = [];
export const general = () => ({ fyStartMonth: 4 });
export const list = async name => (globalThis.__FIX[name] || []).slice();
export const listBy = async (name, f, v) => (globalThis.__FIX[name] || []).filter(x => x[f] === v);
export const getOne = async (name, id) => (globalThis.__FIX[name + '/' + id] || null);
let n = 0;
export const save = async (name, id, data, o) => { const rid = id || 'new' + ++n; globalThis.__W.push({ op: id ? 'update' : 'create', name, id: rid, data, o }); if (!id) (globalThis.__FIX[name] ||= []).push({ id: rid, ...data }); return rid; };
export const remove = async (name, id) => { globalThis.__W.push({ op: 'delete', name, id }); globalThis.__FIX[name] = (globalThis.__FIX[name] || []).filter(x => x.id !== id); };
export const batchWrite = async ops => { globalThis.__W.push({ op: 'batch', ops }); for (const o of ops) (globalThis.__FIX[o.col] ||= []).push({ id: 'b' + ++n, ...o.data }); };
export const log = async (...a) => { globalThis.__W.push({ op: 'log', a }); };
export const uploadFile = async () => ({}); export const callFn = async () => ({}); export const loadRef = async () => {}; export const subscribe = () => () => {};
