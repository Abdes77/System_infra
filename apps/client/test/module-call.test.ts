// A name of the module catalogue as a call (design part 60, 4.3 and 5): the app's own clients over a
// counting `fetch`, with a catalogue handed in. What it does not name sends nothing at all.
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
vi.stubGlobal('fetch', async (request: Request) => {
  const text = await request.text();
  sent.push({
    path: new URL(request.url).pathname,
    headers: request.headers,
    body: text === '' ? undefined : (JSON.parse(text) as { json: unknown }).json,
  });
  const json = refusal
    ? { defined: false, status: 403, message: refusal.code, ...refusal }
    : { ok: true };
  return new Response(JSON.stringify({ json }), {
    status: refusal ? 403 : 200,
    headers: { 'content-type': 'application/json' },
  });
});
beforeEach(() => {
  sent.length = 0;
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

describe('the clients that have it', () => {
  it('a preview sends its headers with it', async () => {
    await previewApi.call('members.remove', {});
    await previewApiFor({ live: true }).call('members.remove', {});
    await previewApiFor({ roles: ['r2', 'r1'] }).call('members.remove', {});
    const of = (name: string) => sent.map(({ headers }) => headers.get(name));
    expect(of('x-config-preview')).toEqual(['1', 'live', '1']);
    expect(of('x-config-preview-roles')).toEqual([null, null, 'r1,r2']);
  });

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
      await expect(previewApi.call('members.remove', {})).rejects.toMatchObject(failed);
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

it('takes a catalogue handed in instead of the app’s own', async () => {
  const link = new RPCLink({ url: 'http://localhost/api/rpc' });
  const call = moduleCall(link, async () => [view('views.other.all')]);
  await call('views.other.all', {});
  await expect(call('members.remove', {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(sent.map(({ path }) => path)).toEqual(['/api/rpc/views/other/all']);
});
