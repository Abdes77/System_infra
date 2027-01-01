// The variables a page starts with: the declared `initial` values, then the initial periods of its
// `report.params` for the day it is in the browser's zone. The page and its prefetch start from the
// same variables, and the prefetch gives a block's `data` the record types and the zone, so a report
// asks its first figures once: also over a date-time field, whose bounds are instants. How a page
// waits for the code of the periods is in periods-wait.test.tsx.
import {
  type BlockDefinition,
  type BlockProps,
  createRegistry,
  type DataNeed,
  usePageScope,
  useTotals,
} from '@erp/blocks';
import type { ResolvedRecordType } from '@erp/config';
import { blockFilter } from '@erp/print/report';
import type { Scope } from '@erp/records/expr';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  browserTimeZone,
  createRuntimeQueryClient,
  initialVars,
  loadPage,
  openablePages,
} from '../../src/index.ts';
import { loadPeriods } from '../../src/render/periods.ts';
import { fakeApi, meOf } from '../data/helpers.tsx';
import {
  config,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  scopeOf,
  settle,
  testRegistry,
} from './helpers.tsx';

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const DAY = '0190a2c4-0000-7000-8000-000000000011';
const MOMENT = '0190a2c4-0000-7000-8000-000000000012';
const sale = {
  id: TYPE,
  key: 'x_sale',
  name: { en: 'Sale' },
  pluralName: { en: 'Sales' },
  storage: 'json',
  labelFieldId: DAY,
  fields: [
    { id: DAY, key: 'x_day', typeId: TYPE, type: 'date', name: { en: 'Day' }, order: 1 },
    { id: MOMENT, key: 'x_at', typeId: TYPE, type: 'dateTime', name: { en: 'At' }, order: 2 },
  ],
  access: {},
} as unknown as ResolvedRecordType;

const settings = z.object({ fieldId: z.string() });
type SalesSettings = z.infer<typeof settings>;

/** The count of a block with a range over `fieldId`, as the report blocks build theirs. */
function query(
  { fieldId }: SalesSettings,
  scope: Scope,
  recordTypes: readonly ResolvedRecordType[],
  timeZone: string,
) {
  const range = { fieldId, fromVar: 'from', toVar: 'to' };
  const found = blockFilter({ typeId: TYPE, range }, scope, { recordTypes, timeZone });
  if (!found) throw new Error('the field of the range is unknown');
  return {
    typeId: TYPE,
    ...(found.filter ? { filter: found.filter } : {}),
    measures: [{ fn: 'count' as const }],
  };
}

const given = vi.fn();
const salesBlock: BlockDefinition<SalesSettings> = {
  type: 'sales',
  version: 1,
  feature: 'core',
  settings,
  migrate: (s) => settings.parse(s),
  data: (s, scope, recordTypes, _views, env): DataNeed[] => {
    given(recordTypes, env);
    if (!recordTypes || !env) return [];
    return [{ source: 'records', kind: 'totals', ...query(s, scope, recordTypes, env.timeZone) }];
  },
  component: async () => ({
    default: ({ settings: s }: BlockProps<SalesSettings>) => {
      const { scope, recordTypes } = usePageScope();
      const { status } = useTotals(query(s, scope, recordTypes, browserTimeZone() ?? 'UTC'));
      return <p>{status}</p>;
    },
  }),
};

const VARS = [
  { name: 'from', type: 'date' as const },
  { name: 'to', type: 'date' as const },
  { name: 'status', type: 'text' as const, initial: 'open' },
];
const params = (initial = 'thisMonth') =>
  node('report.params', { items: [{ kind: 'period', fromVar: 'from', toVar: 'to', initial }] });

/** The browser in `timeZone`; undone after each test. */
function inZone(timeZone: string): void {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...real.call(this), timeZone };
  });
}

let app: MountedApp | undefined;
let client: QueryClient;
beforeEach(() => {
  // The last day of January in UTC and in New York, the first of February in Tokyo.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-31T20:00:00.000Z') });
  client = createRuntimeQueryClient();
  given.mockClear();
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  client.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const JANUARY = { from: '2026-01-01', to: '2026-01-31' };
const FEBRUARY = { from: '2026-02-01', to: '2026-02-28' };

describe('initialVars', () => {
  beforeAll(loadPeriods);
  const at = { now: '2026-01-31T20:00:00.000Z', timeZone: 'UTC' };

  it('is the declared initial values, else null, for a page without report.params', () => {
    const plain = page('p', 'P', node('stack', { testId: 's' }), { vars: VARS });
    expect(initialVars(plain, at)).toEqual({ from: null, to: null, status: 'open' });
    expect(initialVars(page('p', 'P', node('text')), at)).toEqual({});
  });

  it('is the initial period in the zone, only where no date of it is declared', () => {
    const report = page('p', 'P', node('stack', {}, { children: [params()] }), { vars: VARS });
    expect(initialVars(report, at)).toEqual({ ...JANUARY, status: 'open' });
    expect(initialVars(report, { ...at, timeZone: 'Asia/Tokyo' })).toMatchObject(FEBRUARY);
    const [from, ...others] = VARS;
    const declared = [{ ...from, initial: '2020-01-01' }, ...others] as typeof VARS;
    expect(initialVars({ ...report, vars: declared }, at)).toMatchObject({
      from: '2020-01-01',
      to: null,
    });
  });

  it('takes no period from a tab whose feature the tenant lacks', () => {
    const tabs = node(
      'tabs',
      { tabs: [{ id: 'off', label: 'Off', feature: 'records.pdf' }] },
      { slots: { off: [params()] } },
    );
    const report = page('p', 'P', tabs, { vars: VARS });
    expect(initialVars(report, { ...at, features: [] })).toMatchObject({ from: null, to: null });
    expect(initialVars(report, { ...at, features: ['records.pdf'] })).toMatchObject(JANUARY);
  });

  it('holds the declared variables alone, whatever the bar names', () => {
    const [from, , status] = VARS;
    const bar = { root: node('stack', {}, { children: [params()] }) };
    const vars = (declared: unknown[]) =>
      initialVars({ ...bar, vars: declared as typeof VARS }, at);
    expect(vars([])).toEqual({});
    expect(vars([status])).toEqual({ status: 'open' });
    expect(vars([from, status])).toEqual({ from: null, status: 'open' });
  });
});

describe('a report page on the last day of a month', () => {
  const cases = [
    {
      timeZone: 'America/New_York',
      period: JANUARY,
      days: ['2026-01-01', '2026-02-01'],
      instants: ['2026-01-01T05:00:00.000Z', '2026-02-01T05:00:00.000Z'],
    },
    {
      timeZone: 'Asia/Tokyo',
      period: FEBRUARY,
      days: ['2026-02-01', '2026-03-01'],
      instants: ['2026-01-31T15:00:00.000Z', '2026-02-28T15:00:00.000Z'],
    },
  ];

  it.each(cases)('starts with the month it is in $timeZone', async ({ timeZone, period }) => {
    inZone(timeZone);
    const root = node('stack', { testId: 's' }, { children: [params(), node('scope')] });
    const scopeId = root.children?.[1]?.id as string;
    const cfg = config(
      [page('report', 'Report', root, { vars: VARS })],
      [nav('i', 'Report', 'report')],
    );
    app = await mountApp(cfg, '/p/report');
    expect(scopeOf(scopeId).vars).toEqual({ ...period, status: 'open' });
  });

  it.each(cases)(
    'reads its figures under the keys the prefetch warmed, in $timeZone',
    async ({ timeZone, days, instants }) => {
      inZone(timeZone);
      const root = node(
        'stack',
        { testId: 's' },
        {
          children: [params(), node('sales', { fieldId: DAY }), node('sales', { fieldId: MOMENT })],
        },
      );
      const cfg = {
        ...config([page('report', 'Report', root, { vars: VARS })], [nav('i', 'Report', 'report')]),
        recordTypes: [sale],
      };
      const registry = createRegistry();
      for (const def of testRegistry().list()) registry.register(def);
      registry.register(salesBlock);
      const { api, totals } = fakeApi();
      const keys = () =>
        client
          .getQueryCache()
          .findAll({ queryKey: ['records'] })
          .map((q) => q.queryKey);

      await loadPage(
        { config: cfg, registry, api, openable: openablePages(cfg) },
        client,
        '/p/report',
        meOf(),
      );
      expect(given).toHaveBeenCalledWith([sale], { timeZone });
      const warmed = keys();
      expect(warmed).toHaveLength(2);
      const bounds = totals.mock.calls.map((call) => {
        const [input] = call as unknown as [{ filter: { root: { args: Bound[] } } }];
        return input.filter.root.args.map((c) => [c.op, c.left.field, c.right.value]);
      });
      expect(bounds).toEqual([
        [
          ['gte', DAY, days[0]],
          ['lt', DAY, days[1]],
        ],
        [
          ['gte', MOMENT, instants[0]],
          ['lt', MOMENT, instants[1]],
        ],
      ]);

      // From here on the server is silent: what shows comes from the prefetch.
      totals.mockImplementation(() => new Promise(() => {}));
      app = await mountApp(cfg, '/p/report', { api, registry, queryClient: client });
      await settle();
      expect([...app.host.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
        'success',
        'success',
      ]);
      expect(keys()).toEqual(warmed);
    },
  );
});

interface Bound {
  op: string;
  left: { field: string };
  right: { value: string };
}
