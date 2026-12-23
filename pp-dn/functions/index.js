/**
 * CDRTS - Firebase Cloud Functions
 * Corporate Document Registration & Tracking System
 *
 * Deploy:  firebase deploy --only functions
 * Or via GitHub Actions CI/CD (see .github/workflows/deploy.yml)
 */

const functionsBase = require("firebase-functions");
const admin         = require("firebase-admin");
const nodemailer    = require("nodemailer");

// Regional builder for defining functions (asia-south1 = Mumbai)
const functions = functionsBase.region("asia-south1");

// HttpsError lives on the base module, not the regional builder
const HttpsError = functionsBase.https.HttpsError;

admin.initializeApp();
const db      = admin.firestore();
const storage = admin.storage();

// ─────────────────────────────────────────────────────────────────────────────
// EMAIL TRANSPORT (Gmail SMTP via Secret Manager / Firestore)
// ─────────────────────────────────────────────────────────────────────────────
let transporter    = null;
let cachedGmailUser = null;

async function getTransporter() {
  let gmailUser, gmailPass;

  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    gmailUser = process.env.GMAIL_USER;
    gmailPass = process.env.GMAIL_APP_PASSWORD;
  } else {
    const credSnap = await db.collection("appSettings").doc("emailCredentials").get();
    if (credSnap.exists) {
      gmailUser = credSnap.data().gmailUser;
      gmailPass = credSnap.data().gmailAppPassword;
    }
  }

  if (!gmailUser || !gmailPass) {
    throw new Error("Gmail credentials not configured. Set them in Settings → Email Configuration.");
  }

  if (cachedGmailUser !== gmailUser) {
    transporter     = null;
    cachedGmailUser = gmailUser;
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host:   "smtp.gmail.com",
      port:   465,
      secure: true,
      auth: { user: gmailUser, pass: gmailPass },
    });
  }

  return transporter;
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Log activity
// ─────────────────────────────────────────────────────────────────────────────
async function logActivity(data) {
  await db.collection("activityLogs").add({
    ...data,
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Send email
// ─────────────────────────────────────────────────────────────────────────────
async function sendEmail(to, subject, html) {
  try {
    const t = await getTransporter();
    const [credSnap, notifSnap] = await Promise.all([
      db.collection("appSettings").doc("emailCredentials").get(),
      db.collection("appSettings").doc("notifications").get(),
    ]);
    const gmailUser = process.env.GMAIL_USER || credSnap.data()?.gmailUser || "";
    const fromName  = notifSnap.data()?.fromName || "CDRTS System";

    await t.sendMail({ from: `"${fromName}" <${gmailUser}>`, to, subject, html });

    await db.collection("notificationLogs").add({
      to, subject,
      sentAt: admin.firestore.FieldValue.serverTimestamp(),
      status: "sent",
    });

    return { success: true };
  } catch (err) {
    console.error("Email send error:", err);
    try {
      await db.collection("notificationLogs").add({
        to, subject,
        sentAt: admin.firestore.FieldValue.serverTimestamp(),
        status: "failed",
        error:  err.message,
      });
    } catch (_) { /* ignore log failure */ }
    // Re-throw plain Error (not HttpsError) so callers can catch and continue
    throw new Error(`Email failed: ${err.message}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Get Corporate MR emails
// ─────────────────────────────────────────────────────────────────────────────
async function getCorporateMREmails() {
  // Single where clause only — avoids composite index requirement.
  // Filter active status in memory.
  const snap = await db.collection("users")
    .where("role", "==", "corporate_mr")
    .get();
  return snap.docs
    .map((d) => d.data())
    .filter((u) => u.active !== false)   // include if active is true or missing
    .map((u) => u.email)
    .filter(Boolean);
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Verify caller is superadmin
// ─────────────────────────────────────────────────────────────────────────────
async function requireSuperadmin(context) {
  if (!context.auth) {
    throw new HttpsError("unauthenticated", "Sign in required.");
  }
  const userDoc = await db.collection("users").doc(context.auth.uid).get();
  if (!userDoc.exists || userDoc.data().role !== "superadmin") {
    throw new HttpsError("permission-denied", "Superadmin access required.");
  }
  return userDoc.data();
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Delete a Storage file by download URL (best-effort)
// ─────────────────────────────────────────────────────────────────────────────
async function deleteStorageFile(fileUrl) {
  if (!fileUrl) return;
  try {
    const match = fileUrl.match(/\/o\/([^?]+)/);
    if (!match) return;
    const filePath = decodeURIComponent(match[1]);
    await storage.bucket().file(filePath).delete();
  } catch (e) {
    console.warn("deleteStorageFile skipped:", e.message);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: All files of a record (older records only have the flat fileUrl)
// ─────────────────────────────────────────────────────────────────────────────
function getAttachments(doc) {
  if (Array.isArray(doc.attachments) && doc.attachments.length) return doc.attachments;
  return doc.fileUrl ? [{ name: doc.fileName || "Document", url: doc.fileUrl }] : [];
}

function attachmentLinks(doc) {
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return getAttachments(doc)
    .map((a) => `<a href="${esc(a.url)}">${esc(a.name)}</a>`)
    .join("<br>") || "-";
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Delete an entire Firestore collection in batches
// ─────────────────────────────────────────────────────────────────────────────
async function deleteCollection(collectionPath, batchSize = 400) {
  const colRef = db.collection(collectionPath);
  let deleted = 0;
  while (true) {
    const snap = await colRef.limit(batchSize).get();
    if (snap.empty) break;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    deleted += snap.size;
  }
  return deleted;
}

// ─────────────────────────────────────────────────────────────────────────────
// EMAIL TEMPLATES
// ─────────────────────────────────────────────────────────────────────────────
function emailWrapper(title, body) {
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>${title}</title>
  <!--[if mso]>
  <noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
  <![endif]-->
  <style>
    body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
    table,td{mso-table-lspace:0pt;mso-table-rspace:0pt}
    img{-ms-interpolation-mode:bicubic;border:0;outline:none;text-decoration:none}
    body{margin:0;padding:0;background-color:#eef2f7}
    .badge-yellow{background:#fef3c7!important;color:#92400e!important}
    .badge-green{background:#dcfce7!important;color:#166534!important}
    .badge-red{background:#fee2e2!important;color:#991b1b!important}
  </style>
</head>
<body style="margin:0;padding:0;background-color:#eef2f7;">
<!--[if mso | IE]><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#eef2f7;"><tr><td><![endif]-->
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#eef2f7;">
  <tr><td align="center" style="padding:32px 16px;">

    <!-- Outer card wrapper — VML rounded corners for Outlook -->
    <!--[if mso]>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="620" align="center"><tr><td style="background:#ffffff;border:1px solid #e2e8f0;">
    <![endif]-->
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="620" align="center"
           style="max-width:620px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">

      <!-- HEADER — solid dark blue (Outlook can't do gradients so we use solid) -->
      <tr>
        <td bgcolor="#1a3c5e" style="background-color:#1a3c5e;padding:0;">
          <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
            <tr>
              <!-- CDRTS pill label -->
              <td style="padding:24px 32px 8px;">
                <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                  <tr>
                    <td bgcolor="#2a5280" style="background-color:#2a5280;padding:5px 12px;">
                      <span style="font-family:Arial,sans-serif;font-size:11px;font-weight:bold;color:#ffffff;letter-spacing:2px;text-transform:uppercase;mso-line-height-rule:exactly;">CDRTS</span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 6px;">
                <p style="margin:0;font-family:Arial,sans-serif;font-size:18px;font-weight:bold;color:#ffffff;mso-line-height-rule:exactly;line-height:24px;">${title}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 20px;">
                <p style="margin:0;font-family:Arial,sans-serif;font-size:11px;color:#93c5fd;mso-line-height-rule:exactly;">Corporate Document Registration &amp; Tracking System</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Accent stripe — 4 solid colour segments instead of gradient -->
      <tr>
        <td style="padding:0;font-size:0;line-height:0;">
          <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"><tr>
            <td bgcolor="#f59e0b" style="background-color:#f59e0b;height:4px;width:25%;font-size:0;line-height:0;">&nbsp;</td>
            <td bgcolor="#ef4444" style="background-color:#ef4444;height:4px;width:25%;font-size:0;line-height:0;">&nbsp;</td>
            <td bgcolor="#8b5cf6" style="background-color:#8b5cf6;height:4px;width:25%;font-size:0;line-height:0;">&nbsp;</td>
            <td bgcolor="#2563a8" style="background-color:#2563a8;height:4px;width:25%;font-size:0;line-height:0;">&nbsp;</td>
          </tr></table>
        </td>
      </tr>

      <!-- BODY -->
      <tr>
        <td style="padding:28px 32px;font-family:Arial,sans-serif;font-size:14px;color:#1e293b;line-height:1.6;">
          ${body}
        </td>
      </tr>

      <!-- FOOTER -->
      <tr>
        <td bgcolor="#f8fafc" style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 32px;">
          <p style="margin:0;font-family:Arial,sans-serif;font-size:11px;color:#94a3b8;line-height:1.6;">
            This is an automated notification from <strong style="color:#64748b;">CDRTS</strong>. Please do not reply to this email.<br>
            &copy; ${year} Corporate Management Representative System &nbsp;&middot;&nbsp; Confidential
          </p>
        </td>
      </tr>

    </table>
    <!--[if mso]></td></tr></table><![endif]-->

  </td></tr>
</table>
<!--[if mso | IE]></td></tr></table><![endif]-->
</body>
</html>`;
}

// Outlook-safe shared email element helpers
const emailStyles = {
  // Table: no border-radius/box-shadow — Outlook ignores them; use border instead
  table: `width:100%;border-collapse:collapse;margin:20px 0;font-size:13px;`,
  th: `background-color:#1a3c5e;color:#ffffff;padding:10px 14px;text-align:left;font-family:Arial,sans-serif;font-weight:bold;font-size:12px;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1a3c5e;`,
  td: `padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#334155;vertical-align:top;font-family:Arial,sans-serif;font-size:13px;`,
  tdAlt: `padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#334155;vertical-align:top;font-family:Arial,sans-serif;font-size:13px;background-color:#f8fafc;`,
  // Badge: table-based so Outlook renders padding/background correctly
  badge: (bg, color, text) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" style="display:inline-table;"><tr>` +
    `<td bgcolor="${bg}" style="background-color:${bg};padding:3px 10px;font-family:Arial,sans-serif;font-size:11px;font-weight:bold;color:${color};">${text}</td>` +
    `</tr></table>`,
  // VML-backed button — renders rounded in Outlook, falls back to table button elsewhere
  btn: (href, label) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px;"><tr>` +
    `<!--[if mso]><td bgcolor="#1a3c5e" style="background-color:#1a3c5e;padding:12px 28px;"><![endif]-->` +
    `<!--[if !mso]><!--><td bgcolor="#1a3c5e" style="background-color:#1a3c5e;padding:12px 28px;border-radius:6px;"><!--<![endif]-->` +
    `<a href="${href}" style="font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;display:inline-block;">${label} &#8594;</a>` +
    `</td></tr></table>`,
  divider: `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:16px 0;"><tr><td style="height:1px;background-color:#e2e8f0;font-size:0;line-height:0;">&nbsp;</td></tr></table>`,
  // Info box: left border via nested table column
  infoBox: (borderColor, bg, content) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:16px 0;">` +
    `<tr><td bgcolor="${borderColor}" style="background-color:${borderColor};width:4px;font-size:0;line-height:0;">&nbsp;</td>` +
    `<td bgcolor="${bg}" style="background-color:${bg};padding:12px 16px;font-family:Arial,sans-serif;font-size:13px;color:#334155;line-height:1.6;">${content}</td></tr></table>`,
};

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Send consolidated notification to Corporate MR
// ─────────────────────────────────────────────────────────────────────────────
exports.sendUserNotification = functions.https.onCall(async (data, context) => {
  if (!context.auth) throw new HttpsError("unauthenticated", "Login required.");

  const uid     = context.auth.uid;
  const userDoc = await db.collection("users").doc(uid).get();
  const user    = userDoc.data();
  if (!user) throw new HttpsError("not-found", "User not found.");

  const settingsSnap     = await db.collection("appSettings").doc("notifications").get();
  const settings         = settingsSnap.exists ? settingsSnap.data() : {};
  // No cooldown — notifications send immediately on every click. v3
  console.log("sendUserNotification: uid=", uid, "role=", user.role);

  const isMR = user.role === "corporate_mr" || user.role === "superadmin";
  console.log("sendUserNotification: isMR=", isMR);

  if (isMR) {
    // ── Corporate MR / Superadmin ────────────────────────────────────────────
    // Send MR a summary of all pending docs + email submitters about assigned docs
    try {
      const allDocsSnap = await db.collection("documents").get();
      const allDocs = allDocsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      // Pending docs = need MR action (exclude already-notified)
      const pendingDocs = allDocs.filter((d) =>
        ["submitted","pending_with_mr","under_process","resubmitted"].includes(d.status)
        && !d.mrNotificationSentAt);

      // Completed docs = notify submitters (exclude already-notified)
      const completedDocs = allDocs.filter((d) =>
        ["completed","number_assigned","closed"].includes(d.status)
        && !d.mrNotificationSentAt);

      if (!pendingDocs.length && !completedDocs.length) {
        return { success: false, message: "Notifications already sent for all documents. No new documents to notify." };
      }

      // Fetch all users once so we can look up emails reliably
      const usersSnap = await db.collection("users").get();
      const usersMap  = {};
      usersSnap.docs.forEach(d => { usersMap[d.id] = d.data(); });

      // Send MR a pending docs summary email
      if (pendingDocs.length && user.email) {
        const pendingRows = pendingDocs.map((doc, i) => `
          <tr>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.submissionRefNo || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.documentTitle || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.categoryName || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.plantName || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.departmentName || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${emailStyles.badge("#fef9c3","#92400e",(doc.status||"").replace(/_/g," ").toUpperCase())}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${attachmentLinks(doc)}</td>
          </tr>`).join("");
        const appUrl = settings.appUrl || "https://your-app.web.app";
        const pendingHtml = emailWrapper(
          "Pending Documents — Action Required",
          `<p style="font-size:15px;margin:0 0 4px;">Dear <strong>${user.displayName || "Corporate MR"}</strong>,</p>
           ${emailStyles.infoBox("#f59e0b","#fffbeb",`You have <strong>${pendingDocs.length} document(s)</strong> pending your review and action in CDRTS.`)}
           <table style="${emailStyles.table}">
             <thead><tr>
               <th style="${emailStyles.th}">Ref. No.</th>
               <th style="${emailStyles.th}">Document Title</th>
               <th style="${emailStyles.th}">Category</th>
               <th style="${emailStyles.th}">Plant</th>
               <th style="${emailStyles.th}">Department</th>
               <th style="${emailStyles.th}">Status</th>
               <th style="${emailStyles.th}">Attachments</th>
             </tr></thead>
             <tbody>${pendingRows}</tbody>
           </table>
           ${emailStyles.btn(appUrl,"Open CDRTS")}`
        );
        try {
          await sendEmail(user.email, `[CDRTS] ${pendingDocs.length} Pending Document(s) Awaiting Action`, pendingHtml);
        } catch (e) { console.warn("MR pending summary email failed:", e.message); }
      }

      // Group completed docs by submitter uid
      const bySubmitter = {};
      completedDocs.forEach((doc) => {
        const submitterUid = doc.submittedBy;
        if (!submitterUid) return;
        if (!bySubmitter[submitterUid]) {
          // Prefer email from users collection; fall back to doc field
          const submitterUser = usersMap[submitterUid];
          bySubmitter[submitterUid] = {
            name:  submitterUser?.displayName || doc.submittedByName || submitterUser?.email || submitterUid,
            email: submitterUser?.email || doc.submittedByEmail || null,
            docs:  [],
          };
        }
        bySubmitter[submitterUid].docs.push(doc);
      });

      const appUrl = settings.appUrl || "https://your-app.web.app";
      let totalEmailsSent = 0;
      const errors = [];

      for (const [submitterUid, info] of Object.entries(bySubmitter)) {
        if (!info.email) {
          console.warn(`No email found for submitter ${submitterUid}, skipping.`);
          continue;
        }

        const rows = info.docs.map((doc, i) => `
          <tr>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.submissionRefNo || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.documentTitle || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.categoryName || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.plantName || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.departmentName || "-"}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${emailStyles.badge("#dcfce7","#166534",doc.officialDocNumber || "-")}</td>
            <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.assignmentDateIST || "-"}</td>
          </tr>
        `).join("");

        const html = emailWrapper(
          "DMS Numbers Assigned ✓",
          `<p style="font-size:15px;margin:0 0 4px;">Dear <strong>${info.name}</strong>,</p>
           ${emailStyles.infoBox("#22c55e","#f0fdf4",`Great news! <strong>${info.docs.length} document(s)</strong> have been successfully processed and official DMS numbers have been assigned.`)}
           <table style="${emailStyles.table}">
             <thead><tr>
               <th style="${emailStyles.th}">Ref. No.</th>
               <th style="${emailStyles.th}">Document Title</th>
               <th style="${emailStyles.th}">Category</th>
               <th style="${emailStyles.th}">Plant</th>
               <th style="${emailStyles.th}">Department</th>
               <th style="${emailStyles.th}">DMS Number</th>
               <th style="${emailStyles.th}">Assigned On (IST)</th>
             </tr></thead>
             <tbody>${rows}</tbody>
           </table>
           <p style="color:#64748b;font-size:13px;">Please keep these DMS numbers for your records.</p>
           ${emailStyles.btn(appUrl,"View in CDRTS")}`
        );

        // Collect unique requester emails from all docs for this submitter
        const requesterEmails = [...new Set(
          info.docs
            .filter(d => d.requestedByEmail && d.requestedByEmail !== info.email)
            .map(d => d.requestedByEmail)
        )];
        // Send to submitter + all requesters
        const toAddresses = [info.email, ...requesterEmails].filter(Boolean).join(",");
        try {
          await sendEmail(
            toAddresses,
            `[CDRTS] DMS Number(s) Assigned – ${info.docs.length} document(s) completed`,
            html
          );
          totalEmailsSent++;
        } catch (mailErr) {
          console.error(`Failed to email ${toAddresses}:`, mailErr.message);
          errors.push(mailErr.message);
        }
      }

      // Stamp mrNotificationSentAt on all notified docs so they don't appear again
      const allNotifiedDocs = [...pendingDocs, ...completedDocs];
      if (allNotifiedDocs.length) {
        // Firestore batch max 500 ops — chunk if needed
        const chunkSize = 400;
        for (let i = 0; i < allNotifiedDocs.length; i += chunkSize) {
          const chunk = allNotifiedDocs.slice(i, i + chunkSize);
          const batchMR = db.batch();
          chunk.forEach(d => {
            batchMR.update(db.collection("documents").doc(d.id), {
              mrNotificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          });
          await batchMR.commit();
        }
      }

      // Store only first 100 doc IDs to stay within Firestore 1MB doc limit
      await db.collection("notificationQueue").add({
        userId: uid,
        type:   "mr_completion_summary",
        documentIds: completedDocs.slice(0, 100).map((d) => d.id),
        docCount: completedDocs.length,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        status: "sent",
        recipientCount: totalEmailsSent,
      });

      await logActivity({
        userId:   uid,
        userName: user.displayName || user.email,
        activity: "sent_completion_notification",
        details:  `Sent DMS assignment summary to ${totalEmailsSent} submitter(s) covering ${completedDocs.length} document(s)`,
      });

      const parts = [];
      if (pendingDocs.length) parts.push(`Pending summary sent to your email (${pendingDocs.length} docs).`);
      if (totalEmailsSent > 0) parts.push(`DMS assignment notified to ${totalEmailsSent} submitter(s).`);

      if (!parts.length) {
        return {
          success: false,
          message: errors.length
            ? `Emails failed. Check Gmail credentials in Settings. Error: ${errors[0]}`
            : pendingDocs.length ? "Pending summary sent to your email." : "No submitter emails found.",
        };
      }

      return { success: true, count: pendingDocs.length + completedDocs.length, emailsSent: totalEmailsSent, message: parts.join(" ") };

    } catch (err) {
      if (err instanceof HttpsError) throw err;
      console.error("sendUserNotification MR branch error:", err);
      throw new HttpsError("internal", `Failed to send notifications: ${err.message}`);
    }

  } else {
    // ── Regular user ─────────────────────────────────────────────────────────
    // Send reminder to Corporate MR about their own pending docs
    try {
    const pendingStatuses = ["submitted", "pending_with_mr", "under_process", "resubmitted"];
    // Single where only — no compound query to avoid composite index requirement
    const docsSnap = await db.collection("documents")
      .where("submittedBy", "==", uid)
      .get();

    const docsRaw = docsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((d) => pendingStatuses.includes(d.status));
    // Deduplicate by document ID
    const seen = new Set();
    const allPending = docsRaw.filter(d => { if (seen.has(d.id)) return false; seen.add(d.id); return true; });

    // Exclude docs that already had a notification sent (notificationSentAt set)
    const docs = allPending.filter(d => !d.notificationSentAt);

    if (!docs.length) {
      if (allPending.length) return { success: false, message: "Notification already sent for all pending documents. No new documents to notify." };
      return { success: false, message: "No pending documents found." };
    }

    const appUrl = settings.appUrl || "https://your-app.web.app";
    const buildHtml = (withFiles) => {
    const rows = docs.map((doc, i) => `
      <tr>
        <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.submissionRefNo || doc.id}</td>
        <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.documentTitle || "-"}</td>
        <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.categoryName || "-"}</td>
        <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.plantName || "-"}</td>
        <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.departmentName || "-"}</td>
        <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${doc.submissionDate ? new Date(doc.submissionDate.toDate()).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}) : "-"}</td>
        <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${emailStyles.badge("#fef9c3","#92400e",(doc.status||"").replace(/_/g," ").toUpperCase())}</td>
        ${withFiles ? `<td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${attachmentLinks(doc)}</td>` : ""}
      </tr>
    `).join("");

    return emailWrapper(
      "Pending Documents — Action Required",
      `<p style="font-size:15px;margin:0 0 4px;">Dear <strong>Corporate MR</strong>,</p>
       ${emailStyles.infoBox("#3b82f6","#eff6ff",`<strong>${user.displayName || user.email}</strong> from <strong>${user.plantName || "N/A"}</strong> – <strong>${user.departmentName || "N/A"}</strong> has <strong>${docs.length} document(s)</strong> awaiting your review and processing.`)}
       <table style="${emailStyles.table}">
         <thead><tr>
           <th style="${emailStyles.th}">Ref. No.</th>
           <th style="${emailStyles.th}">Document Title</th>
           <th style="${emailStyles.th}">Category</th>
           <th style="${emailStyles.th}">Plant</th>
           <th style="${emailStyles.th}">Department</th>
           <th style="${emailStyles.th}">Submitted On (IST)</th>
           <th style="${emailStyles.th}">Status</th>
           ${withFiles ? `<th style="${emailStyles.th}">Attachments</th>` : ""}
         </tr></thead>
         <tbody>${rows}</tbody>
       </table>
       <p style="color:#64748b;font-size:13px;">Please log in to CDRTS to process the above documents at your earliest convenience.</p>
       ${emailStyles.btn(appUrl,"Open CDRTS")}`
    );
    };

    const mrEmails = await getCorporateMREmails();
    if (!mrEmails.length) return { success: false, message: "No Corporate MR users found. Add a Corporate MR account first." };

    // Also CC requesters from all pending docs
    const requesterEmails = [...new Set(
      docs.filter(d => d.requestedByEmail).map(d => d.requestedByEmail)
    )];
    console.log("sendUserNotification user: docs=", docs.length,
      "docs with requestedByEmail=", docs.filter(d => d.requestedByEmail).length,
      "requesterEmails=", requesterEmails,
      "mrEmails=", mrEmails);
    const subject = `[CDRTS] Pending Documents Reminder – ${user.displayName || user.email}`;
    await sendEmail(mrEmails.join(","), subject, buildHtml(true));
    const ccOnly = requesterEmails.filter((e) => !mrEmails.includes(e));
    if (ccOnly.length) {
      try {
        await sendEmail(ccOnly.join(","), subject, buildHtml(false));
      } catch (e) { console.warn("Requester copy failed:", e.message); }
    }

    // Mark each doc as notified so it won't appear in future notifications
    const batch = db.batch();
    docs.forEach(d => {
      batch.update(db.collection("documents").doc(d.id), {
        notificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });
    await batch.commit();

    await db.collection("notificationQueue").add({
      userId: uid,
      type:   "user_consolidated",
      documentIds: docs.map((d) => d.id),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      status: "sent",
    });

    await logActivity({
      userId:   uid,
      userName: user.displayName || user.email,
      activity: "sent_notification",
      details:  `Sent consolidated notification for ${docs.length} pending documents`,
    });

    return { success: true, count: docs.length };

    } catch (err) {
      if (err instanceof HttpsError) throw err;
      console.error("sendUserNotification user branch error:", err);
      throw new HttpsError("internal", `Failed to send notification: ${err.message}`);
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Assign official document number (Corporate MR)
// ─────────────────────────────────────────────────────────────────────────────
exports.assignDocumentNumber = functions.https.onCall(async (data, context) => {
  if (!context.auth) throw new HttpsError("unauthenticated", "Login required.");

  const { documentId, officialDocNumber, dmsUploadDate, dmsUploadTime, remarks } = data;
  if (!documentId || !officialDocNumber) {
    throw new HttpsError("invalid-argument", "documentId and officialDocNumber are required.");
  }

  const normalizedDocNumber = officialDocNumber.trim().toUpperCase().replace(/\s+/g, "");

  const uid     = context.auth.uid;
  const userDoc = await db.collection("users").doc(uid).get();
  const mrUser  = userDoc.data();

  if (!mrUser || mrUser.role !== "corporate_mr") {
    throw new HttpsError("permission-denied", "Only Corporate MR can assign document numbers.");
  }

  const docRef      = db.collection("documents").doc(documentId);
  const registryRef = db.collection("documentNumberRegistry").doc(normalizedDocNumber);

  try {
    await db.runTransaction(async (transaction) => {
      const docSnap      = await transaction.get(docRef);
      const registrySnap = await transaction.get(registryRef);

      if (!docSnap.exists) throw new HttpsError("not-found", "Document not found.");

      const doc = docSnap.data();
      if (!["submitted", "pending_with_mr", "under_process", "resubmitted"].includes(doc.status)) {
        throw new HttpsError("failed-precondition", `Cannot assign number to document with status: ${doc.status}`);
      }

      if (registrySnap.exists) {
        const existing = registrySnap.data();
        throw new HttpsError(
          "already-exists",
          `Document number ${officialDocNumber} is already assigned to: ${existing.documentTitle} (Ref: ${existing.submissionRefNo}) – Plant: ${existing.plantName}, Dept: ${existing.departmentName}`
        );
      }

      const now            = admin.firestore.FieldValue.serverTimestamp();
      const assignmentTime = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

      transaction.update(docRef, {
        officialDocNumber:    officialDocNumber.trim(),
        normalizedDocNumber,
        dmsUploadDate:        dmsUploadDate || null,
        dmsUploadTime:        dmsUploadTime || null,
        corporateMRRemarks:   remarks || "",
        processedBy:          uid,
        processedByName:      mrUser.displayName || mrUser.email,
        assignmentDate:       now,
        assignmentDateIST:    assignmentTime,
        status:               "completed",
        updatedAt:            now,
        mrNotificationSentAt: admin.firestore.FieldValue.delete(), // reset so this doc appears in next MR notification
        statusHistory: admin.firestore.FieldValue.arrayUnion({
          status:        "completed",
          changedBy:     uid,
          changedByName: mrUser.displayName || mrUser.email,
          changedAt:     assignmentTime,
          remarks:       remarks || "",
        }),
      });

      transaction.set(registryRef, {
        documentId,
        submissionRefNo:  doc.submissionRefNo,
        documentTitle:    doc.documentTitle,
        plantId:          doc.plantId,
        plantName:        doc.plantName,
        departmentId:     doc.departmentId,
        departmentName:   doc.departmentName,
        categoryId:       doc.categoryId,
        categoryName:     doc.categoryName,
        assignedBy:       uid,
        assignedByName:   mrUser.displayName || mrUser.email,
        assignedAt:       now,
        officialDocNumber: officialDocNumber.trim(),
      });
    });
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    throw new HttpsError("internal", err.message);
  }

  const updatedDoc    = (await docRef.get()).data();
  const submitterDoc  = await db.collection("users").doc(updatedDoc.submittedBy).get();
  const submitter     = submitterDoc.data();

  // Individual per-document email removed — notification is sent via Send Notification button (summarized).

  await logActivity({
    userId:            uid,
    userName:          mrUser.displayName || mrUser.email,
    activity:          "completed",
    documentId,
    submissionRefNo:   updatedDoc.submissionRefNo,
    officialDocNumber: officialDocNumber.trim(),
    details:           `Assigned DMS number ${officialDocNumber.trim()} to ${updatedDoc.submissionRefNo}`,
  });

  return { success: true, officialDocNumber: officialDocNumber.trim() };
});

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Return document for correction
// ─────────────────────────────────────────────────────────────────────────────
exports.returnDocumentForCorrection = functions.https.onCall(async (data, context) => {
  if (!context.auth) throw new HttpsError("unauthenticated", "Login required.");

  const { documentId, remarks } = data;
  if (!documentId || !remarks) {
    throw new HttpsError("invalid-argument", "documentId and remarks are required.");
  }

  const uid     = context.auth.uid;
  const userDoc = await db.collection("users").doc(uid).get();
  const mrUser  = userDoc.data();

  if (!mrUser || mrUser.role !== "corporate_mr") {
    throw new HttpsError("permission-denied", "Only Corporate MR can return documents.");
  }

  const docRef  = db.collection("documents").doc(documentId);
  const docSnap = await docRef.get();
  if (!docSnap.exists) throw new HttpsError("not-found", "Document not found.");

  const doc    = docSnap.data();
  const now    = admin.firestore.FieldValue.serverTimestamp();
  const nowIST = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  await docRef.update({
    status:             "returned_for_correction",
    corporateMRRemarks: remarks,
    returnedBy:         uid,
    returnedByName:     mrUser.displayName || mrUser.email,
    returnedAt:         now,
    updatedAt:          now,
    statusHistory: admin.firestore.FieldValue.arrayUnion({
      status:        "returned_for_correction",
      changedBy:     uid,
      changedByName: mrUser.displayName || mrUser.email,
      changedAt:     nowIST,
      remarks,
    }),
  });

  const submitterDoc = await db.collection("users").doc(doc.submittedBy).get();
  const submitter    = submitterDoc.data();

  if (submitter && submitter.email) {
    const settingsSnap = await db.collection("appSettings").doc("notifications").get();
    const settings     = settingsSnap.exists ? settingsSnap.data() : {};

    const appUrl = settings.appUrl || "https://your-app.web.app";
    const detailRows = [
      ["Submission Ref. No.", doc.submissionRefNo],
      ["Document Title", doc.documentTitle],
      ["Category", doc.categoryName],
      ["Returned By", mrUser.displayName || mrUser.email],
      ["Returned On (IST)", nowIST],
    ].map(([label, val], i) => `<tr>
      <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}font-weight:600;width:40%;color:#475569;">${label}</td>
      <td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${val || "-"}</td>
    </tr>`).join("");

    const html = emailWrapper(
      "Document Returned for Correction",
      `<p style="font-size:15px;margin:0 0 4px;">Dear <strong>${submitter.displayName || submitter.email}</strong>,</p>
       ${emailStyles.infoBox("#ef4444","#fef2f2","Your document has been reviewed by Corporate MR and <strong>returned for correction</strong>. Please review the remarks below and resubmit.")}
       <table style="${emailStyles.table}">
         <tbody>
           ${detailRows}
         </tbody>
       </table>
       <div style="background:#fef9c3;border:1px solid #f59e0b;border-radius:10px;padding:16px 20px;margin:16px 0;">
         <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#92400e;margin-bottom:6px;">Correction Remarks</div>
         <div style="font-size:14px;color:#1e293b;line-height:1.6;">${remarks}</div>
       </div>
       <p style="color:#64748b;font-size:13px;">Please log in to CDRTS, correct the document, and resubmit at your earliest convenience.</p>
       ${emailStyles.btn(appUrl,"Open CDRTS to Resubmit")}`
    );

    await sendEmail(submitter.email, `[CDRTS] Document Returned for Correction – ${doc.submissionRefNo}`, html);
  }

  await logActivity({
    userId:         uid,
    userName:       mrUser.displayName || mrUser.email,
    activity:       "returned_for_correction",
    documentId,
    submissionRefNo: doc.submissionRefNo,
    details:        `Returned with remarks: ${remarks}`,
  });

  return { success: true };
});

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Submit document (generates ref number)
// ─────────────────────────────────────────────────────────────────────────────
exports.submitDocument = functions.https.onCall(async (data, context) => {
  if (!context.auth) throw new HttpsError("unauthenticated", "Login required.");

  const uid     = context.auth.uid;
  const { documentId } = data;
  if (!documentId) throw new HttpsError("invalid-argument", "documentId required.");

  const userDoc = await db.collection("users").doc(uid).get();
  const user    = userDoc.data();

  if (!user || !["user", "superadmin"].includes(user.role)) {
    throw new HttpsError("permission-denied", "Only plant/department users or admins can submit documents.");
  }

  const docRef  = db.collection("documents").doc(documentId);
  const docSnap = await docRef.get();
  if (!docSnap.exists) throw new HttpsError("not-found", "Document not found.");

  const doc = docSnap.data();
  if (doc.submittedBy !== uid) {
    throw new HttpsError("permission-denied", "You can only submit your own documents.");
  }

  const year       = new Date().getFullYear();
  const counterRef = db.collection("appSettings").doc("refCounter");

  let refNo;
  await db.runTransaction(async (transaction) => {
    const counterSnap = await transaction.get(counterRef);
    const current     = counterSnap.exists ? (counterSnap.data()[`refCount_${year}`] || 0) : 0;
    const next        = current + 1;
    refNo = `CDRTS-${year}-${String(next).padStart(5, "0")}`;
    transaction.set(counterRef, { [`refCount_${year}`]: next }, { merge: true });
  });

  const now    = admin.firestore.FieldValue.serverTimestamp();
  const nowIST = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  const isResubmission = doc.status === "returned_for_correction";
  const newStatus      = isResubmission ? "resubmitted" : "submitted";

  await docRef.update({
    submissionRefNo:    refNo,
    status:             newStatus,
    submissionDate:     now,
    submissionDateIST:  nowIST,
    updatedAt:          now,
    notificationSentAt: admin.firestore.FieldValue.delete(),   // reset Plant MR notification flag
    mrNotificationSentAt: admin.firestore.FieldValue.delete(), // reset Corporate MR notification flag
    statusHistory: admin.firestore.FieldValue.arrayUnion({
      status:        newStatus,
      changedBy:     uid,
      changedByName: user.displayName || user.email,
      changedAt:     nowIST,
    }),
  });

  // ── Notification queue entry removed: emails are sent ONLY when user
  //    clicks "Send Notification" (sendUserNotification callable).
  //    Auto-queuing on submit caused unintended mail on every upload.

  await logActivity({
    userId:         uid,
    userName:       user.displayName || user.email,
    activity:       isResubmission ? "document_resubmitted" : "document_submitted",
    documentId,
    submissionRefNo: refNo,
    details:        `Document "${doc.documentTitle}" submitted with ref ${refNo}`,
  });

  return { success: true, submissionRefNo: refNo };
});

// ─────────────────────────────────────────────────────────────────────────────
// REMOVED: sendConsolidatedMRNotification (scheduled every 30 min)
// Reason: This caused emails to send automatically after every document upload.
// Notifications are now sent ONLY when user explicitly clicks "Send Notification"
// via the sendUserNotification callable function.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Create user (Superadmin)
// ─────────────────────────────────────────────────────────────────────────────
exports.createUser = functions.https.onCall(async (data, context) => {
  const caller = await requireSuperadmin(context);

  const { email, password, displayName, role, plantId, plantName, departmentId, departmentName } = data;
  if (!email || !password || !displayName || !role) {
    throw new HttpsError("invalid-argument", "Missing required fields.");
  }

  const userRecord = await admin.auth().createUser({ email, password, displayName });

  await db.collection("users").doc(userRecord.uid).set({
    uid:            userRecord.uid,
    email,
    displayName,
    role,
    plantId:        plantId        || null,
    plantName:      plantName      || null,
    departmentId:   departmentId   || null,
    departmentName: departmentName || null,
    active:         true,
    createdAt:      admin.firestore.FieldValue.serverTimestamp(),
    createdBy:      context.auth.uid,
  });

  await logActivity({
    userId:   context.auth.uid,
    userName: caller.displayName || caller.email,
    activity: "user_created",
    details:  `Created user ${email} with role ${role}`,
  });

  return { success: true, uid: userRecord.uid };
});

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Delete records (Superadmin – soft delete / archive)
// ─────────────────────────────────────────────────────────────────────────────
exports.deleteRecords = functions.https.onCall(async (data, context) => {
  const caller = await requireSuperadmin(context);

  const { documentIds, reason } = data;
  if (!documentIds || !documentIds.length || !reason) {
    throw new HttpsError("invalid-argument", "documentIds and reason are required.");
  }

  const batch  = db.batch();
  const now    = admin.firestore.FieldValue.serverTimestamp();
  const nowIST = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  for (const docId of documentIds) {
    const docSnap = await db.collection("documents").doc(docId).get();
    if (!docSnap.exists) continue;
    const doc = docSnap.data();

    batch.set(db.collection("deletedRecords").doc(docId), {
      ...doc,
      deletedBy:       context.auth.uid,
      deletedByName:   caller.displayName || caller.email,
      deletedAt:       now,
      deletedAtIST:    nowIST,
      deletionReason:  reason,
      originalId:      docId,
    });

    batch.update(db.collection("documents").doc(docId), {
      status:          "deleted",
      deletedBy:       context.auth.uid,
      deletedByName:   caller.displayName || caller.email,
      deletedAt:       now,
      deletionReason:  reason,
    });
  }

  await batch.commit();

  await logActivity({
    userId:        context.auth.uid,
    userName:      caller.displayName || caller.email,
    activity:      "records_deleted",
    details:       `Soft-deleted ${documentIds.length} records. Reason: ${reason}`,
    documentIds,
    deletionReason: reason,
  });

  return { success: true, count: documentIds.length };
});

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Check document number uniqueness
// ─────────────────────────────────────────────────────────────────────────────
exports.checkDocumentNumber = functions.https.onCall(async (data, context) => {
  if (!context.auth) throw new HttpsError("unauthenticated", "Login required.");

  const { docNumber } = data;
  if (!docNumber) throw new HttpsError("invalid-argument", "docNumber required.");

  const normalized = docNumber.trim().toUpperCase().replace(/\s+/g, "");
  const snap       = await db.collection("documentNumberRegistry").doc(normalized).get();

  if (snap.exists) {
    const existing = snap.data();
    return {
      exists: true,
      existingRecord: {
        documentId:      existing.documentId,
        submissionRefNo: existing.submissionRefNo,
        documentTitle:   existing.documentTitle,
        plantName:       existing.plantName,
        departmentName:  existing.departmentName,
        assignedAt:      existing.assignedAt,
      },
    };
  }

  return { exists: false };
});

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Send test / transactional email
// ─────────────────────────────────────────────────────────────────────────────
exports.sendTestEmail = functions.https.onCall(async (data, context) => {
  if (!context.auth) throw new HttpsError("unauthenticated", "Login required.");

  const { to, subject, html, text } = data;
  if (!to || !subject) {
    throw new HttpsError("invalid-argument", "to and subject are required.");
  }

  try {
    await sendEmail(to, subject, html || text || "(no body)");
    return { success: true };
  } catch (e) {
    console.error("sendTestEmail error:", e);
    throw new HttpsError("internal", e.message || "Email send failed.");
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Wipe app data (Superadmin)
// mode = "docs"  → delete documents + logs + reset ref counter
// mode = "full"  → above + plants, departments, categories
// ─────────────────────────────────────────────────────────────────────────────
exports.wipeAppData = functions
  .runWith({ timeoutSeconds: 300, memory: "512MB" })
  .https.onCall(async (data, context) => {
    const caller = await requireSuperadmin(context);
    const mode   = data?.mode || "docs";

    // 1. Delete Storage files for all documents
    let filesDeleted = 0;
    const docsSnap   = await db.collection("documents").get();
    for (const d of docsSnap.docs) {
      for (const a of getAttachments(d.data())) {
        await deleteStorageFile(a.url);
        filesDeleted++;
      }
    }

    // 2. Delete documents + activity logs
    const docsDeleted = await deleteCollection("documents");
    await deleteCollection("activityLogs");
    await deleteCollection("notificationQueue");

    // 3. Reset reference counter
    await db.collection("appSettings").doc("refCounter").set(
      { counter: 0, lastReset: admin.firestore.FieldValue.serverTimestamp() },
      { merge: true }
    );

    // 4. Full reset: also wipe master data
    let masterDeleted = 0;
    if (mode === "full") {
      masterDeleted += await deleteCollection("plants");
      masterDeleted += await deleteCollection("departments");
      masterDeleted += await deleteCollection("categories");
      masterDeleted += await deleteCollection("documentNumberRegistry");
    }

    // 5. Write a wipe audit log
    await db.collection("activityLogs").add({
      activity:     mode === "full" ? "full_app_reset" : "wipe_documents",
      performedBy:  context.auth.uid,
      performedByName: caller.displayName || caller.email,
      docsDeleted,
      filesDeleted,
      masterDeleted,
      timestamp:    admin.firestore.FieldValue.serverTimestamp(),
    });

    return { success: true, deleted: docsDeleted, files: filesDeleted, master: masterDeleted };
  });

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Core retention-delete logic (shared by callable + scheduled)
// ─────────────────────────────────────────────────────────────────────────────
async function doRetentionDelete() {
  const retSnap = await db.collection("appSettings").doc("retention").get();
  if (!retSnap.exists) return { deleted: 0, files: 0 };

  const { days = 90, statuses = ["submitted", "returned", "completed"] } = retSnap.data();
  if (!days || days <= 0) return { deleted: 0, files: 0, skipped: "disabled" };

  const cutoff = admin.firestore.Timestamp.fromDate(
    new Date(Date.now() - days * 86_400_000)
  );

  let deleted = 0, files = 0;

  for (const status of statuses) {
    // Try submittedAt first, fall back to submissionDate field name used in older docs
    for (const dateField of ["submittedAt", "submissionDate"]) {
      const snap = await db.collection("documents")
        .where("status",    "==", status)
        .where(dateField,   "<",  cutoff)
        .get()
        .catch(() => ({ empty: true, docs: [] }));

      for (const d of snap.docs) {
        for (const a of getAttachments(d.data())) { await deleteStorageFile(a.url); files++; }
        await d.ref.delete();
        deleted++;

        await db.collection("activityLogs").add({
          activity:        "auto_retention_delete",
          documentId:      d.id,
          submissionRefNo: d.data().submissionRefNo,
          reason:          `Auto-deleted: older than ${days} days (status: ${status})`,
          timestamp:       admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }
  }

  await db.collection("appSettings").doc("retention").update({
    lastRunAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  return { deleted, files };
}

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Run retention delete now (Superadmin)
// ─────────────────────────────────────────────────────────────────────────────
exports.runRetentionDelete = functions
  .runWith({ timeoutSeconds: 300, memory: "512MB" })
  .https.onCall(async (data, context) => {
    await requireSuperadmin(context);
    return doRetentionDelete();
  });

// ─────────────────────────────────────────────────────────────────────────────
// SCHEDULED: Daily auto-retention delete at 1:00 AM IST (19:30 UTC)
// ─────────────────────────────────────────────────────────────────────────────
exports.dailyRetentionDelete = functions.pubsub
  .schedule("30 19 * * *")
  .timeZone("Asia/Kolkata")
  .onRun(async () => {
    const result = await doRetentionDelete();
    console.log("dailyRetentionDelete result:", JSON.stringify(result));
    return null;
  });

// ─────────────────────────────────────────────────────────────────────────────
// DAILY DIGEST — shared logic
// ─────────────────────────────────────────────────────────────────────────────
async function doDailyDigest() {
  const appSettingsSnap = await db.collection("appSettings").doc("notifications").get();
  const appSettings = appSettingsSnap.exists ? appSettingsSnap.data() : {};
  const appUrl = appSettings.appUrl || "https://your-app.web.app";

  const now = new Date();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const sinceTs = admin.firestore.Timestamp.fromDate(since);
  const dateStr = now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });

  // ── Helpers ──────────────────────────────────────────────────────────────
  const statusLabel = s => (s || "").replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

  const fmtDateTime = ts => {
    if (!ts) return "—";
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
  };

  const fmtDuration = (fromTs, toTs) => {
    if (!fromTs || !toTs) return "—";
    const from = fromTs.toDate ? fromTs.toDate() : new Date(fromTs);
    const to   = toTs.toDate   ? toTs.toDate()   : new Date(toTs);
    const ms = to - from;
    if (ms < 0) return "—";
    const totalMins = Math.floor(ms / 60000);
    const days  = Math.floor(totalMins / 1440);
    const hrs   = Math.floor((totalMins % 1440) / 60);
    const mins  = totalMins % 60;
    if (days > 0) return `${days}d ${hrs}h ${mins}m`;
    if (hrs  > 0) return `${hrs}h ${mins}m`;
    return `${mins}m`;
  };

  const pendingSince = fromTs => {
    if (!fromTs) return "—";
    const from = fromTs.toDate ? fromTs.toDate() : new Date(fromTs);
    const ms = now - from;
    const totalMins = Math.floor(ms / 60000);
    const days = Math.floor(totalMins / 1440);
    const hrs  = Math.floor((totalMins % 1440) / 60);
    const str  = days > 0 ? `${days}d ${hrs}h` : `${hrs}h`;
    // Red if > 3 days
    const color = days >= 3 ? "#dc2626" : "#92400e";
    const bg    = days >= 3 ? "#fee2e2" : "#fef9c3";
    return emailStyles.badge(bg, color, str);
  };

  function buildTable(docs, cols) {
    if (!docs.length) return `<p style="color:#64748b;font-size:13px;font-family:Arial,sans-serif;margin:8px 0;">None</p>`;
    const headers = cols.map(c => `<th style="${emailStyles.th}">${c.label}</th>`).join("");
    const rows = docs.map((d, i) =>
      `<tr>${cols.map(c => `<td style="${i%2===0?emailStyles.td:emailStyles.tdAlt}">${c.val(d)}</td>`).join("")}</tr>`
    ).join("");
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="${emailStyles.table}">
      <thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table>`;
  }

  function statsRow(r, p, c) {
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:16px 0;width:100%;">
      <tr>
        <td style="padding:10px 16px;background-color:#f0fdf4;border-left:4px solid #22c55e;font-family:Arial,sans-serif;font-size:13px;color:#334155;width:33%;">
          <strong style="font-size:20px;color:#166534;">${r}</strong><br>Activity (24h)
        </td>
        <td style="width:8px;"></td>
        <td style="padding:10px 16px;background-color:#fefce8;border-left:4px solid #f59e0b;font-family:Arial,sans-serif;font-size:13px;color:#334155;width:33%;">
          <strong style="font-size:20px;color:#92400e;">${p}</strong><br>Pending
        </td>
        <td style="width:8px;"></td>
        <td style="padding:10px 16px;background-color:#eff6ff;border-left:4px solid #2563eb;font-family:Arial,sans-serif;font-size:13px;color:#334155;width:33%;">
          <strong style="font-size:20px;color:#1e40af;">${c}</strong><br>Completed Today
        </td>
      </tr>
    </table>`;
  }

  // ── Fetch data ────────────────────────────────────────────────────────────
  const recentSnap = await db.collection("documents")
    .where("submissionDate", ">=", sinceTs)
    .get().catch(() => ({ docs: [] }));

  const pendingSnap = await db.collection("documents")
    .where("status", "in", ["submitted","pending_with_mr","under_process","resubmitted"])
    .get().catch(() => ({ docs: [] }));

  const recentDocs  = recentSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const pendingDocs = pendingSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const completedToday = recentDocs.filter(d => ["completed","number_assigned","closed"].includes(d.status));

  // Union map
  const allDocsMap = {};
  [...recentDocs, ...pendingDocs].forEach(d => { allDocsMap[d.id] = d; });
  const allDocs = Object.values(allDocsMap);

  console.log("doDailyDigest: recentDocs=", recentDocs.length, "pendingDocs=", pendingDocs.length, "allDocs=", allDocs.length);

  // ── Fetch users ───────────────────────────────────────────────────────────
  const usersSnap = await db.collection("users").get();
  const usersAll  = usersSnap.docs.map(u => ({ id: u.id, ...u.data() }));
  const usersById = {};
  const usersByEmail = {};
  usersAll.forEach(u => {
    usersById[u.id] = u;
    if (u.email) usersByEmail[u.email.toLowerCase()] = u;
  });

  // ── Common column definitions ─────────────────────────────────────────────
  // Activity table (last 24h) — includes time taken for completed, pending since for pending
  const activityCols = (showSubmittedBy) => [
    { label: "Ref No.",       val: d => d.submissionRefNo || "—" },
    { label: "Title",         val: d => d.documentTitle || "—" },
    { label: "Plant",         val: d => d.plantName || "—" },
    ...(showSubmittedBy ? [{ label: "Submitted By", val: d => d.submittedByName || "—" }] : []),
    { label: "Submitted On",  val: d => fmtDateTime(d.submissionDate) },
    { label: "Number Assigned On", val: d => d.numberAssignedAt ? fmtDateTime(d.numberAssignedAt) : "—" },
    { label: "Time Taken",    val: d => d.numberAssignedAt ? fmtDuration(d.submissionDate, d.numberAssignedAt) : "—" },
    { label: "Status",        val: d => emailStyles.badge(
        ["completed","number_assigned","closed"].includes(d.status) ? "#dcfce7" : "#dbeafe",
        ["completed","number_assigned","closed"].includes(d.status) ? "#166534" : "#1e40af",
        statusLabel(d.status)) },
  ];

  // Pending table — includes pending since (red if > 3 days)
  const pendingCols = (showSubmittedBy) => [
    { label: "Ref No.",       val: d => d.submissionRefNo || "—" },
    { label: "Title",         val: d => d.documentTitle || "—" },
    { label: "Plant",         val: d => d.plantName || "—" },
    ...(showSubmittedBy ? [{ label: "Submitted By", val: d => d.submittedByName || "—" }] : []),
    { label: "Submitted On",  val: d => fmtDateTime(d.submissionDate) },
    { label: "Pending Since", val: d => pendingSince(d.submissionDate) },
    { label: "Status",        val: d => emailStyles.badge("#fef9c3","#92400e", statusLabel(d.status)) },
  ];

  // ── Build & send per-user emails ──────────────────────────────────────────
  // Map docs to submitters
  const bySubmitter = {};
  allDocs.forEach(d => {
    let uid = d.submittedBy || d.userId;
    if (!uid && d.submittedByEmail) {
      const u = usersByEmail[d.submittedByEmail.toLowerCase()];
      if (u) uid = u.id;
    }
    if (!uid) return;
    if (!bySubmitter[uid]) bySubmitter[uid] = { recent: [], pending: [] };
    if (recentDocs.find(r => r.id === d.id)) bySubmitter[uid].recent.push(d);
    if (["submitted","pending_with_mr","under_process","resubmitted"].includes(d.status))
      bySubmitter[uid].pending.push(d);
  });

  // Also include Plant MR users — send them their plant's docs
  const plantMRs = usersAll.filter(u => u.role === "plant_mr" && u.email && u.plantId);
  const plantMRMap = {}; // plantId → [users]
  plantMRs.forEach(u => {
    if (!plantMRMap[u.plantId]) plantMRMap[u.plantId] = [];
    plantMRMap[u.plantId].push(u);
  });

  let sent = 0;

  // Send to submitters
  for (const [uid, data] of Object.entries(bySubmitter)) {
    if (!data.recent.length && !data.pending.length) continue;
    const user = usersById[uid];
    const emailFallback = data.recent[0]?.submittedByEmail || data.pending[0]?.submittedByEmail;
    const nameFallback  = data.recent[0]?.submittedByName  || data.pending[0]?.submittedByName || emailFallback;
    const toEmail = user?.email || emailFallback;
    const toName  = user?.displayName || nameFallback || toEmail;
    if (!toEmail) continue;

    // Skip superadmins and plant MRs here — they get their own email below
    if (user && ["superadmin","plant_mr","corporate_mr"].includes(user.role)) continue;

    const myPending = data.pending.filter(p => !data.recent.find(r => r.id === p.id));
    const body = `
      ${emailStyles.infoBox("#2563eb","#eff6ff",`Hello <strong>${toName}</strong>, here is your CDRTS daily summary for <strong>${dateStr}</strong>.`)}
      ${statsRow(data.recent.length, myPending.length, data.recent.filter(d => ["completed","number_assigned","closed"].includes(d.status)).length)}
      <h3 style="font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:#1a3c5e;margin:20px 0 8px;">Activity in Last 24 Hours (${data.recent.length})</h3>
      ${buildTable(data.recent, activityCols(false))}
      <h3 style="font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:#1a3c5e;margin:20px 0 8px;">Pending Documents (${myPending.length})</h3>
      ${buildTable(myPending, pendingCols(false))}
      ${emailStyles.btn(appUrl, "Open CDRTS")}`;

    await sendEmail(toEmail, `[CDRTS] Daily Summary — ${dateStr}`, emailWrapper(`Daily Summary — ${dateStr}`, body));
    console.log("doDailyDigest: sent to submitter", toEmail);
    sent++;
  }

  // Send to Plant MRs — their plant's docs
  for (const [plantId, mrUsers] of Object.entries(plantMRMap)) {
    const plantRecent  = recentDocs.filter(d => d.plantId === plantId);
    const plantPending = pendingDocs.filter(d => d.plantId === plantId);
    if (!plantRecent.length && !plantPending.length) continue;

    const plantName = plantRecent[0]?.plantName || plantPending[0]?.plantName || plantId;
    const body = `
      ${emailStyles.infoBox("#2563eb","#eff6ff",`Plant MR summary for <strong>${plantName}</strong> — <strong>${dateStr}</strong>.`)}
      ${statsRow(plantRecent.length, plantPending.length, plantRecent.filter(d => ["completed","number_assigned","closed"].includes(d.status)).length)}
      <h3 style="font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:#1a3c5e;margin:20px 0 8px;">Activity in Last 24 Hours (${plantRecent.length})</h3>
      ${buildTable(plantRecent, activityCols(true))}
      <h3 style="font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:#1a3c5e;margin:20px 0 8px;">Pending Documents (${plantPending.length})</h3>
      ${buildTable(plantPending, pendingCols(true))}
      ${emailStyles.btn(appUrl, "Open CDRTS")}`;

    const mrEmails = mrUsers.map(u => u.email).join(",");
    await sendEmail(mrEmails, `[CDRTS] Daily Summary — ${plantName} — ${dateStr}`, emailWrapper(`Daily Summary — ${dateStr}`, body));
    console.log("doDailyDigest: sent to plant MR for plant", plantId);
    sent++;
  }

  // Send to Superadmin — all docs
  const superadmins = usersAll.filter(u => u.role === "superadmin" && u.email);
  if (superadmins.length) {
    const body = `
      ${emailStyles.infoBox("#2563eb","#eff6ff",`Full CDRTS activity summary for <strong>${dateStr}</strong>.`)}
      ${statsRow(recentDocs.length, pendingDocs.length, completedToday.length)}
      <h3 style="font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:#1a3c5e;margin:20px 0 8px;">Activity in Last 24 Hours (${recentDocs.length})</h3>
      ${buildTable(recentDocs, activityCols(true))}
      <h3 style="font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:#1a3c5e;margin:20px 0 8px;">All Pending Documents (${pendingDocs.length})</h3>
      ${buildTable(pendingDocs, pendingCols(true))}
      ${emailStyles.btn(appUrl, "Open CDRTS")}`;

    const saEmails = superadmins.map(u => u.email).join(",");
    await sendEmail(saEmails, `[CDRTS] Daily Summary (Full) — ${dateStr}`, emailWrapper(`Daily Digest — ${dateStr}`, body));
    console.log("doDailyDigest: sent to superadmin(s)", saEmails);
    sent++;
  }

  // Stamp last sent time
  await db.collection("appSettings").doc("dailyDigest").set(
    { lastSentAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true }
  );

  return { sent };
}

// ─────────────────────────────────────────────────────────────────────────────
// CALLABLE: Send daily digest now (Superadmin manual trigger / test)
// Always sends to superadmin even if no docs found (test mode)
// ─────────────────────────────────────────────────────────────────────────────
exports.sendDailyDigestNow = functions
  .runWith({ timeoutSeconds: 180, memory: "256MB" })
  .https.onCall(async (data, context) => {
    await requireSuperadmin(context);

    const appSettingsSnap = await db.collection("appSettings").doc("notifications").get();
    const appSettings = appSettingsSnap.exists ? appSettingsSnap.data() : {};
    const appUrl = appSettings.appUrl || "https://your-app.web.app";

    const usersSnap = await db.collection("users").get();
    const superadmins = usersSnap.docs
      .map(u => ({ id: u.id, ...u.data() }))
      .filter(u => u.role === "superadmin" && u.email);

    // Run the real digest
    const result = await doDailyDigest();

    // If 0 sent (no activity), notify superadmin that no documents were found
    if (result.sent === 0 && superadmins.length) {
      const now = new Date();
      const dateStr = now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });
      const body = `
        ${emailStyles.infoBox("#2563eb","#eff6ff","<strong>No document activity</strong> — No documents were submitted or pending in the last 24 hours. Use the <strong>Fill Test Data</strong> button in CDRTS settings to add sample documents, then click <strong>Send Now (Test)</strong> to preview a real digest.")}
        ${emailStyles.btn(appUrl, "Open CDRTS")}`;
      const html = emailWrapper(`Daily Digest — ${dateStr}`, body);
      const saEmails = superadmins.map(u => u.email).join(",");
      await sendEmail(saEmails, `[CDRTS] Daily Digest — ${dateStr}`, html);
      return { success: true, sent: 0, test: true };
    }

    return { success: true, sent: result.sent };
  });

// ─────────────────────────────────────────────────────────────────────────────
// SCHEDULED: Daily digest — runs every hour IST, checks configured hour
// ─────────────────────────────────────────────────────────────────────────────
exports.scheduledDailyDigest = functions.pubsub
  .schedule("0 * * * *")
  .timeZone("Asia/Kolkata")
  .onRun(async () => {
    const snap = await db.collection("appSettings").doc("dailyDigest").get();
    if (!snap.exists) return null;
    const { enabled, hour } = snap.data();
    if (!enabled) return null;
    const nowHour = new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false });
    if (parseInt(nowHour) !== parseInt(hour)) return null;
    const result = await doDailyDigest();
    console.log("scheduledDailyDigest result:", JSON.stringify(result));
    return null;
  });
