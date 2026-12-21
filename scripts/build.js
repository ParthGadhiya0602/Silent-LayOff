// Production build: bundles and minifies the browser code into dist/, which the server serves when
// NODE_ENV=production. Only the parts of three.js the game uses are kept. Local `npm start` keeps
// serving public/ unbundled, so editing a file and reloading still works without a build.
import { build } from 'esbuild';
import { cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');

// The browser code imports shared rules as '/shared/x.js' (a URL the server maps); point that at the folder.
const sharedFolder = {
  name: 'shared-folder',
  setup(b) {
    b.onResolve({ filter: /^\/shared\// }, (args) => ({ path: path.join(ROOT, args.path) }));
  },
};

await rm(OUT, { recursive: true, force: true });
await cp(path.join(ROOT, 'public'), OUT, { recursive: true, filter: (src) => !src.includes(`${path.sep}js${path.sep}`) });
await build({
  entryPoints: ['public/js/main.js', 'public/js/help.js', 'public/style.css', 'public/help.css'],
  absWorkingDir: ROOT,
  outdir: OUT,
  outbase: 'public',
  bundle: true,
  splitting: true, // the map and constants both pages use go in one shared file
  chunkNames: 'js/[name]-[hash]',
  format: 'esm',
  minify: true,
  target: 'es2022',
  external: ['/socket.io/*'],
  plugins: [sharedFolder],
  logLevel: 'info',
});
