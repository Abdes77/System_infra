import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type ModulesAccess,
  type PageScope,
  type RecordsState,
  useAction,
  useModuleRow,
  useModuleRows,
  useModuleSettings,
  useOperation,
  usePageScope,
  useRecord,
  useRecords,
  useTotals,
} from '../../src';
import { fakeRuntime } from './helpers.tsx';

const hooks = {
  useRecords: () => useRecords({ typeId: 't' }),
  useRecord: () => useRecord('t', null),
  useTotals: () => useTotals({ typeId: 't', measures: [{ fn: 'count' }] }),
  useAction: () => useAction(),
  usePageScope: () => usePageScope(),
};

afterEach(() => vi.restoreAllMocks());

function renderOnce(Component: () => null, runtime: BlockRuntime | null) {
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        runtime ? (
          <BlockRuntimeContext.Provider value={runtime}>
            <Component />
          </BlockRuntimeContext.Provider>
        ) : (
          <Component />
        ),
      ),
    );
  } finally {
    act(() => root.unmount());
  }
}

describe('data hooks', () => {
  for (const [name, hook] of Object.entries(hooks)) {
    it(`${name} throws a clear error outside a block runtime`, () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const Probe = () => {
        hook();
        return null;
      };
      expect(() => renderOnce(Probe, null)).toThrow(
        new RegExp(`${name} must be used inside a block runtime`),
      );
    });
  }

  it('only read the runtime of the context', () => {
    const rows: RecordsState = {
      status: 'success',
      rows: [],
      error: null,
      hasMore: false,
      loadMore() {},
      refetch() {},
    };
    const scope = { pageId: 'p', scope: { user: { id: null }, now: '' } } as unknown as PageScope;
    const runtime: BlockRuntime = {
      ...fakeRuntime(['core']),
      useRecords: vi.fn(() => rows),
      usePageScope: vi.fn(() => scope),
    };
    const seen: unknown[] = [];
    const Probe = () => {
      seen.push(useRecords({ typeId: 'company', limit: 5 }), usePageScope());
      return null;
    };
    renderOnce(Probe, runtime);
    expect(seen).toEqual([rows, scope]);
    expect(runtime.useRecords).toHaveBeenCalledWith({ typeId: 'company', limit: 5 });
  });
});

describe('the optional member `modules`', () => {
  const moduleHooks = {
    useModuleRows: () => useModuleRows({ view: 'members.all' }),
    useModuleRow: () => useModuleRow({ view: 'members.seats' }),
    useOperation: () => useOperation('members.remove'),
    useModuleSettings: () => useModuleSettings('invoicing', { entity: 'e1' }),
  };
  /** What the four hooks give, by name. */
  function answers(runtime: BlockRuntime) {
    let seen: { [K in keyof typeof moduleHooks]: ReturnType<(typeof moduleHooks)[K]> } | undefined;
    const Probe = () => {
      seen = {
        useModuleRows: moduleHooks.useModuleRows(),
        useModuleRow: moduleHooks.useModuleRow(),
        useOperation: moduleHooks.useOperation(),
        useModuleSettings: moduleHooks.useModuleSettings(),
      };
      return null;
    };
    renderOnce(Probe, runtime);
    if (!seen) throw new Error('the probe has not rendered');
    return seen;
  }

  for (const [name, hook] of Object.entries(moduleHooks)) {
    it(`${name} throws a clear error outside a block runtime`, () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const Probe = () => {
        hook();
        return null;
      };
      expect(() => renderOnce(Probe, null)).toThrow(
        new RegExp(`${name} must be used inside a block runtime`),
      );
    });
  }

  it('is not there: its hooks answer `unavailable`, and the others as before', async () => {
    const seen = answers(fakeRuntime(['core']));
    expect(seen.useModuleRows).toMatchObject({ status: 'unavailable', rows: [], hidden: [] });
    expect(seen.useModuleRow).toMatchObject({ status: 'unavailable', row: null, hidden: [] });
    expect(seen.useOperation.info).toBeNull();
    expect(await seen.useOperation.run({})).toEqual({ status: 'unavailable' });
    expect(seen.useModuleSettings).toMatchObject({ status: 'unavailable', canEdit: false });

    const given = { records: {}, record: {}, totals: {}, action: {}, scope: {} };
    const runtime = {
      ...fakeRuntime(['core']),
      useRecords: () => given.records,
      useRecord: () => given.record,
      useTotals: () => given.totals,
      useAction: () => given.action,
      usePageScope: () => given.scope,
    } as unknown as BlockRuntime;
    const today: unknown[] = [];
    const Probe = () => {
      today.push(...Object.values(hooks).map((hook) => hook()));
      return null;
    };
    renderOnce(Probe, runtime);
    expect(today).toHaveLength(5);
    Object.values(given).forEach((answer, i) => {
      expect(today[i]).toBe(answer);
    });
  });

  it('is there: its hooks hand on what it gives', async () => {
    const given = { rows: {}, one: {}, info: {}, settings: {}, outcome: {} };
    const modules = {
      view: vi.fn(() => null),
      useRows: vi.fn(() => given.rows),
      useOne: vi.fn(() => given.one),
      operation: vi.fn(() => given.info),
      run: vi.fn(async () => given.outcome),
      settings: vi.fn(() => given.settings),
      settingsHref: vi.fn(() => null),
    };
    const seen = answers({
      ...fakeRuntime(['core']),
      modules: modules as unknown as ModulesAccess,
    });
    expect(seen.useModuleRows).toBe(given.rows);
    expect(modules.useRows).toHaveBeenCalledWith({ view: 'members.all' });
    expect(seen.useModuleRow).toBe(given.one);
    expect(modules.useOne).toHaveBeenCalledWith({ view: 'members.seats' });
    expect(seen.useOperation.info).toBe(given.info);
    expect(modules.operation).toHaveBeenCalledWith('members.remove');
    expect(await seen.useOperation.run({ userId: 'u1' }, { version: 3 })).toBe(given.outcome);
    expect(modules.run).toHaveBeenCalledWith('members.remove', { userId: 'u1' }, { version: 3 });
    expect(seen.useModuleSettings).toBe(given.settings);
    expect(modules.settings).toHaveBeenCalledWith('invoicing', { entity: 'e1' });
  });
});
