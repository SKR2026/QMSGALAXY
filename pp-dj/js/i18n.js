// Language support: UI translation (dictionary + DOM observer) and exam-language helpers.
// English text is the key; a missing translation simply falls back to English. Add a language = add js/i18n/<code>.js + a row below.
export const LANGS = [['en', 'English'], ['hi', 'हिन्दी'], ['gu', 'ગુજરાતી'], ['mr', 'मराठी'], ['ta', 'தமிழ்'], ['te', 'తెలుగు'], ['kn', 'ಕನ್ನಡ']];
export const langName = c => LANGS.find(l => l[0] === c)?.[1] || c;
const KEY = 'dojo_lang';
let lang = 'en', dict = {};
export const getLang = () => lang;

/** t('Pass mark: {p}%', { p: 70 }) – translate and fill {placeholders} */
export const t = (s, vars) => { let r = (lang !== 'en' && dict[s]) || s; return vars ? r.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : r; };

const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'OPTION', 'CODE', 'PRE']);       // <option> text doubles as its value – never touch
const skipEl = el => SKIP.has(el.tagName) || el.closest?.('[data-no-i18n]');
const ATTRS = ['title', 'placeholder', 'aria-label'];

function text(node) {
  const cur = node.nodeValue; if (!cur || !cur.trim()) return;
  const en = node.__tr !== undefined && cur === node.__tr ? node.__en : cur, key = en.trim(), tr = lang !== 'en' ? dict[key] : null;
  const next = tr ? en.replace(key, () => tr) : en;
  if (next !== cur) node.nodeValue = next;
  if (tr) { node.__en = en; node.__tr = next; } else { node.__en = node.__tr = undefined; }
}
function attrs(el) {
  for (const n of ATTRS) {
    const cur = el.getAttribute(n); if (cur == null) continue;
    const rec = el.__a?.[n], en = rec && rec.tr === cur ? rec.en : cur, tr = lang !== 'en' ? dict[en.trim()] : null, next = tr || en;
    if (next !== cur) el.setAttribute(n, next);
    (el.__a ||= {})[n] = tr ? { en, tr: next } : undefined;
  }
}
function tree(n) {
  if (n.nodeType === 3) { if (n.parentNode && !skipEl(n.parentNode)) text(n); return; }
  if (n.nodeType !== 1 || skipEl(n)) return;
  attrs(n); n.childNodes.forEach(tree);
}

let obs;
function observe() {
  if (obs) return;
  obs = new MutationObserver(ms => {
    for (const m of ms) {
      if (m.type === 'childList') m.addedNodes.forEach(tree);
      else if (m.type === 'characterData') { if (m.target.parentNode && !skipEl(m.target.parentNode)) text(m.target); }
      else if (m.type === 'attributes' && !skipEl(m.target)) attrs(m.target);
    }
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

async function load(l) {
  dict = {}; if (l === 'en') return;
  try { dict = (await import(`./i18n/${l}.js`)).default; } catch (e) { console.warn('language pack missing', l, e); l = 'en'; }
}
/** call once per page, after <body> exists */
export async function initI18n() {
  let l = 'en'; try { l = localStorage.getItem(KEY) || 'en'; } catch { }
  if (!LANGS.some(x => x[0] === l)) l = 'en';
  await load(l); lang = dict && Object.keys(dict).length ? l : 'en';
  document.documentElement.lang = lang; observe(); tree(document.body);
}
export async function setLang(l) {
  if (!LANGS.some(x => x[0] === l)) return;
  await load(l); lang = l; try { localStorage.setItem(KEY, l); } catch { }
  document.documentElement.lang = l; tree(document.body);
}
/** <select> markup with native language names (option text is deliberately not translated) */
export const langOptions = () => LANGS.map(([c, n]) => `<option value="${c}" ${c === lang ? 'selected' : ''}>${n}</option>`).join('');
