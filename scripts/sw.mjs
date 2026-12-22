// Last build step: writes dist/sw.js with the list of files the game needs offline.
// The version is a hash of those files, so it changes exactly when one of them does.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const DIST = 'dist';
const NOT_NEEDED = /^(_headers|404\.html|robots\.txt|sitemap\.xml|og\.jpg|sw\.js|.*\.txt)$/;
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

const files = walk(DIST)
  .map((f) => relative(DIST, f).split(sep).join('/'))
  .filter((f) => !NOT_NEEDED.test(f))
  .sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(join(DIST, f)));
const list = files.map((f) => (f === 'index.html' ? './' : f));
const out = readFileSync('scripts/sw.template.js', 'utf8')
  .replace('__VERSION__', hash.digest('hex').slice(0, 12))
  .replace('__FILES__', JSON.stringify(list, null, 2));
writeFileSync(join(DIST, 'sw.js'), out);
console.log(`sw.js keeps ${list.length} files for offline play`);
