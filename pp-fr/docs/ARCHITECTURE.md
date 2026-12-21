# Architecture notes

## Write path
Browser → callable Cloud Function → validation + RBAC (`requirePerm`) → Firestore (Admin SDK) → audit log.
Browsers have **no write access** to Firestore (rules) except marking their own notification read via a function. This keeps RBAC, validation, numbering, audit and RYG calculation in one place.

## Firestore collections (every document except `users`, `plants`, `application_settings`, `counters`, `notifications` carries `plantId`)
| Collection | Key fields |
|---|---|
| `plants` | code, name, address, active |
| `users` | email, name, role, plantIds[], deptId, active |
| `departments` / `employees` / `customers` / `products` | plantId, code/name, active (employees: deptId, email, inFrm) |
| `frm_concerns` | plantId, frmNo, dateOpened, whoCalled/Answered, source, customerConcernNo, productName, issueDescription, deptId, owner*, priority, nextReportDate, forecast/actual/customerCloseDate, status, ryg, st{stage→RYG}, eff[3], ageDays, openingWeek/forecastWeek/closingWeek, avgDaysToClose, rygOverride, deleted |
| `corrective_actions` | id `<concernId>_<stageKey>` · plantId, concernId, stageKey (10 stages), responsible*, targetDate, actualDate, initiated, na, remarks, evidence[], verification, targetHistory[], done, status |
| `effectiveness_checks` | id `<concernId>_m1..3` · dueDate, result OK/NOK, checkedDate |
| `meetings` / `meeting_minutes` / `meeting_attendance` | date, venue, agenda, participantIds · discussion, decisions, actionItems · id `<plant>_<date>_<employee>`, code P/A/D |
| `notifications` | userId, title, read |
| `email_logs` | key (dedupe), type, to/cc, status, attempts, error, payload |
| `audit_logs` | entity, entityId, frmNo, action, changes{field:{from,to}}, reason, byUid, at |
| `application_settings` | `global` and one doc per plant (timelines, thresholds, reminder & e-mail config – no secrets) |
| `counters` | `<plantId>_<year>` → FRM sequence (transactional, no duplicates) |
Dates are `YYYY-MM-DD` strings in IST, so range queries and comparisons are timezone-safe.

## RBAC permission matrix (functions/shared/rbac.js is the single source of truth)
`concern.create/edit/close/delete`: Super Admin, Corporate QMS, Plant QMS, Plant Head · `concern.reopen`, `ryg.override`: Super Admin, Corporate QMS, Plant Head · `stage.manage` (re-date, N/A, verify, re-assign): QMS roles + Plant Head · `stage.update` (own actions): also Dept Head, Participant · `attendance.correct`: QMS roles · `master.plants`: Super Admin · `master.data`, `import`, `user.manage`: QMS roles (plant roles limited to their plants; Plant QMS may only manage Dept Head / Participant users).

## Scaling to 500 concurrent users
* All list screens query by `plantId` + date range with composite indexes (`firestore.indexes.json`), paged (`limit`, “Load more”); dashboards read one year of one plant (hundreds of small documents).
* Cloud Functions are stateless, `maxInstances 20`, each call touches a handful of documents; reminders are batched per recipient.
* Hot documents: `counters/<plant>_<year>` is updated in a transaction (a few writes per day per plant – far below the 1 write/s guideline).
* Clients read directly from Firestore (no function hop) so read traffic scales with Firestore itself.
* If a plant ever holds many thousands of concerns per year, move the dashboard aggregation to a nightly job writing a `stats` document; the shared KPI functions are already isolated for that.

## Known design decisions / limits
* “Average days to close” uses calendar days (opening → actual close). The Excel used `DAYS360`; values can differ by a few days for long cases.
* A stage that is not yet initiated is Red even before its target date (PRD-F-20 key). Switch it off per plant in *Timelines & RYG* if the shop floor finds this too noisy.
* Week numbers follow Excel `WEEKNUM` (week 1 = week containing 1 Jan, Sunday start) so historical charts match.
* Email digests: one mail per recipient set per type per day.
