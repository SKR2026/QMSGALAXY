import { getProfile, invalid } from '../core.js';
export async function markRead(ctx, d) {
  const p = await getProfile(ctx);
  const ids = Array.isArray(d.ids) ? d.ids.slice(0, 200) : null;
  if (!ids) invalid('ids required');
  let n = 0;
  for (const id of ids) { const r = ctx.db.collection('notifications').doc(String(id)); const s = await r.get(); if (s.exists && s.data().userId === p.uid && !s.data().read) { await r.update({ read: true }); n++; } }
  return { marked: n };
}
