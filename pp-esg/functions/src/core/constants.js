'use strict';

const ROLES = { SUPER: 'superadmin', MAKER: 'maker', CHECKER: 'checker', MGMT: 'management', PLANT: 'plantadmin', DEV: 'developer' };

const STATUS = {
  NOT_STARTED: 'NOT_STARTED',
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',                 // Submitted to Checker
  RETURNED_BY_CHECKER: 'RETURNED_BY_CHECKER',
  PENDING_ADMIN: 'PENDING_ADMIN',         // Checker Approved, submitted to Super Admin
  RETURNED_BY_ADMIN: 'RETURNED_BY_ADMIN',
  APPROVED: 'APPROVED',                   // Finally Approved
};

const STATUS_LABEL = {
  NOT_STARTED: 'Not started',
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted to Checker',
  RETURNED_BY_CHECKER: 'Returned by Checker',
  PENDING_ADMIN: 'Checker approved, with Super Admin',
  RETURNED_BY_ADMIN: 'Returned by Super Admin',
  APPROVED: 'Finally Approved',
};

// Only in these states may the Maker change values or evidence.
const MAKER_EDITABLE = [STATUS.NOT_STARTED, STATUS.DRAFT, STATUS.RETURNED_BY_CHECKER, STATUS.RETURNED_BY_ADMIN];

const CATEGORIES = { E: 'Environment', S: 'Social', G: 'Governance' };

const COL = {
  plants: 'plants', users: 'users', kpis: 'kpi_master', assignments: 'kpi_assignments', schedules: 'kpi_schedules',
  periods: 'reporting_periods', submissions: 'esg_submissions', versions: 'submission_versions',
  approvals: 'approval_history', documents: 'supporting_documents', notifications: 'notification_logs',
  audit: 'audit_logs', company: 'company_settings', system: 'system_settings',
  imports: 'import_history', backups: 'backups', factors: 'conversion_factors', brsr: 'brsr_reports', targets: 'netzero_targets',
};

module.exports = { ROLES, STATUS, STATUS_LABEL, MAKER_EDITABLE, CATEGORIES, COL };
