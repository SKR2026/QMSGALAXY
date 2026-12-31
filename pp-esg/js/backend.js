// The only file that talks to Firebase.
// Configuration: firebase-config.json next to index.html if present (needed on your own website
// or in a subfolder); otherwise Firebase Hosting's reserved URL when served from the root.
import { assertLicensed } from './clms.js';
import { cached } from './cache.js';

let auth, callable;

async function readConfig(url) {
  try {
    const config = await (await fetch(url, { cache: 'no-store' })).json();
    return config.apiKey && config.projectId ? config : null;
  } catch { return null; }
}

export async function init(onUser) {
  // In a subfolder never fall back to the root URL: it may belong to the main website's project.
  const atRoot = new URL('.', location.href).pathname === '/';
  const config = (await readConfig('firebase-config.json')) || (atRoot ? await readConfig('/__/firebase/init.json') : null);
  if (!config) throw new Error('Firebase configuration not found');
  firebase.initializeApp(config);
  auth = firebase.auth();
  callable = firebase.app().functions('asia-south1').httpsCallable('api', { timeout: 540000 });
  await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
  auth.onAuthStateChanged((user) => onUser(user ? { uid: user.uid } : null));
}
export const signIn = (email, password) => auth.signInWithEmailAndPassword(email, password);
export const signOut = () => auth.signOut();
export async function api(action, data = {}) {
  assertLicensed(action);
  return cached(action, data, async () => (await callable({ action, data })).data);
}
export function errorText(e) {
  const code = e.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) return 'Email or password is incorrect.';
  if (/too-many-requests/.test(code)) return 'Too many failed attempts. Wait a few minutes or reset your password.';
  if (/user-disabled/.test(code)) return 'This account is deactivated.';
  if (/network/.test(code)) return 'Network problem. Check your connection.';
  return e.message || 'Something went wrong.';
}
