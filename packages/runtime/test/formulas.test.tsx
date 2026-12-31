// Formula plans and computed values in the data layer (step T07DS13; docs/design/part-07.md 4.8):
// the runtime's `formulas` member exists when the client has `formulas.plans` and
// `records.computed`; `usePlans` loads once per configuration version; `useComputed` reads in
// chunks of 200, passes `partial` and `stale` through, and fetches again every 5 seconds while a
// value is `stale`; the device copy never stores their keys.
import {
  type BlockRuntime,
  type ComputedState,
  type TypePlans,
  useBlockRuntime,
  useComputed,
  useFormulaPlans,
} from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toDataError } from '../src/data/errors.ts';
import { COMPUTED_CHUNK, COMPUTED_STALE_MS } from '../src/data/formulas.ts';
import { plansKey, recordKey } from '../src/data/keys.ts';
import {
  type DeviceStore,
  importDeviceKey,
  openDeviceStore,
  PERSIST_INTERVAL_MS,
  type PersistRules,
  persistQueries,
  type RuntimeApi,
  wipeAllDeviceCopies,
} from '../src/index.ts';
import {
  actions,
  deferred,
  FakeApiError,
  fakeApi,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  Probe,
  seen as probed,
  row,
  TotalsProbe,
  tick,
} from './data/helpers.tsx';
import { rawKey } from './device/fake-idb.ts';

const TYPE = 'task';

const plansOf = (marker: string): TypePlans => ({
  computed: { total: { plan: { marker } as never, mode: 'read' } },
  defaults: {},
  showWhen: {},
  rules: [{ id: 'r1', plan: null, message: { en: marker } }],
});

let mounted: Mounted | undefined;
const seen: {
  runtime?: BlockRuntime;
  plans?: TypePlans | null;
  other?: TypePlans | null;
  computed?: ComputedState;
} = {};

function PlansProbe({ typeId = TYPE }: { typeId?: string }) {
  seen.runtime = useBlockRuntime();
  seen.plans = useFormulaPlans(typeId);
  return null;
}
function SecondPlansProbe() {
  seen.other = useFormulaPlans(TYPE);
  return null;
}
function ComputedProbe({ ids }: { ids: readonly string[] }) {
  seen.runtime = useBlockRuntime();
  seen.computed = useComputed(TYPE, ids);
  return null;
}
const computed = (): ComputedState => {
  if (!seen.computed) throw new Error('the probe has not rendered');
  return seen.computed;
};

type Entry = ComputedState['values'][string][string];

/** A client with `formulas.plans` and `records.computed`, and `me` with the config version given. */
function withFormulas(
  options: { computedAnswer?: (ids: string[]) => ComputedState['values'] } = {},
) {
  const fake = fakeApi();
  let configVersion = 1;
  fake.me.mockImplementation(async () => ({ ...meOf(), configVersion }));
  const plans = vi.fn(async () => ({
    types: { [TYPE]: plansOf(`v${configVersion}`) } as Record<string, TypePlans>,
  }));
  const computedFn = vi.fn(async (input: { typeId: string; ids: string[] }) =>
    (options.computedAnswer ?? ((ids) => Object.fromEntries(ids.map((id) => [id, ok(id)]))))(
      input.ids,
    ),
  );
  const api = {
    ...fake.api,
    records: { ...fake.api.records, computed: computedFn },
    formulas: { plans },
  } as unknown as RuntimeApi;
  return {
    ...fake,
    api,
    plans,
    computed: computedFn,
    setConfigVersion: (v: number) => {
      configVersion = v;
    },
  };
}

const ok = (id: string): Record<string, Entry> => ({ total: { value: id.length, partial: false } });
const ids = (n: number, prefix = 'r') =>
  Array.from({ length: n }, (_, k) => `${prefix}${String(k).padStart(4, '0')}`);

describe('BlockRuntime.formulas', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const key of Object.keys(seen)) delete seen[key as keyof typeof seen];
  });
  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
  });

  it('loads the plans once for two blocks, and again after the configVersion changes', async () => {
    const f = withFormulas();
    mounted = await mountRuntime(
      f.api,
      <>
        <PlansProbe />
        <SecondPlansProbe />
      </>,
    );
    await flush();
    expect(f.plans).toHaveBeenCalledTimes(1);
    expect(seen.plans?.computed.total?.mode).toBe('read');
    expect(seen.plans).toBe(seen.other);
    expect(seen.plans?.rules[0]?.message.en).toBe('v1');

    // `me` is read every 30 seconds: the same configVersion loads nothing again.
    await tick(31_000);
    expect(f.plans).toHaveBeenCalledTimes(1);

    f.setConfigVersion(2);
    await tick(31_000);
    expect(f.plans).toHaveBeenCalledTimes(2);
    expect(seen.plans?.rules[0]?.message.en).toBe('v2');
    expect(seen.other?.rules[0]?.message.en).toBe('v2');
  });

  it('tries a failed load of the plans again, and stops once they are loaded', async () => {
    const f = withFormulas();
    f.plans.mockRejectedValueOnce(new FakeApiError('INTERNAL_SERVER_ERROR'));
    mounted = await mountRuntime(f.api, <PlansProbe />);
    await flush();
    expect(f.plans).toHaveBeenCalledTimes(1);
    expect(seen.plans).toBeNull();
    await tick(31_000);
    expect(f.plans).toHaveBeenCalledTimes(2);
    expect(seen.plans?.rules[0]?.message.en).toBe('v1');
    await tick(91_000);
    expect(f.plans).toHaveBeenCalledTimes(2);
  });

  it('answers null for a type without plans', async () => {
    const f = withFormulas();
    mounted = await mountRuntime(f.api, <PlansProbe typeId="unknown" />);
    await flush();
    expect(f.plans).toHaveBeenCalledTimes(1);
    expect(seen.plans).toBeNull();
  });

  it('is not gated on the feature records.formulas', async () => {
    const f = withFormulas();
    mounted = await mountRuntime(f.api, <PlansProbe />);
    await flush();
    expect((await f.api.me.get()).features).not.toContain('records.formulas');
    expect(seen.runtime?.formulas).toBeDefined();
    expect(seen.plans).not.toBeNull();
  });

  it('reads 450 ids in three calls of at most 200 and merges the answers', async () => {
    const f = withFormulas();
    const all = ids(450);
    mounted = await mountRuntime(f.api, <ComputedProbe ids={[...all].reverse()} />);
    await flush();
    expect(f.computed).toHaveBeenCalledTimes(3);
    const sizes = f.computed.mock.calls.map(([input]) => input.ids.length).sort((a, b) => a - b);
    expect(sizes).toEqual([50, COMPUTED_CHUNK, COMPUTED_CHUNK]);
    for (const [input] of f.computed.mock.calls) expect(input.typeId).toBe(TYPE);
    expect(Object.keys(computed().values).sort()).toEqual(all);
    expect(computed().values.r0449?.total).toEqual({ value: 5, partial: false });
    expect(computed().loading).toBe(false);
    expect(computed().error).toBeNull();
  });

  it('keys the read by type and the sorted ids: the same ids in another order read once', async () => {
    const f = withFormulas();
    mounted = await mountRuntime(
      f.api,
      <>
        <ComputedProbe ids={['b', 'a', 'b']} />
        <ComputedProbe ids={['a', 'b']} />
      </>,
    );
    await flush();
    expect(f.computed).toHaveBeenCalledTimes(1);
    expect(f.computed.mock.calls[0]?.[0]).toEqual({ typeId: TYPE, ids: ['a', 'b'] });
  });

  it('is loading until the first answer; no ids read nothing', async () => {
    const f = withFormulas();
    mounted = await mountRuntime(f.api, <ComputedProbe ids={[]} />);
    await flush();
    expect(f.computed).not.toHaveBeenCalled();
    expect(computed()).toMatchObject({ values: {}, loading: false, error: null });
  });

  it('passes partial, error and stale through, and does not fill stale: false', async () => {
    const answer: ComputedState['values'] = {
      a: {
        total: { value: null, partial: true },
        bad: { value: null, partial: false, error: 'divide_by_zero' },
        job: { value: 7, partial: false, stale: true },
      },
    };
    const f = withFormulas({ computedAnswer: () => answer });
    mounted = await mountRuntime(f.api, <ComputedProbe ids={['a']} />);
    await flush();
    const row = computed().values.a;
    expect(row?.total).toEqual({ value: null, partial: true });
    expect(row?.total && 'stale' in row.total).toBe(false);
    expect(row?.bad?.error).toBe('divide_by_zero');
    expect(row?.job).toEqual({ value: 7, partial: false, stale: true });
  });

  it('fetches again every 5 seconds while a value is stale, and stops when it is not', async () => {
    let calls = 0;
    const f = withFormulas({
      computedAnswer: () => {
        calls += 1;
        return calls < 3
          ? { a: { job: { value: 1, partial: false, stale: true } } }
          : { a: { job: { value: 2, partial: false } } };
      },
    });
    mounted = await mountRuntime(f.api, <ComputedProbe ids={['a']} />);
    await flush();
    expect(f.computed).toHaveBeenCalledTimes(1);
    expect(computed().values.a?.job?.stale).toBe(true);
    await tick(COMPUTED_STALE_MS);
    expect(f.computed).toHaveBeenCalledTimes(2);
    expect(computed().values.a?.job?.stale).toBe(true);
    await tick(COMPUTED_STALE_MS);
    expect(f.computed).toHaveBeenCalledTimes(3);
    expect(computed().values.a?.job).toEqual({ value: 2, partial: false });
    // Settled: no read every 5 seconds any more.
    await tick(COMPUTED_STALE_MS * 4);
    expect(f.computed).toHaveBeenCalledTimes(3);
  });

  it('gives the error of a failed read as data', async () => {
    const f = withFormulas();
    f.computed.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    mounted = await mountRuntime(f.api, <ComputedProbe ids={['a']} />);
    await flush();
    expect(computed().error).toMatchObject({ code: 'FORBIDDEN' });
    expect(computed().loading).toBe(false);
    expect(computed().values).toEqual({});
  });

  it('is absent without formulas.plans in the client: the wrappers answer null and empty', async () => {
    const fake = fakeApi();
    const api = {
      ...fake.api,
      records: { ...fake.api.records, computed: vi.fn() },
    } as unknown as RuntimeApi;
    mounted = await mountRuntime(
      api,
      <>
        <PlansProbe />
        <ComputedProbe ids={['a']} />
      </>,
    );
    await flush();
    expect(seen.runtime?.formulas).toBeUndefined();
    expect(seen.plans).toBeNull();
    expect(computed()).toEqual({ values: {}, loading: false, error: null });
  });

  it('is absent without records.computed in the client', async () => {
    const fake = fakeApi();
    const api = { ...fake.api, formulas: { plans: vi.fn() } } as unknown as RuntimeApi;
    mounted = await mountRuntime(api, <PlansProbe />);
    await flush();
    expect(seen.runtime?.formulas).toBeUndefined();
    expect(seen.plans).toBeNull();
  });
});

describe('writes of a form with formulas', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const key of Object.keys(seen)) delete seen[key as keyof typeof seen];
  });
  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
  });
  const refusal = async (call: Promise<unknown>) => {
    let error: unknown;
    await act(async () => {
      error = await call.then(
        () => undefined,
        (e: unknown) => e,
      );
    });
    return error;
  };

  it('keeps the ruleId of a refused rule, and nothing else of an issue', () => {
    const error = toDataError(
      new FakeApiError('VALIDATION', {
        issues: [
          { path: '', code: 'rule_failed', ruleId: 'r1', message: 'secret' },
          { path: 'f1', code: 'rule_error', ruleId: 7 },
          { path: 'f2', code: 'required' },
        ],
      }),
    );
    expect(error.issues).toEqual([
      { path: '', code: 'rule_failed', ruleId: 'r1' },
      { path: 'f1', code: 'rule_error' },
      { path: 'f2', code: 'required' },
    ]);
  });

  it('gives the ruleId to the block whose save was refused', async () => {
    const f = withFormulas();
    const issues = [{ path: 'f1', code: 'rule_failed', ruleId: 'r1' }];
    f.create.mockRejectedValue(new FakeApiError('VALIDATION', { issues }));
    f.update.mockRejectedValue(new FakeApiError('VALIDATION', { issues }));
    mounted = await mountRuntime(f.api, <Probe />);
    expect(await refusal(actions().createRecord(TYPE, {}))).toMatchObject({ issues });
    expect(await refusal(actions().updateRecord(TYPE, 'a', 1, {}))).toMatchObject({ issues });
  });

  it('sends a null in a create and shows the new row without that field', async () => {
    const f = withFormulas();
    const answer = deferred<RecordRow>();
    f.create.mockImplementation(() => answer.promise);
    mounted = await mountRuntime(f.api, <Probe />);
    let made!: Promise<RecordRow>;
    await act(async () => {
      made = actions().createRecord(TYPE, { title: 'New', discount: null });
    });
    await flush();
    const sent = f.create.mock.calls[0]?.[0] as { id: string };
    expect(sent).toMatchObject({ typeId: TYPE, values: { title: 'New', discount: null } });
    const shown = probed.records?.rows.find((r) => r.id === sent.id);
    expect(shown?.values).toEqual({ title: 'New' });
    answer.resolve(row(sent.id, { title: 'New' }));
    await act(async () => {
      await made;
    });
  });

  it.each([
    ['create', () => actions().createRecord('invoice_line', { title: 'New' })],
    ['update', () => actions().updateRecord('invoice_line', 'a', 1, { title: 'B' })],
    ['remove', () => actions().removeRecord('invoice_line', 'a', 1)],
  ])(
    'reads the computed values shown again after a %s of any type, not the plans',
    async (_, write) => {
      let round = 0;
      const f = withFormulas({
        computedAnswer: () => {
          round += 1;
          return { a: { total: { value: round, partial: false } } };
        },
      });
      mounted = await mountRuntime(
        f.api,
        <>
          <Probe />
          <PlansProbe />
          <ComputedProbe ids={['a']} />
        </>,
      );
      await flush();
      expect(computed().values.a?.total?.value).toBe(1);
      await act(async () => {
        await write();
      });
      await flush();
      expect(f.computed).toHaveBeenCalledTimes(2);
      expect(computed().values.a?.total?.value).toBe(2);
      expect(f.plans).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [false, 2],
    [true, 1],
  ])('a CSV file taken in, dryRun %s: they were read %i times', async (dryRun, times) => {
    const f = withFormulas();
    f.me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'records.csv'] }));
    const importCsv = vi.fn(async () => ({}));
    const api = { ...f.api, records: { ...f.api.records, importCsv } } as unknown as RuntimeApi;
    mounted = await mountRuntime(api, <ComputedProbe ids={['a']} />);
    await flush();
    expect(f.computed).toHaveBeenCalledTimes(1);
    await act(async () => {
      await seen.runtime?.csv?.importCsv({ typeId: 'invoice_line', csv: 'x', dryRun } as never);
    });
    await flush();
    expect(importCsv).toHaveBeenCalledTimes(1);
    expect(f.computed).toHaveBeenCalledTimes(times);
  });

  it('reads the totals again on `refetch`', async () => {
    const f = withFormulas();
    mounted = await mountRuntime(f.api, <TotalsProbe />);
    await flush();
    expect(f.totals).toHaveBeenCalledTimes(1);
    f.totals.mockResolvedValue({ groups: [{ key: null, values: [9] }], truncated: false });
    await act(async () => {
      await probed.totals?.refetch?.();
    });
    await flush();
    expect(f.totals).toHaveBeenCalledTimes(2);
    expect(probed.totals?.groups).toEqual([{ key: null, values: [9] }]);
  });
});

describe('the device copy', () => {
  const TENANT = '0190f400-0000-7000-8000-00000000000a';
  let store: DeviceStore;
  let client: QueryClient;
  let stop: () => void = () => {};

  beforeEach(async () => {
    await wipeAllDeviceCopies();
    const key = await importDeviceKey(rawKey().raw);
    store = await openDeviceStore(`${TENANT}:0190f400-0000-7000-8000-00000000000b`, key);
    await store.setProfile({ storeId: 'AAAAAAAAAAAAAAAAAAAAAA', branding: null });
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(async () => {
    stop();
    vi.useRealTimers();
    client.clear();
  });

  it('never stores the formulas keys, while a record beside them is stored', async () => {
    const rules: PersistRules = {
      versions: () => ({ permissionsVersion: 1, configVersion: 1 }),
      type: () => ({ digest: 'd-task-0000000001', offDevice: [] }),
      preview: false,
      enabled: () => true,
    };
    stop = persistQueries(client, store, rules);
    await client.fetchQuery({
      queryKey: recordKey(TENANT, TYPE, 'rec-1'),
      queryFn: async () => ({
        id: 'rec-1',
        typeId: TYPE,
        ownerId: 'u',
        createdAt: '2026-12-01T00:00:00.000Z',
        createdBy: 'u',
        updatedAt: '2026-12-01T00:00:00.000Z',
        updatedBy: 'u',
        version: 1,
        values: {},
      }),
    });
    await client.fetchQuery({
      queryKey: plansKey(TENANT, 1),
      queryFn: async () => ({ types: {} }),
    });
    await client.fetchQuery({
      queryKey: ['formulas', TENANT, 'computed', TYPE, ['rec-1']],
      queryFn: async () => ({ 'rec-1': ok('rec-1') }),
    });
    await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
    // The store seals on Node's thread pool: wait in real turns until it has written.
    const until = performance.now() + 10_000;
    let keys: string[] = [];
    while (performance.now() < until) {
      keys = (await store.load()).map((e) => JSON.stringify(e.queryKey));
      if (keys.length > 0) break;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect(keys).toEqual([JSON.stringify(recordKey(TENANT, TYPE, 'rec-1'))]);
    expect(keys.some((k) => k.includes('formulas'))).toBe(false);
  });
});
