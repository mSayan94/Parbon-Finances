// Downloads a Material Symbols Outlined subset (only the icons in src/lib/icons.ts) so the app serves its own copy and works offline.
// Run again after adding an icon:  node scripts/fetch-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/lib/icons.ts', import.meta.url), 'utf8');
const names = [...new Set([...src.matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1]))].sort();
const css = `https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400..600,0..1,0&icon_names=${names.join(',')}&display=block`;
const sheet = await (await fetch(css, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124 Safari/537.36' } })).text();
const url = sheet.match(/url\((https:[^)]+)\)/)?.[1];
if (!url) throw new Error('no font url in: ' + sheet.slice(0, 300));
const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
writeFileSync(new URL('../src/app/material-symbols.woff2', import.meta.url), buf);
console.log(`${names.length} icons, ${buf.length} bytes`);
