// Employee Skill Card: one-page competency card per employee (identity, skill grid with Harvey balls, training record, certificates, sign-off)
// Pure data assembly (buildCard) is separate from rendering so it can be unit-tested.
import { nm, competencyScale, plantName, levelLabel } from '../state.js';
import { esc, fmtDate, openModal, spinner } from '../ui.js';
import { list, listBy } from '../data.js';
import { skillCells, today, addDays, OPEN, pct } from '../calc.js';
import { printElement } from '../exporter.js';

/** Assemble everything the card shows. skills = plant + shared skill definitions; comp = this employee's competency records. */
export function buildCard(emp, { skills = [], comp = [], asg = [], certs = [] }) {
  const cells = skillCells([{ ...emp, status: 'Active' }], skills, comp), t = today();
  const rows = cells.map(c => {
    const next = c.rec?.assessedDate ? addDays(c.rec.assessedDate, 30 * (c.skill.reassessMonths || 12)) : '';
    return { skillId: c.skill.id, skill: c.skill.name, required: c.required, actual: c.actual, gap: c.gap, assessed: c.rec?.assessedDate || '', by: c.rec?.assessedByName || '', next, due: !!next && next < t, status: c.gap > 0 ? 'Gap' : c.actual > c.required ? 'Above' : 'Met' };
  }).sort((a, b) => b.gap - a.gap || a.skill.localeCompare(b.skill));
  const reqTotal = rows.reduce((s, r) => s + r.required, 0), got = rows.reduce((s, r) => s + Math.min(r.actual, r.required), 0);
  const met = rows.filter(r => r.gap === 0).length;
  const done = asg.filter(a => a.status === 'Completed' && a.type !== 'learning').sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || ''));
  const open = asg.filter(a => OPEN.includes(a.status) && a.type !== 'learning').sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  return {
    rows, done, open, certs: certs.filter(c => c.status === 'Issued').sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || '')),
    summary: { mapped: rows.length, met, gaps: rows.length - met, index: reqTotal ? pct(got, reqTotal) : 0, multi: rows.filter(r => r.actual >= r.required && r.actual > 0).length >= 2, overdue: open.filter(a => a.dueDate && a.dueDate < t).length }
  };
}

const maxLevel = () => Math.max(...competencyScale().map(l => Number(l.level)), 1);
/** Harvey ball: circle filled level/max */
export function ball(level, max = maxLevel(), size = 20, colour = '#0b3c6f') {
  const f = Math.max(0, Math.min(1, Number(level) / max)), r = 9, c = 11;
  let fill = '';
  if (f >= 1) fill = `<circle cx="${c}" cy="${c}" r="${r}" fill="${colour}"/>`;
  else if (f > 0) { const a = 2 * Math.PI * f, x = c + r * Math.sin(a), y = c - r * Math.cos(a); fill = `<path d="M${c} ${c} L${c} ${c - r} A${r} ${r} 0 ${f > .5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z" fill="${colour}"/>`; }
  return `<svg width="${size}" height="${size}" viewBox="0 0 22 22" role="img" aria-label="Level ${level} of ${max}"><circle cx="${c}" cy="${c}" r="${r}" fill="#fff" stroke="${colour}" stroke-width="1.4"/>${fill}</svg>`;
}

export function cardHtml(emp, card, { forPrint = false } = {}) {
  const sc = competencyScale(), max = maxLevel(), S = card.summary;
  const idx = S.index >= 80 ? 'success' : S.index >= 50 ? 'warning' : 'danger';
  const head = (k, v) => `<div class="col-6 col-md-3"><div class="text-muted" style="font-size:.7rem;text-transform:uppercase">${k}</div><div class="fw-semibold">${v || '–'}</div></div>`;
  return `<div class="skill-card border rounded p-3 bg-white">
    <div class="d-flex align-items-center border-bottom pb-2 mb-2"><div class="me-3">${emp.photo?.url ? `<img src="${esc(emp.photo.url)}" style="width:72px;height:84px;object-fit:cover" class="border">` : '<div class="border d-flex align-items-center justify-content-center text-muted" style="width:72px;height:84px"><i class="bi bi-person fs-1"></i></div>'}</div>
      <div class="flex-grow-1"><div class="text-uppercase fw-bold" style="color:#0b3c6f;letter-spacing:.5px">DOJO 2.0 · Employee Skill Card</div><h4 class="mb-0">${esc(emp.name)} <small class="text-muted">${esc(emp.code)}</small></h4><div class="text-muted small">${esc(plantName(emp.plantId))}</div></div>
      <div class="text-end"><div class="display-6 fw-bold text-${idx}">${S.index}%</div><div class="small text-muted">Competency index</div></div></div>
    <div class="row g-2 mb-3">${head('Department', esc(nm('departments', emp.departmentId)))}${head('Section / Line', esc(nm('sections', emp.sectionId)))}${head('Category', esc(emp.category))}${head('Employment', esc(emp.empType))}
      ${head('Date of joining', fmtDate(emp.doj))}${head('Skill level', levelLabel(emp.skillLevel))}${head('Multi-skilled', S.multi ? 'Yes' : 'No')}${head('Skills met / mapped', `${S.met} / ${S.mapped}`)}</div>
    <h6 class="mb-1">Skill matrix</h6>
    ${card.rows.length ? `<table class="table table-sm table-bordered align-middle mb-2"><thead class="table-light"><tr><th>Skill / operation</th><th class="text-center">Required</th><th class="text-center">Actual</th><th class="text-center">Gap</th><th>Last assessed</th><th>Assessed by</th><th>Next due</th><th>Status</th></tr></thead><tbody>${card.rows.map(r => `<tr><td>${esc(r.skill)}</td><td class="text-center">${ball(r.required, max, 20, '#6b7a90')} <small>${esc(levelLabel(r.required))}</small></td><td class="text-center">${ball(r.actual, max, 20, r.gap ? '#eb5757' : '#27ae60')} <small>${esc(levelLabel(r.actual))}</small></td><td class="text-center ${r.gap ? 'text-danger fw-bold' : ''}">${r.gap || '–'}</td><td>${fmtDate(r.assessed) || '<span class="text-muted">Not assessed</span>'}</td><td>${esc(r.by)}</td><td class="${r.due ? 'text-danger fw-bold' : ''}">${fmtDate(r.next)}${r.due ? ' (overdue)' : ''}</td><td><span class="badge text-bg-${r.status === 'Gap' ? 'danger' : r.status === 'Above' ? 'primary' : 'success'}">${r.status}</span></td></tr>`).join('')}</tbody></table>`
      : '<div class="alert alert-info py-2">No skills are mapped to this employee’s department / section yet. Define them under Skill Matrix → Skill Definitions.</div>'}
    <div class="d-flex flex-wrap gap-3 small mb-3 align-items-center"><b>Legend:</b>${sc.map(l => `<span>${ball(l.level, max, 16, l.color)} ${esc(l.name)}</span>`).join('')}</div>
    <div class="row g-3"><div class="col-md-7"><h6 class="mb-1">Training completed</h6>${card.done.length ? `<table class="table table-sm table-bordered mb-0"><thead class="table-light"><tr><th>Training</th><th>Completed</th><th>Score</th></tr></thead><tbody>${card.done.slice(0, forPrint ? 15 : 40).map(a => `<tr><td>${esc(a.moduleName)}</td><td>${fmtDate(a.completedDate)}</td><td>${a.lastScore != null ? a.lastScore + '%' : '–'}</td></tr>`).join('')}</tbody></table>` : '<div class="text-muted small">No completed training yet.</div>'}</div>
      <div class="col-md-5"><h6 class="mb-1">Pending training ${S.overdue ? `<span class="badge text-bg-danger">${S.overdue} overdue</span>` : ''}</h6>${card.open.length ? `<table class="table table-sm table-bordered mb-3"><thead class="table-light"><tr><th>Training</th><th>Due</th></tr></thead><tbody>${card.open.map(a => `<tr><td>${esc(a.moduleName)}</td><td class="${a.dueDate < today() ? 'text-danger fw-bold' : ''}">${fmtDate(a.dueDate)}</td></tr>`).join('')}</tbody></table>` : '<div class="text-muted small mb-3">Nothing pending.</div>'}
        <h6 class="mb-1">Certificates</h6>${card.certs.length ? `<ul class="small mb-0 ps-3">${card.certs.map(c => `<li>${esc(c.certNo || '')} – ${esc(c.moduleName)} (${fmtDate(c.completedDate)})</li>`).join('')}</ul>` : '<div class="text-muted small">None issued.</div>'}</div></div>
    <div class="row text-center mt-4 pt-3 small text-muted"><div class="col-4 border-top mx-2 pt-1">Employee</div><div class="col-4 border-top mx-2 pt-1">Trainer / Supervisor</div><div class="col-3 border-top mx-2 pt-1">Department Head</div></div>
    <div class="text-end text-muted mt-2" style="font-size:.65rem">Generated ${new Date().toLocaleString()} · live data</div></div>`;
}

export const printCard = (el, emp) => printElement(el, `Skill Card – ${emp.code} ${emp.name}`);

/** Direct PDF (A4 portrait) – Harvey balls are drawn as polygons so no images are needed */
export function cardPdf(emp, card) {
  const { jsPDF } = window.jspdf, d = new jsPDF({ unit: 'pt', format: 'a4' }), max = maxLevel(), S = card.summary, W = d.internal.pageSize.getWidth();
  const poly = (cx, cy, r, f, rgb) => {
    d.setDrawColor(...rgb); d.setLineWidth(.8); d.setFillColor(255, 255, 255); d.circle(cx, cy, r, 'FD');
    if (f <= 0) return; d.setFillColor(...rgb);
    if (f >= 1) { d.circle(cx, cy, r, 'F'); return; }
    const pts = [[0, 0]]; const n = Math.max(4, Math.ceil(f * 24));
    for (let i = 0; i <= n; i++) { const a = 2 * Math.PI * f * i / n; pts.push([r * Math.sin(a), -r * Math.cos(a)]); }
    const rel = pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]);
    d.lines(rel, cx, cy, [1, 1], 'F', true);
  };
  d.setFillColor(11, 60, 111); d.rect(0, 0, W, 54, 'F'); d.setTextColor(255); d.setFontSize(9); d.text('DOJO 2.0 · EMPLOYEE SKILL CARD', 40, 20);
  d.setFontSize(16); d.text(`${emp.name}  (${emp.code})`, 40, 40); d.setFontSize(18); d.text(`${S.index}%`, W - 40, 34, { align: 'right' }); d.setFontSize(7); d.text('COMPETENCY INDEX', W - 40, 46, { align: 'right' });
  d.setTextColor(40); d.setFontSize(9);
  const info = [['Plant', plantName(emp.plantId)], ['Department', nm('departments', emp.departmentId)], ['Section', nm('sections', emp.sectionId)], ['Category', emp.category], ['Employment', emp.empType], ['Joined', emp.doj], ['Skill level', levelLabel(emp.skillLevel)], ['Multi-skilled', S.multi ? 'Yes' : 'No']];
  info.forEach(([k, v], i) => { const x = 40 + (i % 4) * 130, y = 74 + Math.floor(i / 4) * 28; d.setFontSize(7); d.setTextColor(120); d.text(k.toUpperCase(), x, y); d.setFontSize(9); d.setTextColor(30); d.text(String(v || '–').slice(0, 24), x, y + 11); });
  d.setFontSize(11); d.setTextColor(11, 60, 111); d.text('Skill matrix', 40, 142);
  const body = card.rows.map(r => [r.skill, '', '', r.gap || '–', r.assessed || 'Not assessed', r.by, r.next ? r.next + (r.due ? ' (overdue)' : '') : '', r.status]);
  d.autoTable({
    head: [['Skill / operation', 'Required', 'Actual', 'Gap', 'Last assessed', 'Assessed by', 'Next due', 'Status']], body, startY: 148, styles: { fontSize: 8, minCellHeight: 20, valign: 'middle' }, headStyles: { fillColor: [11, 60, 111] },
    columnStyles: { 1: { cellWidth: 72, halign: 'center' }, 2: { cellWidth: 78, halign: 'center' }, 3: { cellWidth: 30, halign: 'center' } },
    didDrawCell: h => { if (h.section !== 'body' || ![1, 2].includes(h.column.index)) return; const r = card.rows[h.row.index], v = h.column.index === 1 ? r.required : r.actual;
      poly(h.cell.x + 14, h.cell.y + h.cell.height / 2, 6, v / max, h.column.index === 1 ? [107, 122, 144] : r.gap ? [235, 87, 87] : [39, 174, 96]); d.setFontSize(7); d.setTextColor(60); d.text(levelLabel(v), h.cell.x + 24, h.cell.y + h.cell.height / 2 + 2.5); }
  });
  let y = d.lastAutoTable.finalY + 16;
  if (card.done.length) { d.setFontSize(11); d.setTextColor(11, 60, 111); d.text('Training completed', 40, y); d.autoTable({ head: [['Training', 'Completed', 'Score']], body: card.done.slice(0, 25).map(a => [a.moduleName, a.completedDate || '', a.lastScore != null ? a.lastScore + '%' : '–']), startY: y + 5, styles: { fontSize: 8 }, headStyles: { fillColor: [11, 60, 111] } }); y = d.lastAutoTable.finalY + 16; }
  if (card.open.length) { d.setFontSize(11); d.setTextColor(11, 60, 111); d.text('Pending training', 40, y); d.autoTable({ head: [['Training', 'Due']], body: card.open.map(a => [a.moduleName, a.dueDate || '']), startY: y + 5, styles: { fontSize: 8 }, headStyles: { fillColor: [235, 87, 87] } }); y = d.lastAutoTable.finalY + 16; }
  if (y > 740) { d.addPage(); y = 60; } y = Math.max(y + 24, 770);
  d.setFontSize(8); d.setTextColor(110); ['Employee', 'Trainer / Supervisor', 'Department Head'].forEach((t, i) => { const x = 40 + i * 175; d.line(x, y, x + 150, y); d.text(t, x, y + 10); });
  d.save(`SkillCard_${emp.code}.pdf`);
}

export async function loadCard(emp) {
  const [skills, comp, asg, certs] = await Promise.all([list('skillMatrices', [], { shared: true }), listBy('competencyRecords', 'employeeId', emp.id), listBy('trainingAssignments', 'employeeId', emp.id), listBy('certificates', 'employeeId', emp.id)]);
  return buildCard(emp, { skills, comp, asg, certs });
}
/** Modal with the card + Print / PDF buttons (used from the employee master and skill matrix) */
export async function openSkillCard(emp) {
  const m = openModal(`Skill card – ${emp.code} ${emp.name}`, spinner(), { size: 'xl', footer: '<button class="btn btn-outline-secondary" id="scp"><i class="bi bi-printer"></i> Print</button><button class="btn btn-danger" id="scd"><i class="bi bi-file-earmark-pdf"></i> Download PDF</button>' });
  const body = m.el.querySelector('.modal-body'); let card;
  try { card = await loadCard(emp); } catch (e) { body.innerHTML = `<div class="alert alert-danger">Could not load the skill card: ${esc(e.message)}</div>`; return; }
  body.innerHTML = cardHtml(emp, card);
  m.el.querySelector('#scp').onclick = () => printCard(body, emp); m.el.querySelector('#scd').onclick = () => cardPdf(emp, card);
}
/** Inline card with action buttons for a pane (employee portal / skill matrix tab) */
export function mountCard(pane, emp, card) {
  pane.innerHTML = `<div class="d-flex gap-2 justify-content-end mb-2 no-print"><button class="btn btn-sm btn-outline-secondary" id="scp"><i class="bi bi-printer"></i> Print</button><button class="btn btn-sm btn-danger" id="scd"><i class="bi bi-file-earmark-pdf"></i> Download PDF</button></div><div id="scb">${cardHtml(emp, card)}</div>`;
  pane.querySelector('#scp').onclick = () => printCard(pane.querySelector('#scb'), emp); pane.querySelector('#scd').onclick = () => cardPdf(emp, card);
}
