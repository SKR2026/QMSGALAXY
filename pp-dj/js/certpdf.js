// PDF certificate (jsPDF). Layout, fonts, sizes and colours follow the approved Polyplastics certificate (A4 landscape, measurements in pt):
// header band with logo, details grid, result band, verification QR, company seal and two signature blocks.
import { plantName } from './state.js';
import { getOne } from './data.js';
import { cachedLogo, fetchBranding } from './brand.js';
import qrcode from './vendor/qrcode.js';
import { baseUrl } from './examqr.js';

const RUST = [154, 52, 18], ORANGE = [249, 115, 22], WHITE = [255, 255, 255], GRID = [224, 224, 224];
const G22 = [34, 34, 34], G44 = [68, 68, 68], G55 = [85, 85, 85], G66 = [102, 102, 102];
export const QR_SIZE = 84 * 0.6;                        // verification QR, pt (60 % of the earlier size)
export const DEFAULT_COMPANY = 'Polyplastics Industries India Pvt. Ltd.';
export const verifyUrl = c => `${baseUrl()}?verify=${encodeURIComponent(c.id || c.assignmentId || '')}`;

const longDate = v => { const x = new Date(`${String(v || '').slice(0, 10)}T00:00:00`); return isNaN(x) ? String(v || '') : x.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }); };
const FACES = { bebas: ['Bebas', 'normal'], sans: ['PlexSans', 'normal'], sansI: ['PlexSans', 'italic'], sansB: ['PlexSans', 'bold'], mono: ['PlexMono', 'normal'], monoB: ['PlexMono', 'bold'] };

/** builds the jsPDF document (also used by tests). assets = contents of vendor/certassets.js */
export function certificateDoc(c, { assets, jsPDF = window.jspdf.jsPDF, logo = cachedLogo(), signatories = {} }) {
  const d = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true }), W = d.internal.pageSize.getWidth(), H = d.internal.pageSize.getHeight();
  for (const [k, [family, style]] of Object.entries(FACES)) { d.addFileToVFS(`${k}.ttf`, assets.FONTS[k]); d.addFont(`${k}.ttf`, family, style); }
  const font = (k, size, colour) => { d.setFont(...FACES[k]); d.setFontSize(size); d.setTextColor(...colour); };
  /** text with letter spacing; align = left | center | right (jsPDF ignores spacing when aligning, so align by hand) */
  const txt = (s, x, y, { cs = 0, align = 'left' } = {}) => {
    s = String(s ?? ''); if (!s) return;
    const w = d.getTextWidth(s) + cs * (s.length - 1);
    d.text(s, align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y, { charSpace: cs });
  };
  /** same, shrinking the type if it would not fit in max pt */
  const fit = (s, x, y, max, o = {}) => {
    s = String(s ?? ''); const size = d.getFontSize(), w = d.getTextWidth(s) + (o.cs || 0) * (s.length - 1);
    if (w > max) d.setFontSize(size * max / w); txt(s, x, y, o); d.setFontSize(size);
  };
  const box = (x, y, w, h, colour) => { d.setFillColor(...colour); d.rect(x, y, w, h, 'F'); };
  const line = (x1, y1, x2, y2, colour, lw) => { d.setDrawColor(...colour); d.setLineWidth(lw); d.line(x1, y1, x2, y2); };
  const frame = (x, y, w, h, colour, lw) => { d.setDrawColor(...colour); d.setLineWidth(lw); d.rect(x, y, w, h, 'S'); };

  const plant = c.plantName || plantName(c.plantId) || '', company = signatories.company || DEFAULT_COMPANY, date = longDate(c.completedDate);
  const provisional = !c.certNo, score = c.score != null ? Number(c.score) : null, pass = c.passPct != null ? Number(c.passPct) : null;
  const year = String(c.completedDate || '').slice(0, 4);

  // double frame + corner brackets
  frame(18, 18, W - 36, H - 36, RUST, 1.5); frame(25.9, 25.9, W - 51.8, H - 51.8, ORANGE, .75);
  for (const [x, y, sx, sy] of [[8.2, 8.2, 1, 1], [W - 8.2, 8.2, -1, 1], [8.2, H - 8.2, 1, -1], [W - 8.2, H - 8.2, -1, -1]]) {
    box(Math.min(x, x + 34.6 * sx), Math.min(y, y + 3.8 * sy), 34.6, 3.8, RUST); box(Math.min(x, x + 3.8 * sx), Math.min(y, y + 34.6 * sy), 3.8, 34.6, RUST);
  }

  // header band
  box(31.5, 31.5, 779.3, 54, RUST);
  d.setFillColor(...WHITE); d.roundedRect(59.2, 42.8, 141, 31.4, 5, 5, 'F');
  const place = img => { const p = d.getImageProperties(img), r = Math.min(129 / p.width, 22 / p.height), w = p.width * r, h = p.height * r; d.addImage(img, p.fileType || 'PNG', 65.2 + (129 - w) / 2, 48.8 + (19.4 - h) / 2, w, h); };
  try { place(logo || assets.LOGO); } catch { place(assets.LOGO); }
  font('monoB', 8, WHITE); txt('COMPETENCY CERTIFICATE', 782, 55.5, { cs: 2.2, align: 'right' });
  font('mono', 6.5, [225, 190, 178]); txt(`Emp ID: ${c.employeeCode || ''}  ·  Date: ${date}`, 782, 67.5, { align: 'right' });

  // heading + name
  font('mono', 7, G44); fit(`${company.toUpperCase()} — TRAINING & COMPETENCY ${year}`, 59.5, 104.2, 720, { cs: 2.3 });
  font('bebas', 20, RUST); txt('CERTIFICATE OF COMPETENCY', 59.5, 125.2, { cs: 3.25 });
  font('sansI', 8.5, G55); txt('This is to certify that', 59.5, 147);
  font('bebas', 26, RUST); fit(String(c.employeeName || '').toUpperCase(), 59.5, 171.8, 720, { cs: 1.9 });
  font('mono', 7.5, G55); txt(`Employee ID: ${c.employeeCode || ''}`, 59.5, 188.2, { cs: 1.5 });
  font('sansI', 8.5, G44); txt('has successfully completed the training and has been assessed competent, as detailed below:', 59.5, 204.8);

  // details grid
  frame(59.6, 216.4, 722.3, 34.5, GRID, .75);
  [['PLANT / LOCATION', plant, 71.6], ['DEPARTMENT', c.departmentName, 252.1], ['TRAINING', c.moduleName, 432.7], ['COMPLETED ON', date, 613.2]].forEach(([k, v, x], i) => {
    if (i) line(x - 11.7, 216.8, x - 11.7, 250.5, GRID, .75);
    font('mono', 5.5, G66); txt(k, x, 229.5, { cs: 1.1 });
    font('sansB', 8.5, G22); fit(v || '—', x, 241.5, 156);
  });

  // result band
  box(59.2, 260.2, 723, 49.6, RUST);
  for (const x of [224.6, 390.4, 556.2]) line(x, 260.6, x, 309.4, [190, 122, 100], .8);
  [[score != null ? String(score) : '—', 'SCORE', 141.7], [pass != null ? String(pass) : '—', 'PASS MARK', 307.3], [score != null ? `${score.toFixed(1)}%` : '—', 'PERCENTAGE', 473.2]].forEach(([v, k, x]) => {
    font('bebas', 20, WHITE); txt(v, x, 284.2, { align: 'center' });
    font('mono', 5.5, [235, 215, 208]); txt(k, x, 297.8, { cs: 1.5, align: 'center' });
  });
  box(635.8, 268.5, 67, 21.7, ORANGE); font('bebas', 10, WHITE); txt('COMPETENT', 669.3, 282.8, { cs: 1.2, align: 'center' });
  font('mono', 5.5, [235, 215, 208]); txt(provisional ? 'Provisional – pending approval' : 'Result', 669.3, 299.2, { align: 'center' });

  // verification QR (opens a public page that confirms the certificate)
  const q = qrcode(0, 'M'); q.addData(verifyUrl(c)); q.make(); const n = q.getModuleCount(), cell = QR_SIZE / n, qx = 722.2 - QR_SIZE / 2, qy = 354.7 - QR_SIZE / 2;
  d.setFillColor(...WHITE); d.setDrawColor(221, 221, 221); d.setLineWidth(.75); d.rect(694.1, 326.6, 56.3, 56.3, 'FD'); d.setFillColor(0, 0, 0);
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) d.rect(qx + k * cell, qy + r * cell, cell + .08, cell + .08, 'F');
  font('mono', 5, G55); txt('SCAN TO VERIFY', 722.2, 393, { cs: 1.4, align: 'center' });
  font('mono', 4, G55); txt(c.certNo || 'Certificate number pending', 722.2, 399.8, { cs: .38, align: 'center' });

  drawSeal(d, assets.MARK, 420.8, 493.8, c.completedDate);

  // signature blocks: names / designations come from Master Settings → Branding
  const s = signatories, leftName = s.leftName || c.trainerName || '', leftTitle = s.leftName ? s.leftTitle : 'Trainer';
  const rightTitle = s.rightName ? s.rightTitle : 'Authorised signatory', rightOrg = s.rightName ? s.rightOrg || company : plant;
  line(76.5, 532.2, 240.8, 532.2, G55, .75); line(600.8, 523.2, 765.8, 523.2, G55, .75);
  font('sansB', 7.5, G22); fit(leftName, 158.6, 544.5, 164, { align: 'center' }); fit(s.rightName || '', 683.3, 535.5, 165, { align: 'center' });
  font('mono', 6, G44); for (const [v, x, y] of [[leftTitle, 158.6, 554.2], [rightTitle, 683.3, 545.2], [rightOrg, 683.3, 554.2]]) fit(v || '', x, y, 200, { cs: .36, align: 'center' });
  return d;
}

/** Polyplastics Group official seal; (sx, sy) = centre, outer radius 39 pt */
export function drawSeal(d, mark, sx, sy, date) {
  d.setDrawColor(...RUST); d.setLineWidth(1.5); d.circle(sx, sy, 39, 'S'); d.setLineWidth(.75); d.circle(sx, sy, 28, 'S');
  // group name arched over the top, one rotated letter at a time
  const name = 'POLYPLASTICS GROUP', from = 182, to = -2, rad = 31;
  d.setFont(...FACES.mono); d.setFontSize(6.11); d.setTextColor(...RUST);
  [...name].forEach((ch, i) => {
    const a = (from + (to - from) * i / (name.length - 1)) * Math.PI / 180, rot = a - Math.PI / 2, half = d.getTextWidth(ch) / 2;
    d.text(ch, sx + rad * Math.cos(a) - half * Math.cos(rot), sy - rad * Math.sin(a) + half * Math.sin(rot), { angle: rot * 180 / Math.PI });
  });
  d.addImage(mark, 'PNG', sx - 15.8, sy - 18.3, 32.2, 36.7);
  d.setFontSize(5.5); const label = 'OFFICIAL SEAL', cs = 1.5; d.text(label, sx - (d.getTextWidth(label) + cs * (label.length - 1)) / 2, 543.8, { charSpace: cs });
  d.setFontSize(6); d.setTextColor(...G55); d.text(longDate(date), sx, 554.2, { align: 'center' });
}

export async function makeCertificate(c) {
  const [assets, branding] = await Promise.all([import('./vendor/certassets.js'), fetchBranding()]);
  certificateDoc(c, { assets, logo: branding.logo, signatories: branding }).save(`Certificate_${c.employeeCode || 'employee'}_${(c.certNo || 'draft').replace(/[^A-Za-z0-9]+/g, '_')}.pdf`);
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
