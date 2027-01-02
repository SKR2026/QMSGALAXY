'use strict';
// Maker -> Checker -> Super Admin -> Finally Approved. Every transition is here and nowhere else.
const { COL, ROLES, STATUS, MAKER_EDITABLE, STATUS_LABEL } = require('../core/constants');
const u = require('../core/util');
const { compile } = require('../core/formula');
const c = require('./common');
const { notify, submissionRows } = require('./notify');
const { takesSupplierFactor } = require('./factors');
const { factorOf } = require('./queries');

const FILE_TYPES = {
  pdf: ['application/pdf', '25504446'], png: ['image/png', '89504e47'], jpg: ['image/jpeg', 'ffd8ff'], jpeg: ['image/jpeg', 'ffd8ff'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '504b0304'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '504b0304'], csv: ['text/csv', ''],
};

async function load(ctx, tx, id) {
  const s = await tx.get(COL.submissions, id);
  if (!s || !c.canSee(ctx.user, s)) throw u.notFound('Submission not found.');
  return s;
}
function ensureRev(s, rev) {
  if (rev !== undefined && rev !== null && Number(rev) !== s.rev) throw u.conflict('This record changed since you opened it. Reload and review it again.');
}
function ensureMaker(ctx, s) {
  // The Super Admin may enter any plant's figures on behalf of its Maker.
  if (!c.isSuper(ctx.user) && (!c.has(ctx.user, ROLES.MAKER) || s.makerId !== ctx.user.id)) throw u.denied('Only the assigned Maker or the Super Admin can enter this data.');
  if (!s.makerId || !s.checkerId) throw u.conflict('This record has no Maker and Checker.');
  if (!MAKER_EDITABLE.includes(s.status)) throw u.conflict(`Locked: status is "${STATUS_LABEL[s.status]}". It can be edited only if returned to you.`);
}

function computeValue(kpi, d, { complete }) {
  const inputs = {};
  if (kpi.formula) {
    for (const i of kpi.inputs) inputs[i.key] = u.num(d.inputs?.[i.key], i.label, { required: complete });
    if (Object.values(inputs).some((v) => v === null)) return { inputs, value: null };
    const value = compile(kpi.formula).evaluate(inputs);
    if (value === null && complete) throw u.bad('The formula cannot be calculated from these figures (division by zero).');
    return { inputs, value };
  }
  const blank = d.value === '' || d.value === null || d.value === undefined;
  if (blank) { if (complete) throw u.bad('Enter a value before submitting.'); return { inputs, value: null }; }
  if (kpi.valueType === 'text') return { inputs, value: u.str(d.value, 'Value', { max: 2000 }) };
  if (kpi.valueType === 'boolean') return { inputs, value: u.oneOf(String(d.value), ['Yes', 'No'], 'Value') };
  const value = u.num(d.value, 'Value');
  if (value < 0) throw u.bad('Value cannot be negative.');
  if (kpi.valueType === 'percent' && value > 100) throw u.bad('A percentage cannot exceed 100.');
  return { inputs, value };
}

// The optional supplier's figure for a purchased material. A screen that does not send it leaves it unchanged.
async function supplierData(ctx, tx, s, kpi, d, value) {
  if (d.supplierFactor === undefined) return {};
  const none = { supplierFactor: null, supplierQty: null, supplierRef: '' };
  if (d.supplierFactor === '' || d.supplierFactor === null) return none;
  if (!takesSupplierFactor(await factorOf(ctx, kpi, s.periodEnd))) throw u.bad('A supplier factor can be entered only for a purchased material (a Scope 3 factor).');
  const factor = u.num(d.supplierFactor, "Supplier's factor");
  if (factor < 0) throw u.bad("Supplier's factor cannot be negative.");
  const blank = d.supplierQty === '' || d.supplierQty === null || d.supplierQty === undefined;
  const qty = blank ? null : u.num(d.supplierQty, 'Quantity from this supplier');
  if (qty !== null && (qty < 0 || (value !== null && qty > value))) throw u.bad('The quantity from this supplier must be between 0 and the value entered.');
  return { supplierFactor: factor, supplierQty: qty, supplierRef: u.str(d.supplierRef, 'Supplier name and document', { max: 300 }) };
}

async function saveEntry(ctx, d) {
  return ctx.store.transaction(async (tx) => {
    const s = await load(ctx, tx, d.id);
    ensureMaker(ctx, s); ensureRev(s, d.rev);
    const kpi = await tx.get(COL.kpis, s.kpiId);
    const { inputs, value } = computeValue(kpi, d, { complete: false });
    const supplier = await supplierData(ctx, tx, s, kpi, d, value);
    const now = ctx.now().toISOString();
    // The log date: set by the server when figures are entered or changed, never taken from the screen.
    const changed = value !== s.value || JSON.stringify(inputs) !== JSON.stringify(s.inputs)
      || Object.entries(supplier).some(([k, v]) => v !== (s[k] ?? (k === 'supplierRef' ? '' : null)));
    const next = { ...s, ...supplier, inputs, value, remarks: u.str(d.remarks, 'Remarks', { required: false, max: 1000 }),
      ...(changed || !s.loggedAt ? { loggedAt: now, loggedBy: ctx.user.id, enteredBy: onBehalf(ctx, s) } : {}),
      status: s.status === STATUS.NOT_STARTED ? STATUS.DRAFT : s.status, rev: s.rev + 1, updatedAt: now };
    tx.set(COL.submissions, s.id, next);
    c.auditTx(ctx, tx, s.status === STATUS.NOT_STARTED ? 'DATA_CREATE' : 'DATA_UPDATE', { plantId: s.plantId, recordId: s.id,
      previous: { value: s.value, inputs: s.inputs, supplierFactor: s.supplierFactor ?? null, supplierQty: s.supplierQty ?? null },
      next: { value, inputs, supplierFactor: next.supplierFactor ?? null, supplierQty: next.supplierQty ?? null } });
    return { rev: next.rev, value };
  });
}

const onBehalf = (ctx, s) => (s.makerId === ctx.user.id ? null : ctx.user.name);

const STAGE_EVENTS = { submit: 'DATA_SUBMIT', resubmit: 'DATA_RESUBMIT', 'checker-approve': 'CHECKER_APPROVE', 'checker-return': 'CHECKER_RETURN',
  'admin-approve': 'FINAL_APPROVE', 'admin-return': 'ADMIN_RETURN', reopen: 'CORRECTION_REOPEN',
  'unlock-request': 'UNLOCK_REQUEST', 'unlock-reject': 'UNLOCK_REJECT',
  'direct-approve': 'DIRECT_APPROVE' };

// Writes approval history (and audit) for a transition. Both are create-only.
function record(ctx, tx, s, action, from, remarks) {
  tx.create(COL.approvals, `${s.id}__${String(s.rev).padStart(5, '0')}`, {
    submissionId: s.id, plantId: s.plantId, action, from, to: s.status, version: s.version,
    userId: ctx.user.id, userName: ctx.user.name, remarks: remarks || '', timestamp: ctx.now().toISOString(), isDemo: !!s.isDemo,
  });
  c.auditTx(ctx, tx, STAGE_EVENTS[action], { plantId: s.plantId, recordId: s.id, previous: { status: from }, next: { status: s.status, value: s.value, version: s.version }, remarks });
}

async function parties(ctx, s) {
  const [plant, kpi, maker, checker, users] = await Promise.all([
    ctx.store.get(COL.plants, s.plantId), ctx.store.get(COL.kpis, s.kpiId), s.makerId ? ctx.store.get(COL.users, s.makerId) : null,
    s.checkerId ? ctx.store.get(COL.users, s.checkerId) : null, ctx.store.query(COL.users)]);
  // Approval mail goes to the Super Admins who run the system; the Developer gets it only if there is no one else.
  const supers = users.filter((x) => x.active && x.roles.includes(ROLES.SUPER));
  const running = supers.filter((x) => !x.roles.includes(ROLES.DEV));
  return { plant, kpi, maker, checker, supers, admins: running.length ? running : supers };
}
async function mail(ctx, s, to, subject, intro, action, remarks) {
  const p = await parties(ctx, s);
  // The Developer can switch on a copy of the "Checker has approved" mail.
  const targets = to === 'approvers' ? ((await c.systemSettings(ctx)).developerApprovalMail ? p.supers : p.admins)
    : to === 'admins' ? p.admins : [p[to]];
  for (const user of targets) {
    await notify(ctx, { eventKey: `wf:${s.id}:${s.rev}:${subject}`, recordId: s.id, user, demo: s.isDemo, subject: `${subject}: ${p.kpi.code} ${s.periodLabel}`, intro, action,
      rows: [...submissionRows(s, p.plant, p.kpi), ['Remarks', remarks]],
      queue: { title: subject, entryStatus: s.status, byUserId: ctx.user.id,
        line: `${subject}: ${p.kpi.code} ${p.kpi.name} | ${p.plant?.name} | ${s.periodLabel} | due ${s.dueDate}${remarks ? ` | ${remarks}` : ''}` } });
  }
}

async function submit(ctx, d) {
  const s = await ctx.store.transaction(async (tx) => {
    const s = await load(ctx, tx, d.id);
    ensureMaker(ctx, s); ensureRev(s, d.rev);
    const kpi = await tx.get(COL.kpis, s.kpiId);
    const checker = await tx.get(COL.users, s.checkerId);
    if (!checker?.active) throw u.conflict('The assigned Checker is inactive. Ask the Super Admin to reassign.');
    const { inputs, value } = computeValue(kpi, s, { complete: true });
    if (s.supplierQty > value) throw u.bad('The quantity from the supplier is more than the value entered.');
    if (kpi.evidenceRequired && !s.documentIds.length) throw u.bad('Attach a supporting document before submitting.');
    const returned = [STATUS.RETURNED_BY_CHECKER, STATUS.RETURNED_BY_ADMIN].includes(s.status);
    const now = ctx.now().toISOString();
    const next = { ...s, inputs, value, status: STATUS.SUBMITTED, version: s.version + 1, rev: s.rev + 1,
      submittedAt: now, submittedBy: ctx.user.id, enteredBy: onBehalf(ctx, s) || s.enteredBy || null, checkedAt: null, checkedBy: null, approvedAt: null, approvedBy: null, returnRemarks: '', updatedAt: now };
    tx.set(COL.submissions, s.id, next);
    // Immutable snapshot of exactly what was submitted.
    tx.create(COL.versions, `${s.id}__v${next.version}`, { submissionId: s.id, version: next.version, value, inputs, remarks: s.remarks, supplierFactor: s.supplierFactor ?? null, supplierQty: s.supplierQty ?? null, supplierRef: s.supplierRef || '',
      documentIds: s.documentIds, target: s.target, submittedBy: ctx.user.id, submittedByName: ctx.user.name, submittedAt: now, isDemo: !!s.isDemo });
    record(ctx, tx, next, returned || s.version > 0 ? 'resubmit' : 'submit', s.status, s.remarks);
    return next;
  });
  if (s.makerId !== ctx.user.id) await mail(ctx, s, 'maker', 'Submitted on your behalf', `${ctx.user.name} has entered and submitted this KPI for you.`, 'None. Tell the Super Admin if a figure is wrong.');
  await mail(ctx, s, 'checker', 'Submitted for checking', `${ctx.user.name} has submitted KPI data for your verification.`, 'Review the data and evidence, then approve or return it.');
  return { rev: s.rev };
}

// The Super Admin may close any open entry without the Maker and Checker steps. The history says so.
async function approveDirect(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const remarks = u.str(d.remarks, 'Remarks', { required: false, max: 1000 });
  const s = await ctx.store.transaction(async (tx) => {
    const s = await load(ctx, tx, d.id);
    if (s.status === STATUS.APPROVED) throw u.conflict('This record is already approved and locked.');
    ensureRev(s, d.rev);
    const kpi = await tx.get(COL.kpis, s.kpiId);
    const { inputs, value } = computeValue(kpi, s, { complete: true });
    const now = ctx.now().toISOString();
    const next = { ...s, inputs, value, status: STATUS.APPROVED, version: s.version + 1, rev: s.rev + 1,
      submittedAt: now, submittedBy: ctx.user.id, checkedAt: null, checkedBy: null, approvedAt: now, approvedBy: ctx.user.id,
      returnRemarks: '', unlockPending: false, unlockRequest: null, updatedAt: now };
    tx.set(COL.submissions, s.id, next);
    tx.create(COL.versions, `${s.id}__v${next.version}`, { submissionId: s.id, version: next.version, value, inputs, remarks: s.remarks, supplierFactor: s.supplierFactor ?? null, supplierQty: s.supplierQty ?? null, supplierRef: s.supplierRef || '',
      documentIds: s.documentIds, target: s.target, submittedBy: ctx.user.id, submittedByName: ctx.user.name, submittedAt: now, isDemo: !!s.isDemo });
    record(ctx, tx, next, 'direct-approve', s.status, remarks);
    return next;
  });
  if (s.makerId && s.makerId !== ctx.user.id) await mail(ctx, s, 'maker', 'Finally approved', 'The Super Admin approved this entry directly. It is now locked.', 'None.', remarks);
  return { rev: s.rev };
}

async function checkerDecision(ctx, d) {
  const approve = d.decision === 'approve';
  if (!approve && d.decision !== 'return') throw u.bad('Choose approve or return.');
  // A Super Admin acting as Checker gives the final approval in the same step.
  const admin = c.isSuper(ctx.user);
  if (admin && approve) {
    const current = await ctx.store.get(COL.submissions, d.id);
    if (current && current.status !== STATUS.SUBMITTED) throw u.conflict('This record is not awaiting checking.');
    return approveDirect(ctx, d);
  }
  const remarks = u.str(d.remarks, 'Remarks', { required: !approve, max: 1000 });
  const s = await ctx.store.transaction(async (tx) => {
    const s = await load(ctx, tx, d.id);
    if (!admin && (!c.has(ctx.user, ROLES.CHECKER) || s.checkerId !== ctx.user.id)) throw u.denied('Only the assigned Checker or the Super Admin can decide this.');
    if (s.status !== STATUS.SUBMITTED) throw u.conflict('This record is not awaiting checking.');
    if (!admin && s.submittedBy === ctx.user.id) throw u.denied('You cannot check your own submission.');
    if (d.rev === undefined) throw u.bad('Reload the record before deciding.');
    ensureRev(s, d.rev);
    const now = ctx.now().toISOString();
    const next = { ...s, status: approve ? STATUS.PENDING_ADMIN : STATUS.RETURNED_BY_CHECKER, rev: s.rev + 1, updatedAt: now,
      checkedAt: approve ? now : null, checkedBy: approve ? ctx.user.id : null, returnRemarks: approve ? '' : remarks };
    tx.set(COL.submissions, s.id, next);
    record(ctx, tx, next, approve ? 'checker-approve' : 'checker-return', s.status, remarks);
    return next;
  });
  if (approve) {
    await mail(ctx, s, 'maker', 'Checker approved', 'Your submission has been verified and sent to the Super Admin.', 'None. Await final approval.', remarks);
    await mail(ctx, s, 'approvers', 'Awaiting final approval', 'A Checker-approved submission awaits your final approval.', 'Review and approve or return it.', remarks);
  } else {
    await mail(ctx, s, 'maker', 'Returned by Checker', 'Your submission has been returned for correction.', 'Correct the data and submit again.', remarks);
  }
  return { rev: s.rev };
}

async function adminDecision(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const approve = d.decision === 'approve';
  if (!approve && d.decision !== 'return') throw u.bad('Choose approve or return.');
  const remarks = u.str(d.remarks, 'Remarks', { required: !approve, max: 1000 });
  const s = await ctx.store.transaction(async (tx) => {
    const s = await load(ctx, tx, d.id);
    if (s.status !== STATUS.PENDING_ADMIN || !s.checkedBy) throw u.conflict('Final approval needs a Checker approval first.');
    // Figures the Super Admin entered for a Maker were still verified by the Checker, so they may be approved.
    if ((s.submittedBy === ctx.user.id && s.makerId === ctx.user.id) || s.checkedBy === ctx.user.id) throw u.denied('You took part in an earlier stage of this record.');
    if (d.rev === undefined) throw u.bad('Reload the record before deciding.');
    ensureRev(s, d.rev);
    const now = ctx.now().toISOString();
    const next = { ...s, status: approve ? STATUS.APPROVED : STATUS.RETURNED_BY_ADMIN, rev: s.rev + 1, updatedAt: now,
      approvedAt: approve ? now : null, approvedBy: approve ? ctx.user.id : null, returnRemarks: approve ? '' : remarks };
    tx.set(COL.submissions, s.id, next);
    record(ctx, tx, next, approve ? 'admin-approve' : 'admin-return', s.status, remarks);
    return next;
  });
  if (approve) {
    for (const to of ['maker', 'checker']) await mail(ctx, s, to, 'Finally approved', 'The submission has received final approval and is now locked.', 'None.', remarks);
  } else {
    await mail(ctx, s, 'maker', 'Returned by Super Admin', 'Your submission has been returned for correction.', 'Correct the data and submit again. It will go to the Checker first.', remarks);
    await mail(ctx, s, 'checker', 'Returned by Super Admin (for information)', 'A submission you approved was returned.', 'You will be asked to check the corrected version.', remarks);
  }
  return { rev: s.rev };
}

// Final approval of many entries at once. Each one goes through adminDecision, so every rule,
// history line and notification is the same as approving it singly. Returns are always one at a time.
async function adminBulkApprove(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const items = [].concat(d.items || []).filter((x) => x && typeof x.id === 'string' && x.id && !x.id.includes('/'));
  if (!items.length) throw u.bad('Select at least one entry.');
  if (items.length > 100) throw u.bad('Approve at most 100 entries at a time.');
  const failures = [];
  let approved = 0;
  for (const { id, rev } of items) {
    try {
      if (d.direct) await approveDirect(ctx, { id, rev }); else await adminDecision(ctx, { id, rev, decision: 'approve' });
      approved++;
    } catch (e) {
      if (!e.code) throw e;
      failures.push({ id, message: e.message });
    }
  }
  return { approved, failures };
}

// Correction of a finally approved record: a new revision through the full workflow.
// The approved version stays untouched in submission_versions.
async function reopen(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const remarks = u.str(d.remarks, 'Reason for correction', { max: 1000 });
  const s = await ctx.store.transaction(async (tx) => {
    const s = await load(ctx, tx, d.id);
    if (s.status !== STATUS.APPROVED) throw u.conflict('Only a finally approved record can be reopened.');
    if (!s.makerId || !s.checkerId) throw u.conflict('This past record has no Maker or Checker. Correct it with another Past data upload.');
    const next = { ...s, status: STATUS.RETURNED_BY_ADMIN, returnRemarks: remarks, unlockPending: false, unlockRequest: null, rev: s.rev + 1, approvedAt: null, approvedBy: null, checkedAt: null, checkedBy: null, updatedAt: ctx.now().toISOString() };
    tx.set(COL.submissions, s.id, next);
    record(ctx, tx, next, 'reopen', s.status, remarks);
    return next;
  });
  await mail(ctx, s, 'maker', 'Reopened for correction', 'An approved record has been reopened for correction.', 'Enter the corrected data and submit.', remarks);
  return { rev: s.rev };
}

// A finally approved record stays locked. Its Maker may ask; only the Super Admin unlocks.
async function requestUnlock(ctx, d) {
  const reason = u.str(d.remarks, 'Reason for unlocking', { max: 1000 });
  const s = await ctx.store.transaction(async (tx) => {
    const s = await load(ctx, tx, d.id);
    if (!c.has(ctx.user, ROLES.MAKER) || s.makerId !== ctx.user.id) throw u.denied('Only the assigned Maker can ask to unlock this entry.');
    if (s.status !== STATUS.APPROVED) throw u.conflict('Only a finally approved entry is locked.');
    if (s.unlockPending) throw u.conflict('An unlock request is already waiting for the Super Admin.');
    const now = ctx.now().toISOString();
    const next = { ...s, unlockPending: true, unlockRequest: { by: ctx.user.id, byName: ctx.user.name, reason, at: now }, rev: s.rev + 1, updatedAt: now };
    tx.set(COL.submissions, s.id, next);
    record(ctx, tx, next, 'unlock-request', s.status, reason);
    return next;
  });
  await mail(ctx, s, 'admins', 'Unlock requested', `${ctx.user.name} asks to unlock an approved entry for correction.`, 'Open Super Admin Approvals, then unlock or reject it.', reason);
  return { rev: s.rev };
}

async function decideUnlock(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  if (d.decision !== 'approve' && d.decision !== 'reject') throw u.bad('Choose unlock or reject.');
  const current = await ctx.store.get(COL.submissions, d.id);
  if (!current?.unlockPending) throw u.conflict('There is no unlock request waiting for this entry.');
  if (d.decision === 'approve') return reopen(ctx, { id: d.id, remarks: d.remarks || current.unlockRequest.reason });
  const remarks = u.str(d.remarks, 'Reason for rejecting', { max: 1000 });
  const s = await ctx.store.transaction(async (tx) => {
    const s = await load(ctx, tx, d.id);
    if (!s.unlockPending) throw u.conflict('There is no unlock request waiting for this entry.');
    const next = { ...s, unlockPending: false, unlockRequest: null, rev: s.rev + 1, updatedAt: ctx.now().toISOString() };
    tx.set(COL.submissions, s.id, next);
    record(ctx, tx, next, 'unlock-reject', s.status, remarks);
    return next;
  });
  await mail(ctx, s, 'maker', 'Unlock request rejected', 'The entry stays locked.', 'None.', remarks);
  return { rev: s.rev };
}

/* ---------- Supporting documents ---------- */
async function uploadDocument(ctx, d) {
  const name = u.str(d.name, 'File name', { max: 150 }).replace(/[^\w.\- ()]/g, '_');
  const ext = name.split('.').pop().toLowerCase();
  if (!FILE_TYPES[ext]) throw u.bad('Allowed files: PDF, PNG, JPG, XLSX, DOCX, CSV.');
  const buf = Buffer.from(String(d.base64 || ''), 'base64');
  const { maxFileMB } = await c.systemSettings(ctx);
  if (!buf.length) throw u.bad('The file is empty.');
  if (buf.length > maxFileMB * 1024 * 1024) throw u.bad(`Files must be ${maxFileMB} MB or smaller.`);
  const [mime, magic] = FILE_TYPES[ext];
  if (magic ? !buf.subarray(0, 4).toString('hex').startsWith(magic) : buf.includes(0)) throw u.bad(`The file content does not match a .${ext} file.`);

  const pre = await ctx.store.get(COL.submissions, d.id);
  if (!pre || !c.canSee(ctx.user, pre)) throw u.notFound('Submission not found.');
  ensureMaker(ctx, pre);
  const docId = u.newId();
  const path = `evidence/${pre.plantId}/${pre.id}/${docId}.${ext}`;
  await ctx.files.save(path, buf, mime);
  try {
    return await ctx.store.transaction(async (tx) => {
      const s = await load(ctx, tx, d.id);
      ensureMaker(ctx, s);
      if (s.documentIds.length >= 5) throw u.bad('At most 5 documents per entry.');
      const next = { ...s, documentIds: [...s.documentIds, docId], status: s.status === STATUS.NOT_STARTED ? STATUS.DRAFT : s.status, rev: s.rev + 1, updatedAt: ctx.now().toISOString() };
      tx.set(COL.submissions, s.id, next);
      tx.create(COL.documents, docId, { submissionId: s.id, plantId: s.plantId, name, mime, size: buf.length, path, uploadedBy: ctx.user.id, uploadedAt: ctx.now().toISOString(), isDemo: !!s.isDemo });
      c.auditTx(ctx, tx, 'DOCUMENT_UPLOAD', { plantId: s.plantId, recordId: s.id, next: { document: name } });
      return { documentId: docId, rev: next.rev };
    });
  } catch (e) { await ctx.files.delete(path); throw e; }
}

// Detaches from the current draft. The file is kept because earlier versions may refer to it.
async function removeDocument(ctx, d) {
  return ctx.store.transaction(async (tx) => {
    const s = await load(ctx, tx, d.id);
    ensureMaker(ctx, s);
    const next = { ...s, documentIds: s.documentIds.filter((x) => x !== d.documentId), rev: s.rev + 1, updatedAt: ctx.now().toISOString() };
    tx.set(COL.submissions, s.id, next);
    c.auditTx(ctx, tx, 'DOCUMENT_REMOVE', { plantId: s.plantId, recordId: s.id, previous: { document: d.documentId } });
    return { rev: next.rev };
  });
}

async function downloadDocument(ctx, { documentId }) {
  const doc = await ctx.store.get(COL.documents, documentId);
  const s = doc && (await ctx.store.get(COL.submissions, doc.submissionId));
  if (!s || !c.canSee(ctx.user, s) || c.restricted(ctx.user, s)) throw u.notFound('Document not found.');
  await c.audit(ctx, 'DOCUMENT_DOWNLOAD', { plantId: s.plantId, recordId: s.id, next: { document: doc.name } });
  return { name: doc.name, mime: doc.mime, base64: (await ctx.files.read(doc.path)).toString('base64') };
}

module.exports = { saveEntry, submit, checkerDecision, adminDecision, adminBulkApprove, approveDirect, reopen, requestUnlock, decideUnlock, uploadDocument, removeDocument, downloadDocument, computeValue };
