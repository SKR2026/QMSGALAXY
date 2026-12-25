// Pure licensing rules. The only place expiry is calculated.
export const LICENSE_TYPES = ['trial', 'monthly', 'quarterly', 'half_yearly', 'annual', 'custom', 'perpetual'];
export const POLICIES = ['warning', 'restricted', 'read_only', 'full_lock'];
export const STAGES = ['registered', 'testing', 'parallel', 'live'];
export const DEFAULT_SETTINGS = {
  timezone: 'Asia/Kolkata',
  warningDays: 30,
  criticalDays: 7,
  trialDays: 14,
  reminderDays: [30, 15, 7, 3, 1, 0],
  postExpiryDays: [1, 7, 15, 30],
  renewalInstructions: 'Please contact your CLMS administrator to renew this license.',
};

const MONTHS = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 };
const DAY = 86400000;

export class AppError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}
export const addDays = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY);

export function todayIn(timezone, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// Same day-of-month n months later, clamped to the month's last day.
export function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

// The expiry date is the LAST day on which the license is valid.
export function computeExpiry(type, start, { customExpiry, trialDays = DEFAULT_SETTINGS.trialDays } = {}) {
  if (!LICENSE_TYPES.includes(type)) throw new AppError('invalid-argument', 'Unknown license type');
  if (!isDate(start)) throw new AppError('invalid-argument', 'Start date must be YYYY-MM-DD');
  if (type === 'perpetual') return null;
  if (type === 'custom') {
    if (!isDate(customExpiry) || customExpiry < start) throw new AppError('invalid-argument', 'Expiry date must be on or after the start date');
    return customExpiry;
  }
  if (type === 'trial') return addDays(start, trialDays - 1);
  const end = addMonths(start, MONTHS[type]);
  // If the day was clamped (31 Jan + 1 month), the clamped day is already the last day.
  return end.slice(8) === start.slice(8) ? addDays(end, -1) : end;
}

export function formatDate(s) {
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${s}T00:00:00Z`));
}

const COLORS = { active: '#15803d', expiring: '#facc15', critical: '#f97316', expired: '#dc2626', suspended: '#6b7280', perpetual: '#15803d', inactive: '#6b7280' };

export function evaluate({ license, application, company, settings = DEFAULT_SETTINGS, now = new Date() }) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const timezone = company?.timezone || s.timezone;
  const today = todayIn(timezone, now);
  const out = (status, level, text, shortText, remainingDays = null) => ({
    status, level, text, shortText, color: COLORS[level], remainingDays,
    expiryDate: license?.expiryDate ?? null, licenseType: license?.type ?? null, licenseId: license?.id ?? null,
  });
  if (!license) return out('not_activated', 'inactive', 'License Not Activated', 'Not Activated');
  if (license.revokedAt) return out('revoked', 'suspended', 'License Revoked', 'Revoked');
  if (license.suspendedAt || company?.active === false || application?.active === false) {
    return out('suspended', 'suspended', 'License Suspended', 'Suspended');
  }
  if (!license.activatedAt || (license.validFrom || license.startDate) > today) {
    return out('not_activated', 'inactive', 'License Not Activated', 'Not Activated');
  }
  if (license.type === 'perpetual') return out('perpetual', 'perpetual', 'Perpetual License', 'Perpetual');
  const days = diffDays(license.expiryDate, today);
  const plural = (n) => (n === 1 ? '1 Day' : `${n} Days`);
  if (days < 0) return out('expired', 'expired', 'License Expired', 'Expired', days);
  if (days <= s.warningDays) {
    const level = days <= s.criticalDays ? 'critical' : 'expiring';
    const text = days === 0 ? 'License Expires Today' : `License Expires in ${plural(days)}`;
    return out('expiring_soon', level, text, days === 0 ? 'Expires today' : `${days}d left`, days);
  }
  return out('active', 'active', `License Valid Until: ${formatDate(license.expiryDate)}`, 'Licensed', days);
}

// Enforcement applies only to apps explicitly moved to "live".
export function effectivePolicy(application, status) {
  const blocked = ['expired', 'suspended', 'revoked'].includes(status);
  if (!blocked || application.migrationStage !== 'live') return 'warning';
  return POLICIES.includes(application.expiryPolicy) ? application.expiryPolicy : 'warning';
}

// Which reminder is due today. Picks the nearest threshold so a missed run still sends one email.
export function dueEvent(result, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const r = result.remainingDays;
  if (r === null || !['active', 'expiring_soon', 'expired'].includes(result.status)) return null;
  if (r >= 0) {
    const t = [...s.reminderDays].sort((a, b) => a - b).find((d) => d >= r);
    return t === undefined ? null : `before_${t}`;
  }
  const t = [...s.postExpiryDays].sort((a, b) => b - a).find((d) => d <= -r);
  // Expiry-day notice still goes out if the run on that day was missed.
  if (t === undefined) return s.reminderDays.includes(0) ? 'before_0' : null;
  return `after_${t}`;
}
