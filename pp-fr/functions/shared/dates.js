// Business dates are plain 'YYYY-MM-DD' strings in Asia/Kolkata. Strings sort and compare correctly,
// which also keeps Firestore range queries simple and free of timezone bugs.
import { TZ } from './constants.js';

const pad = (n) => String(n).padStart(2, '0');
const toUtc = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUtc = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };

export const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUtc(toUtc(s)) === s;

export function istParts(date = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export const istToday = (date = new Date()) => istParts(date).date;

export const addDays = (ymd, n) => fromUtc(toUtc(ymd) + n * 86400000);
export const diffDays = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 86400000); // b - a

export function addMonths(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = m - 1 + n; const yy = y + Math.floor(t / 12); const mm = ((t % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${yy}-${pad(mm + 1)}-${pad(Math.min(d, last))}`;
}
export const monthOf = (ymd) => ymd.slice(0, 7);
export const daysInMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

// Excel WEEKNUM(date) (return_type 1): week 1 contains 1 January, weeks start on Sunday.
export function weekNum(ymd) {
  const y = Number(ymd.slice(0, 4));
  const jan1Dow = new Date(Date.UTC(y, 0, 1)).getUTCDay();
  const doy = diffDays(`${y}-01-01`, ymd);
  return Math.floor((doy + jan1Dow) / 7) + 1;
}

export const fmtDMY = (ymd) => (ymd ? `${ymd.slice(8, 10)}-${ymd.slice(5, 7)}-${ymd.slice(0, 4)}` : '');

// Reads the many date shapes found in the historical Excel sheet: Excel serial numbers, JS Dates,
// 'dd-mm-yy', 'd-mm.yy', 'yyyy-mm-dd'. Returns 'YYYY-MM-DD' or null.
export function parseLooseDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : fromUtc(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()) + (v.getHours() >= 12 ? 86400000 : 0));
  if (typeof v === 'number') { if (v < 20000 || v > 80000) return null; return fromUtc(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000); }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) { const r = `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`; return isYmd(r) ? r : null; }
  m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{2}|\d{4})$/);
  if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; const r = `${y}-${pad(+m[2])}-${pad(+m[1])}`; return isYmd(r) ? r : null; }
  return null;
}
