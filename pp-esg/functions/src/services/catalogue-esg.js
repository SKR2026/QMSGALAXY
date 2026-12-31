'use strict';
// Data KPIs behind the graphs in QSY-F-11A (Objectives QMS / ESG Graphs List).
// Only the figures that must be typed in are here. "By location", monthly, quarterly and yearly
// views, pie charts, energy (GJ), GHG (tCO2e) and hire/turnover rates are calculated from them.
// `subcategory` is the sub-menu; `charts` puts a KPI into a pie chart as "Chart name=Slice".
const out = [];
function add(code, name, category, subcategory, unit, o = {}) {
  const { charts = [], ...rest } = o;
  out.push({
    code, name, category, subcategory, unit, charts: charts.map(([group, part]) => ({ group, part })),
    brsrRef: '', framework: 'Custom', valueType: 'number', direction: 'higher', frequency: 'monthly', description: '',
    mandatory: true, evidenceRequired: false, ...rest,
  });
}
const low = { direction: 'lower' }, closing = { aggregation: 'last' };
const SEX = [['M', 'Male'], ['F', 'Female']];

/* ---------- Environment ---------- */
for (const [code, name, unit, part] of [['ENG-ELEC', 'Electricity purchased', 'kWh', 'Electricity'], ['ENG-DSL', 'Diesel consumed', 'KL', 'Diesel'],
  ['ENG-PET', 'Petrol consumed', 'KL', 'Petrol'], ['ENG-LPG', 'LPG consumed', 'kg', 'LPG'], ['ENG-PNG', 'PNG consumed', 'SCM', 'PNG'], ['ENG-SOL', 'Solar energy consumed', 'kWh', 'Solar']]) {
  add(code, name, 'E', 'Energy Consumption', unit, part === 'Solar' ? {} : low);
}
add('WAT-GW', 'Ground water withdrawal', 'E', 'Water', 'kL', { ...low, charts: [['Water withdrawal by source', 'Ground water']] });
add('WAT-TP', 'Third-party water withdrawal', 'E', 'Water', 'kL', { ...low, charts: [['Water withdrawal by source', 'Third party']] });
add('WAT-DSW', 'Water discharge to surface water', 'E', 'Water', 'kL', { ...low, charts: [['Water discharge', 'Surface water']] });
add('WAT-DGW', 'Water discharge to ground water', 'E', 'Water', 'kL', { ...low, charts: [['Water discharge', 'Ground water']] });
for (const [code, part, unit] of [['PLAS', 'Plastic', 'kg'], ['CBOX', 'Corrugated box', 'kg'], ['BARL', 'Discarded barrels', 'kg'], ['ESLG', 'Electroplating sludge', 'kg'],
  ['EWST', 'E-waste', 'kg'], ['FOOD', 'Food waste', 'kg'], ['PSLG', 'Painting process sludge', 'kg'], ['POLY', 'Polythene', 'kg'], ['UOIL', 'Used oil', 'L']]) {
  add(`WST-${code}`, `${part} generated`, 'E', 'Waste', unit, { ...low, charts: [['Waste by type', part]] });
}
add('WST-RECY', 'Waste recycled', 'E', 'Waste', 'MT', { charts: [['Waste diverted from disposal', 'Recycled']] });
add('WST-REUS', 'Waste reused or recovered', 'E', 'Waste', 'MT', { charts: [['Waste diverted from disposal', 'Reused / recovered']] });
add('WST-INCN', 'Waste incinerated', 'E', 'Waste', 'MT', { ...low, charts: [['Waste disposal by method', 'Incineration']] });
add('WST-LFIL', 'Waste sent to landfill', 'E', 'Waste', 'MT', { ...low, charts: [['Waste disposal by method', 'Landfill']] });
add('WST-OTHD', 'Waste disposed by other methods', 'E', 'Waste', 'MT', { ...low, charts: [['Waste disposal by method', 'Other']] });
for (const [code, name] of [['PM', 'Particulate matter (PM)'], ['NOX', 'Nitrogen oxides (NOx)'], ['SOX', 'Sulphur oxides (SOx)'], ['POP', 'Persistent organic pollutants (POP)'], ['VOC', 'Volatile organic compounds (VOC)']]) {
  add(`AAQ-${code}`, `Ambient air: ${name}`, 'E', 'Ambient Air Quality', 'mg/m3', { ...low, aggregation: 'average' });
  add(`AIR-${code}`, `Air emissions: ${name}`, 'E', 'Air Emissions', 'MT', { ...low, charts: [['Air emissions by pollutant', code === 'NOX' ? 'NOx' : code === 'SOX' ? 'SOx' : code]] });
}
add('OPS-SOLD', 'Products sold', 'E', 'Operational Metrics', 'Nos');

/* ---------- Social: head count, hires, exits ---------- */
const WHO = [['E', 'Employees', 'employee'], ['W', 'Workers', 'worker']];
const lc = (s) => s.toLowerCase();
for (const [w, who, one] of WHO) for (const [t, type] of [['P', 'Permanent'], ['T', 'Other than permanent']]) for (const [g, sex] of SEX) {
  const tail = `${lc(type)} ${lc(who)}, ${lc(sex)}`;
  add(`WFC-${w}${t}${g}`, `Closing head count: ${tail}`, 'S', 'Work Force (Cl, HC)', 'Nos', { ...closing, charts: [[`${who} by gender`, sex], [`${type} ${lc(who)} by gender`, sex]] });
  add(`WFO-${w}${t}${g}`, `Opening head count: ${tail}`, 'S', 'Work Force (Op, HC)', 'Nos', { aggregation: 'first', charts: [[`Opening ${lc(who)} by gender`, sex], [`Opening ${lc(type)} ${lc(who)} by gender`, sex]] });
}
for (const [w, who, one] of WHO) for (const [t, type] of [['P', 'Permanent'], ['T', 'Temporary']]) for (const [g, sex] of SEX) {
  const tail = `${lc(type)} ${lc(who)}, ${lc(sex)}`;
  add(`HIR-${w}${t}${g}`, `New hires: ${tail}`, 'S', 'Hires and Turnover', 'Nos', { charts: [[`${one[0].toUpperCase()}${one.slice(1)} hires by gender`, sex], [`${type} ${one} hires by gender`, sex]] });
  add(`TRN-${w}${t}${g}`, `Exits: ${tail}`, 'S', 'Hires and Turnover', 'Nos', { ...low, charts: [[`${one[0].toUpperCase()}${one.slice(1)} turnover by gender`, sex], [`${type} ${one} turnover by gender`, sex]] });
}
[['1', 'below 30 years'], ['2', '30 to 50 years'], ['3', 'above 50 years']].forEach(([n, part]) => add(`HIR-AGE${n}`, `Employee hires aged ${part}`, 'S', 'Hires and Turnover', 'Nos', { charts: [['Employee hires by age group', part]] }));
[['1', 'Junior'], ['2', 'Middle'], ['3', 'Senior']].forEach(([n, part]) => add(`HIR-LVL${n}`, `Employee hires: ${lc(part)} level`, 'S', 'Hires and Turnover', 'Nos', { charts: [['Employee hires by level', part]] }));

/* ---------- Social: benefits, HR development, safety, training, diversity, human rights ---------- */
const TYPE = [['P', 'Permanent'], ['T', 'Temporary']];
for (const [t, type] of TYPE) {
  add(`BEN-HI${t}`, `${type} employees covered under health insurance`, 'S', 'Employees and Workers Benefits', 'Nos', { ...closing, charts: [['Health insurance cover', type]] });
  add(`BEN-MAT${t}`, `${type} employees covered under maternity benefits`, 'S', 'Employees and Workers Benefits', 'Nos', { ...closing, charts: [['Maternity benefit cover', type]] });
  add(`HRD-MWE${t}`, `${type} employees paid equal to minimum wage`, 'S', 'Human Resource Development', 'Nos', { ...closing, charts: [[`${type} employees by wage level`, 'Equal to minimum']] });
  add(`HRD-MWM${t}`, `${type} employees paid more than minimum wage`, 'S', 'Human Resource Development', 'Nos', { ...closing, charts: [[`${type} employees by wage level`, 'More than minimum']] });
}
for (const [w, who] of [['E', 'Employees'], ['W', 'Workers']]) {
  add(`PL-${w}ENT`, `${who} entitled to parental leave`, 'S', 'Human Resource Development', 'Nos', closing);
  add(`PL-${w}TOK`, `${who} who took parental leave`, 'S', 'Human Resource Development', 'Nos');
  for (const [g, sex] of SEX) {
    add(`PL-${w}DUE${g}`, `${who} due to return after parental leave, ${lc(sex)}`, 'S', 'Human Resource Development', 'Nos', { charts: [[`${who} due to return from parental leave`, sex]] });
    add(`PL-${w}RET${g}`, `${who} who returned after parental leave, ${lc(sex)}`, 'S', 'Human Resource Development', 'Nos', { charts: [[`${who} returned from parental leave`, sex]] });
  }
}
add('HRD-WELL', 'Employee and worker well-being investment', 'S', 'Human Resource Development', 'INR');
add('HS-OHSMS', 'People covered by the health and safety management system', 'S', 'Health & Safety', 'Nos', closing);
add('HS-COMP', 'Health and safety complaints', 'S', 'Health & Safety', 'Nos', low);
add('TRD-REVE', 'Employees receiving performance and career development reviews', 'S', 'Training & Development', 'Nos', closing);
add('TRD-REVW', 'Workers receiving performance and career development reviews', 'S', 'Training & Development', 'Nos', closing);
add('TRD-COST', 'Employee training and development cost', 'S', 'Training & Development', 'INR');
add('DIV-FWAGE', 'Female gross wages', 'S', 'Diversity and Equal Opportunity', 'INR');
add('DIV-FWPCT', 'Female share of total gross wages', 'S', 'Diversity and Equal Opportunity', '%', {
  valueType: 'percent', formula: 'female / total * 100', inputs: [{ key: 'female', label: 'Female gross wages (INR)' }, { key: 'total', label: 'Total gross wages (INR)' }],
});
const HR = ['Sexual harassment', 'Discrimination', 'Child labour', 'Forced labour', 'Wages', 'Other'];
HR.forEach((t, i) => add(`HRT-A${i + 1}`, `Plants and offices assessed: ${lc(t)}`, 'S', 'Human Rights', 'Nos', { ...closing, charts: [['Human rights assessments by type', t]] }));
['By the organisation', 'By a third party', 'By a statutory authority'].forEach((t, i) => add(`HRT-BY${i + 1}`, `Plants and offices assessed ${lc(t)}`, 'S', 'Human Rights', 'Nos', { ...closing, charts: [['Assessed by', t]] }));
add('HRT-VCT', 'Value chain partners: total', 'S', 'Human Rights', 'Nos', closing);
add('HRT-VCA', 'Value chain partners assessed on human rights', 'S', 'Human Rights', 'Nos', closing);
HR.forEach((t, i) => add(`HRT-C${i + 1}`, `Human rights complaints: ${lc(t)}`, 'S', 'Human Rights', 'Nos', { ...low, charts: [['Human rights complaints by type', t]] }));
add('HRT-CFIL', 'Human rights complaints resolved', 'S', 'Human Rights', 'Nos', { charts: [['Complaint status', 'Resolved']] });
add('HRT-CPEN', 'Human rights complaints pending', 'S', 'Human Rights', 'Nos', { ...low, charts: [['Complaint status', 'Pending']] });
add('HRT-SEC', 'Security personnel trained in human rights', 'S', 'Human Rights', 'Nos');

/* ---------- Governance: business ethics ---------- */
for (const [code, who] of [['BP', 'business partners'], ['EM', 'employees'], ['GB', 'governance body members']]) {
  add(`ETH-${code}N`, `Anti-corruption training: ${who} trained`, 'G', 'Business Ethics', 'Nos', { charts: [['People trained on anti-corruption', who[0].toUpperCase() + who.slice(1)]] });
  add(`ETH-${code}H`, `Anti-corruption training: ${who}, man-hours`, 'G', 'Business Ethics', 'Man-hours', { charts: [['Anti-corruption training man-hours', who[0].toUpperCase() + who.slice(1)]] });
}
add('ETH-OPS', 'Operations assessed for corruption risk', 'G', 'Business Ethics', 'Nos');
add('ETH-INC', 'Confirmed incidents of corruption', 'G', 'Business Ethics', 'Nos', low);
add('ETH-FINE', 'Fines and settlements for corruption', 'G', 'Business Ethics', 'INR', low);
for (const [code, part] of [['DWRK', 'Workers'], ['DEMP', 'Employees'], ['DKMP', 'Key managerial personnel'], ['DBRD', 'Board of directors']]) {
  add(`ETH-${code}`, `Corruption incidents leading to dismissal or discipline: ${lc(part)}`, 'G', 'Business Ethics', 'Nos', { ...low, charts: [['Disciplinary action for corruption', part]] });
}
add('ETH-CASE', 'Public legal cases on corruption', 'G', 'Business Ethics', 'Nos', low);
add('ETH-CTRM', 'Partner contracts ended or not renewed for corruption', 'G', 'Business Ethics', 'Nos', low);

module.exports = out;

// Pie-chart grouping for KPIs that the standard library already has.
module.exports.EXISTING_CHARTS = {
  'ENV-012': [{ group: 'Waste by hazard class', part: 'Hazardous' }],
  'ENV-013': [{ group: 'Waste by hazard class', part: 'Non-hazardous' }],
};
