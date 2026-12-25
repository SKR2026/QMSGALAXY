// Stands in for frontend/src/backend-client.js in browser tests (no Firebase needed).
export async function createClient() {
  let listener;
  return {
    serviceUrl: location.origin,
    onUser: (fn) => { listener = fn; fn({}); },
    signIn: async () => {}, resetPassword: async () => {}, signOut: async () => listener(null),
    call: async (action, data) => {
      const r = await (await fetch('/__test/admin', { method: 'POST', body: JSON.stringify({ action, data }) })).json();
      if (r.error) throw new Error(r.error);
      return r.result;
    },
  };
}
