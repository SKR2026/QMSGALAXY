var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// ../../js/modules/dashboard.js
var dashboard_exports = {};
__export(dashboard_exports, {
  destroy: () => destroy,
  render: () => render
});

// ../../js/state.js
var state_exports = {};
__export(state_exports, {
  MENU: () => MENU,
  ROLES: () => ROLES,
  activePlant: () => activePlant,
  canView: () => canView,
  canWrite: () => canWrite,
  competencyScale: () => competencyScale,
  indexRef: () => indexRef,
  isEmployee: () => isEmployee,
  isSuper: () => isSuper,
  levelLabel: () => levelLabel,
  levelName: () => levelName,
  masterOpts: () => masterOpts,
  mod: () => mod,
  myPlant: () => myPlant,
  nm: () => nm,
  opLevelLabel: () => opLevelLabel,
  opts: () => opts,
  plantName: () => plantName,
  plantOpts: () => plantOpts,
  ref: () => ref,
  role: () => role,
  state: () => state
});
var state = {
  user: null,
  profile: null,
  plantFilter: "ALL",
  // Super Admin plant selector ("ALL" = consolidated)
  year: (/* @__PURE__ */ new Date()).getFullYear(),
  month: "ALL",
  unsubs: [],
  // onSnapshot listeners cleaned on route change
  settings: { general: {}, competency: {}, notifications: {} }
};
var ref = {
  // reference data (small collections, cached after login)
  plants: [],
  departments: [],
  sections: [],
  designations: [],
  trainingCategories: [],
  trainingModules: [],
  masters: [],
  byId: {}
};
var ROLES = {
  superAdmin: "Super Admin",
  plantAdmin: "Plant Admin",
  deptHead: "Department Head",
  trainer: "Trainer",
  employee: "Employee"
};
var role = () => state.profile?.role;
var isSuper = () => role() === "superAdmin";
var isEmployee = () => role() === "employee";
var myPlant = () => state.profile?.plantId || null;
var activePlant = () => isSuper() ? state.plantFilter === "ALL" ? null : state.plantFilter : myPlant();
var S = "superAdmin";
var P = "plantAdmin";
var H = "deptHead";
var T = "trainer";
var E = "employee";
var MENU = [
  { id: "dashboard", label: "Dashboard", icon: "speedometer2", view: [S, P, H, T], write: [] },
  { id: "mytraining", label: "My Training", icon: "person-badge", view: [E], write: [] },
  { id: "employees", label: "Employee Management", icon: "people", view: [S, P, H, T], write: [S, P] },
  { id: "newjoiner", label: "New Joiner Training", icon: "person-plus", view: [S, P, H, T], write: [S, P, T] },
  { id: "existing", label: "Existing Employee Training", icon: "person-workspace", view: [S, P, H, T], write: [S, P, T] },
  { id: "calendar", label: "Training Calendar", icon: "calendar3", view: [S, P, H, T, E], write: [] },
  { id: "planning", label: "Training Planning", icon: "clipboard-check", view: [S, P, H, T], write: [S, P] },
  { id: "skillmatrix", label: "Skill Matrix", icon: "grid-3x3-gap", view: [S, P, H, T, E], write: [S, P, H, T] },
  { id: "assessment", label: "Competency Assessment", icon: "ui-checks", view: [S, P, H, T], write: [S, P, T] },
  { id: "certification", label: "Certification", icon: "award", view: [S, P, H, T, E], write: [S, P, H] },
  { id: "effectiveness", label: "Training Effectiveness", icon: "graph-up-arrow", view: [S, P, H, T], write: [S, P, H, T] },
  { id: "library", label: "DOJO Learning Library", icon: "journal-bookmark", view: [S, P, H, T, E], write: [S, P, T] },
  { id: "defects", label: "Defect-Based Learning", icon: "bug", view: [S, P, H, T], write: [S, P, H, T] },
  { id: "manpower", label: "Manpower Planning", icon: "diagram-3", view: [S, P, H], write: [S, P] },
  { id: "reports", label: "Reports", icon: "file-earmark-bar-graph", view: [S, P, H, T], write: [] },
  { id: "notifications", label: "Notifications", icon: "bell", view: [S, P], write: [S] },
  { id: "master", label: "Master Settings", icon: "sliders", view: [S], write: [S] },
  { id: "users", label: "User Management", icon: "shield-lock", view: [S, P], write: [S, P] },
  { id: "audit", label: "Audit Trail", icon: "journal-text", view: [S, P], write: [] }
];
var canView = (id) => !!MENU.find((m) => m.id === id)?.view.includes(role());
var canWrite = (id) => !!MENU.find((m) => m.id === id)?.write.includes(role());
function indexRef() {
  ref.byId = {};
  for (const k of ["plants", "departments", "sections", "designations", "trainingCategories", "trainingModules", "masters"]) {
    ref.byId[k] = Object.fromEntries(ref[k].map((x) => [x.id, x]));
  }
}
var nm = (collection, id) => id === "ALL" ? "All Plants" : ref.byId[collection]?.[id]?.name || id || "";
var mod = (id) => ref.byId.trainingModules?.[id];
var plantName = (id) => nm("plants", id);
var masterOpts = (type) => ref.masters.filter((m) => m.type === type && m.active !== false).map((m) => ({ v: m.name, l: m.name }));
var plantOpts = (withAll = false) => [...withAll ? [{ v: "ALL", l: "All Plants (Corporate)" }] : [], ...ref.plants.filter((p) => p.active !== false).map((p) => ({ v: p.id, l: p.name }))];
function opts(collection, { plantId, filter } = {}) {
  return ref[collection].filter((x) => x.active !== false && (!plantId || x.plantId === "ALL" || x.plantId === plantId) && (!filter || filter(x))).map((x) => ({ v: x.id, l: x.name })).sort((a, b) => a.l.localeCompare(b.l));
}
function competencyScale() {
  const lv = state.settings.competency?.levels;
  return lv?.length === 4 && [1, 2, 3, 4].every((n) => lv.some((x) => Number(x.level) === n)) ? lv : [
    { level: 1, name: "Bronze", color: "#cd7f32" },
    { level: 2, name: "Silver", color: "#a8b0b9" },
    { level: 3, name: "Gold", color: "#e0a800" },
    { level: 4, name: "Diamond", color: "#2f80ed" }
  ];
}
var levelLabel = (l) => {
  const n = Number(l);
  if (!n) return "Not assessed";
  const s = competencyScale().find((x) => Number(x.level) === n);
  return s ? s.name : `Level ${n}`;
};
var levelName = levelLabel;
var opLevelLabel = (l) => levelLabel(Number(String(l).replace(/\D/g, "")));

// stub_data.js
var FIX = globalThis.__FIX = {};
var general = () => ({ newJoinerWindowDays: 90, operatorKeyword: "operator", fyStartMonth: 4, hiringLeadMonths: 2, ...globalThis.__GEN || {} });
var subscribe = (name, cons, cb) => {
  cb(globalThis.__FIX[name] || []);
  return () => {
  };
};
var list = async (name) => globalThis.__FIX[name] || [];
var listBy = async (name, f, v) => (globalThis.__FIX[name] || []).filter((x) => x[f] === v);

// stub_fb.js
var where = (...a) => ["where", ...a];

// ../../js/ui.js
var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
var $ = (s, r = document) => r.querySelector(s);
var fmtDate = (s) => {
  if (!s) return "";
  const d = /* @__PURE__ */ new Date(String(s).slice(0, 10) + "T00:00:00");
  return isNaN(d) ? esc(s) : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
var spinner = (msg = "Loading\u2026") => `<div class="text-center text-muted py-5"><div class="spinner-border spinner-border-sm me-2"></div>${esc(msg)}</div>`;
var BADGE = {
  Completed: "success",
  Active: "success",
  Pass: "success",
  Issued: "success",
  Effective: "success",
  Approved: "success",
  Verified: "success",
  Sent: "success",
  Pending: "warning",
  Planned: "secondary",
  Scheduled: "info",
  "In Progress": "primary",
  "Assessment Pending": "warning",
  "Reassessment Required": "warning",
  Overdue: "danger",
  Failed: "danger",
  Fail: "danger",
  Cancelled: "dark",
  Postponed: "secondary",
  Inactive: "secondary",
  Separated: "dark",
  Transferred: "info",
  Obsolete: "secondary",
  "Pending Approval": "warning",
  Proposed: "info",
  "Partially Effective": "warning",
  "Not Effective": "danger",
  Queued: "warning",
  Rejected: "danger"
};
var badge = (s) => s ? `<span class="badge text-bg-${BADGE[s] || "secondary"}">${esc(s)}</span>` : "";
function openModal(title, bodyHtml, { size = "lg", footer = "" } = {}) {
  const el = document.createElement("div");
  el.className = "modal fade";
  el.tabIndex = -1;
  el.innerHTML = `<div class="modal-dialog modal-${size} modal-dialog-scrollable"><div class="modal-content">
    <div class="modal-header"><h5 class="modal-title">${esc(title)}</h5><button class="btn-close" data-bs-dismiss="modal"></button></div>
    <div class="modal-body">${bodyHtml}</div>${footer ? `<div class="modal-footer">${footer}</div>` : ""}</div></div>`;
  document.body.append(el);
  const m = new bootstrap.Modal(el);
  m.show();
  el.addEventListener("hidden.bs.modal", () => {
    m.dispose();
    el.remove();
  });
  return { el, close: () => m.hide() };
}
function tableView(el, { cols, rows, pageSize = 25, actions, onAction, empty = "No records found.", onRowClick }) {
  let page = 1;
  const pages = () => Math.max(1, Math.ceil(rows.length / pageSize));
  const draw2 = () => {
    if (page > pages()) page = pages();
    const slice = rows.slice((page - 1) * pageSize, page * pageSize);
    el.innerHTML = `<div class="table-responsive"><table class="table table-sm table-hover align-middle dojo-table"><thead><tr>${cols.map((c) => `<th class="${c.cls || ""}">${esc(c.label)}</th>`).join("")}${actions ? "<th></th>" : ""}</tr></thead>
      <tbody>${slice.length ? slice.map((r, i) => `<tr data-i="${(page - 1) * pageSize + i}" ${onRowClick ? 'class="clickable"' : ""}>${cols.map((c) => `<td class="${c.cls || ""}">${c.render ? c.render(r) : esc(r[c.key])}</td>`).join("")}${actions ? `<td class="text-nowrap text-end">${actions(r)}</td>` : ""}</tr>`).join("") : `<tr><td colspan="${cols.length + 1}" class="text-center text-muted py-4">${esc(empty)}</td></tr>`}</tbody></table></div>
      <div class="d-flex justify-content-between align-items-center small text-muted"><span>${rows.length} record(s)</span>
      <div class="btn-group btn-group-sm"><button class="btn btn-outline-secondary" data-pg="-1" ${page <= 1 ? "disabled" : ""}>\u2039</button><button class="btn btn-outline-secondary disabled">${page} / ${pages()}</button><button class="btn btn-outline-secondary" data-pg="1" ${page >= pages() ? "disabled" : ""}>\u203A</button></div></div>`;
  };
  el.onclick = (e) => {
    const pg = e.target.closest("[data-pg]");
    if (pg) {
      page += Number(pg.dataset.pg);
      draw2();
      return;
    }
    const a = e.target.closest("[data-act]"), tr = e.target.closest("tr[data-i]");
    if (a && tr && onAction) {
      e.stopPropagation();
      onAction(a.dataset.act, rows[Number(tr.dataset.i)], a);
    } else if (tr && onRowClick) onRowClick(rows[Number(tr.dataset.i)]);
  };
  draw2();
  return { redraw: draw2 };
}
function drill(title, cols, rows) {
  const m = openModal(title, "<div data-t></div>", { size: "xl" });
  tableView($("[data-t]", m.el), { cols, rows, pageSize: 15 });
}

// ../../js/calc.js
var calc_exports = {};
__export(calc_exports, {
  EFF_AREAS: () => EFF_AREAS,
  MONTHS: () => MONTHS,
  OPEN: () => OPEN,
  addDays: () => addDays,
  completionPct: () => completionPct,
  currentFY: () => currentFY,
  currentLevels: () => currentLevels,
  defectImplemented: () => defectImplemented,
  effectivenessVerdict: () => effectivenessVerdict,
  fyKeysOf: () => fyKeysOf,
  fyLabel: () => fyLabel,
  fyOfKey: () => fyOfKey,
  grade: () => grade,
  groupBy: () => groupBy,
  hiringPlan: () => hiringPlan,
  improvement: () => improvement,
  inFY: () => inFY,
  inPeriod: () => inPeriod,
  isOpen: () => isOpen,
  isOverdue: () => isOverdue,
  isPending: () => isPending,
  linearForecast: () => linearForecast,
  mkey: () => mkey,
  monthKeys: () => monthKeys,
  pct: () => pct,
  rate: () => rate,
  skillCells: () => skillCells,
  sum: () => sum,
  today: () => today
});
var OPEN = ["Pending", "In Progress", "Assessment Pending", "Reassessment Required"];
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var today = () => {
  const d = /* @__PURE__ */ new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
};
var addDays = (s, n) => {
  const d = /* @__PURE__ */ new Date(s + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
var mkey = (s) => s ? String(s).slice(0, 7) : "";
var monthKeys = (y) => MONTHS.map((_, i) => `${y}-${String(i + 1).padStart(2, "0")}`);
var isOpen = (a) => OPEN.includes(a.status) && !(a.type === "learning" && a.ackAt);
var isOverdue = (a, t = today()) => isOpen(a) && !!a.dueDate && a.dueDate < t;
var isPending = (a, t = today()) => isOpen(a) && !isOverdue(a, t);
var pct = (n, d) => d ? Math.round(1e3 * n / d) / 10 : 0;
var sum = (arr, f) => arr.reduce((s, x) => s + (Number(typeof f === "function" ? f(x) : x[f]) || 0), 0);
function inPeriod(dateStr, year, month) {
  if (!dateStr) return false;
  const s = String(dateStr);
  if (s.slice(0, 4) !== String(year)) return false;
  return month === "ALL" || month == null || s.slice(5, 7) === String(month).padStart(2, "0");
}
var completionPct = (list2) => {
  const valid = list2.filter((a) => a.status !== "Cancelled");
  return pct(valid.filter((a) => a.status === "Completed").length, valid.length);
};
var groupBy = (arr, fn) => {
  const m = /* @__PURE__ */ new Map();
  for (const x of arr) {
    const k = fn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
};
function currentLevels(records) {
  const m = /* @__PURE__ */ new Map();
  for (const r of records) {
    if (r.approvalStatus === "Pending" || r.approvalStatus === "Rejected") continue;
    const k = r.employeeId + "|" + r.skillId, p = m.get(k);
    if (!p || (r.assessedDate || "") >= (p.assessedDate || "")) m.set(k, r);
  }
  return m;
}
function skillCells(employees, skills, records) {
  const cur = currentLevels(records), out = [];
  for (const e of employees) {
    if (e.status && e.status !== "Active") continue;
    for (const s of skills) {
      if (s.active === false) continue;
      if (s.plantId !== "ALL" && s.plantId !== e.plantId) continue;
      if (s.departmentId && s.departmentId !== e.departmentId) continue;
      if (s.sectionId && s.sectionId !== e.sectionId) continue;
      const rec = cur.get(e.id + "|" + s.id), actual = rec ? Number(rec.level) : 0, required = Number(s.requiredLevel ?? 3);
      out.push({ employee: e, skill: s, required, actual, gap: Math.max(0, required - actual), rec });
    }
  }
  return out;
}
var rate = (num, den) => pct(num, den);
var EFF_AREAS = [
  { key: "competency", label: "Competency level", higherBetter: true, before: "preLevel", after: "postLevel" },
  { key: "score", label: "Assessment score", higherBetter: true, before: "preScore", after: "postScore" },
  { key: "customerDefects", label: "Customer defects", higherBetter: false, before: "custDefBefore", after: "custDefAfter" },
  { key: "internalRejection", label: "Internal rejection", higherBetter: false, before: "intRejBefore", after: "intRejAfter" },
  { key: "processErrors", label: "Process errors", higherBetter: false, before: "errBefore", after: "errAfter" },
  { key: "safety", label: "Safety awareness", higherBetter: true, before: "safetyBefore", after: "safetyAfter" },
  { key: "jobPerformance", label: "Job performance", higherBetter: true, before: "perfBefore", after: "perfAfter" }
];
function improvement(rev, area) {
  const b = rev[area.before], a = rev[area.after];
  if (b == null || b === "" || a == null || a === "") return null;
  const B = Number(b), A = Number(a);
  if (B === 0) return A === 0 ? 0 : area.higherBetter ? 100 : -100;
  return Math.round(1e3 * (area.higherBetter ? A - B : B - A) / Math.abs(B)) / 10;
}
function effectivenessVerdict(rev, thresholdPct = 10) {
  const vals = EFF_AREAS.map((a) => improvement(rev, a)).filter((v) => v !== null);
  if (!vals.length) return { avg: null, verdict: "Not Measured" };
  const avg = Math.round(10 * vals.reduce((s, v) => s + v, 0) / vals.length) / 10;
  return { avg, verdict: avg >= thresholdPct ? "Effective" : avg > 0 ? "Partially Effective" : "Not Effective" };
}
function defectImplemented(d, assignmentsByDefect) {
  if (d.trainingStatus === "Completed") return true;
  const l = assignmentsByDefect.get(d.id);
  return !!(l && l.length && l.every((a) => a.status === "Completed" || a.status === "Cancelled"));
}
function grade(questions, answers, key) {
  let got = 0, max = 0;
  for (const q of questions) {
    const m = Number(q.marks || 1);
    max += m;
    if (answers && Number(answers[q.id]) === Number(key[q.id])) got += m;
  }
  return { got, max, pct: max ? Math.round(1e3 * got / max) / 10 : 0 };
}
var fyKeysOf = (y, fyStart = 4) => Array.from({ length: 12 }, (_, i) => {
  const m0 = fyStart - 1 + i, yy = y + Math.floor(m0 / 12);
  return `${yy}-${String(m0 % 12 + 1).padStart(2, "0")}`;
});
var fyOfKey = (k, fyStart = 4) => {
  const yy = Number(k.slice(0, 4)), mm = Number(k.slice(5, 7));
  return mm >= fyStart ? yy : yy - 1;
};
var currentFY = (fyStart = 4, t = today()) => fyOfKey(t.slice(0, 7), fyStart);
var fyLabel = (y, fyStart = 4) => fyStart === 1 ? String(y) : `${String(y).slice(2)}-${String(y + 1).slice(2)}`;
function inFY(s, y, month = "ALL", fyStart = 4) {
  const k = mkey(s);
  if (!/^\d{4}-\d{2}$/.test(k) || fyOfKey(k, fyStart) !== y) return false;
  return month === "ALL" || Number(k.slice(5)) === Number(month);
}
function linearForecast(values, horizon = 6, { min = 0, max = Infinity } = {}) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null && Number.isFinite(Number(v))).map(([i, v]) => [i, Number(v)]);
  if (pts.length < 3) return null;
  const n = pts.length, sx = sum(pts, (p) => p[0]), sy = sum(pts, (p) => p[1]), sxy = sum(pts, (p) => p[0] * p[1]), sxx = sum(pts, (p) => p[0] * p[0]);
  const den = n * sxx - sx * sx, slope = den ? (n * sxy - sx * sy) / den : 0, icpt = (sy - slope * sx) / n;
  return Array.from({ length: horizon }, (_, h) => Math.round(Math.min(max, Math.max(min, icpt + slope * (values.length + h))) * 10) / 10);
}
function hiringPlan(start, months, leadMonths = 2) {
  let work = (start.available || 0) + (start.bufferAvailable || 0);
  return months.map((m, i) => {
    work *= 1 - Math.max(0, m.attritionPct || 0) / 100;
    const need = (m.required || 0) + (m.bufferRequired || 0), shortfall = Math.max(0, Math.ceil(need - work - 1e-9));
    return { index: i, need: Math.round(need * 10) / 10, projectedWorkforce: Math.round(work * 10) / 10, shortfall, recruitByIndex: i - leadMonths };
  });
}

// ../../js/exporter.js
function workbook(filename, sheets) {
  const wb = XLSX.utils.book_new();
  for (const [n, aoa] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), n.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith(".xlsx") ? filename : filename + ".xlsx");
}
function printElement(el, title = "DOJO 2.0 Report") {
  const w = window.open("", "_blank");
  w.document.write(`<html><head><title>${title}</title><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css"><style>body{padding:20px}</style></head><body><h5>${title}</h5>${el.innerHTML}</body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 600);
}

// ../../js/modules/dashboard.js
var C = { navy: "#0b3c6f", blue: "#2f80ed", light: "#8ec5ff", grey: "#9aa5b1", green: "#27ae60", orange: "#f2994a", red: "#eb5757", pale: "#dbe7f5" };
var PAL = [C.navy, C.blue, C.light, C.grey, C.green, C.orange, C.red, "#56ccf2", "#6b7a90", "#b8c4d4"];
var charts = {};
var exportSheets = [];
var D = null;
var tab = "overview";
var timer = null;
var root = null;
var destroy = () => {
  Object.values(charts).forEach((c) => c.destroy());
  for (const k in charts) delete charts[k];
  clearTimeout(timer);
};
var fy = 0;
var fmon = "ALL";
var fyS = () => Math.min(12, Math.max(1, Number(general().fyStartMonth) || 4));
var inFY2 = (s, y, m = "ALL") => inFY(s, y, m, fyS());
var fyKeys = (y) => fyKeysOf(y, fyS());
var fyName = (y) => fyLabel(y, fyS());
var fyMonthLabels = () => fyKeys(fy).map((k) => MONTHS[Number(k.slice(5)) - 1]);
function mk(id, type, labels, datasets, { onClick, opts: opts2 = {}, title } = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  charts[id]?.destroy();
  const circ = type === "doughnut" || type === "pie";
  charts[id] = new Chart(el, {
    type,
    data: { labels, datasets: datasets.map((d, i) => ({ backgroundColor: circ ? PAL : PAL[i % PAL.length], borderColor: type === "line" ? PAL[i % PAL.length] : void 0, tension: 0.3, ...d })) },
    options: { maintainAspectRatio: false, plugins: { legend: { display: datasets.length > 1 || circ, position: "bottom", labels: { boxWidth: 10 } } }, onClick: (e, els) => {
      if (onClick && els.length) onClick(els[0].index, els[0].datasetIndex);
    }, onHover: (e, els) => {
      e.native.target.style.cursor = onClick && els.length ? "pointer" : "default";
    }, ...opts2 }
  });
  exportSheets.push({ title: title || id, labels, datasets: datasets.map((d) => ({ label: d.label || "Value", data: d.data })) });
}
var panel = (id, title, w = "col-md-6 col-xl-4", h = 260) => `<div class="${w}"><div class="panel"><h6>${esc(title)}</h6><div class="chart-box" style="height:${h}px"><canvas id="${id}"></canvas></div></div></div>`;
var kpi = (k, v, l, cls = "", w = "col-6 col-md-4 col-xl-3") => `<div class="${w}"><div class="kpi ${cls}" data-kpi="${k}"><div class="v">${v}</div><div class="l">${esc(l)}</div></div></div>`;
async function render(el) {
  root = el;
  D = { employees: [], asg: [], plans: [], skillsP: [], skillsA: [], comp: [], rev: [], def: [], mp: [], abs: [], attr: [], vol: [] };
  fy = currentFY(fyS());
  fmon = "ALL";
  const years = [];
  for (let y = fy + 1; y >= fy - 5; y--) years.push(y);
  root.innerHTML = `<div class="d-flex flex-wrap gap-2 align-items-center mb-3 no-print">
    <ul class="nav nav-pills" id="dt">${[["overview", "Corporate Overview"], ["status", "Training Status"], ["scorecard", "DOJO Effectiveness Scorecard"], ["manpower", "Manpower Planning"]].map(([k, l]) => `<li class="nav-item"><a href="#" class="nav-link ${k === tab ? "active" : ""}" data-t="${k}">${l}</a></li>`).join("")}</ul>
    <div class="ms-auto d-flex gap-2"><select id="fy" class="form-select form-select-sm w-auto">${years.map((y) => `<option value="${y}" ${y === fy ? "selected" : ""}>FY ${fyName(y)}</option>`).join("")}</select>
    <select id="fm" class="form-select form-select-sm w-auto"><option value="ALL">All months</option>${fyKeys(fy).map((k) => `<option value="${Number(k.slice(5))}">${MONTHS[Number(k.slice(5)) - 1]}</option>`).join("")}</select>
    <button class="btn btn-sm btn-outline-success" id="xl"><i class="bi bi-file-earmark-excel"></i> Excel</button><button class="btn btn-sm btn-outline-danger" id="pf"><i class="bi bi-file-earmark-pdf"></i> PDF</button></div></div>
    <div class="small text-muted mb-2" id="scope"></div><div id="dbody"></div>`;
  $("#dt", root).onclick = (e) => {
    const a = e.target.closest("[data-t]");
    if (a) {
      e.preventDefault();
      tab = a.dataset.t;
      root.querySelectorAll("#dt .nav-link").forEach((x) => x.classList.toggle("active", x === a));
      draw();
    }
  };
  $("#fy", root).onchange = (e) => {
    fy = Number(e.target.value);
    draw();
  };
  $("#fm", root).onchange = (e) => {
    fmon = e.target.value;
    draw();
  };
  $("#xl", root).onclick = excel;
  $("#pf", root).onclick = pdf;
  $("#dbody", root).onclick = (e) => {
    const k = e.target.closest("[data-kpi]");
    if (k) drillKpi(k.dataset.kpi);
  };
  const upd = (key) => (rows) => {
    D[key] = rows;
    clearTimeout(timer);
    timer = setTimeout(draw, 200);
  };
  const sub = { employees: "employees", asg: "trainingAssignments", plans: "trainingPlans", comp: "competencyRecords", rev: "effectivenessReviews", def: "defectLearning", mp: "manpowerPlanning", abs: "absenteeismRecords", attr: "attritionRecords", vol: "productionVolume" };
  for (const [k, c] of Object.entries(sub)) subscribe(c, [], upd(k));
  subscribe("skillMatrices", [], upd("skillsP"));
  if (!(isSuper() && !activePlant())) subscribe("skillMatrices", [where("plantId", "==", "ALL")], upd("skillsA"), { scoped: false });
  draw();
}
var g = () => general();
function ctx() {
  const y = fy, m = fmon, t = today(), empById = new Map(D.employees.map((e) => [e.id, e]));
  const A = D.asg.filter((a) => a.type !== "learning"), Ap = A.filter((a) => inFY2(a.dueDate, y, m));
  const act = D.employees.filter((e) => e.status === "Active"), opRe = new RegExp(g().operatorKeyword || "operator", "i"), ops = act.filter((e) => opRe.test(e.category || ""));
  const skills = [...new Map([...D.skillsP, ...D.skillsA].map((s) => [s.id, s])).values()];
  const dOf = (a) => a.departmentId || empById.get(a.employeeId)?.departmentId || "";
  return { y, m, t, empById, A, Ap, act, ops, opRe, skills, dOf, ks: fyKeys(y), ml: fyMonthLabels(), plans: D.plans.filter((p) => p.status !== "Cancelled" && p.status !== "Proposed") };
}
var njOf = (A) => groupBy(A.filter((a) => a.type === "newJoiner"), (a) => a.employeeId);
var monthRate = (rows, ks, num, den) => ks.map((k) => {
  const r = rows.filter((x) => x.month === k);
  return r.length ? pct(sum(r, num), sum(r, den)) : null;
});
var aCols = [{ label: "Code", render: (r) => esc(r.employeeCode) }, { label: "Employee", render: (r) => esc(r.employeeName) }, { label: "Department", render: (r) => esc(nm("departments", r.departmentId)) }, { label: "Training", render: (r) => esc(r.moduleName) }, { label: "Due", render: (r) => fmtDate(r.dueDate) }, { label: "Status", render: (r) => badge(isOverdue(r) ? "Overdue" : r.status) }];
var eCols = [{ label: "Code", render: (r) => esc(r.code) }, { label: "Name", render: (r) => esc(r.name) }, { label: "Department", render: (r) => esc(nm("departments", r.departmentId)) }, { label: "Category", render: (r) => esc(r.category) }, { label: "DOJ", render: (r) => fmtDate(r.doj) }, { label: "Status", render: (r) => badge(r.status) }];
function drillKpi(k) {
  const c = ctx(), joiners = c.act.filter((e) => inFY2(e.doj, c.y, c.m));
  const map = {
    emp: ["Active employees", eCols, c.act],
    ops: ["Operators", eCols, c.ops],
    nj: ["New joiners in period", eCols, joiners],
    trained: ["Employees trained in period", aCols, c.A.filter((a) => a.status === "Completed" && inFY2(a.completedDate, c.y, c.m))],
    pend: ["Pending training", aCols, c.Ap.filter((a) => isPending(a))],
    over: ["Overdue training", aCols, c.Ap.filter((a) => isOverdue(a))],
    comp: ["Training completion (period)", aCols, c.Ap]
  };
  if (map[k]) drill(...map[k]);
}
function draw() {
  if (!root || !$("#dbody", root)) return;
  Object.values(charts).forEach((ch) => ch.destroy());
  for (const k in charts) delete charts[k];
  exportSheets = [];
  const c = ctx();
  $("#scope", root).textContent = `Showing: ${isSuper() ? activePlant() ? plantName(activePlant()) : "All plants (consolidated)" : plantName(activePlant())} \xB7 FY ${fyName(c.y)}${c.m === "ALL" ? "" : " \xB7 " + MONTHS[c.m - 1]} \xB7 live data`;
  const body = $("#dbody", root);
  if (!D.employees.length && !D.plans.length && !D.asg.length) body.innerHTML = '<div class="alert alert-info">No data yet for this selection. Add employees and training plans to see live dashboards.</div>';
  ({ overview, status, scorecard, manpower })[tab](body, c);
}
function overview(body, c) {
  const joiners = c.act.filter((e) => inFY2(e.doj, c.y, c.m)), trainedSet = new Set(c.A.filter((a) => a.status === "Completed" && inFY2(a.completedDate, c.y, c.m)).map((a) => a.employeeId));
  const pend = c.Ap.filter((a) => isPending(a)).length, over = c.Ap.filter((a) => isOverdue(a)).length, plansP = c.plans.filter((p) => inFY2(p.plannedDate, c.y, c.m)), plansDone = plansP.filter((p) => p.status === "Completed").length;
  const cells = skillCells(c.act, c.skills, D.comp), gapCells = cells.filter((x) => x.gap > 0), meet = cells.length ? pct(cells.length - gapCells.length, cells.length) : 0;
  const revs = D.rev.filter((r) => inFY2(r.reviewDate, c.y, c.m)), eff = revs.length ? pct(revs.filter((r) => r.verdict === "Effective").length, revs.length) : 0, cp = completionPct(c.Ap);
  body.innerHTML = `<div class="row g-3 mb-3">${kpi("emp", c.act.length, "Total employees")}${kpi("ops", c.ops.length, "Total operators")}${kpi("nj", joiners.length, "New joiners (period)", "warn")}${kpi("trained", trainedSet.size, "Employees trained", "good")}
    ${kpi("comp", cp + "%", "Training completion", cp >= 80 ? "good" : cp >= 50 ? "warn" : "bad")}${kpi("pend", pend, "Pending training", "warn")}${kpi("over", over, "Overdue training", over ? "bad" : "good")}
    ${kpi("plan", `${plansDone} / ${plansP.length}`, "Training plan vs actual", "grey")}${kpi("gap", gapCells.length, `Skill gaps (${sum(gapCells, "gap")} pts)`, gapCells.length ? "bad" : "good")}${kpi("meet", meet + "%", "Competency at required level", "grey")}${kpi("eff", eff + "%", `Training effectiveness (${revs.length} reviews)`, "good")}${kpi("plants", isSuper() && !activePlant() ? ref.plants.filter((p) => p.active !== false).length : 1, isSuper() && !activePlant() ? "Active plants" : "Plant", "grey")}</div>
    <div class="row g-3">${isSuper() && !activePlant() ? panel("c_plant", "Plant-wise training performance (completion %)", "col-xl-6") : ""}${panel("c_pva", "Training plan vs actual (monthly)", "col-xl-6")}${panel("c_dept", "Department-wise completion %", "col-xl-6")}${panel("c_comp", "Competency status (all employee-skill cells)", "col-md-6 col-xl-3")}${panel("c_eff", "Effectiveness verdicts", "col-md-6 col-xl-3")}</div>`;
  if ($("#c_plant")) {
    const pl = ref.plants.filter((p) => p.active !== false), val = pl.map((p) => completionPct(c.Ap.filter((a) => a.plantId === p.id))), trn = pl.map((p) => new Set(c.A.filter((a) => a.plantId === p.id && a.status === "Completed" && inFY2(a.completedDate, c.y, c.m)).map((a) => a.employeeId)).size);
    mk("c_plant", "bar", pl.map((p) => p.name), [{ label: "Completion %", data: val, backgroundColor: C.navy }, { label: "Employees trained", data: trn, backgroundColor: C.light }], { title: "Plant performance", onClick: (i) => drill(`${pl[i].name} \u2013 training in period`, aCols, c.Ap.filter((a) => a.plantId === pl[i].id)) });
  }
  planVsActual("c_pva", c);
  deptCompletion("c_dept", c);
  const lv = competencyScale(), cnt = lv.map((l) => cells.filter((x) => x.actual === Number(l.level)).length);
  const na = cells.filter((x) => !x.actual).length;
  mk("c_comp", "doughnut", [...lv.map((l) => l.name), "Not assessed"], [{ data: [...cnt, na], backgroundColor: [...lv.map((l) => l.color), C.pale] }], { title: "Competency status" });
  const vs = ["Effective", "Partially Effective", "Not Effective"];
  mk("c_eff", "doughnut", vs, [{ data: vs.map((v) => revs.filter((r) => r.verdict === v).length), backgroundColor: [C.green, C.orange, C.red] }], { title: "Effectiveness" });
}
function planVsActual(id, c) {
  const pl = c.plans.filter((p) => inFY2(p.plannedDate, c.y));
  mk(id, "bar", c.ml, [{ label: "Planned", data: c.ks.map((k) => pl.filter((p) => p.plannedDate.startsWith(k)).length), backgroundColor: C.light }, { label: "Actual (completed)", data: c.ks.map((k) => pl.filter((p) => p.plannedDate.startsWith(k) && p.status === "Completed").length), backgroundColor: C.navy }], { title: "Plan vs actual", onClick: (i) => drill(`Trainings planned in ${c.ml[i]} ${c.ks[i].slice(0, 4)}`, [{ label: "ID", render: (r) => esc(r.trainingId) }, { label: "Title", render: (r) => esc(r.title) }, { label: "Planned", render: (r) => fmtDate(r.plannedDate) }, { label: "Actual", render: (r) => fmtDate(r.actualDate) }, { label: "Status", render: (r) => badge(r.status) }], pl.filter((p) => p.plannedDate.startsWith(c.ks[i]))) });
}
function deptCompletion(id, c) {
  const by = groupBy(c.Ap, c.dOf), ids = [...by.keys()].filter(Boolean);
  mk(id, "bar", ids.map((i) => nm("departments", i)), [{ label: "Completion %", data: ids.map((i) => completionPct(by.get(i))), backgroundColor: C.blue }], { title: "Department completion", opts: { indexAxis: "y", scales: { x: { max: 100 } } }, onClick: (i) => drill(`${nm("departments", ids[i])} \u2013 training`, aCols, by.get(ids[i])) });
}
function status(body, c) {
  body.innerHTML = `<div class="row g-3">${panel("s1", "1 \xB7 Employees joined vs trained")}${panel("s2", "2 \xB7 Monthly training plan vs actual")}${panel("s3", "3 \xB7 Department-wise completion %")}${panel("s4", "4 \xB7 New-joiner training status")}${panel("s5", "5 \xB7 Existing-employee training status")}${panel("s6", "6 \xB7 Category-wise distribution")}${panel("s7", "7 \xB7 Pending & overdue by department")}${panel("s8", "8 \xB7 Learning identified vs implemented")}</div>`;
  const nj = njOf(c.A), joined = D.employees.filter((e) => inFY2(e.doj, c.y));
  const trainedJ = (k) => joined.filter((e) => e.doj.startsWith(k) && (nj.get(e.id) || []).length && nj.get(e.id).every((a) => a.status === "Completed")).length;
  mk("s1", "bar", c.ml, [{ label: "Joined", data: c.ks.map((k) => joined.filter((e) => e.doj.startsWith(k)).length), backgroundColor: C.light }, { label: "Trained (new-joiner training complete)", data: c.ks.map(trainedJ), backgroundColor: C.navy }], { title: "Joined vs trained" });
  planVsActual("s2", c);
  deptCompletion("s3", c);
  const cls = (a) => a.status === "Completed" ? 0 : a.status === "Failed" ? 4 : a.status === "Cancelled" ? -1 : isOverdue(a) ? 3 : ["In Progress", "Assessment Pending"].includes(a.status) ? 1 : 2;
  const stat = (list2) => [0, 1, 2, 3, 4].map((i) => list2.filter((a) => cls(a) === i).length);
  const L = ["Completed", "In progress / assessment", "Pending", "Overdue", "Failed"], COL = [C.green, C.blue, C.light, C.red, C.grey];
  const njA = c.Ap.filter((a) => a.type === "newJoiner"), exA = c.Ap.filter((a) => a.type !== "newJoiner");
  mk("s4", "doughnut", L, [{ data: stat(njA), backgroundColor: COL }], { title: "New joiner status", onClick: (i) => drill(`New joiner \u2013 ${L[i]}`, aCols, njA.filter((a) => cls(a) === i)) });
  mk("s5", "doughnut", L, [{ data: stat(exA), backgroundColor: COL }], { title: "Existing employee status", onClick: (i) => drill(`Existing \u2013 ${L[i]}`, aCols, exA.filter((a) => cls(a) === i)) });
  const cat = groupBy(c.Ap, (a) => a.categoryId || "other"), cids = [...cat.keys()];
  mk("s6", "pie", cids.map((i) => nm("trainingCategories", i) || "Other"), [{ data: cids.map((i) => cat.get(i).length) }], { title: "Category distribution", onClick: (i) => drill(`Category \u2013 ${nm("trainingCategories", cids[i])}`, aCols, cat.get(cids[i])) });
  const dm = groupBy(c.Ap.filter((a) => isOpen(a)), c.dOf), dids = [...dm.keys()].filter(Boolean);
  mk("s7", "bar", dids.map((i) => nm("departments", i)), [{ label: "Pending", data: dids.map((i) => dm.get(i).filter((a) => isPending(a)).length), backgroundColor: C.light }, { label: "Overdue", data: dids.map((i) => dm.get(i).filter((a) => isOverdue(a)).length), backgroundColor: C.red }], { title: "Pending & overdue", opts: { scales: { x: { stacked: true }, y: { stacked: true } } }, onClick: (i) => drill(`${nm("departments", dids[i])} \u2013 open training`, aCols, dm.get(dids[i])) });
  learnVsImpl("s8", c);
}
function learnVsImpl(id, c) {
  const by = groupBy(D.asg.filter((a) => a.defectId), (a) => a.defectId), yr = D.def.filter((d) => inFY2(d.date, c.y) && d.learning);
  const ident = c.ks.map((k) => yr.filter((d) => mkey(d.date) === k).length), impl = c.ks.map((k) => yr.filter((d) => mkey(d.date) === k && defectImplemented(d, by)).length);
  mk(id, "bar", [...c.ml, "Total"], [{ label: "Learnings identified", data: [...ident, sum(ident, (x) => x)], backgroundColor: C.light }, { label: "Learnings implemented", data: [...impl, sum(impl, (x) => x)], backgroundColor: C.navy }], { title: "Learning identified vs implemented", onClick: (i) => drill(i < 12 ? `Defect learnings \u2013 ${c.ml[i]}` : "Defect learnings \u2013 FY total", [{ label: "Date", render: (r) => fmtDate(r.date) }, { label: "Type", render: (r) => esc(r.defectType) }, { label: "Learning", render: (r) => esc(r.learning) }, { label: "Implemented", render: (r) => badge(defectImplemented(r, by) ? "Completed" : "Pending") }], i < 12 ? yr.filter((d) => mkey(d.date) === c.ks[i]) : yr) });
}
var shiftKey = (k, n) => {
  const m0 = Number(k.slice(5, 7)) - 1 + n, yy = Number(k.slice(0, 4)) + Math.floor(m0 / 12);
  return `${yy}-${String((m0 % 12 + 12) % 12 + 1).padStart(2, "0")}`;
};
var monLbl = (k) => `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;
var qtyOf = (d) => d.qty == null || d.qty === "" ? 1 : Number(d.qty) || 0;
var fmt = (n) => Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
var fyRateOf = (rows, y, num, den) => {
  const r = rows.filter((x) => inFY2(x.month, y));
  return r.length ? pct(sum(r, num), sum(r, den)) : null;
};
var level4 = ["L1", "L2", "L3", "L4"];
var rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a})`;
};
function gauge(id, value, max, { label = "Value", colour = C.blue, suffix = "" } = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  charts[id]?.destroy();
  const v = Math.max(0, Number(value) || 0), m = Math.max(Number(max) || 0, v, 1e-4);
  charts[id] = new Chart(el, {
    type: "doughnut",
    data: { labels: [label, "Remaining to target"], datasets: [{ data: [v, Math.max(0, m - v)], backgroundColor: [colour, "#e3eaf3"], borderWidth: 0 }] },
    options: { rotation: -90, circumference: 180, cutout: "68%", maintainAspectRatio: false, plugins: { legend: { display: false } } },
    plugins: [{ id: "gtxt", afterDraw(ch) {
      const a = ch.getDatasetMeta(0).data[0], x = ch.ctx;
      if (!a) return;
      x.save();
      x.textAlign = "center";
      x.fillStyle = "#12263f";
      x.font = "bold 22px sans-serif";
      x.fillText(fmt(v) + suffix, a.x, a.y - 14);
      x.font = "11px sans-serif";
      x.fillStyle = "#6b7a90";
      x.fillText("of " + fmt(Number(max) || 0) + suffix, a.x, a.y + 2);
      x.restore();
    } }]
  });
  exportSheets.push({ title: label, labels: [label, "Target / required"], datasets: [{ label: "Value", data: [v, Number(max) || 0] }] });
}
var gaugeCol = (avail, req) => !req ? C.grey : avail / req >= 0.95 ? C.green : avail / req >= 0.85 ? C.blue : avail / req >= 0.7 ? C.orange : C.red;
var gaugePanel = (id, title, w = "col-6 col-md-3 col-xl-2") => `<div class="${w}"><div class="panel text-center py-2"><div class="small fw-semibold">${esc(title)}</div><div class="chart-box" style="height:105px"><canvas id="${id}"></canvas></div></div></div>`;
var pillNav = (items, cur, attr) => `<ul class="nav nav-pills nav-sm mb-3 no-print">${items.map(([k, l]) => `<li class="nav-item"><a href="#" class="nav-link py-1 ${k === cur ? "active" : ""}" ${attr}="${k}">${l}</a></li>`).join("")}</ul>`;
var dmType = "Customer Defect";
function scorecard(body, c) {
  const yrDef = D.def.filter((d) => inFY2(d.date, c.y)), nj = njOf(c.A), opJoined = D.employees.filter((e) => inFY2(e.doj, c.y) && c.opRe.test(e.category || ""));
  const trainedE = (e) => (nj.get(e.id) || []).length && nj.get(e.id).every((a) => a.status === "Completed");
  body.innerHTML = `<div class="row g-3">
    ${panel("k1", `Training status \u2013 FY ${fyName(c.y)}`, "col-md-6 col-xl-4", 250)}${panel("k2", "Training plan (planned vs actual)", "col-md-6 col-xl-4", 250)}
    <div class="col-xl-4"><div class="row g-3">${panel("k3", "Absenteeism (%)", "col-12", 120)}${panel("k4", "Attrition (%)", "col-12", 120)}</div></div>
    ${panel("k5", "Customer defect trend (total vs man-related)", "col-md-6 col-xl-4", 250)}${panel("k6", "Internal rejection trend (total vs man-related)", "col-md-6 col-xl-4", 250)}
    <div class="col-xl-4"><div class="panel h-100"><div class="d-flex justify-content-between align-items-center mb-2"><h6 class="mb-0">Defect mapping with man (top 5)</h6><div class="btn-group btn-group-sm no-print" id="dmsw">${["Customer Defect", "Internal Rejection"].map((t) => `<button class="btn btn-outline-primary ${t === dmType ? "active" : ""}" data-dm="${t}">${t === "Customer Defect" ? "Customer defect" : "Internal rejection"}</button>`).join("")}</div></div><div id="k8"></div></div></div>
    ${panel("k7", "Learning implementation status", "col-lg-6", 250)}
    <div class="col-lg-6"><div class="panel h-100"><h6>Top 5 recurring defects &amp; areas</h6><div class="row"><div class="col-6" id="k9"></div><div class="col-6" id="k10"></div></div></div></div>
    <div class="col-12"><div class="panel"><h6>Defect learning examples \u2013 <span id="k11t"></span></h6><div class="row g-2" id="k11"></div></div></div></div>`;
  const trainedN = opJoined.filter(trainedE).length;
  mk("k1", "bar", ["Operators joined", "Operators trained"], [{ label: "Count", data: [opJoined.length, trainedN], backgroundColor: [C.blue, C.navy] }], { title: "Operators joined vs trained", opts: { plugins: { legend: { display: false } } }, onClick: (i) => drill(i ? "Operators trained" : "Operators joined", eCols, i ? opJoined.filter(trainedE) : opJoined) });
  planVsActual("k2", c);
  const withAvg = (rows, num, den) => ({ labels: [`${fyName(c.y - 2)} (avg)`, `${fyName(c.y - 1)} (avg)`, ...c.ml, `${fyName(c.y)} (avg)`], data: [fyRateOf(rows, c.y - 2, num, den), fyRateOf(rows, c.y - 1, num, den), ...monthRate(rows, c.ks, num, den), fyRateOf(rows, c.y, num, den)] });
  const isAvg = (_, i, a) => i < 2 || i === a.length - 1;
  for (const [id, rows, num, den, nmx, col] of [["k3", D.abs, "absentManDays", (r) => r.headcount * r.workingDays, "Absenteeism %", C.orange], ["k4", D.attr, "separations", "headcount", "Attrition %", C.blue]]) {
    const w = withAvg(rows, num, den);
    mk(id, "bar", w.labels, [{ label: nmx, data: w.data, backgroundColor: w.data.map((v, i, a) => isAvg(v, i, a) ? C.grey : col) }], { title: nmx, opts: { plugins: { legend: { display: false } }, scales: { x: { ticks: { font: { size: 9 } } } } } });
  }
  const volM = (k) => sum(D.vol.filter((v) => v.month === k), "volume"), hasVol = D.vol.some((v) => inFY2(v.month, c.y) && Number(v.volume) > 0);
  const series = (type, manOnly) => c.ks.map((k) => {
    const q = sum(yrDef.filter((d) => d.defectType === type && mkey(d.date) === k && (!manOnly || d.manRelated)), qtyOf);
    return type === "Internal Rejection" && hasVol ? volM(k) ? Math.round(1e3 * q / volM(k)) / 10 : null : q;
  });
  mk("k5", "line", c.ml, [{ label: "Customer defects", data: series("Customer Defect", false), borderColor: C.navy, backgroundColor: C.navy }, { label: "Man-related defects", data: series("Customer Defect", true), borderColor: C.orange, backgroundColor: C.orange }], { title: "Customer defect trend", opts: { spanGaps: true } });
  mk("k6", "line", c.ml, [{ label: hasVol ? "Internal rejection %" : "Internal rejection (qty)", data: series("Internal Rejection", false), borderColor: C.navy, backgroundColor: C.navy }, { label: hasVol ? "Man-related %" : "Man-related (qty)", data: series("Internal Rejection", true), borderColor: C.orange, backgroundColor: C.orange }], { title: "Internal rejection trend", opts: { spanGaps: true } });
  const elapsed = Math.max(1, c.ks.filter((k) => k <= today().slice(0, 7)).length), mapRows = (type) => {
    const by = /* @__PURE__ */ new Map();
    let unmapped = 0;
    yrDef.filter((d) => d.manRelated && d.defectType === type).forEach((d) => {
      if (!(d.employeeIds || []).length) {
        unmapped += qtyOf(d);
        return;
      }
      d.employeeIds.forEach((id) => {
        const o = by.get(id) || { id, qty: 0, areas: /* @__PURE__ */ new Map() };
        o.qty += qtyOf(d);
        const a = d.process || nm("departments", d.departmentId) || "\u2013";
        o.areas.set(a, (o.areas.get(a) || 0) + qtyOf(d));
        by.set(id, o);
      });
    });
    const rows = [...by.values()].sort((a, b) => b.qty - a.qty).slice(0, 5).map((o) => {
      const e = c.empById.get(o.id);
      return { name: e ? `${e.name} (${e.code})` : o.id, area: [...o.areas.entries()].sort((a, b) => b[1] - a[1])[0][0], avg: Math.round(10 * o.qty / elapsed) / 10, total: o.qty };
    });
    return { rows, unmapped };
  };
  const dmAll = { "Customer Defect": mapRows("Customer Defect"), "Internal Rejection": mapRows("Internal Rejection") };
  for (const [t, v] of Object.entries(dmAll)) exportSheets.push({ title: `Defect mapping \u2013 ${t}`, labels: v.rows.map((r) => `${r.name} / ${r.area}`), datasets: [{ label: "Monthly avg", data: v.rows.map((r) => r.avg) }, { label: "Total till date", data: v.rows.map((r) => r.total) }] });
  const drawMap = () => {
    const v = dmAll[dmType];
    $("#k8").innerHTML = v.rows.length ? `<table class="table table-sm table-bordered align-middle mb-1 text-center"><thead style="background:#d36bd3;color:#fff"><tr><th rowspan="2" class="align-middle">Name of person</th><th rowspan="2" class="align-middle">Area</th><th colspan="2">Defect data</th></tr><tr style="background:#e9a6e9"><th>Monthly avg</th><th>Total till date</th></tr></thead><tbody>${v.rows.map((r) => `<tr style="background:#5bb8f0"><td>${esc(r.name)}</td><td>${esc(r.area)}</td><td>${r.avg}</td><td>${r.total}</td></tr>`).join("")}</tbody></table>` : '<div class="text-muted small">No man-related defects with employee codes recorded. Tick \u201CMan-related defect\u201D and list the employee codes in the Defect Learning register.</div>';
    if (v.unmapped) $("#k8").insertAdjacentHTML("beforeend", `<div class="small text-muted">${v.unmapped} man-related defect(s) have no employee code and are not mapped.</div>`);
  };
  drawMap();
  $("#dmsw").onclick = (e) => {
    const b = e.target.closest("[data-dm]");
    if (!b) return;
    dmType = b.dataset.dm;
    $("#dmsw").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    drawMap();
  };
  learnVsImpl("k7", c);
  const top = (arr, f, n = 5) => [...groupBy(arr, f).entries()].filter(([k]) => k).sort((a, b) => b[1].length - a[1].length).slice(0, n);
  const olist = (rows, name) => rows.length ? `<ol class="mb-0 ps-3 small">${rows.map(([k, v]) => `<li>${esc(name(k))} <span class="badge text-bg-secondary">${v.length}</span></li>`).join("")}</ol>` : '<span class="text-muted small">No data</span>';
  $("#k9").innerHTML = '<b class="small">Recurring defects</b>' + olist(top(yrDef, (d) => (d.description || "").toLowerCase().trim().slice(0, 50)), (k) => k);
  $("#k10").innerHTML = '<b class="small">Areas</b>' + olist(top(yrDef, (d) => d.process || nm("departments", d.departmentId)), (k) => k);
  const [py, pm] = today().split("-").map(Number), prev = pm === 1 ? `${py - 1}-12` : `${py}-${String(pm - 1).padStart(2, "0")}`;
  const lm = c.m !== "ALL" ? c.ks.find((k) => Number(k.slice(5)) === Number(c.m)) : c.ks.includes(prev) ? prev : c.ks.filter((k) => k <= prev).pop() || c.ks[11];
  $("#k11t").textContent = `${monLbl(lm)}${c.m === "ALL" && lm === prev ? " (last month)" : ""}`;
  const byD = groupBy(D.asg.filter((a) => a.defectId), (a) => a.defectId), ex = D.def.filter((d) => mkey(d.date) === lm && (d.learning || d.photo?.url)).slice(0, 6);
  $("#k11").innerHTML = ex.length ? ex.map((r) => `<div class="col-md-4"><div class="border rounded p-2 h-100">${r.photo?.url ? `<img src="${esc(r.photo.url)}" alt="Defect photograph" class="rounded mb-2" style="width:100%;height:150px;object-fit:cover">` : ""}<div class="small text-muted">${fmtDate(r.date)} \xB7 ${esc(nm("departments", r.departmentId))} \xB7 ${esc(r.process || "")} \xB7 ${esc(r.defectType)}</div><b>${esc((r.description || "").slice(0, 90))}</b>${r.learning ? `<div class="small mt-1"><i class="bi bi-lightbulb"></i> ${esc(r.learning.slice(0, 140))}</div>` : ""}<div class="mt-1">${r.learning ? badge(defectImplemented(r, byD) ? "Completed" : "Pending") : ""}</div></div></div>`).join("") : '<div class="text-muted small">No defect learning recorded for this month.</div>';
}
var mpTab = "mon";
function manpower(body, c) {
  const rowsY = D.mp.filter((r) => inFY2(r.month, c.y)), months = [...new Set(rowsY.map((r) => r.month))].sort();
  const cur = c.m !== "ALL" ? c.ks.find((k) => Number(k.slice(5)) === Number(c.m)) : months[months.length - 1], R = D.mp.filter((r) => r.month === cur);
  const sw = isSuper() ? `<div class="btn-group btn-group-sm no-print me-2" id="psw"><button class="btn btn-outline-dark ${!activePlant() ? "active" : ""}" data-p="ALL">All stations</button>${ref.plants.filter((p) => p.active !== false).map((p) => `<button class="btn btn-outline-dark ${activePlant() === p.id ? "active" : ""}" data-p="${p.id}">${esc(p.name)}</button>`).join("")}</div>` : "";
  body.innerHTML = `<div class="d-flex flex-wrap align-items-center mb-2">${sw}${pillNav([["mon", "Monitoring dashboard"], ["wf", "Workforce analytics"], ["fc", "Forecasting & hiring alert"]], mpTab, "data-mp")}<span class="small text-muted ms-auto">Snapshot month: <b>${cur ? monLbl(cur) : "no data"}</b> \xB7 inputs are maintained under Manpower Planning</span></div><div id="mpb"></div>`;
  body.firstElementChild.onclick = (e) => {
    const t = e.target.closest("[data-mp]");
    if (t) {
      e.preventDefault();
      mpTab = t.dataset.mp;
      draw();
      return;
    }
    const p = e.target.closest("[data-p]");
    if (p) {
      const s = document.getElementById("plant-sel");
      if (s) {
        s.value = p.dataset.p;
        s.dispatchEvent(new Event("change"));
      }
    }
  };
  const box = $("#mpb", body);
  if (!D.mp.length && !D.abs.length && !D.attr.length) {
    box.innerHTML = '<div class="alert alert-info">No manpower data yet. Enter requirement/availability, absenteeism, attrition and production volume under <b>Manpower Planning</b>.</div>';
    return;
  }
  ({ mon: () => mpMonitor(box, c, { rowsY, cur, R }), wf: () => mpWorkforce(box, c, { rowsY, cur, R }), fc: () => mpForecast(box, c, { cur }) })[mpTab]();
}
function mpMonitor(box, c, { rowsY, cur, R }) {
  const req = sum(R, "required"), av = sum(R, "available"), bReq = sum(R, "bufferRequired"), bAv = sum(R, "bufferAvailable"), pm = sum(R, "permanent"), tm = sum(R, "temporary");
  const avgFY = (yy, f) => {
    const r = D.mp.filter((x) => inFY2(x.month, yy)), ms = new Set(r.map((x) => x.month));
    return ms.size ? sum(r, f) / ms.size : null;
  };
  const fys = [c.y - 2, c.y - 1, c.y], monthlySum = (f, ks = c.ks) => ks.map((k) => {
    const r = rowsY.filter((x) => x.month === k);
    return r.length ? sum(r, f) : null;
  });
  box.innerHTML = `<div class="row g-3 mb-3">${kpi("", sum(R, "stations") || "\u2013", "Total stations", "grey", "col-6 col-md-2")}${kpi("", req, "Operators required", "", "col-6 col-md-2")}${kpi("", av, "Operators available", av >= req ? "good" : "bad", "col-6 col-md-2")}${kpi("", bReq, "Buffer manpower required", "", "col-6 col-md-2")}${kpi("", bAv, "Buffer manpower available", bAv >= bReq ? "good" : "warn", "col-6 col-md-2")}${kpi("", pm + tm ? `${pct(pm, pm + tm)}% : ${pct(tm, pm + tm)}%` : "\u2013", "Permanent : temporary", "grey", "col-6 col-md-2")}</div>
    <div class="row g-3 mb-3">${gaugePanel("g1", "Operators availability %", "col-6 col-md-3 col-xl-2")}${gaugePanel("g2", "Buffer availability", "col-6 col-md-3 col-xl-2")}${level4.map((l, i) => gaugePanel("gl" + i, `${opLevelLabel(l)} operators (available / required)`)).join("")}</div>
    <div class="row g-3">${panel("m3", "Ratio \u2013 permanent : temporary", "col-md-6 col-xl-3", 230)}${panel("m4", "Volume growth (units per FY)", "col-md-6 col-xl-3", 230)}${panel("m1", "Manpower availability trend \u2013 FY comparison", "col-md-6 col-xl-6", 230)}
      ${panel("m5", "Manpower availability trend \u2013 monthly (required vs available)", "col-md-6 col-xl-6", 250)}${panel("m6", "Buffer manpower availability \u2013 FY comparison (% of required operators)", "col-md-6 col-xl-6", 250)}
      ${panel("m7", "Attrition rate trend (%) \u2013 FY comparison", "col-md-6 col-xl-6", 250)}${panel("m8", "Absenteeism rate trend (%) \u2013 FY comparison", "col-md-6 col-xl-6", 250)}${panel("m2", "Buffer manpower availability \u2013 monthly", "col-md-6 col-xl-6", 250)}
      <div class="col-xl-6"><div class="panel h-100"><h6>Insights</h6><ul class="mb-0" id="m10"></ul></div></div><div class="col-12"><div class="panel"><h6>Actions planned for manpower shortage</h6><div id="m9"></div></div></div></div>`;
  gauge("g1", pct(av, req), 100, { label: "Operators availability %", colour: gaugeCol(av, req), suffix: "%" });
  gauge("g2", bAv, bReq || bAv, { label: "Buffer availability", colour: gaugeCol(bAv, bReq) });
  level4.forEach((l, i) => {
    const r = R.filter((x) => x.level === l);
    gauge("gl" + i, sum(r, "available"), sum(r, "required") || sum(r, "available"), { label: `${opLevelLabel(l)} operators`, colour: gaugeCol(sum(r, "available"), sum(r, "required")) });
  });
  mk("m3", "doughnut", ["Permanent", "Temporary / contract"], [{ data: [pm, tm], backgroundColor: [C.navy, C.blue] }], { title: "Permanent vs temporary" });
  const vol = fys.map((y) => {
    const r = D.vol.filter((v) => inFY2(v.month, y));
    return r.length ? sum(r, "volume") : null;
  });
  mk("m4", "bar", fys.map((y) => "FY " + fyName(y)), [{ label: "Production volume", data: vol, backgroundColor: C.blue }], { title: "Volume growth", opts: { plugins: { legend: { display: false } } } });
  const rq = fys.map((y) => avgFY(y, "required")), avl = fys.map((y) => avgFY(y, "available"));
  mk("m1", "bar", fys.map((y) => "FY " + fyName(y)), [{ label: "Operators required (avg/month)", data: rq, backgroundColor: C.light }, { label: "Operators available (avg/month)", data: avl, backgroundColor: C.navy }, { type: "line", label: "Availability %", data: rq.map((r, i) => r && avl[i] != null ? pct(avl[i], r) : null), borderColor: C.orange, backgroundColor: C.orange, yAxisID: "y1" }], { title: "Availability by FY", opts: { scales: { y1: { position: "right", min: 0, max: 120, grid: { drawOnChartArea: false }, title: { display: true, text: "%" } } } } });
  mk("m5", "bar", c.ml, [{ label: "Required", data: monthlySum("required"), backgroundColor: C.light }, { label: "Available", data: monthlySum("available"), backgroundColor: C.navy }], { title: "Monthly availability", onClick: (i) => drill(`${c.ml[i]} \u2013 requirement vs availability`, [{ label: "Plant", render: (r) => esc(plantName(r.plantId)) }, { label: "Level", render: (r) => esc(r.level) }, { label: "Required", render: (r) => r.required }, { label: "Available", render: (r) => r.available }], D.mp.filter((r) => r.month === c.ks[i])) });
  const bpr = fys.map((y) => {
    const r = avgFY(y, "required");
    return r ? [pct(avgFY(y, "bufferRequired") || 0, r), pct(avgFY(y, "bufferAvailable") || 0, r)] : [null, null];
  });
  mk("m6", "bar", fys.map((y) => "FY " + fyName(y)), [{ label: "Buffer required %", data: bpr.map((x) => x[0]), backgroundColor: C.light }, { label: "Buffer available %", data: bpr.map((x) => x[1]), backgroundColor: C.navy }], { title: "Buffer % by FY" });
  const ov = (rows, num, den) => fys.map((y, i) => ({ label: "FY " + fyName(y), data: monthRate(rows, fyKeys(y), num, den), borderColor: [C.light, C.navy, C.orange][i], backgroundColor: rgba([C.light, C.navy, C.orange][i], 0.25), fill: true }));
  mk("m7", "line", c.ml, ov(D.attr, "separations", "headcount"), { title: "Attrition by FY", opts: { spanGaps: true } });
  mk("m8", "line", c.ml, ov(D.abs, "absentManDays", (r) => r.headcount * r.workingDays), { title: "Absenteeism by FY", opts: { spanGaps: true } });
  mk("m2", "line", c.ml, [{ label: "Buffer required", data: monthlySum("bufferRequired"), borderColor: C.light, backgroundColor: rgba(C.light, 0.4), fill: true }, { label: "Buffer available", data: monthlySum("bufferAvailable"), borderColor: C.navy, backgroundColor: rgba(C.navy, 0.35), fill: true }], { title: "Buffer monthly", opts: { spanGaps: true } });
  const ins = [], peak = (rows, num, den) => {
    const v = monthRate(rows, c.ks, num, den);
    const m = Math.max(...v.map((x) => x == null ? -1 : x));
    return m > 0 ? { v: m, lbl: c.ml[v.indexOf(m)] } : null;
  };
  if (req) ins.push(av < req ? `Operators availability is ${pct(av, req)}% in ${monLbl(cur)} \u2013 ${req - av} operator(s) short of the requirement.` : `Operators availability meets the requirement in ${monLbl(cur)} (${av} of ${req}).`);
  if (bReq) ins.push(bAv < bReq ? `Buffer manpower is less than required (${bAv} available vs ${bReq} required).` : `Buffer manpower meets the requirement (${bAv} available vs ${bReq} required).`);
  const pa = peak(D.attr, "separations", "headcount"), pb = peak(D.abs, "absentManDays", (r) => r.headcount * r.workingDays);
  if (pa) ins.push(`Highest attrition in FY ${fyName(c.y)} was ${pa.v}% in ${pa.lbl}.`);
  if (pb) ins.push(`Highest absenteeism in FY ${fyName(c.y)} was ${pb.v}% in ${pb.lbl}.`);
  const lvShort = level4.map((l) => {
    const r = R.filter((x) => x.level === l);
    return [l, sum(r, "required") - sum(r, "available")];
  }).filter((x) => x[1] > 0);
  if (lvShort.length) ins.push(`Skill-level shortage: ${lvShort.map((x) => `${opLevelLabel(x[0])} (\u2212${x[1]})`).join(", ")}.`);
  $("#m10").innerHTML = ins.length ? ins.map((t) => `<li>${esc(t)}</li>`).join("") : '<li class="text-muted">Not enough data for insights yet.</li>';
  const acts = rowsY.filter((r) => r.actionPlanned && (c.m === "ALL" || r.month === cur)).sort((a, b) => b.month.localeCompare(a.month));
  $("#m9").innerHTML = acts.length ? `<table class="table table-sm"><thead><tr>${isSuper() ? "<th>Plant</th>" : ""}<th>Month</th><th>Level</th><th>Shortage</th><th>Action planned</th><th>Owner</th><th>Target</th><th>Status</th></tr></thead><tbody>${acts.map((r) => `<tr>${isSuper() ? `<td>${esc(plantName(r.plantId))}</td>` : ""}<td>${monLbl(r.month)}</td><td>${esc(r.level)}</td><td>${Math.max(0, (r.required || 0) - (r.available || 0))}</td><td>${esc(r.actionPlanned)}</td><td>${esc(r.actionOwner || "")}</td><td>${fmtDate(r.actionTarget)}</td><td>${badge(r.actionStatus === "Closed" ? "Completed" : r.actionStatus)}</td></tr>`).join("")}</tbody></table>` : '<span class="text-muted small">No actions recorded for this period.</span>';
}
function mpWorkforce(box, c, { cur, R }) {
  const A = D.abs.filter((r) => inFY2(r.month, c.y, c.m)), den = (f) => sum(A, (r) => (Number(r[f]) || 0) * r.workingDays);
  const att = (absent, denom) => denom ? [Math.round(1e3 * (1 - absent / denom)) / 10, Math.round(1e3 * absent / denom) / 10] : null;
  const perm = att(sum(A, "absentPermanent"), den("headcountPermanent")), con = att(sum(A, "absentContract"), den("headcountContract")), all = att(sum(A, "absentManDays"), sum(A, (r) => r.headcount * r.workingDays));
  const nodata = '<div class="text-muted small text-center pt-5">Enter the permanent / contractual split under Manpower Planning \u2192 Absenteeism</div>';
  box.innerHTML = `<div class="small text-muted mb-2">Attendance rate covers ${c.m === "ALL" ? "FY " + fyName(c.y) : monLbl(c.ks.find((k) => Number(k.slice(5)) === Number(c.m)))}. Employee ratio and area-wise ratio are read live from the employee master.</div>
    <div class="row g-3">${["at0", "at1", "at2"].map((id, i) => `<div class="col-6 col-md-3"><div class="panel"><h6>Attendance rate \u2013 ${["overall", "permanent", "contractual"][i]}</h6><div class="chart-box" style="height:200px">${[all, perm, con][i] ? `<canvas id="${id}"></canvas>` : nodata}</div></div></div>`).join("")}
      ${panel("at3", "Employee ratio (permanent : contractual)", "col-6 col-md-3", 232)}${panel("wf1", "Area-wise employee ratio", "col-md-6", 300)}${panel("wf2", `Skill matrix \u2013 required vs actual (${cur ? monLbl(cur) : "no data"})`, "col-md-6", 300)}
      ${panel("wf3", "Buffer manpower", "col-md-4", 260)}${panel("wf4", "Buffer manpower skill matrix \u2013 required vs actual", "col-md-8", 260)}</div>`;
  [[all, "at0"], [perm, "at1"], [con, "at2"]].forEach(([v, id]) => v && mk(id, "doughnut", ["Present", "Absent"], [{ data: v, backgroundColor: [C.navy, C.green] }], { title: "Attendance " + id }));
  const isPerm = (e) => e.empType === "Permanent", pc = c.act.filter(isPerm).length;
  mk("at3", "doughnut", ["Permanent", "Contractual"], [{ data: [pc, c.act.length - pc], backgroundColor: [C.navy, C.green] }], { title: "Employee ratio" });
  const bd = groupBy(c.act, (e) => e.departmentId || ""), ids = [...bd.keys()].filter(Boolean);
  mk("wf1", "bar", ids.map((i) => nm("departments", i)), [{ label: "Permanent", data: ids.map((i) => bd.get(i).filter(isPerm).length), backgroundColor: C.navy }, { label: "Contractual", data: ids.map((i) => bd.get(i).filter((e) => !isPerm(e)).length), backgroundColor: C.green }], { title: "Area-wise ratio", onClick: (i) => drill(`${nm("departments", ids[i])} \u2013 employees`, eCols, bd.get(ids[i])) });
  const lv = (f) => level4.map((l) => sum(R.filter((x) => x.level === l), f));
  mk("wf2", "bar", level4.map(opLevelLabel), [{ label: "Required", data: lv("required"), backgroundColor: C.navy }, { label: "Actual", data: lv("available"), backgroundColor: C.green }], { title: "Skill matrix by level" });
  const bR = sum(R, "bufferRequired"), bA = sum(R, "bufferAvailable");
  mk("wf3", "doughnut", ["Available", "Shortfall"], [{ data: [Math.min(bA, bR || bA), Math.max(0, bR - bA)], backgroundColor: [C.navy, C.green] }], { title: "Buffer manpower" });
  mk("wf4", "bar", level4.map(opLevelLabel), [{ label: "Required", data: lv("bufferRequired"), backgroundColor: C.navy }, { label: "Actual", data: lv("bufferAvailable"), backgroundColor: C.green }], { title: "Buffer skill matrix" });
}
function mpForecast(box, c, { cur }) {
  const H2 = 6, nowK = today().slice(0, 7), past = Array.from({ length: 12 }, (_, i) => shiftKey(nowK, i - 11)), fut = Array.from({ length: H2 }, (_, i) => shiftKey(nowK, i + 1)), lead = Number(general().hiringLeadMonths) || 2;
  const attr = monthRate(D.attr, past, "separations", "headcount"), absn = monthRate(D.abs, past, "absentManDays", (r) => r.headcount * r.workingDays);
  const fAttr = linearForecast(attr, H2, { max: 100 }), fAbs = linearForecast(absn, H2, { max: 100 });
  const lbls = [...past, ...fut].map(monLbl);
  const pair = (actual, fc) => [{ label: "Actual", data: [...actual, ...Array(H2).fill(null)], borderColor: C.navy, backgroundColor: C.navy }, { label: "Forecast (trend)", data: [...Array(actual.length - 1).fill(null), actual[actual.length - 1] ?? null, ...fc || []], borderColor: C.orange, backgroundColor: C.orange, borderDash: [6, 4] }];
  const mpAt = (k) => D.mp.filter((r) => r.month === k), reqAt = (k) => sum(mpAt(k), "required");
  const latest = [...past].reverse().find((k) => reqAt(k) > 0 && sum(D.vol.filter((v) => v.month === k), "volume") > 0), lastMp = [...past].reverse().find((k) => reqAt(k) > 0);
  const volPast = past.map((k) => {
    const r = D.vol.filter((v) => v.month === k);
    return r.length ? sum(r, "volume") : null;
  }), volTrend = linearForecast(volPast, H2);
  const planned = fut.map((k) => {
    const r = D.vol.filter((v) => v.month === k && Number(v.plannedVolume) > 0);
    return r.length ? sum(r, "plannedVolume") : null;
  }), volFut = fut.map((k, i) => planned[i] ?? volTrend?.[i] ?? null);
  const extra = (() => {
    let acc = 0;
    return fut.map((k) => {
      acc += sum(D.vol.filter((v) => v.month === k), "modelExtraOperators");
      return acc;
    });
  })();
  const opsPerUnit = latest ? reqAt(latest) / sum(D.vol.filter((v) => v.month === latest), "volume") : null, bufRatio = lastMp && reqAt(lastMp) ? sum(mpAt(lastMp), "bufferRequired") / reqAt(lastMp) : 0;
  const attrM = fut.map((k, i) => fAttr?.[i] ?? attr.filter((x) => x != null).slice(-3).reduce((a, b) => a + b, 0) / (attr.filter((x) => x != null).slice(-3).length || 1));
  const canPlan = opsPerUnit != null && volFut.every((v) => v != null) && lastMp;
  const projReq = canPlan ? volFut.map((v, i) => Math.round((opsPerUnit * v + extra[i]) * 10) / 10) : [], projBuf = projReq.map((r) => Math.round(r * bufRatio * 10) / 10);
  const plan = canPlan ? hiringPlan({ available: sum(mpAt(lastMp), "available"), bufferAvailable: sum(mpAt(lastMp), "bufferAvailable") }, fut.map((k, i) => ({ required: projReq[i], bufferRequired: projBuf[i], attritionPct: attrM[i] })), lead) : [];
  const first = plan.find((p) => p.shortfall > 0), maxShort = plan.length ? Math.max(...plan.map((p) => p.shortfall)) : 0;
  const bufPast = past.map((k) => mpAt(k).length ? sum(mpAt(k), "bufferRequired") : null);
  const insights = [];
  if (fAttr) insights.push(`Attrition is projected at about ${fmt(fAttr.reduce((a, b) => a + b, 0) / H2)}% per month over the next ${H2} months (last 3 months with data: ${fmt(attr.filter((x) => x != null).slice(-3).reduce((a, b) => a + b, 0) / Math.max(1, attr.filter((x) => x != null).slice(-3).length))}%).`);
  if (fAbs) insights.push(`Absenteeism is projected at about ${fmt(fAbs.reduce((a, b) => a + b, 0) / H2)}% per month.`);
  if (canPlan) insights.push(`Buffer manpower required is projected to reach ${projBuf[H2 - 1]} by ${monLbl(fut[H2 - 1])} (currently ${fmt(sum(mpAt(lastMp), "bufferRequired"))}).`);
  const nm0 = D.vol.filter((v) => fut.includes(v.month) && v.newModelSchedule);
  nm0.forEach((v) => insights.push(`Customer new model: ${v.newModelSchedule} (${monLbl(v.month)}${v.modelExtraOperators ? `, +${v.modelExtraOperators} operators` : ""}).`));
  box.innerHTML = `<div class="alert alert-secondary py-2 small">Forecasts are a transparent least-squares trend over the last 12 months of recorded data (months without records are skipped; at least 3 recorded months are needed). Hiring alert = volume-driven requirement (operators per unit from the latest month with both requirement and volume) + new-model operators + buffer, against the workforce left after projected attrition. Recruitment lead time: <b>${lead} month(s)</b> (Master \u2192 System rules).</div>
    ${!canPlan ? '<div class="alert alert-info">Hiring alert needs: a manpower requirement row and production volume for the same recent month, and projected volume \u2014 enter \u201CPlanned / customer-projected volume\u201D for upcoming months under Manpower Planning \u2192 Production Volume (otherwise the volume trend is used, which needs at least 3 months of volume).</div>' : first ? `<div class="alert alert-danger"><i class="bi bi-exclamation-triangle"></i> <b>New manpower hiring alert:</b> shortfall of up to <b>${maxShort}</b> operator(s) (incl. buffer). First shortfall in <b>${monLbl(fut[first.index])}</b> (${first.shortfall}) \u2013 start recruitment by <b>${first.recruitByIndex < 0 ? "now (lead time already exceeded)" : monLbl(fut[first.recruitByIndex])}</b>.</div>` : '<div class="alert alert-success"><i class="bi bi-check-circle"></i> No manpower shortfall projected for the next ' + H2 + " months.</div>"}
    <div class="row g-3">${panel("f1", "Forecast \u2013 attrition rate (%)", "col-md-6 col-xl-4", 250)}${panel("f2", "Forecast \u2013 absenteeism rate (%)", "col-md-6 col-xl-4", 250)}${panel("f3", "Forecast \u2013 buffer manpower required", "col-md-6 col-xl-4", 250)}
      ${panel("f4", "Customer volume (actual, planned / trend)", "col-md-6", 250)}<div class="col-md-6"><div class="panel h-100"><h6>Insights</h6><ul id="f5" class="mb-0"></ul></div></div>
      <div class="col-12"><div class="panel"><h6>New manpower hiring alert \u2013 month by month</h6><div id="f6"></div></div></div></div>`;
  mk("f1", "line", lbls, pair(attr, fAttr), { title: "Forecast attrition", opts: { spanGaps: true } });
  mk("f2", "line", lbls, pair(absn, fAbs), { title: "Forecast absenteeism", opts: { spanGaps: true } });
  mk("f3", "line", lbls, pair(bufPast, canPlan ? projBuf : null), { title: "Forecast buffer required", opts: { spanGaps: true } });
  mk("f4", "bar", lbls, [{ label: "Actual volume", data: [...volPast, ...Array(H2).fill(null)], backgroundColor: C.navy }, { label: planned.some((x) => x != null) ? "Planned / trend" : "Trend", data: [...Array(12).fill(null), ...volFut], backgroundColor: C.light }], { title: "Customer volume" });
  $("#f5").innerHTML = insights.length ? insights.map((t) => `<li>${esc(t)}</li>`).join("") : '<li class="text-muted">Not enough history yet \u2013 forecasts appear once at least 3 months of attrition / absenteeism are recorded.</li>';
  $("#f6").innerHTML = plan.length ? `<table class="table table-sm text-center align-middle"><thead><tr><th class="text-start">Month</th><th>Volume (units)</th><th>Operators required</th><th>Buffer needed</th><th>Projected attrition %/month</th><th>Projected workforce</th><th>Shortfall to recruit</th><th>Start recruitment by</th></tr></thead><tbody>${plan.map((p, i) => `<tr class="${p.shortfall ? "table-danger" : ""}"><td class="text-start">${monLbl(fut[i])}</td><td>${Math.round(volFut[i]).toLocaleString()}${planned[i] != null ? "" : ' <small class="text-muted">(trend)</small>'}</td><td>${projReq[i]}</td><td>${projBuf[i]}</td><td>${fmt(attrM[i])}</td><td>${p.projectedWorkforce}</td><td><b>${p.shortfall}</b></td><td>${p.shortfall ? p.recruitByIndex < 0 ? "Immediately" : monLbl(fut[p.recruitByIndex]) : "\u2013"}</td></tr>`).join("")}</tbody></table>` : '<span class="text-muted small">Not available \u2013 see the note above.</span>';
  if (plan.length) exportSheets.push({ title: "Hiring alert", labels: fut.map(monLbl), datasets: [{ label: "Operators required", data: projReq }, { label: "Buffer needed", data: projBuf }, { label: "Projected workforce", data: plan.map((p) => p.projectedWorkforce) }, { label: "Shortfall", data: plan.map((p) => p.shortfall) }] });
}
function excel() {
  const sheets = {}, c = ctx();
  sheets["Scope"] = [["DOJO 2.0 dashboard"], ["Plant", activePlant() ? plantName(activePlant()) : "All plants"], ["Year", c.y], ["Month", c.m], ["Tab", tab], ["Generated", (/* @__PURE__ */ new Date()).toISOString()]];
  const kp = [...root.querySelectorAll(".kpi")].map((k) => [k.querySelector(".l").textContent, k.querySelector(".v").textContent]);
  if (kp.length) sheets["KPIs"] = [["KPI", "Value"], ...kp];
  exportSheets.forEach((s, i) => {
    sheets[`${i + 1}_${s.title}`.replace(/[\\/?*[\]:]/g, "").slice(0, 31)] = [["", ...s.datasets.map((d) => d.label)], ...s.labels.map((l, j) => [l, ...s.datasets.map((d) => d.data[j] ?? "")])];
  });
  workbook(`DOJO_${tab}_FY${fyName(c.y)}`, sheets);
}
function pdf() {
  const { jsPDF } = window.jspdf, d = new jsPDF({ unit: "pt", format: "a4" }), c = ctx();
  let y = 40;
  d.setFontSize(15);
  d.setTextColor(11, 60, 111);
  d.text("DOJO 2.0 \u2013 " + { overview: "Corporate Overview", status: "Training Status", scorecard: "Effectiveness Scorecard", manpower: "Manpower Planning" }[tab], 40, y);
  y += 16;
  d.setFontSize(9);
  d.setTextColor(90);
  d.text($("#scope", root).textContent, 40, y);
  y += 12;
  const kp = [...root.querySelectorAll(".kpi")].map((k) => [k.querySelector(".l").textContent, k.querySelector(".v").textContent]);
  if (kp.length) {
    d.autoTable({ head: [["KPI", "Value"]], body: kp, startY: y + 6, styles: { fontSize: 8 }, headStyles: { fillColor: [11, 60, 111] }, tableWidth: 300 });
    y = d.lastAutoTable.finalY + 14;
  }
  root.querySelectorAll("canvas").forEach((cv) => {
    const h = 170, w = 250;
    if (y + h > 800) {
      d.addPage();
      y = 40;
    }
    const col = y === 40 || d.__col == null ? 0 : d.__col;
    try {
      d.addImage(cv.toDataURL("image/png", 1), "PNG", 40 + (d.__col ? 270 : 0), y, w, h);
    } catch {
    }
    if (d.__col) {
      d.__col = 0;
      y += h + 12;
    } else d.__col = 1;
  });
  d.save(`DOJO_${tab}_FY${fyName(c.y)}.pdf`);
}

// ../../js/lib/skillcard.js
var skillcard_exports = {};
__export(skillcard_exports, {
  ball: () => ball,
  buildCard: () => buildCard,
  cardHtml: () => cardHtml,
  cardPdf: () => cardPdf,
  loadCard: () => loadCard,
  mountCard: () => mountCard,
  openSkillCard: () => openSkillCard,
  printCard: () => printCard
});
function buildCard(emp, { skills = [], comp = [], asg = [], certs = [] }) {
  const cells = skillCells([{ ...emp, status: "Active" }], skills, comp), t = today();
  const rows = cells.map((c) => {
    const next = c.rec?.assessedDate ? addDays(c.rec.assessedDate, 30 * (c.skill.reassessMonths || 12)) : "";
    return { skillId: c.skill.id, skill: c.skill.name, required: c.required, actual: c.actual, gap: c.gap, assessed: c.rec?.assessedDate || "", by: c.rec?.assessedByName || "", next, due: !!next && next < t, status: c.gap > 0 ? "Gap" : c.actual > c.required ? "Above" : "Met" };
  }).sort((a, b) => b.gap - a.gap || a.skill.localeCompare(b.skill));
  const reqTotal = rows.reduce((s, r) => s + r.required, 0), got = rows.reduce((s, r) => s + Math.min(r.actual, r.required), 0);
  const met = rows.filter((r) => r.gap === 0).length;
  const done = asg.filter((a) => a.status === "Completed" && a.type !== "learning").sort((a, b) => (b.completedDate || "").localeCompare(a.completedDate || ""));
  const open = asg.filter((a) => OPEN.includes(a.status) && a.type !== "learning").sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""));
  return {
    rows,
    done,
    open,
    certs: certs.filter((c) => c.status === "Issued").sort((a, b) => (b.completedDate || "").localeCompare(a.completedDate || "")),
    summary: { mapped: rows.length, met, gaps: rows.length - met, index: reqTotal ? pct(got, reqTotal) : 0, multi: rows.filter((r) => r.actual >= r.required && r.actual > 0).length >= 2, overdue: open.filter((a) => a.dueDate && a.dueDate < t).length }
  };
}
var maxLevel = () => Math.max(...competencyScale().map((l) => Number(l.level)), 1);
function ball(level, max = maxLevel(), size = 20, colour = "#0b3c6f") {
  const f = Math.max(0, Math.min(1, Number(level) / max)), r = 9, c = 11;
  let fill = "";
  if (f >= 1) fill = `<circle cx="${c}" cy="${c}" r="${r}" fill="${colour}"/>`;
  else if (f > 0) {
    const a = 2 * Math.PI * f, x = c + r * Math.sin(a), y = c - r * Math.cos(a);
    fill = `<path d="M${c} ${c} L${c} ${c - r} A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z" fill="${colour}"/>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 22 22" role="img" aria-label="Level ${level} of ${max}"><circle cx="${c}" cy="${c}" r="${r}" fill="#fff" stroke="${colour}" stroke-width="1.4"/>${fill}</svg>`;
}
function cardHtml(emp, card, { forPrint = false } = {}) {
  const sc = competencyScale(), max = maxLevel(), S2 = card.summary;
  const idx = S2.index >= 80 ? "success" : S2.index >= 50 ? "warning" : "danger";
  const head = (k, v) => `<div class="col-6 col-md-3"><div class="text-muted" style="font-size:.7rem;text-transform:uppercase">${k}</div><div class="fw-semibold">${v || "\u2013"}</div></div>`;
  return `<div class="skill-card border rounded p-3 bg-white">
    <div class="d-flex align-items-center border-bottom pb-2 mb-2"><div class="me-3">${emp.photo?.url ? `<img src="${esc(emp.photo.url)}" style="width:72px;height:84px;object-fit:cover" class="border">` : '<div class="border d-flex align-items-center justify-content-center text-muted" style="width:72px;height:84px"><i class="bi bi-person fs-1"></i></div>'}</div>
      <div class="flex-grow-1"><div class="text-uppercase fw-bold" style="color:#0b3c6f;letter-spacing:.5px">DOJO 2.0 \xB7 Employee Skill Card</div><h4 class="mb-0">${esc(emp.name)} <small class="text-muted">${esc(emp.code)}</small></h4><div class="text-muted small">${esc(plantName(emp.plantId))}</div></div>
      <div class="text-end"><div class="display-6 fw-bold text-${idx}">${S2.index}%</div><div class="small text-muted">Competency index</div></div></div>
    <div class="row g-2 mb-3">${head("Department", esc(nm("departments", emp.departmentId)))}${head("Section / Line", esc(nm("sections", emp.sectionId)))}${head("Category", esc(emp.category))}${head("Employment", esc(emp.empType))}
      ${head("Date of joining", fmtDate(emp.doj))}${head("Skill level", levelLabel(emp.skillLevel))}${head("Multi-skilled", S2.multi ? "Yes" : "No")}${head("Skills met / mapped", `${S2.met} / ${S2.mapped}`)}</div>
    <h6 class="mb-1">Skill matrix</h6>
    ${card.rows.length ? `<table class="table table-sm table-bordered align-middle mb-2"><thead class="table-light"><tr><th>Skill / operation</th><th class="text-center">Required</th><th class="text-center">Actual</th><th class="text-center">Gap</th><th>Last assessed</th><th>Assessed by</th><th>Next due</th><th>Status</th></tr></thead><tbody>${card.rows.map((r) => `<tr><td>${esc(r.skill)}</td><td class="text-center">${ball(r.required, max, 20, "#6b7a90")} <small>${esc(levelLabel(r.required))}</small></td><td class="text-center">${ball(r.actual, max, 20, r.gap ? "#eb5757" : "#27ae60")} <small>${esc(levelLabel(r.actual))}</small></td><td class="text-center ${r.gap ? "text-danger fw-bold" : ""}">${r.gap || "\u2013"}</td><td>${fmtDate(r.assessed) || '<span class="text-muted">Not assessed</span>'}</td><td>${esc(r.by)}</td><td class="${r.due ? "text-danger fw-bold" : ""}">${fmtDate(r.next)}${r.due ? " (overdue)" : ""}</td><td><span class="badge text-bg-${r.status === "Gap" ? "danger" : r.status === "Above" ? "primary" : "success"}">${r.status}</span></td></tr>`).join("")}</tbody></table>` : '<div class="alert alert-info py-2">No skills are mapped to this employee\u2019s department / section yet. Define them under Skill Matrix \u2192 Skill Definitions.</div>'}
    <div class="d-flex flex-wrap gap-3 small mb-3 align-items-center"><b>Legend:</b>${sc.map((l) => `<span>${ball(l.level, max, 16, l.color)} ${esc(l.name)}</span>`).join("")}</div>
    <div class="row g-3"><div class="col-md-7"><h6 class="mb-1">Training completed</h6>${card.done.length ? `<table class="table table-sm table-bordered mb-0"><thead class="table-light"><tr><th>Training</th><th>Completed</th><th>Score</th></tr></thead><tbody>${card.done.slice(0, forPrint ? 15 : 40).map((a) => `<tr><td>${esc(a.moduleName)}</td><td>${fmtDate(a.completedDate)}</td><td>${a.lastScore != null ? a.lastScore + "%" : "\u2013"}</td></tr>`).join("")}</tbody></table>` : '<div class="text-muted small">No completed training yet.</div>'}</div>
      <div class="col-md-5"><h6 class="mb-1">Pending training ${S2.overdue ? `<span class="badge text-bg-danger">${S2.overdue} overdue</span>` : ""}</h6>${card.open.length ? `<table class="table table-sm table-bordered mb-3"><thead class="table-light"><tr><th>Training</th><th>Due</th></tr></thead><tbody>${card.open.map((a) => `<tr><td>${esc(a.moduleName)}</td><td class="${a.dueDate < today() ? "text-danger fw-bold" : ""}">${fmtDate(a.dueDate)}</td></tr>`).join("")}</tbody></table>` : '<div class="text-muted small mb-3">Nothing pending.</div>'}
        <h6 class="mb-1">Certificates</h6>${card.certs.length ? `<ul class="small mb-0 ps-3">${card.certs.map((c) => `<li>${esc(c.certNo || "")} \u2013 ${esc(c.moduleName)} (${fmtDate(c.completedDate)})</li>`).join("")}</ul>` : '<div class="text-muted small">None issued.</div>'}</div></div>
    <div class="row text-center mt-4 pt-3 small text-muted"><div class="col-4 border-top mx-2 pt-1">Employee</div><div class="col-4 border-top mx-2 pt-1">Trainer / Supervisor</div><div class="col-3 border-top mx-2 pt-1">Department Head</div></div>
    <div class="text-end text-muted mt-2" style="font-size:.65rem">Generated ${(/* @__PURE__ */ new Date()).toLocaleString()} \xB7 live data</div></div>`;
}
var printCard = (el, emp) => printElement(el, `Skill Card \u2013 ${emp.code} ${emp.name}`);
function cardPdf(emp, card) {
  const { jsPDF } = window.jspdf, d = new jsPDF({ unit: "pt", format: "a4" }), max = maxLevel(), S2 = card.summary, W = d.internal.pageSize.getWidth();
  const poly = (cx, cy, r, f, rgb) => {
    d.setDrawColor(...rgb);
    d.setLineWidth(0.8);
    d.setFillColor(255, 255, 255);
    d.circle(cx, cy, r, "FD");
    if (f <= 0) return;
    d.setFillColor(...rgb);
    if (f >= 1) {
      d.circle(cx, cy, r, "F");
      return;
    }
    const pts = [[0, 0]];
    const n = Math.max(4, Math.ceil(f * 24));
    for (let i = 0; i <= n; i++) {
      const a = 2 * Math.PI * f * i / n;
      pts.push([r * Math.sin(a), -r * Math.cos(a)]);
    }
    const rel = pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]);
    d.lines(rel, cx, cy, [1, 1], "F", true);
  };
  d.setFillColor(11, 60, 111);
  d.rect(0, 0, W, 54, "F");
  d.setTextColor(255);
  d.setFontSize(9);
  d.text("DOJO 2.0 \xB7 EMPLOYEE SKILL CARD", 40, 20);
  d.setFontSize(16);
  d.text(`${emp.name}  (${emp.code})`, 40, 40);
  d.setFontSize(18);
  d.text(`${S2.index}%`, W - 40, 34, { align: "right" });
  d.setFontSize(7);
  d.text("COMPETENCY INDEX", W - 40, 46, { align: "right" });
  d.setTextColor(40);
  d.setFontSize(9);
  const info = [["Plant", plantName(emp.plantId)], ["Department", nm("departments", emp.departmentId)], ["Section", nm("sections", emp.sectionId)], ["Category", emp.category], ["Employment", emp.empType], ["Joined", emp.doj], ["Skill level", levelLabel(emp.skillLevel)], ["Multi-skilled", S2.multi ? "Yes" : "No"]];
  info.forEach(([k, v], i) => {
    const x = 40 + i % 4 * 130, y2 = 74 + Math.floor(i / 4) * 28;
    d.setFontSize(7);
    d.setTextColor(120);
    d.text(k.toUpperCase(), x, y2);
    d.setFontSize(9);
    d.setTextColor(30);
    d.text(String(v || "\u2013").slice(0, 24), x, y2 + 11);
  });
  d.setFontSize(11);
  d.setTextColor(11, 60, 111);
  d.text("Skill matrix", 40, 142);
  const body = card.rows.map((r) => [r.skill, "", "", r.gap || "\u2013", r.assessed || "Not assessed", r.by, r.next ? r.next + (r.due ? " (overdue)" : "") : "", r.status]);
  d.autoTable({
    head: [["Skill / operation", "Required", "Actual", "Gap", "Last assessed", "Assessed by", "Next due", "Status"]],
    body,
    startY: 148,
    styles: { fontSize: 8, minCellHeight: 20, valign: "middle" },
    headStyles: { fillColor: [11, 60, 111] },
    columnStyles: { 1: { cellWidth: 72, halign: "center" }, 2: { cellWidth: 78, halign: "center" }, 3: { cellWidth: 30, halign: "center" } },
    didDrawCell: (h) => {
      if (h.section !== "body" || ![1, 2].includes(h.column.index)) return;
      const r = card.rows[h.row.index], v = h.column.index === 1 ? r.required : r.actual;
      poly(h.cell.x + 14, h.cell.y + h.cell.height / 2, 6, v / max, h.column.index === 1 ? [107, 122, 144] : r.gap ? [235, 87, 87] : [39, 174, 96]);
      d.setFontSize(7);
      d.setTextColor(60);
      d.text(levelLabel(v), h.cell.x + 24, h.cell.y + h.cell.height / 2 + 2.5);
    }
  });
  let y = d.lastAutoTable.finalY + 16;
  if (card.done.length) {
    d.setFontSize(11);
    d.setTextColor(11, 60, 111);
    d.text("Training completed", 40, y);
    d.autoTable({ head: [["Training", "Completed", "Score"]], body: card.done.slice(0, 25).map((a) => [a.moduleName, a.completedDate || "", a.lastScore != null ? a.lastScore + "%" : "\u2013"]), startY: y + 5, styles: { fontSize: 8 }, headStyles: { fillColor: [11, 60, 111] } });
    y = d.lastAutoTable.finalY + 16;
  }
  if (card.open.length) {
    d.setFontSize(11);
    d.setTextColor(11, 60, 111);
    d.text("Pending training", 40, y);
    d.autoTable({ head: [["Training", "Due"]], body: card.open.map((a) => [a.moduleName, a.dueDate || ""]), startY: y + 5, styles: { fontSize: 8 }, headStyles: { fillColor: [235, 87, 87] } });
    y = d.lastAutoTable.finalY + 16;
  }
  if (y > 740) {
    d.addPage();
    y = 60;
  }
  y = Math.max(y + 24, 770);
  d.setFontSize(8);
  d.setTextColor(110);
  ["Employee", "Trainer / Supervisor", "Department Head"].forEach((t, i) => {
    const x = 40 + i * 175;
    d.line(x, y, x + 150, y);
    d.text(t, x, y + 10);
  });
  d.save(`SkillCard_${emp.code}.pdf`);
}
async function loadCard(emp) {
  const [skills, comp, asg, certs] = await Promise.all([list("skillMatrices", [], { shared: true }), listBy("competencyRecords", "employeeId", emp.id), listBy("trainingAssignments", "employeeId", emp.id), listBy("certificates", "employeeId", emp.id)]);
  return buildCard(emp, { skills, comp, asg, certs });
}
async function openSkillCard(emp) {
  const m = openModal(`Skill card \u2013 ${emp.code} ${emp.name}`, spinner(), { size: "xl", footer: '<button class="btn btn-outline-secondary" id="scp"><i class="bi bi-printer"></i> Print</button><button class="btn btn-danger" id="scd"><i class="bi bi-file-earmark-pdf"></i> Download PDF</button>' });
  const body = m.el.querySelector(".modal-body");
  let card;
  try {
    card = await loadCard(emp);
  } catch (e) {
    body.innerHTML = `<div class="alert alert-danger">Could not load the skill card: ${esc(e.message)}</div>`;
    return;
  }
  body.innerHTML = cardHtml(emp, card);
  m.el.querySelector("#scp").onclick = () => printCard(body, emp);
  m.el.querySelector("#scd").onclick = () => cardPdf(emp, card);
}
function mountCard(pane, emp, card) {
  pane.innerHTML = `<div class="d-flex gap-2 justify-content-end mb-2 no-print"><button class="btn btn-sm btn-outline-secondary" id="scp"><i class="bi bi-printer"></i> Print</button><button class="btn btn-sm btn-danger" id="scd"><i class="bi bi-file-earmark-pdf"></i> Download PDF</button></div><div id="scb">${cardHtml(emp, card)}</div>`;
  pane.querySelector("#scp").onclick = () => printCard(pane.querySelector("#scb"), emp);
  pane.querySelector("#scd").onclick = () => cardPdf(emp, card);
}
export {
  calc_exports as Calc,
  state_exports as S,
  dashboard_exports as dash,
  skillcard_exports as sc
};
