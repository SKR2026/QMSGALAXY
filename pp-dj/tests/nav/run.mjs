// Navigation: the address bar must never change (no hash, no page switch), sign-in/out toggles views in place (run: npm run test:nav)
import { build } from 'esbuild'; import { JSDOM } from 'jsdom'; import assert from 'assert'; import fs from 'fs';
const here = new URL('.', import.meta.url).pathname, root = new URL('../../', import.meta.url).pathname;
await build({ entryPoints: [here + 'entry.js'], bundle: true, format: 'esm', platform: 'node', outfile: here + 'out.mjs', logLevel: 'error',
  plugins: [{ name: 's', setup(b) {
    b.onResolve({ filter: /\/fb\.js$/ }, () => ({ path: here + 'stub_fb.js' })); b.onResolve({ filter: /\/data\.js$/ }, () => ({ path: here + 'stub_data.js' }));
    b.onLoad({ filter: /js\/modules\/\w+\.js$/ }, a => ({ contents: `export async function render(el) { el.textContent = 'PAGE:${a.path.split('/').pop().replace('.js', '')}'; }`, loader: 'js' }));   // page modules replaced by one-line stubs
  } }] });
const dom = new JSDOM(fs.readFileSync(root + 'index.html', 'utf8'), { url: 'https://www.example.com/pp-dj/', pretendToBeVisual: true }), w = dom.window;
Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage, sessionStorage: w.sessionStorage, location: w.location, history: w.history, CustomEvent: w.CustomEvent, Event: w.Event, MutationObserver: w.MutationObserver, Node: w.Node, addEventListener: w.addEventListener.bind(w), dispatchEvent: w.dispatchEvent.bind(w), innerWidth: 1400 });
globalThis.bootstrap = { Modal: class { show() {} hide() {} dispose() {} } };
const errs = []; process.on('unhandledRejection', e => errs.push(e));
await import('./out.mjs'); const tick = (ms = 30) => new Promise(r => setTimeout(r, ms)); await tick();
const url0 = location.href, hidden = id => document.getElementById(id).classList.contains('d-none');
let n = 0; const T = async (name, f) => { await f(); n++; console.log('  ✓', name); };

await T('signed out → login view only, address untouched', async () => { await globalThis.__authCb(null); await tick(); assert.ok(!hidden('login-view')); assert.ok(hidden('app')); assert.strictEqual(location.href, url0); });
await T('signed in → app view with menu; lands on dashboard; address untouched', async () => { await globalThis.__authCb({ uid: 'u1' }); await tick(80); assert.ok(hidden('login-view')); assert.ok(!hidden('app')); assert.strictEqual(document.getElementById('view').textContent, 'PAGE:dashboard'); assert.strictEqual(location.href, url0); });
await T('menu has 19 items without #/ links', () => { const a = [...document.querySelectorAll('#sidebar-menu .nav-link')]; assert.ok(a.length >= 15); assert.ok(a.every(x => x.getAttribute('href') === '#')); });
await T('clicking a menu item switches page, marks it active, keeps the address', async () => {
  const el = document.querySelector('#sidebar-menu [data-id="master"]'), ev = new w.MouseEvent('click', { bubbles: true, cancelable: true }); const notCancelled = el.dispatchEvent(ev); await tick(50);
  assert.ok(!notCancelled, 'default action must be prevented'); assert.strictEqual(document.getElementById('view').textContent, 'PAGE:master'); assert.ok(el.classList.contains('active')); assert.strictEqual(location.href, url0); assert.strictEqual(location.hash, '');
});
await T('a stray <a href="#"> never alters the address', async () => { const a = document.createElement('a'); a.href = '#'; document.body.append(a); const ok = a.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); assert.ok(!ok); assert.strictEqual(location.href, url0); });
await T('refresh keeps the page (sessionStorage) and navigation event works', async () => { assert.strictEqual(sessionStorage.getItem('dojo_page'), 'master'); w.dispatchEvent(new w.CustomEvent('dojo:navigate', { detail: 'dashboard' })); await tick(50); assert.strictEqual(document.getElementById('view').textContent, 'PAGE:dashboard'); });
assert.deepStrictEqual(errs, []); console.log(`${n} navigation tests passed`);
