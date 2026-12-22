// Google Secret Manager access at RUN time (nothing is bound at deploy time, so a new value applies at once).
import { SecretManagerServiceClient } from '@google-cloud/secret-manager';

export function createSecretStore({ projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT } = {}) {
  const client = new SecretManagerServiceClient(); const cache = new Map();
  const parent = `projects/${projectId}`;
  return {
    async get(name) {
      const hit = cache.get(name); if (hit && Date.now() - hit.t < 30000) return hit.v;
      let v = null;
      try { const [r] = await client.accessSecretVersion({ name: `${parent}/secrets/${name}/versions/latest` }); v = r.payload.data.toString('utf8'); }
      catch (e) { if (e.code !== 5 && !/NOT_FOUND/.test(String(e.message))) throw e; }
      cache.set(name, { t: Date.now(), v }); return v;
    },
    async set(name, value) {
      try { await client.getSecret({ name: `${parent}/secrets/${name}` }); }
      catch (e) { if (e.code !== 5 && !/NOT_FOUND/.test(String(e.message))) throw e; await client.createSecret({ parent, secretId: name, secret: { replication: { automatic: {} } } }); }
      await client.addSecretVersion({ parent: `${parent}/secrets/${name}`, payload: { data: Buffer.from(String(value), 'utf8') } });
      cache.delete(name);
    },
    async remove(name) { try { await client.deleteSecret({ name: `${parent}/secrets/${name}` }); } catch (e) { if (e.code !== 5 && !/NOT_FOUND/.test(String(e.message))) throw e; } cache.delete(name); }
  };
}
export const memorySecrets = (init = {}) => { const m = new Map(Object.entries(init)); return { m, get: async n => (m.has(n) ? m.get(n) : null), set: async (n, v) => { m.set(n, String(v)); }, remove: async n => { m.delete(n); } }; };
