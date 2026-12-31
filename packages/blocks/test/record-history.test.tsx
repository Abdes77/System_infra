// `useRecordHistory()`: null without `BlockRuntime.useRecordHistory`, otherwise the runtime's
// history of the record, unchanged.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type HistoryState,
  useRecordHistory,
} from '../src';
import { fakeRuntime } from './contract/helpers.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(runtime: BlockRuntime, id: string | null): (HistoryState | null)[] {
  const seen: (HistoryState | null)[] = [];
  const Probe = () => {
    seen.push(useRecordHistory('task', id));
    return null;
  };
  const root = createRoot(document.createElement('div'));
  act(() =>
    root.render(
      <BlockRuntimeContext.Provider value={runtime}>
        <Probe />
      </BlockRuntimeContext.Provider>,
    ),
  );
  act(() => root.unmount());
  return seen;
}

describe('useRecordHistory', () => {
  it('is null when the runtime has no history, whatever the features say', () => {
    expect(render(fakeRuntime(['core']), 'a')).toEqual([null]);
    expect(render(fakeRuntime(['core', 'records.history']), 'a')).toEqual([null]);
  });

  it('gives what the runtime gives, for the type and id asked', () => {
    const state: HistoryState = {
      entries: [
        {
          version: 2,
          at: '2026-12-01T12:00:00.000Z',
          action: 'update',
          actor: { userId: 'u1', staff: false, system: false },
          changes: { title: ['Old', null] },
          cause: { kind: 'link', typeId: 'project', recordId: 'p1' },
        },
      ],
      isLoading: false,
      error: null,
      hasMore: true,
      loadMore: vi.fn(),
      refetch: vi.fn(),
    };
    const member = vi.fn(() => state);
    const runtime: BlockRuntime = { ...fakeRuntime(['core']), useRecordHistory: member };
    expect(render(runtime, 'a')[0]).toBe(state);
    expect(member).toHaveBeenLastCalledWith('task', 'a');
    render(runtime, null);
    expect(member).toHaveBeenLastCalledWith('task', null);
  });
});
