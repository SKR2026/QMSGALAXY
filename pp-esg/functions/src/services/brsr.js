'use strict';
// Business Responsibility and Sustainability Report (SEBI BRSR layout).
// Figures come from finally approved data for the selected and the previous year.
// Everything the KPIs cannot supply is typed by the Super Admin, and shows "Not reported" until then.
const ExcelJS = require('exceljs');
const { jsPDF } = require('jspdf');
const { autoTable } = require('jspdf-autotable');
const { COL, ROLES } = require('../core/constants');
const u = require('../core/util');
const periods = require('../core/periods');
const c = require('./common');
const q = require('./queries');

/* ---------- Line definitions ---------- */
const sum = (label, unit, codes, o = {}) => ({ label, unit, codes: [].concat(codes), ...o });
const calc = (label, unit, fn) => ({ label, unit, fn });
const item = (no, title, lines = []) => ({ no, title, lines });

const gender = (label, prefix) => [['M', 'male'], ['F', 'female']].map(([g, sex]) => sum(`${label}, ${sex}`, 'Nos', `${prefix}${g}`));
const WORKFORCE = [['EP', 'Permanent employees'], ['ET', 'Other than permanent employees'], ['WP', 'Permanent workers'], ['WT', 'Other than permanent workers']]
  .flatMap(([k, label]) => gender(label, `WFC-${k}`));

const turnover = (label, who, g) => calc(label, '%', (d) => {
  const exits = d.value(`TRN-${who}${g}`), counts = [d.opening(`WFO-${who}${g}`), d.value(`WFC-${who}${g}`)].filter((v) => v !== null);
  const average = counts.length ? counts.reduce((a, b) => a + b, 0) / counts.length : 0;
  return exits === null || !average ? null : (exits / average) * 100;
});
const returnRate = (label, who, g) => calc(label, '%', (d) => {
  const due = d.value(`PL-${who}DUE${g}`), back = d.value(`PL-${who}RET${g}`);
  return !due || back === null ? null : (back / due) * 100;
});
const perCrore = (label, unit, amount) => calc(label, `${unit} per INR crore`, (d) => {
  const total = amount(d);
  return total === null || !d.turnover ? null : total / d.turnover;
});
const water = (d) => d.value('ENV-009');
const scope = (n) => (d) => d.converted('ghg', (f) => f.scope === n);
const allEnergy = (d) => d.converted('energy', () => true);

const SECTION_A = [
  item('1-15', 'Details of the listed entity (CIN, year of incorporation, addresses, contacts, stock exchanges, paid-up capital, reporting boundary, assurance)'),
  item('16-17', 'Business activities and products or services'),
  item('18-19', 'Plants, offices and markets served', [calc('Plants in this report', 'Nos', (d) => d.plants)]),
  item('20', 'Employees and workers at the end of the year', WORKFORCE),
  item('21', 'Participation and representation of women (Board and key management personnel)'),
  item('22', 'Turnover rate for permanent employees and workers', [turnover('Permanent employees, male', 'EP', 'M'), turnover('Permanent employees, female', 'EP', 'F'),
    turnover('Permanent workers, male', 'WP', 'M'), turnover('Permanent workers, female', 'WP', 'F')]),
  item('23', 'Holding, subsidiary and associate companies, and joint ventures'),
  item('24', 'CSR details', [sum('CSR expenditure', 'INR lakh', 'SOC-017')]),
  item('25', 'Complaints and grievances under the nine principles', [sum('Grievances unresolved', 'Count', 'GOV-013'), sum('Business ethics complaints', 'Count', 'GOV-003')]),
  item('26', 'Material responsible business conduct issues: risks and opportunities'),
];
const SECTION_B = [
  '1. Policy coverage of each principle, Board approval and web link', '2. Whether the policies are translated into procedures', '3. Whether the policies extend to value chain partners',
  '4. National and international codes, certifications and standards adopted', '5. Specific commitments, goals and targets with timelines', '6. Performance against those commitments, goals and targets',
  '7. Statement by the director responsible for the report', '8. Highest authority responsible for the Business Responsibility policies', '9. Board committee or director responsible for sustainability decisions',
  '10. Details of review of the principles by the company', '11. Independent assessment of the policies by an external agency', '12. Reasons if any principle is not covered by a policy',
].map((t) => item(t.split('.')[0], t.replace(/^\d+\. /, '')));

const PRINCIPLES = [
  ['Integrity, ethics, transparency and accountability', [
    item(1, 'Training and awareness coverage on the Principles', [sum('Employees trained on anti-corruption', 'Nos', 'ETH-EMN'), sum('Business partners trained', 'Nos', 'ETH-BPN'), sum('Governance body members trained', 'Nos', 'ETH-GBN')]),
    item(2, 'Fines, penalties and settlements', [sum('Fines and settlements for corruption', 'INR', 'ETH-FINE')]),
    item(3, 'Appeals or revisions against those actions'), item(4, 'Anti-corruption or anti-bribery policy'),
    item(5, 'Disciplinary action for bribery or corruption', [sum('Board of directors', 'Nos', 'ETH-DBRD'), sum('Key managerial personnel', 'Nos', 'ETH-DKMP'), sum('Employees', 'Nos', 'ETH-DEMP'), sum('Workers', 'Nos', 'ETH-DWRK')]),
    item(6, 'Conflict of interest complaints'), item(7, 'Corrective action on penalties, corruption and conflicts'), item(8, 'Number of days of accounts payable'), item(9, 'Openness of business'),
  ]],
  ['Sustainable and safe goods and services', [
    item(1, 'R&D and capital expenditure on environmental and social improvements'), item(2, 'Sustainable sourcing procedures and share of inputs'),
    item(3, 'Reclaiming products for reuse, recycling and disposal at end of life'), item(4, 'Extended Producer Responsibility'),
  ]],
  ['Well-being of employees and workers', [
    item(1, 'Well-being measures and spending', [sum('Permanent employees with health insurance', 'Nos', 'BEN-HIP'), sum('Temporary employees with health insurance', 'Nos', 'BEN-HIT'),
      sum('Permanent employees with maternity benefits', 'Nos', 'BEN-MATP'), sum('Temporary employees with maternity benefits', 'Nos', 'BEN-MATT'), sum('Well-being spending', 'INR', 'HRD-WELL'),
      calc('Well-being spending as share of turnover', '%', (d) => (d.value('HRD-WELL') === null || !d.turnover ? null : (d.value('HRD-WELL') / (d.turnover * 1e7)) * 100))]),
    item(2, 'Retirement benefits'), item(3, 'Accessibility of workplaces'), item(4, 'Equal opportunity policy'),
    item(5, 'Return to work after parental leave', [returnRate('Employees returned, male', 'E', 'M'), returnRate('Employees returned, female', 'E', 'F'), returnRate('Workers returned, male', 'W', 'M'), returnRate('Workers returned, female', 'W', 'F')]),
    item(6, 'Grievance mechanisms'), item(7, 'Membership of associations or unions'),
    item(8, 'Training on health and safety and skill upgradation', [sum('Training hours', 'Hours', 'SOC-006'), sum('Health and safety training hours', 'Hours', 'SOC-008')]),
    item(9, 'Performance and career development reviews', [sum('Employees reviewed', 'Nos', 'TRD-REVE'), sum('Workers reviewed', 'Nos', 'TRD-REVW')]),
    item(10, 'Health and safety management system', [sum('People covered', 'Nos', 'HS-OHSMS')]),
    item(11, 'Safety related incidents', [sum('Lost time injury frequency rate', 'per million man-hours', 'SOC-009'), sum('Total recordable incident rate', 'per million man-hours', 'SOC-010'),
      sum('Fatalities', 'Count', 'SOC-011'), sum('Near-miss reports', 'Count', 'SOC-012')]),
    item(12, 'Measures for a safe and healthy workplace'), item(13, 'Complaints by employees and workers', [sum('Health and safety complaints', 'Nos', 'HS-COMP')]),
    item(14, 'Health, safety and working condition assessments'), item(15, 'Corrective action on safety incidents and risks'),
  ]],
  ['Responsiveness to stakeholders', [item(1, 'How key stakeholder groups are identified'), item(2, 'Key stakeholder groups and how often they are engaged')]],
  ['Human rights', [
    item(1, 'Training on human rights issues and policies', [sum('Security personnel trained in human rights', 'Nos', 'HRT-SEC')]),
    item(2, 'Minimum wages', [sum('Permanent employees paid the minimum wage', 'Nos', 'HRD-MWEP'), sum('Permanent employees paid above it', 'Nos', 'HRD-MWMP'),
      sum('Temporary employees paid the minimum wage', 'Nos', 'HRD-MWET'), sum('Temporary employees paid above it', 'Nos', 'HRD-MWMT')]),
    item(3, 'Median remuneration and gross wages paid to females', [sum('Gross wages paid to females', 'INR', 'DIV-FWAGE'), sum('Female share of gross wages', '%', 'DIV-FWPCT')]),
    item(4, 'Focal point for human rights impacts'), item(5, 'Grievance mechanisms for human rights issues'),
    item(6, 'Complaints by employees and workers', [['2', 'Discrimination'], ['3', 'Child labour'], ['4', 'Forced labour'], ['5', 'Wages'], ['6', 'Other']].map(([n, label]) => sum(label, 'Nos', `HRT-C${n}`))),
    item(7, 'Complaints under the POSH Act, 2013', [sum('Sexual harassment complaints', 'Nos', 'HRT-C1')]),
    item(8, 'Protection of complainants against retaliation'), item(9, 'Human rights terms in business agreements and contracts'),
    item(10, 'Assessments of plants and offices', ['Sexual harassment', 'Discrimination', 'Child labour', 'Forced labour', 'Wages', 'Other'].map((label, i) => sum(label, 'Nos assessed', `HRT-A${i + 1}`))),
    item(11, 'Corrective action from those assessments'),
  ]],
  ['Protecting and restoring the environment', [
    item(1, 'Energy consumption and intensity', [
      calc('Renewable energy', 'GJ', (d) => d.converted('energy', (f) => f.renewable)),
      calc('Electricity, non-renewable', 'GJ', (d) => d.converted('energy', (f) => !f.renewable && f.scope === 2)),
      calc('Fuel, non-renewable', 'GJ', (d) => d.converted('energy', (f) => !f.renewable && f.scope !== 2)),
      calc('Total energy from source figures', 'GJ', allEnergy), sum('Total energy as reported (ENV-001)', 'GJ', 'ENV-001'), perCrore('Energy intensity', 'GJ', allEnergy)]),
    item(2, 'Designated consumers under the PAT scheme'),
    item(3, 'Water withdrawal, consumption and intensity', [sum('Ground water withdrawn', 'kL', 'WAT-GW'), sum('Third party water withdrawn', 'kL', 'WAT-TP'), sum('Total withdrawal', 'kL', ['WAT-GW', 'WAT-TP']),
      sum('Water consumption', 'kL', 'ENV-009'), perCrore('Water intensity', 'kL', water)]),
    item(4, 'Water discharge', [sum('To surface water', 'kL', 'WAT-DSW'), sum('To ground water', 'kL', 'WAT-DGW'), sum('Total discharge', 'kL', ['WAT-DSW', 'WAT-DGW']), sum('Wastewater discharge as reported (ENV-011)', 'kL', 'ENV-011')]),
    item(5, 'Zero Liquid Discharge'),
    item(6, 'Air emissions other than greenhouse gases', ['NOX', 'SOX', 'PM', 'POP', 'VOC'].map((k) => sum(k === 'NOX' ? 'NOx' : k === 'SOX' ? 'SOx' : k, 'MT', `AIR-${k}`))),
    item(7, 'Scope 1 and Scope 2 greenhouse gas emissions and intensity', [calc('Scope 1 from source figures', 'tCO2e', scope(1)), calc('Scope 2 from source figures', 'tCO2e', scope(2)),
      sum('Scope 1 as reported (ENV-005)', 'tCO2e', 'ENV-005'), sum('Scope 2 as reported (ENV-006)', 'tCO2e', 'ENV-006'),
      perCrore('Scope 1 and 2 intensity from source figures', 'tCO2e', (d) => d.converted('ghg', (f) => f.scope === 1 || f.scope === 2))]),
    item(8, 'Projects to reduce greenhouse gas emissions'),
    item(9, 'Waste generated, recovered and disposed of', [sum('Plastic waste', 'kg', 'WST-PLAS'), sum('E-waste', 'kg', 'WST-EWST'), sum('Hazardous waste', 'MT', 'ENV-012'), sum('Non-hazardous waste', 'MT', 'ENV-013'),
      sum('Total hazardous and non-hazardous', 'MT', ['ENV-012', 'ENV-013']), sum('Recycled', 'MT', 'WST-RECY'), sum('Reused or recovered', 'MT', 'WST-REUS'),
      sum('Incinerated', 'MT', 'WST-INCN'), sum('Landfilled', 'MT', 'WST-LFIL'), sum('Other disposal', 'MT', 'WST-OTHD')]),
    item(10, 'Waste management practices and hazardous chemicals'), item(11, 'Operations in ecologically sensitive areas'), item(12, 'Environmental impact assessments'), item(13, 'Compliance with environmental laws'),
  ]],
  ['Responsible public policy advocacy', [item(1, 'Affiliations with trade and industry associations'), item(2, 'Corrective action on anti-competitive conduct')]],
  ['Inclusive growth and equitable development', [item(1, 'Social impact assessments'), item(2, 'Rehabilitation and resettlement'), item(3, 'Community grievance mechanisms'),
    item(4, 'Inputs sourced from MSMEs and within India'), item(5, 'Job creation in smaller towns')]],
  ['Responsible engagement with consumers', [item(1, 'Consumer complaints and feedback mechanisms'), item(2, 'Products carrying environmental, safety and disposal information'), item(3, 'Consumer complaints'),
    item(4, 'Product recalls for safety'), item(5, 'Cyber security and data privacy policy'), item(6, 'Corrective action on advertising, cyber security and recalls'),
    item(7, 'Data breaches', [sum('Data privacy and security breaches', 'Count', 'GOV-010')])]],
];

const SECTIONS = [
  { key: 'A', title: 'Section A: General disclosures', items: SECTION_A.map((i) => ({ ...i, id: `A${i.no}` })) },
  { key: 'B', title: 'Section B: Management and process disclosures', items: SECTION_B.map((i) => ({ ...i, id: `B${i.no}` })) },
  ...PRINCIPLES.map(([name, items], n) => ({ key: `P${n + 1}`, title: `Section C, Principle ${n + 1}: ${name}`, items: items.map((i) => ({ ...i, id: `P${n + 1}E${i.no}` })) })),
];
const IDS = new Set(SECTIONS.flatMap((s) => s.items.map((i) => i.id)));

/* ---------- Figures for one year ---------- */
const round = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);

async function yearData(ctx, f, year, factors, turnoverCrore) {
  const rows = await q.rows(ctx, { demo: f.demo, year, plantId: f.plantId });
  const byCode = new Map();
  rows.forEach((r) => { const code = String(r.kpiCode).replace(/^DEMO-/, ''); byCode.set(code, [...(byCode.get(code) || []), r]); });
  const set = (code) => byCode.get(code) || [];
  const value = (code) => q.consolidate(set(code)).actual;
  return {
    value, set, turnover: turnoverCrore,
    // Opening head count of a year is the first month's figure, not the latest.
    opening: (code) => q.consolidate(set(code).map((r) => ({ ...r, aggregation: 'first' }))).actual,
    plants: new Set(rows.map((r) => r.plantId)).size || null,
    converted(measure, test) {
      let total = null;
      for (const r of rows) {
        if (r.status !== 'APPROVED' || typeof r.value !== 'number') continue;
        const factor = factors.filter((x) => x.kpiId === r.kpiId && x.unit === r.unit && x.from <= r.periodEnd).sort((a, b) => b.from.localeCompare(a.from))[0];
        if (factor && typeof factor[measure] === 'number' && test(factor)) total = (total || 0) + r.value * factor[measure];
      }
      return total;
    },
  };
}

function lineValue(line, data) {
  if (line.fn) return { value: round(line.fn(data)), approved: 0, assigned: 0 };
  let value = null, approved = 0, assigned = 0;
  for (const code of line.codes) {
    const x = q.consolidate(data.set(code));
    approved += x.count; assigned += x.total;
    if (x.actual !== null) value = value === null ? x.actual : typeof value === 'number' ? value + x.actual : value;
  }
  return { value: round(value), approved, assigned };
}

const recordId = (f) => `${f.demo ? 'demo-' : ''}${f.year}`;

async function build(ctx, f) {
  c.requireRole(ctx, ROLES.SUPER, ROLES.MGMT, ROLES.PLANT);
  const company = await c.companySettings(ctx);
  const year = Number(f.year) || periods.fiscalYearOf(u.todayIST(ctx.now()).slice(0, 7), company.fiscalYearStart);
  const filter = { demo: !!f.demo, plantId: f.plantId || undefined, year };
  const [saved, before, factors] = await Promise.all([ctx.store.get(COL.brsr, recordId(filter)), ctx.store.get(COL.brsr, recordId({ ...filter, year: year - 1 })), ctx.store.query(COL.factors)]);
  // Turnover is for the whole company, so intensities are not shown for a single plant or a partial view.
  const companyWide = !filter.plantId && c.visiblePlants(ctx.user) === null;
  const turnoverOf = (doc) => (companyWide && doc?.turnover ? doc.turnover : null);
  const [now, prev] = await Promise.all([yearData(ctx, filter, year, factors, turnoverOf(saved)), yearData(ctx, filter, year - 1, factors, turnoverOf(before))]);
  const sections = SECTIONS.map((s) => ({ key: s.key, title: s.title, items: s.items.map((i) => {
    const lines = i.lines.map((line) => {
      const a = lineValue(line, now), b = lineValue(line, prev);
      return { label: line.label, unit: line.unit, current: a.value, previous: b.value, note: a.assigned > a.approved ? `${a.approved} of ${a.assigned} entries approved` : '' };
    });
    const response = saved?.responses?.[i.id] || '';
    return { id: i.id, no: i.no, title: i.title, lines, response, reported: !!response || lines.some((l) => l.current !== null) };
  }) }));
  const items = sections.flatMap((s) => s.items);
  const coverage = filter.plantId ? (await ctx.store.get(COL.plants, filter.plantId))?.name : companyWide ? 'All plants' : 'Your plants';
  const fy = (y) => (company.fiscalYearStart === 1 ? `${y}` : `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`);
  return { company: company.name, logo: company.logo, year, period: fy(year), previousPeriod: fy(year - 1), coverage, demo: filter.demo,
    turnover: saved?.turnover ?? null, sections, reported: items.filter((i) => i.reported).length, total: items.length };
}

async function save(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const year = u.num(d.year, 'Reporting year');
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw u.bad('Reporting year is not valid.');
  const id = recordId({ demo: !!d.demo, year });
  const previous = await ctx.store.get(COL.brsr, id);
  const responses = { ...(previous?.responses || {}) };
  for (const [key, text] of Object.entries(d.responses || {})) {
    if (!IDS.has(key)) throw u.bad('Unknown BRSR item.');
    responses[key] = u.str(text, 'Response', { required: false, max: 4000 });
  }
  let turnover = previous?.turnover ?? null;
  if (d.turnover !== undefined) {
    turnover = u.num(d.turnover, 'Turnover', { required: false });
    if (turnover !== null && turnover <= 0) throw u.bad('Turnover must be above zero.');
  }
  await ctx.store.set(COL.brsr, id, { year, isDemo: !!d.demo, responses, turnover, updatedBy: ctx.user.name, updatedAt: ctx.now().toISOString() });
  await c.audit(ctx, 'BRSR_UPDATE', { recordId: id, next: { items: Object.keys(d.responses || {}), turnover } });
  return { ok: true };
}

/* ---------- Export ---------- */
const safe = (v) => (typeof v === 'string' && /^[=+@\t\r]|^-.+/.test(v) ? `'${v}` : v);
const latin = (v) => String(v).replace(/[₂]/g, '2').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/₹/g, 'Rs ').replace(/[^\x20-\xFF\n]/g, '?');
const cell = (v) => (v === null || v === undefined ? '-' : v);
const HEAD = (r) => ['No.', 'Disclosure', 'Unit', r.period, r.previousPeriod, 'Response / remarks'];
function body(section) {
  return section.items.flatMap((i) => [
    [i.no, i.title, '', '', '', i.response || (i.reported ? '' : 'Not reported')],
    ...i.lines.map((l) => ['', `   ${l.label}`, l.unit, cell(l.current), cell(l.previous), l.note]),
  ]);
}
const subtitle = (ctx, r) => `${r.period} | Coverage: ${r.coverage} | Finally approved data only | ${r.reported} of ${r.total} items reported | Generated by ${ctx.user.name} on ${ctx.now().toISOString().slice(0, 10)}`;
const title = (r) => `${r.demo ? 'DEMO DATA - ' : ''}Business Responsibility and Sustainability Report`;

async function excel(ctx, r) {
  const wb = new ExcelJS.Workbook();
  for (const s of r.sections) {
    const ws = wb.addWorksheet(s.key.length === 1 ? `Section ${s.key}` : `Principle ${s.key.slice(1)}`);
    ws.addRow([safe(r.company)]).font = { bold: true, size: 14 };
    ws.addRow([title(r)]).font = { bold: true };
    ws.addRow([subtitle(ctx, r)]);
    ws.addRow([s.title]).font = { bold: true };
    const head = ws.addRow(HEAD(r));
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.eachCell((x) => { x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2545' } }; });
    body(s).forEach((row) => { ws.addRow(row.map(safe)).alignment = { wrapText: true, vertical: 'top' }; });
    [8, 60, 18, 16, 16, 60].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function pdf(ctx, r) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), navy = [11, 37, 69];
  doc.setFontSize(15).setTextColor(...navy).text(latin(r.company), 12, 14);
  doc.setFontSize(12).text(latin(title(r)), 12, 21);
  doc.setFontSize(8).setTextColor(60).text(latin(subtitle(ctx, r)), 12, 27);
  let y = 33;
  for (const s of r.sections) {
    if (y > H - 35) { doc.addPage(); y = 14; }
    doc.setFontSize(10).setTextColor(...navy).text(latin(s.title), 12, y);
    autoTable(doc, { startY: y + 2, head: [HEAD(r)], body: body(s).map((row) => row.map(latin)), styles: { fontSize: 7, cellPadding: 1.3, overflow: 'linebreak' },
      headStyles: { fillColor: navy }, margin: { left: 12, right: 12 }, columnStyles: { 0: { cellWidth: 11 }, 1: { cellWidth: 82 }, 2: { cellWidth: 28 }, 3: { cellWidth: 25 }, 4: { cellWidth: 25 } } });
    y = doc.lastAutoTable.finalY + 8;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(7).setTextColor(120).text(`Page ${i} of ${pages}`, W - 12, H - 5, { align: 'right' }); }
  return Buffer.from(doc.output('arraybuffer'));
}

async function exportBrsr(ctx, f) {
  const format = u.oneOf(f.format, ['xlsx', 'pdf'], 'Format');
  const report = await build(ctx, f);
  const buf = format === 'xlsx' ? await excel(ctx, report) : pdf(ctx, report);
  await c.audit(ctx, 'DATA_EXPORT', { plantId: f.plantId, next: { report: 'brsr', format, period: report.period } });
  return { name: `${report.demo ? 'DEMO-' : ''}BRSR-FY${report.year}.${format}`, base64: buf.toString('base64') };
}

module.exports = { build, save, exportBrsr, SECTIONS };
