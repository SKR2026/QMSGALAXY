// "Powered by QMS Galaxy" branding. Uses the logo uploaded in CLMS Settings; until then, the name as text.
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
export const validLogo = (s) => (typeof s === 'string' && LOGO.test(s) ? s : '');

const SITE = 'https://www.qmsgalaxy.com/'; // opened when the logo is clicked

const el = (tag, css, text) => {
  const e = document.createElement(tag);
  e.style.cssText = css;
  if (text) e.textContent = text;
  return e;
};
const wordmark = () => el('span', 'font:700 14px/20px system-ui,sans-serif;letter-spacing:.2px;white-space:nowrap', 'QMS Galaxy');

function fill(box, logo) {
  if (box.dataset.clmsLogo === logo && box.firstChild) return;
  box.dataset.clmsLogo = logo;
  let mark = wordmark();
  if (logo) {
    mark = el('img', 'display:block;width:auto;height:auto;max-width:140px;max-height:40px;margin:0;padding:5px 8px;box-sizing:border-box;background:#fff;border-radius:8px');
    mark.alt = 'QMS Galaxy';
    mark.onerror = () => mark.replaceWith(wordmark()); // e.g. the app's CSP blocks data: images
    mark.src = logo;
  }
  // Inline styles stop the host app's link styles (padding, colour, underline) from applying.
  const link = el('a', 'display:block;width:auto;margin:0;padding:0;background:none;border:0;color:inherit;text-decoration:none;cursor:pointer');
  link.href = link.title = SITE;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.append(mark);
  box.replaceChildren(el('span', 'font:500 10px/14px system-ui,sans-serif;letter-spacing:1.2px;text-transform:uppercase;opacity:.65', 'Powered by'), link);
}

// Text colour is inherited, so it reads on both light login cards and dark sidebars.
export function poweredBy(logo) {
  const box = el('div', 'display:flex;flex-direction:column;align-items:center;gap:4px;width:100%;box-sizing:border-box;margin:14px 0 0;padding:10px 4px 2px;border-top:1px solid rgba(128,128,128,.25);text-align:center;flex:0 0 auto;grid-column:1/-1');
  box.setAttribute('data-clms-powered', '');
  fill(box, validLogo(logo));
  return box;
}

const SLOT = '[data-clms-brand-slot]';
const SIDEBAR = '[data-clms-sidebar],aside,.sidebar,#sidebar';
const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
const all = (selector) => { try { return [...document.querySelectorAll(selector)]; } catch { return []; } };

function loginBoxes(selector) {
  if (selector) return all(selector);
  // Exactly one visible password box = a sign-in screen (two or more = sign-up or change password).
  const inputs = all('input[type=password]').filter(shown);
  if (inputs.length !== 1) return [];
  const form = inputs[0].closest('form');
  if (form) return [form];
  for (let e = inputs[0].parentElement, i = 0; e && e !== document.body && i < 4; e = e.parentElement, i += 1) {
    if (e.querySelector('button,input[type=submit]')) return [e];
  }
  return [];
}

function sidebars(selector) {
  if (selector) return all(selector);
  // Only a tall, narrow column on the left edge counts, so information panels are left alone.
  return all(SIDEBAR).filter((e) => {
    const r = e.getBoundingClientRect();
    return shown(e) && r.left <= 8 && r.width >= 120 && r.width <= Math.max(360, window.innerWidth * 0.5) && r.height >= window.innerHeight * 0.6;
  }).filter((e, _, list) => !list.some((o) => o !== e && o.contains(e)));
}

// Adds the branding to the app's login window and sidebar, and keeps it there as screens change.
export function createBranding({ login, sidebar, enabled = true } = {}) {
  if (!enabled) return { update() {}, destroy() {} };
  const mine = new Set();
  let logo = '';
  let frame = 0;

  function place() {
    frame = 0;
    const slots = all(SLOT);
    const targets = new Set(slots.length ? slots : [...loginBoxes(login), ...sidebars(sidebar)]);
    for (const box of mine) {
      if (!box.isConnected || !targets.has(box.parentElement)) { box.remove(); mine.delete(box); } else fill(box, logo);
    }
    for (const target of targets) {
      if (target.querySelector('[data-clms-powered]')) continue;
      const box = poweredBy(logo);
      const cs = getComputedStyle(target);
      if (cs.display.includes('flex') && cs.flexDirection.startsWith('column')) box.style.marginTop = 'auto';
      else if (cs.display.includes('flex')) box.style.flexBasis = '100%';
      mine.add(box);
      target.appendChild(box);
    }
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  window.addEventListener('resize', schedule);

  return {
    update(next) { logo = validLogo(next); place(); },
    destroy() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      mine.forEach((b) => b.remove());
      mine.clear();
    },
  };
}
