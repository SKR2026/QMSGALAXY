// Minimal in-memory Firestore (Admin SDK subset) for unit tests.
export class FakeDb {
  constructor() { this.data = new Map(); this.n = 0; }
  col(name) { if (!this.data.has(name)) this.data.set(name, new Map()); return this.data.get(name); }
  collection(name) { return new Col(this, name); }
  async runTransaction(fn) {
    const writes = [];
    const t = { get: (r) => (r instanceof Query ? r.get() : r.get()), set: (r, d) => writes.push(() => r.set(d)), update: (r, d) => writes.push(() => r.update(d)), delete: (r) => writes.push(() => r.delete()), create: (r, d) => writes.push(() => r.create(d)) };
    const out = await fn(t); for (const w of writes) await w(); return out;
  }
  batch() { const w = []; return { set: (r, d) => w.push(() => r.set(d)), update: (r, d) => w.push(() => r.update(d)), delete: (r) => w.push(() => r.delete()), commit: async () => { for (const x of w) await x(); } }; }
  dump(name) { return [...this.col(name).entries()].map(([id, d]) => ({ id, ...d })); }
}
const clone = (o) => JSON.parse(JSON.stringify(o));
class Snap { constructor(ref, d) { this.ref = ref; this.id = ref.id; this._d = d; this.exists = d !== undefined; } data() { return this._d === undefined ? undefined : clone(this._d); } }
class Ref {
  constructor(db, col, id) { this.db = db; this.colName = col; this.id = id; }
  async get() { return new Snap(this, this.db.col(this.colName).get(this.id)); }
  async set(d, opt) { const cur = this.db.col(this.colName).get(this.id); this.db.col(this.colName).set(this.id, opt?.merge ? { ...(cur || {}), ...clone(d) } : clone(d)); }
  async create(d) { if (this.db.col(this.colName).has(this.id)) { const e = new Error(`6 ALREADY_EXISTS: document ${this.id} already exists`); e.code = 6; throw e; } return this.set(d); }
  async update(d) { const cur = this.db.col(this.colName).get(this.id); if (!cur) throw new Error(`NOT_FOUND ${this.colName}/${this.id}`); const next = { ...cur }; for (const [k, v] of Object.entries(d)) { if (v === undefined) throw new Error(`undefined value for ${k} in update ${this.colName}/${this.id}`); next[k] = clone(v); } this.db.col(this.colName).set(this.id, next); }
  async delete() { this.db.col(this.colName).delete(this.id); }
}
class Query {
  constructor(db, name, f = [], lim = Infinity, ord = null) { this.db = db; this.name = name; this.f = f; this.lim = lim; this.ord = ord; }
  where(k, op, v) { return new Query(this.db, this.name, [...this.f, [k, op, v]], this.lim, this.ord); }
  limit(n) { return new Query(this.db, this.name, this.f, n, this.ord); }
  orderBy(k, dir = 'asc') { return new Query(this.db, this.name, this.f, this.lim, [k, dir]); }
  async get() {
    let rows = [...this.db.col(this.name).entries()].filter(([, d]) => this.f.every(([k, op, v]) => {
      const x = d[k]; switch (op) { case '==': return x === v || (v === null && x === undefined && false); case '!=': return x !== v; case '<': return x < v; case '<=': return x <= v; case '>': return x > v; case '>=': return x >= v; case 'in': return v.includes(x); case 'array-contains': return Array.isArray(x) && x.includes(v); default: throw new Error(`op ${op}`); }
    }));
    if (this.ord) { const [k, dir] = this.ord; rows.sort((a, b) => (a[1][k] < b[1][k] ? -1 : a[1][k] > b[1][k] ? 1 : 0) * (dir === 'desc' ? -1 : 1)); }
    rows = rows.slice(0, this.lim);
    const docs = rows.map(([id, d]) => new Snap(new Ref(this.db, this.name, id), d));
    return { docs, empty: !docs.length, size: docs.length };
  }
}
class Col extends Query { constructor(db, name) { super(db, name); } doc(id) { return new Ref(this.db, this.name, id || `auto${++this.db.n}`); } async add(d) { const r = this.doc(); await r.set(d); return r; } }
export const fakeAuth = () => { const users = new Map(); return { users, async createUser({ email, displayName }) { const uid = `u_${users.size + 1}`; users.set(uid, { uid, email, displayName }); return { uid }; }, async getUserByEmail(e) { return [...users.values()].find((u) => u.email === e); }, async updateUser(uid, p) { Object.assign(users.get(uid) || {}, p); }, async generatePasswordResetLink(e) { return `https://reset.example/${e}`; } }; };
export const fakeMailer = (configured = true) => { const sent = []; return { configured, sent, failNext: 0, async send(m) { if (this.failNext > 0) { this.failNext--; throw new Error('SMTP down'); } sent.push(m); return { id: `m${sent.length}` }; } }; };
