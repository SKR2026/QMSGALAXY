import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const out = 'hosting/public';
// Browser tests swap the Firebase client for a local stand-in.
const fake = { name: 'fake', setup: (b) => b.onResolve({ filter: /backend-client\.js$/ }, () => ({ path: `${process.cwd()}/tests/fake-client.js` })) };
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/sdk`, { recursive: true });
cpSync('frontend/index.html', `${out}/index.html`);
cpSync('frontend/styles.css', `${out}/styles.css`);
await build({ entryPoints: ['frontend/src/app.js'], bundle: true, splitting: true, format: 'esm', minify: true, outdir: `${out}/app`, plugins: process.env.CLMS_FAKE ? [fake] : [] });
await build({ entryPoints: ['sdk/src/index.js'], bundle: true, format: 'iife', globalName: 'CLMS', minify: true, outfile: `${out}/sdk/clms-sdk.js` });
console.log('Built', out);
