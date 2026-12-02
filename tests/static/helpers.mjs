import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const resolve = (p) => join(ROOT, p);
export const read = (p) => readFileSync(resolve(p), 'utf8');
export const exists = (p) => existsSync(resolve(p));

/** Read a PNG's real pixel dimensions straight out of its IHDR chunk. */
export function pngSize(p) {
  const buf = readFileSync(resolve(p));
  if (!buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) throw new Error(`${p} is not a PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
