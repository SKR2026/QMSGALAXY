/**
 * DOJO 2.0 – demo data generator (pure, no Firebase calls – unit-tested in test/demo.test.js and used by the seedDemoData function).
 *
 * Every document it returns
 *   • lives in one of two DEMO plants (plantId "demo_p1" / "demo_p2"),
 *   • has an id starting with "demo_" (or "demo_pN__…" for employee-keyed documents) and
 *   • carries  isDemo:true  +  demoBatch,
 * so clearing demo data can never touch real records. No e-mail address is stored anywhere, no login (Auth user) is created.
 *
 * build({ today:'YYYY-MM-DD', batch:'…', ts:<timestamp value> }) → [{ col, id, data }]
 * All dates are relative to `today`, so the data always looks current (15 months of history + 3 months ahead).
 */
const L = require('./logic');
const DEMO_PREFIX = 'demo_';
const DEMO_PLANTS = ['demo_p1', 'demo_p2'];
const isDemoPlant = id => String(id || '').startsWith(DEMO_PREFIX);

// ---------- small helpers ----------
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monthKey = s => s.slice(0, 7);
const addMonths = (k, n) => { const [y, m] = k.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const rng = seed => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pad = (n, w = 3) => String(n).padStart(w, '0');

const PLANTS = [
  { id: 'demo_p1', name: 'Demo Plant – Pune', code: 'DP1', location: 'Pune', seed: 11 },
  { id: 'demo_p2', name: 'Demo Plant – Chennai', code: 'DP2', location: 'Chennai', seed: 23 }
];
const DEPTS = [['asm', 'Assembly'], ['wld', 'Welding'], ['mld', 'Moulding'], ['qa', 'Quality'], ['mnt', 'Maintenance']];
// Section = process: Associates are tested on their own section's topic
const LINES = { asm: ['Assembly Line 1', 'Assembly Line 2'], wld: ['Spot Welding', 'MIG Welding'], mld: ['Moulding', 'Painting'], qa: ['Incoming Inspection', 'Final Inspection'], mnt: ['Tool Room', 'Utilities'] };
const DESIG = [['op', 'Operator'], ['sv', 'Supervisor'], ['en', 'Engineer'], ['tc', 'Technician']];
const CATS = [['induction', 'Induction', 'New Joiner'], ['safety', 'Safety', 'Both'], ['quality', 'Quality', 'Existing Employee'], ['technical', 'Technical / Process', 'Existing Employee'], ['behav', 'Behavioural', 'Existing Employee']];
const FIRST = ['Amit', 'Priya', 'Rahul', 'Sneha', 'Vikram', 'Anita', 'Suresh', 'Kavita', 'Manoj', 'Deepa', 'Rajesh', 'Pooja', 'Sanjay', 'Meena', 'Arun', 'Lakshmi', 'Karthik', 'Divya', 'Naveen', 'Swati', 'Ramesh', 'Geeta', 'Ajay', 'Nisha', 'Prakash', 'Rekha', 'Mohan', 'Sunita', 'Vijay', 'Anjali'];
const LAST = ['Sharma', 'Patil', 'Kumar', 'Iyer', 'Singh', 'Reddy', 'Nair', 'Joshi', 'Verma', 'Menon', 'Yadav', 'Das', 'Gupta', 'Rao', 'Mehta'];
const TRAINERS = ['Ravi Trainer', 'Seema Trainer', 'Dinesh Trainer'];
const MONTHS_BACK = 15, MONTHS_AHEAD = 3;

function build({ today, batch = 'demo', ts = null, perPlant = 26 } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today))) throw new Error('today (YYYY-MM-DD) is required');
  const out = [];
  const put = (col, id, data) => { data = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)); out.push({ col, id, data: { ...data, isDemo: true, demoBatch: batch, ...(ts !== null ? { createdAt: ts, updatedAt: ts, createdBy: 'demo-data', updatedBy: 'demo-data' } : {}) } }); return id; };
  const thisM = monthKey(today), startM = addMonths(thisM, -MONTHS_BACK), endM = addMonths(thisM, MONTHS_AHEAD);
  const months = []; for (let k = startM; k <= thisM; k = addMonths(k, 1)) months.push(k);
  const futureMonths = []; for (let k = addMonths(thisM, 1); k <= endM; k = addMonths(k, 1)) futureMonths.push(k);

  for (const P of PLANTS) {
    const r = rng(P.seed), pick = a => a[Math.floor(r() * a.length)], between = (a, b) => a + Math.floor(r() * (b - a + 1)), chance = p => r() < p;
    const pid = P.id;
    put('plants', pid, { name: P.name, code: P.code, location: P.location, active: true });

    // ----- structure -----
    const dep = {}, sec = {};
    for (const [k, n] of DEPTS) { dep[k] = put('departments', `${pid}_d_${k}`, { plantId: pid, name: n, code: k.toUpperCase(), active: true }); for (const i of [1, 2]) sec[k + i] = put('sections', `${pid}_s_${k}${i}`, { plantId: pid, departmentId: dep[k], name: LINES[k][i - 1], active: true }); }
    const desig = {}; for (const [k, n] of DESIG) desig[k] = put('designations', `${pid}_g_${k}`, { plantId: pid, name: n, active: true });
    const cat = {}; for (const [k, n, kind] of CATS) cat[k] = put('trainingCategories', `${pid}_c_${k}`, { plantId: pid, name: n, kind, description: 'Demo category', active: true });

    // ----- training modules (new-joiner stages S1–S4 + existing-employee topics) -----
    const mk = (key, name, o) => put('trainingModules', `${pid}_m_${key}`, { plantId: pid, name, categoryId: cat[o.cat], departmentId: o.dept ? dep[o.dept] : '', sectionId: o.sec ? sec[o.sec] : '', audience: o.aud || 'Both', newJoinerApplies: !!o.stage, stage: o.stage || '', dueAfterDays: o.due ?? 30, durationHrs: o.hrs ?? 1, passPct: o.pass ?? 70, maxAttempts: 3, assessmentRequired: !!o.assess, frequencyDays: o.freq || 0, certificate: !!o.cert, description: 'Demo module', active: true });
    const M = {
      induction: mk('induction', 'Induction & Plant Safety', { cat: 'induction', stage: 'S1', step: 1, due: 3, hrs: 2, assess: true }),
      fire: mk('fire', 'Fire Safety Awareness', { cat: 'safety', stage: 'S1', step: 1, due: 7, freq: 365, assess: true }),
      qbasic: mk('qbasic', 'Quality Basics', { cat: 'quality', stage: 'S2', step: 2, due: 15, assess: true, cert: true }),
      process: mk('process', 'Line Process Training', { cat: 'technical', stage: 'S3', step: 4, due: 30, hrs: 4, assess: true }),
      ojt: mk('ojt', 'On-the-Job Evaluation', { cat: 'technical', stage: 'S4', step: 5, due: 60, hrs: 8, assess: true, cert: true }),
      s5: mk('s5', '5S & Housekeeping', { cat: 'quality', freq: 365 }),
      poka: mk('poka', 'Poka-Yoke Awareness', { cat: 'quality', assess: true }),
      machine: mk('machine', 'Machine Safety', { cat: 'safety', assess: true, cert: true, freq: 365 }),
      soft: mk('soft', 'Team Work & Communication', { cat: 'behav' }),
      weld: mk('weld', 'Welding Basics', { cat: 'technical', dept: 'wld', assess: true, cert: true })
    };
    for (const [k, n] of DEPTS) {
      M[`sys_${k}`] = mk(`sys_${k}`, `${n} – Systems & Reporting`, { cat: 'quality', dept: k, aud: 'STAMAN', stage: 'S2', step: 3, due: 20, assess: true });
      for (const i of [1, 2]) M[`proc_${k}${i}`] = mk(`proc_${k}${i}`, `${LINES[k][i - 1]} – Process Test`, { cat: 'technical', dept: k, sec: k + i, aud: 'Associate', stage: 'S2', due: 20, assess: true });
    }
    const MOD = Object.fromEntries(Object.entries(M).map(([k, id]) => [id, out.find(x => x.id === id).data]));
    const PROC = Object.entries(M).filter(([k]) => /^(sys|proc)_/.test(k)).map(([, id]) => id);
    const NJ = [M.induction, M.fire, M.qbasic, ...PROC, M.process, M.ojt], EX = [M.s5, M.poka, M.machine, M.soft, M.weld];

    // ----- assessments (online MCQ) for every module that needs one + answer keys -----
    const A = {};
    for (const id of Object.keys(MOD).filter(i => MOD[i].assessmentRequired)) {
      const m = MOD[id], qs = [], ans = {};
      for (let i = 1; i <= 5; i++) { qs.push({ id: 'q' + i, text: `${m.name}: sample question ${i}?`, options: ['Option A', 'Option B', 'Option C', 'Option D'], marks: 1 }); ans['q' + i] = (i + 1) % 4; }
      A[id] = put('assessments', `${id}_exam`, { plantId: pid, title: m.name, moduleId: id, method: 'MCQ (online)', passPct: 70, maxScore: 100, active: true, timeLimitMin: 15, showResult: true, showAnswers: 'afterSubmit', allowCertificate: true, publicAccess: m.stage === 'S1', questions: qs, questionCount: qs.length });
      put('assessmentKeys', `${id}_exam`, { plantId: pid, answers: ans });
    }

    // ----- employees -----
    const emps = [];
    for (let i = 1; i <= perPlant; i++) {
      const dk = DEPTS[(i - 1) % DEPTS.length][0], recent = i <= 6, sep = i > perPlant - 2;            // first 6 are new joiners, last 2 have left
      let doj = recent ? addDays(today, -between(5, 70)) : addDays(today, -between(120, 1400));
      if (i === 1 || i === 5) doj = addDays(today, -2);                               // one fresh Associate and one fresh STAMAN to try the tests with
      const isOp = i % 5 !== 0, status = sep ? 'Separated' : 'Active', tr = TRAINERS[i % TRAINERS.length];
      const code = `${P.code}${pad(i)}`, name = `${FIRST[(i * 7 + P.seed) % FIRST.length]} ${LAST[(i * 3 + P.seed) % LAST.length]}`;
      const e = { id: `${pid}__${code}`, plantId: pid, code, name, departmentId: dep[dk], dk, sectionId: sec[dk + (1 + (i % 2))], designationId: desig[isOp ? 'op' : pick(['sv', 'en', 'tc'])], category: isOp ? 'Associates' : 'STAMAN', doj, empType: chance(0.7) ? 'Permanent' : 'Contractual', status, skillLevel: recent ? 0 : between(1, 4), managerName: 'Demo Manager', trainerName: tr, qualification: pick(['ITI', 'Diploma', 'B.E.', '12th']), ...(sep ? { separationDate: addDays(today, -between(10, 120)) } : {}) };
      emps.push(e); const { dk: _x, ...rec } = e; put('employees', e.id, rec);
    }
    const active = emps.filter(e => e.status === 'Active');
    const asgBase = (e, m, o) => ({ plantId: pid, employeeId: e.id, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, sectionId: e.sectionId || '', moduleId: m, moduleName: MOD[m].name, categoryId: MOD[m].categoryId, trainerName: e.trainerName, attempts: 0, assessmentRequired: !!MOD[m].assessmentRequired, ...o });

    // ----- training plans (history + upcoming) -----
    const PL = [], TTYPES = ['Classroom', 'On-the-Job', 'Practical / Shop-floor', 'Online / Video', 'Workshop'];
    let planNo = 0;
    for (const k of [...months, ...futureMonths]) {
      for (let j = 0; j < 2; j++) {
        const m = pick(EX), past = k < thisM, cur = k === thisM, d = `${k}-${pad(between(3, 26), 2)}`, ext = j === 1 && chance(0.25);
        const status = past ? (chance(0.85) ? 'Completed' : pick(['Postponed', 'Cancelled'])) : cur ? (d < today ? 'Completed' : 'Scheduled') : 'Planned';
        const dp = pick(DEPTS)[0], done = status === 'Completed';
        planNo++; const id = `${pid}_pl_${pad(planNo)}`;
        const plan = { plantId: pid, trainingId: `TR-${P.code}-${pad(planNo)}`, title: ext ? `External: ${MOD[m].name}` : MOD[m].name, categoryId: MOD[m].categoryId, moduleId: m, departmentId: dep[dp], sectionId: '', trainingType: ext ? 'External' : pick(TTYPES), objective: 'Demo training objective', plannedDate: d, plannedDuration: 2, actualDate: done ? d : '', actualDuration: done ? 2 : '', trainerName: pick(TRAINERS), targetCount: 0, numTrained: 0, method: pick(['Lecture', 'Demonstration', 'Hands-on', 'Video']), material: 'Demo slides', assessmentRequired: !!MOD[m].assessmentRequired, status, remarks: '' };
        PL.push({ id, plan, dp });
      }
    }

    // ----- existing-employee assignments from plans, attendance, results, certificates -----
    const asgs = [];
    const addAsg = (id, data) => { asgs.push({ id, data }); put('trainingAssignments', id, data); };
    const certify = (id, a, mod, score) => {
      if (!mod.certificate) return;
      const issued = chance(0.8);
      put('certificates', id, { plantId: pid, employeeId: a.employeeId, employeeCode: a.employeeCode, employeeName: a.employeeName, departmentId: a.departmentId, assignmentId: id, moduleId: a.moduleId, moduleName: a.moduleName, trainerName: a.trainerName, score, passPct: mod.passPct, completedDate: a.completedDate, status: issued ? 'Issued' : 'Pending Approval', certNo: issued ? `${P.code}/${a.completedDate.slice(0, 4)}/${pad(asgs.length, 4)}` : '', ...(issued ? { approvedByName: 'Demo Plant Admin' } : {}) });
    };
    const result = (id, a, pct, pass, attempt, date) => put('assessmentResults', `${id}_r${attempt}`, { plantId: pid, assignmentId: id, assessmentId: A[a.moduleId] || '', employeeId: a.employeeId, employeeCode: a.employeeCode, employeeName: a.employeeName, moduleId: a.moduleId, moduleName: a.moduleName, method: 'MCQ', score: Math.round(pct / 20), maxScore: 5, pct, passPct: 70, result: pass ? 'Pass' : 'Fail', attempt, date, assessorId: 'demo', assessorName: 'System (online MCQ)' });
    for (const { id: planId, plan, dp } of PL) {
      if (['Cancelled', 'Postponed'].includes(plan.status)) { put('trainingPlans', planId, plan); continue; }
      const pool = active.filter(e => e.dk === dp || chance(0.15)), team = pool.slice(0, Math.min(pool.length, between(4, 8)));
      let trained = 0;
      for (const e of team) {
        const id = `${planId}__${e.id.split('__')[1]}`;
        const doneRow = plan.status === 'Completed', due = addDays(plan.plannedDate, 7);
        const present = doneRow && chance(0.9);
        let status = !doneRow ? 'Pending' : !present ? 'Pending' : 'Completed', pct = null;
        const a = asgBase(e, plan.moduleId, { type: 'existing', stage: '', status, dueDate: due, planId, source: 'plan', lastScore: null, lastResult: '' });
        if (doneRow && present) {
          trained++; a.completedDate = plan.actualDate; a.startedDate = plan.actualDate;
          if (MOD[plan.moduleId].assessmentRequired) {
            pct = between(60, 100); const pass = pct >= 70;
            if (pass) { a.attempts = 1; a.lastScore = pct; a.lastResult = 'Pass'; result(id, a, pct, true, 1, plan.actualDate); certify(id, a, MOD[plan.moduleId], pct); }
            else { a.attempts = 1; a.lastScore = pct; a.lastResult = 'Fail'; a.status = 'Reassessment Required'; delete a.completedDate; trained--; result(id, a, pct, false, 1, plan.actualDate); }
          }
        } else if (plan.status === 'Scheduled' || plan.status === 'Planned') a.status = 'Pending';
        if (doneRow) put('trainingAttendance', `${planId}__${e.id}`, { plantId: pid, planId, assignmentId: id, employeeId: e.id, employeeCode: e.code, employeeName: e.name, present: !!present, date: plan.actualDate });
        addAsg(id, a);
      }
      plan.numTrained = trained; plan.targetCount = team.length;
      put('trainingPlans', planId, { ...plan, numTrained: trained, targetCount: team.length });
    }

    // takes back the result and certificate of a topic that has to stay pending
    const undo = (id, a) => {
      for (let i = out.length - 1; i >= 0; i--) if ((out[i].col === 'certificates' && out[i].id === id) || (out[i].col === 'assessmentResults' && out[i].data.assignmentId === id)) out.splice(i, 1);
      delete a.completedDate; delete a.startedDate; Object.assign(a, { status: 'Pending', attempts: 0, lastScore: null, lastResult: '' });
    };

    // ----- new-joiner assignments (the 6 recent joiners) -----
    for (const e of active.filter(x => x.doj >= addDays(today, -90))) {
      const age = Math.round((new Date(today) - new Date(e.doj)) / 864e5);
      const group = e.category === 'Associates' ? 'Associate' : 'STAMAN';
      let pending = 0;                                                                // no later stage / step is passed before the earlier one
      const orderOf = id => L.orderOf({ moduleId: id }, MOD, group);
      for (const m of NJ.filter(id => L.topicMatches(MOD[id], e, group)).sort((a, b) => orderOf(a) - orderOf(b))) {
        const md = MOD[m], due = addDays(e.doj, md.dueAfterDays), id = `${e.id}__${m}`, a = asgBase(e, m, { type: 'newJoiner', stage: group === 'Associate' ? md.stage : '', dueDate: due, planId: '', source: 'auto-new-joiner', status: 'Pending', lastScore: null, lastResult: '' });
        if (due < addDays(today, -2) || (age > 8 && chance(0.5))) {
          const done = chance(0.75);
          if (done) { a.completedDate = addDays(due, -between(0, 2)); a.startedDate = a.completedDate;
            if (md.assessmentRequired) { const pct = between(72, 98); a.attempts = 1; a.lastScore = pct; a.lastResult = 'Pass'; result(id, a, pct, true, 1, a.completedDate); }
            a.status = 'Completed'; certify(id, a, md, a.lastScore);
          } else if (due < today) a.status = 'Pending';                                   // genuinely overdue
          else a.status = 'In Progress';
        } else if (age > 3 && chance(0.4)) a.status = 'In Progress';
        const order = orderOf(m);
        if (L.isLocked(order, pending) && a.status === 'Completed') undo(id, a);
        if (md.assessmentRequired && a.status !== 'Completed' && !pending) pending = order;
        addAsg(id, a);
      }
    }
    // a few special-state assignments so every status chip / filter has data
    const specials = [['Assessment Pending', M.poka], ['Failed', M.machine], ['Reassessment Required', M.qbasic]];
    specials.forEach(([status, m], i) => { const e = active[7 + i], id = `${pid}_sp_${i}__${e.id.split('__')[1]}`; const a = asgBase(e, m, { type: 'existing', stage: '', status, dueDate: addDays(today, -5 - i), planId: '', source: 'demo', lastScore: status === 'Assessment Pending' ? null : 55, lastResult: status === 'Assessment Pending' ? '' : 'Fail' }); if (status !== 'Assessment Pending') a.attempts = status === 'Failed' ? 3 : 1; if (status === 'Reassessment Required') a.lastAttemptDate = today; addAsg(id, a); });
    // learning-material reads
    active.slice(0, 4).forEach((e, i) => addAsg(`${pid}_rd_${i}__${e.id.split('__')[1]}`, asgBase(e, M.s5, { type: 'learning', stage: '', status: i < 2 ? 'Completed' : 'Pending', dueDate: addDays(today, 10), completedDate: i < 2 ? addDays(today, -3) : undefined, planId: '', source: 'library' })));

    // every active employee gets at least one certificate, so that any demo employee login has something to open
    for (const e of active) {
      if (out.some(x => x.col === 'certificates' && x.data.employeeId === e.id && x.data.status === 'Issued')) continue;
      const id = `${e.id}__cert`, when = addDays(e.doj > addDays(today, -40) ? e.doj : addDays(today, -40), 1), pct = between(75, 96), md = MOD[M.machine];
      const a = asgBase(e, M.machine, { type: 'existing', stage: '', status: 'Completed', dueDate: when, completedDate: when, planId: '', source: 'demo', attempts: 1, lastScore: pct, lastResult: 'Pass' });
      addAsg(id, a); result(id, a, pct, true, 1, when);
      put('certificates', id, { plantId: pid, employeeId: e.id, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, assignmentId: id, moduleId: M.machine, moduleName: md.name, trainerName: e.trainerName, score: pct, passPct: md.passPct, completedDate: when, status: 'Issued', certNo: `${P.code}/${when.slice(0, 4)}/${e.code.slice(-3)}M`, approvedByName: 'Demo Plant Admin' });
    }

    // ----- skills, competency records, skill matrix -----
    const SK = [['Press operation', 'asm', 'Process', 3], ['Spot welding', 'wld', 'Process', 3], ['MIG welding', 'wld', 'Process', 2], ['Injection moulding set-up', 'mld', 'Process', 3], ['Visual inspection', 'qa', 'Quality', 2], ['Gauge handling', 'qa', 'Quality', 2], ['Preventive maintenance', 'mnt', 'Maintenance', 3], ['Safety & PPE', '', 'Safety', 2], ['Assembly torque tools', 'asm', 'Process', 2]];
    const skillIds = SK.map(([n, dk, c, lv], i) => ({ id: put('skillMatrices', `${pid}_sk_${i}`, { plantId: pid, name: n, skillCategory: c, departmentId: dk ? dep[dk] : '', sectionId: '', requiredLevel: lv, reassessMonths: 12, moduleId: i === 7 ? M.machine : '', active: true }), dk, lv, name: n }));
    let cn = 0;
    for (const e of active) for (const s of skillIds.filter(x => !x.dk || dep[x.dk] === e.departmentId)) {
      if (e.skillLevel === 0 && chance(0.7)) continue;
      const lvl = Math.max(1, Math.min(4, s.lv + between(-1, 1))), when = addDays(today, -between(20, 330)), pend = chance(0.12);
      put('competencyRecords', `${pid}_cr_${++cn}`, { plantId: pid, employeeId: e.id, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, sectionId: e.sectionId, skillId: s.id, skillName: s.name, level: lvl, assessedDate: when, remarks: '', assessedBy: 'demo', assessedByName: e.trainerName, source: 'Manual', approvalStatus: pend ? 'Pending' : 'Approved', ...(pend ? {} : { approvedByName: 'Demo Dept Head' }) });
    }

    // ----- dignity skill matrix: workstations, theory topics, plans, observations -----
    const WS = []; const wsNames = [['asm', 'Press-01', 3, true], ['asm', 'Torque Station', 2, false], ['wld', 'Spot Welder-1', 3, true], ['wld', 'MIG Cell', 2, false], ['mld', 'Moulding M/c 120T', 3, true], ['qa', 'Final Inspection', 2, true], ['mnt', 'Tool Room', 1, false], ['asm', 'Sub-assembly Bench', 1, false]];
    wsNames.forEach(([dk, n, c, crit], i) => WS.push({ id: put('workstations', `${pid}_ws_${i}`, { plantId: pid, code: `W${i + 1}`, name: n, tonnage: n.includes('120T') ? '120' : '', departmentId: dep[dk], sectionId: '', category: c, critical: crit, active: true }), dk, name: n, code: `W${i + 1}` }));
    const TT = ['Safety rules', 'Quality standards', 'Work instruction knowledge', 'Defect handling', '5S'].map((n, i) => ({ id: put('theoryTopics', `${pid}_tt_${i}`, { plantId: pid, name: n, departmentId: '', sectionId: '', category: 1 + (i % 3), active: true }), name: n }));
    let wn = 0, tn = 0, pn = 0;
    const base = e => ({ plantId: pid, employeeId: e.id, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, sectionId: e.sectionId || '' });
    for (const e of active.filter(x => x.category === 'Associates')) {
      const myWs = WS.filter(w => dep[w.dk] === e.departmentId);
      for (const w of myWs) { for (let b = 0; b < between(1, 4); b++) put('wsAssessments', `${pid}_wa_${++wn}`, { ...base(e), workstationId: w.id, workstationCode: w.code, workstationName: w.name, date: addDays(today, -between(5, 300)), score: Math.round(10 * between(700, 1000) / 10) / 10, type: pick(['Monthly observation', 'Initial qualification', 'Re-qualification']), remarks: '', assessedBy: 'demo', assessedByName: e.trainerName });
        if (chance(0.7)) put('msPlans', `${pid}_msp_${++pn}`, { ...base(e), workstationId: w.id, workstationCode: w.code, workstationName: w.name, month: addMonths(thisM, between(-2, 2)) }); }
      for (const t of TT) if (chance(0.8)) put('theoryAssessments', `${pid}_ta_${++tn}`, { ...base(e), topicId: t.id, topicName: t.name, date: addDays(today, -between(5, 300)), score: between(65, 100), type: 'Written test', remarks: '', assessedBy: 'demo', assessedByName: e.trainerName });
    }

    // ----- training need identification -----
    active.slice(8, 20).forEach((e, i) => { const m = pick(EX), st = i < 7 ? 'Identified' : i < 10 ? 'Planned' : 'Rejected'; put('trainingNeeds', `${e.id}__${m}`.replace(/\//g, '_'), { plantId: pid, departmentId: e.departmentId, employeeId: e.id, employeeCode: e.code, employeeName: e.name, topicKey: m, moduleId: m, topic: MOD[m].name, priority: pick(['High', 'Medium', 'Low']), trainingType: pick(['Internal', 'External']), status: st, identifiedBy: 'demo', identifiedByName: 'Demo Dept Head', identifiedDate: addDays(today, -between(3, 60)) }); });

    // ----- training requests (open house programs) -----
    ['Pending Approval', 'Approved', 'Rejected'].forEach((status, i) => {
      const team = active.filter(x => x.departmentId === dep.asm).slice(i * 2, i * 2 + 2); if (!team.length) return;
      put('trainingRequests', `${pid}_tr_${i}`, { plantId: pid, departmentId: dep.asm, title: ['Open house: GD&T basics', 'Open house: Lean manufacturing', 'Open house: Advanced moulding'][i], agency: 'Demo Training Institute', venue: 'Demo Hall', proposedDate: addDays(today, 20 + i * 10), fee: '', justification: 'Demo request', employeeIds: team.map(e => e.id), employees: team.map(e => ({ id: e.id, code: e.code, name: e.name })), status, requestedBy: 'demo', requestedByName: 'Demo Dept Head', requestedDate: addDays(today, -5), ...(status === 'Pending Approval' ? {} : { decidedByName: 'Demo Super Admin', decidedDate: addDays(today, -2), decisionRemarks: status === 'Rejected' ? 'Demo: budget not available' : '' }) });
    });

    { const team = active.filter(x => x.departmentId === dep.asm).slice(0, 2), when = addDays(today, 15);                    // one request already planned by the Plant Admin
      put('trainingPlans', `${pid}_pl_trq`, { plantId: pid, trainingId: `TR-${P.code}-OH1`, title: 'External: Open house – Kaizen workshop', categoryId: cat.quality, moduleId: '', departmentId: dep.asm, sectionId: '', trainingType: 'External', objective: 'Demo open house programme', plannedDate: when, plannedDuration: 6, actualDate: '', actualDuration: '', trainerName: 'Demo Training Institute', targetCount: team.length, numTrained: 0, method: 'Lecture', material: '', assessmentRequired: false, status: 'Planned', remarks: '' });
      put('trainingRequests', `${pid}_tr_3`, { plantId: pid, departmentId: dep.asm, title: 'Open house: Kaizen workshop', agency: 'Demo Training Institute', venue: 'Demo Hall', proposedDate: when, fee: '', justification: 'Demo request', employeeIds: team.map(e => e.id), employees: team.map(e => ({ id: e.id, code: e.code, name: e.name })), status: 'Planned', planId: `${pid}_pl_trq`, plannedDate: when, requestedBy: 'demo', requestedByName: 'Demo Dept Head', requestedDate: addDays(today, -12), decidedByName: 'Demo Super Admin', decidedDate: addDays(today, -9), decisionRemarks: '', plannedByName: 'Demo Plant Admin' }); }

    // ----- notification log (status Skipped, no addresses: nothing is ever sent) and audit trail -----
    [['trainingAssigned', 'New training assigned: Poka-Yoke Awareness'], ['trainingOverdue', 'Training overdue: Machine Safety'], ['assessmentFailed', 'Failed assessment: Quality Basics'], ['certificationCompleted', 'Certificate issued: Machine Safety'], ['effectivenessDue', 'Effectiveness review due'], ['refresherDue', 'Refresher training due: Fire Safety Awareness']]
      .forEach(([type, subject], i) => put('notifications', `${pid}_nt_${i}`, { plantId: pid, type, subject: `${subject} (demo)`, to: [], status: 'Skipped', error: 'Demo record – no e-mail is sent' }));
    [['CREATE', 'employees', 'Employee added'], ['CREATE', 'trainingPlans', 'Training planned'], ['UPDATE', 'trainingPlans', 'Actual date entered'], ['ASSESSMENT', 'trainingAssignments', 'Result recorded'], ['COMPLETE', 'trainingAssignments', 'Trainings completed'], ['UPDATE', 'certificates', 'Certificate approved'], ['CREATE', 'defectLearning', 'Defect recorded'], ['UPDATE', 'competencyRecords', 'Skill level approved']]
      .forEach(([action, entity, detail], i) => put('activityLogs', `${pid}_al_${i}`, { plantId: pid, userId: 'demo-data', userName: 'Demo Plant Admin', role: 'plantAdmin', action, entity, entityId: '', detail: `${detail} (demo)` }));

    // ----- effectiveness: reviews, external feedback and sheets -----
    const verdict = d => { const pairs = [['preLevel', 'postLevel', true], ['preScore', 'postScore', true], ['custDefBefore', 'custDefAfter', false], ['intRejBefore', 'intRejAfter', false]]; const v = []; for (const [b, a, hb] of pairs) { if (d[b] == null || d[a] == null) continue; const B = +d[b], Af = +d[a]; v.push(B === 0 ? (Af === 0 ? 0 : hb ? 100 : -100) : Math.round(1000 * (hb ? Af - B : B - Af) / Math.abs(B)) / 10); } if (!v.length) return { avg: null, verdict: 'Not Measured' }; const avg = Math.round(10 * v.reduce((s, x) => s + x, 0) / v.length) / 10; return { avg, verdict: avg >= 10 ? 'Effective' : avg > 0 ? 'Partially Effective' : 'Not Effective' }; };
    for (let i = 0; i < 12; i++) {
      const e = active[i + 2], m = pick(EX), pre = between(40, 70), d = { plantId: pid, planId: '', moduleName: MOD[m].name, employeeCode: e.code, employeeId: e.id, employeeName: e.name, departmentId: e.departmentId, reviewDate: addDays(today, -between(10, 250)), improvementArea: pick(['Quality', 'Safety', 'Productivity']), preLevel: between(1, 2), postLevel: between(2, 4), preScore: pre, postScore: Math.min(100, pre + between(-5, 35)), custDefBefore: between(2, 6), custDefAfter: between(0, 6), trainerRemarks: 'Demo review', deptHeadRemarks: '' };
      const v = verdict(d); put('effectivenessReviews', `${pid}_er_${i}`, { ...d, avgImprovement: v.avg, verdict: v.verdict });
    }
    for (let i = 0; i < 12; i++) {
      const e = active[i], td = addDays(today, -between(5, 100)), status = ['Pending', 'Pending', 'Trainee Submitted', 'HOD Rated', 'Closed', 'Pending'][i % 6], b = base(e);
      const fbId = `${pid}_xf_${i}`;
      put('externalFeedback', fbId, { ...b, topic: `External seminar ${i + 1}`, agency: 'Demo Training Institute', trainingDate: td, timeFrom: '09:00', timeTo: '17:00', venue: 'Demo Hall', address: 'Demo address', faculty: 'Demo Faculty', hiredAgency: '', contact: '', briefUp: 'Demo brief-up of the training.', materialReceived: 'Yes', materialFormat: 'Soft copy', certReceived: 'Yes', certFormat: 'Soft copy', materialInLibrary: 'Yes', certInHR: 'Yes', certInDMS: 'Yes', ...(i < 3 ? { imparted: 'Yes', furtherTo: 'Own department', furtherDate: addDays(td, 14), furtherFrom: '10:00', furtherTo2: '11:00', furtherDone: i === 0 ? addDays(today, -1) < addDays(td, 14) ? addDays(today, -1) : addDays(td, 14) : '' } : { imparted: 'No' }), remarks: '', status: 'Submitted', submittedAt: new Date(`${td}T17:30:00Z`).toISOString(), late: false, assignmentId: '', planId: '', traineeSign: { name: e.name, at: `${td}T17:30:00.000Z` } });
      put('effectivenessSheets', `${pid}_es_${i}`, { ...b, topic: `External seminar ${i + 1}`, faculty: 'Demo Faculty', trainingDate: td, dueDate: addDays(td, 90), source: 'External', status, feedbackId: fbId });
    }

    // ----- learning library -----
    [['Fire safety SOP', 'SOP'], ['Press operation work instruction', 'Work Instruction'], ['Customer quality alert – burr', 'Quality Alert'], ['Safety induction video', 'Training Video'], ['Poka-yoke examples', 'PowerPoint Presentation']].forEach(([t, c], i) => put('learningMaterials', `${pid}_lm_${i}`, { plantId: pid, title: `${t} (demo)`, category: c, scope: 'Plant', departmentId: '', version: '1.0', status: 'Active', moduleId: i === 0 ? M.fire : '', examId: '', revisionNote: '', description: 'Demo learning material – no file attached.', file: { name: `${t.replace(/\W+/g, '_')}.pdf`, url: samplePdf(`${t} (demo)`), path: '', size: 0, type: 'application/pdf' } }));

    // ----- defect-based learning -----
    let dn = 0;
    for (const k of months) for (const type of ['Customer Defect', 'Internal Rejection']) { if (!chance(type === 'Customer Defect' ? 0.55 : 0.8)) continue; dn++;
      const e1 = pick(active), e2 = pick(active), man = chance(0.6), dk = pick(DEPTS)[0];
      put('defectLearning', `${pid}_df_${pad(dn)}`, { plantId: pid, defectId: `DF-${P.code}-${pad(dn)}`, date: `${k}-${pad(between(2, 27), 2)}`, defectType: type, qty: between(1, 12), departmentId: dep[dk], process: pick(['Pressing', 'Welding', 'Assembly', 'Painting', 'Inspection']), customer: pick(['Customer A', 'Customer B', 'Customer C']), employeeCodes: `${e1.code}, ${e2.code}`, employeeIds: [...new Set([e1.id, e2.id])], description: pick(['Burr on edge', 'Wrong part fitted', 'Weld spatter', 'Dimension out of tolerance', 'Missing fastener']), rootCause: 'Operator unaware of the standard', corrective: 'Re-trained operator', preventive: 'Poka-yoke added', learning: 'Follow the work instruction strictly', manRelated: man, trainingRequired: man, trainingStatus: man ? pick(['Pending', 'In Progress', 'Completed']) : 'Not Required', effectiveness: pick(['Pending', 'Verified – Effective', 'Verified – Effective', 'Verified – Not Effective']), effectivenessRemarks: '' }); }

    // ----- manpower planning inputs (15 months + planned volume ahead) -----
    months.forEach((k, i) => {
      put('productionVolume', `${pid}__${k}`, { plantId: pid, month: k, volume: Math.round(9000 + i * 150 + r() * 600), plannedVolume: '', newModelSchedule: '', modelExtraOperators: 0, remarks: '' });
      ['L1', 'L2', 'L3', 'L4'].forEach((l, j) => { const req = [14, 18, 12, 6][j], avail = req - between(-1, 3); put('manpowerPlanning', `${pid}__${k}__${l}`, { plantId: pid, month: k, level: l, required: req, available: avail, bufferRequired: 2, bufferAvailable: between(0, 2), permanent: Math.round(avail * 0.7), temporary: avail - Math.round(avail * 0.7), stations: [6, 8, 5, 3][j], actionPlanned: avail < req && k === thisM ? 'Hire contract operators / cross-train' : '', actionOwner: avail < req && k === thisM ? 'HR' : '', actionTarget: avail < req && k === thisM ? addDays(today, 21) : '', actionStatus: avail < req ? 'Open' : 'Closed' }); });
      put('absenteeismRecords', `${pid}__${k}`, { plantId: pid, month: k, headcount: 100, workingDays: 26, absentManDays: between(110, 220), headcountPermanent: 70, absentPermanent: between(60, 130), headcountContract: 30, absentContract: between(40, 90) });
      put('attritionRecords', `${pid}__${k}`, { plantId: pid, month: k, headcount: 100, separations: between(1, 6) });
    });
    futureMonths.forEach((k, i) => put('productionVolume', `${pid}__${k}`, { plantId: pid, month: k, plannedVolume: 11500 + i * 300, newModelSchedule: i === 0 ? 'Demo model SOP' : '', modelExtraOperators: i === 0 ? 4 : 0, remarks: 'Customer projection' }));
  }
  return out;
}

/** standard drop-down lists (same ids as Master Settings → Defaults), added with the demo data when they are missing */
const DEFAULT_MASTERS = [
  ...[['Associates', 'Associate'], ['STAMAN', 'STAMAN'], ['Operator', 'Associate'], ['Supervisor', 'STAMAN'], ['Engineer', 'STAMAN'], ['Staff', 'STAMAN'], ['Trainee', 'Associate']].map(([n, group]) => [`seed_cat_${n.toLowerCase()}`, { type: 'employeeCategory', name: n, group }]),
  ...['Process', 'Quality', 'Safety', 'Maintenance'].map(n => [`seed_skill_${n.toLowerCase()}`, { type: 'skillCategory', name: n }]),
  ...[['Monthly', 30], ['Quarterly', 90], ['Half-yearly', 180], ['Yearly', 365]].map(([n, days]) => [`seed_freq_${n.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, { type: 'trainingFrequency', name: n, days }])
];

/** a one-page PDF with the title, so that "View" opens something for every demo library item */
function samplePdf(title) {
  const t = title.replace(/[^\x20-\x7e]/g, '-').replace(/[\\()]/g, ' ');
  const text = `BT /F1 20 Tf 60 760 Td (${t}) Tj /F1 12 Tf 0 -36 Td (Demo learning material for testing. Replace it with your own file.) Tj ET`;
  const obj = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>', `<</Length ${text.length}>>stream\n${text}\nendstream`];
  let pdf = '%PDF-1.4\n'; const at = obj.map((o, i) => { const n = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; });
  const x = pdf.length; pdf += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return `data:application/pdf;base64,${Buffer.from(pdf, 'latin1').toString('base64')}`;
}

/** every collection that can hold plant-scoped records (used when clearing); `users` is deliberately NOT listed – logins are never deleted automatically */
const CLEAR_COLLECTIONS = ['trainingRequests', 'trainingAssignments', 'trainingAttendance', 'trainingPlans', 'trainingNeeds', 'trainingModules', 'trainingCategories', 'assessments', 'assessmentKeys', 'assessmentResults',
  'certificates', 'competencyRecords', 'skillMatrices', 'workstations', 'theoryTopics', 'theoryAssessments', 'wsAssessments', 'msPlans', 'effectivenessReviews', 'effectivenessSheets', 'externalFeedback',
  'learningMaterials', 'defectLearning', 'productionVolume', 'manpowerPlanning', 'absenteeismRecords', 'attritionRecords', 'examSessions', 'attendanceDaily', 'attendanceKeys', 'empCodeConfig',
  'employees', 'sections', 'departments', 'designations', 'masters', 'notifications', 'activityLogs'];

module.exports = { build, DEFAULT_MASTERS, DEMO_PREFIX, DEMO_PLANTS, isDemoPlant, CLEAR_COLLECTIONS, PLANTS };
