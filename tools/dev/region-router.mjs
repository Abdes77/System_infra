// tools/dev/region-router: the local stand-in for what the hosting provider does in production
// (docs/design/part-31.md 2.17, Q31.48). One public port; a request goes to the EU or the North
// American API process by the tenant its hostname names. For local runs and tests only.
//
//   tsx tools/dev/region-router.mjs [--port 3200] --upstream eu=<url> --upstream na=<url>
//
// Listens on 127.0.0.1 only and reaches nothing but its upstreams, which are on this machine.
// A request goes to one upstream once: nothing is retried and no other region is tried.
import { createServer, request } from 'node:http';
import { resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { servingRegion } from '../../packages/db/src/regions.ts';
import { normaliseHost, resolveTenant } from '../../packages/db/src/resolve-tenant.ts';
import { PORTS } from './lib.mjs';

export const USAGE =
  'usage: tsx tools/dev/region-router.mjs [--port 3200] --upstream eu=http://127.0.0.1:<port> [--upstream na=http://127.0.0.1:<port>]';

/** Where a request goes when nothing says otherwise, as the wildcard domain does. */
const FALLBACK = 'eu';
const SERVING_REGIONS = ['eu', 'na'];
const KEEP_MS = 2000;
/** Above this many kept hostnames the expired ones are dropped. */
const KEEP_MAX = 1000;
/** Headers of one connection only (RFC 9110 7.6.1); not passed on. */
const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

/** `http://127.0.0.1:<port>` or `http://localhost:<port>` as `{ host, port }`, else null. */
function localTarget(url) {
  const found = /^http:\/\/(127\.0\.0\.1|localhost):([1-9]\d{0,4})$/.exec(String(url));
  if (!found || Number(found[2]) > 65535) return null;
  return { host: found[1], port: Number(found[2]) };
}

/** The raw header list without the hop-by-hop headers, order, case and repeats kept. */
function endToEnd(message, also = []) {
  const dropped = new Set([...HOP_BY_HOP, ...also]);
  // What `Connection` names goes too, but never what frames or addresses the message.
  for (const name of String(message.headers.connection ?? '').split(',')) {
    const lower = name.trim().toLowerCase();
    if (lower !== 'host' && lower !== 'content-length') dropped.add(lower);
  }
  const kept = [];
  const raw = message.rawHeaders;
  for (let at = 0; at < raw.length; at += 2) {
    if (!dropped.has(raw[at].toLowerCase())) kept.push(raw[at], raw[at + 1]);
  }
  return kept;
}

function plain(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(`${text}\n`);
}

/** The region whose upstream serves each hostname; an answer is kept for two seconds. */
function regionFinder(resolve, upstreams, log) {
  const kept = new Map();
  async function look(host) {
    const ref = await resolve(host);
    if (!ref || ref.status === 'closed') return FALLBACK;
    const region = servingRegion(ref.region);
    return upstreams.has(region) ? region : FALLBACK;
  }
  return (host) => {
    const now = performance.now();
    const hit = kept.get(host);
    if (hit && now - hit.at < KEEP_MS) return hit.region;
    if (kept.size >= KEEP_MAX) {
      for (const [name, entry] of kept) if (now - entry.at >= KEEP_MS) kept.delete(name);
    }
    const entry = { at: now };
    entry.region = look(host).catch((error) => {
      // The code or name only: the text of an error may quote a connection setting.
      log(`region-router: lookup failed (${error?.code ?? error?.name}), sent to ${FALLBACK}`);
      // A failure is no answer: the next request asks again.
      if (kept.get(host) === entry) kept.delete(host);
      return FALLBACK;
    });
    kept.set(host, entry);
    return entry.region;
  };
}

function forward(req, res, target, log) {
  const headers = endToEnd(req, ['x-forwarded-for']);
  headers.push('X-Forwarded-For', req.socket.remoteAddress ?? '');
  // A body of unknown length stays one: without this a GET or DELETE body would be sent unframed.
  if (req.headers['transfer-encoding'] !== undefined) headers.push('Transfer-Encoding', 'chunked');
  let answer;
  const fail = (error) => {
    req.unpipe();
    req.resume();
    if (res.destroyed || answer?.complete) return;
    log(`region-router: upstream on port ${target.port} failed (${error?.code ?? error?.name})`);
    if (res.headersSent) res.destroy();
    else plain(res, 502, 'region-router: the upstream is not reachable');
  };
  const upstream = request({
    host: target.host,
    port: target.port,
    method: req.method,
    path: req.url,
    headers,
    agent: false,
  });
  upstream.on('error', fail);
  upstream.on('response', (incoming) => {
    answer = incoming;
    res.writeHead(incoming.statusCode, incoming.statusMessage, endToEnd(incoming));
    res.flushHeaders();
    incoming.pipe(res);
    // A cut answer must not look whole to the caller.
    incoming.on('close', () => {
      if (!incoming.complete) res.destroy();
    });
  });
  // The caller went away before the answer was through.
  res.on('close', () => {
    if (!res.writableFinished) upstream.destroy();
  });
  req.on('error', () => upstream.destroy());
  req.pipe(upstream);
}

/**
 * Starts the router on 127.0.0.1. `upstreams` maps a serving region to a local address; `eu` is
 * needed, it takes what no other region takes. `port` 0 takes a free one. Answers
 * `{ port, close() }`.
 */
export async function startRegionRouter({
  port,
  upstreams,
  resolve = resolveTenant,
  log = console.error,
}) {
  const targets = new Map();
  for (const [region, url] of Object.entries(upstreams)) {
    const target = localTarget(url);
    if (!SERVING_REGIONS.includes(region) || !target)
      throw new Error(`region-router: unfit upstream for region ${JSON.stringify(region)}`);
    targets.set(region, target);
  }
  if (!targets.has(FALLBACK)) throw new Error(`region-router: no upstream for ${FALLBACK}`);
  const regionOf = regionFinder(resolve, targets, log);

  const server = createServer(async (req, res) => {
    try {
      // An absolute address in the request line would override `Host` at the API, which the
      // route here is decided by. `*` is the target of a server-wide OPTIONS.
      if (!req.url.startsWith('/') && req.url !== '*')
        return plain(res, 400, 'region-router: the request target must be a path');
      const region = await regionOf(normaliseHost(req.headers.host ?? ''));
      if (res.destroyed) return;
      forward(req, res, targets.get(region), log);
    } catch (error) {
      log(`region-router: request failed (${error?.code ?? error?.name})`);
      if (res.headersSent) res.destroy();
      else plain(res, 502, 'region-router: the request could not be passed on');
    }
  });
  server.on('upgrade', (_req, socket) => {
    socket.on('error', () => {});
    socket.end(
      'HTTP/1.1 501 Not Implemented\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
      () => socket.destroy(),
    );
  });

  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', done);
  });
  return {
    port: server.address().port,
    close: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}

/** The options of the command line, or null when one of them is unfit. */
export function parseRouterArgs(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { port: { type: 'string' }, upstream: { type: 'string', multiple: true } },
      strict: true,
      allowPositionals: false,
    }));
  } catch {
    return null;
  }
  const port = values.port ?? String(PORTS.regionRouter);
  if (!/^\d{1,5}$/.test(port) || Number(port) > 65535) return null;
  const upstreams = {};
  for (const given of values.upstream ?? []) {
    const [, region, url] = /^([a-z]+)=(.*)$/.exec(given) ?? [];
    if (!SERVING_REGIONS.includes(region) || upstreams[region] || !localTarget(url)) return null;
    upstreams[region] = url;
  }
  return upstreams[FALLBACK] ? { port: Number(port), upstreams } : null;
}

if (process.argv[1] && resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseRouterArgs(process.argv.slice(2));
  if (!options) {
    console.error(USAGE);
    process.exit(1);
  }
  const router = await startRegionRouter(options);
  console.log(`region-router: listening on http://127.0.0.1:${router.port}`);
  const stop = () => router.close().then(() => process.exit(0));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
}
