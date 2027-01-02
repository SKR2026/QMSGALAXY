'use strict';
// Reporting periods. Fiscal year is labelled by the calendar year in which it starts
// (FY2026 with an April start = Apr 2026 to Mar 2027).
const { bad } = require('./util');

const TYPES = ['monthly', 'quarterly', 'halfyearly', 'annual', 'custom'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
const ym = (y, m) => `${y}-${pad(m)}`; // m is 1..12
function addMonths(s, n) {
  const [y, m] = s.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return ym(Math.floor(t / 12), (t % 12) + 1);
}
const monthDiff = (a, b) => {
  const [ay, am] = a.split('-').map(Number), [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
};
const fiscalYearOf = (month, fyStart) => {
  const [y, m] = month.split('-').map(Number);
  return m >= fyStart ? y : y - 1;
};
const monthLabel = (s) => { const [y, m] = s.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };

function makePeriod(type, key, start, end, label, fyStart) {
  return { type, key, start, end, label, fiscalYear: fiscalYearOf(start, fyStart) };
}

// key: "2026-04" | "FY2026-Q1" | "FY2026-H2" | "FY2026" | "C-<id>"
function parsePeriod(key, fyStart = 4, customs = []) {
  let m;
  if ((m = /^(\d{4})-(\d{2})$/.exec(key))) {
    if (+m[2] < 1 || +m[2] > 12) throw bad(`Invalid month in period "${key}".`);
    return makePeriod('monthly', key, key, key, monthLabel(key), fyStart);
  }
  if ((m = /^FY(\d{4})(?:-([QH])(\d))?$/.exec(key))) {
    const first = ym(+m[1], fyStart);
    const fyText = fyStart === 1 ? `${m[1]}` : `FY ${m[1]}-${pad((+m[1] + 1) % 100)}`;
    if (!m[2]) return makePeriod('annual', key, first, addMonths(first, 11), fyText, fyStart);
    const len = m[2] === 'Q' ? 3 : 6, idx = +m[3];
    if (idx < 1 || idx > 12 / len) throw bad(`Invalid period "${key}".`);
    const start = addMonths(first, (idx - 1) * len);
    return makePeriod(m[2] === 'Q' ? 'quarterly' : 'halfyearly', key, start, addMonths(start, len - 1), `${m[2]}${idx} ${fyText}`, fyStart);
  }
  const c = customs.find((p) => p.id === key);
  if (c) return makePeriod('custom', key, c.start, c.end, c.name, fyStart);
  throw bad(`Unknown reporting period "${key}". Use 2026-04, FY2026-Q1, FY2026-H1, FY2026 or a custom period.`);
}

function nextPeriodKey(p) {
  if (p.type === 'monthly') return addMonths(p.key, 1);
  const m = /^FY(\d{4})(?:-([QH])(\d))?$/.exec(p.key);
  if (!m) throw bad('Custom periods cannot be repeated automatically.');
  if (!m[2]) return `FY${+m[1] + 1}`;
  const max = m[2] === 'Q' ? 4 : 2, n = +m[3] + 1;
  return n > max ? `FY${+m[1] + 1}-${m[2]}1` : `FY${m[1]}-${m[2]}${n}`;
}

const overlaps = (a, b) => a.start <= b.end && b.start <= a.end;

module.exports = { TYPES, addMonths, monthDiff, monthLabel, parsePeriod, nextPeriodKey, overlaps, fiscalYearOf };
