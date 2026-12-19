// Excel / PDF / print exports (SheetJS + jsPDF loaded via CDN in dashboard.html)
const plain = (c, r) => {
  const v = c.exp ? c.exp(r) : (c.render ? String(c.render(r) ?? '').replace(/<[^>]+>/g, '') : r[c.key]);
  return v ?? '';
};
export const tabular = (cols, rows) => ({ head: cols.map(c => c.label), body: rows.map(r => cols.map(c => plain(c, r))) });

export function toExcel(filename, cols, rows, sheet = 'Data') {
  const { head, body } = tabular(cols, rows);
  const ws = XLSX.utils.aoa_to_sheet([head, ...body]), wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet.slice(0, 31)); XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : filename + '.xlsx');
}
export function workbook(filename, sheets) {                  // sheets: {name: [[...],[...]]}
  const wb = XLSX.utils.book_new();
  for (const [n, aoa] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), n.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : filename + '.xlsx');
}
export function toPDF(filename, title, cols, rows, subtitle = '') {
  const { jsPDF } = window.jspdf, d = new jsPDF({ orientation: cols.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  d.setFontSize(14); d.setTextColor(11, 60, 111); d.text(title, 40, 40);
  d.setFontSize(9); d.setTextColor(90); d.text(subtitle || `Generated ${new Date().toLocaleString()}`, 40, 56);
  const { head, body } = tabular(cols, rows);
  d.autoTable({ head: [head], body, startY: 68, styles: { fontSize: 8 }, headStyles: { fillColor: [11, 60, 111] }, alternateRowStyles: { fillColor: [240, 245, 251] } });
  d.save(filename.endsWith('.pdf') ? filename : filename + '.pdf');
}
export function printElement(el, title = 'DOJO 2.0 Report') {
  const w = window.open('', '_blank');
  w.document.write(`<html><head><title>${title}</title><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css"><style>body{padding:20px}</style></head><body><h5>${title}</h5>${el.innerHTML}</body></html>`);
  w.document.close(); setTimeout(() => w.print(), 600);
}
