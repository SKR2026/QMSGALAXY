import { createBadge } from '../../shared-components/badge.js';
import { createBranding, validLogo } from '../../shared-components/brand.js';
import { createEnforcer } from './enforce.js';
import { verifyToken } from './verify.js';

export function init(config) {
  const { apiBase, applicationId, companyId, publicKey, verifyKey, refreshMinutes = 60, graceHours = 72 } = config || {};
  if (!apiBase || !applicationId || !companyId || !publicKey || !verifyKey) throw new Error('[CLMS] apiBase, applicationId, companyId, publicKey and verifyKey are required');

  const cacheKey = `clms:${applicationId}`;
  const badge = createBadge(config.badge);
  // The logo is public artwork, not a licence value, so it travels outside the signed token.
  const logoKey = 'clms:brandLogo';
  let logo = '';
  try { logo = validLogo(localStorage.getItem(logoKey)); } catch { /* storage blocked */ }
  const enforcer = createEnforcer(() => logo);
  const branding = createBranding(config.branding === false ? { enabled: false } : config.branding);
  branding.update(logo);
  function setLogo(next) {
    if (typeof next !== 'string') return; // an older server: keep what we have
    logo = validLogo(next);
    try { if (logo) localStorage.setItem(logoKey, logo); else localStorage.removeItem(logoKey); } catch { /* storage blocked */ }
    branding.update(logo);
  }
  let state = null;
  let stopped = false;

  const mine = (p) => p && p.applicationId === applicationId && p.companyId === companyId;

  function show(payload, source) {
    state = { ...payload, source };
    badge.update(payload.badge);
    enforcer.apply(payload.policy, payload.status, payload.restrictedSelectors);
    const detail = { ...state };
    config.onStatus?.(detail);
    document.dispatchEvent(new CustomEvent('clms:status', { detail }));
  }

  // The cache holds the signed token, so edited values fail verification.
  async function cached() {
    try {
      const p = await verifyToken(localStorage.getItem(cacheKey), verifyKey);
      return mine(p) ? p : null;
    } catch { return null; }
  }

  async function offline() {
    const p = await cached();
    const fresh = p && Date.now() / 1000 < p.exp + graceHours * 3600;
    if (fresh) return show(p, 'cache');
    // Too old to trust. An outage must never create a lock, and blocking CLMS must not remove one.
    if (p && p.policy !== 'warning') {
      enforcer.apply(p.policy, p.status, p.restrictedSelectors);
    }
    state = null;
    badge.update(null);
  }

  async function refresh() {
    if (stopped) return null;
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 10000);
    try {
      const legacy = typeof config.legacyStatus === 'function' ? await config.legacyStatus() : config.legacyStatus;
      const res = await fetch(`${apiBase.replace(/\/$/, '')}/v1/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId, companyId, publicKey, nonce, legacyStatus: legacy }),
        signal: abort.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { token, brandLogo } = await res.json();
      const p = await verifyToken(token, verifyKey);
      if (!mine(p) || p.nonce !== nonce) throw new Error('Response failed verification');
      try { localStorage.setItem(cacheKey, token); } catch { /* storage blocked */ }
      if (!stopped) { setLogo(brandLogo); show(p, 'server'); }
    } catch (e) {
      console.warn('[CLMS] validation unavailable:', e.message);
      if (!stopped) await offline();
    } finally {
      clearTimeout(timeout);
    }
    return state;
  }

  const ready = refresh();
  const timer = setInterval(refresh, Math.max(5, refreshMinutes) * 60000);
  const online = () => refresh();
  window.addEventListener('online', online);

  return {
    ready,
    refresh,
    getStatus: () => state,
    badge,
    destroy() {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('online', online);
      badge.destroy();
      branding.destroy();
      enforcer.apply('warning', '', '');
    },
  };
}

// One-line integration: <script src=".../sdk/clms-sdk.js" data-app="APPLICATION_ID"></script>
async function autoStart(script) {
  const applicationId = script.dataset.app;
  const apiBase = new URL('../api', script.src).href;
  const key = `clms:config:${applicationId}`;
  let config = null;
  try {
    const res = await fetch(`${apiBase}/v1/config?app=${encodeURIComponent(applicationId)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    config = await res.json();
    try { localStorage.setItem(key, JSON.stringify(config)); } catch { /* storage blocked */ }
  } catch (e) {
    // Use the last known settings during an outage.
    try { config = JSON.parse(localStorage.getItem(key)); } catch { /* none */ }
    if (!config) return console.warn(`[CLMS] not started (${e.message}). Check the Application ID and Allowed origins.`);
  }
  const { slot, header, align, login, sidebar } = script.dataset;
  const branding = script.dataset.branding === 'off' ? false : { login, sidebar };
  return init({ ...config, apiBase, badge: { slot, header, align }, branding });
}

const tag = typeof document !== 'undefined' ? document.currentScript : null;
if (tag?.dataset.app) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => autoStart(tag));
  else autoStart(tag);
}
