import { createHash, createPrivateKey, randomBytes, sign, timingSafeEqual } from 'node:crypto';

export const randomKey = (prefix, bytes = 24) => `${prefix}_${randomBytes(bytes).toString('base64url')}`;
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
// Compact ES256 token, verifiable in browsers with WebCrypto.
export function signToken(payload, privateKeyPem) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${enc({ alg: 'ES256', typ: 'JWT' })}.${enc(payload)}`;
  const sig = sign('sha256', Buffer.from(body), { key: createPrivateKey(privateKeyPem), dsaEncoding: 'ieee-p1363' });
  return `${body}.${sig.toString('base64url')}`;
}
