'use strict';
// LOCAL TEST ONLY. Serves the real frontend and backend logic with in-memory storage,
// swapping backend.js for a stand-in. Nothing here is deployed (firebase.json ships public/ only).
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { memoryDeps } = require(path.join(root, 'functions/src/core/store-memory'));
const { handle } = require(path.join(root, 'functions/src/api'));

const deps = memoryDeps();
const PASSWORD = process.env.PREVIEW_PASSWORD || 'local-preview-only';
const STUB = `
import { assertLicensed } from './clms.js';
import { cached } from './cache.js';
let notify;
export async function init(onUser){ notify = onUser; onUser(JSON.parse(sessionStorage.getItem('u')||'null')); }
export async function signIn(email,password){ const u = await post('/login',{email,password}); sessionStorage.setItem('u',JSON.stringify(u)); notify(u); }
export async function signOut(){ sessionStorage.removeItem('u'); notify(null); }
export async function api(action,data={}){ assertLicensed(action); return cached(action,data,()=>post('/api',{action,data,uid:JSON.parse(sessionStorage.getItem('u')||'null')?.uid})); }
export const errorText = (e) => e.message;
async function post(url,body){ const r = await fetch(url,{method:'POST',body:JSON.stringify(body)}); const j = await r.json(); if(!r.ok){ throw Object.assign(new Error(j.message),{details:j.details}); } return j; }
`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

async function main() {
  const uid = await deps.auth.createUser({ email: 'admin@preview.test', password: PASSWORD });
  await deps.store.set('users', uid, { name: 'Preview Super Admin', email: 'admin@preview.test', employeeId: 'SA-1', roles: ['superadmin'], plantIds: [], active: true });
  http.createServer(async (req, res) => {
    const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(body); };
    if (req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      try {
        const body = JSON.parse(raw);
        if (req.url === '/login') {
          const a = [...deps._test.accounts.values()].find((x) => x.email === body.email && x.password === body.password && !x.disabled);
          if (!a) throw new Error('Email or password is incorrect.');
          return send(200, JSON.stringify({ uid: a.uid }));
        }
        const out = await handle(deps, body, body.uid ? { uid: body.uid, authTime: Date.now() / 1000 } : null);
        return send(200, JSON.stringify(out));
      } catch (e) {
        if (!e.code) console.error(e.stack);
        return send(400, JSON.stringify({ message: e.message, details: e.details }));
      }
    }
    const url = req.url.split('?')[0].replace(/^\/pp-esg(?=\/)/, ''); // also serves the subfolder layout
    if (url === '/js/backend.js') return send(200, STUB, 'text/javascript');
    const file = path.join(root, 'public', path.normalize(url === '/' ? 'index.html' : url));
    fs.readFile(file, (err, data) => (err ? send(404, 'not found', 'text/plain') : send(200, data, TYPES[path.extname(file)] || 'application/octet-stream')));
  }).listen(5055, '127.0.0.1', () => console.log('preview on http://127.0.0.1:5055'));
}
main();
