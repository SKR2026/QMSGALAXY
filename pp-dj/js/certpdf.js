// PDF certificate (jsPDF): blue header band with company logo, details grid, result band, verification QR, seal and signature lines
import { plantName } from './state.js';
import { getOne } from './data.js';
import { cachedLogo } from './brand.js';
import qrcode from './vendor/qrcode.js';
import { baseUrl } from './examqr.js';

const BLUE = [6, 104, 160], DARK = [27, 42, 65], GREY = [110, 122, 140], LINE = [205, 214, 226], GREEN = [34, 170, 84];
export const verifyUrl = c => `${baseUrl()}?verify=${encodeURIComponent(c.id || c.assignmentId || '')}`;

/** builds the jsPDF document (also used by tests) */
export function certificateDoc(c, { jsPDF = window.jspdf.jsPDF, logo = cachedLogo() } = {}) {
  const d = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' }), W = d.internal.pageSize.getWidth(), H = d.internal.pageSize.getHeight();
  const fill = col => d.setFillColor(...col), stroke = col => d.setDrawColor(...col), ink = col => d.setTextColor(...col);
  const txt = (s, x, y, o = {}) => d.text(Array.isArray(s) ? s.map(String) : String(s ?? ''), x, y, o);
  const spaced = (s, x, y, cs, o = {}) => {            // letter-spaced text; jsPDF ignores the spacing when aligning, so align by hand
    s = String(s ?? ''); const w = d.getTextWidth(s) + cs * (s.length - 1);
    txt(s, o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x, y, { charSpace: cs });
  };
  const L = 62, R = W - 62, plant = c.plantName || plantName(c.plantId) || '', provisional = !c.certNo;

  // frame: thin double line + thick corner brackets
  stroke(LINE); d.setLineWidth(.8); d.rect(22, 22, W - 44, H - 44); d.rect(27, 27, W - 54, H - 54);
  stroke(BLUE); d.setLineWidth(4);
  for (const [x, y, sx, sy] of [[14, 14, 1, 1], [W - 14, 14, -1, 1], [14, H - 14, 1, -1], [W - 14, H - 14, -1, -1]]) { d.line(x, y, x + 36 * sx, y); d.line(x, y, x, y + 36 * sy); }

  // header band with logo
  fill(BLUE); d.rect(40, 40, W - 80, 66, 'F');
  fill([255, 255, 255]); d.roundedRect(54, 50, 158, 46, 6, 6, 'F');
  let drew = false;
  if (logo) { try { const p = d.getImageProperties(logo), r = Math.min(146 / p.width, 38 / p.height), w = p.width * r, h = p.height * r; d.addImage(logo, p.fileType || 'PNG', 54 + (158 - w) / 2, 50 + (46 - h) / 2, w, h); drew = true; } catch { } }
  if (!drew) { d.setFont('helvetica', 'bold'); d.setFontSize(18); ink(BLUE); txt('DOJO 2.0', 133, 79, { align: 'center' }); }
  d.setFont('helvetica', 'bold'); d.setFontSize(10.5); ink([255, 255, 255]); spaced('COMPETENCY CERTIFICATE', R + 12, 70, 2.6, { align: 'right' });
  d.setFont('helvetica', 'normal'); d.setFontSize(8.5); ink([196, 224, 242]); txt(`Code: ${c.employeeCode || ''}   ·   Date: ${c.completedDate || ''}`, R + 12, 86, { align: 'right' });

  // heading + name
  d.setFont('helvetica', 'normal'); d.setFontSize(8); ink(GREY); spaced(`${plant ? plant.toUpperCase() + '  —  ' : ''}TRAINING & COMPETENCY`, L, 134, 2.2);
  d.setFont('helvetica', 'bold'); d.setFontSize(25); ink(BLUE); spaced('CERTIFICATE OF COMPETENCY', L, 164, 3.2);
  d.setFont('helvetica', 'italic'); d.setFontSize(10); ink(GREY); txt('This is to certify that', L, 188);
  d.setFont('helvetica', 'bold'); d.setFontSize(32); ink(BLUE); const nm = String(c.employeeName || '').toUpperCase(), nw = d.getTextWidth(nm); if (nw > R - L) d.setFontSize(32 * (R - L) / nw); txt(nm, L, 224);
  d.setFont('helvetica', 'normal'); d.setFontSize(9); ink(GREY); spaced(`Employee Code: ${c.employeeCode || ''}`, L, 244, 1.2);
  d.setFontSize(10.5); ink(DARK); txt('has successfully completed the training and has been assessed competent, as detailed below:', L, 266);

  // details grid
  const cells = [['PLANT / LOCATION', plant || '—'], ['DEPARTMENT', c.departmentName || '—'], ['TRAINING', c.moduleName || '—'], ['COMPLETED ON', c.completedDate || '—']], gw = (R - L) / cells.length, gy = 278;
  stroke(LINE); d.setLineWidth(.8); d.rect(L, gy, R - L, 46);
  cells.forEach(([k, v], i) => {
    const x = L + i * gw; if (i) d.line(x, gy, x, gy + 46);
    d.setFont('helvetica', 'normal'); d.setFontSize(6.5); ink(GREY); spaced(k, x + 10, gy + 15, 1.4);
    d.setFont('helvetica', 'bold'); d.setFontSize(10.5); ink(DARK); const lines = d.splitTextToSize(String(v), gw - 20); txt(lines.slice(0, 2), x + 10, gy + 30);
  });

  // result band
  const by = 336, bh = 62, score = c.score != null ? Number(c.score) : null, pass = c.passPct != null ? Number(c.passPct) : null;
  fill(BLUE); d.rect(L, by, R - L, bh, 'F'); const bw = (R - L) / 3;
  stroke([60, 140, 190]); d.setLineWidth(.6); d.line(L + bw, by + 10, L + bw, by + bh - 10); d.line(L + 2 * bw, by + 10, L + 2 * bw, by + bh - 10);
  const stat = (v, k, i) => { const cx = L + bw * i + bw / 2; d.setFont('helvetica', 'bold'); d.setFontSize(22); ink([255, 255, 255]); txt(v, cx, by + 31, { align: 'center' }); d.setFont('helvetica', 'normal'); d.setFontSize(6.5); ink([180, 214, 236]); spaced(k, cx, by + 47, 1.6, { align: 'center' }); };
  stat(score != null ? `${score}%` : '—', 'SCORE', 0); stat(pass != null ? `${pass}%` : '—', 'PASS MARK', 1);
  const cx3 = L + bw * 2.5; fill(GREEN); d.roundedRect(cx3 - 52, by + 14, 104, 24, 2, 2, 'F'); d.setFont('helvetica', 'bold'); d.setFontSize(10); ink([255, 255, 255]); spaced('COMPETENT', cx3, by + 30, 2, { align: 'center' });
  d.setFont('helvetica', 'normal'); d.setFontSize(6.5); ink([180, 214, 236]); spaced(provisional ? 'PROVISIONAL – PENDING APPROVAL' : 'RESULT', cx3, by + 50, 1.4, { align: 'center' });

  // verification QR (opens a public page that confirms the certificate)
  const q = qrcode(0, 'M'); q.addData(verifyUrl(c)); q.make(); const n = q.getModuleCount(), qs = 84, cell = qs / n, qx = R - qs, qy = 418;
  stroke(LINE); d.setLineWidth(.8); fill([255, 255, 255]); d.rect(qx - 6, qy - 6, qs + 12, qs + 12, 'FD'); fill(DARK);
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) d.rect(qx + k * cell, qy + r * cell, cell + .15, cell + .15, 'F');
  d.setFont('helvetica', 'normal'); d.setFontSize(6.5); ink(GREY); spaced('SCAN TO VERIFY', qx + qs / 2, qy + qs + 17, 1.6, { align: 'center' });
  d.setFontSize(6.5); txt(c.certNo || 'Certificate number pending', qx + qs / 2, qy + qs + 26, { align: 'center' });

  // seal
  const sx = W / 2, sy = 470; stroke(BLUE); d.setLineWidth(1.6); d.circle(sx, sy, 38); d.setLineWidth(.7); d.circle(sx, sy, 33); d.circle(sx, sy, 23);
  d.setFont('helvetica', 'bold'); d.setFontSize(11); ink(BLUE); txt('DOJO', sx, sy + 1, { align: 'center' }); d.setFontSize(8); txt('2.0', sx, sy + 12, { align: 'center' });
  d.setFont('helvetica', 'normal'); d.setFontSize(6); spaced('OFFICIAL SEAL', sx, sy + 51, 1.6, { align: 'center' }); d.setFontSize(6.5); ink(GREY); txt(c.completedDate || '', sx, sy + 60, { align: 'center' });

  // signatures
  stroke(DARK); d.setLineWidth(.8); d.line(L, 532, L + 190, 532); d.line(R - 190 - 100, 532, R - 100, 532);
  d.setFont('helvetica', 'bold'); d.setFontSize(9); ink(DARK); txt(c.trainerName || ' ', L + 95, 545, { align: 'center' });
  d.setFont('helvetica', 'normal'); d.setFontSize(7); ink(GREY); txt(c.trainerName ? 'Trainer' : 'Trainer / Assessor', L + 95, 556, { align: 'center' }); txt(plant ? `${plant} · Authorised signatory` : 'Authorised signatory', R - 195, 556, { align: 'center' });
  return d;
}

export function makeCertificate(c) {
  certificateDoc(c).save(`Certificate_${c.employeeCode || 'employee'}_${(c.certNo || 'draft').replace(/[^A-Za-z0-9]+/g, '_')}.pdf`);
}

/** Trainer for a certificate: stored name, else the assignment's trainer, the training plan's trainer, or the employee's assigned trainer */
export async function trainerOf(c) {
  if (c.trainerName) return c.trainerName;
  try {
    const a = c.assignmentId ? await getOne('trainingAssignments', c.assignmentId) : null; if (a?.trainerName) return a.trainerName;
    const p = a?.planId ? await getOne('trainingPlans', a.planId) : null; if (p?.trainerName) return p.trainerName;
    const e = c.employeeId ? await getOne('employees', c.employeeId) : null; return e?.trainerName || '';
  } catch { return ''; }
}
