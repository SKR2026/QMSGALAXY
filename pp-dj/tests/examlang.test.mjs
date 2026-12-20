// Exam language is each operator's own choice, remembered per employee code (not per device) – run: node tests/examlang.test.mjs
import assert from 'assert';
const store = new Map(); globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
const { examLang, setExamLang } = await import('../public/js/i18n.js');
let n = 0; const t = (name, f) => { f(); n++; console.log('  ✓', name); };
t('a new operator starts in English', () => assert.strictEqual(examLang('E100'), 'en'));
t('one operator picking Tamil does not change another operator on the same device', () => { setExamLang('ta', 'E100'); setExamLang('hi', 'E200'); assert.strictEqual(examLang('E100'), 'ta'); assert.strictEqual(examLang('E200'), 'hi'); assert.strictEqual(examLang('E300'), 'en'); });
t('employee code matching ignores case and spaces', () => { assert.strictEqual(examLang(' e100 '), 'ta'); setExamLang('te', 'e100'); assert.strictEqual(examLang('E100'), 'te'); });
t('without an employee code nothing is stored or shared', () => { setExamLang('kn', ''); assert.strictEqual(examLang(''), 'en'); assert.strictEqual(examLang(), 'en'); assert.ok(![...store.keys()].some(k => k === 'dojo_exam_lang')); });
console.log(`${n} exam-language tests passed`);
