// The share-preview image (og:image in index.html) and favicon.ico are stored
// base64-encoded in assets-src/ so the binaries survive text-only source hosts;
// this last build step decodes them into dist/. Replace the image by re-encoding a
// 1200x630 screenshot of the start screen: base64 -w 76 og.jpg > assets-src/og.jpg.b64
import { readFileSync, writeFileSync } from 'node:fs';

for (const name of ['og.jpg', 'favicon.ico']) {
  writeFileSync(`dist/${name}`, Buffer.from(readFileSync(`assets-src/${name}.b64`, 'utf8'), 'base64'));
  console.log(`${name} decoded into dist/`);
}
