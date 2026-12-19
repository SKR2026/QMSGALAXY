import { build } from 'esbuild';
const stub = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /\/fb\.js$/ }, () => ({ path: new URL('./stub_fb.js', import.meta.url).pathname }));
  b.onResolve({ filter: /\/data\.js$/ }, () => ({ path: new URL('./stub_data.js', import.meta.url).pathname }));
} };
await build({ entryPoints: [new URL('./entry.js', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: new URL('./out.mjs', import.meta.url).pathname, plugins: [stub], logLevel: 'error' });
