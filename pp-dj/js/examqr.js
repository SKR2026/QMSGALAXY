// Exam QR codes: a poster/QR per MCQ assessment. Scanning it opens DOJO, the worker signs in and the exam starts.
import qrcode from './vendor/qrcode.js';
import { openModal, esc, toast } from './ui.js';
import { callFn } from './data.js';

/** PIN box inside the QR window: the supervisor starts a session and shows the number to the room */
function pinPanel(box, kind, id) {
  const call = async (action, hours) => {
    box.querySelectorAll('button').forEach(b => b.disabled = true);
    try { draw(await callFn('sessionPin', { kind, id, action, hours })); }
    catch (e) { toast(e.message, 'error'); box.querySelectorAll('button').forEach(b => b.disabled = false); }
  };
  const draw = ({ pin, expiresAt }) => {
    box.innerHTML = `<div class="border rounded p-3 my-2"><div class="small text-muted">Session PIN – show it only to the people in the room</div>
      <div class="fw-bold" style="font-size:44px;letter-spacing:8px">${pin ? esc(pin) : '– – – – – –'}</div>
      <div class="small text-muted mb-2">${pin ? 'Valid until ' + esc(new Date(expiresAt).toLocaleString()) : 'No session is open. Employees cannot start until you create a PIN.'}</div>
      <div class="d-flex gap-2 justify-content-center align-items-center flex-wrap">
        <select class="form-select form-select-sm w-auto" aria-label="PIN validity">${[1, 2, 4, 8].map(h => `<option value="${h}" ${h === 2 ? 'selected' : ''}>${h} hour${h > 1 ? 's' : ''}</option>`).join('')}</select>
        <button type="button" class="btn btn-success btn-sm" data-pin="new">${pin ? 'New PIN' : 'Start session'}</button>
        ${pin ? '<button type="button" class="btn btn-outline-danger btn-sm" data-pin="end">End session</button>' : ''}</div></div>`;
    box.querySelectorAll('[data-pin]').forEach(b => b.onclick = () => call(b.dataset.pin, Number(box.querySelector('select').value)));
  };
  draw({ pin: '', expiresAt: 0 }); call('get');
}

const KEY = 'dojo_exam', VKEY = 'dojo_verify', AKEY = 'dojo_att';
/** clean base address (no query, no file name) – the same fixed address the app always uses */
export const baseUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '');
export const examUrl = id => `${baseUrl()}?exam=${encodeURIComponent(id)}`;
export const attUrl = id => `${baseUrl()}?att=${encodeURIComponent(id)}`;

/** SVG markup of a QR code for any text */
export function qrSvg(text, cell = 6) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: cell, margin: 4, scalable: true });
}

/** Called once at start-up: remember ?exam=<id> from a scanned QR and remove it from the address bar */
export function captureExamLink() {
  try {
    const q = new URLSearchParams(location.search), id = q.get('exam'), vf = q.get('verify'), at = q.get('att');
    if (!id && !vf && !at) return;
    if (at) sessionStorage.setItem(AKEY, at);
    if (id) sessionStorage.setItem(KEY, id);
    if (vf) sessionStorage.setItem(VKEY, vf);
    history.replaceState(null, '', location.pathname);
  } catch { }
}
export const pendingExam = () => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } };
export const pendingVerify = () => { try { return sessionStorage.getItem(VKEY) || ''; } catch { return ''; } };
export const clearPendingVerify = () => { try { sessionStorage.removeItem(VKEY); } catch { } };
export const pendingAtt = () => { try { return sessionStorage.getItem(AKEY) || ''; } catch { return ''; } };
export const clearPendingAtt = () => { try { sessionStorage.removeItem(AKEY); } catch { } };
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
      g.fillText('1. Scan with your phone camera   2. Enter employee code and session PIN   3. Answer and Submit', W / 2, 980);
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
    <div id="qpin"></div><div class="mx-auto" style="max-width:320px">${svg}</div>
    <div class="fw-semibold mt-2">${esc(a.title)}</div>
    <div class="small text-muted">${a.questions ? `${a.questions.length} question(s)` : 'Questions are picked from each trainee’s pending topics'}${a.passMark != null ? ` · pass mark ${esc(a.passMark)}%` : ''}</div>
    <div class="input-group input-group-sm my-3"><input class="form-control" id="qru" readonly value="${esc(url)}"><button class="btn btn-outline-secondary" id="qrc">Copy link</button></div>
    <div class="d-flex gap-2 justify-content-center flex-wrap"><button class="btn btn-primary btn-sm" id="qrp"><i class="bi bi-printer"></i> Print poster</button><button class="btn btn-outline-primary btn-sm" id="qrd"><i class="bi bi-download"></i> Download PNG</button></div>
    <div class="form-text mt-3">Workers scan this with the phone camera, enter their <b>employee code</b> and the <b>session PIN</b>, and the exam opens – no user ID or password. Name, department and other details come from the employee register. Only employees who have this training assigned and pending can take it.</div></div>`, { size: 'md' });
  pinPanel(el.querySelector('#qpin'), 'exam', a.id);
  el.querySelector('#qrc').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { el.querySelector('#qru').select(); document.execCommand('copy'); toast('Link copied'); } };
  el.querySelector('#qrd').onclick = async () => {
    const b = await posterPng(a, url), l = document.createElement('a'); l.href = URL.createObjectURL(b);
    l.download = `exam_qr_${(a.title || 'exam').replace(/[^A-Za-z0-9]+/g, '_')}.png`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 2000);
  };
  el.querySelector('#qrp').onclick = () => {
    const w = open('', '_blank'); if (!w) return toast('Allow pop-ups to print', 'error');
    w.document.write(`<html><head><title>${esc(a.title)}</title><style>body{font-family:sans-serif;text-align:center;padding:30px}h1{font-size:34px}h2{font-size:28px}svg{width:520px;height:520px}p{font-size:20px;color:#444}</style></head><body><h1>Scan to take your exam</h1><h2>${esc(a.title)}</h2>${svg}<p>1. Scan with your phone camera &nbsp; 2. Enter your employee code and session PIN &nbsp; 3. Answer and Submit</p><p style="font-size:14px">${esc(url)}</p></body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  };
}

/** Modal for trainers: QR that trainees scan after the training to mark attendance and give feedback (TRG-F-04) */
export function showAttQr(plan) {
  const url = attUrl(plan.id), svg = qrSvg(url);
  const { el } = openModal(`Attendance & feedback QR – ${plan.title}`, `<div class="text-center"><div id="aq-pin"></div><div class="mx-auto" style="max-width:320px">${svg}</div>
    <div class="fw-semibold mt-2">${esc(plan.title)}</div><div class="text-muted small">Trainees scan after the training → enter employee code and session PIN → give rating 1–4 → attendance and feedback are recorded.<br>Open from the training date until 2 days after it.</div>
    <input class="form-control form-control-sm mt-2" readonly value="${esc(url)}"></div>`,
    { size: 'md', footer: '<button class="btn btn-light me-auto" data-bs-dismiss="modal">Close</button><button class="btn btn-outline-secondary" id="aq-c">Copy link</button><button class="btn btn-primary" id="aq-p"><i class="bi bi-printer"></i> Print poster</button>' });
  pinPanel(el.querySelector('#aq-pin'), 'att', plan.id);
  el.querySelector('#aq-c').onclick = () => navigator.clipboard?.writeText(url).then(() => toast('Link copied'));
  el.querySelector('#aq-p').onclick = () => { const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print', 'error'); w.document.write(`<html><body style="font-family:Arial;text-align:center;padding:30px"><h1>Scan for attendance &amp; feedback</h1><h2>${esc(plan.title)}</h2><div style="width:420px;margin:20px auto">${svg}</div><p style="font-size:20px">1. Scan with your phone camera &nbsp; 2. Enter employee code and session PIN &nbsp; 3. Give your rating (1–4) &nbsp; 4. Submit</p><p style="font-size:14px;color:#555">${esc(url)}</p></body></html>`); w.document.close(); w.print(); };
}
