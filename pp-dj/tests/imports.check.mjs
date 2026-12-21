// Verifies every named import from a LOCAL module is actually exported (catches typos that only fail at runtime in the browser)
import fs from 'fs'; import path from 'path';
const root = new URL('../public/js/', import.meta.url).pathname;
const files = []; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') && files.push(path.join(d, e.name))); walk(root);
const exportsOf = f => { const s = fs.readFileSync(f, 'utf8'), out = new Set();
  for (const m of s.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/g)) out.add(m[1]);
  // `export const A = 1, B = 2;` declares both names: scan the declaration for further top-level `, name =` parts
  for (const m of s.matchAll(/export\s+(?:const|let)\s+/g)) { let i = m.index + m[0].length, depth = 0, start = i; const decl = [];
    for (; i < s.length; i++) { const c = s[i]; if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--; else if ((c === ';' || (c === '\n' && depth === 0 && /[;,{(\[=+\-*/&|?:]\s*$/.test(s.slice(start, i)) === false)) && depth <= 0) break; else if (c === ',' && depth === 0) { decl.push(s.slice(start, i)); start = i + 1; } else if (c === "'" || c === '"' || c === '`') { const q = c; for (i++; i < s.length && s[i] !== q; i++) if (s[i] === '\\') i++; } }
    decl.push(s.slice(start, i)); for (const d of decl) { const n = d.trim().match(/^([A-Za-z_$][\w$]*)\s*=/); if (n) out.add(n[1]); } }
  for (const m of s.matchAll(/export\s*\{([^}]+)\}/g)) m[1].split(',').forEach(x => out.add(x.trim().split(/\s+as\s+/).pop()));
  if (/export\s+\*\s+from/.test(s)) out.add('*'); return out; };
let bad = 0;
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/import\s*\{([^}]+)\}\s*from\s*'(\.[^']+)'/g)) {
    const target = path.resolve(path.dirname(f), m[2]); if (!fs.existsSync(target)) { console.log('MISSING FILE', f, m[2]); bad++; continue; }
    const ex = exportsOf(target); if (ex.has('*')) continue;
    for (const name of m[1].split(',').map(x => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) if (!ex.has(name)) { console.log(`${path.relative(root, f)}: '${name}' not exported by ${m[2]}`); bad++; }
  }
}
console.log(bad ? `${bad} problem(s)` : 'all local imports resolve');
