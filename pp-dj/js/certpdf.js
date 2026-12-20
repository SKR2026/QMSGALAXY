// PDF certificate generation (jsPDF)
import { plantName } from './state.js';

export function makeCertificate(c) {
  const { jsPDF } = window.jspdf, d = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const W = d.internal.pageSize.getWidth(), H = d.internal.pageSize.getHeight();
  d.setDrawColor(11, 60, 111); d.setLineWidth(6); d.rect(24, 24, W - 48, H - 48);
  d.setDrawColor(47, 128, 237); d.setLineWidth(1.5); d.rect(36, 36, W - 72, H - 72);
  d.setTextColor(11, 60, 111); d.setFont('helvetica', 'bold'); d.setFontSize(34);
  d.text('CERTIFICATE OF COMPETENCY', W / 2, 105, { align: 'center' });
  d.setFontSize(12); d.setFont('helvetica', 'normal'); d.setTextColor(90);
  d.text(`DOJO 2.0 – ${c.plantName || plantName(c.plantId) || ''}`, W / 2, 130, { align: 'center' });
  d.setFontSize(14); d.text('This is to certify that', W / 2, 190, { align: 'center' });
  d.setFont('helvetica', 'bold'); d.setFontSize(30); d.setTextColor(11, 60, 111);
  d.text(c.employeeName || '', W / 2, 235, { align: 'center' });
  d.setFont('helvetica', 'normal'); d.setFontSize(12); d.setTextColor(90);
  d.text(`Employee Code: ${c.employeeCode || ''}   |   Department: ${c.departmentName || ''}`, W / 2, 258, { align: 'center' });
  d.setFontSize(14); d.text('has successfully completed and been assessed competent in', W / 2, 295, { align: 'center' });
  d.setFont('helvetica', 'bold'); d.setFontSize(20); d.setTextColor(47, 128, 237);
  d.text(c.moduleName || '', W / 2, 330, { align: 'center' });
  d.setFont('helvetica', 'normal'); d.setFontSize(12); d.setTextColor(60);
  d.text(`Score: ${c.score != null ? c.score + '%' : '—'}    Completed on: ${c.completedDate || ''}    Certificate No: ${c.certNo || 'PENDING'}`, W / 2, 365, { align: 'center' });
  d.line(90, H - 95, 260, H - 95); d.line(W - 260, H - 95, W - 90, H - 95);
  d.setFontSize(10); d.text('Trainer', 175, H - 80, { align: 'center' }); d.text('Department Head / Plant Admin', W - 175, H - 80, { align: 'center' });
  d.save(`Certificate_${c.employeeCode || 'employee'}_${c.certNo || 'draft'}.pdf`);
}
