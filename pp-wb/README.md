# SecureReport – Gmail daily digest & overdue reminders (Top Management)

Cloud Functions for Firebase project **skr-task** (region asia-south1, Node.js 22).

| What | How |
|---|---|
| Sends mail | Gmail SMTP with a **16-letter App Password** (nodemailer, smtp.gmail.com:465) |
| New incident alert | Cloud Scheduler job `mailAlertTick` runs **every 5 minutes**; one e-mail per batch of newly submitted reports (case number, category, plant, severity only). Reports older than 10 minutes when it first runs are treated as already known. Switch it off in the app |
| Daily digest | Cloud Scheduler job `mailTick` runs **every hour (IST)**; the digest goes out at the hour set in the app, once a day |
| Overdue reminder | Same job; sent at its own hour, every N days, only while cases are overdue |
| Who gets it | The Top Management addresses saved in *Settings → Gmail & Digest* |
| Secrets | App Password, the linked-password hash and the settings live **only in Google Secret Manager**. Nothing secret is in the HTML, Firestore or GitHub |
| Privacy | E-mails contain case number, category, plant, severity, status, age. **Never** the title, description, reporter name/code or evidence |
| Overdue rule | Not resolved and received more than *N* days ago: High 3 · Medium 7 · Low 14 (editable in the app) |

## One-time set-up (Cloud Shell, as the project owner)

```bash
# 1. Blaze plan is required for Cloud Functions + Cloud Scheduler (Firebase console → Usage and billing).
# 2. APIs and permission to read/write the secrets
gcloud services enable cloudfunctions.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  run.googleapis.com eventarc.googleapis.com pubsub.googleapis.com cloudscheduler.googleapis.com \
  secretmanager.googleapis.com compute.googleapis.com --project skr-task
sleep 30
gcloud projects add-iam-policy-binding skr-task \
  --member="serviceAccount:1011690659933-compute@developer.gserviceaccount.com" --role="roles/secretmanager.admin"

# 3. Deploy (answer No to any deletion prompt)
cd ~/securereport-mail/functions && npm install && cd ..
firebase deploy --only functions --project skr-task
```

If the first deploy reports a temporary 409 / 503 error, wait two minutes and run the deploy again.

## Then, in the app (Super Admin)
1. **Settings → Gmail & Digest** → *Link my password*: type your Super Admin login password once. The same password then unlocks this page (no separate PIN).
2. Unlock with your login password → enter the **sender Gmail address**, recipients, times → **Save settings**.
3. Gmail account → *Security → 2-Step Verification (on) → App passwords* → create one → type the 16 letters into the app → **Verify & save password** (Gmail is logged in to once; the password is only stored if Gmail accepts it).
4. **Send test e-mail**, **Send digest now**, **Send overdue reminder now**.

From then on Cloud Scheduler sends the e-mails by itself, even when nobody is signed in. Change the times in the same screen – no redeploy.

## Notes
* The portal's own logins are checked in the browser only, so the server cannot trust them. Instead, the first time, the Super Admin's login password is linked: the browser sends its SHA-256 hash, the server stores a salted scrypt hash of that in Secret Manager (`WB_MAIL_PIN`) and checks it on every change. Five wrong tries lock the panel for 15 minutes. If the login password is changed, use *I changed my login password* on the unlock card. Forgotten completely: `gcloud secrets delete WB_MAIL_PIN --project skr-task`, then link again.
* Make sure your Firestore rules do not let visitors write to `wb_mail_state` (send-state only; contains no secrets).
* Gmail allows about 500 messages a day for a normal account – far above this use.
* Company logo: a PNG/JPG logo saved under *Settings → Logo* is embedded in the e-mail header automatically (SVG is not supported by mail apps).
* Tests: `cd functions && npm test` (8 tests: PIN lock-out, validation, password check, templates, privacy, scheduling windows, failure handling).
