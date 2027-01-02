// Per-KPI trends for the Environment / Social / Governance dashboard tabs.
// consolidate() and achievement() follow functions/src/services/queries.js;
// tests/analytics.test.js checks that both give the same figures.

const round = (n, d = 2) => (n === null || n === undefined ? null : Math.round(n * 10 ** d) / 10 ** d);
const nums = (a) => a.filter((v) => typeof v === 'number');
const sum = (a) => a.reduce((x, y) => x + y, 0);
const avg = (a) => (a.length ? sum(a) / a.length : null);

// Same arithmetic as the server's KPI formulas (+ - * / and brackets), no eval().
function formula(expr, values) {
  const t = String(expr).match(/[A-Za-z_]\w*|\d+(?:\.\d+)?|[()+\-*/]/g) || [];
  let i = 0;
  const factor = () => {
    const tok = t[i++];
    if (tok === '(') { const v = expression(); i++; return v; }
    if (tok === '-') return -factor();
    return /^\d/.test(tok) ? Number(tok) : values[tok];
  };
  const term = () => { let v = factor(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * factor() : v / factor(); return v; };
  const expression = () => { let v = term(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + term() : v - term(); return v; };
  const r = expression();
  return Number.isFinite(r) ? Math.round(r * 1e4) / 1e4 : null;
}

export function consolidate(list) {
  const ok = list.filter((r) => r.status === 'APPROVED').sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  const total = list.length, count = ok.length;
  if (!count) return { actual: null, target: null, count, total };
  const r0 = ok[0];
  const latest = [...new Map((r0.aggregation === 'first' ? [...ok].reverse() : ok).map((r) => [r.plantId, r])).values()];
  const targets = nums(ok.map((r) => r.target));
  let actual = null, target = null;
  switch (r0.aggregation) {
    case 'sum': actual = sum(nums(ok.map((r) => r.value))); target = targets.length ? sum(targets) : null; break;
    case 'average': actual = avg(nums(ok.map((r) => r.value))); target = avg(targets); break;
    case 'formula': {
      const totals = {};
      ok.forEach((r) => Object.entries(r.inputs).forEach(([k, v]) => { totals[k] = (totals[k] || 0) + v; }));
      actual = formula(r0.formula, totals); target = avg(targets); break;
    }
    case 'first':
    case 'last':
      if (r0.valueType === 'number') {
        actual = sum(nums(latest.map((r) => r.value)));
        const t = nums(latest.map((r) => r.target)); target = t.length ? sum(t) : null;
      } else if (r0.valueType === 'boolean') actual = latest.every((r) => r.value === 'Yes') ? 'Yes' : 'No';
      else if (r0.valueType === 'percent') { actual = avg(nums(latest.map((r) => r.value))); target = avg(targets); }
      else actual = latest.length === 1 ? latest[0].value : `${latest.length} narrative entries`;
      break;
    default:
      if (count === 1) { actual = ok[0].value; target = ok[0].target; }
  }
  return { actual: typeof actual === 'number' ? round(actual, 4) : actual, target: round(target, 4), count, total };
}

export function achievement(row, actual, target) {
  if (row.valueType === 'boolean') return actual === null ? null : actual === 'Yes' ? 100 : 0;
  if (typeof actual !== 'number' || typeof target !== 'number') return null;
  if (row.direction === 'lower') return actual <= target ? 100 : target <= 0 ? 0 : round((target / actual) * 100, 1);
  return target <= 0 ? 100 : round(Math.min(100, (actual / target) * 100), 1);
}

const standing = (a) => (a === null ? 'none' : a >= 100 ? 'on' : a >= 90 ? 'near' : 'off');

// Latest month against the average of up to three earlier months, using only the plants that
// have reported the latest month, so a plant still awaiting approval does not look like a change.
function movement(rows, months, direction) {
  const latest = months[months.length - 1];
  if (!latest) return { trend: 'new' };
  const plants = new Set(rows.filter((r) => r.status === 'APPROVED' && r.periodEnd === latest.month).map((r) => r.plantId));
  const like = (m) => consolidate(rows.filter((r) => r.periodEnd === m.month && plants.has(r.plantId)));
  const now = like(latest).actual;
  const before = months.slice(-4, -1).map(like);
  if (typeof now !== 'number') {
    const last = before[before.length - 1];
    if (now === null || !last) return { trend: 'new' };
    return { trend: now === last.actual ? 'stable' : now === 'Yes' ? 'better' : now === 'No' ? 'worse' : 'stable' };
  }
  const usual = avg(nums(before.map((b) => b.actual)));
  if (usual === null) return { trend: 'new' };
  const diff = now - usual;
  const change = usual === 0 ? null : round((diff / Math.abs(usual)) * 100, 1);
  if (diff === 0 || (change !== null && Math.abs(change) < 2)) return { trend: 'stable', change };
  return { trend: (diff > 0) === (direction !== 'lower') ? 'better' : 'worse', change };
}

// One entry per KPI, the ones needing attention first.
export function kpiSeries(rows, category) {
  const groups = new Map();
  rows.filter((r) => r.category === category).forEach((r) => groups.set(r.kpiId, [...(groups.get(r.kpiId) || []), r]));
  return [...groups.values()].map((set) => {
    const k = set[0];
    const months = [...new Set(set.map((r) => r.periodEnd))].sort().map((month) => {
      const inMonth = set.filter((r) => r.periodEnd === month);
      const x = consolidate(inMonth);
      return { month, ...x, standing: standing(achievement(k, x.actual, x.target)) };
    }).filter((m) => m.count);
    const last = months[months.length - 1];
    const plants = !last ? [] : set.filter((r) => r.status === 'APPROVED' && r.periodEnd === last.month)
      .map((r) => ({ name: r.plantName, value: r.value, target: r.target, standing: standing(achievement(k, r.value, r.target)) }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return {
      id: k.kpiId, code: k.kpiCode, name: k.kpiName, unit: k.unit, direction: k.direction, valueType: k.valueType,
      months, last, plants, standing: last ? last.standing : 'none', ...movement(set, months, k.direction),
    };
  }).sort((a, b) => priority(a) - priority(b) || String(a.code).localeCompare(String(b.code)));
}

const priority = (k) => (!k.last ? 6 : k.standing === 'off' ? (k.trend === 'worse' ? 0 : 1) : k.trend === 'worse' ? 2 : k.standing === 'near' ? 3 : k.standing === 'on' ? 4 : 5);
