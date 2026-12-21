import { STAGES } from '@shared/constants.js';
import { commitmentStatus, effectivenessStatus } from '@shared/ryg.js';
import { fmtDMY, istToday } from './format.js';

// Column set mirrors the PRD-F-20 QFRTB sheet (A..AF) so print / Excel output matches the old report.
export function qfrtbColumns(app) {
  const today = istToday();
  const eff = (i) => (r) => { const e = (r.eff || [])[i]; if (!e) return ''; return e.result ? `${e.result}${e.checkedDate ? ` (${fmtDMY(e.checkedDate)})` : ''}` : effectivenessStatus(e, today) ? `Due ${fmtDMY(e.dueDate)}` : ''; };
  return [
    { key: 'frmNo', label: 'Item # (FRM No.)', value: (r) => r.frmNo },
    { key: 'plant', label: 'Plant', value: (r) => app.plantName(r.plantId) },
    { key: 'dateOpened', label: 'Date Opened', value: (r) => fmtDMY(r.dateOpened), sortValue: (r) => r.dateOpened },
    { key: 'whoCalled', label: 'Who Called', value: (r) => r.whoCalled || '' },
    { key: 'whoAnswered', label: 'Who Answered', value: (r) => r.whoAnswered || '' },
    { key: 'cc', label: 'Customer Concern # / Source', value: (r) => [r.source, r.customerConcernNo].filter(Boolean).join(' / ') },
    { key: 'product', label: 'Program / Product', value: (r) => r.productName || '' },
    { key: 'issue', label: 'Issue Description', value: (r) => r.issueDescription },
    { key: 'owner', label: 'Owner', value: (r) => r.ownerName || '' },
    { key: 'priority', label: 'Priority', value: (r) => r.priority || 'Normal' },
    { key: 'next', label: 'Next Report Date', value: (r) => fmtDMY(r.nextReportDate) },
    ...STAGES.map((s) => ({ key: s.key, label: s.short, value: (r) => ((r.st || {})[s.key] === 'NA' ? 'N/A' : (r.st || {})[s.key] || ''), stage: s.key })),
    { key: 'forecast', label: 'Forecast Closed Date', value: (r) => fmtDMY(r.forecastCloseDate) },
    { key: 'actual', label: 'Actual Closed Date', value: (r) => fmtDMY(r.actualCloseDate) },
    { key: 'custClosed', label: 'Customer Closed Date', value: (r) => fmtDMY(r.customerCloseDate) },
    { key: 'ryg', label: 'Overall RYG', value: (r) => ({ R: 'Red', Y: 'Yellow', G: 'Green' }[r.ryg] || '') },
    { key: 'm1', label: 'Month-1', value: eff(0) }, { key: 'm2', label: 'Month-2', value: eff(1) }, { key: 'm3', label: 'Month-3', value: eff(2) },
    { key: 'dept', label: 'Dept.', value: (r) => app.deptCode(r.deptId) },
    { key: 'days', label: 'Avg Days to Close', value: (r) => (r.avgDaysToClose ?? '') },
    { key: 'ow', label: 'Opening Wk', value: (r) => r.openingWeek ?? '' }, { key: 'fw', label: 'Forecast Closing Wk', value: (r) => r.forecastWeek ?? '' }, { key: 'cw', label: 'Closing Wk', value: (r) => r.closingWeek ?? '' },
    { key: 'status', label: 'Status', value: (r) => commitmentStatus(r) },
  ];
}
