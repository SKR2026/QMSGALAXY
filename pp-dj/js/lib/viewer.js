// In-app viewer for learning material: read online – no download, no print, no new tab.
// PDF  → drawn page by page on canvases with pdf.js (no browser PDF toolbar at all)
// PPT/Word/Excel → online viewer inside a sandboxed frame (downloads, print dialogs and pop-ups are blocked by the sandbox)
// Video → no download control · Image → drag/right-click disabled · Ctrl+S / Ctrl+P are blocked while open and the page prints blank.
// (No browser can be 100% download-proof – a screenshot is always possible – but every save / print route in the app is removed.)
import { esc, openModal } from '../ui.js';

const ext = m => ((m.file?.name || m.file?.path || '').split('.').pop() || '').toLowerCase();
const OFFICE = ['ppt', 'pptx', 'pps', 'ppsx', 'doc', 'docx', 'xls', 'xlsx'], VIDEO = ['mp4', 'webm', 'ogg', 'mov', 'm4v'], IMG = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'];
const SANDBOX = 'allow-scripts allow-same-origin allow-forms';          // deliberately NOT allow-downloads / allow-modals (print) / allow-popups
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

let pdfLoad = null;
const loadPdfJs = () => pdfLoad ||= new Promise((res, rej) => {
  if (window.pdfjsLib) return res(window.pdfjsLib);
  const s = document.createElement('script'); s.src = PDFJS;
  s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; res(window.pdfjsLib); };
  s.onerror = () => { pdfLoad = null; rej(new Error('PDF reader could not be loaded')); }; document.head.append(s);
});

const frame = (src, title) => `<iframe src="${src}" sandbox="${SANDBOX}" class="w-100 border-0 rounded" style="height:72vh" title="${esc(title)}" allowfullscreen></iframe>`;
const gview = url => `https://docs.google.com/gview?embedded=1&url=${encodeURIComponent(url)}`;
const officeUrl = url => `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`;

async function drawPdf(box, m) {
  box.innerHTML = '<div class="text-center text-muted py-5"><div class="spinner-border spinner-border-sm me-2"></div>Loading document…</div>';
  try {
    const pdf = await (await loadPdfJs()).getDocument({ url: m.file.url }).promise;
    box.innerHTML = '<div data-pages class="viewer-pages"></div>'; const wrap = box.querySelector('[data-pages]');
    const w = Math.max(320, wrap.clientWidth || 800), dpr = Math.min(2, window.devicePixelRatio || 1);
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i), vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: (w / vp1.width) * dpr });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = '100%'; c.className = 'd-block mb-2 border rounded shadow-sm';
      wrap.append(c); await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    }
  } catch (e) {                                                          // e.g. storage CORS not configured → fall back to a sandboxed viewer
    console.warn('PDF could not be loaded', e);
    box.innerHTML = '<div class="alert alert-warning mb-0"><b>This document could not be displayed.</b><br>The administrator needs to allow the app to read files from storage once (Firebase Storage CORS – see cors.json / README). Please inform your trainer.</div>';
  }
}

function bodyFor(m, alt) {
  const url = m.file?.url, e = ext(m);
  if (!url) return '<div class="alert alert-warning mb-0">No file is attached to this material.</div>';
  if (e === 'pdf') return '<div data-pdf></div>';
  if (OFFICE.includes(e)) return `${frame(alt ? gview(url) : officeUrl(url), m.title)}<div class="small text-muted mt-2">Slides not loading? <a href="#" data-alt>Try the other viewer</a>. For the best experience your trainer can upload the material as a PDF.</div>`;
  if (VIDEO.includes(e)) return `<video src="${esc(url)}" controls controlsList="nodownload noremoteplayback" disablePictureInPicture class="w-100 rounded bg-dark" style="max-height:72vh"></video>`;
  if (IMG.includes(e)) return `<div class="text-center"><img src="${esc(url)}" class="img-fluid rounded" style="max-height:72vh;user-select:none" draggable="false" alt="${esc(m.title)}"></div>`;
  return `<div class="alert alert-info mb-0">This file type (.${esc(e || '?')}) cannot be shown in the browser. Please ask your trainer for a PDF, PPT or video version.</div>`;
}

const blockKeys = e => { if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u'].includes(String(e.key).toLowerCase())) { e.preventDefault(); e.stopPropagation(); } if (e.key === 'PrintScreen') e.preventDefault(); };

/**
 * Opens the viewer. opts.onRead – when given, a "I have read and understood" button is shown; it closes the viewer and calls onRead().
 * opts.note – small extra line under the title. Returns the modal handle.
 */
export function viewMaterial(m, { onRead, note = '' } = {}) {
  const mm = openModal(m.title || 'Learning material', `<div class="small text-muted mb-2">${esc(m.category || '')}${m.version ? ` · Rev ${esc(m.version)}` : ''}${onRead ? ' · Read the whole material, then press “I have read and understood”.' : ''}${note ? ' · ' + esc(note) : ''}</div><div data-v class="viewer-noselect">${bodyFor(m)}</div>`,
    { size: 'xl', footer: `<button class="btn btn-light" data-bs-dismiss="modal">Close</button>${onRead ? '<button class="btn btn-success" data-read><i class="bi bi-check2-circle"></i> I have read and understood</button>' : ''}` });
  const box = mm.el.querySelector('[data-v]');
  document.body.classList.add('viewer-open'); document.addEventListener('keydown', blockKeys, true);
  mm.el.addEventListener('hidden.bs.modal', () => { document.body.classList.remove('viewer-open'); document.removeEventListener('keydown', blockKeys, true); });
  box.addEventListener('contextmenu', e => e.preventDefault());
  box.addEventListener('click', e => { if (e.target.closest('[data-alt]')) { e.preventDefault(); box.innerHTML = bodyFor(m, true); } });
  if (box.querySelector('[data-pdf]')) drawPdf(box, m);
  mm.el.querySelector('[data-read]')?.addEventListener('click', () => { mm.close(); mm.el.addEventListener('hidden.bs.modal', () => onRead(), { once: true }); });
  return mm;
}
