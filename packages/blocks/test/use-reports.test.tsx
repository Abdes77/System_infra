// `useReports()` (docs/design/part-10.md 4.3 "Client"): null without `BlockRuntime.reports`;
// otherwise it binds the open page's id and its variables from `usePageScope()`, keeping only
// string, number, boolean and null values, so a block sends only the format. `useOutputs()` and
// `useEmailTemplates()` give the runtime's member as it is, or null, whatever `print` is.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type EmailTemplatesRuntime,
  type OutputsRuntime,
  type PageScope,
  type ReportsRuntime,
  useEmailTemplates,
  useOutputs,
  usePrint,
  useReports,
} from '../src';
import { fakeRuntime } from './contract/helpers.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(runtime: BlockRuntime) {
  return renderHook(runtime, useReports);
}

function renderHook<T>(runtime: BlockRuntime, useHook: () => T): T[] {
  const seen: T[] = [];
  const Probe = () => {
    seen.push(useHook());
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

describe('useOutputs and useEmailTemplates', () => {
  it('are null when the runtime has no such member', () => {
    expect(renderHook(fakeRuntime(['core']), useOutputs)).toEqual([null]);
    expect(renderHook(fakeRuntime(['core']), useEmailTemplates)).toEqual([null]);
  });

  it('give the member of the runtime, also when it has no `print`', () => {
    const outputs: OutputsRuntime = {
      useOutput: () => ({ status: 'success', output: null, error: null }),
      download: async () => {},
    };
    const emails: EmailTemplatesRuntime = {
      useEmailPreview: () => ({ status: 'success', email: null, error: null }),
    };
    const runtime: BlockRuntime = { ...fakeRuntime(['core']), outputs, emails };
    expect(renderHook(runtime, useOutputs)[0]).toBe(outputs);
    expect(renderHook(runtime, useEmailTemplates)[0]).toBe(emails);
    expect(renderHook(runtime, usePrint)).toEqual([null]);
  });
});
