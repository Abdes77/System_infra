// The limited vendor request (autobuild/steps/T15VS01.md): answers, the time bound over the whole
// request, the byte limit, refused redirects, network failures and errors that carry nothing of
// the underlying error, against local stand-ins on 127.0.0.1; and the guard on who imports it.
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, relative, sep } from 'node:path';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  VendorHttpError,
  type VendorHttpFailure,
  type VendorLimits,
  vendorRequest,
} from '../../src/adapters/vendor-http.ts';

const TIMEOUT_MS = 500;
const BOUND_MS = TIMEOUT_MS + 2000;
const MAX_BYTES = 1000;
const LIMITS: VendorLimits = { timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES };

// The global fetch, handed in as an adapter file would.
const realFetch: typeof fetch = (input, init) => fetch(input, init);

type Recorded = {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  body: string;
};
type Answer = (req: IncomingMessage, res: ServerResponse) => void;

interface StandIn {
  server: Server;
  base: string;
  requests: Recorded[];
  answer: Answer;
}

async function standIn(): Promise<StandIn> {
  const self: StandIn = {
    server: undefined as unknown as Server,
    base: '',
    requests: [],
    answer: (_req, res) => res.end('ok'),
  };
  self.server = createServer((req, res) => {
    res.on('error', () => {});
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      self.requests.push({
        method: req.method ?? '',
        path: req.url ?? '',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      self.answer(req, res);
    });
  });
  await new Promise<void>((done) => self.server.listen(0, '127.0.0.1', done));
  self.base = `http://127.0.0.1:${(self.server.address() as AddressInfo).port}`;
  return self;
}

async function stop(s: StandIn) {
  s.server.closeAllConnections();
  await new Promise((done) => s.server.close(done));
}

/** An address where nothing listens. */
async function closedAddress(): Promise<string> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done));
  const port = (probe.address() as AddressInfo).port;
  await new Promise((done) => probe.close(done));
  return `http://127.0.0.1:${port}`;
}

/** The VendorHttpError a request ends with, and how long it took. */
async function failure(
  run: () => Promise<unknown>,
): Promise<{ error: VendorHttpError; elapsed: number }> {
  const started = Date.now();
  const outcome = await run().then(
    () => null,
    (e: unknown) => e,
  );
  const elapsed = Date.now() - started;
  if (!(outcome instanceof VendorHttpError)) {
    throw new Error(`expected a VendorHttpError, got ${String(outcome)}`);
  }
  return { error: outcome, elapsed };
}

const expectKind = (error: VendorHttpError, kind: VendorHttpFailure) => {
  expect(error.kind).toBe(kind);
  expect(error.message).toContain(`(${kind})`);
};

let main: StandIn;
let other: StandIn;

beforeAll(async () => {
  main = await standIn();
  other = await standIn();
});

afterAll(async () => {
  await stop(main);
  await stop(other);
});

beforeEach(() => {
  main.requests.length = 0;
  other.requests.length = 0;
  main.answer = (_req, res) => res.end('ok');
  other.answer = (_req, res) => res.end('ok');
});

const at = (s: StandIn, path: string) => new URL(path, s.base);

it.each([
  [200, 'all well'],
  [404, 'no such number'],
  [503, 'try later'],
])('transport: answer — a %i comes back with its status and text', async (status, text) => {
  main.answer = (_req, res) => {
    res.writeHead(status, { 'content-type': 'text/plain', 'x-vendor': 'yes' });
    res.end(text);
  };
  const answer = await vendorRequest(realFetch, at(main, '/check'), {}, LIMITS);
  expect(answer.status).toBe(status);
  expect(answer.text).toBe(text);
  expect(answer.headers).toBeInstanceOf(Headers);
  expect(answer.headers.get('x-vendor')).toBe('yes');
});

it('transport: answer — the method, headers and body of init reach the stand-in', async () => {
  main.answer = (_req, res) => {
    res.writeHead(201, { 'content-type': 'application/json' });
    res.end('{"done":true}');
  };
  const answer = await vendorRequest(
    realFetch,
    at(main, '/api/send?x=1'),
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': 'key-123' },
      body: JSON.stringify({ countryCode: 'BE', vatNumber: '0123456789' }),
    },
    LIMITS,
  );
  expect(answer).toMatchObject({ status: 201, text: '{"done":true}' });
  expect(main.requests).toHaveLength(1);
  const seen = main.requests[0];
  expect(seen?.method).toBe('POST');
  expect(seen?.path).toBe('/api/send?x=1');
  expect(seen?.headers['x-api-key']).toBe('key-123');
  expect(seen?.headers['content-type']).toBe('application/json');
  expect(JSON.parse(seen?.body ?? '')).toEqual({ countryCode: 'BE', vatNumber: '0123456789' });
});

it('transport: answer — an empty body is an empty text', async () => {
  main.answer = (_req, res) => {
    res.writeHead(204);
    res.end();
  };
  const answer = await vendorRequest(realFetch, at(main, '/empty'), {}, LIMITS);
  expect(answer).toMatchObject({ status: 204, text: '' });
});

it('transport: timeout — no answer at all', async () => {
  main.answer = () => {};
  const { error, elapsed } = await failure(() =>
    vendorRequest(realFetch, at(main, '/silent'), {}, LIMITS),
  );
  expectKind(error, 'timeout');
  expect(elapsed).toBeGreaterThanOrEqual(TIMEOUT_MS - 50);
  expect(elapsed).toBeLessThan(BOUND_MS);
});

it('transport: timeout — headers sent, then the body stalls', async () => {
  main.answer = (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.write('the first part, then nothing');
  };
  const { error, elapsed } = await failure(() =>
    vendorRequest(realFetch, at(main, '/stall'), {}, LIMITS),
  );
  expectKind(error, 'timeout');
  expect(elapsed).toBeLessThan(BOUND_MS);
});

it('transport: timeout — a body that trickles past the bound', async () => {
  main.answer = (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    const tick = setInterval(() => res.write('.'), 50);
    res.on('close', () => clearInterval(tick));
  };
  const { error, elapsed } = await failure(() =>
    vendorRequest(realFetch, at(main, '/trickle'), {}, { timeoutMs: TIMEOUT_MS, maxBytes: 1e6 }),
  );
  expectKind(error, 'timeout');
  expect(elapsed).toBeLessThan(BOUND_MS);
});

it('transport: timeout — a fetchFn that ignores the signal still ends in time', async () => {
  const deaf = (() => new Promise<Response>(() => {})) as typeof fetch;
  const { error, elapsed } = await failure(() =>
    vendorRequest(deaf, at(main, '/deaf'), {}, LIMITS),
  );
  expectKind(error, 'timeout');
  expect(elapsed).toBeLessThan(BOUND_MS);
});

it("transport: timeout — the caller's own signal also ends the request (network)", async () => {
  main.answer = () => {};
  const caller = new AbortController();
  setTimeout(() => caller.abort(new Error('caller gave up')), 50);
  const { error, elapsed } = await failure(() =>
    vendorRequest(
      realFetch,
      at(main, '/silent'),
      { signal: caller.signal },
      { timeoutMs: 10_000, maxBytes: MAX_BYTES },
    ),
  );
  expectKind(error, 'network');
  expect(elapsed).toBeLessThan(BOUND_MS);
});

it("transport: timeout — a caller's signal already aborted ends the request even if fetchFn ignores it (network)", async () => {
  const deaf = (async () => new Response('an answer that must not come back')) as typeof fetch;
  const caller = new AbortController();
  caller.abort(new Error('caller gave up'));
  const { error, elapsed } = await failure(() =>
    vendorRequest(deaf, at(main, '/deaf'), { signal: caller.signal }, LIMITS),
  );
  expectKind(error, 'network');
  expect(elapsed).toBeLessThan(BOUND_MS);
});

it('transport: byte limit — a content-length over maxBytes is refused at once', async () => {
  main.answer = (_req, res) => {
    res.writeHead(200, { 'content-length': String(MAX_BYTES + 1) });
    res.end('x'.repeat(MAX_BYTES + 1));
  };
  const { error, elapsed } = await failure(() =>
    vendorRequest(realFetch, at(main, '/big'), {}, LIMITS),
  );
  expectKind(error, 'too_large');
  expect(elapsed).toBeLessThan(BOUND_MS);
});

it('transport: byte limit — an endless chunked body without content-length is cut off', async () => {
  let sent = 0;
  main.answer = (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    const tick = setInterval(() => {
      sent += 300;
      res.write('y'.repeat(300));
    }, 5);
    res.on('close', () => clearInterval(tick));
  };
  const { error, elapsed } = await failure(() =>
    vendorRequest(realFetch, at(main, '/chunked'), {}, { timeoutMs: 5000, maxBytes: MAX_BYTES }),
  );
  expectKind(error, 'too_large');
  expect(sent).toBeGreaterThan(MAX_BYTES);
  expect(elapsed).toBeLessThan(5000);
});

it('transport: byte limit — a content-length that understates the body is not trusted', async () => {
  // Over HTTP the framing would end the body at the declared length, so a fetchFn hands over
  // a Response whose header claims 10 bytes while the body holds 4096.
  const lying = (async () =>
    new Response('z'.repeat(4096), {
      status: 200,
      headers: { 'content-length': '10' },
    })) as typeof fetch;
  const { error } = await failure(() => vendorRequest(lying, at(main, '/lies'), {}, LIMITS));
  expectKind(error, 'too_large');
});

it.each(['abc', '', '-1'])(
  'transport: byte limit — a content-length of %j is ignored and the bytes are counted',
  async (length) => {
    const odd = (async () =>
      new Response('z'.repeat(4096), {
        status: 200,
        headers: { 'content-length': length },
      })) as typeof fetch;
    const { error } = await failure(() => vendorRequest(odd, at(main, '/odd'), {}, LIMITS));
    expectKind(error, 'too_large');
  },
);

it('transport: byte limit — exactly maxBytes is read, with and without content-length', async () => {
  const body = 'é'.repeat(MAX_BYTES / 2); // two bytes each: exactly MAX_BYTES bytes
  main.answer = (req, res) => {
    if (req.url === '/declared') res.writeHead(200, { 'content-length': String(MAX_BYTES) });
    else res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(Buffer.from(body, 'utf8'));
  };
  for (const path of ['/declared', '/chunked']) {
    const answer = await vendorRequest(realFetch, at(main, path), {}, LIMITS);
    expect(answer.status).toBe(200);
    expect(Buffer.byteLength(answer.text, 'utf8')).toBe(MAX_BYTES);
    expect(answer.text).toBe(body);
  }
});

const STATUSES = [301, 302, 303, 307, 308];
const cases = STATUSES.flatMap((status) => [
  [status, 'a second stand-in'] as const,
  [status, 'the same host'] as const,
]);

it.each(cases)('transport: redirect — a %i to %s is refused', async (status, target) => {
  main.answer = (_req, res) => {
    const location = target === 'the same host' ? `${main.base}/moved` : `${other.base}/moved`;
    res.writeHead(status, { location });
    res.end('moved');
  };
  const { error } = await failure(() =>
    vendorRequest(realFetch, at(main, '/start'), { method: 'POST', body: 'x' }, LIMITS),
  );
  expectKind(error, 'redirect');
  expect(main.requests.map((r) => r.path)).toEqual(['/start']);
  expect(other.requests).toHaveLength(0);
});

it("transport: redirect — init's own redirect mode is replaced by manual", async () => {
  const seen: RequestInit[] = [];
  const spy = (async (_input: string | URL | Request, init?: RequestInit) => {
    seen.push(init ?? {});
    return new Response(null, { status: 302, headers: { location: `${other.base}/x` } });
  }) as typeof fetch;
  const { error } = await failure(() =>
    vendorRequest(spy, at(main, '/start'), { redirect: 'follow' }, LIMITS),
  );
  expectKind(error, 'redirect');
  expect(seen[0]?.redirect).toBe('manual');
  expect(seen[0]?.signal).toBeInstanceOf(AbortSignal);
  expect(other.requests).toHaveLength(0);
});

it('transport: network — a closed port', async () => {
  const closed = await closedAddress();
  const { error, elapsed } = await failure(() =>
    vendorRequest(realFetch, new URL('/check', closed), {}, LIMITS),
  );
  expectKind(error, 'network');
  expect(elapsed).toBeLessThan(BOUND_MS);
});

const SECRET = 'secret-value-123';

const expectClean = (error: VendorHttpError) => {
  const views = [
    error.message,
    error.stack ?? '',
    String(error),
    JSON.stringify(error),
    inspect(error, { depth: 5 }),
  ];
  for (const view of views) {
    expect(view).not.toContain(SECRET);
    expect(view).not.toContain('cause');
  }
  expect('cause' in error).toBe(false);
  expect(Object.keys(error).sort()).toEqual(['kind', 'name']);
};

it('transport: message — a thrown TypeError with a secret becomes a clean network error', async () => {
  const throwing = (async () => {
    throw new TypeError(`Headers.append: "Bearer ${SECRET}" is an invalid header value`, {
      cause: new Error(SECRET),
    });
  }) as typeof fetch;
  const { error } = await failure(() =>
    vendorRequest(
      throwing,
      at(main, '/send'),
      { headers: { authorization: `Bearer ${SECRET}` }, body: SECRET, method: 'POST' },
      LIMITS,
    ),
  );
  expectKind(error, 'network');
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe('VendorHttpError');
  expectClean(error);
});

it('transport: message — a URL with a query and user info shows only origin and path', async () => {
  const throwing = (async () => {
    throw new TypeError(SECRET);
  }) as typeof fetch;
  const url = new URL(`http://user:${SECRET}@127.0.0.1:9/vat/check?key=${SECRET}#${SECRET}`);
  const { error } = await failure(() => vendorRequest(throwing, url, {}, LIMITS));
  expectKind(error, 'network');
  expect(error.message).toContain('http://127.0.0.1:9/vat/check');
  expect(error.message).not.toContain('user');
  expect(error.message).not.toContain('?');
  expect(error.message).not.toContain('#');
  expectClean(error);
});

it('transport: message — a redirect, a large body and a timeout carry no header or body', async () => {
  main.answer = (req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: `${other.base}/${SECRET}`, 'x-token': SECRET });
      res.end(SECRET);
    } else if (req.url === '/large') {
      res.writeHead(200, { 'x-token': SECRET });
      res.end(SECRET.repeat(200));
    }
  };
  const init: RequestInit = { method: 'POST', headers: { 'x-api-key': SECRET }, body: SECRET };
  for (const [path, kind] of [
    ['/redirect', 'redirect'],
    ['/large', 'too_large'],
    ['/silent', 'timeout'],
  ] as const) {
    const { error } = await failure(() => vendorRequest(realFetch, at(main, path), init, LIMITS));
    expectKind(error, kind);
    expectClean(error);
  }
});

const root = join(import.meta.dirname, '..', '..', '..', '..');
const ALLOWED = new Set([
  'packages/server/src/adapters/vies.ts',
  'packages/server/src/adapters/einvoice.ts',
  'packages/server/src/adapters/speech.ts',
]);
const SKIP = new Set([
  'node_modules',
  'dist',
  'build',
  '.next',
  '.turbo',
  '.output',
  'coverage',
  'test-results',
  'playwright-report',
]);
const CODE = /\.(ts|tsx|mjs)$/;
// Any module specifier ending in vendor-http (relative or not, with or without an extension),
// in a static import or export, a dynamic import or a require.
const IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"`]([^'"`]*\bvendor-http(?:\.[cm]?[jt]sx?)?)['"`]/;

function walk(dir: string, out: string[]) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && CODE.test(entry.name)) out.push(full);
  }
}

function scanned(): string[] {
  const files: string[] = [];
  for (const pkg of readdirSync(join(root, 'packages'), { withFileTypes: true })) {
    if (!pkg.isDirectory()) continue;
    const src = join(root, 'packages', pkg.name, 'src');
    try {
      walk(src, files);
    } catch {
      // A package without a src folder.
    }
  }
  walk(join(root, 'apps'), files);
  return files.map((f) => relative(root, f).split(sep).join('/'));
}

it('guard: importers — the pattern finds every form of import', () => {
  for (const line of [
    "import { vendorRequest } from './vendor-http.ts';",
    "import { vendorRequest } from '../adapters/vendor-http';",
    "export { vendorRequest } from './vendor-http.js';",
    "import './vendor-http.ts';",
    "const m = await import('./vendor-http.ts');",
    "const m = require('../../src/adapters/vendor-http');",
  ]) {
    expect(IMPORT.test(line), line).toBe(true);
  }
  expect(IMPORT.test("import { fx } from './fx.ts';")).toBe(false);
});

it('guard: importers — only vies.ts and einvoice.ts import adapters/vendor-http', () => {
  const files = scanned();
  expect(files).toContain('packages/server/src/adapters/vendor-http.ts');
  expect(files).toContain('packages/server/src/adapters/fx.ts');
  const importers = files.filter((file) => IMPORT.test(readFileSync(join(root, file), 'utf8')));
  const strangers = importers.filter((file) => !ALLOWED.has(file));
  expect(strangers).toEqual([]);
});
