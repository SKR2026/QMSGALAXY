// Minimal in-memory stand-in for the Firestore calls CLMS makes. Test use only.
export function fakeDb() {
  const store = new Map();
  let seq = 0;
  let lock = Promise.resolve();
  const col = (name) => { if (!store.has(name)) store.set(name, new Map()); return store.get(name); };
  const noUndefined = (x, path = 'doc') => {
    if (x === undefined) throw new Error(`undefined value at ${path}`);
    if (x && typeof x === 'object') Object.entries(x).forEach(([k, v]) => noUndefined(v, `${path}.${k}`));
  };
  const copy = (x) => { noUndefined(x); return structuredClone(x); };
  const docRef = (name, id) => ({
    id,
    async get() { const d = col(name).get(id); return { id, exists: Boolean(d), data: () => (d ? copy(d) : undefined) }; },
    async set(v, o) { col(name).set(id, copy(o?.merge ? { ...col(name).get(id), ...v } : v)); },
    async update(v) { if (!col(name).has(id)) throw new Error(`missing ${name}/${id}`); col(name).set(id, { ...col(name).get(id), ...copy(v) }); },
    async delete() { col(name).delete(id); },
    async create(v) { if (col(name).has(id)) throw Object.assign(new Error('exists'), { code: 6 }); col(name).set(id, copy(v)); },
  });
  const query = (name, filters = [], order = null, max = Infinity) => ({
    where: (f, op, v) => query(name, [...filters, [f, op, v]], order, max),
    orderBy: (f, dir = 'asc') => query(name, filters, [f, dir], max),
    limit: (n) => query(name, filters, order, n),
    async get() {
      let docs = [...col(name)].filter(([, d]) => filters.every(([f, op, v]) => (op === 'in' ? v.includes(d[f]) : d[f] === v)));
      if (order) docs.sort((a, b) => String(a[1][order[0]]).localeCompare(String(b[1][order[0]])) * (order[1] === 'desc' ? -1 : 1));
      return { docs: docs.slice(0, max).map(([id, d]) => ({ id, data: () => copy(d) })) };
    },
  });
  return {
    collection: (name) => ({ ...query(name), doc: (id) => docRef(name, id || `id${++seq}`) }),
    runTransaction(fn) {
      const run = lock.then(async () => {
        const writes = [];
        const out = await fn({
          get: (ref) => ref.get(),
          set: (r, v) => writes.push(() => r.set(v)),
          update: (r, v) => writes.push(() => r.update(v)),
          create: (r, v) => writes.push(() => r.create(v)),
          delete: (r) => writes.push(() => r.delete()),
        });
        for (const w of writes) await w();
        return out;
      });
      lock = run.catch(() => {});
      return run;
    },
    dump: (name) => [...col(name)].map(([id, d]) => ({ id, ...copy(d) })),
  };
}
