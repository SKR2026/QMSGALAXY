# Deployment

## One-time setup (do for `dev`, then `prod`, as two separate Firebase projects)
1. Create the project and switch it to the **Blaze** plan (required for Cloud Functions and schedules).
2. Create Firestore in `asia-south1`. In Authentication enable **Email/Password**.
3. Register a Web app in Project settings (this makes `/__/firebase/init.json` available).
4. Put the project IDs in `.firebaserc`.
5. Keys and secrets:
   ```bash
   node backend/scripts/generate-signing-key.mjs
   firebase functions:secrets:set CLMS_SIGNING_KEY --data-file signing-key.pem --project <id>
   firebase functions:secrets:set SMTP_PASSWORD --project <id>   # Gmail: an App Password
   ```
   Keep `verify-key.json` (public). Delete `signing-key.pem`. Use separate folders for dev and prod keys.
6. Copy `functions/.env.example` to `functions/.env.<id>` and edit.
7. First deploy and first admin:
   ```bash
   npm run build
   firebase deploy --project <id>
   node backend/scripts/create-super-admin.mjs <id> you@yourcompany.com
   ```
   Then open the hosting URL and use **Forgot password**.

## GitHub
1. Create the repository `CLMS`, push `main` and `develop`, and protect `main`.
2. Create environments `development` and `production` (add a required reviewer to production).
3. In each environment set variables: `FIREBASE_PROJECT_ID`, `WIF_PROVIDER`, `DEPLOY_SERVICE_ACCOUNT`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_FROM`.
4. Set up [Workload Identity Federation](https://github.com/google-github-actions/auth) so no service-account key is stored in GitHub. The deploy account needs permission to deploy Hosting, Functions, Firestore rules and Cloud Scheduler jobs, and to use the secrets.

`develop` deploys to dev, `main` to production.

## Backup
```bash
gcloud firestore databases update --database='(default)' --enable-pitr --project <id>
gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=14d --project <id>
```
Restore goes into a **new** database; verify it before switching. Rehearse once in dev.

## Rollback
- Tag each production release (`git tag v1.0.0`).
- To roll back, run the workflow manually (Actions > Test and deploy > Run workflow) on the previous tag.
- Hosting alone can be rolled back from the Firebase console's release history.
- Data is not rolled back by a code rollback; use the backups above.
