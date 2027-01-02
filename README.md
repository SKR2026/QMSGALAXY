# Multi-Plant ESG Management System

Maker → Checker → Super Admin → Finally Approved, across any number of plants.
HTML/CSS/JavaScript front end, Firebase Hosting, Authentication, Cloud Functions (Node 24), Firestore, Storage.

## Status
| Area | State |
|---|---|
| Business rules (workflow, locking, plant isolation, imports, reports, demo, reset, restore) | Automated tests pass against an in-memory database |
| Screens (Maker → Checker → Super Admin walk-through, phone width) | Tested in headless Chrome with a local stand-in for Firebase |
| Firebase Auth / Firestore / Storage adapters, security rules, deployment, GitHub Actions | **Not yet run against a real Firebase project** |
| Real Gmail delivery | **Not yet run** |

Follow [docs/TESTING_CHECKLIST.md](docs/TESTING_CHECKLIST.md) on a new dev project before production.

## Layout
```
public/                 web app (index.html, css/, js/, vendor/ Firebase SDK)
functions/index.js      `api` callable and daily reminder job
functions/src/services  business rules
functions/src/adapters  Firestore, Storage, Auth, Gmail
functions/scripts       first Super Admin, restore backup
tests/                  automated tests and local preview
firebase.json, firestore.rules, storage.rules, .github/workflows/
docs/                   deployment, database, manuals, checklist
```

## Local test and preview (no Firebase needed)
```bash
cd functions && npm ci && npm test && cd ..
node tests/preview-server.js     # http://127.0.0.1:5055  admin@preview.test / local-preview-only
```
The preview keeps data in memory and is never deployed.

## Deploy
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). **Use new, empty Firebase projects.** This app's security rules
deny all browser access and would replace the rules of any project you deploy it into.

## Design decisions to confirm
1. **Scores**: achievement against target per plant and KPI, capped at 100, approved data only. Lower-is-better: target ÷ actual. Target zero: 100 if actual is zero, else 0. Yes/No: 100 or 0. Category = average of KPIs; overall = average of E, S, G. KPIs without a target are not scored.
2. **Correcting an approved record**: Super Admin reopens it with a reason; it goes Maker → Checker → Super Admin again. Super Admin never types over values. While reopened, it is excluded from approved totals.
3. **No double counting**: one plant cannot have overlapping periods for the same KPI. Ratios are recalculated from summed inputs, not averaged.
4. **Financial year** starts in April (changeable before the first assignment). "FY2026" = Apr 2026 to Mar 2027.
5. **Checker Approved** and **Submitted to Super Admin** are one status; both facts are in the approval history.
6. **Overdue** is a flag on top of the status, so the workflow stage is not lost.
7. **Assigned KPIs of a plant** = its assignments; "applicable plants" on a KPI limits where it can be assigned.

## Limits
- Dashboards read a whole reporting year per request. Comfortable for a few thousand assignments a year; beyond roughly 8,000, add pre-aggregated summaries and paging.
- Supporting files: 5 MB each, 5 per entry. Imports: 500 rows.
- Consumer Gmail limits daily sending (about 500 recipients; Workspace is higher). Bulk assignment sends one digest per person.
- Failed-login throttling is Firebase Authentication's own; failed attempts are not written to the audit trail (successful logins are).
- Audit records cannot be changed through the app. A Google Cloud project owner still can; export logs to a locked bucket if you need tamper-evidence.
- The starter KPI library's BRSR references are section/principle pointers. Verify them against SEBI's current BRSR format.
- `npm audit` reports advisories inside `exceljs` and `firebase-admin` dependencies. The flagged ZIP-extraction path in `exceljs` is not the one this app calls. Review before go-live.
