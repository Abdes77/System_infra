// The stand-in of the hosting network's cache for KWS23 (./kws23.mjs), in its smallest form: what
// the network does with the answers of the site app, as far as it decides how long a page is seen.
//
//  - An answer is kept under its host and its path as it was sent, query included, so each link of
//    an advertisement is an entry of its own.
//  - How long is said by `Vercel-CDN-Cache-Control` alone: `max-age`, from the end of the answer.
//    Without that header, without `max-age`, with `no-store` or `private`, with a cookie, or with a
//    status the network keeps none of, nothing is kept.
//  - `stale-if-error`: when the app answers 5xx or not at all, the kept answer is shown for so many
//    seconds more. An answer that may not be kept does not take the place of the one that is: the
//    documents leave it open, and so an old page is seen the longest.
//  - Each question that finds nothing goes to the next instance, one after the other. Two at the
//    same time both go, and the one that ends last is kept: the less kind of the two ways.
//
// It is real time: nothing here speeds a clock up.
import { once } from 'node:events';
import { Agent, createServer, request } from 'node:http';

const HEADER = 'vercel-cdn-cache-control';
/** The network keeps no answer with another status. */
const KEPT_STATUS = new Set([200, 301, 302, 307, 308, 404, 410]);

/** What `Vercel-CDN-Cache-Control` says, in ms: how long fresh, and how long after that on errors. */
export function keptFor(header) {
  const said = new Map(
    (header ?? '').split(',').map((part) => {
      const [name = '', value = ''] = part.trim().toLowerCase().split('=');
      return [name, value];
    }),
  );
  const seconds = (name) => (/^[0-9]+$/.test(said.get(name) ?? '') ? Number(said.get(name)) : 0);
  if (said.has('no-store') || said.has('private') || said.has('no-cache')) {
    return { freshMs: 0, onErrorMs: 0 };
  }
  return { freshMs: seconds('max-age') * 1000, onErrorMs: seconds('stale-if-error') * 1000 };
}

/**
 * The memory. `ask({ host, path })` asks the app and gives `{ status, headers, body }`, the names of
 * the headers in lower case; it rejects when the app does not answer. Gives the same with `from`:
 * `HIT` (kept and fresh), `STALE` (kept, and the app answered an error) or `MISS`.
 */
export function networkMemory({ ask, now = () => performance.now() }) {
  const entries = new Map();
  return async ({ host, path }) => {
    const key = `${host.toLowerCase()} ${path}`;
    const had = entries.get(key);
    if (had && now() < had.freshUntil) return { ...had.answer, from: 'HIT' };
    let answer;
    try {
      answer = await ask({ host, path });
    } catch {
      answer = { status: 502, headers: {}, body: Buffer.alloc(0) };
    }
    if (answer.status >= 500) {
      // Looked up again: another question may have brought a newer one meanwhile.
      const kept = entries.get(key);
      return kept && now() < kept.onErrorUntil
        ? { ...kept.answer, from: 'STALE' }
        : { ...answer, from: 'MISS' };
    }
    const { freshMs, onErrorMs } = keptFor(answer.headers[HEADER]);
    if (freshMs > 0 && KEPT_STATUS.has(answer.status) && !answer.headers['set-cookie']) {
      const freshUntil = now() + freshMs;
      entries.set(key, { answer, freshUntil, onErrorUntil: freshUntil + onErrorMs });
    }
    return { ...answer, from: 'MISS' };
  };
}

/** `GET` over HTTP with the name of the website as the host: `{ status, headers, body }`. */
export function getFrom({ port, agent, host, path, timeoutMs = 10_000 }) {
  return new Promise((done, fail) => {
    const asked = request({ host: '127.0.0.1', port, agent, path, headers: { host } }, (answer) => {
      const parts = [];
      answer.on('data', (part) => parts.push(part));
      answer.once('error', fail);
      answer.once('end', () =>
        done({ status: answer.statusCode, headers: answer.headers, body: Buffer.concat(parts) }),
      );
    });
    asked.setTimeout(timeoutMs, () => asked.destroy(new Error('no answer in time')));
    asked.once('error', fail);
    asked.end();
  });
}

/** The network on a free port in front of the instances at `ports`; gives its port. */
export async function startNetwork(defer, ports) {
  const agent = new Agent({ keepAlive: true });
  let turn = 0;
  const answerOf = networkMemory({
    ask: ({ host, path }) => {
      turn += 1;
      return getFrom({ port: ports[turn % ports.length], agent, host, path });
    },
  });
  const server = createServer(async (asked, response) => {
    const { status, headers, body, from } = await answerOf({
      host: asked.headers.host ?? '',
      path: asked.url ?? '/',
    });
    // The network's own header never leaves it.
    const { [HEADER]: _ours, connection: _c, 'transfer-encoding': _t, ...rest } = headers;
    response.writeHead(status, { ...rest, 'content-length': body.length, 'x-vercel-cache': from });
    response.end(body);
  });
  defer(async () => {
    agent.destroy();
    if (!server.listening) return;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
