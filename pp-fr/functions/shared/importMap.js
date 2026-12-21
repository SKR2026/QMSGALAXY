// Maps one QFRTB row of the legacy PRD-F-20 workbook (columns A..AF as an array) to the new data model.
import { STAGES } from './constants.js';
import { parseLooseDate } from './dates.js';

const COL = { item: 0, opened: 1, called: 2, answered: 3, src: 4, product: 5, issue: 6, owner: 7, next: 8, fc: 18, forecast: 19, closed: 20, custClosed: 21, m1: 23, m2: 24, m3: 25, dept: 26 };
const STAGE_COLS = ['containment', 'rootCause', 'correctiveAction', 'errorProof', 'lpa', 'validated', 'pfmea', 'standardWork', 'lessons']; // J..R
const s = (v) => (v === null || v === undefined ? '' : String(v).trim());

function effResult(v) {
  if (v === null || v === undefined || v === '') return null;
  const t = s(v).toLowerCase();
  if (/^(nok|not ok|r|red|fail|no)/.test(t)) return { result: 'NOK', checkedDate: null };
  const d = parseLooseDate(v);
  if (d) return { result: 'OK', checkedDate: d };
  if (/^(ok|g|green|yes|done|y)/.test(t)) return { result: 'OK', checkedDate: null };
  return null;
}

export function mapQfrtbRow(row, { deptByCode = {} } = {}) {
  const dateOpened = parseLooseDate(row[COL.opened]);
  const issue = s(row[COL.issue]);
  if (!dateOpened || !issue) return null;
  const closed = parseLooseDate(row[COL.closed]);
  const deptCode = s(row[COL.dept]).toUpperCase();
  const stages = {};
  STAGE_COLS.forEach((k, i) => { const d = parseLooseDate(row[9 + i]); if (d) stages[k] = { actualDate: d, initiated: true }; });
  const plan = s(row[COL.fc]);
  stages.actionPlan = { remarks: plan, ...(closed ? { actualDate: closed } : {}), initiated: !!(plan || closed) };
  const src = s(row[COL.src]).toUpperCase();
  return {
    legacyItemNo: s(row[COL.item]),
    dateOpened,
    whoCalled: s(row[COL.called]),
    whoAnswered: s(row[COL.answered]),
    source: src === 'CC' ? 'CC' : 'INT',
    productName: s(row[COL.product]),
    issueDescription: issue,
    ownerName: s(row[COL.owner]),
    nextReportDate: parseLooseDate(row[COL.next]),
    forecastCloseDate: parseLooseDate(row[COL.forecast]),
    actualCloseDate: closed,
    customerCloseDate: parseLooseDate(row[COL.custClosed]),
    deptCode,
    deptId: deptByCode[deptCode] || null,
    stages,
    effectiveness: [effResult(row[COL.m1]), effResult(row[COL.m2]), effResult(row[COL.m3])],
    imported: true,
  };
}

export function mapQfrtbSheet(rows, ctx) {
  const out = []; const skipped = [];
  rows.forEach((r, i) => { if (!r || r.every((x) => x === null || x === undefined || x === '')) return; const m = mapQfrtbRow(r, ctx); if (m) out.push(m); else skipped.push(i); });
  return { rows: out, skipped };
}

// Attendance sheet: row 3 = headers (days 1..31), rows 4+ = people; AL2 holds e.g. 'Jan, 13'.
export function mapAttendanceSheet(aoa) {
  const label = aoa[1] && aoa[1][37]; // AL2
  let ym = null;
  if (label) { const m = s(label).match(/^([A-Za-z]{3})[a-z]*[ ,.]+(\d{2,4})$/); if (m) { const mi = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[1].toLowerCase()); if (mi >= 0) ym = `${m[2].length === 2 ? 2000 + +m[2] : +m[2]}-${String(mi + 1).padStart(2, '0')}`; } }
  const people = [];
  for (let r = 3; r < aoa.length; r++) {
    const row = aoa[r]; if (!row || !s(row[1])) continue;
    const marks = {};
    for (let d = 1; d <= 31; d++) { const c = s(row[2 + d]).toUpperCase(); if (c === 'P' || c === 'A' || c === 'D') marks[d] = c; }
    people.push({ name: s(row[1]), deptCode: s(row[2]).toUpperCase(), marks });
  }
  return { month: ym, people };
}
export const IMPORT_STAGE_COLS = STAGE_COLS;
