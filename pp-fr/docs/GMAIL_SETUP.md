# Gmail API setup (automatic reminders)

Reminders are sent by Cloud Functions through the **Gmail API** (`users.messages.send`) as one dedicated sender account, e.g. `frm.alerts@yourcompany.com`.
**Credentials exist only in Firebase Secret Manager.** They are never in the front end, in GitHub or in Firestore.

| Item | Where it lives |
|---|---|
| OAuth client ID / client secret | Secret Manager: `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` |
| Refresh token of the sender account | Secret Manager: `GMAIL_REFRESH_TOKEN` |
| Sender address, display name, CC, reminder timing | Firestore `application_settings` (not secret) – edited in *Master Settings → Email Configuration* |

## Steps
1. **Sender account** – create / choose the Google (Workspace or Gmail) account that will send the mails. Sending limits: about 500 recipients/day for a free `@gmail.com` account, about 2,000/day for Google Workspace. The app groups reminders into one digest e-mail per recipient per day to stay far below this.
2. In Google Cloud Console (same or any project) → **APIs & Services → Library** → enable **Gmail API**.
3. **OAuth consent screen**: user type *Internal* (Workspace) or *External*; add the sender as a test user; scope `.../auth/gmail.send`. For External apps publish to *Production* so the refresh token does not expire after 7 days.
4. **Credentials → Create credentials → OAuth client ID → Web application**, authorised redirect URI `http://127.0.0.1:53682/oauth2callback`. Copy the client ID and secret.
5. Get the refresh token (run on your own computer; values stay in your terminal):
   ```bash
   cd functions && npm ci
   GMAIL_CLIENT_ID='...' GMAIL_CLIENT_SECRET='...' npm run gmail-token
   ```
   Open the printed link, sign in **as the sender account**, approve. The refresh token is printed once.
6. Store the three values (the CLI prompts for the value; nothing is written to disk):
   ```bash
   firebase functions:secrets:set GMAIL_CLIENT_ID     --project <PROJECT_ID>
   firebase functions:secrets:set GMAIL_CLIENT_SECRET --project <PROJECT_ID>
   firebase functions:secrets:set GMAIL_REFRESH_TOKEN --project <PROJECT_ID>
   firebase deploy --only functions --project <PROJECT_ID>
   ```
7. In the app: **Master Settings → Email Configuration** → set *Sender Gmail account* (must equal the account from step 5) and *Application URL*, save, press **Send test e-mail**, then **Run reminders now**.

## Alternative: Google Workspace domain-wide delegation
If your Workspace admin prefers not to use a refresh token, replace the OAuth2 client in `functions/src/mail.js` with a service account that has domain-wide delegation for the `gmail.send` scope and impersonates the sender. The key must then also live only in Secret Manager. (Not enabled by default.)

## Rotating / revoking
Set a new secret version (`firebase functions:secrets:set ...`) and redeploy functions. To revoke, remove the app at https://myaccount.google.com/permissions for the sender account.

## Troubleshooting
* *Email Log* shows `pending-config` → secrets or sender address missing; fixed automatically on the next 30-minute retry once configured.
* `invalid_grant` → refresh token revoked/expired (consent screen in *Testing* mode expires tokens after 7 days) – repeat step 5–6.
* Messages from a different address are rewritten by Gmail to the authorised account – keep both identical.
