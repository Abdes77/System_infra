// The local router by region (tools/dev/region-router.mjs): tenants of the test database reach
// the upstream of their serving region through the real lookup, everything else reaches `eu`;
// the HTTP exchange passes unchanged; the command line refuses what it does not know.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  request,
  type Server,
  type ServerResponse,
} from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestTenant } from '../../../packages/db/src/contract.ts';
import { createTestTenant, purgeTenant, withConn } from '../../../packages/db/src/testing.ts';
import { PORTS, root } from '../lib.mjs';
import { parseRouterArgs, startRegionRouter } from '../region-router.mjs';

type Router = Awaited<ReturnType<typeof startRegionRouter>>;
interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/** What a dummy upstream saw last, and hooks of one case. */
const seen: { region: string; req: IncomingMessage }[] = [];
let slow: ((req: IncomingMessage, res: ServerResponse) => void) | null = null;

function dummy(region: string): Server {
  return createServer((req, res) => {
    seen.push({ region, req });
    if (slow) return slow(req, res);
    if (req.url === '/redirect') {
      res.writeHead(302, { location: 'http://elsewhere.invalid/next' });
      return res.end();
    }
    if (req.url === '/cookies') {
      res.writeHead(200, ['Set-Cookie', 'a=1; Path=/', 'Set-Cookie', 'b=2; Path=/']);
      return res.end(region);
    }
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      res.writeHead(200, { 'x-region': region });
      res.end(req.method === 'GET' ? region : Buffer.concat(chunks));
    });
  });
}

const listen = (server: Server) =>
  new Promise<string>((done) => {
    server.listen(0, '127.0.0.1', () =>
      done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
    );
  });
const stop = (server: Server) =>
  new Promise<void>((done) => {
    server.closeAllConnections();
    server.close(() => done());
  });

function call(
  port: number,
  host: string,
  options: { path?: string; method?: string; headers?: Record<string, string>; body?: Buffer } = {},
): Promise<Answer> {
  return new Promise((done, fail) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path: options.path ?? '/',
        method: options.method ?? 'GET',
        headers: { host, ...options.headers },
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', fail);
        res.on('end', () =>
          done({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }),
        );
      },
    );
    req.on('error', fail);
    req.end(options.body);
  });
}

const eu = dummy('eu');
const na = dummy('na');
let upstreams: { eu: string; na: string };
let router: Router;
const tenants: Record<'eu' | 'na' | 'ca' | 'closed', TestTenant> = {} as never;
const logged: string[] = [];

beforeAll(async () => {
  upstreams = { eu: await listen(eu), na: await listen(na) };
  tenants.eu = await createTestTenant();
  tenants.na = await createTestTenant();
  tenants.ca = await createTestTenant();
  tenants.closed = await createTestTenant({ status: 'closed' });
  await withConn('migrator', 'platform', async (c) => {
    const set = 'update platform.tenants set region = $2 where id = $1::uuid';
    await c.query(set, [tenants.na.tenantId, 'na']);
    await c.query(set, [tenants.ca.tenantId, 'ca']);
    await c.query(set, [tenants.closed.tenantId, 'na']);
  });
  router = await startRegionRouter({ port: 0, upstreams, log: (line) => logged.push(line) });
});
afterAll(async () => {
  vi.restoreAllMocks();
  await router?.close();
  await Promise.all([stop(eu), stop(na)]);
  for (const tenant of Object.values(tenants)) await purgeTenant(tenant.tenantId);
});

const regionOf = async (port: number, host: string) =>
  (await call(port, host)).body.toString('utf8');

describe('the route by region', () => {
  it('takes each tenant to its serving region through the real lookup', async () => {
    expect(await regionOf(router.port, tenants.eu.host)).toBe('eu');
    expect(await regionOf(router.port, tenants.na.host)).toBe('na');
    expect(await regionOf(router.port, `${tenants.ca.host.toUpperCase()}:3200`)).toBe('na');
  });

  it('sends an unknown host and a closed tenant to eu', async () => {
    expect(await regionOf(router.port, 'nobody-ts7bs07.erp.test')).toBe('eu');
    expect(await regionOf(router.port, tenants.closed.host)).toBe('eu');
    expect(logged).toEqual([]);
  });

  it('sends a failed lookup to eu with one line that names no setting, and asks again', async () => {
    const lines: string[] = [];
    let asked = 0;
    const failing = await startRegionRouter({
      port: 0,
      upstreams,
      resolve: async () => {
        asked++;
        throw Object.assign(new Error('postgres://erp:hidden@localhost/x'), { code: 'EDOWN' });
      },
      log: (line) => lines.push(line),
    });
    try {
      expect(await regionOf(failing.port, 'a.erp.test')).toBe('eu');
      expect(lines).toEqual(['region-router: lookup failed (EDOWN), sent to eu']);
      expect(await regionOf(failing.port, 'a.erp.test')).toBe('eu');
      expect(asked).toBe(2);
    } finally {
      await failing.close();
    }
  });

  it('keeps an answer for two seconds per hostname', async () => {
    let now = 10_000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const asked: string[] = [];
    const kept = await startRegionRouter({
      port: 0,
      upstreams,
      resolve: async (host) => {
        asked.push(host);
        return { status: 'active', region: 'na' } as never;
      },
    });
    try {
      await call(kept.port, 'a.erp.test');
      now += 1999;
      await call(kept.port, 'A.erp.test:80');
      await call(kept.port, 'b.erp.test');
      expect(asked).toEqual(['a.erp.test', 'b.erp.test']);
      now += 1;
      await call(kept.port, 'a.erp.test');
      expect(asked).toEqual(['a.erp.test', 'b.erp.test', 'a.erp.test']);
    } finally {
      clock.mockRestore();
      await kept.close();
    }
  });

  it('sends a region without an upstream to eu', async () => {
    const only = await startRegionRouter({ port: 0, upstreams: { eu: upstreams.eu } });
    try {
      expect(await regionOf(only.port, tenants.na.host)).toBe('eu');
    } finally {
      await only.close();
    }
  });
});

describe('the exchange', () => {
  it('passes method, path, query and headers, with the caller address, without hop-by-hop', async () => {
    seen.length = 0;
    await call(router.port, `${tenants.na.host}:3200`, {
      method: 'DELETE',
      path: '/api/a%20b/../c?x=1&x=2',
      headers: {
        'x-tenant': 'kept',
        'x-forwarded-for': '203.0.113.9',
        connection: 'x-hop, host',
        'x-hop': 'dropped',
        'proxy-authorization': 'dropped',
      },
    });
    expect(seen).toHaveLength(1);
    const [{ region, req }] = seen as [(typeof seen)[number]];
    expect(region).toBe('na');
    expect(req.method).toBe('DELETE');
    expect(req.url).toBe('/api/a%20b/../c?x=1&x=2');
    expect(req.headers.host).toBe(`${tenants.na.host}:3200`);
    expect(req.headers['x-tenant']).toBe('kept');
    expect(req.headers['x-forwarded-for']).toBe('127.0.0.1');
    expect(req.headers['x-hop']).toBeUndefined();
    expect(req.headers['proxy-authorization']).toBeUndefined();
  });

  it('leaves a request without a body without one', async () => {
    seen.length = 0;
    const reply = await new Promise<string>((done, fail) => {
      let text = '';
      const socket = connect(router.port, '127.0.0.1', () =>
        socket.write('POST /empty HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n'),
      );
      socket.on('data', (chunk) => {
        text += chunk;
      });
      socket.on('error', fail);
      socket.on('close', () => done(text));
    });
    expect(reply).toMatch(/^HTTP\/1\.1 200 /);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.req.headers['transfer-encoding']).toBeUndefined();
    expect(seen[0]?.req.headers['content-length']).toBe('0');
  });

  it('keeps the bytes of a header value beyond ASCII, both ways', async () => {
    seen.length = 0;
    // One character per byte, as node:http reads and writes header values.
    const value = Buffer.from('Zoë').toString('latin1');
    slow = (_req, res) => {
      res.writeHead(200, { 'x-name': value });
      res.end(Buffer.from('ok'));
    };
    try {
      const answer = await call(router.port, tenants.eu.host, { headers: { 'x-name': value } });
      expect(seen[0]?.req.headers['x-name']).toBe(value);
      expect(answer.headers['x-name']).toBe(value);
    } finally {
      slow = null;
    }
  });

  it('takes a 1 MB body there and back whole, with a length and in chunks', async () => {
    const body = randomBytes(1024 * 1024);
    const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    for (const [method, headers] of [
      ['POST', { 'content-length': String(body.length) }],
      ['DELETE', { 'transfer-encoding': 'chunked' }],
    ] as const) {
      const answer = await call(router.port, tenants.eu.host, { method, headers, body });
      expect(digest(answer.body)).toBe(digest(body));
    }
  });

  it('streams an answer: the first part arrives before the upstream ends', async () => {
    let finish = () => {};
    const rest = randomBytes(1024 * 1024);
    slow = (_req, res) => {
      res.writeHead(200);
      res.write('first');
      finish = () => res.end(rest);
    };
    try {
      const body = await new Promise<Buffer>((done, fail) => {
        const req = request({ host: '127.0.0.1', port: router.port, agent: false }, (res) => {
          const chunks: Buffer[] = [];
          res.once('data', () => finish());
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => done(Buffer.concat(chunks)));
        });
        req.on('error', fail);
        req.end();
      });
      expect(body.equals(Buffer.concat([Buffer.from('first'), rest]))).toBe(true);
    } finally {
      slow = null;
    }
  });

  it('aborts the upstream when the caller gives up', async () => {
    let arrived = () => {};
    let gone = () => {};
    const there = new Promise<void>((done) => {
      arrived = done;
    });
    const closed = new Promise<void>((done) => {
      gone = done;
    });
    slow = (_req, res) => {
      res.on('close', gone);
      arrived();
    };
    try {
      const req = request({ host: '127.0.0.1', port: router.port, agent: false });
      req.on('error', () => {});
      req.end();
      await there;
      req.destroy();
      await closed;
    } finally {
      slow = null;
    }
  });

  it('cuts the answer when the upstream cuts it', async () => {
    slow = (_req, res) => {
      res.writeHead(200);
      res.write('half', () => res.destroy());
    };
    try {
      await expect(call(router.port, tenants.eu.host)).rejects.toThrow();
    } finally {
      slow = null;
    }
  });

  it('keeps several set-cookie lines and passes a redirect on', async () => {
    const cookies = await call(router.port, tenants.eu.host, { path: '/cookies' });
    expect(cookies.headers['set-cookie']).toEqual(['a=1; Path=/', 'b=2; Path=/']);
    const redirect = await call(router.port, tenants.eu.host, { path: '/redirect' });
    expect(redirect.status).toBe(302);
    expect(redirect.headers.location).toBe('http://elsewhere.invalid/next');
  });

  it('refuses an absolute request target and answers 501 to an upgrade', async () => {
    seen.length = 0;
    const absolute = await call(router.port, tenants.eu.host, { path: 'http://other.invalid/x' });
    expect(absolute.status).toBe(400);
    const reply = await new Promise<string>((done, fail) => {
      let text = '';
      const socket = connect(router.port, '127.0.0.1', () =>
        socket.write(
          'GET / HTTP/1.1\r\nHost: a\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
        ),
      );
      socket.on('data', (chunk) => {
        text += chunk;
      });
      socket.on('error', fail);
      socket.on('close', () => done(text));
    });
    expect(reply).toMatch(/^HTTP\/1\.1 501 /);
    expect(seen).toEqual([]);
  });

  it('answers 502 when the upstream is gone, without trying the other region', async () => {
    const spare = dummy('na');
    const address = await listen(spare);
    await stop(spare);
    const broken = await startRegionRouter({
      port: 0,
      upstreams: { eu: upstreams.eu, na: address },
      log: () => {},
    });
    try {
      seen.length = 0;
      const answer = await call(broken.port, tenants.na.host, {
        method: 'POST',
        body: randomBytes(1024 * 1024),
      });
      expect(answer.status).toBe(502);
      expect(answer.headers['content-type']).toContain('text/plain');
      expect(seen).toEqual([]);
    } finally {
      await broken.close();
    }
  });

  it('frees its port on close', async () => {
    const first = await startRegionRouter({ port: 0, upstreams });
    await first.close();
    const second = await startRegionRouter({ port: first.port, upstreams });
    expect(second.port).toBe(first.port);
    await second.close();
  });
});

describe('the command', () => {
  const EU = 'eu=http://127.0.0.1:3100';

  function run(args: string[]) {
    const child = spawn(
      join(root, 'node_modules/.bin/tsx'),
      [join(root, 'tools/dev/region-router.mjs'), ...args],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const out = { stdout: '', stderr: '' };
    child.stdout.on('data', (chunk) => {
      out.stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out.stderr += chunk;
    });
    const exit = new Promise<number | null>((done) => child.on('close', (code) => done(code)));
    return { child, out, exit };
  }

  it('reads its options', () => {
    expect(parseRouterArgs(['--upstream', EU, '--upstream', 'na=http://localhost:3110'])).toEqual({
      port: PORTS.regionRouter,
      upstreams: { eu: 'http://127.0.0.1:3100', na: 'http://localhost:3110' },
    });
    expect(parseRouterArgs(['--port', '0', '--upstream', EU])?.port).toBe(0);
  });

  it.each([
    [['--upstream', EU, '--verbose']],
    [['--upstream', EU, 'extra']],
    [['--upstream', EU, '--port', 'x']],
    [['--upstream', EU, '--port', '65536']],
    [['--upstream', EU, '--upstream', EU]],
    [['--upstream', EU, '--upstream', 'ca=http://127.0.0.1:1']],
    [['--upstream', 'na=http://127.0.0.1:3110']],
    [['--upstream', 'eu=https://127.0.0.1:3100']],
    [['--upstream', 'eu=http://example.com:3100']],
    [['--upstream', 'eu=http://127.0.0.1.example.com:3100']],
    [['--upstream', 'eu=http://127.0.0.1']],
    [['--upstream', 'eu=http://127.0.0.1:70000']],
    [['--upstream', 'eu=http://127.0.0.1:3100@example.com']],
    [['--upstream', 'eu=http://127.0.0.1:3100/path']],
    [[]],
  ])('refuses %j', (args) => {
    expect(parseRouterArgs(args)).toBeNull();
  });

  it('refuses a wrong upstream given in code', async () => {
    await expect(
      startRegionRouter({ port: 0, upstreams: { eu: 'http://example.com:80' } }),
    ).rejects.toThrow('unfit upstream');
    await expect(
      startRegionRouter({ port: 0, upstreams: { na: 'http://127.0.0.1:3110' } }),
    ).rejects.toThrow('no upstream for eu');
  });

  it('ends with exit code 1 and the usage on a wrong option', async () => {
    const { out, exit } = run(['--upstream', 'eu=http://example.com:3100']);
    expect(await exit).toBe(1);
    expect(out.stderr).toContain('usage: tsx tools/dev/region-router.mjs');
  }, 60_000);

  it.each(['SIGTERM', 'SIGINT'] as const)(
    'starts and stops on %s',
    async (signal) => {
      const { child, out, exit } = run([
        '--port',
        '0',
        '--upstream',
        `eu=${upstreams.eu}`,
        '--upstream',
        `na=${upstreams.na}`,
      ]);
      try {
        await vi.waitFor(() => expect(out.stdout).toContain('listening on'), { timeout: 50_000 });
        const port = Number(/:(\d+)\s*$/.exec(out.stdout)?.[1]);
        // The process's own lookup, with the environment it was started in.
        expect(await regionOf(port, tenants.na.host)).toBe('na');
        child.kill(signal);
        expect(await exit).toBe(0);
        await expect(call(port, tenants.eu.host)).rejects.toThrow('ECONNREFUSED');
      } finally {
        child.kill('SIGKILL');
      }
    },
    60_000,
  );
});
