import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const read = (p) => readFileSync(join(ROOT, p), 'utf8');
export const exists = (p) => existsSync(join(ROOT, p));

/** Read a PNG's real pixel dimensions straight out of its IHDR chunk, so the
 *  tests check the actual file rather than trusting its name. */
export function pngSize(p) {
  const buf = readFileSync(join(ROOT, p));
  const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error(`${p} is not a PNG`);
  if (buf.subarray(12, 16).toString('latin1') !== 'IHDR') throw new Error(`${p} has no IHDR`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

export const manifest = () => JSON.parse(read('manifest.webmanifest'));

export function appVersion() {
  const m = read('config.js').match(/APP_VERSION:\s*'([^']+)'/);
  if (!m) throw new Error('APP_VERSION not found in config.js');
  return m[1];
}

export function swVersion() {
  const m = read('sw.js').match(/^const SW_VERSION = '([^']+)';/m);
  if (!m) throw new Error('SW_VERSION not found in sw.js');
  return m[1];
}

/** The service worker's precache list, as written in sw.js. */
export function swShellPaths() {
  const block = read('sw.js').match(/const SHELL = \[([\s\S]*?)\];/);
  if (!block) throw new Error('SHELL list not found in sw.js');
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}
