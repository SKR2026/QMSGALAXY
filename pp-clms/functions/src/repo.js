import { AppError, DEFAULT_SETTINGS, evaluate } from './domain.js';

export const rows = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));
export async function getDoc(db, col, id) {
  const snap = await db.collection(col).doc(id).get();
  return snap.exists ? { ...snap.data(), id: snap.id } : null;
}
export async function mustGet(db, col, id) {
  if (typeof id !== 'string' || !id || id.includes('/')) throw new AppError('invalid-argument', 'Invalid id');
  const doc = await getDoc(db, col, id);
  if (!doc) throw new AppError('not-found', `Not found in ${col}`);
  return doc;
}
export async function getSettings(db) {
  return { ...DEFAULT_SETTINGS, ...(await getDoc(db, 'system_settings', 'global')) };
}
export async function evaluateApp(db, application, { settings, now } = {}) {
  const [license, company] = await Promise.all([
    application.currentLicenseId ? getDoc(db, 'licenses', application.currentLicenseId) : null,
    getDoc(db, 'companies', application.companyId),
  ]);
  const cfg = settings || (await getSettings(db));
  return { license, company, settings: cfg, result: evaluate({ license, application, company, settings: cfg, now }) };
}
