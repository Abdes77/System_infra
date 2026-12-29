// A stopping server loses no request that arrived (`src/shutdown.ts`). Nothing here depends on
// how fast the machine is. The client's sockets live in the server's own process: a write goes to
// the kernel at once, and the server can read it only after the running callback has returned. So
// a request written right before `shutdown` is always one that arrived and is still unread.
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server, type ServerResponse } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { AFTER_ANSWER_GRACE_MS, shutdown, trackAnswers } from '../../src/shutdown.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.useRealTimers();
  await closeConnections();
  vi.resetModules();
});

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const get = (path: string) => `GET ${path} HTTP/1.1\r\nhost: test\r\n\r\n`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function listen(handler: RequestListener): Promise<{ server: Server; port: number }> {
  // The server's own keep-alive limit must not be what closes a connection in these tests.
  const server = createServer({ keepAliveTimeout: 60_000 }, handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  cleanups.push(() => {
    server.close();
    server.closeAllConnections();
  });
  return { server, port: (server.address() as AddressInfo).port };
}

/** A raw client connection: what it received, its error, and when it closed. */
class Client {
  received = '';
  error: string | null = null;
  readonly socket: Socket;
  readonly closed: Promise<void>;

  constructor(port: number) {
    this.socket = connect(port, '127.0.0.1');
    this.socket.setNoDelay(true);
    this.socket.on('data', (d) => {
      this.received += d.toString('latin1');
    });
    this.socket.on('error', (e: NodeJS.ErrnoException) => {
      this.error = e.code ?? e.message;
    });
    this.closed = new Promise((r) => this.socket.once('close', () => r()));
    cleanups.push(() => this.socket.destroy());
  }

  /** Sends a request and waits for its answer, so that the connection is kept alive and idle. */
  async idleAfter(path = '/first'): Promise<this> {
    if (this.socket.connecting) await once(this.socket, 'connect');
    this.socket.write(get(path));
    while (!this.received.endsWith(`answer ${path}`)) await once(this.socket, 'data');
    this.received = '';
    return this;
  }
}

const echo: RequestListener = (req, res) => {
  const text = `answer ${req.url}`;
  res.writeHead(200, { 'content-length': text.length }).end(text);
};

describe('shutdown', () => {
  it('answers a request that arrived unread on a kept-alive connection', async () => {
    const { server, port } = await listen(echo);
    const clients = await Promise.all(
      Array.from({ length: 5 }, () => new Client(port).idleAfter()),
    );
    for (const c of clients) c.socket.write(get('/unread'));
    await shutdown(server);
    await Promise.all(clients.map((c) => c.closed));
    for (const c of clients) {
      expect(c.error).toBeNull();
      expect(c.received).toMatch(/^HTTP\/1\.1 200 /);
      expect(c.received).toMatch(/connection: close/i);
      expect(c.received.endsWith('answer /unread')).toBe(true);
    }
  });

  it('answers a request that arrived while the loop was held past an idle sweep', async () => {
    const { server, port } = await listen(echo);
    const client = await new Client(port).idleAfter();
    const stopping = shutdown(server);
    // Every timer that is due runs before the loop reads: the sweep comes before the request.
    setImmediate(() => {
      client.socket.write(get('/held'));
      const until = Date.now() + 250;
      while (Date.now() < until);
    });
    await stopping;
    await client.closed;
    expect(client.error).toBeNull();
    expect(client.received.endsWith('answer /held')).toBe(true);
  });

  it('answers a request in progress and closes its connection with the answer', async () => {
    let open: ServerResponse | undefined;
    const { server, port } = await listen((req, res) => {
      if (req.url === '/slow') open = res;
      else echo(req, res);
    });
    trackAnswers(server);
    const client = await new Client(port).idleAfter();
    client.socket.write(get('/slow'));
    await once(server, 'request');
    let ended = false;
    const stopping = shutdown(server).then(() => {
      ended = true;
    });
    await sleep(250); // more than two sweeps
    expect(ended).toBe(false);
    open?.end('late');
    await stopping;
    await client.closed;
    expect(client.error).toBeNull();
    expect(client.received).toMatch(/connection: close/i);
    expect(client.received).toContain('late');
  });

  it('delivers a finished answer that a slow client is still reading', async () => {
    const size = 20_000_000; // more than the kernel's buffers of both ends hold
    let answer: ServerResponse | undefined;
    const { server, port } = await listen((_req, res) => {
      answer = res;
      res.writeHead(200, { 'content-length': size }).end(Buffer.alloc(size, 'x'));
    });
    trackAnswers(server);
    const socket = connect(port, '127.0.0.1');
    cleanups.push(() => socket.destroy());
    let error: Error | null = null;
    socket.on('error', (e) => {
      error = e;
    });
    socket.write(get('/big'));
    await once(server, 'request');
    expect(answer?.writableEnded).toBe(true);
    const stopping = shutdown(server);
    await sleep(250); // more than two sweeps, while nothing is read
    expect(answer?.writableFinished).toBe(false);
    let got = 0;
    const closed = once(socket, 'close');
    socket.on('data', (d) => {
      got += d.length;
    });
    await closed;
    await stopping;
    expect(error).toBeNull();
    expect(got).toBeGreaterThan(size); // the body and its headers
  });

  it('answers every request pipelined on one connection, begun before or after the call', async () => {
    const open: ServerResponse[] = [];
    const { server, port } = await listen((req, res) => {
      if (req.url === '/first') echo(req, res);
      else open.push(res);
    });
    trackAnswers(server);
    const client = await new Client(port).idleAfter();
    client.socket.write(get('/a') + get('/b'));
    while (open.length < 2) await once(server, 'request');
    const stopping = shutdown(server);
    client.socket.write(get('/c'));
    while (open.length < 3) await once(server, 'request');
    for (const res of open) res.end(`answer ${res.req.url}`);
    await stopping;
    await client.closed;
    expect(client.error).toBeNull();
    expect(client.received.match(/answer \/[abc]/g)).toEqual([
      'answer /a',
      'answer /b',
      'answer /c',
    ]);
    expect(client.received.match(/connection: close/gi)).toHaveLength(1);
  });

  it('does not close with an answer when a later one on its connection has begun', async () => {
    const open: ServerResponse[] = [];
    const { server, port } = await listen((_req, res) => {
      open.push(res);
    });
    trackAnswers(server);
    const client = new Client(port);
    client.socket.write(get('/a') + get('/b'));
    while (open.length < 2) await once(server, 'request');
    open[1]?.writeHead(200, { 'content-length': 9 });
    const stopping = shutdown(server);
    for (const res of open) res.end(`answer ${res.req.url}`);
    await stopping;
    await client.closed;
    expect(client.received.match(/answer \/[ab]/g)).toEqual(['answer /a', 'answer /b']);
  });

  it('forgets the answers of a client that went away, those waiting behind another too', async () => {
    let asked = 0;
    const { server, port } = await listen(() => {
      asked++;
    });
    const { open } = trackAnswers(server);
    const gone = once(server, 'connection').then(([socket]) => once(socket as Socket, 'close'));
    const client = new Client(port);
    client.socket.write(get('/a') + get('/b') + get('/c'));
    while (asked < 3) await once(server, 'request');
    expect(open.size).toBe(1);
    client.socket.destroy();
    await gone;
    expect(open.size).toBe(0);
  });

  it('keeps idle connections while every turn of the loop is long, for two seconds', async () => {
    const { server, port } = await listen(echo);
    const client = await new Client(port).idleAfter();
    let busy = true;
    const hold = () => {
      const until = performance.now() + 8;
      while (performance.now() < until);
      if (busy) setImmediate(hold);
    };
    hold();
    const from = performance.now();
    await shutdown(server, 60_000);
    busy = false;
    expect(performance.now() - from).toBeGreaterThan(1_500);
    await client.closed;
    expect(client.error).toBeNull();
  }, 30_000);

  it('closes an idle kept-alive connection and then ends, long before the limit', async () => {
    const { server, port } = await listen(echo);
    const client = await new Client(port).idleAfter();
    const ended = shutdown(server, 60_000);
    await client.closed;
    await ended;
    expect(client.error).toBeNull();
    expect(client.received).toBe('');
  });

  it('takes no new connection from the call on', async () => {
    const { server, port } = await listen(echo);
    const stopping = shutdown(server);
    const client = new Client(port);
    client.socket.write(get('/new'));
    await client.closed;
    await stopping;
    expect(client.error).not.toBeNull();
    expect(client.received).toBe('');
  });

  it('waits for the work after the last answer, and gives up at its limit', async () => {
    // Only the timers of `shutdown` itself stand still; sockets and the sweep go on.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    cleanups.push(() => vi.useRealTimers());
    const turns = async () => {
      for (let i = 0; i < 20; i++) await new Promise<void>((r) => setImmediate(r));
    };
    expect(AFTER_ANSWER_GRACE_MS).toBe(10_000);
    for (const finishes of [true, false]) {
      const { server, port } = await listen(echo);
      const client = await new Client(port).idleAfter();
      client.socket.write(get('/last'));
      const closed = once(server, 'close');
      const events: string[] = [];
      server.once('close', () => events.push('closed'));
      let finish = () => {};
      const stopping = shutdown(server, undefined, () => {
        events.push('work');
        return new Promise((r) => {
          finish = r;
        });
      }).then(() => events.push('stopped'));
      await client.closed;
      expect(client.received.endsWith('answer /last')).toBe(true);
      await closed;
      await turns();
      expect(events).toEqual(['closed', 'work']);
      if (finishes) finish();
      else {
        vi.advanceTimersByTime(AFTER_ANSWER_GRACE_MS - 1);
        await turns();
        expect(events).toEqual(['closed', 'work']);
        vi.advanceTimersByTime(1);
      }
      await stopping;
      expect(events).toEqual(['closed', 'work', 'stopped']);
    }
  });

  it('ends the connections that hang when the limit is reached', async () => {
    const { server, port } = await listen((req, res) => {
      if (req.url !== '/hang') echo(req, res);
    });
    const client = await new Client(port).idleAfter();
    client.socket.write(get('/hang'));
    await once(server, 'request');
    const from = performance.now();
    await shutdown(server, 300);
    expect(performance.now() - from).toBeGreaterThanOrEqual(295);
    await client.closed;
    expect(client.received).toBe('');
  });
});

describe('stopOnSignals', () => {
  it('on SIGTERM answers the connections and requests that wait unread, then exits 0', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shutdown-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const child = fork(fileURLToPath(new URL('./fixtures/server.ts', import.meta.url)), [], {
      execArgv: ['--import', 'tsx'],
    });
    cleanups.push(() => child.kill('SIGKILL'));
    const exit = once(child, 'exit');
    const [{ port }] = (await once(child, 'message')) as [{ port: number }];

    const go = join(dir, 'go');
    const blocked = once(child, 'message');
    child.send({ block: go });
    await blocked;
    // The kernel completes these connections; the process has accepted none of them.
    const clients = Array.from({ length: 30 }, () => new Client(port));
    await Promise.all(clients.map((c) => once(c.socket, 'connect')));
    await Promise.all(
      clients.map((c) => new Promise<void>((r) => c.socket.write(get('/waiting'), () => r()))),
    );
    const lastWork = once(child, 'message');
    child.kill('SIGTERM');
    writeFileSync(go, '');

    await Promise.all(clients.map((c) => c.closed));
    expect(clients.map((c) => c.error)).toEqual(clients.map(() => null));
    expect(clients.filter((c) => c.received.endsWith('ok'))).toHaveLength(30);
    expect(await lastWork).toContain('last work done');
    expect(await exit).toEqual([0, null]);
  }, 30_000);
});
