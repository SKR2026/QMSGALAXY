// Bulk-upload parsers: validation, lookups, duplicates (run: npm run test:bulk – needs esbuild + jsdom)
import { build } from 'esbuild'; import { JSDOM } from 'jsdom'; import assert from 'assert';
const here = new URL('.', import.meta.url).pathname, sm = new URL('../smoke/', import.meta.url).pathname;
await build({ entryPoints: [here + 'entry.js'], bundle: true, format: 'esm', platform: 'node', outfile: here + 'out.mjs', logLevel: 'error',
  plugins: [{ name: 'stubs', setup(b) { b.onResolve({ filter: /\/fb\.js$/ }, () => ({ path: here + 'stub_fb.js' })); b.onResolve({ filter: /\/data\.js$/ }, () => ({ path: here + 'stub_data.js' })); } }] });
const w = new JSDOM('<body></body>', { url: 'http://localhost/' }).window; Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage });
globalThis.bootstrap = { Modal: class { show() {} hide() {} dispose() {} } };
const { BULK, skillsBulk, usersBulk, S, B, parseQuestionRows, crudPage, normalizeQuestions } = await import('./out.mjs');
S.ref.plants.push({ id: 'P1', name: 'Pune', code: 'PN', active: true });
S.ref.departments.push({ id: 'D1', plantId: 'P1', name: 'Assembly' }, { id: 'D0', plantId: 'ALL', name: 'Quality' });
S.ref.sections.push({ id: 'S1', plantId: 'P1', departmentId: 'D1', name: 'Line 1' });
S.ref.trainingCategories.push({ id: 'C1', plantId: 'ALL', name: 'Safety Training' });
S.ref.masters.push({ id: 'M1', type: 'skillCategory', name: 'Process', plantId: 'ALL' });
S.state.profile = { role: 'superAdmin' }; S.state.user = { uid: 'u' };
let n = 0; const T = (name, f) => { f(); n++; console.log('  ✓', name); };
const ok = r => r.filter(x => !x.errs.length), bad = r => r.filter(x => x.errs.length);

T('departments: plant by name / ALL, duplicates against existing and inside the file', () => {
  const r = BULK.departments().parse([{ Plant: 'Pune', Department: 'Welding', Code: 'W' }, { Plant: 'ALL', Department: 'Stores' }, { Plant: 'pune', Department: 'Assembly' }, { Plant: 'Pune', Department: 'welding' }, { Plant: 'Nowhere', Department: 'X' }, { Plant: 'Pune', Department: '' }], [{ plantId: 'P1', name: 'Assembly' }]);
  assert.deepStrictEqual(r.map(x => !x.errs.length), [true, true, false, false, false, false]); assert.strictEqual(r[1].op.data.plantId, 'ALL'); assert.strictEqual(r[0].op.col, 'departments');
});
T('sections need an existing department of that plant (shared departments allowed)', () => {
  const r = BULK.sections().parse([{ Plant: 'Pune', Department: 'Assembly', Section: 'Line 2' }, { Plant: 'Pune', Department: 'Quality', Section: 'Lab' }, { Plant: 'Pune', Department: 'Nope', Section: 'Z' }, { Plant: 'Pune', Department: 'Assembly', Section: 'Line 1' }], [{ plantId: 'P1', departmentId: 'D1', name: 'Line 1' }]);
  assert.deepStrictEqual(r.map(x => !x.errs.length), [true, true, false, false]); assert.strictEqual(r[1].op.data.departmentId, 'D0');
});
T('masters: names, and positive interval for training frequencies', () => {
  assert.deepStrictEqual(BULK.master('employeeCategory', false).parse([{ Name: 'Operator' }, { Name: '' }, { Name: 'operator' }], []).map(x => !x.errs.length), [true, false, false]);
  const f = BULK.master('trainingFrequency', true).parse([{ Name: 'Monthly', 'Interval (days)': 30 }, { Name: 'Bad', 'Interval (days)': 'abc' }, { Name: 'Zero', 'Interval (days)': 0 }], []);
  assert.deepStrictEqual(f.map(x => !x.errs.length), [true, false, false]); assert.strictEqual(f[0].op.data.days, 30);
});
T('training modules: category lookup, stage rule for new-joiner modules, numeric limits, defaults', () => {
  const base = { Plant: 'ALL', 'Training Category': 'Safety Training' };
  const r = BULK.trainingModules().parse([{ ...base, 'Module Name': 'Fire safety', 'Auto-assign to new joiners': 'Yes', Stage: 'S1', 'Pass %': 80 }, { ...base, 'Module Name': 'No stage', 'Auto-assign to new joiners': 'Yes' }, { ...base, 'Module Name': 'Bad cat', 'Training Category': 'Zzz' }, { ...base, 'Module Name': 'Pass 150', 'Pass %': 150 }, { ...base, 'Module Name': 'Plain' }], []);
  assert.deepStrictEqual(r.map(x => !x.errs.length), [true, false, false, false, true]);
  assert.strictEqual(r[0].op.data.passPct, 80); assert.strictEqual(r[4].op.data.passPct, 70); assert.strictEqual(r[4].op.data.maxAttempts, 3); assert.strictEqual(r[0].op.data.categoryId, 'C1');
});
T('skills: level by name or number, section needs department, category must exist', () => {
  const r = skillsBulk().parse([{ Plant: 'Pune', Skill: 'Welding', 'Skill Category': 'Process', Department: 'Assembly', Section: 'Line 1', 'Required Level': 'Gold', 'Reassess Every (months)': 6 }, { Plant: 'Pune', Skill: 'Paint', 'Required Level': 4 }, { Plant: 'Pune', Skill: 'Bad', 'Required Level': 'Platinum' }, { Plant: 'Pune', Skill: 'Cat', 'Skill Category': 'Nope' }, { Plant: 'Pune', Skill: '' }], []);
  assert.deepStrictEqual(r.map(x => !x.errs.length), [true, true, false, false, false]); assert.strictEqual(r[0].op.data.requiredLevel, 3); assert.strictEqual(r[0].op.data.sectionId, 'S1'); assert.strictEqual(r[1].op.data.requiredLevel, 4);
});
T('users: role by label or key, employee needs code, short password rejected, auto password generated, duplicate email', () => {
  const p = usersBulk(() => {}).parse([{ 'Full Name': 'A', Email: 'a@x.com', Role: 'Trainer', Plant: 'Pune' }, { 'Full Name': 'B', Email: 'b@x.com', Role: 'employee', Plant: 'Pune', 'Employee Code': 'E1', 'Initial Password': 'Abcdef12' }, { 'Full Name': 'C', Email: 'c@x.com', Role: 'Employee', Plant: 'Pune' }, { 'Full Name': 'D', Email: 'd@x.com', Role: 'Trainer', Plant: 'Pune', 'Initial Password': 'short' }, { 'Full Name': 'E', Email: 'a@x.com', Role: 'Trainer', Plant: 'Pune' }, { 'Full Name': 'F', Email: 'bad', Role: 'Boss', Plant: 'Pune' }, { 'Full Name': 'G', Email: 'g@x.com', Role: 'Super Admin' }]);
  assert.deepStrictEqual(p.map(x => !x.errs.length), [true, true, false, false, false, false, true]);
  assert.ok(/^[A-Za-z0-9]{12}$/.test(p[0].op.password) && /\d/.test(p[0].op.password) && p[0].op.generated); assert.strictEqual(p[1].op.password, 'Abcdef12'); assert.strictEqual(p[6].op.plantId, '');
});
T('question bank: validates options / correct answer / marks and collects translations', () => {
  const codes = ['hi', 'gu'], row = o => ({ Question: 'Q?', 'Option 1': 'a', 'Option 2': 'b', 'Option 3': '', 'Option 4': '', 'Correct Option (1-4)': 2, Marks: 2, ...o });
  const r = parseQuestionRows([row({}), row({ 'Correct Option (1-4)': 3 }), row({ 'Option 2': '' }), row({ Question: '' }), row({ Marks: 0 }), row({ 'Correct Option (1-4)': 'x' }), row({ 'Question [hi]': 'प्रश्न?', 'Option 1 [hi]': 'क', 'Option 2 [hi]': 'ख' })], codes);
  assert.deepStrictEqual(r.map(x => !x.errs.length), [true, false, false, false, false, false, true]);
  assert.strictEqual(r[0].op.correct, 1); assert.strictEqual(r[0].op.marks, 2); assert.strictEqual(r[0].op.tr, undefined);
  assert.deepStrictEqual(r[6].op.tr, { hi: { text: 'प्रश्न?', options: ['क', 'ख', '', ''] } });
});
T('stored questions: blank options dropped, correct index and translations stay aligned, ids renumbered', () => {
  const { questions, answers } = normalizeQuestions([
    { text: ' Old ', options: ['a', 'b', 'c'], correct: 2, marks: 2, tr: { hi: { text: 'पुराना', options: ['क', 'ख', 'ग'] } } },
    { text: 'New', options: ['x', '', 'z', 'w'], correct: 2, marks: 1, tr: { gu: { text: 'નવું', options: ['એ', 'બી', 'સી', 'ડી'] } } }]);
  assert.deepStrictEqual(questions[0], { id: 'q1', text: 'Old', options: ['a', 'b', 'c'], marks: 2, tr: { hi: { text: 'पुराना', options: ['क', 'ख', 'ग'] } } });
  assert.deepStrictEqual(questions[1].options, ['x', 'z', 'w']); assert.deepStrictEqual(questions[1].tr.gu.options, ['એ', 'સી', 'ડી']);
  assert.deepStrictEqual(answers, { q1: 2, q2: 1 });                         // "z" is now option index 1
});
T('every list page gets Excel + PDF; bulk buttons only when configured and writable', () => {
  const mk = cfg => { const el = document.createElement('div'); crudPage(el, { columns: [{ key: 'name', label: 'Name' }], load: async () => [], ...cfg }); return el; };
  const a = mk({ write: true, bulk: BULK.departments() }), b = mk({ write: true }), c = mk({ write: false, bulk: BULK.departments() });
  for (const el of [a, b, c]) { assert.ok(el.querySelector('[data-xl]')); assert.ok(el.querySelector('[data-pf]')); }
  assert.ok(a.querySelector('[data-bulk]') && a.querySelector('[data-btpl]')); assert.ok(!b.querySelector('[data-bulk]')); assert.ok(!c.querySelector('[data-bulk]'));
});
T('helpers: yes/no parsing and plant lookup for non-super users', () => {
  assert.ok(B.yn('Yes') && B.yn('', true) && !B.yn('No') && !B.yn('', false));
  S.state.profile = { role: 'plantAdmin', plantId: 'P1' }; assert.strictEqual(B.plantOf({ Plant: 'whatever' }).id, 'P1');
});
console.log(`${n} bulk tests passed`);
