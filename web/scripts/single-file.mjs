// Inline dist-single (built with VITE_SINGLE_FILE=1: modulePreload off,
// inlineDynamicImports on) into one standalone HTML that opens via file://.
// Usage: VITE_SINGLE_FILE=1 npx vite build --outDir dist-single
//        node scripts/single-file.mjs <output.html>
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = new URL('../dist-single/', import.meta.url).pathname;
const out = process.argv[2];
if (!out) throw new Error('usage: single-file.mjs <output.html>');
const assets = readdirSync(join(dir, 'assets'));
const read = name => readFileSync(join(dir, 'assets', name));
const jsName = assets.find(a => a.endsWith('.js'));
const cssName = assets.find(a => a.endsWith('.css'));
let js = read(jsName).toString();
let css = read(cssName).toString();
// Inline binary assets referenced from JS/CSS as data URIs.
for (const name of assets) {
  if (name === jsName || name === cssName) continue;
  const mime = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', svg:'image/svg+xml', woff2:'font/woff2', woff:'font/woff' }[name.split('.').pop()] ?? 'application/octet-stream';
  const uri = `data:${mime};base64,${read(name).toString('base64')}`;
  js = js.split(`/assets/${name}`).join(uri).split(`assets/${name}`).join(uri);
  css = css.split(`/assets/${name}`).join(uri).split(`assets/${name}`).join(uri);
}
if (/new URL\([^)]*\{\}\.url\)/.test(js)) throw new Error('modulePreload URL code present; rebuild with modulePreload:false');
if (/\/assets\/[A-Za-z0-9_-]+\.js/.test(js)) throw new Error('external JS chunk reference remains');
let html = readFileSync(join(dir, 'index.html'), 'utf8');
html = html
  .replace(/<link rel="manifest"[^>]*>/, '')
  .replace(/<link rel="shortcut icon"[^>]*>/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>/, '')
  .replace(/<script type="module"[^>]*src="\/assets\/[^"]*"[^>]*><\/script>/, () => `<script type="module">\n${js.replaceAll('</script', '<\\/script')}\n</script>`)
  .replace(/<link rel="stylesheet"[^>]*href="\/assets\/[^"]*"[^>]*>/, () => `<style>\n${css}\n</style>`);
writeFileSync(out, html);
console.log('wrote', out, html.length);
