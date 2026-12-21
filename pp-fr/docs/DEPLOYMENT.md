# Deployment guide

## 1. Firebase projects (one-time)
Create **two** Firebase projects, e.g. `polyplastics-frm-dev` and `polyplastics-frm-prod`.
For each project:
1. Upgrade to the **Blaze** plan (required for Cloud Functions, Cloud Scheduler and Secret Manager; usage for this app is expected to stay inside or near the free quota).
2. Build → **Authentication** → enable *Email/Password*.
3. Build → **Firestore Database** → create in **asia-south1 (Mumbai)**, production mode.
4. Build → **Storage** → create the default bucket (same region).
5. Build → **Hosting** → get started. Project settings → add a **Web app** and copy its config.
6. Cloud Scheduler API and Secret Manager API are enabled automatically on first deploy of scheduled functions / secrets (accept the prompt).

## 2. First deploy from your machine
```bash
npm i -g firebase-tools && firebase login
cp .firebaserc.example .firebaserc          # put your two project IDs
npm run install:all
cp web/.env.example web/.env.local          # fill the DEV web-app config
firebase use dev
firebase functions:secrets:set GMAIL_CLIENT_ID        # see docs/GMAIL_SETUP.md (can be done later)
firebase functions:secrets:set GMAIL_CLIENT_SECRET
firebase functions:secrets:set GMAIL_REFRESH_TOKEN
npm run build
firebase deploy --only firestore,storage,functions,hosting
```
If you want to deploy before Gmail is ready, set each secret to a placeholder (e.g. `pending`); the system then records reminders as *pending-config* in the e-mail log and sends them once real credentials are saved (retry job runs every 30 minutes and covers the last 36 hours).

## 3. Create the first Super Admin and the six plants
```bash
gcloud auth application-default login
cd functions
npm run create-superadmin -- --project <PROJECT_ID> --email you@company.com --name "Your Name"
```
The script prints a one-time password-setup link (it never takes or prints a password) and seeds the six plants, the 14 PRD-F-20 departments and default settings. Sign in, then use **User Management** to add the rest of the team.

## 4. GitHub and automatic deployment
1. Push the repository to GitHub. Branches: `development` (dev) and `main` (production). Protect `main`.
2. Create two **GitHub Environments**: `development` and `production` (add *required reviewers* to production).
3. For each environment add
   * **Secret** `FIREBASE_SERVICE_ACCOUNT` – JSON key of a deploy service account of that Firebase project. Create it in Google Cloud → IAM → Service Accounts; grant *Firebase Admin*, *Cloud Functions Admin*, *Cloud Scheduler Admin*, *Service Account User*; if the first CI deploy reports another missing permission, the error names it.
   * **Variables** `FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` (the web config is public by design).
4. Flow: feature branch → PR (`ci.yml` runs tests + build) → merge into `development` (auto-deploy to dev, test) → PR `development` → `main` (deploy to production after approval).

> Never commit service-account keys, Gmail credentials or `.env` files. `.gitignore` blocks the common names; GitHub secret scanning should be enabled on the repository.

## 5. After the first deploy
* In **Master Settings → Email Configuration** set the sender Gmail address and the application URL (your Hosting URL).
* Firebase Authentication → Settings → *Authorized domains*: add your custom domain if you use one.
* Firestore indexes build for a few minutes after the first deploy; screens that need an index show a “query requires an index” error until it is ready.

## URL: https://www.qmsgalaxy.com/pp-fr/

The app is built for the sub-path `/pp-fr/` (`web/vite.config.js` `base`, router `basename`, PWA manifest/service-worker scope).
`npm --prefix web run build` writes to `web/dist/pp-fr/`, so the hosted folder structure is `pp-fr/index.html`, `pp-fr/assets/…`.
`firebase.json` rewrites `/pp-fr/**` to `/pp-fr/index.html` and redirects `/pp-fr` to `/pp-fr/`.

After the first deploy set **Settings → E-mail → Application URL** to `https://www.qmsgalaxy.com/pp-fr` (e-mail links are built from it).
In Firebase Authentication → Settings → Authorized domains, `www.qmsgalaxy.com` must be listed.

**Sharing one domain with other apps (e.g. DOJO at `/pp-dj/`):** a Firebase Hosting deploy replaces the *whole* site.
If both apps use the same Hosting site, put both folders in one public directory (`dist/pp-dj/` and `dist/pp-fr/`) and deploy once,
or give each app its own Hosting site/target and route paths with the domain's rewrites. Deploying FRM alone to a site that serves DOJO would remove DOJO.

### Hosting on GitHub Pages (as used at www.qmsgalaxy.com)
If the domain is served by GitHub Pages, do NOT upload the repository. Upload only the *built* site:
`npm --prefix web run build`, then copy the **contents** of `web/dist/pp-fr/` into the `pp-fr/` folder of the Pages repository
(`pp-fr/index.html`, `pp-fr/assets/…`, `pp-fr/sw.js`, `pp-fr/manifest.webmanifest`, `pp-fr/icon.svg`).
GitHub Pages cannot rewrite URLs, so the app uses hash routes (`/pp-fr/#/board`); refresh and e-mail links work.
Firebase Functions/Firestore/Auth/Storage still run on Firebase (no Firebase Hosting needed).
