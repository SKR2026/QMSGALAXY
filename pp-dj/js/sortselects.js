// Keeps the options of every dropdown in the app in alphabetical order – including ones drawn later (modals, dependent lists).
// Placeholders ("— select —", "All…") stay on top and "Other…" stays at the bottom.
// Lists whose order carries a meaning are left alone: months, years / numbers, priority and competency levels.
import { competencyScale } from './state.js';

const MONTH = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(\s+\d{2,4})?$/i;
const isTop = o => o.value === '' || o.value === 'ALL' || /^(all\b|—|-{2})/i.test(o.text.trim()) || /:\s*all$/i.test(o.text.trim());
const isBottom = o => o.value === '__other' || /^others?\b/i.test(o.text.trim());
const cmp = (a, b) => a.text.trim().localeCompare(b.text.trim(), undefined, { sensitivity: 'base', numeric: true });

function ranked(list) {
  if (!list.length) return true;
  const t = list.map(o => o.text.trim());
  const levels = competencyScale().map(l => l.name.toLowerCase()).concat('not assessed');
  return t.every(x => MONTH.test(x)) || t.every(x => /^(FY\s*)?\d/i.test(x)) || t.every(x => /^(high|medium|low)$/i.test(x))
    || t.every(x => levels.includes(x.toLowerCase()) || /^level \d/i.test(x));
}

function sortGroup(parent) {
  const all = [...parent.children].filter(c => c.tagName === 'OPTION');
  const mid = all.filter(o => !isTop(o) && !isBottom(o));
  if (mid.length < 2 || ranked(mid)) return;
  const want = [...all.filter(isTop), ...[...mid].sort(cmp), ...all.filter(o => !isTop(o) && isBottom(o))];
  if (want.every((o, i) => o === all[i])) return;                // already in order (also stops the observer looping)
  const after = all[all.length - 1].nextSibling;                 // option groups that follow stay after the plain options
  want.forEach(o => parent.insertBefore(o, after));
}

export function sortSelect(sel) {
  const chosen = [...sel.options].filter(o => o.selected), single = !sel.multiple, index = sel.selectedIndex;
  [sel, ...sel.querySelectorAll('optgroup')].forEach(sortGroup);
  if (single) { if (index >= 0 && chosen[0]) chosen[0].selected = true; else sel.selectedIndex = -1; }
  else [...sel.options].forEach(o => o.selected = chosen.includes(o));
}

export function watchSelects(root = document.body) {
  root.querySelectorAll('select').forEach(sortSelect);
  new MutationObserver(records => {
    const hit = new Set();
    for (const r of records) {
      const own = r.target.closest?.('select'); if (own) hit.add(own);
      r.addedNodes.forEach(n => { if (n.nodeType !== 1) return; if (n.tagName === 'SELECT') hit.add(n); else n.querySelectorAll?.('select').forEach(s => hit.add(s)); });
    }
    hit.forEach(sortSelect);
  }).observe(root, { childList: true, subtree: true });
}
