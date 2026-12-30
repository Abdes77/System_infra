// The unit lookup of the data layer (step TUI02S04a): `BlockRuntime.orgUnits` exists for a
// workspace with `org.units` whose client can call `org.unitsList`; one request serves every
// component that uses `useUnits`, and none is made without one.
import {
  type BlockRuntime,
  BlockRuntimeContext,
  hasUnits,
  type UnitsState,
  useBlockRuntime,
  useUnits,
} from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../../src/index.ts';
import {
  deferred,
  FakeApiError,
  fakeApi,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  tick,
} from './helpers.tsx';

/** While true, the code that orders the units cannot be loaded. */
const code = vi.hoisted(() => ({ missing: false }));
vi.mock('@erp/blocks/fields/units', async (original) => {
  const { unitOptions } = await original<typeof import('@erp/blocks/fields/units')>();
  return {
    get unitOptions() {
      if (code.missing) throw new Error('Failed to fetch dynamically imported module');
      return unitOptions;
    },
  };
});

const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => ({}) }) });

interface Unit {
  id: string;
  parentId: string | null;
  kind: string;
  code: string | null;
  name: Record<string, string>;
  archived: boolean;
  version: number;
}
const unit = (id: string, name: Record<string, string>, parentId: string | null = null): Unit => ({
  id,
  parentId,
  kind: 'branch',
  code: null,
  name,
  archived: false,
  version: 1,
});
const UNITS = [
  unit('sales', { en: 'Sales', de: 'Verkauf' }, 'oslo'),
  unit('service', { en: 'Service', de: 'Dienst' }, 'oslo'),
  unit('oslo', { en: 'Oslo' }),
];

let mounted: Mounted | undefined;
let states: UnitsState[] = [];
let runtime: BlockRuntime | undefined;
let has: boolean | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  states = [];
  runtime = undefined;
  has = undefined;
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  await i18n.changeLanguage('en');
  vi.useRealTimers();
});

/** One field on screen: it asks for the units, and has a hook of its own after it, as widgets do. */
function Field({ n = 0 }: { n?: number }) {
  states[n] = useUnits();
  const [open] = useState(false);
  return open ? <p>open</p> : null;
}
/** A page without a unit field: it only looks whether there is a lookup. */
function Look() {
  runtime = useBlockRuntime();
  has = hasUnits();
  return null;
}
const fields = (count: number) => Array.from({ length: count }, (_, n) => <Field key={n} n={n} />);
const names = (n = 0) => states[n]?.units.map((u) => u.path.join(' / '));

function withUnits(unitsList = vi.fn(async () => ({ units: UNITS })), features = ['org.units']) {
  const fake = fakeApi();
  let current: { tenant: string; user?: string; features: string[] } = { tenant: 't1', features };
  fake.me.mockImplementation(async () => ({
    ...meOf({ tenant: current.tenant, ...(current.user ? { user: current.user } : {}) }),
    features: ['core', ...current.features],
  }));
  return {
    api: { ...fake.api, org: { unitsList } } as unknown as RuntimeApi,
    unitsList,
    /** What `me.get` answers from now on. */
    now: (next: Partial<typeof current>) => {
      current = { ...current, ...next };
    },
  };
}

const show = (api: RuntimeApi, node: ReactNode) =>
  mountRuntime(api, <I18nextProvider i18n={i18n}>{node}</I18nextProvider>);

describe('BlockRuntime.orgUnits', () => {
  it('exists with the feature and org.unitsList, and asks nothing before a component uses it', async () => {
    const { api, unitsList } = withUnits();
    mounted = await show(api, <Look />);
    await tick(61_000);
    expect(runtime?.orgUnits).toBeDefined();
    expect(has).toBe(true);
    expect(unitsList).not.toHaveBeenCalled();
  });

  it('is absent when the feature is off: no units and no call', async () => {
    const { api, unitsList } = withUnits(undefined, []);
    mounted = await show(api, [<Look key="look" />, <Field key="field" />]);
    await flush();
    expect(runtime?.orgUnits).toBeUndefined();
    expect(has).toBe(false);
    expect(states[0]).toMatchObject({ status: 'success', units: [] });
    states[0]?.refetch();
    await flush();
    expect(unitsList).not.toHaveBeenCalled();
  });

  it('is absent when the client has no org', async () => {
    const { api } = withUnits();
    const { org: _org, ...without } = api;
    mounted = await show(without, [<Look key="look" />, <Field key="field" />]);
    await flush();
    expect(runtime?.orgUnits).toBeUndefined();
    expect(has).toBe(false);
    expect(states[0]).toMatchObject({ status: 'success', units: [] });
  });

  it('answers empty for a runtime without a unit lookup', async () => {
    const root = createRoot(document.createElement('div'));
    const bare = { features: ['core'] } as unknown as BlockRuntime;
    await act(async () => {
      root.render(
        <BlockRuntimeContext.Provider value={bare}>
          <Look />
          <Field />
        </BlockRuntimeContext.Provider>,
      );
    });
    expect(has).toBe(false);
    expect(states[0]).toMatchObject({ status: 'success', units: [] });
    await act(async () => root.unmount());
  });
});

describe('useUnits', () => {
  it('makes one call for thirty users of the hook, and they share one tree', async () => {
    const answer = deferred<{ units: Unit[] }>();
    const { api, unitsList } = withUnits(vi.fn(() => answer.promise));
    mounted = await show(api, fields(30));
    await flush();
    expect(states.map((s) => s.status)).toEqual(Array(30).fill('pending'));
    expect(states[0]?.units).toEqual([]);
    answer.resolve({ units: UNITS });
    await flush();
    expect(unitsList).toHaveBeenCalledTimes(1);
    expect(states).toHaveLength(30);
    for (const [n, state] of states.entries()) {
      expect(state.status).toBe('success');
      expect(names(n)).toEqual(['Oslo', 'Oslo / Sales', 'Oslo / Service']);
      expect(state.units).toBe(states[0]?.units);
    }
    expect(states[0]?.units[1]).toEqual({
      id: 'sales',
      name: { en: 'Sales', de: 'Verkauf' },
      path: ['Oslo', 'Sales'],
      depth: 1,
      archived: false,
    });
  });

  it('is fresh for 30 s: a field drawn before asks nothing, one drawn after asks again', async () => {
    const { api, unitsList } = withUnits();
    let draw: (count: number) => void = () => {};
    function Page() {
      const [count, setCount] = useState(1);
      draw = setCount;
      return <>{fields(count)}</>;
    }
    mounted = await show(api, <Page />);
    await flush();
    await tick(29_000);
    await act(async () => draw(2));
    await flush();
    expect(names(1)).toEqual(names(0));
    expect(unitsList).toHaveBeenCalledTimes(1);
    // The page stays open for minutes: nobody polls.
    await tick(120_000);
    expect(unitsList).toHaveBeenCalledTimes(1);
    await act(async () => draw(3));
    await flush();
    expect(unitsList).toHaveBeenCalledTimes(2);
  });

  it("orders and names in the reader's language, without a new call", async () => {
    const { api, unitsList } = withUnits();
    mounted = await show(api, <Field />);
    await flush();
    await act(async () => {
      await i18n.changeLanguage('de');
    });
    expect(names()).toEqual(['Oslo', 'Oslo / Dienst', 'Oslo / Verkauf']);
    expect(unitsList).toHaveBeenCalledTimes(1);
  });

  it('reports an error, and a new try of every field is one call', async () => {
    let down = true;
    const unitsList = vi.fn(async () => {
      if (down) throw new FakeApiError('INTERNAL_SERVER_ERROR');
      return { units: UNITS };
    });
    const { api } = withUnits(unitsList);
    mounted = await show(api, fields(30));
    await flush();
    expect(unitsList).toHaveBeenCalledTimes(1);
    expect(states[29]).toMatchObject({ status: 'error', units: [] });
    down = false;
    await act(async () => {
      for (const state of states) state.refetch();
    });
    await flush();
    expect(unitsList).toHaveBeenCalledTimes(2);
    expect(states[29]?.status).toBe('success');
    expect(names(29)).toEqual(['Oslo', 'Oslo / Sales', 'Oslo / Service']);

    // A re-read that fails leaves the units on screen.
    down = true;
    await act(async () => states[0]?.refetch());
    await flush();
    expect(unitsList).toHaveBeenCalledTimes(3);
    expect(states[0]?.status).toBe('success');
    expect(names(0)).toEqual(['Oslo', 'Oslo / Sales', 'Oslo / Service']);
  });

  it('reports an error, never an empty list, when the code that orders the units is not there', async () => {
    code.missing = true;
    const { api, unitsList } = withUnits();
    mounted = await show(api, fields(2));
    await flush();
    await tick(20_000);
    expect(states[1]).toMatchObject({ status: 'error', units: [] });
    code.missing = false;
    const asked = unitsList.mock.calls.length;
    await act(async () => states[1]?.refetch());
    await flush();
    expect(unitsList).toHaveBeenCalledTimes(asked + 1);
    expect(states[1]?.status).toBe('success');
    expect(names(1)).toEqual(['Oslo', 'Oslo / Sales', 'Oslo / Service']);
  });

  it('never shows the units of the workspace left while the new one is asked', async () => {
    let answer = Promise.resolve({ units: UNITS });
    const { api, unitsList, now } = withUnits(vi.fn(() => answer));
    mounted = await show(api, <Field />);
    await flush();
    expect(names()).toEqual(['Oslo', 'Oslo / Sales', 'Oslo / Service']);
    const second = deferred<{ units: Unit[] }>();
    answer = second.promise;
    now({ tenant: 't2' });
    await tick(31_000);
    expect(unitsList.mock.calls.length).toBeGreaterThan(1);
    expect(states[0]).toMatchObject({ status: 'pending', units: [] });
    second.resolve({ units: [unit('x', { en: 'Of T2' })] });
    await flush();
    expect(names()).toEqual(['Of T2']);
    // Each tenant's units are kept under its own key, and nothing of the first is left.
    const keys = mounted.client
      .getQueryCache()
      .findAll({ queryKey: ['orgUnits'] })
      .map((q) => q.queryKey);
    expect(keys).toEqual([['orgUnits', 't2']]);
  });

  it('never shows the units the person before saw once somebody else is signed in, and asks anew', async () => {
    // Another user of the same workspace in the same browser (`owner.test.tsx`): the key of the
    // units names the tenant alone, so only the emptied cache keeps the two apart.
    let answer = Promise.resolve({ units: UNITS });
    const { api, unitsList, now } = withUnits(vi.fn(() => answer));
    mounted = await show(api, <Field />);
    await flush();
    expect(names()).toEqual(['Oslo', 'Oslo / Sales', 'Oslo / Service']);
    const asked = unitsList.mock.calls.length;
    const second = deferred<{ units: Unit[] }>();
    answer = second.promise;
    now({ user: 'u2' });
    await tick(31_000);
    expect(unitsList.mock.calls.length).toBe(asked + 1);
    expect(states[0]).toMatchObject({ status: 'pending', units: [] });
    expect(mounted.client.getQueryData(['orgUnits', 't1'])).toBeUndefined();
    second.resolve({ units: [unit('x', { en: 'Of the second' })] });
    await flush();
    expect(names()).toEqual(['Of the second']);
  });

  it('goes when the feature is switched off while a field is on screen, and comes back', async () => {
    const { api, unitsList, now } = withUnits();
    mounted = await show(api, [<Look key="look" />, <Field key="field" />]);
    await flush();
    expect(names()).toHaveLength(3);
    now({ features: [] });
    await tick(31_000);
    expect(has).toBe(false);
    expect(states[0]).toMatchObject({ status: 'success', units: [] });
    const calls = unitsList.mock.calls.length;
    await tick(120_000);
    expect(unitsList).toHaveBeenCalledTimes(calls);
    now({ features: ['org.units'] });
    await tick(31_000);
    expect(has).toBe(true);
    expect(names()).toHaveLength(3);
  });

  it('does not break a field that was drawn before the feature was switched on', async () => {
    const { api, now } = withUnits(undefined, []);
    mounted = await show(api, [<Look key="look" />, <Field key="field" />]);
    await flush();
    now({ features: ['org.units'] });
    await tick(31_000);
    expect(has).toBe(true);
    expect(states[0]).toMatchObject({ status: 'success', units: [] });
  });

  it('gives 1,000 units, units of equal names, and ends on a cycle', async () => {
    const many = [
      ...Array.from({ length: 998 }, (_, i) =>
        unit(`u${i}`, { en: 'Team' }, i === 0 ? null : 'u0'),
      ),
      unit('a', { en: 'Round' }, 'b'),
      unit('b', { en: 'Trip' }, 'a'),
    ];
    const { api, unitsList } = withUnits(vi.fn(async () => ({ units: many })));
    mounted = await show(api, fields(2));
    await flush();
    expect(unitsList).toHaveBeenCalledTimes(1);
    expect(states[1]?.units).toHaveLength(1000);
    expect(new Set(states[1]?.units.map((u) => u.id)).size).toBe(1000);
    expect(names(1)?.slice(-2)).toEqual(['Round', 'Round / Trip']);
  });
});
