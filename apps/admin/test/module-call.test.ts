// A name of the staff catalogue as a call (design part 60, 4.3 and 5), over a counting `fetch`. What
// the catalogue does not name sends nothing at all.
import { adminContract } from '@erp/api-contract-admin';
import type { CatalogueEntry } from '@erp/module-registry/catalogue';
import { RPCLink } from '@orpc/client/fetch';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { moduleCall } from '../src/module-call';

const operation = (name: string, procedure: string, more: object = {}): CatalogueEntry => ({
  name,
  kind: 'operation',
  procedure,
  labelKey: 'admin:operations.close',
  args: {},
  refresh: [],
  doneKey: 'admin:done.closed',
  ...more,
});
const CATALOGUE: readonly CatalogueEntry[] = [
  {
    name: 'tenants.all',
    kind: 'rows',
    procedure: 'views.tenants.all',
    labelKey: 'admin:views.tenants',
    columns: { name: { type: 'text', labelKey: 'admin:columns.name' } },
    title: 'name',
  },
  operation('tenants.old', 'tenants.old', { retired: true }),
  operation('tenants.tie', 'tenants.bind'),
];

const own = vi.hoisted(() => ({ loads: 0 }));
vi.mock('@erp/api-contract-admin/modules/catalogue.json', () => {
  own.loads += 1;
  return {
    default: [{ name: 'plans.all', kind: 'rows', procedure: 'views.plans.all' }],
  };
});

const sent: { path: string; body: unknown }[] = [];
// Before the link is made: it keeps the `fetch` it finds then.
vi.stubGlobal('fetch', async (request: Request) => {
  sent.push({
    path: new URL(request.url).pathname,
    body: ((await request.json()) as { json: unknown }).json,
  });
  return new Response(JSON.stringify({ json: { ok: true } }), {
    headers: { 'content-type': 'application/json' },
  });
});
beforeEach(() => {
  sent.length = 0;
});
afterAll(() => vi.unstubAllGlobals());

const link = new RPCLink({ url: 'http://localhost/api/rpc' });
const call = moduleCall(link, async () => CATALOGUE);

it('sends what the catalogue names, with the input as it is', async () => {
  await expect(call('views.tenants.all', { limit: 25 })).resolves.toEqual({ ok: true });
  expect(sent).toEqual([{ path: '/api/rpc/views/tenants/all', body: { limit: 25 } }]);
});

it('sends a path that ends in a name of JavaScript’s functions', async () => {
  await call('tenants.bind', { id: 't1' });
  expect(sent).toEqual([{ path: '/api/rpc/tenants/bind', body: { id: 't1' } }]);
});

for (const [what, procedure] of [
  ['an unknown name', 'tenants.nothing'],
  ['`__proto__`', '__proto__'],
  ['a name every object has', 'constructor'],
  ['a procedure of today that the catalogue does not name', 'tenants.list'],
  ['a name of the client app', 'members.remove'],
  ['a retired one', 'tenants.old'],
  ['the short name instead of the procedure', 'tenants.all'],
  ['nothing', ''],
] as const) {
  it(`refuses ${what} with NOT_FOUND and sends nothing`, async () => {
    await expect(call(procedure, {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(sent).toEqual([]);
  });
}

it('the refused procedure of today is a real one', () => {
  expect(adminContract.tenants).toHaveProperty('list');
});

it('takes the staff catalogue when none is handed in, and loads it with the first call', async () => {
  const staff = moduleCall(link);
  expect(own.loads).toBe(0);
  await staff('views.plans.all', {});
  await expect(staff('views.tenants.all', {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(own.loads).toBe(1);
  expect(sent.map(({ path }) => path)).toEqual(['/api/rpc/views/plans/all']);
});
