// In-app viewer for learning material: read online, no download link, no new tab.
// (A browser can never be made 100% download-proof – the file is still sent to the screen – but the download buttons, links and right-click menu are removed.)
import { esc, openModal } from '../ui.js';

const ext = m => ((m.file?.name || m.file?.path || '').split('.').pop() || '').toLowerCase();
const OFFICE = ['ppt', 'pptx', 'pps', 'ppsx', 'doc', 'docx', 'xls', 'xlsx'], VIDEO = ['mp4', 'webm', 'ogg', 'mov', 'm4v'], IMG = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'];
const H = 'height:72vh';

function bodyFor(m, alt) {
  const url = m.file?.url, e = ext(m);
  if (!url) return '<div class="alert alert-warning mb-0">No file is attached to this material.</div>';
  if (e === 'pdf') return `<iframe src="${esc(url)}#toolbar=0&navpanes=0&scrollbar=1&view=FitH" class="w-100 border-0 rounded" style="${H}" title="${esc(m.title)}"></iframe>`;
  if (OFFICE.includes(e)) {
    const src = alt ? `https://docs.google.com/gview?embedded=1&url=${encodeURIComponent(url)}` : `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`;
    return `<iframe src="${src}" class="w-100 border-0 rounded" style="${H}" title="${esc(m.title)}" allowfullscreen></iframe>
      <div class="small text-muted mt-2">Slides not loading? <a href="#" data-alt>Try the other viewer</a></div>`;
  }
  if (VIDEO.includes(e)) return `<video src="${esc(url)}" controls controlsList="nodownload noremoteplayback" disablePictureInPicture class="w-100 rounded bg-dark" style="max-height:72vh"></video>`;
  if (IMG.includes(e)) return `<div class="text-center"><img src="${esc(url)}" class="img-fluid rounded" style="max-height:72vh" draggable="false" alt="${esc(m.title)}"></div>`;
  return `<div class="alert alert-info mb-0">This file type (.${esc(e || '?')}) cannot be shown in the browser. Please ask your trainer for a PDF, PPT or video version.</div>`;
}

/**
 * Opens the viewer. opts.onRead – when given, a "I have read and understood" button is shown (employee flow); it closes the viewer and calls onRead().
 * Returns the modal handle.
 */
export function viewMaterial(m, { onRead } = {}) {
  const m2 = openModal(m.title || 'Learning material', `<div class="small text-muted mb-2">${esc(m.category || '')}${m.version ? ` · Rev ${esc(m.version)}` : ''}${onRead ? ' · Read the whole material, then press “I have read and understood” at the bottom.' : ''}</div><div data-v>${bodyFor(m)}</div>`,
    { size: 'xl', footer: `<button class="btn btn-light" data-bs-dismiss="modal">Close</button>${onRead ? '<button class="btn btn-success" data-read><i class="bi bi-check2-circle"></i> I have read and understood</button>' : ''}` });
  const box = m2.el.querySelector('[data-v]');
  box.addEventListener('contextmenu', e => e.preventDefault());                    // no right-click "save as"
  box.addEventListener('click', e => { if (e.target.closest('[data-alt]')) { e.preventDefault(); box.innerHTML = bodyFor(m, true); } });
  m2.el.querySelector('[data-read]')?.addEventListener('click', () => { m2.close(); m2.el.addEventListener('hidden.bs.modal', () => onRead(), { once: true }); });
  return m2;
}
