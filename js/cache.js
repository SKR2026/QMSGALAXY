// Short browser-side cache, so moving between tabs does not fetch the same figures again.
// Any change made from this browser empties it; other people's changes appear within a few minutes.
// Work queues are refreshed every minute; charts and reports, which take longer to load, every five.
const TTL = 60e3, SLOW_TTL = 5 * 60e3;
const QUEUES = new Set(['rows.page', 'rows.work']);
const KEEP = new Set(['rows.list', 'rows.page', 'rows.work', 'dashboard', 'factors.list', 'brsr.get', 'insights.flow', 'insights.netzero']);
// Actions that change no figures, so the cache can stay.
const HARMLESS = new Set(['session.start', 'bootstrap', 'users.list', 'rows.detail', 'audit.list', 'notifications.list', 'inbox.list', 'inbox.read',
  'doc.download', 'import.template', 'import.history', 'report.export', 'table.export', 'brsr.export', 'backup.create', 'password.forgot', 'brand.get', 'mail.pending', 'schedules.list']);
const store = new Map();

export const clearCache = () => store.clear();

export async function cached(action, data, call) {
  if (!KEEP.has(action)) {
    if (HARMLESS.has(action) || data?.dryRun) return call();
    store.clear();
    try { return await call(); } finally { store.clear(); }
  }
  const key = `${action} ${JSON.stringify(data)}`;
  let hit = store.get(key);
  if (!hit || Date.now() - hit.at > (QUEUES.has(action) ? TTL : SLOW_TTL)) {
    hit = { at: Date.now(), value: call() };
    store.set(key, hit);
    // A failed request is not remembered.
    hit.value.catch(() => { if (store.get(key) === hit) store.delete(key); });
    if (store.size > 30) store.delete(store.keys().next().value);
  }
  return structuredClone(await hit.value);
}
