// ─────────────────────────────────────────────────────────────
//  PTMS – Admin Module
//  Super Admin only: manage plants, manage users.
// ─────────────────────────────────────────────────────────────

import { clean } from "./safe.js";
import { db, auth, app } from "./firebase.v2.js";
import {
  collection, doc, getDocs, addDoc, updateDoc, deleteDoc, setDoc,
  query, orderBy, serverTimestamp, getDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getStorage, ref, uploadBytes, getDownloadURL, deleteObject }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js";
import { sendPasswordResetEmail }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFunctions, httpsCallable }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-functions.js";
import { requireSuperAdmin } from "./auth.v2.js";
import { getEmailConfig, saveEmailConfig, loadEmailConfig } from "./email.v2.js";

// ── Cloud Functions client ────────────────────────────────────
const fns = getFunctions(app, "asia-south1");

// ── Entry point ───────────────────────────────────────────────
export async function showAdminPage(container, user) {
  if (!requireSuperAdmin()) return;
  container.innerHTML = `
    <div class="page-title">⚙️ Admin Panel</div>
    <div class="tab-bar">
      <button class="tab-btn active" data-tab="plants">🏭 Plants</button>
      <button class="tab-btn" data-tab="users">👥 Users</button>
      <button class="tab-btn" data-tab="email">📧 Email Settings</button>
      <button class="tab-btn" data-tab="gmail">🔑 Gmail Credentials</button>
      <button class="tab-btn" data-tab="danger" style="color:#c62828">🗑️ Danger Zone</button>
    </div>
    <div id="tabPlants" class="tab-panel active"></div>
    <div id="tabUsers"  class="tab-panel"></div>
    <div id="tabEmail"  class="tab-panel"></div>
    <div id="tabGmail"  class="tab-panel"></div>
    <div id="tabDanger" class="tab-panel"></div>
  `;

  // Tab switching
  container.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".tab-btn, .tab-panel").forEach(el => el.classList.remove("active"));
      btn.classList.add("active");
      container.querySelector(`#tab${capitalize(btn.dataset.tab)}`).classList.add("active");
    });
  });

  // Run each tab independently so one failure doesn't block others
  await Promise.allSettled([
    renderPlantsTab(container.querySelector("#tabPlants")),
    renderUsersTab(container.querySelector("#tabUsers")),
    renderEmailTab(container.querySelector("#tabEmail")),
    renderGmailTab(container.querySelector("#tabGmail")),
    renderDangerTab(container.querySelector("#tabDanger"), user),
  ]);
}

// ══════════════════════════════════════════════════════════════
//  PLANTS TAB
// ══════════════════════════════════════════════════════════════
async function renderPlantsTab(el) {
  el.innerHTML = `
    <div class="page-actions">
      <button class="btn btn-primary" id="addPlantBtn">+ Add Plant</button>
    </div>
    <div class="card">
      <div class="card-header">Plants Master</div>
      <div class="card-body table-wrap" id="plantsTableWrap">
        <div class="spinner"></div>
      </div>
    </div>
  `;
  el.querySelector("#addPlantBtn").addEventListener("click", () => openPlantModal());
  await loadPlantsTable(el.querySelector("#plantsTableWrap"));
}

async function loadPlantsTable(wrap) {
  const snap = await getDocs(query(collection(db, "plants"), orderBy("code")));
  if (snap.empty) {
    wrap.innerHTML = `<div class="empty-state"><div class="empty-icon">🏭</div><p>No plants added yet.</p></div>`;
    return;
  }
  let rows = "";
  snap.forEach(d => {
    const p = clean(d.data());
    const notifyCount = p.notifyPersons?.length || 0;
    const notifyCell  = notifyCount
      ? `<span title="${p.notifyPersons.map(x=>x.name||x.emails?.join(', ')).join('\n')}"
           style="display:inline-flex;align-items:center;gap:.3rem;background:#e8f0fe;color:#1a73e8;border-radius:999px;padding:.18rem .6rem;font-size:.75rem;font-weight:700;cursor:default">
           🔔 ${notifyCount} person${notifyCount>1?"s":""}
         </span>`
      : `<span style="color:#ccc;font-size:.82rem">—</span>`;
    rows += `
      <tr>
        <td><span class="dispatch-id">${p.code}</span></td>
        <td><strong>${p.name}</strong></td>
        <td>${p.location || "—"}</td>
        <td>${p.contactPerson || "—"}</td>
        <td>${p.phone || "—"}</td>
        <td>${notifyCell}</td>
        <td><span class="badge ${p.isActive ? 'badge-green' : 'badge-grey'}">${p.isActive ? 'Active' : 'Inactive'}</span></td>
        <td>
          <button class="btn btn-outline btn-sm" onclick="editPlant('${d.id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="togglePlant('${d.id}', ${p.isActive})">
            ${p.isActive ? 'Deactivate' : 'Activate'}
          </button>
          <button class="btn btn-sm" style="background:#7f1d1d;color:#fff" onclick="deletePlant('${d.id}','${p.name}')">🗑 Delete</button>
        </td>
      </tr>`;
  });
  wrap.innerHTML = `
    <table>
      <thead><tr>
        <th>Code</th><th>Name</th><th>Location</th>
        <th>Contact</th><th>Phone</th><th>🔔 Notify</th><th>Status</th><th>Actions</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function openPlantModal(existingId = null, existing = null) {
  const title = existingId ? "Edit Plant" : "Add New Plant";
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <span>${title}</span>
        <button class="btn-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-row">
          <div class="form-group">
            <label>Plant Code *</label>
            <input type="text" id="pCode" placeholder="e.g. PA" maxlength="10"
              value="${existing?.code || ''}" ${existingId ? 'readonly' : ''}>
          </div>
          <div class="form-group">
            <label>Plant Name *</label>
            <input type="text" id="pName" placeholder="Plant A – Ahmedabad" value="${existing?.name || ''}">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Location</label>
            <input type="text" id="pLocation" placeholder="City, State" value="${existing?.location || ''}">
          </div>
          <div class="form-group">
            <label>Contact Person</label>
            <input type="text" id="pContact" placeholder="Name" value="${existing?.contactPerson || ''}">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Phone</label>
            <input type="text" id="pPhone" placeholder="+91 00000 00000" value="${existing?.phone || ''}">
          </div>
          <div class="form-group">
            <label>Email</label>
            <input type="email" id="pEmail" placeholder="plant@company.com" value="${existing?.email || ''}">
          </div>
        </div>
        <div class="form-row single">
          <div class="form-group">
            <label>Notes</label>
            <textarea id="pNotes" placeholder="Optional remarks">${existing?.notes || ''}</textarea>
          </div>
        </div>

        <!-- ── Notification Contacts ── -->
        <div class="pn-section">
          <div class="pn-section-title">
            🔔 Dispatch Notification Contacts
            <span class="pn-badge">Auto-notified on dispatch</span>
          </div>
          <div style="font-size:.78rem;color:#666;margin-bottom:.7rem">
            These people will receive an email whenever a dispatch is confirmed involving this plant.
          </div>
          <div class="pn-col-labels">
            <span>Person Name</span>
            <span>Email(s) — press <kbd style="background:#f0f0f8;border-radius:4px;padding:1px 5px;font-size:.72rem">Enter</kbd> or <kbd style="background:#f0f0f8;border-radius:4px;padding:1px 5px;font-size:.72rem">+</kbd> after each</span>
            <span></span>
          </div>
          <div id="pn-rows-container"></div>
          <button type="button" class="pn-add-btn" id="pnAddBtn">＋ Add Person</button>
        </div>

        <div id="plantFormError" class="error-msg hidden"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" id="cancelPlantBtn">Cancel</button>
        <button class="btn btn-primary" id="savePlantBtn">💾 Save Plant</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  backdrop.querySelector(".btn-close").onclick = () => backdrop.remove();
  backdrop.querySelector("#cancelPlantBtn").onclick  = () => backdrop.remove();
  backdrop.querySelector("#savePlantBtn").onclick = async () => {
    await savePlant(backdrop, existingId);
  };

  // ── Inject notification styles (once) ────────────────────────
  if (!document.getElementById("pn-modal-styles")) {
    const s = document.createElement("style");
    s.id = "pn-modal-styles";
    s.textContent = `
      .pn-section{margin-top:1.1rem;border-top:2px solid #f0f0f8;padding-top:1rem}
      .pn-section-title{font-size:.82rem;font-weight:700;color:#4a4a6a;text-transform:uppercase;letter-spacing:.05em;margin-bottom:.4rem;display:flex;align-items:center;gap:.45rem;flex-wrap:wrap}
      .pn-badge{background:#e8f0fe;color:#1a73e8;border-radius:999px;padding:.1rem .55rem;font-size:.7rem;font-weight:700}
      .pn-col-labels{display:grid;grid-template-columns:1fr 1.6fr auto;gap:.6rem;margin-bottom:.3rem}
      .pn-col-labels span{font-size:.7rem;font-weight:700;color:#aaa;text-transform:uppercase;letter-spacing:.04em}
      .pn-row{display:grid;grid-template-columns:1fr 1.6fr auto;gap:.6rem;align-items:start;margin-bottom:.5rem}
      .pn-row input.pn-name-input{width:100%;padding:.42rem .7rem;border:1.5px solid #d0d0e8;border-radius:8px;font-size:.88rem;color:#1a1a2e;background:#fafaff;box-sizing:border-box;transition:border-color .18s}
      .pn-row input.pn-name-input:focus{outline:none;border-color:#4f8ef7;background:#fff}
      .pn-tags{display:flex;flex-wrap:wrap;gap:.3rem;padding:.32rem .5rem;border:1.5px solid #d0d0e8;border-radius:8px;background:#fafaff;min-height:36px;cursor:text;transition:border-color .18s;align-items:center}
      .pn-tags:focus-within{border-color:#4f8ef7;background:#fff}
      .pn-tag{display:inline-flex;align-items:center;gap:.22rem;background:#e8f0fe;color:#1a1a2e;border-radius:999px;padding:.16rem .52rem .16rem .58rem;font-size:.76rem;font-weight:600;white-space:nowrap;max-width:200px;overflow:hidden;text-overflow:ellipsis}
      .pn-tag .pn-tag-del{background:none;border:none;cursor:pointer;color:#5f6368;font-size:.82rem;line-height:1;padding:0 1px}
      .pn-tag .pn-tag-del:hover{color:#c62828}
      .pn-tags input[type=email]{border:none!important;background:transparent!important;outline:none;padding:.12rem .3rem;font-size:.82rem;min-width:150px;flex:1;color:#1a1a2e}
      .pn-email-hint{font-size:.68rem;color:#bbb;margin-top:.18rem}
      .pn-del-btn{background:none;border:none;cursor:pointer;color:#c62828;font-size:1rem;display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:7px;margin-top:3px;transition:background .15s;flex-shrink:0}
      .pn-del-btn:hover{background:#ffebee}
      .pn-add-btn{background:none;border:1.5px dashed #4f8ef7;color:#4f8ef7;font-weight:700;font-size:.82rem;padding:.35rem .85rem;border-radius:8px;cursor:pointer;margin-top:.3rem;transition:background .15s}
      .pn-add-btn:hover{background:#e8f0fe}
    `;
    document.head.appendChild(s);
  }

  // ── Notification row helpers ──────────────────────────────────
  const pnEmailMap = new Map();   // rowId → string[]
  let pnSeq = 0;

  function pnIsValidEmail(e) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
  }

  function pnAddTag(tagsEl, emailInputEl, email) {
    email = email.trim().toLowerCase();
    if (!email || !pnIsValidEmail(email)) return false;
    const rid = tagsEl.dataset.rowid;
    const arr = pnEmailMap.get(rid) || [];
    if (arr.includes(email)) return false;
    arr.push(email);
    pnEmailMap.set(rid, arr);
    const tag = document.createElement("span");
    tag.className = "pn-tag";
    tag.title = email;
    tag.innerHTML = `${email} <button type="button" class="pn-tag-del">✕</button>`;
    tag.querySelector(".pn-tag-del").onclick = () => {
      const i = arr.indexOf(email); if (i > -1) arr.splice(i, 1); tag.remove();
    };
    tagsEl.insertBefore(tag, emailInputEl);
    emailInputEl.value = "";
    return true;
  }

  function pnBuildRow(data = {}) {
    pnSeq++;
    const rid = `pnr-${pnSeq}`;
    pnEmailMap.set(rid, data.emails ? [...data.emails] : []);

    const row = document.createElement("div");
    row.className = "pn-row"; row.dataset.rowid = rid;

    // Name
    const nameInp = document.createElement("input");
    nameInp.type = "text"; nameInp.className = "pn-name-input";
    nameInp.placeholder = "Person name"; nameInp.value = data.name || "";
    nameInp.autocomplete = "off";

    // Email tags
    const wrap = document.createElement("div");
    const tagsEl = document.createElement("div");
    tagsEl.className = "pn-tags"; tagsEl.dataset.rowid = rid;
    tagsEl.title = "Type email then Enter or +";
    const emailInp = document.createElement("input");
    emailInp.type = "email"; emailInp.placeholder = "email@co.com then ＋";
    emailInp.autocomplete = "off"; emailInp.spellcheck = false;

    // Restore existing emails
    (data.emails || []).forEach(em => {
      const arr = pnEmailMap.get(rid);
      const tag = document.createElement("span");
      tag.className = "pn-tag"; tag.title = em;
      tag.innerHTML = `${em} <button type="button" class="pn-tag-del">✕</button>`;
      tag.querySelector(".pn-tag-del").onclick = () => {
        const i = arr.indexOf(em); if (i > -1) arr.splice(i, 1); tag.remove();
      };
      tagsEl.appendChild(tag);
    });
    tagsEl.appendChild(emailInp);
    tagsEl.addEventListener("click", () => emailInp.focus());

    emailInp.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === "+") {
        e.preventDefault();
        pnAddTag(tagsEl, emailInp, emailInp.value.replace(/\+$/,""));
      }
      if (e.key === "Backspace" && !emailInp.value) {
        const arr = pnEmailMap.get(rid) || [];
        if (arr.length) { arr.pop(); tagsEl.querySelector(".pn-tag:last-of-type")?.remove(); }
      }
    });
    emailInp.addEventListener("blur", () => {
      if (emailInp.value.trim()) pnAddTag(tagsEl, emailInp, emailInp.value.trim());
    });

    const hint = document.createElement("div");
    hint.className = "pn-email-hint";
    hint.textContent = "Press Enter or + to add multiple emails";
    wrap.appendChild(tagsEl); wrap.appendChild(hint);

    // Delete row
    const delBtn = document.createElement("button");
    delBtn.type = "button"; delBtn.className = "pn-del-btn"; delBtn.title = "Remove";
    delBtn.textContent = "🗑";
    delBtn.onclick = () => { pnEmailMap.delete(rid); row.remove(); };

    row.appendChild(nameInp); row.appendChild(wrap); row.appendChild(delBtn);
    return row;
  }

  // ── Populate rows ─────────────────────────────────────────────
  const pnContainer = backdrop.querySelector("#pn-rows-container");
  const existingPersons = existing?.notifyPersons || [];
  if (existingPersons.length) {
    existingPersons.forEach(p => pnContainer.appendChild(pnBuildRow(p)));
  } else {
    pnContainer.appendChild(pnBuildRow()); // one blank row
  }

  backdrop.querySelector("#pnAddBtn").onclick = () => {
    pnContainer.appendChild(pnBuildRow());
    pnContainer.lastElementChild?.querySelector(".pn-name-input")?.focus();
  };

  // ── Expose collector for savePlant ────────────────────────────
  backdrop._getNotifyPersons = () => {
    const persons = [];
    pnContainer.querySelectorAll(".pn-row").forEach(row => {
      const rid    = row.dataset.rowid;
      const name   = row.querySelector(".pn-name-input")?.value.trim() || "";
      const einp   = row.querySelector(".pn-tags input[type=email]");
      if (einp?.value.trim()) pnAddTag(row.querySelector(".pn-tags"), einp, einp.value.trim());
      const emails = pnEmailMap.get(rid) || [];
      if (name || emails.length) persons.push({ name, emails });
    });
    return persons;
  };
}

async function savePlant(backdrop, existingId) {
  const errEl = backdrop.querySelector("#plantFormError");
  const code  = backdrop.querySelector("#pCode").value.trim().toUpperCase();
  const name  = backdrop.querySelector("#pName").value.trim();
  if (!code || !name) {
    errEl.textContent = "Plant Code and Name are required.";
    errEl.classList.remove("hidden");
    return;
  }
  const data = {
    code,
    name,
    location:      backdrop.querySelector("#pLocation").value.trim(),
    contactPerson: backdrop.querySelector("#pContact").value.trim(),
    phone:         backdrop.querySelector("#pPhone").value.trim(),
    email:         backdrop.querySelector("#pEmail").value.trim(),
    notes:         backdrop.querySelector("#pNotes").value.trim(),
    notifyPersons: backdrop._getNotifyPersons ? backdrop._getNotifyPersons() : [],
    isActive:      true,
    updatedAt:     serverTimestamp(),
  };
  try {
    if (existingId) {
      await updateDoc(doc(db, "plants", existingId), data);
      window.showToast("Plant updated.", "success");
    } else {
      data.createdAt = serverTimestamp();
      await addDoc(collection(db, "plants"), data);
      window.showToast("Plant added.", "success");
    }
    backdrop.remove();
    // Refresh table
    const wrap = document.querySelector("#plantsTableWrap");
    if (wrap) await loadPlantsTable(wrap);
  } catch (e) {
    errEl.textContent = e.message;
    errEl.classList.remove("hidden");
  }
}

// Global handlers for inline buttons
window.editPlant = async (plantId) => {
  const snap = await getDoc(doc(db, "plants", plantId));
  if (snap.exists()) openPlantModal(plantId, clean(snap.data()));
};

window.togglePlant = async (plantId, currentlyActive) => {
  if (!confirm(`${currentlyActive ? 'Deactivate' : 'Activate'} this plant?`)) return;
  await updateDoc(doc(db, "plants", plantId), {
    isActive: !currentlyActive,
    updatedAt: serverTimestamp()
  });
  window.showToast(`Plant ${currentlyActive ? 'deactivated' : 'activated'}.`, "info");
  const wrap = document.querySelector("#plantsTableWrap");
  if (wrap) await loadPlantsTable(wrap);
};

// ══════════════════════════════════════════════════════════════
//  USERS TAB
// ══════════════════════════════════════════════════════════════
async function renderUsersTab(el) {
  el.innerHTML = `
    <div class="page-actions">
      <button class="btn btn-primary" id="addUserBtn">+ Add User</button>
    </div>
    <div class="card">
      <div class="card-header">System Users</div>
      <div class="card-body table-wrap" id="usersTableWrap">
        <div class="spinner"></div>
      </div>
    </div>
  `;
  el.querySelector("#addUserBtn").addEventListener("click", () => openUserModal());
  await loadUsersTable(el.querySelector("#usersTableWrap"));
}

async function loadUsersTable(wrap) {
  const [userSnap, plantSnap] = await Promise.all([
    getDocs(query(collection(db, "users"), orderBy("name"))),
    getDocs(collection(db, "plants"))
  ]);
  const plantMap = {};
  plantSnap.forEach(d => { plantMap[d.id] = clean(d.data()).name; });

  if (userSnap.empty) {
    wrap.innerHTML = `<div class="empty-state"><div class="empty-icon">👥</div><p>No users yet.</p></div>`;
    return;
  }
  let rows = "";
  userSnap.forEach(d => {
    const u = clean(d.data());
    rows += `
      <tr>
        <td><strong>${u.name}</strong></td>
        <td>${u.email}</td>
        <td><span class="badge ${u.role === 'superAdmin' ? 'badge-orange' : 'badge-blue'}">${u.role}</span></td>
        <td>${u.plantId ? (plantMap[u.plantId] || u.plantId) : '—'}</td>
        <td><span class="badge ${u.isActive ? 'badge-green' : 'badge-grey'}">${u.isActive ? 'Active' : 'Inactive'}</span></td>
        <td>
          <button class="btn btn-outline btn-sm" onclick="editUser('${d.id}')">Edit</button>
          <button class="btn btn-outline btn-sm" onclick="resetPassword('${u.email}')">Reset Pwd</button>
          <button class="btn btn-danger btn-sm" onclick="toggleUser('${d.id}', ${u.isActive})">
            ${u.isActive ? 'Deactivate' : 'Activate'}
          </button>
          <button class="btn btn-sm" style="background:#7f1d1d;color:#fff" onclick="deleteUser('${d.id}','${u.name}','${u.email}')">🗑 Delete</button>
        </td>
      </tr>`;
  });
  wrap.innerHTML = `
    <table>
      <thead><tr>
        <th>Name</th><th>Email</th><th>Role</th>
        <th>Plant</th><th>Status</th><th>Actions</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

async function openUserModal() {
  // Load plants for dropdown
  const plantSnap = await getDocs(query(collection(db, "plants"), orderBy("name")));
  let plantOptions = `<option value="">— Select Plant —</option>`;
  plantSnap.forEach(d => {
    plantOptions += `<option value="${d.id}">${clean(d.data()).name} (${clean(d.data()).code})</option>`;
  });

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <span>Add New User</span>
        <button class="btn-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-row">
          <div class="form-group">
            <label>Full Name *</label>
            <input type="text" id="uName" placeholder="John Doe">
          </div>
          <div class="form-group">
            <label>Email *</label>
            <input type="email" id="uEmail" placeholder="user@company.com">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Role *</label>
            <select id="uRole">
              <option value="plantUser">Plant User</option>
              <option value="superAdmin">Super Admin</option>
              <option value="management">Management (view only)</option>
            </select>
          </div>
          <div class="form-group" id="plantGroup">
            <label>Assigned Plant *</label>
            <select id="uPlant">${plantOptions}</select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Temporary Password *</label>
            <input type="password" id="uPassword" placeholder="Min 6 characters">
          </div>
          <div class="form-group">
            <label>Confirm Password *</label>
            <input type="password" id="uPassword2" placeholder="Repeat password">
          </div>
        </div>
        <p class="text-muted mt-1">User will be prompted to change their password on first login.</p>
        <div id="userFormError" class="error-msg hidden mt-1"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" id="cancelUserBtn">Cancel</button>
        <button class="btn btn-primary" id="saveUserBtn">Create User</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);

  const roleSelect = backdrop.querySelector("#uRole");
  const plantGroup = backdrop.querySelector("#plantGroup");
  roleSelect.addEventListener("change", () => {
    plantGroup.style.display = roleSelect.value === "plantUser" ? "" : "none";
  });
  backdrop.querySelector(".btn-close").onclick       = () => backdrop.remove();
  backdrop.querySelector("#cancelUserBtn").onclick   = () => backdrop.remove();
  backdrop.querySelector("#saveUserBtn").onclick = async () => {
    await createUser(backdrop);
  };
}

async function createUser(backdrop) {
  const errEl   = backdrop.querySelector("#userFormError");
  const saveBtn = backdrop.querySelector("#saveUserBtn");
  const name    = backdrop.querySelector("#uName").value.trim();
  const email   = backdrop.querySelector("#uEmail").value.trim();
  const role    = backdrop.querySelector("#uRole").value;
  const plantId = backdrop.querySelector("#uPlant").value;
  const pwd     = backdrop.querySelector("#uPassword").value;
  const pwd2    = backdrop.querySelector("#uPassword2").value;

  const showErr = msg => {
    errEl.textContent = msg;
    errEl.classList.remove("hidden");
  };
  errEl.classList.add("hidden");

  if (!name || !email || !pwd)                       return showErr("All fields are required.");
  if (pwd !== pwd2)                                  return showErr("Passwords do not match.");
  if (pwd.length < 6)                                return showErr("Password must be at least 6 characters.");
  if (role === "plantUser" && !plantId)              return showErr("Please assign a plant.");

  saveBtn.disabled = true;
  saveBtn.textContent = "Creating…";

  try {
    const createPtmsUser = httpsCallable(fns, "createPtmsUser");
    await createPtmsUser({ name, email, password: pwd, role, plantId: plantId || null });

    window.showToast("User created successfully.", "success");
    backdrop.remove();
    const wrap = document.querySelector("#usersTableWrap");
    if (wrap) await loadUsersTable(wrap);
  } catch (e) {
    showErr(e?.message || "Failed to create user.");
    saveBtn.disabled = false;
    saveBtn.textContent = "Create User";
  }
}

window.resetPassword = async (email) => {
  if (!confirm(`Send password reset email to ${email}?`)) return;
  await sendPasswordResetEmail(auth, email);
  window.showToast("Password reset email sent.", "info");
};

window.toggleUser = async (userId, currentlyActive) => {
  if (!confirm(`${currentlyActive ? 'Deactivate' : 'Activate'} this user?`)) return;
  await updateDoc(doc(db, "users", userId), { isActive: !currentlyActive, updatedAt: serverTimestamp() });
  window.showToast(`User ${currentlyActive ? 'deactivated' : 'activated'}.`, "info");
  const wrap = document.querySelector("#usersTableWrap");
  if (wrap) await loadUsersTable(wrap);
};

// ══════════════════════════════════════════════════════════════
//  EMAIL SETTINGS TAB  –  chip / tag input UI
// ══════════════════════════════════════════════════════════════

// ── Shared state for the chip UI ──────────────────────────────
// chipState holds the live arrays while the user edits.
// Populated from Firestore on load; flushed to Firestore on save.
let chipState = {
  onDispatch:    { to: [], cc: [] },
  onReceipt:     { to: [], cc: [] },
  onDiscrepancy: { to: [], cc: [] },
};

function normaliseArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(v => String(v).trim()).filter(Boolean);
  // Legacy semicolon/comma string stored before this update
  return String(val).split(/[,;]+/).map(v => v.trim()).filter(Boolean);
}

function isValidEmail(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
}

// ── Chip CSS (injected once) ──────────────────────────────────
function injectChipStyles() {
  if (document.getElementById("ptms-chip-styles")) return;
  const s = document.createElement("style");
  s.id = "ptms-chip-styles";
  s.textContent = `
    .chip-box {
      display:flex; flex-wrap:wrap; gap:6px; align-items:center;
      min-height:42px; border:1.5px solid #d1d5db; border-radius:10px;
      padding:6px 8px; background:#fff; cursor:text; transition:border-color .2s;
    }
    .chip-box:focus-within { border-color:#3b82f6; box-shadow:0 0 0 3px rgba(59,130,246,.12); }
    .chip-tag {
      display:inline-flex; align-items:center; gap:5px;
      background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe;
      border-radius:50px; padding:3px 10px 3px 12px;
      font-size:12.5px; font-weight:500; white-space:nowrap; max-width:280px;
    }
    .chip-tag span { overflow:hidden; text-overflow:ellipsis; }
    .chip-tag button {
      background:none; border:none; cursor:pointer; color:#93c5fd;
      font-size:14px; line-height:1; padding:0; display:flex; align-items:center;
      transition:color .15s;
    }
    .chip-tag button:hover { color:#1d4ed8; }
    .chip-input {
      border:none; outline:none; font-size:13px; color:#1f2937;
      flex:1; min-width:160px; background:transparent; padding:2px 4px;
    }
    .chip-input::placeholder { color:#9ca3af; }
    .chip-add-btn {
      background:#eff6ff; color:#1d4ed8; border:1.5px solid #bfdbfe;
      border-radius:7px; padding:4px 11px; font-size:12px; font-weight:600;
      cursor:pointer; white-space:nowrap; flex-shrink:0; transition:background .15s;
    }
    .chip-add-btn:hover { background:#dbeafe; }
    .chip-hint { font-size:11.5px; color:#ef4444; min-height:16px; margin-top:3px; }
    .chip-note { font-size:11.5px; color:#6b7280; margin-top:3px; line-height:1.4; }
  `;
  document.head.appendChild(s);
}

// ── Render one chip-input field ───────────────────────────────
function renderChipField(container, eventKey, field, labelText, hint) {
  const wrap = container.querySelector(`[data-chip="${eventKey}-${field}"]`);
  if (!wrap) return;
  const chips = chipState[eventKey][field];

  wrap.innerHTML = `
    <div class="chip-box" id="cb-${eventKey}-${field}">
      ${chips.map(email => `
        <span class="chip-tag">
          <span title="${email}">${email}</span>
          <button type="button"
            data-remove-event="${eventKey}"
            data-remove-field="${field}"
            data-remove-email="${email}"
            aria-label="Remove ${email}">✕</button>
        </span>`).join("")}
      <input class="chip-input"
        id="ci-${eventKey}-${field}"
        type="email" multiple
        placeholder="name@company.com"
        autocomplete="off">
      <button class="chip-add-btn"
        data-add-event="${eventKey}"
        data-add-field="${field}">+ Add</button>
    </div>
    <div class="chip-hint" id="ch-${eventKey}-${field}"></div>
  `;

  // Click on box → focus input
  wrap.querySelector(`#cb-${eventKey}-${field}`)
    .addEventListener("click", ev => {
      if (!ev.target.closest(".chip-tag") && !ev.target.closest(".chip-add-btn"))
        wrap.querySelector(`#ci-${eventKey}-${field}`).focus();
    });

  // Remove chip
  wrap.querySelectorAll("[data-remove-email]").forEach(btn => {
    btn.addEventListener("click", () => {
      const { removeEvent, removeField, removeEmail } = btn.dataset;
      chipState[removeEvent][removeField] =
        chipState[removeEvent][removeField].filter(e => e !== removeEmail);
      renderChipField(container, removeEvent, removeField);
    });
  });

  // Add button
  wrap.querySelector(`[data-add-event="${eventKey}"][data-add-field="${field}"]`)
    .addEventListener("click", () => tryAddChip(container, eventKey, field));

  // Enter / comma key
  wrap.querySelector(`#ci-${eventKey}-${field}`)
    .addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === ",") {
        e.preventDefault();
        tryAddChip(container, eventKey, field);
      }
      // Clear hint on typing
      if (e.key !== "Enter") {
        container.querySelector(`#ch-${eventKey}-${field}`).textContent = "";
      }
    });
}

function tryAddChip(container, eventKey, field) {
  const input = container.querySelector(`#ci-${eventKey}-${field}`);
  const hint  = container.querySelector(`#ch-${eventKey}-${field}`);
  const raw   = (input?.value || "").trim();
  if (!raw) return;

  const parts   = raw.split(/[,;\s]+/).map(e => e.trim()).filter(Boolean);
  const invalid = parts.filter(e => !isValidEmail(e));
  if (invalid.length) {
    hint.textContent = `Invalid: ${invalid.join(", ")}`;
    return;
  }

  const existing = chipState[eventKey][field];
  chipState[eventKey][field] = [...new Set([...existing, ...parts])];
  renderChipField(container, eventKey, field);
  // Restore focus after re-render
  container.querySelector(`#ci-${eventKey}-${field}`)?.focus();
}

// ── Main renderEmailTab ───────────────────────────────────────
async function renderEmailTab(el) {
  injectChipStyles();
  await loadEmailConfig();
  const cfg = getEmailConfig();

  // Seed chipState from Firestore (handle legacy string values)
  chipState = {
    onDispatch: {
      to: normaliseArray(cfg.onDispatch?.to),
      cc: normaliseArray(cfg.onDispatch?.cc),
    },
    onReceipt: {
      to: normaliseArray(cfg.onReceipt?.to),
      cc: normaliseArray(cfg.onReceipt?.cc),
    },
    onDiscrepancy: {
      to: normaliseArray(cfg.onDiscrepancy?.to),
      cc: normaliseArray(cfg.onDiscrepancy?.cc),
    },
  };

  el.innerHTML = `
    <div class="card section">
      <div class="card-header">📧 Email Notification Settings</div>
      <div class="card-body">
        <p class="text-muted mb-2" style="font-size:.88rem;line-height:1.6">
          Emails are sent via <strong>Gmail SMTP</strong> using your 16-digit App Password,
          securely stored in Firebase Cloud Functions (never in the browser).<br>
          <strong>Plant contact</strong> emails are added automatically from each plant's profile —
          add extra recipients below.
          Press <kbd style="background:#f3f4f6;border:1px solid #d1d5db;border-radius:4px;padding:1px 5px;font-size:11px">Enter</kbd>
          or click <strong>+ Add</strong> after typing an address.
        </p>

        <!-- On Dispatch -->
        <div class="card mb-2" style="border-left:4px solid #1e88e5">
          <div class="card-header" style="font-size:.88rem">🚚 On Dispatch Created</div>
          <div class="card-body">
            <div class="form-row">
              <div class="form-group">
                <label>To <span style="font-weight:400;color:#9ca3af;font-size:.8rem">(required recipients)</span></label>
                <div data-chip="onDispatch-to"></div>
              </div>
              <div class="form-group">
                <label>CC <span style="font-weight:400;color:#9ca3af;font-size:.8rem">(optional)</span></label>
                <div data-chip="onDispatch-cc"></div>
              </div>
            </div>
          </div>
        </div>

        <!-- On Receipt -->
        <div class="card mb-2" style="border-left:4px solid #2e7d32">
          <div class="card-header" style="font-size:.88rem">✅ On Receipt Confirmed (no discrepancy)</div>
          <div class="card-body">
            <div class="form-row">
              <div class="form-group">
                <label>To</label>
                <div data-chip="onReceipt-to"></div>
              </div>
              <div class="form-group">
                <label>CC</label>
                <div data-chip="onReceipt-cc"></div>
              </div>
            </div>
          </div>
        </div>

        <!-- On Discrepancy -->
        <div class="card mb-2" style="border-left:4px solid #c62828">
          <div class="card-header" style="font-size:.88rem">⚠️ On Discrepancy Detected</div>
          <div class="card-body">
            <div class="form-row">
              <div class="form-group">
                <label>To <span style="font-weight:400;color:#9ca3af;font-size:.8rem">(escalation recipients)</span></label>
                <div data-chip="onDiscrepancy-to"></div>
              </div>
              <div class="form-group">
                <label>CC</label>
                <div data-chip="onDiscrepancy-cc"></div>
              </div>
            </div>
          </div>
        </div>

        <div style="display:flex;gap:.75rem;flex-wrap:wrap;align-items:center;margin-top:.5rem">
          <button class="btn btn-primary" id="saveEmailCfgBtn">💾 Save Email Settings</button>
          <button class="btn btn-outline" id="testEmailBtn">🧪 Send Test Email</button>
        </div>
      </div>
    </div>

    <!-- Gmail Setup Guide -->
    <div class="card section">
      <div class="card-header">🔧 Gmail SMTP Setup Guide</div>
      <div class="card-body" style="font-size:.88rem;line-height:1.8">
        <ol style="padding-left:1.25rem">
          <li>
            <strong>Enable 2-Step Verification</strong> on your Google Account:<br>
            myaccount.google.com → Security → 2-Step Verification
          </li>
          <li>
            <strong>Generate an App Password</strong>:<br>
            myaccount.google.com → Security → App Passwords<br>
            → Select app: <em>Mail</em>, device: <em>Other</em> → Generate<br>
            → Copy the <strong>16-character password</strong> (shown once — save it!)
          </li>
          <li>
            <strong>Set credentials in Firebase</strong> (run once from your terminal):<br>
            <code style="display:block;background:#f4f6fb;padding:.5rem;border-radius:4px;margin:.25rem 0;word-break:break-all">
              firebase functions:config:set gmail.user="you@gmail.com" gmail.pass="xxxx xxxx xxxx xxxx"
            </code>
          </li>
          <li>
            <strong>Deploy the Cloud Function</strong>:<br>
            <code style="display:block;background:#f4f6fb;padding:.5rem;border-radius:4px;margin:.25rem 0">
              firebase deploy --only functions
            </code>
          </li>
          <li>
            Come back here and configure the recipient email addresses above, then click
            <strong>Send Test Email</strong> to verify everything works.
          </li>
        </ol>
      </div>
    </div>
  `;

  // Render all chip fields
  const fields = [
    ["onDispatch",    "to"], ["onDispatch",    "cc"],
    ["onReceipt",     "to"], ["onReceipt",     "cc"],
    ["onDiscrepancy", "to"], ["onDiscrepancy", "cc"],
  ];
  fields.forEach(([ev, f]) => renderChipField(el, ev, f));

  // ── Save ───────────────────────────────────────────────────
  el.querySelector("#saveEmailCfgBtn").addEventListener("click", async () => {
    const btn = el.querySelector("#saveEmailCfgBtn");
    btn.disabled = true;
    btn.textContent = "Saving…";
    try {
      await saveEmailConfig({
        onDispatch:    { to: chipState.onDispatch.to,    cc: chipState.onDispatch.cc    },
        onReceipt:     { to: chipState.onReceipt.to,     cc: chipState.onReceipt.cc     },
        onDiscrepancy: { to: chipState.onDiscrepancy.to, cc: chipState.onDiscrepancy.cc },
      });
      window.showToast("Email settings saved.", "success");
    } catch (e) {
      window.showToast("Error saving: " + e.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "💾 Save Email Settings";
    }
  });

  // ── Test email ─────────────────────────────────────────────
  el.querySelector("#testEmailBtn").addEventListener("click", async () => {
    const { sendDispatchEmail } = await import("./email.v2.js");
    const result = await sendDispatchEmail({
      dispatchId:    "PTMS-TEST-00001",
      date:          new Date().toISOString().slice(0,10),
      fromPlantName: "Plant A (Test)",
      toPlantName:   "Plant B (Test)",
      toPlantId:     null,
      material:      "Test Material",
      qtyDispatched: 100,
      unit:          "Kg",
      boxes:         5,
      batch:         "TEST-LOT",
      vehicleNo:     "GJ 01 AB 1234",
      vehicleType:   "Truck",
      driverName:    "Test Driver",
      driverPhone:   "+91 00000 00000",
      departureTime: "10:00",
      ewayBill:      "—",
      remarks:       "This is a test dispatch email from PTMS.",
    }, { name: "Super Admin", email: "admin@company.com" });

    if (result.sent) {
      window.showToast("✅ Test email sent! Check inbox.", "success");
    } else {
      window.showToast("Test email failed: " + result.reason, "error");
    }
  });
}

// ══════════════════════════════════════════════════════════════
//  GMAIL CREDENTIALS TAB
// ══════════════════════════════════════════════════════════════
async function renderGmailTab(el) {
  let savedUser = "";
  try {
    const snap = await getDoc(doc(db, "settings", "gmailConfig"));
    if (snap.exists()) savedUser = clean(snap.data()).user || "";
  } catch (e) { /* ignore */ }

  el.innerHTML = `
    <div class="card section">
      <div class="card-header">🔑 Gmail SMTP Credentials</div>
      <div class="card-body">

        ${savedUser
          ? `<div style="margin-bottom:1rem;padding:.65rem 1rem;background:#e8f5e9;border-radius:6px;font-size:.88rem;color:#2e7d32;font-weight:500">
              ✅ Credentials saved for <strong>${savedUser}</strong> — update below to change.
             </div>`
          : `<div style="margin-bottom:1rem;padding:.65rem 1rem;background:#fff3e0;border-radius:6px;font-size:.88rem;color:#e65100;font-weight:500">
              ⚠️ No Gmail credentials saved yet. Fill in both fields below and click Save.
             </div>`}

        <div class="form-group" style="margin-bottom:1rem">
          <label>Gmail Address *</label>
          <input type="email" id="gmailUser"
            placeholder="yourname@gmail.com"
            value="${savedUser}"
            autocomplete="off"
            style="max-width:380px">
        </div>

        <div class="form-group" style="margin-bottom:.5rem">
          <label>16-Digit App Password *</label>
          <div style="display:flex;gap:.5rem;align-items:center;max-width:380px">
            <input type="text" id="gmailPass"
              placeholder="xxxx xxxx xxxx xxxx"
              autocomplete="new-password"
              style="flex:1;letter-spacing:.08em;font-family:monospace">
            <button type="button" class="btn btn-outline btn-sm" id="clearPassBtn"
              title="Clear field">✕</button>
          </div>
          <div style="font-size:.78rem;color:var(--text-light);margin-top:.35rem">
            ${savedUser ? "Leave <strong>blank</strong> to keep the existing saved password." : ""}
            Spaces in the 16-digit password are fine.
          </div>
        </div>

        <div id="gmailSaveStatus" style="margin:0 0 .75rem;font-size:.88rem"></div>

        <div style="display:flex;gap:.75rem;flex-wrap:wrap;align-items:center">
          <button class="btn btn-primary" id="saveGmailBtn">💾 Save Credentials</button>
          <button class="btn btn-outline" id="testGmailBtn">🧪 Send Test Email</button>
          <span style="font-size:.8rem;color:var(--text-light)">
            (sends to recipients in Email Settings)
          </span>
        </div>
      </div>
    </div>

    <div class="card section">
      <div class="card-header">🖼️ Company Logo</div>
      <div class="card-body">
        <p class="text-muted mb-2" style="font-size:.88rem;line-height:1.6">
          Upload your company logo — it appears on the login page and sidebar.
          Recommended: PNG with transparent background, max 400×120 px.
        </p>
        <div style="display:flex;align-items:center;gap:1.5rem;flex-wrap:wrap;margin-bottom:1rem">
          <!-- Preview box -->
          <div style="background:#f4f6fb;border:1.5px dashed var(--border);border-radius:8px;padding:1rem 1.5rem;text-align:center;min-width:200px">
            <img id="logoPreview" src="images/logo.png" alt="Current Logo"
              style="max-width:180px;max-height:56px;object-fit:contain;display:block;margin:0 auto"
              onerror="this.style.display='none';document.getElementById('logoNone').style.display='block'">
            <span id="logoNone" style="display:none;font-size:.82rem;color:var(--text-light)">No logo uploaded</span>
            <div style="font-size:.75rem;color:var(--text-light);margin-top:.4rem">Current logo</div>
          </div>
          <!-- Controls -->
          <div style="flex:1;min-width:200px;display:flex;flex-direction:column;gap:.6rem">
            <div style="display:flex;align-items:center;gap:.6rem;flex-wrap:wrap">
              <label class="btn btn-outline btn-sm" style="cursor:pointer;display:inline-flex;align-items:center;gap:.4rem;margin:0">
                📁 Choose File
                <input type="file" id="logoFileInput" accept="image/png,image/jpeg,image/svg+xml,image/webp"
                  style="display:none">
              </label>
              <button class="btn btn-primary btn-sm" id="logoUploadBtn" disabled>⬆️ Upload Logo</button>
              <button class="btn btn-danger btn-sm" id="logoRemoveBtn">🗑 Remove Logo</button>
            </div>
            <div style="font-size:.78rem;color:var(--text-light)">
              PNG, JPG or SVG · Max 500 KB · Transparent background recommended
            </div>
            <div id="logoUploadStatus" style="font-size:.85rem"></div>
          </div>
        </div>
      </div>
    </div>

    <div class="card section">
      <div class="card-header">ℹ️ How to Get a Gmail App Password</div>
      <div class="card-body" style="font-size:.88rem;line-height:1.9">
        <ol style="padding-left:1.25rem">
          <li>Go to <strong>myaccount.google.com</strong> → <strong>Security</strong></li>
          <li>Enable <strong>2-Step Verification</strong> (required for App Passwords)</li>
          <li>Search <strong>"App Passwords"</strong> in the search bar → Click it</li>
          <li>Select app: <em>Mail</em> &nbsp;|&nbsp; Select device: <em>Other</em> → type "PTMS"</li>
          <li>Click <strong>Generate</strong> — copy the <strong>16-character password</strong></li>
          <li>Paste it above (spaces are fine) and click <strong>Save Credentials</strong></li>
        </ol>
      </div>
    </div>
  `;

  const statusEl = el.querySelector("#gmailSaveStatus");

  // ── Load existing logo URL ────────────────────────────────
  try {
    const bSnap = await getDoc(doc(db, "settings", "branding"));
    if (bSnap.exists() && clean(bSnap.data()).logoUrl) {
      const existingUrl = clean(bSnap.data()).logoUrl;
      el.querySelector("#logoPreview").src = existingUrl;
      el.querySelector("#logoPreview").style.display = "block";
      el.querySelector("#logoNone").style.display = "none";
    }
  } catch (_) {}

  // ── Logo file select ──────────────────────────────────────
  let _logoFile = null;
  const logoInfo    = el.querySelector("#logoUploadStatus");
  const logoUpBtn   = el.querySelector("#logoUploadBtn");
  const logoRemBtn  = el.querySelector("#logoRemoveBtn");
  const logoPreview = el.querySelector("#logoPreview");
  const logoNone    = el.querySelector("#logoNone");

  el.querySelector("#logoFileInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      logoInfo.style.cssText = "color:var(--danger)";
      logoInfo.textContent = "⚠️ File too large (max 500 KB). Please resize.";
      logoUpBtn.disabled = true;
      return;
    }
    _logoFile = file;
    const reader = new FileReader();
    reader.onload = (ev) => {
      logoPreview.src = ev.target.result;
      logoPreview.style.display = "block";
      logoNone.style.display = "none";
    };
    reader.readAsDataURL(file);
    logoInfo.style.cssText = "color:var(--text-mid)";
    logoInfo.textContent = `"${file.name}" selected — click Upload Logo to save.`;
    logoUpBtn.disabled = false;
  });

  logoUpBtn.addEventListener("click", async () => {
    if (!_logoFile) return;
    logoUpBtn.disabled = true;
    logoUpBtn.textContent = "Uploading…";
    try {
      const storage = getStorage(app);
      const storageRef = ref(storage, "branding/logo.png");
      await uploadBytes(storageRef, _logoFile, { contentType: _logoFile.type });
      const url = await getDownloadURL(storageRef);
      await setDoc(doc(db, "settings", "branding"), { logoUrl: url, updatedAt: serverTimestamp() }, { merge: true });
      if (window.applyLogoUrl) window.applyLogoUrl(url);
      logoInfo.style.cssText = "color:var(--success);font-weight:500";
      logoInfo.textContent = "✅ Logo uploaded and saved successfully!";
      window.showToast("Logo updated.", "success");
      _logoFile = null;
    } catch (err) {
      logoInfo.style.cssText = "color:var(--danger)";
      logoInfo.textContent = "❌ Upload failed: " + err.message;
    } finally {
      logoUpBtn.textContent = "⬆️ Upload Logo";
      logoUpBtn.disabled = true;
    }
  });

  logoRemBtn.addEventListener("click", async () => {
    if (!confirm("Remove the company logo?")) return;
    logoRemBtn.disabled = true;
    logoRemBtn.textContent = "Removing…";
    try {
      const storage = getStorage(app);
      try { await deleteObject(ref(storage, "branding/logo.png")); } catch (_) {}
      await setDoc(doc(db, "settings", "branding"), { logoUrl: "", updatedAt: serverTimestamp() }, { merge: true });
      logoPreview.src = "";
      logoPreview.style.display = "none";
      logoNone.style.display = "block";
      ["loginCompanyLogo", "sidebarCompanyLogo"].forEach(id => {
        const el2 = document.getElementById(id);
        if (el2) el2.style.display = "none";
      });
      logoInfo.style.cssText = "color:var(--text-mid)";
      logoInfo.textContent = "Logo removed.";
      window.showToast("Logo removed.", "info");
    } catch (err) {
      logoInfo.style.cssText = "color:var(--danger)";
      logoInfo.textContent = "❌ Remove failed: " + err.message;
    } finally {
      logoRemBtn.disabled = false;
      logoRemBtn.textContent = "🗑 Remove Logo";
    }
  });

  el.querySelector("#clearPassBtn").addEventListener("click", () => {
    el.querySelector("#gmailPass").value = "";
    el.querySelector("#gmailPass").focus();
  });

  el.querySelector("#saveGmailBtn").addEventListener("click", async () => {
    const user = el.querySelector("#gmailUser").value.trim();
    const pass = el.querySelector("#gmailPass").value.trim();
    const btn  = el.querySelector("#saveGmailBtn");

    statusEl.textContent = "";
    statusEl.style.cssText = "";

    if (!user) {
      statusEl.textContent = "⚠️ Gmail address is required.";
      statusEl.style.cssText = "color:var(--danger);padding:.5rem .75rem;background:var(--danger-bg);border-radius:6px";
      return;
    }

    btn.disabled = true;
    btn.textContent = "Saving…";

    try {
      const data = { user, updatedAt: serverTimestamp() };
      if (pass) data.pass = pass.replace(/\s+/g, "");
      await setDoc(doc(db, "settings", "gmailConfig"), data, { merge: true });
      statusEl.textContent = "✅ Credentials saved successfully!";
      statusEl.style.cssText = "color:#2e7d32;padding:.5rem .75rem;background:#e8f5e9;border-radius:6px;font-weight:500";
      el.querySelector("#gmailPass").value = "";
      window.showToast("Gmail credentials saved.", "success");
    } catch (e) {
      statusEl.textContent = "❌ Error: " + e.message;
      statusEl.style.cssText = "color:var(--danger);padding:.5rem .75rem;background:var(--danger-bg);border-radius:6px";
    } finally {
      btn.disabled = false;
      btn.textContent = "💾 Save Credentials";
    }
  });

  el.querySelector("#testGmailBtn").addEventListener("click", async () => {
    const btn = el.querySelector("#testGmailBtn");
    btn.disabled = true;
    btn.textContent = "Sending…";
    try {
      const { sendDispatchEmail } = await import("./email.v2.js");
      const result = await sendDispatchEmail({
        dispatchId: "PTMS-TEST-00001",
        date: new Date().toISOString().slice(0, 10),
        fromPlantName: "Plant A (Test)",
        toPlantName:   "Plant B (Test)",
        toPlantId:     null,
        material:      "Test Material",
        qtyDispatched: 100, unit: "Kg", boxes: 5,
        batch: "TEST-LOT", vehicleNo: "GJ 01 AB 1234",
        vehicleType: "Truck", driverName: "Test Driver",
        driverPhone: "+91 00000 00000", departureTime: "10:00",
        ewayBill: "—", remarks: "Test email from PTMS Admin panel.",
      }, { name: "Super Admin" });

      if (result.sent) {
        window.showToast("✅ Test email sent! Check inbox.", "success");
      } else {
        window.showToast("Failed: " + result.reason, "error");
      }
    } catch (e) {
      window.showToast("Error: " + e.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "🧪 Send Test Email";
    }
  });
}

// ── Delete plant ─────────────────────────────────────────────
window.deletePlant = async (plantId, plantName) => {
  if (!confirm(`Permanently delete plant "${plantName}"?\n\nThis cannot be undone. Dispatches referencing this plant will still exist but show the plant ID.`)) return;
  await deleteDoc(doc(db, "plants", plantId));
  window.showToast(`Plant "${plantName}" deleted.`, "info");
  const wrap = document.querySelector("#plantsTableWrap");
  if (wrap) await loadPlantsTable(wrap);
};

// ── Edit user modal ───────────────────────────────────────────
window.editUser = async (userId) => {
  const [uSnap, plantSnap] = await Promise.all([
    getDoc(doc(db, "users", userId)),
    getDocs(query(collection(db, "plants"), orderBy("name")))
  ]);
  if (!uSnap.exists()) return;
  const u = clean(uSnap.data());

  let plantOptions = `<option value="">— No Plant —</option>`;
  plantSnap.forEach(d => {
    const sel = u.plantId === d.id ? "selected" : "";
    plantOptions += `<option value="${d.id}" ${sel}>${clean(d.data()).name} (${clean(d.data()).code})</option>`;
  });

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <span>Edit User</span>
        <button class="btn-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-row">
          <div class="form-group">
            <label>Full Name *</label>
            <input type="text" id="euName" value="${u.name || ''}">
          </div>
          <div class="form-group">
            <label>Email</label>
            <input type="email" id="euEmail" value="${u.email || ''}" readonly style="background:#f9fafb;color:#6b7280">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Role *</label>
            <select id="euRole">
              <option value="plantUser" ${u.role === 'plantUser' ? 'selected' : ''}>Plant User</option>
              <option value="superAdmin" ${u.role === 'superAdmin' ? 'selected' : ''}>Super Admin</option>
              <option value="management" ${u.role === 'management' ? 'selected' : ''}>Management (view only)</option>
            </select>
          </div>
          <div class="form-group" id="euPlantGroup">
            <label>Assigned Plant</label>
            <select id="euPlant">${plantOptions}</select>
          </div>
        </div>
        <div id="editUserError" class="error-msg hidden"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" id="cancelEUBtn">Cancel</button>
        <button class="btn btn-primary" id="saveEUBtn">💾 Save Changes</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);

  const roleEl = backdrop.querySelector("#euRole");
  const plantGroup = backdrop.querySelector("#euPlantGroup");
  const togglePlantGroup = () => {
    plantGroup.style.display = roleEl.value === "plantUser" ? "" : "none";
  };
  togglePlantGroup();
  roleEl.addEventListener("change", togglePlantGroup);

  backdrop.querySelector(".btn-close").onclick    = () => backdrop.remove();
  backdrop.querySelector("#cancelEUBtn").onclick  = () => backdrop.remove();
  backdrop.querySelector("#saveEUBtn").onclick = async () => {
    const errEl  = backdrop.querySelector("#editUserError");
    const name   = backdrop.querySelector("#euName").value.trim();
    const role   = roleEl.value;
    const plantId = backdrop.querySelector("#euPlant").value;
    if (!name) {
      errEl.textContent = "Name is required.";
      errEl.classList.remove("hidden");
      return;
    }
    const btn = backdrop.querySelector("#saveEUBtn");
    btn.disabled = true; btn.textContent = "Saving…";
    try {
      await updateDoc(doc(db, "users", userId), {
        name, role,
        plantId: role === "plantUser" ? (plantId || null) : null,
        updatedAt: serverTimestamp()
      });
      window.showToast("User updated.", "success");
      backdrop.remove();
      const wrap = document.querySelector("#usersTableWrap");
      if (wrap) await loadUsersTable(wrap);
    } catch (e) {
      errEl.textContent = e.message;
      errEl.classList.remove("hidden");
      btn.disabled = false; btn.textContent = "💾 Save Changes";
    }
  };
};

// ── Delete user ───────────────────────────────────────────────
window.deleteUser = async (userId, userName, userEmail) => {
  if (!confirm(`Permanently delete user "${userName}" (${userEmail})?\n\nThis deletes their login account and all profile data. This cannot be undone.`)) return;
  try {
    const deletePtmsUser = httpsCallable(fns, "deletePtmsUser");
    await deletePtmsUser({ uid: userId });
    window.showToast(`User "${userName}" deleted.`, "info");
    const wrap = document.querySelector("#usersTableWrap");
    if (wrap) await loadUsersTable(wrap);
  } catch (e) {
    window.showToast("Delete failed: " + (e?.message || e), "error");
  }
};

// ── Helpers ───────────────────────────────────────────────────
function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }


// ── Danger Zone Tab ──────────────────────────────────────────
async function renderDangerTab(el, user) {
  if (user.role !== "superAdmin") {
    el.innerHTML = `<div class="card"><p style="color:#666">Access restricted to Super Admin.</p></div>`;
    return;
  }
  el.innerHTML = `
    <div class="card" style="border:2px solid #c62828">
      <div class="card-header" style="background:#c62828;color:#fff">⚠️ Danger Zone — Irreversible Actions</div>
      <div style="padding:1.5rem">
        <p style="color:#c62828;font-weight:600">These actions permanently delete data and cannot be undone.</p>
        <hr style="margin:1rem 0">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:1rem;background:#fff3f3;border-radius:8px;margin-bottom:1rem">
          <div>
            <strong>Wipe All Dispatches & Logs</strong>
            <p style="margin:0.3rem 0 0;color:#666;font-size:0.9rem">Permanently deletes all dispatch records and activity logs. Plants and users are kept.</p>
          </div>
          <button class="btn" style="background:#c62828;color:#fff;white-space:nowrap" onclick="wipeAllData()">🗑️ Wipe Data</button>
        </div>
      </div>
    </div>`;
}

// ── Wipe All Data (superAdmin only) ──────────────────────────
export async function wipeAllData() {
  if (!confirm("⚠️ WARNING: This will permanently delete ALL dispatches and activity logs. This cannot be undone.\n\nType 'WIPE' to confirm:")) return;
  const input = prompt("Type WIPE to confirm permanent deletion:");
  if (input !== "WIPE") { alert("Cancelled."); return; }

  const batch1 = [];
  const dispSnap = await getDocs(collection(db, "dispatches"));
  dispSnap.forEach(d => batch1.push(deleteDoc(doc(db, "dispatches", d.id))));
  const logSnap = await getDocs(collection(db, "activityLogs"));
  logSnap.forEach(d => batch1.push(deleteDoc(doc(db, "activityLogs", d.id))));

  await Promise.all(batch1);
  alert("✅ All dispatches and logs have been wiped.");
  location.reload();
}
window.wipeAllData = wipeAllData;
