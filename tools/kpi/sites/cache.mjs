// The stand-in for the cache of the hosting network, in front of the app of the websites (KWS6 in
// ./kws6.mjs). It does what the network's documents say of it (autobuild/SPEC.md, "Where the track
// started"; docs/design/part-45.md 5):
//
// - An answer is kept under its host and its path as it was sent, and for nobody else.
// - For how long is said by `max-age` of `Vercel-CDN-Cache-Control` alone, from the end of the answer.
//   Visitors never see that header.
// - Nothing is kept of an answer with `Set-Cookie`, nor with `no-store`, `no-cache` or `private` in
//   either header, nor of one to anything but a `GET`, nor of a status the network does not keep.
// - When the app answers 5xx, or not at all, the old answer is shown for `stale-if-error` seconds
//   after its time. It gets no new time by that: the next visitor has the app asked again.
//
// Where the documents leave something open the stand-in does what keeps an old page the longest: an
// answer that may not be kept does not take the place of the one that is, and every visitor of one
// address that ran out asks the app by itself, so nobody waits for the answer of another.
//
// `networkCache` is the rule, on a clock that is given; `startCache` puts it behind a port.
import { once } from 'node:events';
import { Agent, createServer, request } from 'node:http';
import { closeServer } from './server-base.mjs';

const NETWORK_HEADER = 'vercel-cdn-cache-control';
/** The statuses the network keeps. */
const KEPT_STATUS = new Set([200, 301, 302, 307, 308, 404, 410]);
const NEVER = ['no-store', 'no-cache', 'private'];
/** How long the app may take; the hosting ends a function that takes longer. */
const APP_MAX_MS = 30_000;

/** `max-age=60, public` as a map: each name in lower case to its number, or to true. */
export function directivesOf(header) {
  const found = new Map();
  for (const part of String(header ?? '').split(',')) {
    const [name, value] = part.split('=').map((text) => text.trim());
    if (name === '') continue;
    const number = /^"?(\d+)"?$/.exec(value ?? '')?.[1];
    found.set(name.toLowerCase(), number === undefined ? true : Number(number));
  }
  return found;
}

/** For how many ms an answer to a `GET` is kept, and after them on errors; null: not at all. */
export function keepingOf({ status, headers }) {
  if (!KEPT_STATUS.has(status) || headers['set-cookie'] !== undefined) return null;
  const network = directivesOf(headers[NETWORK_HEADER]);
  const all = directivesOf(headers['cache-control']);
  if (NEVER.some((name) => network.has(name) || all.has(name))) return null;
  const seconds = (name) => (typeof network.get(name) === 'number' ? network.get(name) : 0);
  const forMs = seconds('max-age') * 1000;
  return forMs > 0 ? { forMs, onErrorMs: seconds('stale-if-error') * 1000 } : null;
}

/**
 * `answer({ method, host, path })` gives `{ status, headers, body, from }`; `from` is `HIT` for an
 * answer out of the memory, `STALE` for an old one in the place of an error, `MISS` for the app's.
 * `origin` asks the app the same way and may reject. Header names are in lower case.
 */
export function networkCache({ origin, now = Date.now }) {
  const kept = new Map();
  const shown = ({ status, headers, body }, from) => {
    const { [NETWORK_HEADER]: _ours, ...rest } = headers;
    return { status, headers: rest, body, from };
  };
  return {
    async answer({ method, host, path }) {
      const key = method === 'GET' ? `${host.toLowerCase()} ${path}` : null;
      const had = kept.get(key);
      if (had !== undefined && now() < had.until) return shown(had.answer, 'HIT');
      let fresh;
      try {
        fresh = await origin({ method, host, path });
      } catch {
        fresh = { status: 502, headers: {}, body: Buffer.from('502') };
      }
      if (fresh.status >= 500) {
        // Another visitor may have brought a new one meanwhile.
        const old = kept.get(key);
        const usable = old !== undefined && now() < old.until + old.onErrorMs;
        return usable ? shown(old.answer, 'STALE') : shown(fresh, 'MISS');
      }
      const keeping = key === null ? null : keepingOf(fresh);
      if (keeping !== null) {
        const { forMs, onErrorMs } = keeping;
        kept.set(key, { answer: fresh, until: now() + forMs, onErrorMs });
      }
      return shown(fresh, 'MISS');
    },
  };
}

/** Asks one address over `agent`; the host is a name of its own, the port that of `port`. */
export function askOver(agent, port, { method = 'GET', host, path }, maxMs = APP_MAX_MS) {
  return new Promise((resolve, reject) => {
    const asked = request(
      { agent, host: '127.0.0.1', port, method, path, headers: { host }, timeout: maxMs },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.once('error', reject);
        response.once('end', () => {
          const { statusCode: status, headers } = response;
          resolve({ status, headers, body: Buffer.concat(chunks) });
        });
      },
    );
    asked.once('timeout', () => asked.destroy(new Error('the app took too long')));
    asked.once('error', reject);
    asked.end();
  });
}

const OF_THE_CONNECTION = new Set(['connection', 'keep-alive', 'transfer-encoding']);

/**
 * The stand-in on a free port of 127.0.0.1, in front of the app at `ports`, whose instances take
 * turns. Where an answer came from is said in `x-vercel-cache`, as the network says it. Gives the port.
 */
export async function startCache(defer, { ports }) {
  const agent = new Agent({ keepAlive: true });
  defer(() => agent.destroy());
  let turn = 0;
  const cache = networkCache({
    origin: (asked) => askOver(agent, ports[turn++ % ports.length], asked),
  });
  const server = createServer(async (incoming, outgoing) => {
    const { method, url: path } = incoming;
    const host = incoming.headers.host ?? '';
    const { status, headers, body, from } = await cache.answer({ method, host, path });
    const sent = Object.entries(headers).filter(([name]) => !OF_THE_CONNECTION.has(name));
    outgoing.writeHead(status, { ...Object.fromEntries(sent), 'x-vercel-cache': from });
    outgoing.end(method === 'HEAD' ? undefined : body);
  });
  server.keepAliveTimeout = 120_000;
  defer(() => closeServer(server));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
