// Branding logo: stored as a small PNG data-URL in systemSettings/branding (public-read so the login page can show it).
import { db, doc, getDoc } from './fb.js';

const KEY = 'dojo_logo';
export const cachedLogo = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
const remember = v => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { } };

export async function fetchLogo() {
  try { const s = await getDoc(doc(db, 'systemSettings', 'branding')); const v = s.exists() ? s.data().logo || '' : ''; remember(v); return v; }
  catch { return cachedLogo(); }
}
export const setCachedLogo = remember;

/** logo + certificate company / signatories (systemSettings/branding is public-read, so the exam and verify pages get it too) */
export async function fetchBranding() {
  try { const s = await getDoc(doc(db, 'systemSettings', 'branding')); const v = s.exists() ? s.data() : {}; return { ...v, logo: v.logo || '' }; }
  catch { return { logo: cachedLogo() }; }
}

/** Fill every [data-logo] image / holder on the page. Holders keep their fallback icon when there is no logo. */
export function applyLogo(src) {
  document.querySelectorAll('[data-logo]').forEach(h => {
    const img = h.querySelector('img.brand-logo'), fb = h.querySelector('.brand-fallback');
    if (src) { if (img) { img.src = src; img.classList.remove('d-none'); } fb?.classList.add('d-none'); h.classList.add('has-logo'); }
    else { img?.classList.add('d-none'); fb?.classList.remove('d-none'); h.classList.remove('has-logo'); }
  });
}

/** Resize an uploaded image to fit 480×160 and return a PNG data-URL (keeps transparency). Throws a readable error. */
export function logoFromFile(file, maxW = 480, maxH = 160) {
  return new Promise((res, rej) => {
    if (!file) return rej(new Error('Choose an image first.'));
    if (!/^image\/(png|jpe?g|webp|gif|svg\+xml)$/.test(file.type)) return rej(new Error('Use a PNG, JPG, WEBP, GIF or SVG image.'));
    if (file.size > 5 * 1024 * 1024) return rej(new Error('Image is larger than 5 MB.'));
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const w0 = img.naturalWidth || maxW, h0 = img.naturalHeight || maxH, k = Math.min(1, maxW / w0, maxH / h0) || 1;
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      const out = c.toDataURL('image/png');
      out.length > 600000 ? rej(new Error('Image is too detailed – use a simpler logo.')) : res(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read this image.')); };
    img.src = url;
  });
}
