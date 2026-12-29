// Test server: real backend logic over the in-memory database.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { setup } from './helpers.js';
import { appConfig, publicBrand, validateLicense } from '../functions/src/api.js';

const PORT = 4599;
// Serve with the same security headers as production hosting.
const headers = Object.fromEntries(JSON.parse(await readFile('firebase.json')).hosting.headers[0].headers.map((h) => [h.key, h.value]));
const origin = `http://127.0.0.1:${PORT}`;
const s = await setup(new Date());
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const make = async (id, name, expiry, extra = {}) => s.admin('createApplication', {
  id, name, companyId: s.companyId, url: origin, ownerEmail: 'owner@a.example',
  license: { type: 'custom', startDate: day(-300), expiryDate: expiry }, ...extra,
});
const app = await make('qms-galaxy', 'QMS Galaxy', day(12));
await make('kpi-portal', '<img src=x onerror=window.pwned=1>', day(400));
await make('audit-mgmt', 'Audit Management', day(-3));

createServer(async (req, res) => {
  const path = new URL(req.url, origin).pathname;
  let raw = '';
  for await (const c of req) raw += c;
  const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (path === '/__test/admin') {
    const { action, data } = JSON.parse(raw);
    try { return json(200, { result: await s.admin(action, data) }); } catch (e) { return json(200, { error: e.message }); }
  }
  if (path === '/__test/config') return json(200, { publicKey: app.publicKey, companyId: s.companyId, verifyKey: s.verifyKey });
  if (path === '/api/v1/brand') {
    const out = await publicBrand({ db: s.db }, { ip: 'x' });
    return json(out.status, out.body);
  }
  if (path === '/api/v1/config') {
    // Browsers omit Origin on same-origin GETs; the test page shares the server's origin.
    const out = await appConfig({ db: s.db, signingKey: s.signingKey }, { applicationId: new URL(req.url, origin).searchParams.get('app'), origin: req.headers.origin || origin, ip: 'x' });
    return json(out.status, out.body);
  }
  if (path === '/api/v1/validate') {
    const out = await validateLicense({ db: s.db, signingKey: s.signingKey }, { body: JSON.parse(raw), origin: req.headers.origin, ip: 'x' });
    return json(out.status, out.body);
  }
  if (path === '/blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><meta name="viewport" content="width=device-width"><body></body>'); }
  try {
    const file = path === '/' ? '/index.html' : path;
    const body = await readFile(`hosting/public${file.replace(/\.\./g, '')}`);
    res.writeHead(200, { ...headers, 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    return res.end(body);
  } catch { res.writeHead(404); return res.end(); }
}).listen(PORT, () => console.log('ready'));
