// CLMS header badge. Rule above all: never cover or move existing content. No safe space = hidden.
const GAP = 8;
const HEIGHT = 24;
const REPLACED = 'img,svg,canvas,video,iframe,input,button,select,textarea,a,label,summary,progress,meter,object,embed,hr,[role=button],[onclick]';

const visible = (cs) => cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
const painted = (cs) => cs.backgroundImage !== 'none'
  || !/^(transparent|rgba\(.*,\s*0\))$/.test(cs.backgroundColor)
  || (parseFloat(cs.borderTopWidth) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) > 0)
  || cs.boxShadow !== 'none';
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// Rectangles of everything inside `header` that a badge must avoid. null = cannot be sure.
export function obstaclesIn(header, ignore) {
  const out = [];
  const box = header.getBoundingClientRect();
  const area = box.width * box.height;
  let unsure = false;
  const add = (r) => { if (r.width > 0.5 && r.height > 0.5) out.push(r); };
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child === ignore) continue;
      if (child.nodeType === 3) {
        if (!child.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(child);
        for (const r of range.getClientRects()) add(r);
        continue;
      }
      if (child.nodeType !== 1) continue;
      const cs = getComputedStyle(child);
      if (cs.display === 'none') continue;
      const r = child.getBoundingClientRect();
      const backdrop = r.width * r.height >= area * 0.9;
      const custom = child.tagName.includes('-');
      if (visible(cs)) {
        const pseudo = ['::before', '::after'].map((p) => getComputedStyle(child, p).content).filter((c) => c !== 'none' && c !== 'normal');
        if (child.matches(REPLACED) || (!backdrop && (painted(cs) || pseudo.length || custom))) add(r);
        else if (backdrop && pseudo.some((c) => c !== '""')) unsure = true;
      }
      if (child.shadowRoot) walk(child.shadowRoot);
      else if (custom && !child.childNodes.length && backdrop) unsure = true;
      if (!child.matches('svg,select,textarea')) walk(child);
    }
  };
  if (['::before', '::after'].some((p) => !['none', 'normal', '""'].includes(getComputedStyle(header, p).content))) return null;
  if (header.shadowRoot) walk(header.shadowRoot);
  walk(header);
  return unsure ? null : out;
}

// Pure geometry: find a w x HEIGHT spot inside `box` that clears every obstacle.
export function findSpot(box, obstacles, w, align = 'right', h = HEIGHT) {
  if (box.height < h) return null;
  const mid = box.top + (box.height - h) / 2;
  const tops = [mid, ...obstacles.map((o) => o.top + o.height / 2 - h / 2), box.top + 2, box.bottom - h - 2]
    .filter((t) => t >= box.top && t + h <= box.bottom);
  for (const top of tops) {
    const blocked = obstacles
      .filter((o) => o.top < top + h + 1 && o.bottom > top - 1)
      .map((o) => [o.left - GAP, o.right + GAP])
      .sort((a, b) => a[0] - b[0]);
    const gaps = [];
    let x = box.left + GAP;
    for (const [l, r] of blocked) {
      if (l - x >= w) gaps.push([x, l]);
      x = Math.max(x, r);
    }
    if (box.right - GAP - x >= w) gaps.push([x, box.right - GAP]);
    if (!gaps.length) continue;
    const centre = box.left + box.width / 2;
    if (align === 'left') return { left: gaps[0][0], top };
    if (align === 'center') {
      const spots = gaps.map(([a, b]) => Math.min(Math.max(centre - w / 2, a), b - w));
      spots.sort((a, b) => Math.abs(a + w / 2 - centre) - Math.abs(b + w / 2 - centre));
      return { left: spots[0], top };
    }
    return { left: gaps[gaps.length - 1][1] - w, top };
  }
  return null;
}

function makeHost() {
  const host = document.createElement('clms-badge');
  // pointer-events:none means the badge can never intercept a click.
  host.style.cssText = 'all:initial;display:inline-block;flex:none;pointer-events:none;white-space:nowrap;line-height:0';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<span role="status" style="display:inline-block;box-sizing:border-box;height:${HEIGHT}px;line-height:${HEIGHT}px;padding:0 10px;border-radius:12px;font:600 12px/${HEIGHT}px system-ui,sans-serif;white-space:nowrap"></span>`;
  return { host, label: root.querySelector('span') };
}

const darkText = new Set(['#facc15', '#f97316']);
const snapshotRects = (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
const moved = (a, b) => a.some((r, i) => r.some((n, j) => Math.abs(n - b[i][j]) > 0.5));

export function createBadge(options = {}) {
  const { host, label } = makeHost();
  let data = null;
  let frame = 0;

  const hide = () => { host.remove(); };

  function paint(text) {
    label.textContent = text;
    label.style.background = data.color;
    label.style.color = darkText.has(data.color) ? '#111827' : '#fff';
    label.title = data.text;
    label.setAttribute('aria-label', data.text);
  }

  // Put the badge in a slot the app provides; withdraw it if anything moves or overlaps.
  function placeInSlot(slot, variants) {
    const header = slot.closest('header,[role=banner]') || slot.parentElement || slot;
    hide();
    for (const text of variants) {
      const els = [header, ...header.querySelectorAll('*')];
      const before = snapshotRects(els);
      const obstacles = obstaclesIn(header, host);
      const widthBefore = document.documentElement.scrollWidth;
      host.style.position = 'static';
      paint(text);
      slot.appendChild(host);
      const r = host.getBoundingClientRect();
      const s = slot.getBoundingClientRect();
      const h = header.getBoundingClientRect();
      const inside = r.width > 0 && r.left >= Math.max(h.left, 0) - 0.5 && r.right <= Math.min(h.right, document.documentElement.clientWidth) + 0.5
        && r.top >= h.top - 0.5 && r.bottom <= h.bottom + 0.5 && (s.width === 0 || r.right <= s.right + 0.5);
      // The slot itself may legitimately change size; nothing else may.
      const others = els.map((e, i) => [e, i]).filter(([e]) => e !== slot && !e.contains(slot));
      const after = snapshotRects(els);
      const shifted = moved(others.map(([, i]) => before[i]), others.map(([, i]) => after[i]))
        || Math.abs(before[0][3] - after[0][3]) > 0.5 || document.documentElement.scrollWidth > widthBefore;
      if (inside && !shifted && !(obstacles || []).some((o) => overlaps(r, o))) return true;
      hide();
    }
    return false;
  }

  // No slot: float over a measured blank area, outside the header's DOM so its layout is untouched.
  function placeAuto(header, variants, align) {
    hide();
    const box = header.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    if (!box.width || !visible(getComputedStyle(header))) return false;
    const obstacles = obstaclesIn(header, host);
    if (!obstacles) return false;
    const area = { left: Math.max(box.left, 0), right: Math.min(box.right, vw), top: box.top, bottom: box.bottom, height: box.height };
    area.width = area.right - area.left;
    for (const text of variants) {
      paint(text);
      host.style.position = 'absolute';
      host.style.left = '0px';
      host.style.top = '0px';
      let z = 1;
      for (let e = header; e; e = e.parentElement) z = Math.max(z, (parseInt(getComputedStyle(e).zIndex, 10) || 0) + 1);
      host.style.zIndex = String(z);
      document.body.appendChild(host);
      const zero = host.getBoundingClientRect();
      const spot = findSpot(area, obstacles, Math.ceil(zero.width), align);
      if (!spot) { hide(); continue; }
      // Anything else on top here (modal, dropdown, floating widget) means: do not draw.
      const clear = [0.02, 0.25, 0.5, 0.75, 0.98].every((fx) => [0.1, 0.5, 0.9].every((fy) => {
        const hit = document.elementFromPoint(spot.left + zero.width * fx, spot.top + zero.height * fy);
        return hit && header.contains(hit);
      }));
      if (!clear) { hide(); continue; }
      host.style.left = `${spot.left - zero.left}px`;
      host.style.top = `${spot.top - zero.top}px`;
      return true;
    }
    return false;
  }

  function place() {
    frame = 0;
    if (!data || data.enabled === false) return hide();
    const cfg = { align: data.align, slot: data.slot, header: data.header };
    for (const [k, val] of Object.entries(options)) if (val) cfg[k] = val;
    const variants = [data.text, data.shortText].filter(Boolean);
    try {
      const slot = document.querySelector(cfg.slot || '[data-clms-badge-slot]');
      if (slot) return placeInSlot(slot, variants);
      if (cfg.slot) return hide(); // a configured slot that is missing: stay hidden
      const header = document.querySelector(cfg.header || 'header,[role=banner]');
      return header ? placeAuto(header, variants, cfg.align) : hide();
    } catch (e) {
      console.warn('[CLMS] badge hidden:', e.message);
      return hide();
    }
  }

  const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };
  const ours = (m) => m.target === host || (m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every((n) => n === host));
  const observer = new MutationObserver((list) => { if (!list.every(ours)) schedule(); });
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  const events = [['resize', window], ['scroll', window], ['load', document], ['transitionend', document], ['animationend', document]];
  events.forEach(([n, t]) => t.addEventListener(n, schedule, true));
  document.fonts?.ready.then(schedule);
  const timer = setInterval(schedule, 2000); // catches changes no event reports (canvas text, CSS-only menus)

  return {
    update(next) { data = next; place(); },
    refresh: place,
    get visible() { return host.isConnected; },
    element: host,
    destroy() {
      data = null;
      observer.disconnect();
      clearInterval(timer);
      cancelAnimationFrame(frame);
      events.forEach(([n, t]) => t.removeEventListener(n, schedule, true));
      hide();
    },
  };
}
