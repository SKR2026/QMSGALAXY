// Training effectiveness: pre/post comparison across competency, defects, rejection, errors, safety, job performance
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, opts, canWrite, activePlant, myPlant, isSuper, nm } from '../state.js';
import { list, getOne, general } from '../data.js';
import { $, esc, toast, badge, fmtDate } from '../ui.js';
import { EFF_AREAS, improvement, effectivenessVerdict, today, addDays } from '../calc.js';

let chart = null, plans = [], due = [];
export const destroy = () => { chart?.destroy(); chart = null; };
const P = v => v?.plantId || activePlant() || myPlant();
const num = (b, a, label, step) => [{ key: b, label: `${label} – before`, type: 'number', step: step || 'any', col: 3 }, { key: a, label: `${label} – after`, type: 'number', step: step || 'any', col: 3 }];

const fields = () => [
  plantField(),
  { key: 'planId', label: 'Training plan (optional)', type: 'select', dependsOn: 'plantId', options: v => plans.filter(p => p.plantId === P(v)).map(p => ({ v: p.id, l: `${p.trainingId || ''} ${p.title}` })) },
  { key: 'moduleName', label: 'Training / topic reviewed', required: true },
  { key: 'employeeCode', label: 'Employee code (blank = group-level review)', col: 4 }, { key: 'reviewDate', label: 'Review date', type: 'date', required: true, col: 4 },
  { key: 'improvementArea', label: 'Identified improvement area', col: 4 },
  ...num('preLevel', 'postLevel', 'Competency level (0-5)'), ...num('preScore', 'postScore', 'Assessment score %'),
  ...num('custDefBefore', 'custDefAfter', 'Customer defects (qty)'), ...num('intRejBefore', 'intRejAfter', 'Internal rejection (qty / %)'),
  ...num('errBefore', 'errAfter', 'Process-related errors'), ...num('safetyBefore', 'safetyAfter', 'Safety awareness score'), ...num('perfBefore', 'perfAfter', 'Job performance score'),
  { key: 'trainerRemarks', label: 'Trainer remarks', type: 'textarea', col: 6 }, { key: 'deptHeadRemarks', label: 'Department Head remarks', type: 'textarea', col: 6 },
  { key: 'evidence', label: 'Supporting evidence', type: 'file', folder: 'effectiveness', col: 12 }
];

export async function render(root) {
  plans = await list('trainingPlans');
  root.innerHTML = `<div class="row g-3 mb-3"><div class="col-lg-7"><div class="panel"><h6>Average improvement by area (all reviews shown)</h6><div class="chart-box"><canvas id="ec"></canvas></div></div></div>
    <div class="col-lg-5"><div class="panel"><h6>Effectiveness reviews due (${general().effectivenessReviewDays} days after completion)</h6><div id="due" class="small" style="max-height:260px;overflow:auto"></div></div></div></div><div id="et"></div>`;
  const loadDue = async () => {
    const [asg, revs] = await Promise.all([list('trainingAssignments'), list('effectivenessReviews')]), cut = addDays(today(), -general().effectivenessReviewDays), seen = new Set(revs.map(r => r.assignmentId).filter(Boolean));
    due = asg.filter(a => a.status === 'Completed' && a.type !== 'learning' && a.completedDate && a.completedDate <= cut && !seen.has(a.id));
    const by = new Map(); due.forEach(a => { const k = a.moduleId || a.moduleName; if (!by.has(k)) by.set(k, { name: a.moduleName, n: 0 }); by.get(k).n++; });
    $('#due', root).innerHTML = by.size ? `<table class="table table-sm mb-0">${[...by.values()].sort((a, b) => b.n - a.n).slice(0, 12).map(x => `<tr><td>${esc(x.name)}</td><td class="text-end"><span class="badge text-bg-warning">${x.n} employee(s)</span></td></tr>`).join('')}</table>` : '<span class="text-muted">No reviews pending 🎉</span>';
  };
  loadDue();
  const draw = rows => {
    const lbl = EFF_AREAS.map(a => a.label), data = EFF_AREAS.map(a => { const v = rows.map(r => improvement(r, a)).filter(x => x !== null); return v.length ? Math.round(10 * v.reduce((s, x) => s + x, 0) / v.length) / 10 : 0; });
    chart?.destroy(); chart = new Chart($('#ec', root), { type: 'bar', data: { labels: lbl, datasets: [{ label: 'Avg improvement %', data, backgroundColor: data.map(v => v >= 0 ? '#2f80ed' : '#eb5757') }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { title: { display: true, text: '% improvement' } } } } });
  };
  crudPage($('#et', root), { dateKey: 'reviewDate',
    collection: 'effectivenessReviews', title: 'Effectiveness reviews', single: 'effectiveness review', write: canWrite('effectiveness'), formSize: 'xl', exportName: 'training_effectiveness', fields,
    defaults: { reviewDate: today() },
    load: async () => { const r = (await list('effectivenessReviews')).sort((a, b) => (b.reviewDate || '').localeCompare(a.reviewDate || '')); draw(r); return r; },
    columns: [plantCol(), { label: 'Date', render: r => fmtDate(r.reviewDate), exp: r => r.reviewDate }, { key: 'moduleName', label: 'Training' }, { key: 'employeeName', label: 'Employee' }, { key: 'improvementArea', label: 'Improvement area' },
      ...EFF_AREAS.map(a => ({ label: a.label.split(' ')[0], render: r => { const v = improvement(r, a); return v == null ? '<span class="text-muted">–</span>' : `<span class="${v >= 0 ? 'text-success' : 'text-danger'}">${v > 0 ? '+' : ''}${v}%</span>`; }, exp: r => improvement(r, a) ?? '' })),
      { label: 'Avg', render: r => r.avgImprovement == null ? '' : r.avgImprovement + '%', exp: r => r.avgImprovement }, { label: 'Verdict', render: r => badge(r.verdict), exp: r => r.verdict }],
    filters: [{ key: 'verdict', label: 'Verdict', options: ['Effective', 'Partially Effective', 'Not Effective', 'Not Measured'] }],
    beforeSave: async d => {
      const plant = P(d); d.plantId = isSuper() ? d.plantId : myPlant();
      if (d.employeeCode) { const e = await getOne('employees', `${d.plantId}__${String(d.employeeCode).toUpperCase()}`); if (!e) throw new Error('Employee code not found in this plant.'); Object.assign(d, { employeeId: e.id, employeeName: e.name, departmentId: e.departmentId, employeeCode: e.code }); }
      const v = effectivenessVerdict(d, general().effectivenessThresholdPct); d.avgImprovement = v.avg; d.verdict = v.verdict; return d;
    },
    label: r => r.moduleName
  });
}
