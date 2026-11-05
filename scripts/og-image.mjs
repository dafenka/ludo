// The share-preview image (og:image in index.html) is stored base64-encoded in
// assets-src/og.jpg.b64 so the binary survives text-only source hosts; this last
// build step decodes it into dist/og.jpg. Replace the image by re-encoding a
// 1200x630 screenshot of the start screen: base64 -w 76 og.jpg > assets-src/og.jpg.b64
import { readFileSync, writeFileSync } from 'node:fs';

const b64 = readFileSync('assets-src/og.jpg.b64', 'utf8');
writeFileSync('dist/og.jpg', Buffer.from(b64, 'base64'));
console.log('og.jpg decoded into dist/');
