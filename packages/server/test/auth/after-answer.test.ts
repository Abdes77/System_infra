// `afterAnswer`: work that depends on whether an address is known begins only after the answer has
// been sent, on every kind of host, and is not lost when the process ends. What is tested is the
// order of events, never a duration. No database: the sign-in route itself is tested in
// signin-reset-timing.test.ts.
import { EventEmitter } from 'node:events';
import { createServer, get, type Server } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANSWER_WAIT_MS,
  afterAnswer,
  afterAnswerDone,
  answering,
  bindAnswer,
} from '../../src/auth/after-answer.ts';
import { shutdown } from '../../src/shutdown.ts';
import { testApp } from '../../src/testing.ts';

const VERCEL_CONTEXT = Symbol.for('@vercel/request-context');
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
const turns = async (n: number) => {
  for (let i = 0; i < n; i += 1) await turn();
};
/** A promise and the way to end it. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  Reflect.deleteProperty(globalThis, VERCEL_CONTEXT);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * A Node server that answers as the app does: the sign-in handler (which gives its work away)
 * runs, `before` runs (the middleware around the handler), then the answer is written.
 */
async function serve(events: string[], work: () => Promise<void>, before = async () => {}) {
  const server = createServer(async (_req, outgoing) => {
    outgoing.once('finish', () => events.push('sent'));
    const request = new Request('http://app.localhost/');
    bindAnswer(request, { outgoing });
    const response = await answering(request, async () => {
      afterAnswer('test mail not sent', () => {
        events.push('work');
        return work();
      });
      await turns(3);
      events.push('handled');
      return new Response('answer');
    });
    await before();
    outgoing.end(await response.text());
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: (server.address() as AddressInfo).port };
}

const ask = (port: number) =>
  new Promise<string>((resolve, reject) => {
    get({ host: '127.0.0.1', port, agent: false }, (res) => {
      let text = '';
      res.on('data', (part: Buffer) => {
        text += part.toString();
      });
      res.on('end', () => resolve(text));
    }).on('error', reject);
  });

describe('afterAnswer', () => {
  it('on a Node server begins the work only once the answer has been sent', async () => {
    const events: string[] = [];
    const client = gate();
    const { port } = await serve(
      events,
      () => client.opened,
      async () => {
        await turns(20);
        events.push('middleware');
      },
    );
    // The whole answer arrives although the work has not ended.
    expect(await ask(port)).toBe('answer');
    await vi.waitFor(() => expect(events).toContain('work'));
    expect(events).toEqual(['handled', 'middleware', 'sent', 'work']);
    client.open();
    await afterAnswerDone();
  });

  it('does the work also when the client went away before its answer', async () => {
    const events: string[] = [];
    const reached = gate();
    const goOn = gate();
    const { port } = await serve(
      events,
      async () => {},
      async () => {
        reached.open();
        await goOn.opened;
      },
    );
    const request = get({ host: '127.0.0.1', port, agent: false });
    request.on('error', () => {});
    await reached.opened;
    expect(events).toEqual(['handled']);
    request.destroy();
    await vi.waitFor(() => expect(events).toEqual(['handled', 'work']));
    goOn.open();
  });

  it('when the answer ends the connection, begins the work once the client has seen its end', async () => {
    const seen: string[] = [];
    let connection: Socket | undefined;
    const { server, port } = await serve([], async () => {
      seen.push(connection?.closed ? 'closed' : 'open');
    });
    server.prependListener('request', (req) => {
      connection = req.socket;
    });
    await new Promise<void>((resolve, reject) => {
      const client = connect(port, '127.0.0.1');
      client.on('error', reject).on('end', resolve).resume();
      client.write('GET / HTTP/1.1\r\nhost: app.localhost\r\nconnection: close\r\n\r\n');
    });
    await afterAnswerDone();
    expect(seen).toEqual(['closed']);
  });

  it('on a connection that stays open begins the work without waiting for its end', async () => {
    const events: string[] = [];
    const { port } = await serve(events, async () => {});
    const client = connect(port, '127.0.0.1').resume();
    client.write('GET / HTTP/1.1\r\nhost: app.localhost\r\n\r\n');
    await vi.waitFor(() => expect(events).toEqual(['handled', 'sent', 'work']));
    expect(client.closed).toBe(false);
    client.destroy();
  });

  // The two ways the tie to the answer can be lost: the request was not bound to its response, or
  // the work is given away outside the context of `answering`.
  it.each([
    ['the request was not bound', true],
    ['the context is lost', false],
  ])('waits for the open answers and says so when %s', async (_, inside) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const events: string[] = [];
    const give = async () => {
      afterAnswer('test mail not sent', async () => {
        events.push('work');
      });
      return new Response('answer');
    };
    const server = createServer(async (_req, outgoing) => {
      outgoing.once('finish', () => events.push('sent'));
      await (inside ? answering(new Request('http://app.localhost/'), give) : give());
      events.push('handled');
      await turns(50);
      outgoing.end('answer');
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    expect(await ask((server.address() as AddressInfo).port)).toBe('answer');
    await afterAnswerDone();
    expect(events).toEqual(['handled', 'sent', 'work']);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toContain('is not tied to its answer');
  });

  it('a long answer of another request that has begun does not hold untied work back', async () => {
    const streaming = createServer((_req, outgoing) => void outgoing.write('first'));
    servers.push(streaming);
    await new Promise<void>((resolve) => streaming.listen(0, '127.0.0.1', resolve));
    const { port } = streaming.address() as AddressInfo;
    await new Promise<void>((resolve) => {
      get({ host: '127.0.0.1', port, agent: false }, (res) =>
        res.on('error', () => {}).once('data', () => resolve()),
      );
    });
    const work = vi.fn(async () => {});
    afterAnswer('test mail not sent', work);
    await afterAnswerDone();
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('the app of the tests hands the response of a listener on, as the product does', async () => {
    const seen: unknown[] = [];
    const app = testApp({
      routes: [
        {
          name: 'probe',
          stage: 'open',
          mount(to) {
            to.get('/api/probe', (c) => {
              seen.push(c.env);
              return c.text('ok');
            });
          },
        },
      ],
    });
    const env = { outgoing: {} };
    expect((await app.fetch(new Request('http://app.localhost/api/probe'), env)).status).toBe(200);
    expect(seen).toEqual([env]);
  });

  it('without a server begins the work after the handler gave its answer', async () => {
    const events: string[] = [];
    await answering(new Request('http://app.localhost/'), async () => {
      afterAnswer('test mail not sent', async () => {
        events.push('work');
      });
      await turns(3);
      events.push('handled');
      return new Response('answer');
    }).then(() => events.push('answered'));
    expect(events).toEqual(['handled', 'answered']);
    await afterAnswerDone();
    expect(events).toEqual(['handled', 'answered', 'work']);
  });

  it('on a serverless host hands over the work before the answer, and it ends with the work', async () => {
    const events: string[] = [];
    const kept: Promise<unknown>[] = [];
    (globalThis as Record<symbol, unknown>)[VERCEL_CONTEXT] = {
      get: () => ({
        waitUntil: (promise: Promise<unknown>) => {
          events.push('kept alive');
          kept.push(promise.then(() => events.push('let go')));
        },
      }),
    };
    const mail = gate();
    const { port } = await serve(events, async () => {
      await mail.opened;
      events.push('mailed');
    });
    expect(await ask(port)).toBe('answer');
    await vi.waitFor(() => expect(events).toContain('work'));
    await turns(5);
    expect(events).toEqual(['kept alive', 'handled', 'sent', 'work']);
    mail.open();
    await Promise.all(kept);
    expect(events.slice(4)).toEqual(['mailed', 'let go']);
    expect(kept).toHaveLength(1);
  });

  it('a stopping server ends only after the work of its last answer', async () => {
    const events: string[] = [];
    const mail = gate();
    const { server, port } = await serve(events, async () => {
      await mail.opened;
      events.push('mailed');
    });
    expect(await ask(port)).toBe('answer');
    const closed = new Promise<void>((resolve) => server.once('close', () => resolve()));
    const stopped = shutdown(server, undefined, afterAnswerDone).then(() => events.push('stopped'));
    await closed;
    await turns(20);
    expect(events).toEqual(['handled', 'sent', 'work']);
    mail.open();
    await stopped;
    expect(events).toEqual(['handled', 'sent', 'work', 'mailed', 'stopped']);
  });

  it('logs a failure without the address, also one thrown before the first await', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    afterAnswer('test mail not sent', () => {
      throw new Error('refused a.person@example.test');
    });
    await afterAnswerDone();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toMatch(/^\[auth\] test mail not sent: /);
    expect(logged.mock.calls[0]?.[0]).not.toContain('a.person');
  });

  /** The work of one request answered through `outgoing`, given away by its handler. */
  async function given(outgoing: object) {
    const work = vi.fn(async () => {});
    const request = new Request('http://app.localhost/');
    bindAnswer(request, { outgoing });
    await answering(request, async () => {
      afterAnswer('test mail not sent', work);
      return new Response('answer');
    });
    return work;
  }
  const onlyTimeouts = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

  it('looks at the connection only after the listener of Node that ends it', async () => {
    onlyTimeouts();
    const socket = Object.assign(new EventEmitter(), {
      closed: false,
      writableEnded: false,
      destroyed: false,
    });
    const outgoing = Object.assign(new EventEmitter(), {
      writableFinished: false,
      destroyed: false,
      req: { socket },
    });
    const work = await given(outgoing);
    // As Node does: its listener is added after the response was made known, and ends the connection.
    outgoing.once('finish', () => {
      socket.writableEnded = true;
    });
    outgoing.emit('finish');
    await turns(5);
    // A connection is watched: its end comes for certain, so no limit applies.
    vi.advanceTimersByTime(ANSWER_WAIT_MS * 2);
    await turns(5);
    expect(work).not.toHaveBeenCalled();
    socket.closed = true;
    socket.emit('close');
    await afterAnswerDone();
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('a response without a connection that never says it was sent holds the work for a while only', async () => {
    onlyTimeouts();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const outgoing = Object.assign(new EventEmitter(), {
      writableFinished: false,
      destroyed: false,
    });
    const work = await given(outgoing);
    await turns(5);
    vi.advanceTimersByTime(ANSWER_WAIT_MS - 1);
    await turns(5);
    expect(work).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await afterAnswerDone();
    expect(work).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toContain('nothing said within');
  });

  it('untied work is held by an answer that never begins for a while only', async () => {
    const stuck = createServer(() => {});
    servers.push(stuck);
    await new Promise<void>((resolve) => stuck.listen(0, '127.0.0.1', resolve));
    const reached = gate();
    stuck.once('request', reached.open);
    get({ host: '127.0.0.1', port: (stuck.address() as AddressInfo).port, agent: false }).on(
      'error',
      () => {},
    );
    await reached.opened;
    onlyTimeouts();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const work = vi.fn(async () => {});
    afterAnswer('test mail not sent', work);
    await turns(5);
    vi.advanceTimersByTime(ANSWER_WAIT_MS - 1);
    await turns(5);
    expect(work).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await afterAnswerDone();
    expect(work).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(2);
  });

  // Last here: work that is never done would hold up every later test of this file.
  it('does the work of answers queued behind another one when the client leaves', async () => {
    const events: string[] = [];
    const goOn = gate();
    const { server, port } = await serve(
      events,
      async () => {},
      () => goOn.opened,
    );
    const client = connect(port, '127.0.0.1').on('error', () => {});
    client.write('GET / HTTP/1.1\r\nhost: app.localhost\r\n\r\n'.repeat(3));
    await vi.waitFor(() => expect(events).toEqual(['handled', 'handled', 'handled']));
    client.destroy();
    await vi.waitFor(() => expect(events.filter((e) => e === 'work')).toHaveLength(3));
    await afterAnswerDone();
    goOn.open();
    // Nothing is left for a later stop to wait for.
    await shutdown(server, undefined, afterAnswerDone);
  });
});
