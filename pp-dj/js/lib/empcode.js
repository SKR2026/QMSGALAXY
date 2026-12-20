// Employee-code numbering, controlled per plant by the Plant Admin (or Super Admin).
//   empCodeConfig/{plantId} = { plantId, mode: 'manual' | 'auto', prefix, digits, next, allowManual }
// manual = codes are typed (e.g. the HR number); auto = the system issues the next number, optionally locking out typed codes.
import { db, doc, getDoc, setDoc, runTransaction, serverTimestamp } from '../fb.js';
import { list } from '../data.js';
import { state } from '../state.js';

export const fmtCode = (c, n) => `${String(c.prefix || '').trim().toUpperCase()}${String(n).padStart(Math.max(0, Number(c.digits) || 0), '0')}`;
export const isAuto = c => c?.mode === 'auto';

/** all configs this user may read, as { plantId: config } */
export async function loadCodeConfigs() {
  const rows = await list('empCodeConfig').catch(() => []);
  return Object.fromEntries(rows.map(r => [r.plantId || r.id, r]));
}

export async function saveCodeConfig(plantId, c) {
  const data = { plantId, mode: c.mode === 'auto' ? 'auto' : 'manual', prefix: String(c.prefix || '').trim().toUpperCase(), digits: Math.min(10, Math.max(0, Number(c.digits) || 0)), next: Math.max(1, Math.floor(Number(c.next) || 1)), allowManual: c.allowManual !== false, updatedAt: serverTimestamp(), updatedBy: state.user.uid };
  await setDoc(doc(db, 'empCodeConfig', plantId), data, { merge: true });
  return { ...data, updatedAt: null };
}

/**
 * Reserve `n` consecutive new codes for a plant (transaction: two admins can never get the same number).
 * `taken` = optional Set of existing employee ids ("plant__CODE") to skip; without it each candidate is checked against the employees collection.
 */
export async function allocateCodes(plantId, n = 1, taken = null) {
  const ref = doc(db, 'empCodeConfig', plantId);
  return runTransaction(db, async tx => {
    const s = await tx.get(ref), c = s.exists() ? s.data() : null;
    if (!isAuto(c)) throw new Error('Automatic employee numbering is not switched on for this plant.');
    let next = Math.max(1, Number(c.next) || 1); const out = [];
    for (let guard = 0; out.length < n; guard++) {
      if (guard > 5000) throw new Error('Could not find free employee codes – check the numbering settings.');
      const code = fmtCode(c, next++), id = `${plantId}__${code}`;
      const used = taken ? taken.has(id) : (await tx.get(doc(db, 'employees', id))).exists();
      if (!used) { out.push(code); taken?.add(id); }
    }
    tx.update(ref, { next, updatedAt: serverTimestamp(), updatedBy: state.user.uid });
    return out;
  });
}
