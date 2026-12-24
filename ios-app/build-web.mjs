// Copies the web app into www/ for the iPhone build and adds the iPhone layer.
// --selftest also adds demo bills and an automatic check (used only in CI).
import { mkdirSync, rmSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const www = join(here, 'www');
const selftest = process.argv.includes('--selftest');

rmSync(www, { recursive: true, force: true });
mkdirSync(www);
for (const f of ['lib.js', 'privacy.html', 'manifest.json', 'icon-192.png', 'icon-512.png']) copyFileSync(join(root, f), join(www, f));
copyFileSync(join(here, 'native', 'native.js'), join(www, 'native.js'));
if (selftest) copyFileSync(join(here, 'native', 'selftest.js'), join(www, 'selftest.js'));

let html = readFileSync(join(root, 'index.html'), 'utf8');
const once = (from, to) => {
  if (html.split(from).length !== 2) throw new Error('Expected exactly one: ' + from);
  html = html.replace(from, () => to);
};
// The app's files are already on the phone, so it needs no service worker.
const before = html;
html = html.replace(/if\s*\(\s*'serviceWorker'\s*in\s*navigator\s*\)[^\n]*\n/, '\n');
if (html === before || /serviceWorker/.test(html)) throw new Error('Service worker line not found; check index.html');
once('</body>', `<script src="native.js"></script>\n${selftest ? '<script src="selftest.js"></script>\n' : ''}</body>`);
writeFileSync(join(www, 'index.html'), html);
console.log('Built www/' + (selftest ? ' with the CI self-test' : ''));
