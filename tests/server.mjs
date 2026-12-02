/**
 * Test server for the Playwright suite.
 *
 * Deliberately NOT `python3 -m http.server`, for three reasons:
 *
 *  1. It serves the app under a PATH PREFIX (/Parbon-Finances/ by default), the
 *     way GitHub Pages serves a project site. Served from the root instead, the
 *     relative-path and service-worker-scope assumptions would never actually
 *     be exercised and a broken deploy would still pass every test.
 *  2. It sets the right Content-Type for .webmanifest, which several simple
 *     servers get wrong — and Chrome ignores a manifest served as text/plain.
 *  3. It can pretend things have gone wrong on the hosting side. POST
 *     /__test__/override replaces one file's bytes (and optionally its status)
 *     in memory, which is how the "update available" banner and the
 *     404-in-the-middle-of-a-deploy case are tested without editing the real
 *     files on disk. GET /__test__/override clears every override.
 *
 * Nothing in here ships; it exists only so the tests can be honest.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const PORT = Number(process.env.PF_TEST_PORT || 8123);
const PREFIX = process.env.PF_TEST_PREFIX || '/Parbon-Finances/';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/vnd.microsoft.icon',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/** path -> replacement bytes, set by POST /__test__/override. */
const overrides = new Map();

function typeFor(path) {
  const dot = path.lastIndexOf('.');
  return (dot === -1 ? null : TYPES[path.slice(dot)]) || 'application/octet-stream';
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  // --- control plane -------------------------------------------------
  if (url.pathname === '/__test__/override') {
    if (req.method === 'POST') {
      const { path, content, status } = JSON.parse(await readBody(req));
      overrides.set(path, { content: content ?? '', status: status || 200 });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, path }));
    } else {
      overrides.clear();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, cleared: true }));
    }
    return;
  }

  if (!url.pathname.startsWith(PREFIX)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end(`not under ${PREFIX}`);
    return;
  }

  let rel = url.pathname.slice(PREFIX.length);
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';

  // Refuse to climb out of the served directory.
  const safe = normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '');

  const headers = {
    'Content-Type': typeFor(safe),
    // The service worker is the only cache that should matter in these tests.
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  };

  if (overrides.has(safe)) {
    const { content, status } = overrides.get(safe);
    res.writeHead(status, { ...headers, 'Content-Length': Buffer.byteLength(content) });
    res.end(content);
    return;
  }

  try {
    const body = await readFile(join(ROOT, safe));
    res.writeHead(200, { ...headers, 'Content-Length': body.length });
    res.end(body);
  } catch (err) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`404 ${safe}`);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`test server: http://127.0.0.1:${PORT}${PREFIX}`);
});
