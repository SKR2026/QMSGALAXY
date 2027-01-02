# Installation and deployment (Google Cloud Shell)

## 0. Before you start
- Create **new** projects, e.g. `acme-esg-dev`, `acme-esg-demo`, `acme-esg-prod`. Do not reuse a project that runs another application.
- Each needs the **Blaze** (pay-as-you-go) plan: Cloud Functions and Cloud Storage require it. Set a budget alert.
- Have the existing Gmail address and its 16-character App Password ready. You type it only into the secret prompt.

To confirm a project is empty:
```bash
firebase functions:list --project PROJECT_ID
gcloud firestore databases list --project PROJECT_ID
firebase hosting:sites:list --project PROJECT_ID
```

## 1. Project setup (once per environment, Firebase console)
1. **Authentication** → Sign-in method → enable **Email/Password**.
2. Authentication → Settings → User actions: **turn off "Enable create (sign-up)"**; keep **email enumeration protection** on.
3. Authentication → Settings → Password policy: minimum 8 recommended. Firebase's default of 6 also accepts 6-digit numeric passwords, which are weak.
4. **Firestore** → Create database → location `asia-south1`, production mode.
5. **Storage** → Get started (same region).
6. Project settings → add a **Web app** (this enables `/__/firebase/init.json`; no config is copied into code).

## 2. Cloud Shell
```bash
git clone https://github.com/YOUR-ORG/esg-system.git && cd esg-system
npm install -g firebase-tools@16
firebase login --no-localhost
# edit .firebaserc with your three project IDs
cd functions && npm ci && npm test && cd ..
cp functions/.env.example functions/.env.PROJECT_ID     # edit: GMAIL_USER, APP_URL, EMAIL_MODE
firebase functions:secrets:set GMAIL_APP_PASSWORD --project dev
firebase deploy --project dev
```
Start dev with `EMAIL_MODE=redirect` and your own address in `EMAIL_REDIRECT_TO`. Use `live` in production.
With `off`, no account or password emails are sent.

## 3. First Super Admin
```bash
cd functions
export GOOGLE_CLOUD_QUOTA_PROJECT=PROJECT_ID
gcloud auth application-default login
node scripts/create-super-admin.js PROJECT_ID you@company.com "Your Name"
```
Open the printed link, set a password, then sign in at `https://PROJECT_ID.web.app`.
Then: Settings (company, logo) → Plant Management → ESG KPI Master ("Load standard KPI library") → User Management → KPI Assignment.

## 4. GitHub
```bash
git init && git add . && git commit -m "ESG system"
gh repo create YOUR-ORG/esg-system --private --source . --push
git branch develop && git branch demo && git push origin develop demo
```
In GitHub → Settings → Environments create `dev`, `demo`, `prod`. For each:
- Variables: `PROJECT_ID`, `GMAIL_USER`, `APP_URL`, `EMAIL_MODE`, `EMAIL_REDIRECT_TO`
- Secret: `FIREBASE_SERVICE_ACCOUNT` (JSON key of a deploy service account)
- `prod`: add required reviewers and limit to `main`.

Deploy service account roles: Firebase Admin, Cloud Functions Admin, Cloud Run Admin, Cloud Scheduler Admin,
Artifact Registry Administrator, Service Account User, Secret Manager Viewer.
Where possible replace the JSON key with Workload Identity Federation.
Run the first deployment of each project from Cloud Shell; it enables required APIs and may ask questions.

Pushes: `develop` → dev, `demo` → demo, `main` → prod. Tests must pass first.

## 5. Troubleshooting
| Symptom | Check |
|---|---|
| "Could not start" | Web app registered (step 1.6); open through Hosting, not a file |
| Every call "internal" | `firebase functions:log`; the function's runtime service account needs Cloud Datastore User, Firebase Authentication Admin and Storage Object Admin |
| CORS / 403 on the function | Organisation policy may block public invocation of the callable |
| No mail | Settings → Email notification log; `EMAIL_MODE`; secret value |

## 6. Backup and recovery
- Enable Firestore point-in-time recovery and a daily schedule:
```bash
gcloud firestore databases update --database='(default)' --enable-pitr --project PROJECT_ID
gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=14d --project PROJECT_ID
```
- Evidence files: turn on object versioning: `gcloud storage buckets update gs://BUCKET --versioning`
- Logins: `firebase auth:export users.json --project PROJECT_ID` (store securely).
- In-app backup (Settings) is a JSON copy of database records only, **not** evidence files. Restore with
  `node scripts/restore-backup.js PROJECT_ID backup.json --yes`.
- Rehearse a restore on dev every quarter.

## Rollback
Re-run the workflow on an earlier commit, or `firebase hosting:rollback` for the web files.

## 7. Running under your own website, e.g. https://www.qmsgalaxy.com/pp-esg/
The web files live on your website; the backend lives in the separate ESG Firebase project.

```
(website root)
├── index.html            your existing site: do not touch
└── pp-esg/
    ├── index.html        from public/
    ├── firebase-config.json
    ├── css/  js/  vendor/  assets/
```
1. Copy the **contents** of `public/` into a `pp-esg` folder on the website.
2. Copy `firebase-config.example.json` to `firebase-config.json` and fill it from the ESG project's
   Project settings → Your apps → Web app. These values are not secrets. Never put the Gmail password here.
3. ESG project → Authentication → Settings → Authorised domains: add `www.qmsgalaxy.com` (and `qmsgalaxy.com` if used).
4. Set `APP_URL=https://www.qmsgalaxy.com/pp-esg/` in `functions/.env.PROJECT_ID` (or the GitHub variable).
5. Deploy only the backend: `firebase deploy --only functions,firestore,storage --project prod`.
6. Open the address with the trailing slash.

Never run a Firebase Hosting deploy from this repository against the project that serves your main website: it would replace that site.
The GitHub workflow deploys everything to the ESG project only; it does not update the copy on your website, so copy changed web files again after updates.
The security headers in `firebase.json` do not apply on your own host (`index.html` carries a content security policy).

## 8. CLMS licensing
In CLMS: Applications → Register, Unique Application ID `esg-management`, URL `https://www.qmsgalaxy.com`,
policy Read-only or Full lock, then set Migration stage to Live. The connection is `public/js/clms.js`.
Enforcement is in the browser only; if CLMS cannot be reached and nothing is cached, the app keeps working.

## VEMS fuel import (one-time access)
ESG reads vehicle fuel from the VEMS project (`skr-mom`). Run once in Cloud Shell, as an Owner of `skr-mom`:

```
SA="$(gcloud projects describe skr-esg --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
gcloud projects add-iam-policy-binding skr-mom --member="serviceAccount:$SA" --role=roles/datastore.viewer
```

This lets the ESG server read (not change) the whole Firestore database of `skr-mom`. The ESG code reads only `vems_plants`, `vems_vehicles` and `vems_expenses`. To withdraw it, run the second command with `remove-iam-policy-binding`.
