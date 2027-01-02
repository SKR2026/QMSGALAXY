'use strict';
// Keeps record lists in the function's memory, so each screen does not read thousands of documents again.
// A single "data version" document changes whenever those records change; every request checks it,
// so all server instances notice. Sign-in checks and transactions always read the database.
const { COL } = require('./constants');
const { newId } = require('./util');

const CACHED = new Set([COL.submissions, COL.kpis, COL.plants, COL.users, COL.factors]);
const VERSION = [COL.system, 'data_version'];
const MAX_AGE = 10 * 60e3; // safety net for changes made outside the app, e.g. in the Firebase console
const MAX_DOCS = 150000;
const memory = new WeakMap(); // real store -> Map(key -> { version, at, docs })

const bump = (store) => store.set(...VERSION, { v: newId() });

// Returns a store for one request, and finish() to call when the request ends.
function forRequest(store) {
  const saved = memory.get(store) || memory.set(store, new Map()).get(store);
  let version, dirty = false;
  const mark = (c) => { if (CACHED.has(c)) dirty = true; };
  const writes = (target) => Object.fromEntries(['set', 'create', 'delete'].map((op) => [op, (c, ...a) => { mark(c); return target[op](c, ...a); }]));

  async function query(c, where = {}, opts) {
    // After writing, this request reads the database, so that it sees its own changes.
    if (!CACHED.has(c) || dirty) return store.query(c, where, opts);
    version ||= store.get(...VERSION).then((d) => d?.v || '');
    const v = await version, key = `${c} ${JSON.stringify(where)} ${JSON.stringify(opts || {})}`;
    let hit = saved.get(key);
    if (!hit || hit.version !== v || Date.now() - hit.at > MAX_AGE) {
      hit = { version: v, at: Date.now(), docs: await store.query(c, where, opts) };
      saved.delete(key);
      saved.set(key, hit);
      let held = [...saved.values()].reduce((n, x) => n + x.docs.length, 0);
      for (const [k, x] of saved) { if (held <= MAX_DOCS) break; saved.delete(k); held -= x.docs.length; }
    }
    return hit.docs.map((d) => ({ ...d }));
  }

  return {
    store: {
      get: store.get, query, ...writes(store),
      transaction: (fn) => store.transaction((tx) => fn({ get: tx.get, query: tx.query, ...writes(tx) })),
    },
    finish: async () => { if (dirty) await bump(store); },
  };
}

module.exports = { forRequest, bump };
