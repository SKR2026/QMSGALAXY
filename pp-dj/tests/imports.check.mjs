// Verifies every named import from a LOCAL module is actually exported (catches typos that only fail at runtime in the browser)
import fs from 'fs'; import path from 'path';
const root = new URL('../public/js/', import.meta.url).pathname;
const files = []; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') && files.push(path.join(d, e.name))); walk(root);
const exportsOf = f => { const s = fs.readFileSync(f, 'utf8'), out = new Set();
  for (const m of s.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/g)) out.add(m[1]);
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
