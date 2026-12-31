# Firestore structure

One organisation per Firebase project. One document per record; nothing is aggregated into a single document.
Browsers have no direct access.

| Collection | Key | Main fields |
|---|---|---|
| company_settings/main | fixed | name, address, email, logo, primaryColor, fiscalYearStart (the organisation record) |
| system_settings/main | fixed | reminderDaysBefore, overdueEveryDays, maxFileMB |
| plants | PLT-… | code, name, location, headName, active, isDemo |
| users | Auth uid | employeeId, name, email, roles[], plantIds[], department, designation, reportingManager, active, isDemo |
| kpi_master | KPI-… | code, name, category, subcategory, unit, valueType, formula, inputs[], aggregation, direction, frequency, target, plantIds[], mandatory, evidenceRequired, framework, brsrRef, active |
| kpi_assignments | plant_kpi_period | plantId, kpiId, makerId, checkerId, periodKey, periodStart, periodEnd, fiscalYear, dueDate, target |
| reporting_periods | C-… | name, start, end (custom periods only; standard ones are derived) |
| esg_submissions | = assignment id | assignment fields + status, value, inputs, remarks, documentIds[], version, rev, submitted/checked/approved by+at |
| submission_versions | submission__vN | immutable snapshot of each submission |
| approval_history | submission__rev | action, from, to, userId, userName, remarks, timestamp |
| supporting_documents | random | submissionId, plantId, name, mime, size, path (Storage), uploadedBy |
| notification_logs | hash(event,user) | to, subject, status, attempts |
| audit_logs | time-ordered | userId, role, plantId, action, recordId, previous, next, remarks, timestamp |
| conversion_factors | kpiId_YYYY-MM | kpiId, from, unit, energy, ghg, mass, scope, renewable, source |
| brsr_reports | year | responses, turnover, updatedBy |
| netzero_targets | live / demo | baseYear, targetYear, reductionPct |
| import_history, backups | random | import results; backup metadata |

Roles and ESG categories are fixed in `functions/src/core/constants.js`, because access rules depend on them.

Relationships: plant 1—n assignment n—1 KPI; user 1—n assignment (as Maker or Checker); assignment 1—1 submission 1—n versions, history, documents.

Indexes: record lists use equality filters only (automatic single-field indexes). The audit trail and notification bell
read only the newest entries and need the composite indexes in `firestore.indexes.json`; deploy them with the functions
(`--only firestore`) and allow a few minutes for them to build.
Storage paths: `evidence/{plantId}/{submissionId}/{docId}.ext`, `backups/{id}.json`.
