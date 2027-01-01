// A page with a `report.table` (QU10.8): its needs stand in a module of their own, which the prefetch
// loads and waits for (`BlockDefinition.lazyData`); the block then finds its answers under the same
// keys, also for a range over a date-time field, whose bounds are instants of the browser's zone.
// Nothing is asked in the name of somebody who signed in meanwhile, and "Try again" asks the server.
import { type BlockDefinition, createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { ResolvedRecordType } from '@erp/config';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { endOwnWork } from '../../src/data/cache.ts';
import { createRuntimeQueryClient, loadPage, openablePages } from '../../src/index.ts';
import { deferred, type FakeApi, FakeApiError, fakeApi, meOf } from '../data/helpers.tsx';
import {
  button,
  click,
  config,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  settle,
} from '../render/helpers.tsx';

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const MOMENT = '0190a2c4-0000-7000-8000-000000000012';
const PLACE = '0190a2c4-0000-7000-8000-000000000013';
const sale = {
  id: TYPE,
  key: 'x_sale',
  name: { en: 'Sale' },
  pluralName: { en: 'Sales' },
  storage: 'json',
  fields: [
    { id: MOMENT, key: 'x_at', typeId: TYPE, type: 'dateTime', name: { en: 'At' }, order: 1 },
    { id: PLACE, key: 'x_place', typeId: TYPE, type: 'text', name: { en: 'Place' }, order: 2 },
  ],
  access: {},
} as unknown as ResolvedRecordType;

const table = node('report.table', {
  typeId: TYPE,
  range: { fieldId: MOMENT, fromVar: 'from', toVar: 'to' },
  filter: { v: 1, root: { op: 'ne', left: { field: PLACE }, right: { var: 'vars.not' } } },
  groupBy: { field: PLACE },
  measures: [{ key: 'n', fn: 'count' }],
  totalRow: true,
});
const vars = [
  { name: 'from', type: 'date' as const, initial: '2026-01-01' },
  { name: 'to', type: 'date' as const, initial: '2026-01-31' },
  { name: 'not', type: 'text' as const, initial: 'Moon' },
];
const cfg = {
  ...config([page('report', 'Report', table, { vars })], [nav('i', 'Report', 'report')]),
  recordTypes: [sale],
};
const me = { ...meOf(), features: ['core', 'reports.pages'] };

let app: MountedApp | undefined;
let client: QueryClient;
beforeEach(() => {
  client = createRuntimeQueryClient();
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...real.call(this), timeZone: 'America/New_York' };
  });
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  client.clear();
  vi.restoreAllMocks();
});

function source() {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const fake: FakeApi = fakeApi();
  fake.me.mockResolvedValue(me);
  fake.totals.mockImplementation(async (input: { groupBy?: unknown }) => ({
    groups: input.groupBy ? [{ key: 'Ghent', values: [3] }] : [{ key: null, values: [3] }],
    truncated: false,
  }));
  const rt = { config: cfg, registry, api: fake.api, openable: openablePages(cfg) };
  return { rt, fake, registry };
}
const keys = () =>
  client
    .getQueryCache()
    .findAll({ queryKey: ['records'] })
    .map((q) => q.queryKey);
const cells = () => [...(app?.host.querySelectorAll('td, th') ?? [])].map((c) => c.textContent);

it('the prefetch reads what the table asks, under the same keys', async () => {
  const { rt, fake, registry } = source();
  await loadPage(rt, client, '/p/report', me);
  const warmed = keys();
  expect(warmed).toHaveLength(2);
  const compare = (op: string, field: string, value: string) => ({
    op,
    left: { field },
    right: { value },
  });
  const args = [
    compare('ne', PLACE, 'Moon'),
    compare('gte', MOMENT, '2026-01-01T05:00:00.000Z'),
    compare('lt', MOMENT, '2026-02-01T05:00:00.000Z'),
  ];
  const asked = {
    typeId: TYPE,
    filter: { v: 1, root: { op: 'and', args } },
    measures: [{ fn: 'count' }],
  };
  // What a report's need holds besides the query (`report: true`) is not sent.
  expect(fake.totals.mock.calls.map(([input]) => input)).toEqual([
    { ...asked, groupBy: { field: PLACE } },
    asked,
  ]);

  // From here on the server is silent: what shows comes from the prefetch.
  fake.totals.mockImplementation(() => new Promise(() => {}));
  app = await mountApp(cfg, '/p/report', { api: fake.api, registry, queryClient: client });
  await settle();
  expect(cells()).toEqual(['Place', 'Count', 'Ghent', '3', 'Total', '3']);
  expect(keys()).toEqual(warmed);
});

it('"Try again" asks the server again, and shows what it answers', async () => {
  const { fake, registry } = source();
  const works = fake.totals.getMockImplementation();
  const data = { code: 'QUERY_TOO_SLOW', typeId: TYPE, field: PLACE };
  fake.totals.mockRejectedValue(new FakeApiError('QUERY_LIMIT', data));
  app = await mountApp(cfg, '/p/report', { api: fake.api, registry, queryClient: client });
  await settle();
  expect(app.host.querySelector('[role="alert"]')?.textContent).toMatch(/took too long/);
  expect(app.host.textContent).not.toContain('Place');
  const before = fake.totals.mock.calls.length;
  if (works) fake.totals.mockImplementation(works);
  await click(button('Try again'));
  await settle();
  expect(fake.totals.mock.calls.length).toBe(before + 2);
  expect(cells()).toEqual(['Place', 'Count', 'Ghent', '3', 'Total', '3']);
});

/** A block whose needs come when the test lets them. */
function lazyBlock() {
  const settings = z.object({});
  const module = deferred<void>();
  const def: BlockDefinition<z.infer<typeof settings>> = {
    type: 'lazy',
    version: 1,
    feature: 'core',
    settings,
    migrate: (s) => settings.parse(s),
    lazyData: async () => {
      await module.promise;
      return { data: () => [{ source: 'records', kind: 'record', typeId: TYPE, id: 'a' }] };
    },
    component: async () => ({ default: () => null }),
  };
  const registry = createRegistry();
  registry.register(def);
  const lazy = config([page('p', 'P', node('lazy'))], [nav('i', 'P', 'p')]);
  const fake = fakeApi();
  const rt = { config: lazy, registry, api: fake.api, openable: openablePages(lazy) };
  return { rt, fake, module };
}

it('a page waits for the module of the needs and for their reads', async () => {
  const { rt, fake, module } = lazyBlock();
  const answer = deferred<null>();
  fake.get.mockImplementation(() => answer.promise);
  let done = false;
  const loading = loadPage(rt, client, '/p/p', me).then(() => {
    done = true;
  });
  await settle();
  expect(done).toBe(false);
  expect(fake.get).not.toHaveBeenCalled();
  module.resolve();
  await settle();
  expect(fake.get).toHaveBeenCalledTimes(1);
  expect(done).toBe(false);
  answer.resolve(null);
  await loading;
});

it('a module that does not load holds nothing up', async () => {
  const { rt, fake, module } = lazyBlock();
  const loading = loadPage(rt, client, '/p/p', me);
  module.reject(new Error('chunk failed'));
  await expect(loading).resolves.toBeUndefined();
  expect(fake.get).not.toHaveBeenCalled();
});

it('asks nothing once the session ended while the module was on its way', async () => {
  const { rt, fake, module } = lazyBlock();
  const loading = loadPage(rt, client, '/p/p', me);
  endOwnWork();
  module.resolve();
  await loading;
  expect(fake.get).not.toHaveBeenCalled();
});
