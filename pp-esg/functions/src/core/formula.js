'use strict';
// Small arithmetic parser for KPI formulas. No eval(). Supports + - * / ( ), numbers and input keys.
const { bad } = require('./util');

function tokenize(expr) {
  const tokens = String(expr).match(/\s*([A-Za-z_]\w*|\d+(?:\.\d+)?|[()+\-*/])|\s*(\S)/g) || [];
  return tokens.map((t) => t.trim()).filter(Boolean);
}

function compile(expr) {
  const t = tokenize(expr);
  const vars = new Set();
  let i = 0;
  const peek = () => t[i];
  function expression() {
    let node = term();
    while (peek() === '+' || peek() === '-') {
      const op = t[i++], l = node, r = term();
      node = op === '+' ? (v) => l(v) + r(v) : (v) => l(v) - r(v);
    }
    return node;
  }
  function term() {
    let node = factor();
    while (peek() === '*' || peek() === '/') {
      const op = t[i++], l = node, r = factor();
      node = op === '*' ? (v) => l(v) * r(v) : (v) => l(v) / r(v);
    }
    return node;
  }
  function factor() {
    const tok = t[i++];
    if (tok === undefined) throw bad('Formula ends unexpectedly.');
    if (tok === '(') {
      const node = expression();
      if (t[i++] !== ')') throw bad('Formula has an unmatched bracket.');
      return node;
    }
    if (tok === '-') { const n = factor(); return (v) => -n(v); }
    if (/^\d/.test(tok)) { const c = Number(tok); return () => c; }
    if (/^[A-Za-z_]/.test(tok)) { vars.add(tok); return (v) => v[tok]; }
    throw bad(`Formula contains an unexpected "${tok}".`);
  }
  const root = expression();
  if (i < t.length) throw bad(`Formula contains an unexpected "${t[i]}".`);
  return {
    vars: [...vars],
    evaluate(values) {
      const r = root(values);
      return Number.isFinite(r) ? Math.round(r * 1e4) / 1e4 : null; // divide by zero -> null
    },
  };
}
module.exports = { compile };
