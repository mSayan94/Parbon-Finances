#!/usr/bin/env node
// Regenerates every app icon from the one logo, public/icons/parbon-logo.svg.  Run: node scripts/make-icons.mjs
// Colours match the theme tokens in src/app/globals.css (light: oat + espresso; dark: espresso + on-espresso).
//
//  icon-*            "any": full-bleed square, used as is by launchers that do not shape icons. This is what replaces
//                    the generated default icon on icon packs without adaptive icons.
//  icon-maskable-*   "maskable": logo kept inside the 80% safe circle, so any launcher shape (circle, squircle) crops cleanly.
//  icon-mono-*       "monochrome": plain glyph on transparent. Android 13+ "themed icons" recolour it to the device theme.
//  *-dark-*          dark-theme variants for browser tabs (chosen by the browser from the device theme).
//  badge-96          small notification badge (Android uses only its shape).
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
const raw = readFileSync(path.join(OUT, 'parbon-logo.svg'), 'utf8');
const VB_W = 1024, VB_H = 1204.2;
// Drop the embedded provenance metadata and the title; keep only the artwork.
const art = raw.replace(/<metadata[\s\S]*?<\/metadata>/, '').replace(/<title>[\s\S]*?<\/title>/, '').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

const THEMES = {
  light: { bg: '#EFECE4', fg: '#1E1B18' },
  dark: { bg: '#131110', fg: '#F3EBDD' },
};

/** A size x size icon: optional background, logo centred and `height` (fraction of the canvas) tall. */
function icon(size, { bg, fg, height }) {
  const h = size * height, w = h * (VB_W / VB_H), x = (size - w) / 2, y = (size - h) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`
    + (bg ? `<rect width="${size}" height="${size}" fill="${bg}"/>` : '')
    + `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${VB_W} ${VB_H}" fill="${fg}">${art.replaceAll('currentColor', fg)}</svg></svg>`;
}
const write = (name, svg, size) => sharp(Buffer.from(svg), { density: 72 }).resize(size, size).png({ compressionLevel: 9 }).toFile(path.join(OUT, name));

const ANY = 0.70;        // full-bleed icons: logo is 70% of the height
const SAFE = 0.58;       // maskable and monochrome: logo's corners stay inside the 80% safe circle
const jobs = [];
for (const s of [192, 512]) {
  jobs.push(write(`icon-${s}.png`, icon(s, { ...THEMES.light, height: ANY }), s));
  jobs.push(write(`icon-dark-${s}.png`, icon(s, { ...THEMES.dark, height: ANY }), s));
  jobs.push(write(`icon-maskable-${s}.png`, icon(s, { ...THEMES.light, height: SAFE }), s));
  jobs.push(write(`icon-maskable-dark-${s}.png`, icon(s, { ...THEMES.dark, height: SAFE }), s));
  jobs.push(write(`icon-mono-${s}.png`, icon(s, { fg: '#000000', height: SAFE }), s));
}
jobs.push(write('apple-touch-icon.png', icon(180, { ...THEMES.light, height: ANY }), 180));
jobs.push(write('apple-touch-icon-dark.png', icon(180, { ...THEMES.dark, height: ANY }), 180));
for (const s of [16, 32]) {
  jobs.push(write(`favicon-${s}.png`, icon(s, { ...THEMES.light, height: 0.9 }), s));
  jobs.push(write(`favicon-dark-${s}.png`, icon(s, { ...THEMES.dark, height: 0.9 }), s));
}
jobs.push(write('badge-96.png', icon(96, { fg: '#000000', height: 0.8 }), 96));
await Promise.all(jobs);
console.log(`wrote ${jobs.length} icons to ${OUT}`);
