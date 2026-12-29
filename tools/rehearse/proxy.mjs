// The switch proxy of `pnpm rehearse:upgrade`: one port in front of a build, the way a host puts
// one address in front of a release. `/api/*` goes to the API of the active build; every other
// path is a file of the active build's folder, and a path that is no file is the start page (the
// client routes). `use(build)` switches: requests that arrive afterwards go to the new build,
// requests already sent to the old one finish there (`inFlight(name)` counts them).
//
// Run as a child of the rehearsal (`node tools/rehearse/proxy.mjs --port <n>`) it takes IPC
// messages `{ type: 'use', build }` and `{ type: 'inFlight', name }` and answers each with
// `{ type: 'ok', id, ... }`.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keepAliveAgent } from './lib.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** Shorter than any server of a build keeps an idle connection (Node's default is 5 s). */
const UPSTREAM_IDLE_MS = 4_000;

// Hop-by-hop headers (RFC 9110 section 7.6.1) are not forwarded.
const HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
]);

function forwardable(headers) {
  const out = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!HOP.has(name.toLowerCase()) && value !== undefined) out[name] = value;
  }
  return out;
}

/** The file of `urlPath` inside `dir`, or null (no file, or a path that leaves the folder). */
export function fileOf(dir, urlPath) {
  let path;
  try {
    path = decodeURIComponent(urlPath.split('?')[0] ?? '/');
  } catch {
    return null;
  }
  const file = normalize(join(dir, path));
  if (file !== dir && !file.startsWith(dir.endsWith(sep) ? dir : dir + sep)) return null;
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

/** Caching of a static answer: hashed assets forever, the start page and the worker never. */
export function cacheControl(urlPath) {
  return urlPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
}

/**
 * The proxy. `build` is `{ name, dir, apiPort }`. Returns `{ server, use, active, inFlight,
 * close }`; `server` is not listening yet.
 */
export function createSwitchProxy() {
  /** @type {{ name: string, dir: string, apiPort: number, agent: import('node:http').Agent } | null} */
  let current = null;
  const counts = new Map();

  function serveFile(build, req, res) {
    const path = (req.url ?? '/').split('?')[0] ?? '/';
    const file = fileOf(build.dir, path);
    const target = file ?? join(build.dir, 'index.html');
    if (!existsSync(target)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
      return;
    }
    // A missing hashed asset is a 404, never the start page in its place.
    if (!file && path.startsWith('/assets/')) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[extname(target)] ?? 'application/octet-stream',
      'cache-control': cacheControl(file ? path : '/'),
      'x-rehearsal-build': build.name,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(target).pipe(res);
  }

  function forward(build, req, res) {
    counts.set(build.name, (counts.get(build.name) ?? 0) + 1);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      counts.set(build.name, (counts.get(build.name) ?? 1) - 1);
    };
    const upstream = request(
      {
        host: '127.0.0.1',
        port: build.apiPort,
        path: req.url,
        method: req.method,
        headers: forwardable(req.headers),
        agent: build.agent,
      },
      (answer) => {
        const headers = forwardable(answer.headers);
        headers['x-rehearsal-build'] = build.name;
        res.writeHead(answer.statusCode ?? 502, headers);
        answer.pipe(res);
        answer.on('end', finish);
        answer.on('error', () => {
          finish();
          res.destroy();
        });
      },
    );
    upstream.on('error', (error) => {
      finish();
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'text/plain', 'x-rehearsal-build': build.name });
        res.end(`proxy: ${build.name} failed: ${error.message}`);
      } else {
        res.destroy();
      }
    });
    req.pipe(upstream);
  }

  const server = createServer((req, res) => {
    const build = current;
    if (!build) {
      res.writeHead(503, { 'content-type': 'text/plain' }).end('no build yet');
      return;
    }
    const path = req.url ?? '/';
    if (path === '/api' || path.startsWith('/api/')) forward(build, req, res);
    else serveFile(build, req, res);
  });
  server.keepAliveTimeout = 65_000;

  return {
    server,
    /** Sends every later request to `build`; the open requests of the one before finish there. */
    use(build) {
      const previous = current;
      current = { ...build, agent: keepAliveAgent(256, UPSTREAM_IDLE_MS) };
      if (previous) {
        // Idle sockets of the old build close now, busy ones once their request is answered
        // (`Agent#destroy` would also cut the requests still open, so it is not used).
        previous.agent.keepAlive = false;
        for (const sockets of Object.values(previous.agent.freeSockets)) {
          for (const socket of sockets ?? []) socket.destroy();
        }
      }
      return current.name;
    },
    active: () => current?.name ?? null,
    inFlight: (name) => counts.get(name) ?? 0,
    close() {
      current?.agent.destroy();
      return new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const at = process.argv.indexOf('--port');
  const port = Number(at >= 0 ? process.argv[at + 1] : 3400);
  const proxy = createSwitchProxy();
  proxy.server.listen(port, '127.0.0.1', () => {
    console.log(`rehearse: switch proxy on ${port}`);
    process.send?.({ type: 'listening', port });
  });
  process.on('message', (message) => {
    if (message?.type === 'use') {
      const name = proxy.use(message.build);
      process.send?.({ type: 'ok', id: message.id, active: name });
    } else if (message?.type === 'inFlight') {
      process.send?.({ type: 'ok', id: message.id, inFlight: proxy.inFlight(message.name) });
    }
  });
  process.on('disconnect', () => {
    proxy.close().finally(() => process.exit(0));
  });
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => proxy.close().finally(() => process.exit(0)));
  }
}
