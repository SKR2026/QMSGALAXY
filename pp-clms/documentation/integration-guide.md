# Integration guide

## 1. Register
In CLMS: add the company, then register the application (ID, URL, first license). Check **Allowed origins** lists every address the app is served from.

## 2. Add the badge (one time)
**One line** (before `</body>`). The Application ID is enough:
```html
<script src="https://YOUR-CLMS.web.app/sdk/clms-sdk.js" data-app="task-planner"></script>
```
Optional: `data-slot`, `data-header`, `data-align`. CLMS returns the public settings only to the app's **Allowed origins**.

**Manual setup** (if you want the verification key fixed in the app's own code):
Copy the snippet from the application's **Integration** panel, and paste in the contents of `verify-key.json`:
```html
<script src="https://YOUR-CLMS.web.app/sdk/clms-sdk.js"></script>
<script>
  CLMS.init({
    apiBase: "https://YOUR-CLMS.web.app/api",
    applicationId: "qms-galaxy",
    companyId: "COMPANY_ID",
    publicKey: "pk_...",
    verifyKey: {"kty":"EC","crv":"P-256","x":"...","y":"..."}
  });
</script>
```
If the app has a Content-Security-Policy, allow the CLMS origin in `script-src` and `connect-src`. The app must be served over HTTPS.

**Placement.** The safest option is an empty slot in your header: `<div data-clms-badge-slot style="flex:1;text-align:right"></div>`. Without one, the badge measures the `<header>` for blank space. If nothing fits without moving or covering content, it stays hidden. Selectors and alignment can be set in CLMS or locally: `badge: { header: "#topbar", slot: "#license-slot", align: "right" }`.

Automatic placement cannot measure everything (for example text drawn on a canvas, or closed web components). Check each app's header at desktop, tablet and mobile widths, and use a slot if in doubt.

## Branding ("Powered by")
Upload the QMS Galaxy logo once in CLMS **Settings**. The same script then adds "Powered by" and the logo to each app's **login window**, **sidebar** and **lock screen**. No logo uploaded = the name "QMS Galaxy" as text.
- Login window: found when exactly one password box is visible.
- Sidebar: a tall left column matching `aside`, `.sidebar`, `#sidebar` or `[data-clms-sidebar]`.
- If an app is built differently, set `data-login` / `data-sidebar` (CSS selectors) on the script tag, or place `<div data-clms-brand-slot></div>` exactly where you want it (when any slot is on screen, only slots are used).
- `data-branding="off"` turns it off for that app. With manual setup use `branding: { login, sidebar }` or `branding: false`.
- An app with a Content-Security-Policy needs `img-src data:` to show the logo image; otherwise the name is shown as text.

## 3. Behaviour
- Validates on load, hourly, and when the browser comes back online.
- Responses are signed and valid 24 h. During an outage the cached one is used for a further 72 h, then the badge hides. An outage never creates a new lock.
- `CLMS.init` returns `{ ready, refresh, getStatus, destroy }`; the page also gets a `clms:status` event.
- In read-only mode, mark controls that must keep working with `data-clms-allow`.

## 4. Enforce on the server
**Browser restrictions can be bypassed by anyone with developer tools.** For Restricted, Read-only or Full Lock to hold, the app's own backend must check too. Create a server secret in CLMS, store it in that app's Secret Manager, and copy `sdk/clms-server.cjs` into its functions:
```js
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore } = require('firebase-admin/firestore');
const { checkLicense } = require('./clms-server.cjs');
const SECRET = defineSecret('CLMS_SECRET');

exports.syncLicense = onSchedule({ schedule: 'every 60 minutes', secrets: [SECRET] }, async () => {
  const p = await checkLicense({ apiBase: 'https://YOUR-CLMS.web.app/api', applicationId: 'qms-galaxy',
    companyId: 'COMPANY_ID', secret: SECRET.value(), verifyKey: require('./verify-key.json') });
  await getFirestore().doc('clms/license').set({ policy: p.policy, status: p.status, at: p.lastValidatedAt });
});
```
If CLMS is unreachable the call throws and the last document stays. In that app's Firestore rules (test in the emulator first):
```
function clmsAllows(blocked) {
  return !exists(/databases/$(database)/documents/clms/license)
    || !(get(/databases/$(database)/documents/clms/license).data.policy in blocked);
}
// read:  add  && clmsAllows(['restricted', 'full_lock'])
// write: add  && clmsAllows(['restricted', 'read_only', 'full_lock'])
match /clms/{doc} { allow write: if false; }
```
A broader `allow` elsewhere in the rules still grants access, so the condition must be on every rule that matters. Cloud Functions and Storage need their own checks.

## API
`POST /api/v1/validate` with `{ applicationId, companyId, publicKey, nonce? }` from a browser on an allowed origin, or `Authorization: Bearer sk_...` without `publicKey` from a server. Returns status, expiry date, remaining days, license type, policy, badge configuration, `lastValidatedAt` and a signed `token`. Trust only the verified token.
