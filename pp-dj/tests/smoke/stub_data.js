export const FIX = globalThis.__FIX = {};
export const general = () => ({ newJoinerWindowDays: 90, operatorKeyword: 'operator', fyStartMonth: 4, hiringLeadMonths: 2, ...(globalThis.__GEN || {}) });
export const subscribe = (name, cons, cb) => { cb(globalThis.__FIX[name] || []); return () => {}; };
export const list = async (name) => globalThis.__FIX[name] || [];
export const listBy = async (name, f, v) => (globalThis.__FIX[name] || []).filter(x => x[f] === v);
export const uploadFile = async () => ({}); export const getOne = async () => null; export const save = async () => {}; export const log = async () => {}; export const callFn = async () => ({});
