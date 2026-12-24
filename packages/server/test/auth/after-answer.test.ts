// `afterAnswer`: work that depends on whether an address is known begins only after the answer has
// been sent, on every kind of host, and is not lost when the process ends. What is tested is the
// order of events, never a duration. No database: the sign-in route itself is tested in
// signin-reset-timing.test.ts.
import { createServer, get, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  afterAnswer,
  afterAnswerDone,
  answering,
  bindAnswer,
} from '../../src/auth/after-answer.ts';
import { shutdown } from '../../src/shutdown.ts';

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
});
