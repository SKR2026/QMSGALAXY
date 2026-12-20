// Plant pills | Year pills | Month pills – one bar under the top bar; drives plant isolation and the period filter of list pages
import { state, isSuper, myPlant, plantOpts, plantName } from './state.js';
import { esc } from './ui.js';
import { MONTHS } from './calc.js';

/** pages whose rows carry a date, so Year/Month pills are meaningful there (dashboard, reports and calendar have their own period controls) */
export const PERIOD_PAGES = ['existing', 'planning', 'assessment', 'effectiveness', 'defects'];

export function renderFilterBar(el, pageId, onChange) {
  const cy = new Date().getFullYear(), years = []; for (let y = cy + 1; y >= cy - 4; y--) years.push(y);
  const pill = (grp, v, l, on, extra = '') => `<button type="button" class="fpill ${on ? 'on' : ''}" data-g="${grp}" data-v="${esc(String(v))}" ${extra}>${esc(l)}</button>`;
  const sep = '<span class="fsep" aria-hidden="true"></span>';
  const plants = isSuper()
    ? [pill('plant', 'ALL', 'All Plants', state.plantFilter === 'ALL'), ...plantOpts().map(o => pill('plant', o.v, o.l, state.plantFilter === o.v))].join('')
    : pill('plant', myPlant(), plantName(myPlant()), true, 'disabled');
  const showP = PERIOD_PAGES.includes(pageId);
  el.classList.toggle('d-none', false);
  el.innerHTML = `<div class="fgroup"><span class="flabel"><i class="bi bi-building"></i></span>${plants}</div>` + (showP ? `${sep}
    <div class="fgroup"><span class="flabel"><i class="bi bi-calendar3"></i></span>${pill('year', 'ALL', 'All', state.year === 'ALL')}${years.map(y => pill('year', y, y, state.year === y)).join('')}</div>${sep}
    <div class="fgroup">${pill('month', 'ALL', 'All', state.month === 'ALL')}${MONTHS.map((m, i) => pill('month', i + 1, m, state.month === i + 1)).join('')}</div>` : '');
  el.onclick = e => {
    const b = e.target.closest('.fpill'); if (!b || b.disabled) return;
    const { g, v } = b.dataset;
    if (g === 'plant') state.plantFilter = v;
    else if (g === 'year') state.year = v === 'ALL' ? 'ALL' : Number(v);
    else state.month = v === 'ALL' ? 'ALL' : Number(v);
    onChange(g);
  };
}
