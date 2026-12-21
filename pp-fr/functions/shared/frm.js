import { DEFAULT_SETTINGS, STAGES } from './constants.js';
import { addDays } from './dates.js';

export const formatFrmNo = (plantCode, year, seq) => `FRM-${String(plantCode).toUpperCase()}-${year}-${String(seq).padStart(4, '0')}`;

// Merge settings: defaults <- global <- plant override (deep for plain objects, arrays replaced).
export function mergeSettings(...layers) {
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b || {})) o[k] = isObj(v) && isObj(o[k]) ? merge(o[k], v) : v; return o; };
  return layers.reduce((acc, l) => merge(acc, l || {}), DEFAULT_SETTINGS);
}

export function defaultStages(dateOpened, settings = DEFAULT_SETTINGS) {
  const out = {};
  for (const s of STAGES) {
    out[s.key] = {
      key: s.key, seq: s.seq, targetDate: addDays(dateOpened, Number(settings.stageDays?.[s.key] ?? s.defaultDays)),
      actualDate: null, initiated: false, na: false, remarks: '',
      responsibleId: null, responsibleName: '', responsibleEmail: '', evidence: [], verification: { status: 'pending' },
    };
  }
  return out;
}
export const isEmail = (s) => typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
