# Super Admin manual

## First-time setup, in order
1. **Settings → Company**: name, address, logo, theme colour, financial year start.
2. **Plant Management**: add each plant. Deactivate rather than delete.
3. **ESG KPI Master**: *Load standard KPI library*, then edit targets, evidence requirement and applicable plants; add your own.
4. **User Management** (or **Bulk Upload**): create users, choose roles and plants.
5. **KPI Assignment**: plant → tick KPIs → Maker → Checker → period → number of periods → first due date.
6. **Settings → Workflow and reminders**.

## KPI formulas
Use names and `+ - * / ( )`, e.g. `recycled / generated * 100`, and give each name a label.
Unit, value type and formula are fixed once data exists; create a new KPI instead.

## Approvals
**Super Admin Approvals** holds Checker-approved entries. Approve (locks the record) or return with remarks.
To correct an approved record: open it from **All Submissions** → *Reopen for correction* with a reason.

## Changing people
**KPI Assignment → Change** for one record, or **Reassign a user's open work** when someone leaves. Then deactivate the user.

## Reports, audit, mail
**Reports**: twelve report types in PDF and Excel. **Audit Trail**: who did what, with old and new values.
**Settings → Email notification log**: sent, failed (retried daily, except password links) and suppressed mail.

## Demo data
Settings → *Add demo data*. The demo login password is created for you and shown once. The view switches to **Data: Demo**.
Demo and live data never mix and demo users get no email. Prefer the separate demo project for training.

## Start Fresh
Sign in again first (needed within 5 minutes).
- **Clear demo data**: type `CLEAR DEMO DATA`.
- **Complete reset**: take the backup, tick what else to remove, type `RESET ALL DATA`. Audit logs and Super Admins remain.
  The backup does not contain evidence files; see DEPLOYMENT.md §6.

## Deleting entries and users
- *All Submissions*: tick entries → **Delete selected** → type `DELETE`. Removes the entry, its assignment, history and documents. The audit trail keeps the figures.
- *User Management*: **Delete** or **Delete selected**. A user who is still Maker or Checker on open entries cannot be deleted.

## Bulk upload of past data
*Bulk Upload → Past data*: for periods already ended. Saved as finally approved without Maker/Checker review; replaces the existing figure for the same plant, KPI and period.
