// ─────────────────────────────────────────────────────────────
//  PTMS – Authentication Module
//  Handles login, logout, session, role detection.
// ─────────────────────────────────────────────────────────────

import { clean } from "./safe.js";
import { auth, db } from "./firebase.v2.js";
import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  doc, getDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// ── Current session state ────────────────────────────────────
export let currentUser = null;   // { uid, email, name, role, plantId, plantName }

// ── Login ────────────────────────────────────────────────────
export async function loginUser(email, password) {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  const profile    = await fetchUserProfile(credential.user.uid);
  if (!profile.isActive) {
    await signOut(auth);
    throw new Error("Your account has been deactivated. Contact your administrator.");
  }
  return profile;
}

// ── Logout ───────────────────────────────────────────────────
export async function logoutUser() {
  await signOut(auth);
  currentUser = null;
  window.location.href = "index.html";
}

// ── Fetch user profile from Firestore ────────────────────────
async function fetchUserProfile(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  if (!snap.exists()) throw new Error("User profile not found.");
  const data = clean(snap.data());

  let plantName = "";
  if (data.plantId && data.isActive !== false) {
    const pSnap = await getDoc(doc(db, "plants", data.plantId));
    if (pSnap.exists()) plantName = clean(pSnap.data()).name;
  }

  currentUser = {
    uid,
    email:     data.email,
    name:      data.name,
    role:      data.role,          // "superAdmin" | "plantUser"
    plantId:   data.plantId || null,
    plantName: plantName,
    isActive:  data.isActive
  };
  return currentUser;
}

// ── Auth state observer ──────────────────────────────────────
// Call this once at app start. Calls onLoggedIn(user) or onLoggedOut().
export function observeAuth(onLoggedIn, onLoggedOut) {
  onAuthStateChanged(auth, async firebaseUser => {
    if (firebaseUser) {
      try {
        const profile = await fetchUserProfile(firebaseUser.uid);
        if (profile.isActive === false) { await signOut(auth); return; }
        onLoggedIn(profile);
      } catch (e) {
        console.error("Auth profile error:", e);
        onLoggedOut();
      }
    } else {
      currentUser = null;
      onLoggedOut();
    }
  });
}

// ── Change Password ──────────────────────────────────────────
export async function changePassword(currentPassword, newPassword) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not logged in.");
  // Re-authenticate first (required by Firebase before sensitive operations)
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

// ── Role guards ──────────────────────────────────────────────
export function requireSuperAdmin() {
  if (!currentUser || currentUser.role !== "superAdmin") {
    alert("Access denied.");
    window.location.href = "index.html";
    return false;
  }
  return true;
}

export function requirePlantUser() {
  if (!currentUser || !["plantUser","superAdmin","management"].includes(currentUser.role)) {
    alert("Please log in.");
    window.location.href = "index.html";
    return false;
  }
  return true;
}
