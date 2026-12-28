// HTML version of the license notification. Tables and inline styles only, because mail apps ignore most CSS.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Same colours as the license badge. `tint` and `ink` are the matching pale background and readable text.
const THEMES = {
  '#15803d': { on: '#ffffff', tint: '#f0fdf4', ink: '#166534' },
  '#facc15': { on: '#111827', tint: '#fefce8', ink: '#854d0e' },
  '#f97316': { on: '#111827', tint: '#fff7ed', ink: '#9a3412' },
  '#dc2626': { on: '#ffffff', tint: '#fef2f2', ink: '#991b1b' },
  '#6b7280': { on: '#ffffff', tint: '#f3f4f6', ink: '#374151' },
};

export function renderEmail(card) {
  const color = THEMES[card.color] ? card.color : '#6b7280';
  const t = THEMES[color];
  const font = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
  const rows = [
    ['Company Name', card.company],
    ['Application Name', card.application],
    ['License ID', card.licenseId],
    ['Current License Status', card.status.charAt(0).toUpperCase() + card.status.slice(1)],
    ['License Expiry Date', card.expiry],
    ['Remaining Validity', card.validity],
  ].map(([label, value], i) => {
    const line = i ? 'border-top:1px solid #e5e7eb;' : '';
    return `<tr><td valign="top" style="${font}${line}padding:12px 16px;font-size:13px;color:#6b7280;width:42%">${label}</td>`
      + `<td valign="top" style="${font}${line}padding:12px 16px;font-size:14px;font-weight:600;color:#111827;word-break:break-word">${esc(value)}</td></tr>`;
  }).join('');

  const instructions = card.instructions ? `
<tr><td style="padding:0 28px 24px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${t.tint};border-radius:12px;border-collapse:separate">
    <tr><td style="${font}padding:16px 18px;border-left:4px solid ${color};border-radius:12px">
      <div style="font-size:13px;font-weight:700;color:${t.ink};padding-bottom:6px">Renewal Instructions</div>
      <div style="font-size:14px;line-height:21px;color:#1f2937">${esc(card.instructions).replace(/\r?\n/g, '<br>')}</div>
    </td></tr>
  </table>
</td></tr>` : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f1f5f9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:18px;border-collapse:separate;text-align:left">
<tr><td bgcolor="${color}" style="${font}background-color:${color};color:${t.on};padding:24px 28px;border-radius:17px 17px 0 0">
  <div style="font-size:11px;font-weight:700;letter-spacing:1.5px">CLMS LICENSE NOTICE</div>
  <div style="font-size:22px;line-height:29px;font-weight:700;padding-top:8px">${esc(card.headline)}</div>
  <div style="font-size:14px;padding-top:4px">${esc(card.application)} &middot; ${esc(card.company)}</div>
</td></tr>
<tr><td style="padding:22px 28px 16px">
  <span style="${font}display:inline-block;background-color:${color};color:${t.on};font-size:13px;font-weight:700;padding:7px 18px;border-radius:999px">${esc(card.status.toUpperCase())}</span>
</td></tr>
<tr><td style="padding:0 28px 20px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:12px;border-collapse:separate">${rows}</table>
</td></tr>${instructions}
<tr><td style="${font}border-top:1px solid #e5e7eb;padding:14px 28px 18px;font-size:12px;color:#6b7280">This is an automatic message from the Centralized Licensing Management System.</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}
