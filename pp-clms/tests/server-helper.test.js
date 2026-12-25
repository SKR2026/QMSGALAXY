import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { validateLicense } from '../functions/src/api.js';
import { setup } from './helpers.js';

const { checkLicense } = createRequire(import.meta.url)('../sdk/clms-server.cjs');

test('application backend helper validates with the server secret', async () => {
  const s = await setup(new Date());
  await s.admin('createApplication', { id: 'srv-app', name: 'Srv', companyId: s.companyId, license: { type: 'annual' } });
  const secret = (await s.admin('rotateKey', { applicationId: 'srv-app', kind: 'secret' })).value;
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const out = await validateLicense({ db: s.db, signingKey: s.signingKey }, { body: JSON.parse(raw), secret: req.headers.authorization.slice(7), ip: 'x' });
    res.writeHead(out.status);
    res.end(JSON.stringify(out.body));
  }).listen(0);
  try {
    const args = { apiBase: `http://127.0.0.1:${server.address().port}`, applicationId: 'srv-app', companyId: s.companyId, secret, verifyKey: s.verifyKey };
    assert.equal((await checkLicense(args)).status, 'active');
    await assert.rejects(checkLicense({ ...args, secret: 'sk_no' }), /401/);
  } finally { server.close(); }
});
