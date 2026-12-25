// The only file that talks to Firebase.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { firebaseConfig } from './firebase-config.js';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

export async function createClient() {
  // Firebase Hosting serves the config of whichever project (dev or prod) this is deployed to.
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  // On Firebase Hosting, use the settings of the project it is deployed to (keeps dev and prod apart).
  // On any other website (e.g. qmsgalaxy.com/pp-clms/) use skr-clms: that site's own
  // /__/firebase/init.json could belong to a different project.
  const onFirebase = /\.(web\.app|firebaseapp\.com)$/.test(location.hostname);
  let config = local ? { projectId: 'demo-clms', authDomain: 'demo-clms.firebaseapp.com' } : firebaseConfig;
  if (onFirebase || local) {
    try {
      const res = await fetch('/__/firebase/init.json');
      if (res.ok) config = await res.json();
    } catch { /* keep the fallback */ }
  }
  const app = initializeApp({ ...config, apiKey: config.apiKey || 'demo-key' });
  const auth = getAuth(app);
  const functions = getFunctions(app, 'asia-south1');
  if (local) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  }
  const callable = httpsCallable(functions, 'adminApi');
  return {
    // Where applications load the SDK and validate licenses: always the CLMS project's hosting.
    serviceUrl: onFirebase || local ? location.origin : `https://${config.projectId}.web.app`,
    onUser: (fn) => onAuthStateChanged(auth, fn),
    signIn: (email, password) => signInWithEmailAndPassword(auth, email, password),
    resetPassword: (email) => sendPasswordResetEmail(auth, email),
    signOut: () => signOut(auth),
    call: async (action, data) => (await callable({ action, data })).data,
  };
}
