// Language support: dictionaries are complete and the DOM translator behaves (run: npm run test:i18n)
import { JSDOM } from 'jsdom';
import assert from 'assert';
import fs from 'fs';
const root = new URL('..', import.meta.url).pathname;
const dom = new JSDOM('<body><nav><a id="a"><i></i> Dashboard</a><select><option>Pending</option></select><input id="i" placeholder="Email" title="Password"></nav><div id="v"></div><div data-no-i18n id="x">Dashboard</div></body>', { pretendToBeVisual: true, url: 'http://localhost/' });
Object.assign(globalThis, { document: dom.window.document, MutationObserver: dom.window.MutationObserver, localStorage: dom.window.localStorage, Node: dom.window.Node });
const { initI18n, setLang, t, LANGS, getLang } = await import('../js/i18n.js');
let n = 0; const T = async (name, f) => { await f(); n++; console.log('  ✓', name); };
const tick = () => new Promise(r => setTimeout(r, 20));
const src = fs.readFileSync(root + 'js/state.js', 'utf8'), menu = [...src.matchAll(/label: '([^']+)'/g)].map(m => m[1]);

await T('every language pack has the same keys as Hindi and covers all menu labels', async () => {
  const base = (await import('../js/i18n/hi.js')).default;
  for (const [c] of LANGS.filter(l => l[0] !== 'en')) {
    const d = (await import(`../js/i18n/${c}.js`)).default;
    assert.deepStrictEqual(Object.keys(d).sort(), Object.keys(base).sort(), c);
    for (const m of menu) assert.ok(d[m], `${c}: menu "${m}"`);
    for (const [k, v] of Object.entries(d)) { assert.ok(v && v.trim(), `${c}:${k} empty`); for (const ph of k.match(/\{\w+\}/g) || []) assert.ok(v.includes(ph), `${c}:${k} lost ${ph}`); }
  }
});
await initI18n();
await T('English by default, nothing changes', () => { assert.strictEqual(document.getElementById('a').textContent.trim(), 'Dashboard'); assert.strictEqual(t('Pass mark: {p}%. Attempt {a}.', { p: 70, a: 1 }), 'Pass mark: 70%. Attempt 1.'); });
await T('switch to Hindi translates text nodes and attributes, keeps <option> values and data-no-i18n', async () => {
  await setLang('hi'); const hi = (await import('../js/i18n/hi.js')).default;
  assert.strictEqual(document.getElementById('a').textContent.trim(), hi['Dashboard']);
  assert.strictEqual(document.getElementById('i').placeholder, hi['Email']); assert.strictEqual(document.getElementById('i').title, hi['Password']);
  assert.strictEqual(document.querySelector('option').textContent, 'Pending'); assert.strictEqual(document.getElementById('x').textContent, 'Dashboard');
  assert.strictEqual(document.documentElement.lang, 'hi'); assert.strictEqual(localStorage.getItem('dojo_lang'), 'hi');
  assert.strictEqual(t('Pass mark: {p}%. Attempt {a}.', { p: 70, a: 2 }), hi['Pass mark: {p}%. Attempt {a}.'].replace('{p}', 70).replace('{a}', 2));
});
await T('content rendered later is translated by the observer; unknown text stays as is', async () => {
  document.getElementById('v').innerHTML = '<b>Take assessment</b> <span>Some Custom Module</span>'; await tick();
  const hi = (await import('../js/i18n/hi.js')).default;
  assert.strictEqual(document.querySelector('#v b').textContent, hi['Take assessment']); assert.strictEqual(document.querySelector('#v span').textContent, 'Some Custom Module');
});
await T('switching language again goes from the English original (not translation of translation) and back to English restores', async () => {
  await setLang('gu'); const gu = (await import('../js/i18n/gu.js')).default;
  assert.strictEqual(document.querySelector('#v b').textContent, gu['Take assessment']);
  await setLang('en'); assert.strictEqual(document.querySelector('#v b').textContent, 'Take assessment'); assert.strictEqual(document.getElementById('i').placeholder, 'Email'); assert.strictEqual(document.getElementById('a').textContent.trim(), 'Dashboard');
});
await T('text that is re-written by the app is treated as fresh English', async () => {
  await setLang('mr'); const mr = (await import('../js/i18n/mr.js')).default, el = document.querySelector('#v b');
  el.textContent = 'Reports'; await tick(); assert.strictEqual(el.textContent, mr['Reports']);
});
console.log(`${n} i18n tests passed`);
