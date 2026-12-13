// Bundles the window (src/renderer) into dist/renderer with esbuild. Everything,
// fonts and icons included, is packed locally so the app needs no CDN. Also
// copies Royal Pebble's shared Royal client (src/pkjs/royal.js) into
// dist/shared, so the packaged app carries it (src/main/shared.js).
import * as esbuild from 'esbuild';
import {copyFileSync, mkdirSync, rmSync} from 'node:fs';

const out = 'dist/renderer';
rmSync('dist', {recursive: true, force: true});
mkdirSync(out, {recursive: true});

await esbuild.build({
  entryPoints: ['src/renderer/app.js', 'src/renderer/app.css'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'chrome130',
  outdir: out,
  loader: {'.woff2': 'file', '.woff': 'file', '.ttf': 'file'},
  assetNames: 'fonts/[name]-[hash]',
  legalComments: 'linked',
  logLevel: 'warning'
});
copyFileSync('src/renderer/index.html', `${out}/index.html`);
copyFileSync('assets/icon.png', `${out}/icon.png`);  // the app icon, in the nav rail
mkdirSync('dist/shared', {recursive: true});
copyFileSync('../src/pkjs/royal.js', 'dist/shared/royal.js');
console.log('Built', out);
