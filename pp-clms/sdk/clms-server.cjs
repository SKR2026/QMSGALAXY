// For an application's own backend (Node 18+). Keep CLMS_SECRET in Secret Manager, never in a browser.
const { createPublicKey, randomBytes, verify } = require('node:crypto');

async function checkLicense({ apiBase, applicationId, companyId, secret, verifyKey }) {
  const nonce = randomBytes(16).toString('hex');
  const res = await fetch(`${apiBase.replace(/\/$/, '')}/v1/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ applicationId, companyId, nonce }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`CLMS validation failed: HTTP ${res.status}`);
  const [h, p, s] = (await res.json()).token.split('.');
  const ok = verify('sha256', Buffer.from(`${h}.${p}`), { key: createPublicKey({ key: verifyKey, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
  const payload = ok && JSON.parse(Buffer.from(p, 'base64url'));
  if (!payload || payload.nonce !== nonce || payload.applicationId !== applicationId) throw new Error('CLMS response failed verification');
  return payload;
}
module.exports = { checkLicense };
