# Administrator guide

## Roles
| Role | Scope | Can |
|---|---|---|
| Super Admin | all plants | everything; add / rename / deactivate plants; create any user; global settings |
| Corporate QMS Admin | all plants | all plant functions, global timelines & e-mail rules, consolidated + comparison views, receives *prolonged-open* escalations |
| Plant QMS In-charge | own plant(s) | create/edit/close concerns, verify stages, meetings, attendance (incl. corrections), masters, users of own plant (dept head / participant), import, plant overrides of timelines |
| Plant Head | own plant(s) | create/edit/close, **approve RYG override**, re-open, force-close with reason, schedule meetings; receives critical-overdue escalations |
| Department Head / Action Owner | own plant, own dept | update (not re-date) actions assigned to them or their department, record effectiveness checks, My Pending Actions |
| Meeting Participant | own plant | view; update own actions |
| Top Management | all plants | read-only consolidated dashboards / reports |

Rules are enforced in the Cloud Functions (server side) **and** in Firestore / Storage rules (clients can only read within their plants). Hiding a menu item is never the only protection.

## First-time setup checklist
1. **Plants** (Master Settings → Plants, Super Admin) – six plants are seeded; add/rename/deactivate here. A plant with open concerns cannot be deactivated.
2. **Departments** – PRD-F-20 codes are seeded per plant; adjust names/codes.
3. **Employees / Participants** – everyone who attends the FRM (tick *Attends FRM*); they appear in attendance and receive meeting reminders (need an e-mail).
4. **Users** – User Management → Add user (role + plants + department). The user gets a set-password e-mail (or you copy the setup link).
5. **Customers / Products** – optional pick-lists for the New Concern form.
6. **Timelines & RYG** – target days per stage (defaults from PRD-F-20), the 40-day Red limit, the 60-day corporate-escalation limit. Plant-level overrides are possible; changes apply to concerns created afterwards.
7. **Email Configuration** – see GMAIL_SETUP.md.
8. **Import PRD-F-20** – upload the old workbook per plant (QFRTB + Attendance sheets). Safe to repeat. FRM numbers `FRM-<PLANT>-<YEAR>-<NNNN>` are issued in date order; the old item number is kept as `legacyItemNo`.

## RYG status (automatic)
* **Stage** – Green: completed. Yellow: initiated (started / remarks / document) but not complete. Red: not initiated **or** target date missed. N/A: marked not applicable.
* **Concern** – Red: open longer than the limit (default 40 days) or a *Critical* concern with an overdue stage. Green: closed and verified. Otherwise Yellow.
* Calculated on every change and again each night (00:30 IST). Nobody can type a status. Plant Head / Corporate QMS / Super Admin may **override** with a written justification; the override is audited and shown on the concern.
* Closing needs every stage completed or N/A (Plant Head+ may force-close with a reason). Closing creates Month-1/2/3 effectiveness checks (due 1/2/3 calendar months after closure). A NOK result notifies the QMS in-charge, who can re-open.
* Extending a target date requires a reason; every revision is kept in the stage's target history.

## Reminder schedule (Asia/Kolkata)
| Time | Job | Sends |
|---|---|---|
| 08:00 daily | morning reminders | meeting day-before + meeting day (agenda, participants) · action due in 3 / 1 / 0 days · daily overdue to owner + department head · critical-overdue escalation to Plant Head (repeat interval configurable) · concerns open > 60 days to Corporate QMS + Plant Head · Month-1/2/3 effectiveness reminders |
| 18:00 daily | attendance check | coordinator is told when a meeting date has no attendance |
| every 30 min | retry | re-sends failed / pending e-mails (max 5 attempts, 36 h window) |
| 00:30 daily | recompute | refreshes RYG / ageing |
Each e-mail lists plant, FRM number, issue, action pending, responsible person, target date, RYG and a direct link. Delivery is deduplicated by a key in `email_logs`, so a reminder is never sent twice for the same day / recipients; success, failure and error text are visible in **Master Settings → Email Log**.

## Attendance
Daily entry (P / D / A) or the monthly register. Changing an already recorded entry is a *correction*: QMS roles only, reason mandatory, written to the audit log. Reports: department-wise %, employee history, plant comparison.

## Audit trail
Every create / update / close / override / attendance correction / user change is stored in `audit_logs` (who, when, old → new, reason). Concerns are never hard-deleted – *Delete* hides them and can be restored.

## Backups
Enable Firestore scheduled backups / point-in-time recovery in the Firebase console (Firestore → Disaster recovery) for the production project.
