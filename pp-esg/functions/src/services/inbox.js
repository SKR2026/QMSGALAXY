'use strict';
// The bell: each user's own notifications, taken from the same log as the emails.
// It works even when email is switched off.
const { COL } = require('../core/constants');

async function mine(ctx) {
  // Password links are never stored (content is null), so those mails do not appear.
  // Only the latest 100 are read, however many years of history there are.
  return (await ctx.store.query(COL.notifications, { userId: ctx.user.id }, { orderBy: 'createdAt', limit: 100 })).filter((n) => n.content);
}

async function list(ctx) {
  const all = await mine(ctx);
  return {
    unread: all.filter((n) => !n.readAt).length,
    items: all.slice(0, 30).map((n) => ({ id: n.id, title: n.subject.replace(/^\[ESG\] /, ''), text: n.content.intro, createdAt: n.createdAt, read: !!n.readAt, recordId: n.recordId || null, view: n.view || null })),
  };
}

// { id } marks one; { all: true } marks everything. Only the user's own entries are touched.
async function read(ctx, { id, all }) {
  const now = ctx.now().toISOString();
  for (const n of await mine(ctx)) {
    if (!n.readAt && (all === true || n.id === id)) await ctx.store.set(COL.notifications, n.id, { ...n, readAt: now });
  }
  return { ok: true };
}

module.exports = { list, read };
