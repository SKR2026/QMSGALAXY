// Constants shared by Cloud Functions and the React app (web aliases this folder as @shared).
export const TZ = 'Asia/Kolkata';

export const ROLES = {
  superAdmin: 'Super Admin',
  corporateQms: 'Corporate QMS Admin',
  plantQms: 'Plant QMS In-charge',
  plantHead: 'Plant Head',
  deptHead: 'Department Head / Action Owner',
  participant: 'Meeting Participant',
  topManagement: 'Top Management (view only)',
};
export const CORP_ROLES = ['superAdmin', 'corporateQms', 'topManagement'];

export const DEFAULT_PLANTS = [
  { code: 'YNR', name: 'Yamuna Nagar' },
  { code: 'BWL', name: 'Bawal' },
  { code: 'BHW', name: 'Bhiwadi' },
  { code: 'KHR', name: 'Kharkhoda' },
  { code: 'SND', name: 'Sanand' },
  { code: 'DSL', name: 'Daslana' },
];

// The ten corrective-action stages. defaultDays = target offset (calendar days) from the date the
// concern is opened, taken from the PRD-F-20 "Target Timing" header (24 H / 7 D / 8 D / 10 D).
export const STAGES = [
  { key: 'containment', seq: 1, label: 'Containment – Breakpoint / Quality Alert', short: 'Containment', defaultDays: 1 },
  { key: 'rootCause', seq: 2, label: 'Root Cause Identified', short: 'Root Cause', defaultDays: 7 },
  { key: 'correctiveAction', seq: 3, label: 'Corrective Action Implemented', short: 'Corrective Action', defaultDays: 7 },
  { key: 'errorProof', seq: 4, label: 'Error Proof / Detection', short: 'Error Proof', defaultDays: 7 },
  { key: 'lpa', seq: 5, label: 'Layered Process Audits', short: 'LPA', defaultDays: 7 },
  { key: 'validated', seq: 6, label: 'Corrective Action Validated', short: 'CA Validated', defaultDays: 8 },
  { key: 'pfmea', seq: 7, label: 'PFMEA / Control Plan Updated', short: 'PFMEA / CP', defaultDays: 10 },
  { key: 'standardWork', seq: 8, label: 'Standard Work / Operator Instructions', short: 'Std Work', defaultDays: 10 },
  { key: 'lessons', seq: 9, label: 'Lessons Learned – Institutionalized', short: 'Lessons', defaultDays: 10 },
  { key: 'actionPlan', seq: 10, label: 'Action Plan / Countermeasure', short: 'Action Plan', defaultDays: 10 },
];
export const STAGE_KEYS = STAGES.map((s) => s.key);
export const STAGE_BY_KEY = Object.fromEntries(STAGES.map((s) => [s.key, s]));

export const PRIORITIES = ['Normal', 'High', 'Critical'];
export const SOURCES = { CC: 'Customer Concern', INT: 'Internal' };
export const ATTENDANCE_CODES = { P: 'Present', A: 'Absent', D: 'Late' };
export const RYG_LABEL = { R: 'Red', Y: 'Yellow', G: 'Green', NA: 'N/A' };

// Departments used in PRD-F-20 (Sheet3). Seeded for every new plant by the Master Settings screen.
export const DEFAULT_DEPARTMENTS = [
  ['QAF', 'Quality Assurance Final'], ['QAP', 'Quality Assurance Plating'], ['MLD', 'Moulding'],
  ['POP', 'Plating'], ['ASY', 'Assembly'], ['PNT', 'Painting'], ['TLR', 'Tool Room'],
  ['TRG', 'Training'], ['SAL', 'Sales'], ['PUR', 'Purchase'], ['MNT', 'Maintenance'],
  ['ENG', 'Engineering'], ['DGN', 'Design'], ['MKT', 'Marketing'],
];

export const DEFAULT_SETTINGS = {
  stageDays: Object.fromEntries(STAGES.map((s) => [s.key, s.defaultDays])),
  openRedDays: 40, // overall RED when a concern stays open longer than this
  prolongedDays: 60, // escalate to Corporate QMS after this many open days
  redIfNotInitiated: true, // PRD-F-20 philosophy: not initiated = Red
  reminders: {
    enabled: true,
    meetingDayBefore: true,
    meetingSameDay: true,
    dueDaysBefore: [3, 1, 0],
    overdueDaily: true,
    escalation: { enabled: true, plantHeadAfterOverdueDays: 1, repeatEveryDays: 3 },
    effectiveness: { enabled: true, leadDays: 3, repeatEveryDays: 3 },
    attendance: { enabled: true },
  },
  email: {
    senderEmail: '',
    fromName: 'Polyplastics FRM',
    ccAlways: [],
    appBaseUrl: '',
  },
};
