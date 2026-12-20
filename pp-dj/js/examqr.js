// Exam QR codes: a poster/QR per MCQ assessment. Scanning it opens DOJO, the worker signs in and the exam starts.
import qrcode from './vendor/qrcode.js';
import { openModal, esc, toast } from './ui.js';

const KEY = 'dojo_exam', VKEY = 'dojo_verify';
/** clean base address (no query, no file name) – the same fixed address the app always uses */
export const baseUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '');
export const examUrl = id => `${baseUrl()}?exam=${encodeURIComponent(id)}`;

/** SVG markup of a QR code for any text */
export function qrSvg(text, cell = 6) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: cell, margin: 4, scalable: true });
}

/** Called once at start-up: remember ?exam=<id> from a scanned QR and remove it from the address bar */
export function captureExamLink() {
  try {
    const q = new URLSearchParams(location.search), id = q.get('exam'), vf = q.get('verify');
    if (!id && !vf) return;
    if (id) sessionStorage.setItem(KEY, id);
    if (vf) sessionStorage.setItem(VKEY, vf);
    history.replaceState(null, '', location.pathname);
  } catch { }
}
export const pendingExam = () => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } };
export const pendingVerify = () => { try { return sessionStorage.getItem(VKEY) || ''; } catch { return ''; } };
export const clearPendingVerify = () => { try { sessionStorage.removeItem(VKEY); } catch { } };
export const clearPendingExam = () => { try { sessionStorage.removeItem(KEY); } catch { } };

/** PNG poster (title + QR + instructions) drawn on a canvas, for download */
function posterPng(a, url) {
  return new Promise(res => {
    const svg = qrSvg(url, 10), img = new Image();
    img.onload = () => {
      const W = 900, H = 1100, c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#1b2a41'; g.textAlign = 'center'; g.font = 'bold 48px sans-serif'; g.fillText('Scan to take your exam', W / 2, 90);
      g.font = 'bold 40px sans-serif'; wrap(g, a.title || '', W / 2, 160, W - 120, 48);
      g.drawImage(img, 130, 270, 640, 640);
      g.font = '28px sans-serif'; g.fillStyle = '#44546a';
      g.fillText('1. Scan with your phone camera   2. Enter employee code   3. Answer and Submit', W / 2, 980);
      g.font = '22px sans-serif'; g.fillText(url, W / 2, 1040);
      c.toBlob(res, 'image/png');
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
function wrap(g, text, x, y, max, lh) {
  let line = '';
  for (const w of text.split(' ')) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > max && line) { g.fillText(line, x, y); y += lh; line = w; } else line = t; }
  g.fillText(line, x, y);
}

/** Modal for trainers/admins: show, print, download and copy the QR of one assessment */
export function showExamQr(a) {
  const url = examUrl(a.id), svg = qrSvg(url);
  const { el } = openModal(`Exam QR – ${a.title}`, `<div class="text-center">
    <div class="mx-auto" style="max-width:320px">${svg}</div>
    <div class="fw-semibold mt-2">${esc(a.title)}</div>
    <div class="small text-muted">${(a.questions?.length || 0)} question(s) · pass mark ${esc(a.passMark ?? '')}${a.passMark != null ? '%' : ''}</div>
    <div class="input-group input-group-sm my-3"><input class="form-control" id="qru" readonly value="${esc(url)}"><button class="btn btn-outline-secondary" id="qrc">Copy link</button></div>
    <div class="d-flex gap-2 justify-content-center flex-wrap"><button class="btn btn-primary btn-sm" id="qrp"><i class="bi bi-printer"></i> Print poster</button><button class="btn btn-outline-primary btn-sm" id="qrd"><i class="bi bi-download"></i> Download PNG</button></div>
    <div class="form-text mt-3">Workers scan this with the phone camera, enter only their <b>employee code</b>, and the exam opens – no user ID or password. Name, department and other details come from the employee register. Only employees who have this training assigned and pending can take it.</div></div>`, { size: 'md' });
  el.querySelector('#qrc').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { el.querySelector('#qru').select(); document.execCommand('copy'); toast('Link copied'); } };
  el.querySelector('#qrd').onclick = async () => {
    const b = await posterPng(a, url), l = document.createElement('a'); l.href = URL.createObjectURL(b);
    l.download = `exam_qr_${(a.title || 'exam').replace(/[^A-Za-z0-9]+/g, '_')}.png`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 2000);
  };
  el.querySelector('#qrp').onclick = () => {
    const w = open('', '_blank'); if (!w) return toast('Allow pop-ups to print', 'error');
    w.document.write(`<html><head><title>${esc(a.title)}</title><style>body{font-family:sans-serif;text-align:center;padding:30px}h1{font-size:34px}h2{font-size:28px}svg{width:520px;height:520px}p{font-size:20px;color:#444}</style></head><body><h1>Scan to take your exam</h1><h2>${esc(a.title)}</h2>${svg}<p>1. Scan with your phone camera &nbsp; 2. Enter your employee code &nbsp; 3. Answer and Submit</p><p style="font-size:14px">${esc(url)}</p></body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  };
}
