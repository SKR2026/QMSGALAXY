import { AppError, isDate } from './domain.js';

export function str(v, name, { max = 200, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new AppError('invalid-argument', `${name} is required`);
    return '';
  }
  if (typeof v !== 'string' || v.length > max) throw new AppError('invalid-argument', `${name} is invalid`);
  return v.trim();
}
export function oneOf(v, list, name, fallback) {
  if ((v === undefined || v === '') && fallback !== undefined) return fallback;
  if (!list.includes(v)) throw new AppError('invalid-argument', `${name} must be one of: ${list.join(', ')}`);
  return v;
}
export function email(v, name, required = false) {
  const s = str(v, name, { required, max: 254 }).toLowerCase();
  if (s && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s)) throw new AppError('invalid-argument', `${name} is not a valid email`);
  return s;
}
export function emails(v, name) {
  const list = Array.isArray(v) ? v : String(v || '').split(/[,;\n]/);
  return [...new Set(list.map((x) => String(x).trim()).filter(Boolean).map((x) => email(x, name)))].slice(0, 20);
}
export function url(v, name) {
  const s = str(v, name, { required: false, max: 500 });
  if (!s) return '';
  let u;
  try { u = new URL(s); } catch { throw new AppError('invalid-argument', `${name} is not a valid URL`); }
  if (!['https:', 'http:'].includes(u.protocol)) throw new AppError('invalid-argument', `${name} must be http(s)`);
  return s;
}
export function date(v, name) {
  if (!isDate(v)) throw new AppError('invalid-argument', `${name} must be a date (YYYY-MM-DD)`);
  return v;
}
export function timezone(v) {
  if (!v) return '';
  try { new Intl.DateTimeFormat('en', { timeZone: v }); } catch { throw new AppError('invalid-argument', 'Unknown timezone'); }
  return v;
}
export function dayList(v, name, min) {
  const list = (Array.isArray(v) ? v : String(v).split(',')).map(Number);
  if (!list.length || list.length > 12 || list.some((n) => !Number.isInteger(n) || n < min || n > 365)) {
    throw new AppError('invalid-argument', `${name} must be whole numbers from ${min} to 365`);
  }
  return [...new Set(list)].sort((a, b) => b - a);
}
