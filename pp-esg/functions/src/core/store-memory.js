'use strict';
// In-memory stand-in for Firestore/Storage/Auth/mail used by tests and the local preview only.
// It enforces Firestore's "all reads before writes" transaction rule so tests catch violations.
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

function memoryDeps({ now } = {}) {
  const data = new Map(); // collection -> Map(id -> doc)
  const col = (c) => data.get(c) || data.set(c, new Map()).get(c);
  const get = async (c, id) => clone(col(c).get(id)) || null;
  // opts: { orderBy, limit } returns the newest first, as the Firestore adapter does.
  const query = async (c, where = {}, opts = {}) => {
    let out = [...col(c).values()].filter((d) => Object.entries(where).every(([k, v]) => d[k] === v));
    if (opts.orderBy) out = out.sort((a, b) => String(b[opts.orderBy]).localeCompare(String(a[opts.orderBy])));
    if (opts.limit) out = out.slice(0, opts.limit);
    return out.map(clone);
  };
  const write = {
    set: (c, id, doc) => col(c).set(id, clone({ ...doc, id })),
    create: (c, id, doc) => {
      if (col(c).has(id)) { const e = new Error('already exists'); e.code = 'already-exists'; throw e; }
      col(c).set(id, clone({ ...doc, id }));
    },
    delete: (c, id) => col(c).delete(id),
  };
  let chain = Promise.resolve();
  const store = {
    get, query,
    set: async (c, id, d) => write.set(c, id, d),
    create: async (c, id, d) => write.create(c, id, d),
    delete: async (c, id) => write.delete(c, id),
    transaction(fn) {
      const run = async () => {
        const ops = [];
        let wrote = false;
        const guard = () => { if (wrote) throw new Error('Transaction read after write'); };
        const tx = {
          get: async (c, id) => { guard(); return get(c, id); },
          query: async (c, w) => { guard(); return query(c, w); },
          set: (...a) => { wrote = true; ops.push(['set', a]); },
          create: (...a) => { wrote = true; ops.push(['create', a]); },
          delete: (...a) => { wrote = true; ops.push(['delete', a]); },
        };
        const out = await fn(tx);
        const creates = ops.filter(([o]) => o === 'create');
        for (const [, [c, id]] of creates) if (col(c).has(id)) throw Object.assign(new Error('already exists'), { code: 'already-exists' });
        for (const [op, a] of ops) write[op](...a);
        return out;
      };
      const p = chain.then(run);
      chain = p.catch(() => {});
      return p;
    },
  };

  const blobs = new Map();
  const files = {
    save: async (path, buf) => blobs.set(path, Buffer.from(buf)),
    read: async (path) => blobs.get(path),
    delete: async (path) => blobs.delete(path),
  };

  const accounts = new Map(); // uid -> {uid,email,disabled,password}
  let seq = 0;
  const auth = {
    createUser: async ({ email, password }) => {
      if ([...accounts.values()].some((a) => a.email === email)) throw new Error('email-already-exists');
      const uid = `uid${++seq}`;
      accounts.set(uid, { uid, email, password, disabled: false });
      return uid;
    },
    updateUser: async (uid, patch) => Object.assign(accounts.get(uid) || {}, patch),
    deleteUser: async (uid) => accounts.delete(uid),
    revoke: async () => {},
    resetLink: async (email) => `https://example.invalid/reset?email=${encodeURIComponent(email)}`,
  };

  const sent = [];
  const mailer = { send: async (m) => { sent.push(m); } };

  return { store, files, auth, mailer, now: now || (() => new Date()), config: { appUrl: 'https://esg.example.invalid', emailMode: 'live' }, _test: { data, accounts, sent, blobs } };
}
module.exports = { memoryDeps };
