# CLMS – Centralized Licensing Management System

One place to license many applications for many companies. Applications stay in their own Firebase projects and talk to CLMS over HTTPS.

## Layout
| Folder | Contents |
|---|---|
| `frontend/` | Super Admin / Company Admin / Application Admin panel |
| `functions/` | All server logic: admin API, validation API, scheduled email |
| `sdk/` | Browser SDK and Node helper for application backends |
| `shared-components/` | The header badge |
| `firestore/` | Security rules (deny all direct access) |
| `hosting/` | Build output |
| `backend/` | One-time setup scripts |
| `documentation/` | Deployment, integration, migration, security, acceptance |
| `tests/` | Backend and browser tests |

## Run
```bash
npm install && npm install --prefix functions
npm test                 # backend rules, roles, licensing, notifications
npm run test:browser     # needs: pip install playwright && python -m playwright install chromium
```
Local Firebase emulators (needs Java 21 and firebase-tools):
```bash
node backend/scripts/generate-signing-key.mjs
node -e "const fs=require('fs');fs.writeFileSync('functions/.secret.local','CLMS_SIGNING_KEY=\"'+fs.readFileSync('signing-key.pem','utf8').replace(/\n/g,'\\\\n')+'\"\nSMTP_PASSWORD=unused\n')"
npm run emulators        # panel at http://127.0.0.1:5000
# in a second terminal, create the local admin, then use "Forgot password" (the link prints in the emulator log)
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node backend/scripts/create-super-admin.mjs demo-clms you@example.com
```
Deploying: see `documentation/deployment.md`.

## Data model
`companies`, `applications` (document id = Application ID), `licenses`, `license_history`, `app_integrations` (keys), `notification_logs`, `users` (role and scope), `audit_logs`, `system_settings` (global, including notification intervals). Roles are fixed in code, and per-application notification settings live on the application, so there are no `roles` or `notification_settings` collections. Adding a company or application only adds documents.

## Licensing rules
- The expiry date is the last valid day, in the company's timezone (default Asia/Kolkata).
- Status is calculated on the server from dates each time; it is never stored or accepted from a browser.
- Deactivating a company or application shows its licenses as Suspended.
- Expiry policies apply only when an application's migration stage is **Live**.
