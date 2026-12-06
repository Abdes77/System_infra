import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type PageScope,
  type RecordsState,
  useAction,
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
