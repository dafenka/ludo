// The binaries (share image, favicon, app icons, fonts) are stored base64-encoded in
// assets-src/ so they survive text-only source hosts. This step, run before dev and build,
// decodes them into public/, where Vite picks them up. To replace one, re-encode it, e.g. a
// 1200x630 screenshot of the start screen: base64 -w 76 og.jpg > assets-src/og.jpg.b64
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const SRC = 'assets-src';
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

for (const file of walk(SRC).filter((f) => f.endsWith('.b64'))) {
  const target = join('public', relative(SRC, file)).replace(/\.b64$/, '');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, Buffer.from(readFileSync(file, 'utf8'), 'base64'));
  console.log('restored', target);
}
