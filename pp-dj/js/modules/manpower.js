// Manpower planning inputs: requirement/availability by operator level, production volume, absenteeism, attrition
import { crudPage, plantField, plantCol } from '../crud.js';
import { opLevelLabel, ref, canWrite, activePlant, myPlant, isSuper, plantName, state } from '../state.js';
import { list, getOne, batchWrite } from '../data.js';
import { $, esc, openForm, toast, badge } from '../ui.js';
import { today, pct, mkey } from '../calc.js';

const thisMonth = () => today().slice(0, 7);
const LV = ['L1', 'L2', 'L3', 'L4'], LVO = LV.map(v => ({ v, l: `${opLevelLabel(v)} (${v})` }));
const mcol = { key: 'month', label: 'Month' };
const unique = (col, idf) => async (d, ex) => {
  d.plantId = isSuper() ? d.plantId : myPlant();
  if (!ex && await getOne(col, idf(d))) throw new Error('A record for this plant / month already exists – edit it instead.');
  return d;
};
const mpId = d => `${d.plantId}__${d.month}__${d.level}`, monthId = d => `${d.plantId}__${d.month}`;

const TABS = {
  plan: () => ({
    collection: 'manpowerPlanning', title: 'Manpower requirement vs availability', single: 'manpower plan row', idFn: mpId, defaults: { month: thisMonth(), actionStatus: 'Open' }, exportName: 'manpower_planning',
    fields: [plantField(), { key: 'month', label: 'Month', type: 'month', required: true, col: 3 }, { key: 'level', label: 'Operator skill level', type: 'select', required: true, options: LVO, col: 3 },
      { key: 'required', label: 'Required (as per volume)', type: 'number', min: 0, required: true, col: 3 }, { key: 'available', label: 'Available', type: 'number', min: 0, required: true, col: 3 },
      { key: 'bufferRequired', label: 'Buffer required', type: 'number', min: 0, col: 3 }, { key: 'bufferAvailable', label: 'Buffer available', type: 'number', min: 0, col: 3 },
      { key: 'permanent', label: 'Permanent', type: 'number', min: 0, col: 3 }, { key: 'temporary', label: 'Temporary / contract', type: 'number', min: 0, col: 3 },
      { key: 'stations', label: 'Stations (this level)', type: 'number', min: 0, col: 3, help: 'Summed across levels for “Total stations”' },
      { key: 'actionPlanned', label: 'Action planned for shortage', type: 'textarea', col: 12 }, { key: 'actionOwner', label: 'Owner', col: 4 }, { key: 'actionTarget', label: 'Target date', type: 'date', col: 4 },
      { key: 'actionStatus', label: 'Action status', type: 'select', options: ['Open', 'In Progress', 'Closed'], col: 4 }],
    columns: [plantCol(), mcol, { label: 'Level', render: r => esc(opLevelLabel(r.level)), exp: r => opLevelLabel(r.level) }, { key: 'required', label: 'Required' }, { key: 'available', label: 'Available' },
      { label: 'Gap', render: r => { const g = (r.available || 0) - (r.required || 0); return `<span class="${g < 0 ? 'text-danger fw-bold' : 'text-success'}">${g > 0 ? '+' : ''}${g}</span>`; }, exp: r => (r.available || 0) - (r.required || 0) },
      { key: 'bufferAvailable', label: 'Buffer' }, { key: 'permanent', label: 'Perm.' }, { key: 'temporary', label: 'Temp.' }, { key: 'actionPlanned', label: 'Action' }, { label: 'Status', render: r => badge(r.actionStatus === 'Closed' ? 'Completed' : r.actionStatus), exp: r => r.actionStatus }],
    filters: [{ key: 'level', label: 'Level', options: LVO }],
    toolbar: [{ id: 'fill', label: 'Fill availability from employee master', icon: 'arrow-down-up' }],
    onToolbar: (id, reload) => fillFromMaster(reload),
    beforeSave: unique('manpowerPlanning', mpId)
  }),
  vol: () => ({
    collection: 'productionVolume', title: 'Production volume (volume growth trend)', single: 'production volume', idFn: monthId, defaults: { month: thisMonth() }, exportName: 'production_volume',
    fields: [plantField(), { key: 'month', label: 'Month', type: 'month', required: true }, { key: 'volume', label: 'Production volume (units)', type: 'number', min: 0, required: true }, { key: 'plannedVolume', label: 'Planned / customer-projected volume (units)', type: 'number', min: 0, help: 'Future months drive the hiring forecast' }, { key: 'newModelSchedule', label: 'Customer new-model schedule', col: 6 }, { key: 'modelExtraOperators', label: 'Extra operators needed for the new model', type: 'number', min: 0, col: 6 }, { key: 'remarks', label: 'Remarks', type: 'textarea', col: 12 }],
    columns: [plantCol(), mcol, { key: 'volume', label: 'Volume' }, { key: 'plannedVolume', label: 'Planned' }, { key: 'remarks', label: 'Remarks' }], beforeSave: unique('productionVolume', monthId)
  }),
  abs: () => ({
    collection: 'absenteeismRecords', title: 'Absenteeism', single: 'absenteeism record', idFn: monthId, defaults: { month: thisMonth() }, exportName: 'absenteeism',
    fields: [plantField(), { key: 'month', label: 'Month', type: 'month', required: true, col: 3 }, { key: 'headcount', label: 'Average headcount', type: 'number', min: 1, required: true, col: 3 }, { key: 'workingDays', label: 'Working days', type: 'number', min: 1, required: true, col: 3 }, { key: 'absentManDays', label: 'Absent man-days', type: 'number', min: 0, required: true, col: 3 },
      { key: 'headcountPermanent', label: 'Headcount – permanent (optional)', type: 'number', min: 0, col: 3 }, { key: 'absentPermanent', label: 'Absent man-days – permanent', type: 'number', min: 0, col: 3 }, { key: 'headcountContract', label: 'Headcount – contractual (optional)', type: 'number', min: 0, col: 3 }, { key: 'absentContract', label: 'Absent man-days – contractual', type: 'number', min: 0, col: 3 }],
    columns: [plantCol(), mcol, { key: 'headcount', label: 'Headcount' }, { key: 'workingDays', label: 'Working days' }, { key: 'absentManDays', label: 'Absent man-days' }, { label: 'Absenteeism %', render: r => pct(r.absentManDays, r.headcount * r.workingDays) + '%', exp: r => pct(r.absentManDays, r.headcount * r.workingDays) }], beforeSave: unique('absenteeismRecords', monthId)
  }),
  attr: () => ({
    collection: 'attritionRecords', title: 'Attrition', single: 'attrition record', idFn: monthId, defaults: { month: thisMonth() }, exportName: 'attrition',
    fields: [plantField(), { key: 'month', label: 'Month', type: 'month', required: true, col: 4 }, { key: 'headcount', label: 'Opening / average headcount', type: 'number', min: 1, required: true, col: 4 }, { key: 'separations', label: 'Separations', type: 'number', min: 0, required: true, col: 4 }],
    columns: [plantCol(), mcol, { key: 'headcount', label: 'Headcount' }, { key: 'separations', label: 'Separations' }, { label: 'Attrition %', render: r => pct(r.separations, r.headcount) + '%', exp: r => pct(r.separations, r.headcount) }],
    toolbar: [{ id: 'calc', label: 'Calculate from employee master', icon: 'calculator' }], onToolbar: (id, reload) => attritionFromMaster(reload), beforeSave: unique('attritionRecords', monthId)
  })
};

export async function render(root) {
  const w = canWrite('manpower'), names = { plan: 'Manpower Plan', vol: 'Production Volume', abs: 'Absenteeism', attr: 'Attrition' };
  root.innerHTML = `<div class="alert alert-info py-2 small">Manpower requirement, production volume and workforce inputs cannot be derived from training records alone – enter them here (or pull headcounts from the employee master). The Manpower dashboard reads these tables.</div>
    <ul class="nav nav-tabs mb-3" id="mt">${Object.entries(names).map(([k, v], i) => `<li class="nav-item"><a class="nav-link ${i ? '' : 'active'}" href="#" data-t="${k}">${v}</a></li>`).join('')}</ul><div id="mp"></div>`;
  const show = k => { root.querySelectorAll('#mt .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === k)); crudPage($('#mp', root), { write: w, pageSize: 20, load: undefined, ...TABS[k]() }); };
  $('#mt', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  show('plan');
}

const plantsInScope = () => { const p = activePlant(); return ref.plants.filter(x => x.active !== false && (!p || x.id === p)); };

async function fillFromMaster(reload) {
  openForm({
    title: 'Fill availability from employee master', size: 'md', submitLabel: 'Fill', values: { month: thisMonth() },
    fields: [{ key: 'month', label: 'Month', type: 'month', required: true, col: 12, help: 'Counts active employees by skill level (Bronze = L1 … Diamond = L4) and employment type. Required / buffer / action fields are preserved.' }],
    onSubmit: async v => {
      const emps = (await list('employees')).filter(e => e.status === 'Active' && e.doj.slice(0, 7) <= v.month), ops = [];
      for (const p of plantsInScope()) for (let i = 0; i < 4; i++) {
        const L = emps.filter(e => e.plantId === p.id && Math.min(4, Number(e.skillLevel) || 0) === i + 1 && /operator/i.test(e.category || 'operator'));
        ops.push({ col: 'manpowerPlanning', id: `${p.id}__${v.month}__L${i + 1}`, merge: true, data: { plantId: p.id, month: v.month, level: 'L' + (i + 1), available: L.length, permanent: L.filter(e => e.empType === 'Permanent').length, temporary: L.filter(e => e.empType !== 'Permanent').length, source: 'employee-master' } });
      }
      await batchWrite(ops); toast(`Availability updated for ${ops.length} plant-level rows`); reload();
    }
  });
}
async function attritionFromMaster(reload) {
  openForm({
    title: 'Calculate attrition from employee master', size: 'md', submitLabel: 'Calculate', values: { month: thisMonth() },
    fields: [{ key: 'month', label: 'Month', type: 'month', required: true, col: 12, help: 'Headcount = employees on roll at month start; separations = employees with a separation date in the month.' }],
    onSubmit: async v => {
      const emps = await list('employees'), start = v.month + '-01', ops = [];
      for (const p of plantsInScope()) {
        const pe = emps.filter(e => e.plantId === p.id), head = pe.filter(e => e.doj < start && (!e.separationDate || e.separationDate >= start)).length, sep = pe.filter(e => ['Separated', 'Inactive'].includes(e.status) && (e.separationDate || '').startsWith(v.month)).length;
        if (head) ops.push({ col: 'attritionRecords', id: `${p.id}__${v.month}`, merge: true, data: { plantId: p.id, month: v.month, headcount: head, separations: sep, source: 'employee-master' } });
      }
      if (!ops.length) throw new Error('No employees on roll for that month.'); await batchWrite(ops); toast('Attrition updated'); reload();
    }
  });
}
