// static server: node stat.mjs <port>=<dist> ...   /api/* answers 401 at once
import { createServer } from 'node:http'; import { readFileSync, existsSync } from 'node:fs'; import { extname, join } from 'node:path';
const type = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.html': 'text/html', '.png': 'image/png' };
for (const a of process.argv.slice(2)) { const [port, dist] = a.split('='); const mem = new Map();
  createServer((q, s) => { const p = q.url.split('?')[0]; if (p.startsWith('/api')) { s.writeHead(401, { 'content-type': 'application/json' }); return s.end('{"json":{}}'); }
    const f = join(dist, extname(p) ? p : 'index.html'); if (!mem.has(f)) { if (!existsSync(f)) { s.writeHead(404); return s.end(); } mem.set(f, readFileSync(f)); }
    s.writeHead(200, { 'content-type': type[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'content-length': mem.get(f).length }); s.end(mem.get(f)); }).listen(Number(port)); }
