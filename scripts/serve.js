/**
 * Zero-dependency static server for local development: `npm start`.
 * ES modules and Web Workers do not load from file://, so the page needs a real HTTP origin.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT) || 5173;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const server = createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (error) {
    // A malformed URL such as "/%E0%A4%A" must not crash the server.
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end(`Bad request: ${error.message}`);
    return;
  }
  const file = normalize(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
  // Refuse anything that escapes the project folder (e.g. /../../secret).
  if (file !== ROOT && !file.startsWith(ROOT + sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (error) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end(`Not found: ${path} (${error.code})`);
  }
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Try: PORT=5174 npm start` : error.message);
  process.exit(1);
});

// 127.0.0.1 only: other machines on the network cannot read the project folder.
server.listen(PORT, '127.0.0.1', () => console.log(`Repopolis running at http://localhost:${PORT}`));
