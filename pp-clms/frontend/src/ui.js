// Tiny DOM helper. Text is always set as text, never parsed as HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && typeof v === 'boolean') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export const field = (label, name, value = '', props = {}) => h('label', { class: props.wide ? 'wide' : null }, label,
  props.options
    ? h('select', { name }, props.options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)))
    : h(props.area ? 'textarea' : 'input', { name, type: props.area ? null : props.type || 'text', required: props.required || false, readonly: props.readonly ? 'readonly' : null, value: props.area ? null : String(value ?? '') }, props.area ? String(value ?? '') : null));
export const check = (label, name, checked) => h('label', {}, h('input', { type: 'checkbox', name, checked: Boolean(checked) }), ` ${label}`);
export const values = (form) => Object.fromEntries([...form.elements].filter((e) => e.name).map((e) => [e.name, e.type === 'checkbox' ? e.checked : e.value]));
export const table = (headers, rows, empty = 'Nothing to show yet.') => (rows.length
  ? h('table', {}, h('thead', {}, h('tr', {}, headers.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))))
  : h('p', {}, empty));
export const panel = (title, ...children) => h('section', { class: 'panel' }, title ? h('h3', {}, title) : null, children);
export const pill = (state) => h('span', { class: 'pill', style: `background:${state.color};color:${['#facc15', '#f97316'].includes(state.color) ? '#111' : '#fff'}` }, state.status.replace('_', ' '));
export const bars = (entries) => (entries.length ? entries.map(([label, n, color]) => h('div', { class: 'bar' }, h('span', {}, label), h('span', {}, h('i', { style: `width:${(n / Math.max(1, ...entries.map((e) => e[1]))) * 100}%;${color ? `background:${color}` : ''}` })), h('b', {}, String(n)))) : h('p', {}, 'No data yet.'));
