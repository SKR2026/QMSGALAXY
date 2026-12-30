'use strict';
const crypto = require('crypto');

class AppError extends Error {
  constructor(code, message, details) { super(message); this.code = code; this.details = details; }
}
const bad = (m, d) => new AppError('invalid-argument', m, d);
const denied = (m = 'You do not have permission to do this.') => new AppError('permission-denied', m);
const notFound = (m = 'Record not found.') => new AppError('not-found', m);
const conflict = (m) => new AppError('failed-precondition', m);

const newId = () => crypto.randomBytes(12).toString('hex');

function str(v, label, { max = 200, required = true } = {}) {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (!s && required) throw bad(`${label} is required.`);
  if (s.length > max) throw bad(`${label} must be ${max} characters or fewer.`);
  return s;
}
function num(v, label, { required = true } = {}) {
  if (v === '' || v === null || v === undefined) {
    if (required) throw bad(`${label} is required.`);
    return null;
  }
  const n = Number(String(v).replace(/,/g, ''));
  if (!Number.isFinite(n)) throw bad(`${label} must be a number.`);
  return n;
}
function oneOf(v, list, label) {
  if (!list.includes(v)) throw bad(`${label} must be one of: ${list.join(', ')}.`);
  return v;
}
function email(v, label = 'Email') {
  const s = str(v, label).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad(`${label} is not a valid email address.`);
  return s;
}
function date(v, label) {
  const s = str(v, label, { max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) !== s) {
    throw bad(`${label} must be a real date in YYYY-MM-DD form.`);
  }
  return s;
}
const slug = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
// Due dates are judged on Indian Standard Time.
const todayIST = (now) => new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

module.exports = { AppError, bad, denied, notFound, conflict, newId, str, num, oneOf, email, date, slug, todayIST };
