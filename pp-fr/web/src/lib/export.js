// Excel / CSV / PDF export helpers (all client-side, no paid services).
import * as XLSX from 'xlsx';

export function toAoa(columns, rows) { return [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => { const v = c.value ? c.value(r) : r[c.key]; return v === undefined || v === null ? '' : v; }))]; }
export function downloadBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
export function exportCsv(name, columns, rows) {
  const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  downloadBlob(new Blob(['\ufeff' + toAoa(columns, rows).map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }), `${name}.csv`);
}
export function buildWorkbook(sheets) { const wb = XLSX.utils.book_new(); for (const s of sheets) { const ws = XLSX.utils.aoa_to_sheet(s.aoa || toAoa(s.columns, s.rows)); ws['!cols'] = (s.aoa ? s.aoa[0] : s.columns.map((c) => c.label)).map((h) => ({ wch: Math.min(40, Math.max(10, String(h).length + 2)) })); XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31)); } return wb; }
export function exportXlsx(name, sheets) { XLSX.writeFile(buildWorkbook(sheets), `${name}.xlsx`); }
export async function exportPdf(name, title, columns, rows, { landscape = true, subtitle = '' } = {}) {
  const { jsPDF } = await import('jspdf'); const at = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  doc.setFontSize(14); doc.setTextColor(11, 36, 71); doc.text(title, 10, 12); doc.setFontSize(9); doc.setTextColor(90); if (subtitle) doc.text(subtitle, 10, 17);
  at(doc, { head: [columns.map((c) => c.label)], body: toAoa(columns, rows).slice(1).map((r) => r.map(String)), startY: subtitle ? 20 : 16, styles: { fontSize: 7, cellPadding: 1.2 }, headStyles: { fillColor: [11, 36, 71] }, margin: { left: 8, right: 8 } });
  const pages = doc.getNumberOfPages(); for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(7); doc.text(`PRD-F-20 · Page ${i}/${pages}`, 8, doc.internal.pageSize.getHeight() - 4); }
  doc.save(`${name}.pdf`);
}
export async function minutesPdf({ plantName, meeting, minutes, attendance }) {
  const { jsPDF } = await import('jspdf'); const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 14; const line = (t, size = 10, bold = false) => { doc.setFontSize(size); doc.setFont('helvetica', bold ? 'bold' : 'normal'); const parts = doc.splitTextToSize(String(t || ''), 185); for (const p of parts) { if (y > 280) { doc.addPage(); y = 14; } doc.text(p, 12, y); y += size * 0.5 + 1.5; } };
  line('Fast Response Meeting – Minutes of Meeting', 15, true); line(`Plant: ${plantName}    Date: ${meeting.date} ${meeting.startTime || ''}    Venue: ${meeting.venue || '-'}`, 10); y += 3;
  line('Agenda', 11, true); line(meeting.agenda || '-'); y += 2;
  line('Attendance', 11, true); line(attendance.length ? attendance.map((a) => `${a.employeeName} (${a.code})`).join(', ') : 'Not recorded'); y += 2;
  line('Discussion', 11, true); line(minutes?.discussion || '-'); y += 2;
  line('Decisions', 11, true); (minutes?.decisions || []).forEach((d, i) => line(`${i + 1}. ${d}`)); y += 2;
  line('Action items', 11, true); (minutes?.actionItems || []).forEach((a, i) => line(`${i + 1}. ${a.text} — ${a.ownerName || '-'} — due ${a.dueDate || '-'}`));
  doc.save(`MOM_${plantName}_${meeting.date}.pdf`);
}
