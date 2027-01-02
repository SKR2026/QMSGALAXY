// Sankey drawing: boxes in columns joined by ribbons whose thickness shows the amount.
import { html, show } from './ui.js';

const PALETTE = ['#2e7d5a', '#2563aa', '#d69e00', '#7048a8', '#c2410c', '#0f766e', '#be185d', '#4d7c0f', '#64748b', '#92400e'];

// The gap leaves room for a two-line label beside even the thinnest box.
export function layout(links, width, height, gap = 28) {
  const nodes = new Map();
  const node = (name) => nodes.get(name) || nodes.set(name, { name, in: [], out: [], level: 0 }).get(name);
  for (const l of links) { const link = { ...l, s: node(l.from), t: node(l.to) }; link.s.out.push(link); link.t.in.push(link); }
  // A node sits one column after its furthest source (the flows never loop).
  for (let i = 0; i < nodes.size; i++) for (const n of nodes.values()) for (const l of n.out) l.t.level = Math.max(l.t.level, n.level + 1);
  const columns = [];
  for (const n of nodes.values()) {
    const total = (list) => list.reduce((a, l) => a + l.value, 0);
    n.value = Math.max(total(n.in), total(n.out));
    (columns[n.level] ||= []).push(n);
  }
  const scale = Math.min(...columns.map((col) => (height - gap * (col.length - 1)) / col.reduce((a, n) => a + n.value, 0)));
  columns.forEach((col, i) => {
    let y = (height - col.reduce((a, n) => a + n.value * scale, 0) - gap * (col.length - 1)) / 2;
    for (const n of col.sort((a, b) => b.value - a.value)) {
      Object.assign(n, { x: columns.length > 1 ? (i * width) / (columns.length - 1) : 0, y, h: Math.max(1, n.value * scale) });
      y += n.h + gap;
    }
  });
  const all = [...nodes.values()];
  for (const n of all) {
    let out = n.y, into = n.y;
    for (const l of n.out.sort((a, b) => a.t.y - b.t.y)) { l.w = l.value * scale; l.y0 = out + l.w / 2; out += l.w; }
    for (const l of n.in.sort((a, b) => a.s.y - b.s.y)) { const w = l.value * scale; l.y1 = into + w / 2; into += w; }
  }
  return { nodes: all, links: all.flatMap((n) => n.out), columns: columns.length };
}

export function sankey(links, unit) {
  const W = 900, side = 190, box = 14, H = Math.max(260, links.length * 34);
  const g = layout(links, W - side * 2 - box, H);
  const colour = new Map(g.nodes.map((n, i) => [n.name, PALETTE[i % PALETTE.length]]));
  return html`<div class="sankey"><svg viewBox="0 0 ${W} ${H + 20}" width="100%" role="img" aria-label="Flow diagram in ${unit}"><g transform="translate(${side},10)">
    ${g.links.map((l) => {
    const x0 = l.s.x + box, x1 = l.t.x, mid = (x0 + x1) / 2;
    return html`<path d="M${x0},${l.y0} C${mid},${l.y0} ${mid},${l.y1} ${x1},${l.y1}" fill="none" stroke="${colour.get(l.s.name)}" stroke-opacity="0.35" stroke-width="${Math.max(1, l.w)}"><title>${l.from} to ${l.to}: ${show(l.value)} ${unit}</title></path>`;
  })}
    ${g.nodes.map((n) => {
    const left = n.level === 0, x = left ? n.x - 8 : n.x + box + 8, y = n.y + n.h / 2;
    return html`<rect x="${n.x}" y="${n.y}" width="${box}" height="${n.h}" rx="2" fill="${colour.get(n.name)}"/>
      <text x="${x}" y="${y - 2}" text-anchor="${left ? 'end' : 'start'}">${n.name.slice(0, 30)}</text>
      <text x="${x}" y="${y + 11}" text-anchor="${left ? 'end' : 'start'}" class="amount">${show(n.value)} ${unit}</text>`;
  })}</g></svg></div>`;
}
