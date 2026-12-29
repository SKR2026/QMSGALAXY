// Licence validation endpoint used by integrated applications.
import { createPublicKey } from 'node:crypto';
import { effectivePolicy } from './domain.js';
import { safeEqual, sha256, signToken } from './keys.js';
import { evaluateApp, getDoc, getSettings } from './repo.js';

export const TOKEN_HOURS = 24;

// Per-instance fixed window. Bounded by the function's maxInstances.
export function rateLimiter(limit, windowMs = 60000) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    if (hits.size > 10000) hits.clear();
    const h = hits.get(key);
    if (!h || now - h.start >= windowMs) { hits.set(key, { start: now, n: 1 }); return true; }
    h.n += 1;
    return h.n <= limit;
  };
}

function secretMatches(integration, secret, now) {
  const hash = sha256(secret);
  if (integration.secretHash && safeEqual(hash, integration.secretHash)) return true;
  return Boolean(integration.previousSecretHash && integration.previousSecretUntil > now.toISOString()
    && safeEqual(hash, integration.previousSecretHash));
}

// Public settings for the one-line integration. Given only to the app's allowed origins.
export async function appConfig({ db, signingKey, limit, now = new Date() }, { applicationId, origin, ip }) {
  const fail = (status, error) => ({ status, body: { error } });
  if (limit && !limit(`ip:${ip}`, now.getTime())) return fail(429, 'rate_limited');
  if (typeof applicationId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(applicationId)) return fail(400, 'bad_request');
  const [app, integration] = await Promise.all([getDoc(db, 'applications', applicationId), getDoc(db, 'app_integrations', applicationId)]);
  // Same answer for an unknown app and a wrong origin, so ids cannot be probed.
  if (!app || !integration || !origin || !(integration.allowedOrigins || []).includes(origin)) return fail(403, 'not_allowed');
  const verifyKey = createPublicKey(signingKey).export({ format: 'jwk' });
  return { status: 200, body: { applicationId, companyId: app.companyId, publicKey: integration.publicKey, verifyKey } };
}

// The branding logo, for sign-in screens shown before anyone is logged in. Public by design.
export async function publicBrand({ db, limit, now = new Date() }, { ip }) {
  if (limit && !limit(`ip:${ip}`, now.getTime())) return { status: 429, body: { error: 'rate_limited' } };
  return { status: 200, body: { brandLogo: (await getSettings(db)).brandLogo || '' } };
}

export async function validateLicense(deps, { body, origin, secret, ip }) {
  const { db, signingKey, limit, now = new Date() } = deps;
  const fail = (status, error) => ({ status, body: { error } });
  if (limit && !limit(`ip:${ip}`, now.getTime())) return fail(429, 'rate_limited');
  const { applicationId, companyId, publicKey, nonce } = body || {};
  const idOk = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(s);
  if (!idOk(applicationId) || !idOk(companyId)) return fail(400, 'bad_request');

  const [app, integration] = await Promise.all([getDoc(db, 'applications', applicationId), getDoc(db, 'app_integrations', applicationId)]);
  // One answer for every credential failure, so ids cannot be probed.
  if (!app || !integration || app.companyId !== companyId) return fail(401, 'invalid_credentials');
  let mode;
  if (secret) {
    if (!secretMatches(integration, secret, now)) return fail(401, 'invalid_credentials');
    mode = 'server';
  } else {
    if (!publicKey || !safeEqual(publicKey, integration.publicKey)) return fail(401, 'invalid_credentials');
    if (!origin || !(integration.allowedOrigins || []).includes(origin)) return fail(403, 'origin_not_allowed');
    mode = 'browser';
  }

  const { license, result, settings } = await evaluateApp(db, app, { now });
  const iat = Math.floor(now.getTime() / 1000);
  const payload = {
    applicationId, companyId,
    status: result.status,
    expiryDate: result.expiryDate,
    remainingDays: result.remainingDays,
    licenseType: result.licenseType,
    policy: effectivePolicy(app, result.status),
    badge: {
      enabled: app.badgeEnabled !== false, level: result.level, color: result.color,
      text: result.text, shortText: result.shortText,
      slot: app.badge?.slot || '', header: app.badge?.header || '', align: app.badge?.align || 'right',
    },
    restrictedSelectors: app.restrictedSelectors || '',
    lastValidatedAt: now.toISOString(),
    nonce: typeof nonce === 'string' ? nonce.slice(0, 64) : null,
    iat,
    exp: iat + TOKEN_HOURS * 3600,
  };

  // Write at most hourly, to keep Firestore costs flat.
  const legacy = typeof body.legacyStatus === 'string' ? body.legacyStatus.slice(0, 30) : null;
  if (!integration.lastValidationAt || now - Date.parse(integration.lastValidationAt) > 3600000 || (legacy && legacy !== integration.legacyStatus)) {
    await db.collection('app_integrations').doc(applicationId).update({
      lastValidationAt: now.toISOString(),
      firstSeenAt: integration.firstSeenAt || now.toISOString(),
      lastMode: mode,
      ...(legacy ? { legacyStatus: legacy, legacyMatches: (legacy === 'expired') === ['expired', 'revoked', 'suspended'].includes(result.status) } : {}),
    });
  }
  return { status: 200, body: { ...payload, licenseKey: mode === 'server' ? license?.key ?? null : undefined, brandLogo: mode === 'browser' ? settings.brandLogo || '' : undefined, token: signToken(payload, signingKey) } };
}
