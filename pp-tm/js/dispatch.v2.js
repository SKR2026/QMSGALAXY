// ─────────────────────────────────────────────────────────────
//  PTMS – Dispatch Module  (Phase 2)
//  Plant users create outgoing dispatches.
//  Dispatch ID format: PTMS-YYYY-00001
// ─────────────────────────────────────────────────────────────

import { clean } from "./safe.js";
import { db } from "./firebase.v2.js";
import {
  collection, doc, getDocs, addDoc, query,
  orderBy, where, serverTimestamp, getDoc,
  runTransaction, deleteDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { requirePlantUser } from "./auth.v2.js";
import { sendDispatchEmail } from "./email.v2.js";

// ── Entry point ───────────────────────────────────────────────
export async function showDispatchPage(container, user) {
  if (!requirePlantUser()) return;

  container.innerHTML = `
    <div class="page-title">🚚 New Dispatch</div>

    <!-- My recent dispatches -->
    <div class="card section">
      <div class="card-header">
        <span>My Plant's Dispatches</span>
        <button class="btn btn-primary btn-sm" id="openDispatchFormBtn">+ Create Dispatch</button>
      </div>
      <div class="card-body">
        <div class="filter-bar">
          <input type="date" id="dispatchFilterFrom" title="From date">
          <input type="date" id="dispatchFilterTo"   title="To date">
          <select id="dispatchFilterStatus">
            <option value="">All Statuses</option>
            <option value="dispatched">Dispatched</option>
            <option value="in-transit">In Transit</option>
            <option value="received">Received</option>
            <option value="discrepancy">Discrepancy</option>
          </select>
          <button class="btn btn-outline btn-sm" id="dispatchFilterBtn">Filter</button>
        </div>
        <div id="dispatchList"><div class="spinner"></div></div>
      </div>
    </div>
  `;

  container.querySelector("#openDispatchFormBtn").addEventListener("click", () => {
    openDispatchModal(user);
  });
  container.querySelector("#dispatchFilterBtn").addEventListener("click", () => {
    loadDispatchList(user, container.querySelector("#dispatchList"), {
      from:   container.querySelector("#dispatchFilterFrom").value,
      to:     container.querySelector("#dispatchFilterTo").value,
      status: container.querySelector("#dispatchFilterStatus").value,
    });
  });

  await loadDispatchList(user, container.querySelector("#dispatchList"), {});
}

// ── Load list ─────────────────────────────────────────────────
async function loadDispatchList(user, listEl, filters = {}) {
  listEl.innerHTML = `<div class="spinner"></div>`;
  const isSA = user.role === "superAdmin";
  try {
    let q = query(
      collection(db, "dispatches"),
      where("fromPlantId", "==", user.plantId || "__sa__"),
      orderBy("createdAt", "desc")
    );
    // For superAdmin show all
    if (isSA) {
      q = query(collection(db, "dispatches"), orderBy("createdAt", "desc"));
    }

    const snap = await getDocs(q);
    if (snap.empty) {
      listEl.innerHTML = `<div class="empty-state"><div class="empty-icon">🚚</div><p>No dispatches yet. Click "Create Dispatch" to begin.</p></div>`;
      return;
    }

    let rows = "";
    snap.forEach(d => {
      const dp = clean(d.data());
      const created = dp.createdAt?.toDate ? dp.createdAt.toDate().toLocaleDateString("en-IN") : "—";
      const photoThumb = dp.photoEvidence?.length
        ? `<div style="display:flex;gap:3px;flex-wrap:wrap;margin-bottom:4px">${dp.photoEvidence.map(url=>`<img src="${url}" onclick="window.open('${url}','_blank')" style="width:38px;height:38px;object-fit:cover;border-radius:5px;border:2px solid #c62828;cursor:pointer" title="View photo">`).join("")}</div>`
        : "";
      const recvDT=(dp.arrivalDate&&dp.arrivalTime)?dp.arrivalDate+" "+dp.arrivalTime:(dp.arrivalDate||"—");
      rows += `
        <tr data-doc-id="${d.id}">
          ${isSA ? `<td style="width:36px;text-align:center"><input type="checkbox" class="dispatch-chk" data-id="${d.id}" style="width:16px;height:16px;cursor:pointer"></td>` : ""}
          <td><span class="dispatch-id">${dp.dispatchId}</span></td>
          <td>${created}</td>
          <td>${recvDT}</td>
          <td>${dp.material}</td>
          <td>${dp.qtyDispatched} ${dp.unit}</td>
          <td>${dp.vehicleNo}</td>
          <td>${dp.toPlantName || "—"}</td>
          <td><span class="badge status-${dp.status}">${statusLabel(dp.status)}</span></td>
          <td>${photoThumb}<button class="btn btn-outline btn-sm" onclick="viewDispatch('${d.id}')">View</button></td>
        </tr>`;
    });

    listEl.innerHTML = `
      ${isSA ? `
        <div id="dispatchBulkBar" style="display:none;align-items:center;gap:.7rem;margin-bottom:.6rem;padding:.5rem .75rem;background:#fff3f3;border:1.5px solid #c62828;border-radius:8px">
          <span id="dispatchSelCount" style="font-weight:700;color:#c62828;font-size:.9rem">0 selected</span>
          <button id="dispatchDeleteBtn" class="btn btn-sm" style="background:#c62828;color:#fff;border:none;padding:.35rem .9rem;border-radius:6px;font-weight:700;cursor:pointer">🗑 Delete Selected</button>
          <button id="dispatchDeselectBtn" class="btn btn-outline btn-sm">✕ Deselect All</button>
        </div>` : ""}
      <div class="table-wrap">
        <table>
          <thead><tr>
            ${isSA ? `<th style="width:36px"><input type="checkbox" id="dispatchSelectAll" style="width:16px;height:16px;cursor:pointer" title="Select all"></th>` : ""}
            <th>Dispatch ID</th><th>Dispatch Date/Time</th><th>Receipt Date/Time</th><th>Material</th>
            <th>Qty</th><th>Vehicle No.</th><th>To Plant</th>
            <th>Status</th><th></th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;

    if (isSA) {
      const bulkBar   = listEl.querySelector("#dispatchBulkBar");
      const selCount  = listEl.querySelector("#dispatchSelCount");
      const selectAll = listEl.querySelector("#dispatchSelectAll");

      function updateBulkBar() {
        const checked = listEl.querySelectorAll(".dispatch-chk:checked");
        const n = checked.length;
        bulkBar.style.display = n > 0 ? "flex" : "none";
        selCount.textContent = `${n} selected`;
        if (selectAll) selectAll.checked = n === listEl.querySelectorAll(".dispatch-chk").length;
      }

      listEl.addEventListener("change", e => {
        if (e.target.classList.contains("dispatch-chk") || e.target.id === "dispatchSelectAll") {
          if (e.target.id === "dispatchSelectAll") {
            listEl.querySelectorAll(".dispatch-chk").forEach(c => c.checked = e.target.checked);
          }
          updateBulkBar();
        }
      });

      listEl.querySelector("#dispatchDeselectBtn").addEventListener("click", () => {
        listEl.querySelectorAll(".dispatch-chk").forEach(c => c.checked = false);
        if (selectAll) selectAll.checked = false;
        updateBulkBar();
      });

      listEl.querySelector("#dispatchDeleteBtn").addEventListener("click", async () => {
        const checked = [...listEl.querySelectorAll(".dispatch-chk:checked")];
        if (!checked.length) return;
        if (!confirm(`Permanently delete ${checked.length} dispatch record(s)? This cannot be undone.`)) return;
        try {
          await Promise.all(checked.map(c => deleteDoc(doc(db, "dispatches", c.dataset.id))));
          window.showToast(`${checked.length} record(s) deleted.`, "success");
          await loadDispatchList(user, listEl, filters);
        } catch (e) {
          window.showToast("Delete failed: " + e.message, "error");
        }
      });
    }

  } catch (e) {
    listEl.innerHTML = `<div class="error-msg">Error loading dispatches: ${e.message}</div>`;
  }
}

// ── Parts table helpers ───────────────────────────────────────
function escAttr(v) {
  return String(v ?? "").replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
function partRowHtml(p = {}) {
  const cell = (cls, val, ph, extra = "") =>
    `<td style="padding:.25rem .25rem"><input class="${cls}" style="width:100%;box-sizing:border-box;padding:.35rem .4rem;font-size:.82rem;min-width:0" value="${escAttr(val)}" placeholder="${ph}" ${extra}></td>`;
  return `<tr>
    ${cell("pt-partno",   p.partNo,      "PN-001")}
    ${cell("pt-partname", p.partName,    "Bearing Assembly")}
    ${cell("pt-unit",     p.unit ?? "Nos","Nos", 'list="dUnitList"')}
    ${cell("pt-qty",      p.qty,         "0", 'type="number" min="0" step="any"')}
    ${cell("pt-boxes",    p.boxes,       "0", 'type="number" min="0" step="1"')}
    ${cell("pt-invno",    p.invoiceNo,   "INV-001")}
    ${cell("pt-invdate",  p.invoiceDate, "",  'type="date"')}
    ${cell("pt-tpt",      p.tptName,     "Transporter")}
    ${cell("pt-lr",       p.lrNo,        "LR No")}
    <td style="padding:.3rem .35rem;text-align:center"><button type="button" class="pt-del" title="Remove row" style="background:none;border:none;color:#c62828;cursor:pointer;font-size:1.1rem">🗑</button></td>
  </tr>`;
}
function collectParts(backdrop) {
  const v = (tr, c) => (tr.querySelector("." + c)?.value || "").trim();
  return [...backdrop.querySelectorAll("#dPartsBody tr")].map(tr => ({
    partNo: v(tr, "pt-partno"),
    partName: v(tr, "pt-partname"),
    unit: v(tr, "pt-unit"),
    qty: parseFloat(v(tr, "pt-qty")),
    boxes: parseInt(v(tr, "pt-boxes") || "0") || 0,
    invoiceNo: v(tr, "pt-invno"),
    invoiceDate: v(tr, "pt-invdate"),
    tptName: v(tr, "pt-tpt"),
    lrNo: v(tr, "pt-lr"),
  })).filter(p => p.partNo || p.partName || !isNaN(p.qty) || p.boxes || p.invoiceNo || p.invoiceDate || p.tptName || p.lrNo);
}

// ── Create Dispatch Modal ─────────────────────────────────────
async function openDispatchModal(user) {
  // Load destination plants (excluding current plant)
  const plantSnap = await getDocs(query(collection(db, "plants"), orderBy("name")));
  let plantOptions = `<option value="">— Select Destination Plant —</option>`;
  plantSnap.forEach(d => {
    if (d.id !== user.plantId) {
      plantOptions += `<option value="${d.id}" data-name="${clean(d.data()).name}">${clean(d.data()).name} (${clean(d.data()).code})</option>`;
    }
  });

  const today = new Date().toISOString().split("T")[0];
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal modal-fullscreen" style="width:98vw;max-width:1500px;max-height:96vh">
      <div class="modal-header">
        <span>🚚 Create Dispatch</span>
        <button class="btn-close">✕</button>
      </div>
      <div class="modal-body">
        <!-- Section: Shipment Info -->
        <p class="text-muted mb-2">From: <strong>${user.plantName}</strong></p>
        <div class="form-row">
          <div class="form-group">
            <label>Dispatch Date *</label>
            <input type="date" id="dDate" value="${today}">
          </div>
          <div class="form-group">
            <label>Destination Plant *</label>
            <select id="dToPlant">${plantOptions}</select>
          </div>
        </div>

        <!-- Section: Parts / Material line items -->
        <div class="form-row single">
          <div class="form-group">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:.4rem">
              <label style="margin:0">📦 Parts / Material Details *</label>
              <button type="button" class="btn btn-outline btn-sm" id="dAddPartBtn">＋ Add Row</button>
            </div>
            <div style="overflow-x:auto">
              <table id="dPartsTable" style="width:100%;min-width:900px;table-layout:fixed;border-collapse:collapse;font-size:.82rem">
                <colgroup><col style="width:11%"><col style="width:20%"><col style="width:7%"><col style="width:8%"><col style="width:8%"><col style="width:11%"><col style="width:13%"><col style="width:11%"><col style="width:8%"><col style="width:3%"></colgroup>
                <thead>
                  <tr style="background:#f0f2f8">
                    <th style="padding:.4rem .5rem;text-align:left">Part No.</th>
                    <th style="padding:.4rem .5rem;text-align:left;min-width:160px">Part Name / Description</th>
                    <th style="padding:.4rem .5rem;text-align:left;width:80px">Unit</th>
                    <th style="padding:.4rem .5rem;text-align:left;width:90px">Qty</th>
                    <th style="padding:.4rem .5rem;text-align:left;width:90px">No of Boxes</th>
                    <th style="padding:.4rem .5rem;text-align:left">Invoice No</th>
                    <th style="padding:.4rem .5rem;text-align:left">Invoice Date</th>
                    <th style="padding:.4rem .5rem;text-align:left">TPT Name</th>
                    <th style="padding:.4rem .5rem;text-align:left">LR No</th>
                    <th style="width:36px"></th>
                  </tr>
                </thead>
                <tbody id="dPartsBody">${partRowHtml()}</tbody>
              </table>
            </div>
            <datalist id="dUnitList">
              <option value="Nos"><option value="Kg"><option value="MT"><option value="Boxes"><option value="Bags"><option value="Ltrs">
            </datalist>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Batch / Lot No.</label>
            <input type="text" id="dBatch" placeholder="LOT-001">
          </div>
        </div>

        <!-- Section: Vehicle -->
        <div class="form-row">
          <div class="form-group">
            <label>Vehicle Number *</label>
            <input type="text" id="dVehicleNo" placeholder="GJ 01 AB 1234">
          </div>
          <div class="form-group">
            <label>Vehicle Type *</label>
            <select id="dVehicleType">
              <option value="Truck">Truck</option>
              <option value="Mini Truck">Mini Truck</option>
              <option value="Tempo">Tempo</option>
              <option value="Container">Container</option>
              <option value="Two-Wheeler">Two-Wheeler</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Driver Name *</label>
            <input type="text" id="dDriverName" placeholder="Full name">
          </div>
          <div class="form-group">
            <label>Driver Contact No. *</label>
            <input type="tel" id="dDriverPhone" placeholder="+91 00000 00000">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Departure Time *</label>
            <input type="time" id="dDepartureTime">
          </div>
          <div class="form-group">
            <label>E-Way Bill No.</label>
            <input type="text" id="dEwayBill" placeholder="Optional">
          </div>
        </div>
        <div class="form-row single">
          <div class="form-group">
            <label>Remarks</label>
            <textarea id="dRemarks" placeholder="Optional notes"></textarea>
          </div>
        </div>

        <div id="dispatchFormError" class="error-msg hidden"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" id="cancelDispatchBtn">Cancel</button>
        <button class="btn btn-primary" id="saveDispatchBtn">🚚 Confirm Dispatch</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  backdrop.querySelector(".btn-close").onclick = () => backdrop.remove();
  backdrop.querySelector("#cancelDispatchBtn").onclick = () => backdrop.remove();
  backdrop.querySelector("#saveDispatchBtn").onclick = async () => {
    await saveDispatch(backdrop, user);
  };

  // Parts table: add / remove rows
  const partsBody = backdrop.querySelector("#dPartsBody");
  backdrop.querySelector("#dAddPartBtn").onclick = () => {
    // Pre-fill invoice / transporter / LR from the previous row for convenience
    const last = partsBody.lastElementChild;
    const g = c => last?.querySelector("." + c)?.value || "";
    partsBody.insertAdjacentHTML("beforeend", partRowHtml({
      unit: g("pt-unit") || "Nos",
      invoiceNo: g("pt-invno"), invoiceDate: g("pt-invdate"),
      tptName: g("pt-tpt"), lrNo: g("pt-lr"),
    }));
  };
  partsBody.addEventListener("click", e => {
    const btn = e.target.closest(".pt-del");
    if (!btn) return;
    const tr = btn.closest("tr");
    if (partsBody.children.length <= 1) {
      tr.querySelectorAll("input").forEach(i => { i.value = i.classList.contains("pt-unit") ? "Nos" : ""; });
    } else tr.remove();
  });
}

// ── Generate Dispatch ID ──────────────────────────────────────
async function generateDispatchId() {
  const year = new Date().getFullYear();
  const counterRef = doc(db, "counters", `dispatch_${year}`);
  let newNum;
  await runTransaction(db, async tx => {
    const snap = await tx.get(counterRef);
    newNum = (snap.exists() ? clean(snap.data()).last : 0) + 1;
    tx.set(counterRef, { last: newNum });
  });
  return `PTMS-${year}-${String(newNum).padStart(5, "0")}`;
}

// ── Save Dispatch ─────────────────────────────────────────────
async function saveDispatch(backdrop, user) {
  const errEl = backdrop.querySelector("#dispatchFormError");
  errEl.classList.add("hidden");

  const toPlantEl = backdrop.querySelector("#dToPlant");
  const toPlantId = toPlantEl.value;
  const toPlantName = toPlantEl.selectedOptions[0]?.dataset.name || "";

  const items = collectParts(backdrop);
  const badItem = items.some(it => !(it.partNo || it.partName) || isNaN(it.qty) || it.qty <= 0);

  const fields = {
    date:          backdrop.querySelector("#dDate").value,
    toPlantId,
    toPlantName,
    items,   // [{partNo,partName,unit,qty,boxes,invoiceNo,invoiceDate,tptName,lrNo}]
    // Legacy flat fields (kept so receipt, reports and e-mails keep working)
    material:      items.map(i => i.partNo || i.partName).join(", "),
    unit:          items[0]?.unit || "Nos",
    qtyDispatched: items.reduce((s, i) => s + (i.qty || 0), 0),
    boxes:         items.reduce((s, i) => s + (i.boxes || 0), 0),
    batch:         backdrop.querySelector("#dBatch").value.trim(),
    vehicleNo:     backdrop.querySelector("#dVehicleNo").value.trim().toUpperCase(),
    vehicleType:   backdrop.querySelector("#dVehicleType").value,
    driverName:    backdrop.querySelector("#dDriverName").value.trim(),
    driverPhone:   backdrop.querySelector("#dDriverPhone").value.trim(),
    departureTime: backdrop.querySelector("#dDepartureTime").value,
    ewayBill:      backdrop.querySelector("#dEwayBill").value.trim(),
    remarks:       backdrop.querySelector("#dRemarks").value.trim(),
  };

  // Validation
  const required = ["date", "toPlantId", "vehicleNo", "driverName", "driverPhone", "departureTime"];
  for (const f of required) {
    if (!fields[f]) {
      errEl.textContent = "Please fill all required fields (marked *).";
      errEl.classList.remove("hidden");
      return;
    }
  }
  if (!items.length || badItem || fields.qtyDispatched <= 0) {
    errEl.textContent = "Add at least one part row; every row needs a Part No. or Name and a Qty greater than 0.";
    errEl.classList.remove("hidden");
    return;
  }

  const saveBtn = backdrop.querySelector("#saveDispatchBtn");
  saveBtn.disabled = true;
  saveBtn.textContent = "Saving…";

  try {
    const dispatchId = await generateDispatchId();
    await addDoc(collection(db, "dispatches"), {
      dispatchId,
      fromPlantId:   user.plantId,
      fromPlantName: user.plantName,
      dispatchedBy:  user.uid,
      dispatchedByName: user.name,
      status:        "dispatched",
      createdAt:     serverTimestamp(),
      updatedAt:     serverTimestamp(),
      ...fields,
    });

    // Activity log
    await addDoc(collection(db, "activityLogs"), {
      action:      "DISPATCH_CREATED",
      dispatchId,
      userId:      user.uid,
      userName:    user.name,
      plantId:     user.plantId,
      plantName:   user.plantName,
      timestamp:   serverTimestamp(),
      details:     `${fields.material} – ${fields.qtyDispatched} ${fields.unit} dispatched to ${toPlantName}`,
    });

    window.showToast(`Dispatch ${dispatchId} created!`, "success");
    backdrop.remove();

    // Send email notification (non-blocking — don't fail dispatch on email error)
    sendDispatchEmail({ dispatchId, ...fields, fromPlantId: user.plantId, fromPlantName: user.plantName }, user)
      .then(r => window.showToast(
        r.sent ? "📧 Notification email sent." : `⚠️ Email not sent: ${r.reason}`,
        r.sent ? "info" : "error", r.sent ? 2500 : 8000))
      .catch(e => window.showToast(`⚠️ Email not sent: ${e.message}`, "error", 8000));

    // Refresh list
    const listEl = document.querySelector("#dispatchList");
    if (listEl) await loadDispatchList(user, listEl, {});
  } catch (e) {
    errEl.textContent = e.message;
    errEl.classList.remove("hidden");
    saveBtn.disabled = false;
    saveBtn.textContent = "🚚 Confirm Dispatch";
  }
}

// ── View Dispatch (read-only detail) ─────────────────────────
window.viewDispatch = async (id) => {
  const snap = await getDoc(doc(db, "dispatches", id));
  if (!snap.exists()) return;
  const dp = clean(snap.data());
  const created = dp.createdAt?.toDate ? dp.createdAt.toDate().toLocaleString("en-IN") : "—";

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal" style="max-width:1100px;width:96vw">
      <div class="modal-header">
        <span>Dispatch Details — <span class="dispatch-id">${dp.dispatchId}</span></span>
        <button class="btn-close">✕</button>
      </div>
      <div class="modal-body">
        <table style="width:100%;font-size:.9rem;border-collapse:collapse">
          ${row("Status", `<span class="badge status-${dp.status}">${statusLabel(dp.status)}</span>`)}
          ${row("Created", created)}
          ${row("From Plant", dp.fromPlantName)}
          ${row("To Plant",   dp.toPlantName)}
          ${row("Material",   dp.material)}
          ${row("Qty Dispatched", `${dp.qtyDispatched} ${dp.unit}`)}
          ${row("Boxes/Bags", dp.boxes || "—")}
          ${row("Batch/Lot",  dp.batch  || "—")}
          ${row("Vehicle No", dp.vehicleNo)}
          ${row("Vehicle Type", dp.vehicleType)}
          ${row("Driver", dp.driverName)}
          ${row("Driver Phone", dp.driverPhone)}
          ${row("Departure Time", dp.departureTime)}
          ${row("E-Way Bill", dp.ewayBill || "—")}
          ${dp.qtyReceived != null ? row("Qty Received", `${dp.qtyReceived} ${dp.unit}`) : ""}
          ${dp.arrivalDate  ? row("Arrival Date", dp.arrivalDate) : ""}
          ${dp.arrivalTime  ? row("Arrival Time", dp.arrivalTime) : ""}
          ${dp.receivedByName ? row("Received By", dp.receivedByName) : ""}
          ${dp.receiptRemarks ? row("Receipt Remarks", dp.receiptRemarks) : ""}
          ${row("Remarks", dp.remarks || "—")}
        </table>
        ${dp.items && dp.items.length ? `
        <div style="font-weight:700;color:#1565c0;margin:1rem 0 .5rem">📋 Item-wise Details</div>
        <div style="overflow-x:auto">
          <table style="width:100%;min-width:900px;border-collapse:collapse;font-size:.85rem">
            <thead><tr style="background:#1a2b4a;color:#fff">
              ${["#","Part No.","Part Name","Unit","Qty","No of Boxes","Invoice No","Invoice Date","TPT Name","LR No"]
                .map(h => `<th style="padding:.4rem .5rem;border:1px solid #2d4070;text-align:left;white-space:nowrap">${h}</th>`).join("")}
            </tr></thead>
            <tbody>${dp.items.map((it, i) => `<tr>
              ${[i+1, it.partNo, it.partName || it.description, it.unit || dp.unit, it.qty, it.boxes, it.invoiceNo, it.invoiceDate, it.tptName, it.lrNo]
                .map(v => `<td style="padding:.4rem .5rem;border:1px solid #d0dff0">${v || v === 0 ? v : "—"}</td>`).join("")}
            </tr>`).join("")}</tbody>
          </table>
        </div>` : ""}
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" onclick="this.closest('.modal-backdrop').remove()">Close</button>
      </div>
    </div>`;
  backdrop.querySelector(".btn-close").onclick = () => backdrop.remove();
  document.body.appendChild(backdrop);
};

function row(label, val) {
  return `<tr style="border-bottom:1px solid #eee">
    <td style="padding:.5rem .75rem;font-weight:600;color:#4a4a6a;width:40%">${label}</td>
    <td style="padding:.5rem .75rem">${val}</td>
  </tr>`;
}

function statusLabel(s) {
  const m = { dispatched: "Dispatched", "in-transit": "In Transit", received: "Received", discrepancy: "Discrepancy" };
  return m[s] || s;
}

