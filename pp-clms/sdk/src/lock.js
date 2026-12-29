// The full-lock screen. Drawn in a shadow root so the host app's CSS cannot distort it.
import { poweredBy } from '../../shared-components/brand.js';

const TITLES = { expired: 'License Expired', suspended: 'License Suspended', revoked: 'License Revoked' };
const MESSAGES = { expired: 'This application\'s license has expired.', suspended: 'This application\'s license is suspended.', revoked: 'This application\'s license has been revoked.' };

const CSS = `
.wrap{margin:auto;width:100%;max-width:440px;box-sizing:border-box;background:#fff;color:#1f2937;border:2px solid #dc2626;border-radius:24px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.45),0 0 0 8px rgba(220,38,38,.18);text-align:center;font:400 16px/1.6 system-ui,sans-serif}
.band{height:8px;background:linear-gradient(90deg,#991b1b,#ef4444,#991b1b)}
.body{padding:32px 32px 24px}
.icon{width:88px;height:88px;margin:0 auto 20px;border-radius:26px;display:flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#ef4444,#b91c1c);box-shadow:0 10px 24px rgba(185,28,28,.4),0 0 0 10px #fee2e2}
h1{margin:0 0 8px;font-size:26px;line-height:1.25;color:#b91c1c}
p{margin:0}
.help{margin:18px 0 0;padding:12px 16px;border:1px solid #fecaca;border-radius:14px;background:#fef2f2;color:#991b1b;font-weight:600}
@media(max-width:420px){.body{padding:24px 18px 18px}h1{font-size:22px}}
`;

const node = (tag, className, text) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};

function padlock() {
  const make = (tag, attrs) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    return e;
  };
  const svg = make('svg', { width: 48, height: 48, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' });
  svg.append(
    make('path', { d: 'M7.5 11V7.5a4.5 4.5 0 0 1 9 0V11', stroke: '#fff', 'stroke-width': 2.2, 'stroke-linecap': 'round' }),
    make('rect', { x: 4.5, y: 10.5, width: 15, height: 11, rx: 3, fill: '#fff' }),
    make('circle', { cx: 12, cy: 15, r: 1.7, fill: '#b91c1c' }),
    make('path', { d: 'M12 15.5v2.6', stroke: '#b91c1c', 'stroke-width': 1.6, 'stroke-linecap': 'round' }),
  );
  return svg;
}

export function lockScreen(status, logo) {
  const title = TITLES[status] || 'License Unavailable';
  const message = MESSAGES[status] || 'License unavailable.';
  const host = node('div');
  host.id = 'clms-lock';
  host.setAttribute('role', 'alertdialog');
  host.setAttribute('aria-modal', 'true');
  host.setAttribute('aria-label', `${title}. ${message} Please contact your administrator.`);
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;display:flex;overflow:auto;padding:24px;box-sizing:border-box;background:radial-gradient(circle at 50% 30%,#5f1420,#1c070b 72%)';
  const card = node('div', 'wrap');
  const body = node('div', 'body');
  const icon = node('div', 'icon');
  icon.append(padlock());
  body.append(icon, node('h1', '', title), node('p', '', message), node('p', 'help', 'Please contact your administrator.'), poweredBy(logo));
  card.append(node('div', 'band'), body);
  host.attachShadow({ mode: 'open' }).append(node('style', '', CSS), card);
  return host;
}
