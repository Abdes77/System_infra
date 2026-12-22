// `useReports()` (docs/design/part-10.md 4.3 "Client"): null without `BlockRuntime.reports`;
// otherwise it binds the open page's id and its variables from `usePageScope()`, keeping only
// string, number, boolean and null values, so a block sends only the format.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type PageScope,
  type ReportsRuntime,
  useReports,
} from '../src';
import { fakeRuntime } from './contract/helpers.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Seen = ReturnType<typeof useReports>;

function render(runtime: BlockRuntime): Seen[] {
  const seen: Seen[] = [];
  const Probe = () => {
    seen.push(useReports());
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

describe('useReports', () => {
  it('is null when the runtime has no reports member', () => {
    expect(render(fakeRuntime(['core']))).toEqual([null]);
  });

  it('binds the page id and the page variables; a block sends only the format', async () => {
    const exportPage = vi.fn<ReportsRuntime['exportPage']>(async () => ({ outputId: 'o1' }));
    const scope: PageScope = {
      pageId: 'sales-report',
      scope: {
        user: { id: 'u1' },
        now: '2026-12-17T10:00:00.000000Z',
        vars: { from: '2026-01-01', n: 3, flag: true, none: null, bad: ['x'] as never },
      },
      recordTypes: [],
      setVariable: vi.fn(),
    };
    const runtime: BlockRuntime = {
      ...fakeRuntime(['core', 'reports.export']),
      usePageScope: () => scope,
      reports: { exportPage },
    };
    const reports = render(runtime)[0];
    expect(reports).not.toBeNull();
    await expect(reports?.exportPage({ format: 'xlsx' })).resolves.toEqual({ outputId: 'o1' });
    expect(exportPage).toHaveBeenCalledWith({
      pageId: 'sales-report',
      vars: { from: '2026-01-01', n: 3, flag: true, none: null },
      format: 'xlsx',
    });
  });

  it('sends no variables for a page without any', async () => {
    const exportPage = vi.fn<ReportsRuntime['exportPage']>(async () => ({ outputId: 'o2' }));
    const runtime: BlockRuntime = {
      ...fakeRuntime(['core']),
      usePageScope: () => ({
        pageId: 'p',
        scope: { user: { id: null }, now: '2026-12-17T10:00:00.000000Z' },
        recordTypes: [],
        setVariable: vi.fn(),
      }),
      reports: { exportPage },
    };
    await render(runtime)[0]?.exportPage({ format: 'pdf' });
    expect(exportPage).toHaveBeenCalledWith({ pageId: 'p', vars: {}, format: 'pdf' });
  });
});
