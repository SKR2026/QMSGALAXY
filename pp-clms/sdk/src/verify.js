const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Returns the payload only if the ES256 signature verifies against the CLMS public key.
export async function verifyToken(token, jwk) {
  const [h, p, s] = String(token).split('.');
  if (!h || !p || !s) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(s), new TextEncoder().encode(`${h}.${p}`));
  return ok ? JSON.parse(new TextDecoder().decode(bytes(p))) : null;
}
