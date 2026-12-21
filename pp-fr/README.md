# Polyplastics – Fast Response Meeting Management System (FRM)

Replaces the Excel workbook **PRD-F-20 Consolidated Fast Response Meeting Report** with a multi-plant web application
(Yamuna Nagar, Bawal, Bhiwadi, Kharkhoda, Sanand, Daslana – Super Admin can add / rename / deactivate plants).

| Layer | Technology |
|---|---|
| Front end | React 18 + Vite, React Router, Recharts, installable PWA (manifest + service worker) |
| Back end | Firebase Cloud Functions v2 (Node 20, ESM, region `asia-south1`) |
| Data | Cloud Firestore · Firebase Auth · Firebase Storage (evidence) · Firebase Hosting |
| E-mail | Gmail API from Cloud Functions; credentials only in **Firebase Secret Manager** |
| CI/CD | GitHub Actions: push to `development` → dev project, merge to `main` → production |

No paid third-party services are used. Excel/PDF/CSV are produced in the browser (SheetJS, jsPDF).

## Repository layout
```
functions/            Cloud Functions (all writes, RBAC, reminders)
  index.js              exported callables + scheduled jobs
  shared/               business logic shared with the web app (RYG engine, RBAC, dates, reminder planner, Excel mapper)
  src/                  handlers (concerns, meetings, master, users, importer, jobs) + Gmail sender + delivery log
  test/                 22 tests with an in-memory Firestore
  scripts/              create-superadmin, gmail-auth (token helper), seed-emulator
web/                  React app  (src/pages = the 12 modules, src/test = UI tests against the real handlers)
firestore.rules       read-only for clients, plant-scoped
storage.rules         evidence upload rules (plant-scoped, 10 MB, immutable)
firestore.indexes.json
.github/workflows/    ci.yml · deploy-dev.yml · deploy-prod.yml
docs/                 DEPLOYMENT · GMAIL_SETUP · ADMIN_GUIDE · ARCHITECTURE · TESTING
tests/fixtures/       the real PRD-F-20 sample workbook used by the import tests
```

## Quick start (local, with emulators)
```bash
npm run install:all
cp web/.env.example web/.env.local        # set VITE_USE_EMULATORS=true and VITE_FIREBASE_PROJECT_ID=demo-frm
npx firebase-tools emulators:start         # auth, firestore, functions, storage
cd functions && SEED_PASSWORD='choose-8+chars' npm run seed-emulator
npm run dev                                # http://localhost:5173
```
Run all tests: `npm test`   ·   Production build: `npm run build`

## Documentation
* **docs/DEPLOYMENT.md** – Firebase projects, first deploy, GitHub secrets/variables, dev → prod flow
* **docs/GMAIL_SETUP.md** – Gmail API OAuth client, refresh token, Secret Manager, testing
* **docs/ADMIN_GUIDE.md** – day-to-day administration, roles, reminders, import of PRD-F-20 history
* **docs/ARCHITECTURE.md** – data model, RBAC matrix, RYG rules, reminder matrix, scaling notes
* **docs/TESTING.md** – what is tested, what must still be verified on your Firebase project
