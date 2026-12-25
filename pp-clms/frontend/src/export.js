const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
// Stops spreadsheet apps from running a cell that starts like a formula.
const safe = (v) => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };
export const toCsv = (headers, rows) => [headers, ...rows].map((r) => r.map((c) => `"${safe(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
export const csv = (name, headers, rows) => save(new Blob(['\ufeff', toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }), `${name}.csv`);
export async function excel(name, headers, rows) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Report');
  sheet.addRow(headers).font = { bold: true };
  rows.forEach((r) => sheet.addRow(r.map(safe)));
  sheet.columns.forEach((c) => { c.width = 24; });
  save(new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name}.xlsx`);
}
// Note: jsPDF's built-in fonts cover Latin text only.
export async function pdf(name, headers, rows) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.text(name.replace(/-/g, ' '), 14, 14);
  autoTable(doc, { head: [headers], body: rows.map((r) => r.map((c) => String(c ?? ''))), startY: 20, styles: { fontSize: 8 }, headStyles: { fillColor: [16, 29, 54] } });
  doc.save(`${name}.pdf`);
}
