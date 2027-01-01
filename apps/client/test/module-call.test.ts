// A name of the module catalogue as a call (design part 60, 4.3 and 5): the app's own clients over a
// counting `fetch`, with a catalogue handed in. What it does not name sends nothing at all, nor does an
// operation through the client of a preview, nor a call whose person is gone before it could be sent.
import { contract } from '@erp/api-contract';
import type { CatalogueEntry } from '@erp/module-registry/catalogue';
import { RPCLink } from '@orpc/client/fetch';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const view = (procedure: string, more: object = {}): CatalogueEntry => ({
  name: procedure.replace(/^views\./, ''),
  kind: 'rows',
  procedure,
  labelKey: 'members:views.all',
  columns: { name: { type: 'text', labelKey: 'members:columns.name' } },
  title: 'name',
  ...more,
});
const operation = (name: string, procedure: string, more: object = {}): CatalogueEntry => ({
  name,
  kind: 'operation',
  procedure,
  labelKey: 'members:operations.remove',
  args: {},
  refresh: [],
  doneKey: 'members:done.removed',
  ...more,
});

const entries = vi.hoisted(() => ({ list: [] as unknown[], loads: 0 }));
vi.mock('@erp/module-registry/catalogue.json', () => {
  entries.loads += 1;
  return { default: entries.list };
});
entries.list.push(
  view('views.members.all'),
  view('views.members.gone', { retired: true }),
  operation('members.remove', 'members.remove'),
  operation('members.leave', 'members.leave', { retired: true }),
  operation('schedule.connect', 'schedule.settings.bind'),
  // Two names for one procedure, and one whose operation is retired.
  view('views.members.both'),
  operation('members.both', 'views.members.both'),
  view('views.members.kept'),
  operation('members.kept', 'views.members.kept', { retired: true }),
);

interface Sent {
  path: string;
  headers: Headers;
  body: unknown;
}
const sent: Sent[] = [];
/** The refusal the server answers every request with, while there is one. */
let refusal: { code: string; data: object } | undefined;

// Before the import: a link keeps the `fetch` it finds when it is made.
vi.stubGlobal('__BUILD_ID__', 'build-7');
/** What the server says of a path; `{ ok: true }` for any other. */
const answers = new Map<string, { status: number; json: unknown }>();
vi.stubGlobal('fetch', async (input: Request | string, init?: RequestInit) => {
  const request =
    typeof input === 'string' ? new Request(new URL(input, location.href), init) : input;
  const path = new URL(request.url).pathname;
  const text = await request.text();
  const body = text === '' ? undefined : (JSON.parse(text) as { json?: unknown }).json;
  sent.push({ path, headers: request.headers, body });
  const { status, json } = refusal
    ? { status: 403, json: { defined: false, status: 403, message: refusal.code, ...refusal } }
    : (answers.get(path) ?? { status: 200, json: { ok: true } });
  return new Response(JSON.stringify({ json }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
});
beforeEach(() => {
  sent.length = 0;
  answers.clear();
  refusal = undefined;
});
afterAll(() => vi.unstubAllGlobals());

const { api, onAppEvent, previewApi, previewApiFor, queueApi } = await import('../src/api.ts');
const { moduleCall } = await import('../src/module-call.ts');

/** Names that no catalogue of this app may turn into a request. */
const REFUSED: readonly (readonly [string, string])[] = [
  ['an unknown name', 'members.nothing'],
  ['`__proto__`', '__proto__'],
  ['a name every object has', 'constructor'],
  ['`toString`', 'toString'],
  ['a procedure of today that the catalogue does not name', 'members.list'],
  ['`call`, which the client has as a property', 'call'],
  ['a name of the staff app', 'plans.setFeature'],
  ['a retired view', 'views.members.gone'],
  ['a retired operation', 'members.leave'],
  ['the short name instead of the procedure', 'schedule.connect'],
  ['another case', 'Members.Remove'],
  ['a space', ' members.remove'],
  ['the way a request writes it', 'members/remove'],
  ['a path below a known one', 'members.remove.all'],
  ['the start of a known one', 'members'],
  ['nothing', ''],
];

describe('`call` of the API client', () => {
  it('loads no catalogue before the first call', () => {
    expect(entries.loads).toBe(0);
  });

  it('sends a view and an operation the catalogue names, with the input as it is', async () => {
    await expect(api.call('views.members.all', { limit: 25 })).resolves.toEqual({ ok: true });
    await expect(api.call('members.remove', { userId: 'u2' })).resolves.toEqual({ ok: true });
    expect(sent.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: '/api/rpc/views/members/all', body: { limit: 25 } },
      { path: '/api/rpc/members/remove', body: { userId: 'u2' } },
    ]);
    expect(sent[0]?.headers.get('x-build-id')).toBe('build-7');
    expect(sent[0]?.headers.get('x-config-preview')).toBeNull();
    expect(entries.loads).toBe(1);
  });

  it('sends a path that ends in a name of JavaScript’s functions', async () => {
    await api.call('schedule.settings.bind', { userId: 'u1' });
    expect(sent.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: '/api/rpc/schedule/settings/bind', body: { userId: 'u1' } },
    ]);
  });

  it('the refused procedure of today is a real one', () => {
    expect(contract.members).toHaveProperty('list');
    expect(contract).not.toHaveProperty('plans');
  });

  for (const [what, procedure] of REFUSED) {
    it(`refuses ${what} with NOT_FOUND and sends nothing`, async () => {
      for (const client of [api, previewApi]) {
        await expect(client.call(procedure, {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
      }
      expect(sent).toEqual([]);
    });
  }

  it('refuses what is no text', async () => {
    for (const procedure of [['members', 'remove'], ['members.remove'], null, undefined]) {
      await expect(api.call(procedure as unknown as string, {})).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    }
    expect(sent).toEqual([]);
  });
});

describe('the client of a preview', () => {
  const KINDS = [
    ['read only', () => previewApi, '1', null],
    ['"Live actions"', () => previewApiFor({ live: true }), 'live', null],
    ['"View as"', () => previewApiFor({ roles: ['r2', 'r1'] }), '1', 'r1,r2'],
    ['both asked for', () => previewApiFor({ live: true, roles: ['r1'] }), 'live', 'r1'],
  ] as const;
  for (const [kind, client, mode, roles] of KINDS) {
    it(`${kind}: sends a view, with its headers`, async () => {
      await expect(client().call('views.members.all', { limit: 5 })).resolves.toEqual({ ok: true });
      expect(sent.map(({ path, body }) => ({ path, body }))).toEqual([
        { path: '/api/rpc/views/members/all', body: { limit: 5 } },
      ]);
      expect(sent[0]?.headers.get('x-config-preview')).toBe(mode);
      expect(sent[0]?.headers.get('x-config-preview-roles')).toBe(roles);
    });

    it(`${kind}: refuses every operation with NOT_FOUND and sends nothing`, async () => {
      const operations = (entries.list as CatalogueEntry[]).filter((e) => e.kind === 'operation');
      expect(operations).toHaveLength(5);
      for (const { procedure } of operations) {
        await expect(client().call(procedure, {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
      }
      expect(sent).toEqual([]);
    });
  }

  it('the ordinary client sends what a view and an operation both name', async () => {
    await api.call('views.members.both', {});
    await api.call('views.members.kept', {});
    expect(sent.map(({ path }) => path)).toEqual([
      '/api/rpc/views/members/both',
      '/api/rpc/views/members/kept',
    ]);
  });
});

describe('the clients that have it', () => {
  it('are the same object each time, with the same `call` of their own', () => {
    for (const client of [() => api, () => previewApiFor({ roles: ['r1'] })]) {
      expect(client()).toBe(client());
      expect(client().call).toBe(client().call);
      expect(Object.hasOwn(client(), 'call')).toBe(true);
    }
    expect(previewApiFor({})).toBe(previewApi);
    expect(previewApi.call).not.toBe(api.call);
  });

  it('stay what they are behind an `await`: no request to a procedure `call`', async () => {
    for (const client of [api, previewApi]) {
      const awaited = await Promise.resolve(client);
      expect(awaited).toBe(client);
      await expect(awaited.call('members.list', {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect(sent).toEqual([]);
  });

  it('keep every other property: a procedure is called by its name as before', async () => {
    await api.me.get();
    await previewApi.records.list({ typeId: 't' });
    expect(sent.map(({ path }) => path)).toEqual(['/api/rpc/me/get', '/api/rpc/records/list']);
    expect(sent[1]?.headers.get('x-config-preview')).toBe('1');
  });
});

describe('a call by name that is refused for the sign-in', () => {
  it('opens the window to sign in again as a call by its property does; the offline queue has no `call` and opens nothing', async () => {
    const heard: unknown[] = [];
    const stop = onAppEvent('signin-again', (detail) => heard.push(detail));
    refusal = { code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } };
    try {
      const failed = { code: 'SIGNIN_REQUIRED' };
      await expect(api.call('members.remove', { userId: 'u2' })).rejects.toMatchObject(failed);
      expect(heard).toEqual([{ reason: 'fresh' }]);
      await expect(api.members.remove({ userId: 'u2' } as never)).rejects.toMatchObject(failed);
      expect(heard).toEqual([{ reason: 'fresh' }, { reason: 'fresh' }]);
      // A preview sends no operation, so here it is a view that is refused.
      await expect(previewApi.call('views.members.all', {})).rejects.toMatchObject(failed);
      expect(heard).toHaveLength(3);

      const queue = queueApi();
      expect(Object.hasOwn(queue, 'call')).toBe(false);
      await expect(queue.members.remove({ userId: 'u2' } as never)).rejects.toMatchObject(failed);
      expect(heard).toHaveLength(3);
    } finally {
      stop();
    }
  });
});

describe('a catalogue handed in', () => {
  const link = new RPCLink({ url: 'http://localhost/api/rpc' });
  const now = () => () => true;

  it('is taken instead of the app’s own', async () => {
    const caller = { look: now, preview: false };
    const call = moduleCall(link, caller, async () => [view('views.other.all')]);
    await call('views.other.all', {});
    await expect(call('members.remove', {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(sent.map(({ path }) => path)).toEqual(['/api/rpc/views/other/all']);
  });

  it('is waited for only after the first look, and the second is the last thing before the send', async () => {
    const order: string[] = [];
    const look = () => {
      order.push('first look');
      return () => {
        order.push('second look');
        // Whatever still waited would come before the request.
        queueMicrotask(() => order.push('the next step'));
        return true;
      };
    };
    const watched = {
      call: async () => {
        order.push('sent');
      },
    };
    const call = moduleCall(watched, { look, preview: false }, async () => {
      order.push('catalogue');
      return [view('views.other.all')];
    });
    await call('views.other.all', {});
    expect(order).toEqual(['first look', 'catalogue', 'second look', 'sent', 'the next step']);
  });

  it('that fails to load sends nothing, and the next call asks for it again', async () => {
    const load = vi
      .fn<() => Promise<CatalogueEntry[]>>()
      .mockRejectedValueOnce(new Error('no chunk'))
      .mockResolvedValue([view('views.other.all')]);
    const call = moduleCall(link, { look: now, preview: false }, load);
    await expect(call('views.other.all', {})).rejects.toThrow('no chunk');
    expect(sent).toEqual([]);
    await call('views.other.all', {});
    expect(sent).toHaveLength(1);
  });
});

describe('the catalogue answers late', () => {
  type App = typeof import('../src/api.ts');
  const meOf = (user: string) => ({
    user: { id: user, email: `${user}@b.c`, name: user },
    tenant: { id: 't1', name: 'T', subdomain: 't' },
    permissionsVersion: 1,
  });
  const ME = '/api/rpc/me/get';

  /** The server says from now on that `user` is signed in, and the app reads it. */
  async function signedIn(app: App, user: string) {
    answers.set(ME, { status: 200, json: meOf(user) });
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
  }

  /** The app anew, with `u1` signed in and a catalogue that comes when `release` is called. */
  async function start() {
    let release = () => {};
    const held = new Promise<void>((done) => {
      release = done;
    });
    vi.resetModules();
    vi.doMock('@erp/module-registry/catalogue.json', async () => {
      await held;
      return { default: entries.list };
    });
    const app = await import('../src/api.ts');
    await signedIn(app, 'u1');
    return { app, release };
  }

  const CALLS = [
    ['a view', (app: App) => app.api, 'views.members.all'],
    ['an operation', (app: App) => app.api, 'members.remove'],
    ['a view in a preview', (app: App) => app.previewApi, 'views.members.all'],
  ] as const;
  const signOut = async (app: App) => {
    await expect(app.signOut()).resolves.toBe(true);
    expect(sent.map(({ path }) => path)).toContain('/api/auth/sign-out');
  };
  /** What happens meanwhile, and who is signed in after it. */
  const CHANGES = [
    ['`me` names another person', (app: App) => signedIn(app, 'u2')],
    ['the person signs out', signOut],
    [
      'the session is refused',
      async (app: App) => {
        answers.set('/api/rpc/records/list', {
          status: 401,
          json: { defined: true, code: 'UNAUTHENTICATED', status: 401, message: 'no' },
        });
        const refused = app.api.records.list({ typeId: 't' });
        await expect(refused).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
      },
    ],
    [
      'the person signs out and in again',
      async (app: App) => {
        await signOut(app);
        await signedIn(app, 'u1');
      },
    ],
  ] as const;

  for (const [what, client, procedure] of CALLS) {
    const path = `/api/rpc/${procedure.replaceAll('.', '/')}`;
    const bodies = () => sent.filter((s) => s.path === path).map(({ body }) => body);

    for (const [change, happens] of CHANGES) {
      it(`${what}: ${change}: it is dropped, and a call made after that is sent`, async () => {
        const { app, release } = await start();
        const before = client(app).call(procedure, { by: 'before' });
        // It may reject while the change is still going on.
        const dropped = expect(before).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await happens(app);
        expect(bodies()).toEqual([]);
        const after = client(app).call(procedure, { by: 'after' });
        expect(bodies()).toEqual([]);
        release();
        await dropped;
        await expect(after).resolves.toEqual({ ok: true });
        // Nothing of the first comes later either.
        await new Promise((done) => setTimeout(done, 20));
        expect(bodies()).toEqual([{ by: 'after' }]);
      });
    }

    it(`${what}: nothing changed meanwhile: it is sent once`, async () => {
      const { app, release } = await start();
      const call = client(app).call(procedure, { by: 'u1' });
      // The same person, read again.
      await signedIn(app, 'u1');
      expect(bodies()).toEqual([]);
      release();
      await expect(call).resolves.toEqual({ ok: true });
      expect(bodies()).toEqual([{ by: 'u1' }]);
    });
  }

  it('is dropped also when the catalogue was there already', async () => {
    const { app, release } = await start();
    release();
    await app.api.call('views.members.all', { by: 'first' });
    const call = app.api.call('views.members.all', { by: 'u1' });
    app.queryClient.setQueryData(['me'], meOf('u2'));
    await expect(call).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const asked = sent.filter((s) => s.path === '/api/rpc/views/members/all');
    expect(asked.map(({ body }) => body)).toEqual([{ by: 'first' }]);
  });
});
