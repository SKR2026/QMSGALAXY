// Master Settings → Demo data (Super Admin): add / refresh / delete the two demo plants and everything linked to them.
// The heavy lifting is server-side (functions/demo.js + seedDemoData / clearDemoData / demoDataStatus); the browser only asks and reports.
import { callFn, loadRef } from '../data.js';
import { state, ref, isSuper } from '../state.js';
import { renderFilterBar } from '../filterbar.js';
import { $, esc, toast, confirmBox } from '../ui.js';

export const LABELS = {
  plants: 'Plants', departments: 'Departments', sections: 'Sections', designations: 'Designations', trainingCategories: 'Training categories', trainingModules: 'Training modules', employees: 'Employees',
  trainingPlans: 'Training plans', trainingAssignments: 'Training assignments', trainingAttendance: 'Attendance rows', assessments: 'Assessments (MCQ)', assessmentKeys: 'Answer keys', assessmentResults: 'Assessment results',
  certificates: 'Certificates', skillMatrices: 'Skills', competencyRecords: 'Competency records', workstations: 'Workstations', theoryTopics: 'Theory topics', wsAssessments: 'Workstation observations',
  theoryAssessments: 'Theory scores', msPlans: 'Multi-skill plans', trainingNeeds: 'Training needs', effectivenessReviews: 'Effectiveness reviews', effectivenessSheets: 'Effectiveness sheets', externalFeedback: 'External feedback forms',
  trainingRequests: 'Training requests', examTranslations: 'Exam translations', learningMaterials: 'Library materials', defectLearning: 'Defect learning', productionVolume: 'Production volume', manpowerPlanning: 'Manpower rows', absenteeismRecords: 'Absenteeism', attritionRecords: 'Attrition',
  activityLogs: 'Audit entries', notifications: 'Notifications', masters: 'Masters', examSessions: 'Exam sessions', attendanceDaily: 'Daily attendance', attendanceKeys: 'Attendance keys', empCodeConfig: 'Code numbering'
};

/** after the data changed: reload reference data, drop a plant filter that no longer exists and redraw the plant pills */
async function refresh() {
  await loadRef();
  if (state.plantFilter !== 'ALL' && !ref.plants.some(p => p.id === state.plantFilter)) state.plantFilter = 'ALL';
  const bar = document.getElementById('filter-bar');
  if (bar) renderFilterBar(bar, 'master', () => dispatchEvent(new CustomEvent('dojo:plant', { detail: state.plantFilter })));
}

const table = by => {
  const rows = Object.entries(by || {}).sort((a, b) => b[1] - a[1]);
  return rows.length ? `<div class="row g-2">${rows.map(([k, n]) => `<div class="col-6 col-md-3 col-xl-2"><div class="border rounded px-2 py-1 small d-flex justify-content-between"><span class="text-muted text-truncate me-2">${esc(LABELS[k] || k)}</span><b>${n}</b></div></div>`).join('')}</div>` : '';
};

export function demoPanel(pane) {
  if (!isSuper()) { pane.innerHTML = '<div class="alert alert-warning">Only the Super Admin can manage demo data.</div>'; return; }
  pane.innerHTML = `<div class="panel"><h6><i class="bi bi-database-gear me-1"></i>Demo data</h6>
    <p class="text-muted small mb-2">Adds two sample plants (<b>Demo Plant – Pune</b>, <b>Demo Plant – Chennai</b>) with departments, modules, 26 employees each, 15 months of plans, assignments, assessments, certificates, skill and
      Dignity matrices, defects, effectiveness reviews and manpower inputs – so every tab can be tried out. Pick a demo plant in the plant bar to work only with demo records.</p>
    <ul class="small text-muted mb-3"><li>Demo records are tagged and live only in the two demo plants – <b>real plants and users are never touched</b>.</li>
      <li>No e-mail is ever sent for demo plants, and no login accounts are created. Create demo logins yourself in <i>User Management</i> if you want to test other roles.</li>
      <li><b>Add / refresh</b> can be pressed again at any time; it rebuilds the demo records with up-to-date dates (anything you typed into the demo plants is kept).</li>
      <li><b>Delete</b> removes every demo record, including anything you created inside the demo plants.</li></ul>
    <div class="d-flex flex-wrap gap-2 mb-3"><button class="btn btn-primary" id="dd-add"><i class="bi bi-plus-circle me-1"></i>Add / refresh demo data</button>
      <button class="btn btn-outline-danger" id="dd-del"><i class="bi bi-trash me-1"></i>Delete all demo data</button><button class="btn btn-light" id="dd-ref"><i class="bi bi-arrow-clockwise"></i> Check status</button></div>
    <div id="dd-out"></div></div>`;
  const out = $('#dd-out', pane), btns = [...pane.querySelectorAll('button')];
  const busy = (on, msg) => { btns.forEach(b => b.disabled = on); if (msg) out.innerHTML = `<div class="text-muted"><span class="spinner-border spinner-border-sm me-2"></span>${esc(msg)}</div>`; };
  const status = async () => {
    busy(true, 'Checking…');
    try {
      const s = await callFn('demoDataStatus');
      out.innerHTML = s.total ? `<div class="alert alert-info py-2 mb-2"><b>${s.total}</b> demo record(s) present in ${s.plants} demo plant(s).</div>${table(s.byCollection)}${s.usersInDemoPlants ? `<div class="alert alert-warning py-2 mt-3 mb-0 small">${s.usersInDemoPlants} login(s) belong to a demo plant. Deleting demo data does <b>not</b> delete logins – remove them in User Management.</div>` : ''}`
        : '<div class="alert alert-secondary py-2 mb-0">No demo data present.</div>';
    } catch (e) { out.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; }
    busy(false);
  };
  $('#dd-ref', pane).onclick = status;
  $('#dd-add', pane).onclick = async () => {
    if (!(await confirmBox('Add the demo plants and sample records (about 2,000 documents)? This takes up to a minute.', { okLabel: 'Add demo data', cls: 'primary' }))) return;
    busy(true, 'Creating demo data – please wait…');
    try { const r = await callFn('seedDemoData'); await refresh(); toast(`Demo data ready – ${r.written} records`); out.innerHTML = `<div class="alert alert-success py-2 mb-2">Added / refreshed <b>${r.written}</b> records.</div>${table(r.byCollection)}`; }
    catch (e) { out.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; toast(e.message, 'error'); }
    busy(false);
  };
  $('#dd-del', pane).onclick = async () => {
    if (!(await confirmBox('Delete ALL demo data (both demo plants and every record in them)? Real plants are not affected. This cannot be undone.', { okLabel: 'Delete demo data' }))) return;
    busy(true, 'Deleting demo data – please wait…');
    try { const r = await callFn('clearDemoData'); await refresh(); toast(`Demo data deleted – ${r.deleted} records`); out.innerHTML = `<div class="alert alert-success py-2 mb-2">Deleted <b>${r.deleted}</b> records.</div>${table(r.byCollection)}`; }
    catch (e) { out.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; toast(e.message, 'error'); }
    busy(false);
  };
  status();
}
