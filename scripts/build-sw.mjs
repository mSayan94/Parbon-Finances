// After `next build`: stamp the service worker with the build id and put it in out/.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
let sha = 'nogit';
try { sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* not a git checkout */ }
const id = `${pkg.version}-${sha}-${Date.now().toString(36)}`;
writeFileSync('out/sw.js', readFileSync('public/sw.template.js', 'utf8').replace('__BUILD_ID__', id));
rmSync('out/sw.template.js', { force: true });
console.log(`sw.js stamped ${id}`);
