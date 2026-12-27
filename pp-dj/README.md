# DOJO 2.0 – Multi-Plant Employee Training & Manpower Development System

Web application for new-joiner and existing-employee training, skill/competency management, assessment & certification,
training-effectiveness monitoring, defect-based learning and manpower planning across many plants, with centralised
corporate monitoring and independent plant administration.

**Stack:** HTML5 / CSS3 / vanilla ES modules · Bootstrap 5 · Chart.js · Firebase Authentication · Cloud Firestore ·
Firebase Storage · Firebase Hosting · Cloud Functions (Node 20) + Gmail · SheetJS (Excel) · jsPDF (PDF).
There is **no build step** – `public/` is deployed as-is.

---

## 1. What is where

```
public/
  index.html                                 the whole app: sign-in view + app shell in ONE page (login.html / dashboard.html only forward old bookmarks to ./)
  css/style.css                              dark-blue / light-blue / white / grey theme
  js/
    firebase-config.js                       ← put your Firebase web config here
    fb.js  state.js  data.js  ui.js          SDK init · state & permission matrix · data layer · UI kit
    crud.js  calc.js  exporter.js  certpdf.js  brand.js   (brand.js = logo upload/resize + login/sidebar logo)
    lib/assign.js                            assign wizard, progress / result / completion actions
    modules/*.js                             one file per menu item (20 modules – incl. dignity.js)
functions/
  index.js                                   Cloud Functions (trusted backend)
  logic.js                                   pure business rules (unit-tested)
  scripts/bootstrap-super-admin.js           one-time first-admin script
firestore.rules  storage.rules  firestore.indexes.json  firebase.json  .firebaserc
.github/workflows/deploy.yml                 GitHub → Firebase deployment
tests/  functions/test/                      unit tests + Firestore rules tests
```

**Branding & account features:** *Master Settings → Branding* uploads the company logo (shown on the login window and above the sidebar; stored in the public-read `systemSettings/branding` doc). The sidebar collapses to an icon rail; the power button in the header signs out; every user can change their own password (key button in the header).

**Which build is live?** The version line is shown on the sign-in card and at the bottom of the sidebar (`js/version.js`). `.htaccess` makes Apache hosts revalidate HTML/JS/CSS so new releases appear without clearing the cache; on Firebase Hosting the same is set in `firebase.json`.

**Fixed address:** the app runs entirely from `index.html`; sign-in, menu and tab clicks never change the address bar (no `login.html`, no `#/page`). The current page is kept in memory and in the browser tab's session, so a refresh stays on the same page; browser Back leaves the app. Host the folder at any path (e.g. `/pp-dj/`) – the server only needs to serve `index.html` for that folder.

**Bulk upload & export:** every list page has *Excel* and *PDF* export buttons (they export what the filters/search currently show). *Bulk upload* (with a downloadable Excel template, a preview of valid/rejected rows and per-row reasons) is available for: Employees, Users (creates logins; passwords can be auto-generated and downloaded once), Plants, Departments, Sections, Designations, Employee/Skill categories, Training frequencies, Training categories, Training modules, Skills, and the **Question bank** (inside *Edit questions*, including translation columns such as `Question [hi]`; loaded questions are reviewed in the editor before saving). The skill-matrix grid and the training calendar also export to Excel and PDF. PDF exports are English-only (built-in PDF fonts lack Indic glyphs); Excel keeps all languages.

**Languages:** English, हिन्दी, ગુજરાતી, मराठी, தமிழ், తెలుగు, ಕನ್ನಡ. The language picker is in the header and on the login page (choice is remembered per browser). Menus, buttons, the employee portal and the exam screens are translated from `js/i18n/<code>.js` (English text → translation; anything missing falls back to English, and data such as module names stays as entered). **Exams:** in *Competency Assessment → Assessments & Question Bank → Edit questions* pick an *Editing language* and type the question and options in that language (marks and the correct answer stay on the English master, so grading is unchanged). Employees then see an *Exam language* selector at the start of the exam. To add a language: add `js/i18n/<code>.js` and one entry in `LANGS` in `js/i18n.js`. Certificate PDFs stay in English (the built-in PDF fonts have no Indic glyphs).

## 2. One-time setup

1. **Firebase project** – create it at <https://console.firebase.google.com>, upgrade to the **Blaze** plan (required by Cloud Functions / scheduled jobs; usage for a few plants stays within a few dollars per month).
2. Enable **Authentication → Email/Password**, **Firestore** (location `asia-south1` recommended), **Storage**, **Hosting**.
3. Project settings → *Your apps* → add a **Web app**, copy the config into `public/js/firebase-config.js`. Put the project id into `.firebaserc`.
4. Install tools and function dependencies:
   ```bash
   npm install -g firebase-tools && firebase login
   cd functions && npm install && cd ..
   ```
5. **Gmail notifications** – use a dedicated Gmail / Google Workspace account with 2-step verification and create an *App password* (16 letters). After deploying, sign in as Super Admin → **Notifications → E-mail (Gmail) setup**, enter the address and the 16-character app password, save, and press *Send test e-mail to me*. The password is stored in the server-only `mailConfig/gmail` document (no client can read or write it, see `firestore.rules`) and is never shown again; leave the field blank later to keep it. No CLI secrets are needed any more.
   (Gmail limits sending to ~500 mails/day for consumer accounts, ~2,000 for Workspace. The scheduled job sends **digests**, not one mail per item, to stay well within that.)
6. **Deploy**
   ```bash
   firebase deploy          # hosting + rules + indexes + functions
   ```
7. **Create the first Super Admin** (service-account key from Project settings → Service accounts):
   ```bash
   cd functions
   export GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccountKey.json
   node scripts/bootstrap-super-admin.js admin@company.com "Your Name" 'StrongPassw0rd!' "Plant 1" P1
   ```
   Never commit the key (`.gitignore` already excludes `serviceAccountKey*.json`).
8. Open the site root (e.g. `https://your-domain/pp-dj/`) and sign in → **Master Settings → Defaults → Load defaults** (adds the standard categories, the four new-joiner stages with their topics as modules, employee/skill categories). Then add departments, sections, designations and further plants. Nothing is hard-coded.

### Recommended first-day sequence
Plants → Departments → Sections → Designations → *(Defaults)* → create **Plant Admin** users (User Management) → Plant Admin uploads employees (Employee Management → Template → Bulk upload) → new-joiner training is generated automatically → define skills → create trainers / employee logins (role *Employee* + employee code).

## 3. GitHub → Firebase deployment

1. Push this folder to a GitHub repository.
2. Repo → Settings → Secrets: `FIREBASE_PROJECT_ID` and `FIREBASE_SERVICE_ACCOUNT` (JSON of a service account with *Firebase Admin* + *Cloud Functions Admin* + *Service Account User*).
3. Every push to `main` runs `.github/workflows/deploy.yml`. Deployments change **code, rules and indexes only** – they never write to or overwrite Firestore documents. The only data seeding in the system is the *idempotent* "Load defaults" button, which adds missing defaults and never overwrites existing records.

## 4. Roles & security model

| Role | Scope |
|---|---|
| Super Admin | All plants (header plant selector: *All Plants* = consolidated), masters, users, notification settings, transfers, audit |
| Plant Admin | Own plant only: employees, plans, assignments, assessments, skills, manpower inputs, reports, plant users |
| Department Head | Own plant: proposes training, approves competencies / certificates, effectiveness remarks |
| Trainer | Own plant: attendance, assessments, competency entries (pending approval), effectiveness |
| Employee | Own record only: assigned training, online MCQ, history, certificates, skill matrix, library |

Security is enforced **server-side**, never by hiding menus:

* `firestore.rules` – every plant-specific document carries `plantId`; non-super users can only read/write documents whose `plantId` equals their own (queries must filter by it, so cross-plant or unfiltered queries are rejected). Employees can only read documents with their own `employeeId`. Deactivated users and users of deactivated plants are blocked immediately.
* **Client cannot** write: users, assessment results, certificates (creation), notifications, or set an assignment to *Completed*. Those go through Cloud Functions with the Admin SDK: `manageUser`, `submitAssessment` (answer keys live in `assessmentKeys`, readable by staff only), `recordAssessment`, `completeAssignments`, `transferEmployee`, `generateNewJoinerTraining`.
* `activityLogs` (audit trail) is append-only. Client writes are logged by the data layer; function operations are logged by the functions.
* `storage.rules` – files under `plants/{plantId}/…`, same plant isolation, 200 MB limit.

## 5. Business rules as implemented

* **New joiners** – on employee creation (single or Excel upload) a Cloud Function creates one assignment per applicable module (`stage` S1–S4, due = joining date + module's *due-after-days*), idempotently (`{employeeId}__{moduleId}`). Window, pass marks, durations and applicability are all editable in Master Settings.
* **Completion** is derived only from assignments with status *Completed*. Modules with *Assessment required* can only complete through a passing result; the server enforces it.
* **Failed assessment** → *Reassessment Required*; after *max attempts* → *Failed* (escalation e-mail). Attempts are counted transactionally.
* **Refresher training** – daily job creates a refresher assignment `frequencyDays` after the last completion (14 days lead time) if none is open.
* **Transfer** – Super Admin only; the employee record and all of their historical records are re-stamped to the new plant (`transferredFrom` is kept, plus `transferHistory` on the employee). Nothing is deleted.
* **Certificates** – created *Pending Approval* when a module with *Issue certificate* completes; Plant Admin / Department Head approves → number issued → PDF download.
* **Operator** = employee whose category contains the keyword in *Master Settings → System Rules* (default "operator").
* **Manpower** data (requirement, buffer, volume, absenteeism, attrition) is entered under *Manpower Planning* (with helpers that pull availability and attrition from the employee master) – it is not guessed from training records.

**Skill levels:** the competency scale is fixed at four levels – 1 Bronze, 2 Silver, 3 Gold, 4 Diamond (names and colours editable in Master → Competency scale); “Not assessed” means no approved record yet. Manpower operator levels L1–L4 map to Bronze–Diamond. Bulk upload accepts the level name or 1–4 in the *Skill Level* column.

## 6. Dashboards (modelled on the DOJO 2.0 Guidance Manual pages 15, 30, 31 and 32)

Four live dashboards built from Firestore `onSnapshot` listeners – charts update when records change; there are no sample values. Filters: plant (the plant pills under the top bar), **financial year** (April–March; change the start month under Master → System rules) and month. KPI cards and most charts drill down to the underlying records; each tab exports to Excel and PDF.
KPI definitions: *Trained* = distinct employees with a completed assignment in the period; *Completion %* = completed ÷ (assignments due in period, excluding cancelled); *Pending / Overdue* = open assignments due in the period (overdue = due date before today).

**DOJO Effectiveness Scorecard (manual p.15):** operators joined vs trained (FY totals) · training plan vs actual · absenteeism and attrition (previous-FY averages + 12 months + current-FY average) · customer-defect and internal-rejection trends with the man-related line (rejection shown as % of production volume when volume is recorded) · **defect mapping with man** top 5 (name, area, monthly average, total till date; toggle customer defect / internal rejection) · learning identified vs implemented with Total · defect-learning examples for last month with the defect photograph. *Man-related* comes from the “Man-related defect” tick-box in the Defect Learning register; mapping uses the employee codes entered there.

**Manpower Planning (manual p.30–32)** has three views:
* *Monitoring dashboard* – total stations, operators/buffer required vs available, availability gauges (overall, buffer, and each skill level Bronze–Diamond), permanent : temporary ratio, volume growth per FY, availability and buffer trends (FY comparison and monthly), attrition and absenteeism overlaid for three FYs, auto-generated insights, actions planned for shortage. Super Admin picks *All plants* or a single plant with the plant pills under the top bar.
* *Workforce analytics* – attendance rate (overall / permanent / contractual), employee ratio, area-wise employee ratio, skill matrix required vs actual, buffer manpower and buffer skill matrix.
* *Forecasting & hiring alert* – 6-month projection of attrition, absenteeism and buffer requirement, customer volume (planned volume entered for upcoming months, else trend) and a month-by-month **new-manpower hiring alert**.

*Forecast method (deliberately simple and explainable):* least-squares trend over the last 12 months of recorded data; months without records are skipped and at least 3 recorded months are needed. *Hiring alert* = operators-per-unit (latest month that has both requirement and volume) × projected volume + extra operators for customer new models + buffer ratio, compared with the workforce left after projected attrition; recruitment start = first shortfall month minus the lead time set in System rules.

**Employee Skill Card:** *Skill Matrix → Employee Skill Card* (staff), the card icon in the employee master, and *My Training → My skill card* (employee). One page per employee: identity, competency index, required vs actual level for every mapped skill (Harvey balls), last assessed / assessor / next re-assessment due, training completed and pending, issued certificates, sign-off boxes. Print or download PDF. Only *approved* competency records count.

## 7. Testing

```bash
npm install            # dev dependencies (root)
npm test               # calc.js + server logic unit tests + demo backend test + import/export cross-check
npm run test:nav      # address never changes, login ↔ app switching
npm run test:bulk     # bulk-upload parsers + shared list-page buttons
npm run test:smoke     # runs the real dashboard + skill-card modules in jsdom with synthetic data (41 checks)
npm run test:tabs      # NEW: every page / sub-tab / role on seeded demo data + add→edit→delete through the real forms + demo add/delete (≈3 min)
npm run test:rules     # 40 Firestore security-rule tests against the emulator (needs Java 11+)
```
Acceptance checklist (manual, on your project): two plants + two Plant Admins (cross-plant access fails) · bulk upload with a duplicate code · new-joiner generation · assign → attendance → complete · online MCQ pass/fail/reassess · skill matrix gap → generate training · plant filter and month/year filters on every dashboard · Excel/PDF exports · deactivate a user (instant lockout) · test e-mail from *Notifications → Send test* · deploy a second time and confirm data is intact.

## 8. Known limits (read before going live)

* **Scale:** dashboards and reports load the plant's documents into the browser. This is fine for tens of thousands of records; for very large histories add pre-aggregated summary documents maintained by functions.
* **Department-level restriction** for Department Heads is applied in the UI; Firestore rules scope them to their plant (and allow department-scoped competency/review actions at plant level).
* **Employee login** requires an employee record first, then *User Management → Add user → role Employee + employee code*.
* The Gmail app-password approach is simple but personal-account based; for high volume use a Workspace account or switch `deliverNotification` to a transactional e-mail provider.
* **Not included from the reference pages:** the employee-level punch-time / late-coming analytics on page 32 need biometric or attendance-machine data, which this system does not collect. Attendance rates come from the absenteeism records you enter.
* **Forecasts** are trend projections, not a statistical model – treat them as an early-warning, not a plan of record.
* Required composite indexes are in `firestore.indexes.json`; if the console reports another missing index it provides a one-click link.


## Question-bank translation (exams only)
The app UI stays in English. For local employees, questions can carry translations (Hindi, Gujarati, Marathi, Tamil, Telugu, Kannada): use the *Editing language* box in the question editor, or add columns like `Question [hi]`, `Option 2 [gu]` to the bulk-upload Excel. Employees pick the exam language inside the exam window; the exam labels there are translated too (please have a native speaker review them).

Bulk upload: Competency Assessment → Assessments & Question Bank → **Question bank upload** (choose assessment, Template, upload, add/replace; saved immediately).

## Plant / Year / Month pills
A pill bar under the top bar replaces the plant drop-down. Super Admin sees *All Plants* plus one pill per plant; other roles see their own plant. On dated pages (Planning, Existing Employee Training, Competency Assessment, Effectiveness, Defect Learning) the Year and Month pills filter the rows. Dashboard, Reports and Calendar keep their own period controls.

## Automatic exam translation (v2.10.0)
Type questions in **English only**. During a QR / link exam (and in My Training) the trainee picks हिन्दी, ગુજરાતી, मराठी, தமிழ், తెలుగు or ಕನ್ನಡ at the top of the exam; `examTranslate` translates the questions with Google Cloud Translation and caches them (`examTranslations`, server-only). Answers are option numbers, so marks, results and certificates are exactly as for an English attempt. A translation typed in the question editor replaces the automatic one.

**One-time setup**
1. Google Cloud console → select the Firebase project → *APIs & Services* → enable **Cloud Translation API** (billing must be on; it is on the Blaze plan).
2. Deploy the functions (`firebase deploy --only functions`, or push to `main`), then publish the website files.
3. If the exam shows "Translation is not available", open the `examTranslate` log. For a permission error, give the functions' service account the **Cloud Translation API User** role (IAM).

## Exam QR code
Competency Assessment → Assessments & Question Bank → QR icon on an MCQ assessment: shows the QR, copy link, print poster, download PNG. A worker scans it, signs in, and the exam opens directly (only if it is pending for them). The link is `https://<your-site>/pp-dj/?exam=<assessmentId>`; the address bar is cleaned right after it is read. `npm run test:period` covers this.

## Exam without sign-in, exam settings, Top Management
- **Exam by QR**: employees scan the QR (Assessments → QR icon), type only their *employee code*; name, department, designation and plant come from the employee register. The exam works through Cloud Functions (`examLookup`, `examStart`, `examSubmit`) – the answer key never leaves the server and the timer is checked on the server.
- **Exam settings** (Assessments → edit): time limit, opens-at / closes-at (Indian time), show result, show answers after submit, allow certificate download, allow QR/link exam. Signed-in employees (My Training → Take assessment) use the same screens and settings.
- **Top Management** tab on the login window: summary KPIs by plant / year / month with no sign-in and no personal data (`topMgmt` function).
- **Switches**: Master Settings → Branding → *Public access* turns the no-sign-in exam and the Top Management tab on/off.
- **Top Management tab (login window)** shows the *same dashboard as the Super Admin* – Corporate Overview, Training Status, DOJO Effectiveness Scorecard and Manpower Planning, with plant pills, FY/month filters and Excel/PDF export. It is drawn from one snapshot (`topMgmtDashboard` function, refreshed every 5 minutes) in which employee names and codes are replaced, contact/photo/audit fields are removed and the row-level drill-down lists are off. Test: `npm run test:topmgmt`.
- **Delete user**: User Management → trash icon (Super Admin only; the employee record and history are kept).
- After updating `functions/` and `firestore.rules`, deploy them (`firebase deploy --only functions,firestore --project skr-dj`).

## Certificate design
`js/certpdf.js` draws the PDF: blue header band with your company logo (Master Settings → Branding), details grid, score / pass-mark / result band, seal, signature lines and a **verification QR**. Scanning the QR opens the app's public "Certificate verification" page (`?verify=<certificate id>` → `certVerify` function) which shows whether the certificate is genuine or still pending approval.

## Attendance → absenteeism (v2.6)
Manpower Planning → Absenteeism tab:
- **Upload attendance** – Excel/CSV, one row per employee per day (`Plant` (Super Admin only), `Employee Code`, `Date`, `Status`). Status: P, A, L/CL/SL/EL (absent), HD (0.5 absent), WO/H (ignored). Rows go to `attendanceDaily`; the month's `absenteeismRecords` row is recalculated (headcount, working days, absent man-days, permanent/contract split). Re-uploading a day replaces it.
- **Attendance API** – per-plant key, Super Admin only (shown once, SHA-256 hash stored in `attendanceKeys`). `POST https://asia-south1-skr-dj.cloudfunctions.net/attendanceApi` with header `x-api-key` and JSON `{records:[{employeeCode,date,status}]}` (max 5000). Functions: `attendanceUpload`, `attendanceKey`, `attendanceApi`. Deploy: `--only functions,firestore`.

## Dignity Skill Matrix (v2.7)
Menu **Dignity Skill Matrix** (Super Admin, Plant Admin, Department Head, Trainer). It sits beside the existing *Skill Matrix* / *Competency Assessment* pages and uses its own collections, so nothing existing is changed: `workstations`, `theoryTopics`, `wsAssessments`, `theoryAssessments`, `msPlans` and the settings document `systemSettings/skillrules`. **Deploy `firestore.rules` after updating** (new rules for these five collections).

**Set-up order:** Workstations (department, optional section, criticality Bronze/Silver/Gold/Diamond, ★ critical, optional machine tonnage – each machine, e.g. 100T and 2000T, is its own workstation) → Theory topics (blank department / section = applies to all) → assessments → *Rules* (Super Admin).

**Scoring** (`js/lib/dignity.js`, tests in `tests/dignity.test.mjs`):
* An employee is measured against **every active workstation and topic of his department / section**; not yet assessed counts as 0.
* Practical % = Σ workstation scores ÷ (number of workstations × 100) · Theory % likewise · **Dignity score = (practical % + theory %) ÷ 2**.
* **Latest / All** switch on each screen: *Latest* = most recent assessment of the financial year, *All* = average of all assessments of the year. Financial year follows Master → System rules (default April–March).
* Symbols (four circles) come from score bands (default <50 under training, 50 under supervision, 75 independently, 92.5 can train others). **Rating A / B / C / D** from the dignity score (default 90 / 75 / 60). Pass marks: practical 92.5 %, theory 75 %; with the *pass gate* on, one assessed item below its pass mark limits the rating to C. Re-qualification is flagged after 6 months. All of these are editable in the *Rules* tab.

**Tabs:** Employee Skill Matrix (competence record, print / Excel / PDF) · Multi-Skill Matrix (employees × workstations, plan / actual / compliance “O”, month-wise workstation plan – click a circle to record a score, click a month to plan) · Skill Card (print one or the whole selection) · Monthly Observation (employees × Jan–Dec per workstation) · Theory Scores (enter one topic for a whole section) · Assessment Records (list / edit / delete / **bulk upload** of practical and theory scores) · Workstations and Theory Topics (with bulk upload) · Rules.
Run the tests with `npm run test:dignity` (its unit-test part is also run by `npm test`).

## Exam language per operator (v2.7.1)
The exam language is chosen by the **operator**, not by an administrator. *Editing language* in the question editor only decides which translation the admin is typing; it changes nothing for anyone taking the exam. During an exam the operator picks his language from the drop-down at the top (it appears once at least one question has a translation) and the choice is remembered **per employee code** on that device, so on a shared tablet the next operator starts in English again and each person keeps his own language (e.g. Tamil for one, Hindi for another at the same plant). Translations must still be entered once per question (editor or Excel columns such as `Question [ta]`).

## Employee workstation mapping (v2.7.2)
Employee form now has a **Workstation (primary)** dropdown, filled from the Workstations master (Dignity Skill Matrix → Workstations) and filtered by the employee's department / section. Stored as `workstationId` on the employee; shown on the Employee Skill Matrix. Scoring is unchanged (all workstations of the section still count). The form is laid out four fields per row so it fits without scrolling.

## Learning-material viewer (PDF) – one-time storage setup
The in-app PDF reader fetches files from Firebase Storage, so the bucket must allow it:
`gsutil cors set cors.json gs://<your-bucket>` (cors.json is in the project root).

## Assignment e-mails not arriving?
1. Deploy the Cloud Functions (`firebase deploy --only functions`).
2. Super Admin → Notifications → Gmail setup, then send the test e-mail.
3. The employee needs an e-mail on the Employees record (or a linked login with an e-mail).
4. Notifications → log: Queued/Sent/Failed/Skipped shows what happened and why.

## v2.7.13 – Training Need Identification, external feedback (24 h), effectiveness (90 days)
- **Training Need Identification** (menu): Dept Head picks a topic → department employees open for selection, or picks an employee → topics open. Plant Admin turns identified needs into a training plan.
- **Training Effectiveness → External training feedback**: must be submitted within 24 h of the training end time; late submissions are flagged. Submitting creates the effectiveness sheet.
- **Training Effectiveness → Effectiveness sheets**: due 90 days after training; trainee → HOD rating (8 questions, avg < 2.0 = inadequate, re-training decision) → MR review. Print layouts follow the templates.
- Employees: **My Training → Feedback & effectiveness**.
- Deploy: `js` folder + `firebase deploy --only firestore:rules` (new collections trainingNeeds, externalFeedback, effectivenessSheets).

- v2.7.14: daily reminders (e-mail) for pending external feedback (24 h) and effectiveness sheets (90 days). Deploy: `firebase deploy --only functions`. Configure under Notifications.

- v2.7.15: attendance + feedback (rating 1-4) by QR scan (TRG-F-04). Planning → Attendance → "QR for trainees"; print the TRG-F-04 sheet. Deploy js + `firebase deploy --only functions`. Switch off with systemSettings/public.attendance=false.

## v2.8.0 – Demo data (Super Admin)

*Master Settings → Demo data* lets the Super Admin fill the system with sample records so every tab can be tried out, and remove them again.

* **Add / refresh demo data** creates two demo plants (**Demo Plant – Pune** `demo_p1`, **Demo Plant – Chennai** `demo_p2`) with ~2,000 linked records each time: departments, sections, designations, training categories / modules (new-joiner stages S1–S4 + existing topics), 52 employees (6 new joiners and 2 leavers per plant), 15 months of training plans and attendance, assignments in every status (pending, overdue, in progress, assessment pending, reassessment, failed, completed), online MCQ assessments with answer keys and results, certificates (issued / pending approval), skills and competency records, Dignity workstations / theory topics / observations / multi-skill plans, training needs, effectiveness reviews / sheets and external feedback, library materials, defect learning (customer + internal) and manpower inputs (volume, requirement vs availability, absenteeism, attrition, next-quarter planned volume). Dates are relative to today, so the data always looks current. Pressing the button again restores the demo records to their original values (no duplicates).
* **Delete all demo data** removes every record carrying the demo tag **and** anything you created inside the two demo plants. Real plants, employees, users and the audit trail of real plants are never touched.
* Safe by design: demo records are written by the server (`seedDemoData` / `clearDemoData` / `demoDataStatus` in `functions/index.js`, generator in `functions/demo.js`), only a Super Admin can call them, **no e-mail is ever sent for a demo plant** (guard in `notify()`, the employee / assignment triggers and the daily job), and **no login accounts are created or deleted**. To try other roles, create a login in *User Management* for a demo plant (e.g. Employee role + code `DP1010`); deleting demo data does not remove such logins (the panel tells you how many exist).
* Employee Category lists come from *Master Settings → Defaults → Load defaults*; load the defaults once if you want to add employees by hand.
* After pulling this release run `firebase deploy --only functions` (new callables) and upload the front-end files.

**Tests for this release:** `npm run test:tabs` seeds the demo data into an in-memory Firestore and, for every role (Super Admin, Plant Admin, Dept Head, Trainer, Employee), opens every menu page and sub-tab, uses search / filters / Excel / PDF, adds → edits → deletes a record through the real forms (Super Admin and Plant Admin), clicks every button once and finally checks that *Delete demo data* leaves real records untouched. `node functions/test/demo.test.js` runs the real `functions/index.js` against an in-memory database (role protection, isolation of real data, no e-mail for demo plants, idempotent seeding, clean removal).

## v2.11.0
- **Training Request** (open house programs): Department Head raises it for employees of his department → Super Admin approves / rejects → Plant Admin plans it (creates an External training plan and assigns the employees). New collection `trainingRequests`.
- **Training Need Identification → Bulk upload** (Excel template; one row per employee and topic).
- External training feedback tab now comes first; form codes F-09 / F-21 removed.
- Feedback form: further training is due within one month; actual date can be recorded, with Due / Overdue / Done status.
- Certificate: Polyplastics Group seal; verification QR at 60 % size.
- Dropdowns sorted alphabetically (`js/sortselects.js`); months, years, priority and competency levels keep their natural order.
- Deploy: website files **and** `firebase deploy --only firestore:rules,functions`.

## v2.12.0
- **Role access** – Trainer: no Employee Management, Certification, Training Need Identification or Reports. Department Head: no New Joiner / Existing Employee Training, Competency Assessment, DOJO Library or Manpower; Dignity Skill Matrix is view-only; sees only his own department. Grading / completing trainings is Super Admin, Plant Admin and Trainer only.
- **Certificate** – restyled to the approved layout (Bebas Neue, IBM Plex); company name and signatories are set in Master Settings → Branding.
- Deploy: website files **and** `firebase deploy --only firestore:rules,functions`.

## v2.13.0
- **Master Settings → Start afresh** (Super Admin): delete test data in all plants – *Records only* or *Everything*, optionally also the logins. Excel backup button; needs the word DELETE. Super Admin logins and system settings are kept.
- **Demo data**: *Add / refresh* now rebuilds the demo records cleanly and adds notification log, audit trail, a planned training request, further-training dates, readable library files, and a certificate for every active demo employee.
- Deploy: website files **and** `firebase deploy --only firestore:rules,functions`.

## v2.14.0
- **DOJO Learning Library** – Trainer and Employee: view only. Plant Admin: add, edit and assign for own plant. Delete: Super Admin only.
- Deploy: website files **and** `firebase deploy --only firestore:rules,storage`.


## v2.22.0

- **Delete selected** (Super Admin) is now on every screen with a delete button: Employees, Users, Master Settings lists, Assessments, Skills, Workstations, Theory topics, assessment records, Training Plans, Effectiveness, Manpower, Defects, Library, Existing and New Joiner training (not completed ones), and Training Needs (Withdraw selected). Audit trail, certificates and results have no delete.

## v2.21.0

- **Master Settings → Delete selected** (Super Admin): tick records, or **Select all** (everything matching the search / filters, on all pages), then delete together. Available on Departments, Sections, Designations, the category and frequency lists and Training Modules. Plants cannot be deleted here.

## v2.20.0

- **Training Need Identification:** new **All departments** option (the default; a Department Head still sees only their own). Employees are searchable by code or name, topics by name, and the identified-needs list has a search box. A training plan made from needs of several departments has no department set.

## v2.19.0

- **S1 → S4 applies to Associates only.** Their topics are picked by Section / process (Moulding, Plating, Painting …).
- **STAMAN qualify step by step within their Department:** set **Step No.** (1, 2, 3 …) on each training module. A later step opens only after the earlier ones are passed. Common topics (Department blank) take part in the same numbering. A topic with no Step No. is always open.
- The S1–S4 Dojo QR test is for Associates.
- Training Modules list: sorted by Department, with filters for Applies to, Department and Section / process. Bulk upload has an optional **Step No.** column.
- **After updating:** open the existing STAMAN topics and fill in Step No.; nothing is locked for STAMAN until you do.

## v2.18.0
- **Master Settings → Employee Categories**: each category has an *Assessment group* – **Associate** (topics by Section = process) or **STAMAN** (topics by Department). Until set, names containing associate / operator / trainee count as Associate.
- **Training Modules**: new *Section / process* and *Applies to* fields; the stage is the qualification order S1 → S4.
- **Competency Assessment → Take Test**: single or combined test for one employee; **Dojo combined test QR** (session PIN) for a whole S1 batch.
- **My Training**: combined test of selected assigned topics.
- Pass mark and maximum attempts come from the training module in Master Settings (then System Rules), for single and combined tests. The question bank's Passing % applies only when the module has none.
- **Attempt frequency** (Master Settings → Employee Categories): once a day / week / month / no limit, per topic. Default: Associates once a day, STAMAN once a calendar month. Applies to online, QR and trainer-recorded assessments.
- Each topic in a combined test passes or fails on its own. A later stage opens only after the earlier one is passed.
- Lists refresh after delete; open assignments follow topic edits / deletes and employee section / category changes.
- Deploy: website files **and** `firebase deploy --only functions` (combined exam and four new triggers).
- **Demo data** now includes Associates and STAMAN, a process topic for every Section, a systems topic per Department, question banks for every stage and two fresh joiners (codes ending 001 = Associate, 005 = STAMAN) to try single and combined tests.
- **Tests** restored from v2.16 and updated for the session PIN, the new triggers and the attempt limit: `npm install`, then `npm test`. `npm run test:tabs` opens every tab for every role on the demo data.
