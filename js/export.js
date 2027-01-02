// Excel / PDF of whatever the open screen lists. The file is built and logged on the server.
import { api } from './backend.js';
import { state, download, run, toast } from './ui.js';

const clean = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();
// Plain figures go to Excel as numbers. Codes with a leading zero stay as text.
const cell = (node) => {
  const text = [...node.childNodes].map((n) => n.textContent.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');
  return /^-?(0|[1-9][\d,]*)(\.\d+)?$/.test(text) ? Number(text.replace(/,/g, '')) : text;
};

// Columns without a heading hold tick boxes and buttons, so they are left out.
function fromTable(t, title) {
  const heads = [...t.querySelectorAll('thead th')].map(clean);
  const keep = heads.map((h, i) => (h ? i : -1)).filter((i) => i >= 0);
  return { name: clean(t.closest('.card, details')?.querySelector('h2, summary')) || title, head: keep.map((i) => heads[i]),
    body: [...t.querySelectorAll('tbody tr')].map((tr) => keep.map((i) => cell(tr.cells[i]))) };
}

export function fromScreen(holder, title) {
  const sections = [];
  const stats = [...holder.querySelectorAll('.card.stat')].map((s) => [clean(s.querySelector('span')), clean(s.querySelector('b'))]);
  if (stats.length) sections.push({ name: 'Summary', head: ['Item', 'Value'], body: stats });
  const kpis = [...holder.querySelectorAll('.card.kpi')].map((card) => [clean(card.querySelector('h2 small')),
    clean(card.querySelector('h2')).replace(clean(card.querySelector('h2 small')), '').trim(), clean(card.querySelector('.now')),
    clean(card.querySelector('.khead > div > span.note')), [...card.querySelectorAll('.tags .pill')].map(clean).join(', ')]);
  if (kpis.length) sections.push({ name: 'KPIs', head: ['Code', 'KPI', 'Latest value', 'Details', 'Standing'], body: kpis });
  holder.querySelectorAll('table').forEach((t) => sections.push(fromTable(t, title)));
  return sections;
}

// What the person has selected on the screen, printed under the heading.
const selection = (holder) => [
  ...[...holder.querySelectorAll('.pillrow button.on')].map(clean),
  ...[...holder.querySelectorAll('.filters label')].map((label) => {
    const field = label.querySelector('select, input');
    const value = field?.tagName === 'SELECT' ? clean(field.selectedOptions[0]) : field?.value;
    return value ? `${clean(label.childNodes[0])}: ${value}` : '';
  }),
].filter(Boolean).join(', ');

export const canExport = (holder) => !!(holder.exportData || holder.querySelector('table, .card.stat, .card.kpi'));

export function exportScreen(button, holder, title, format) {
  return run(button, async () => {
    const sections = holder.exportData ? await holder.exportData() : fromScreen(holder, title);
    if (!sections.some((s) => s.body.length)) { toast('Nothing to export on this screen.', true); return; }
    download(await api('table.export', { format, title, selection: selection(holder), demo: state.demo, sections }));
  });
}
