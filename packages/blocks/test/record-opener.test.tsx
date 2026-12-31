// `useRecordTypes()` and `useRecordOpener()`: what a block may know without an open page. Both are
// optional members of the runtime; without them the block gets no types and no opener.
import type { ResolvedRecordType } from '@erp/config';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type RecordOpener,
  useRecordOpener,
  useRecordTypes,
} from '../src';
import { fakeRuntime } from './contract/helpers.tsx';

interface Seen {
  types: readonly ResolvedRecordType[];
  opener: RecordOpener | null;
}

/** What a block sees in each of `runtimes`, drawn one after the other. */
function render(...runtimes: (BlockRuntime | null)[]): Seen[] {
  const seen: Seen[] = [];
  const Probe = () => {
    seen.push({ types: useRecordTypes(), opener: useRecordOpener() });
    return null;
  };
  const root = createRoot(document.createElement('div'));
  try {
    for (const runtime of runtimes) {
      act(() =>
        root.render(
          <BlockRuntimeContext.Provider value={runtime}>
            <Probe />
          </BlockRuntimeContext.Provider>,
        ),
      );
    }
  } finally {
    act(() => root.unmount());
  }
  return seen;
}

describe('useRecordTypes and useRecordOpener', () => {
  it('give no types and no opener when the runtime has none', () => {
    const seen = render(fakeRuntime(['core']), fakeRuntime(['core']));
    expect(seen).toEqual([
      { types: [], opener: null },
      { types: [], opener: null },
    ]);
    // The same empty list each time, so that a memo of a block holds.
    expect(seen[1]?.types).toBe(seen[0]?.types);
  });

  it("give the runtime's own, and never ask for the page scope", () => {
    const recordTypes = [{ id: 't1' }] as unknown as ResolvedRecordType[];
    const opener: RecordOpener = { hrefOf: () => '/p/deal?item=r1', open: vi.fn() };
    // `usePageScope` of this runtime throws, as outside an open page.
    const [seen] = render({
      ...fakeRuntime(['core']),
      recordTypes,
      useRecordOpener: () => opener,
    });
    expect(seen?.types).toBe(recordTypes);
    expect(seen?.opener).toBe(opener);
    expect(opener.open).not.toHaveBeenCalled();
  });

  it('say what is missing outside a runtime', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(null)).toThrow(/useRecordTypes must be used inside a block runtime/);
    vi.restoreAllMocks();
  });
});
