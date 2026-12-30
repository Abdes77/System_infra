// A refused call of the personal layer (TUP5S05a, docs/design/part-47.md section 8): the API client
// tells the app `personal-refused` when a procedure of `personal` ends with NOT_FOUND or FORBIDDEN,
// for no other procedure (`config.resolved`, which the shell then reads, among them) and for no
// other error. The link is a fake that keeps its interceptors, as in api-limits.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@orpc/client', () => ({ createORPCClient: () => ({}) }));
type Call = { path: readonly string[]; next: () => Promise<unknown> };
type Interceptor = (options: Call) => Promise<unknown>;
const links = vi.hoisted(() => [] as { interceptors: Interceptor[] }[]);
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    constructor(options: { interceptors: Interceptor[] }) {
      links.push(options);
    }
  },
}));

const { onAppEvent, previewApiFor } = await import('../src/api.ts');

const refused = (code: string) => Object.assign(new Error(code), { code });

let stop: (() => void) | undefined;
afterEach(() => stop?.());

/** Calls `procedure` through the link; how often the app was told, and what the caller got. */
async function told(procedure: string, answer: () => Promise<unknown>, link = links[0]) {
  const heard = vi.fn();
  stop = onAppEvent('personal-refused', heard);
  const [interceptor] = link?.interceptors ?? [];
  if (!interceptor) throw new Error('the API link has no interceptor');
  const got = await interceptor({ path: procedure.split('.'), next: answer }).catch(
    (error: unknown) => error,
  );
  stop();
  return { events: heard.mock.calls.length, got };
}

describe('personal-refused', () => {
  it.each(['NOT_FOUND', 'FORBIDDEN'])(
    'personal refused: a personal call that ends with %s tells the app once, and the caller gets the error',
    async (code) => {
      const error = refused(code);
      for (const procedure of ['personal.layout.change', 'personal.values.get', 'personal.get']) {
        const { events, got } = await told(procedure, () => Promise.reject(error));
        expect(events, procedure).toBe(1);
        expect(got).toBe(error);
      }
    },
  );

  it('personal refused: no other procedure tells it, config.resolved and like names neither', async () => {
    for (const procedure of [
      'config.resolved',
      'me.get',
      'records.get',
      'settings.personal',
      'personalisation.get',
    ]) {
      for (const code of ['NOT_FOUND', 'FORBIDDEN']) {
        const { events } = await told(procedure, () => Promise.reject(refused(code)));
        expect(events, `${procedure} ${code}`).toBe(0);
      }
    }
  });

  it('personal refused: no other end of a personal call tells it', async () => {
    for (const code of ['VALIDATION', 'CONFLICT', 'RATE_LIMITED', 'UNAUTHENTICATED']) {
      const { events } = await told('personal.layout.change', () => Promise.reject(refused(code)));
      expect(events, code).toBe(0);
    }
    const network = await told('personal.layout.change', () =>
      Promise.reject(new Error('network')),
    );
    expect(network.events).toBe(0);
    expect(await told('personal.layout.change', async () => 'saved')).toEqual({
      events: 0,
      got: 'saved',
    });
  });

  it('personal refused: the real link hands the interceptor the path of the call', async () => {
    const { createORPCClient } =
      await vi.importActual<typeof import('@orpc/client')>('@orpc/client');
    const { RPCLink } =
      await vi.importActual<typeof import('@orpc/client/fetch')>('@orpc/client/fetch');
    const asked: string[] = [];
    const client = createORPCClient(
      new RPCLink({
        url: 'http://acme.test/api/rpc',
        interceptors: (links[0]?.interceptors ?? []) as never,
        fetch: async (request) => {
          asked.push(new URL(request.url).pathname);
          const json = { defined: true, code: 'NOT_FOUND', status: 404, message: 'Not found' };
          return Response.json({ json }, { status: 404 });
        },
      }),
    ) as unknown as Record<string, Record<string, () => Promise<unknown>>>;
    const heard = vi.fn();
    stop = onAppEvent('personal-refused', heard);
    await expect(client.config?.resolved?.()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(heard).not.toHaveBeenCalled();
    await expect(client.personal?.get?.()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(asked).toEqual(['/api/rpc/config/resolved', '/api/rpc/personal/get']);
  });

  it('personal refused: every client of the app has the interceptor, a preview too', async () => {
    previewApiFor({ live: true });
    expect(links.length).toBeGreaterThan(1);
    for (const link of links) {
      const { events } = await told(
        'personal.values.get',
        () => Promise.reject(refused('NOT_FOUND')),
        link,
      );
      expect(events).toBe(1);
    }
  });
});
