// An open report page for the tests of the parameter bar and the export: real variables that start as
// `initialVars` of the runtime starts them, blocks through `BlockBoundary`, and files the test moves on.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import type { Scope, ScopeValue } from '@erp/records/expr';
import { act, useMemo, useState, useSyncExternalStore } from 'react';
import { vi } from 'vitest';
import { dayIn, withInitialPeriods } from '../../../print/src/report/periods.ts';
import { REPORT_TYPES } from '../../../print/test/report/fixtures.ts';
import {
  BlockBoundary,
  type BlockDataError,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  type LoadStatus,
  type OutputsRuntime,
  type PageScope,
  type PrintOutputInfo,
  type RecordsState,
  type ReportsRuntime,
  registerStandardBlocks,
} from '../../src';
import { reportTimeZone } from '../../src/report/context.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { node } from './helpers.tsx';

export const PAGE_ID = '0190a2c4-0000-7000-8000-0000000000ea';
export type Vars = Record<string, ScopeValue>;

interface Followed {
  status: LoadStatus;
  output: PrintOutputInfo | null;
  error: BlockDataError | null;
}

export const file = (id: string, more: Partial<PrintOutputInfo> = {}): PrintOutputInfo => ({
  id,
  source: 'report',
  format: 'pdf',
  state: 'queued',
  title: 'Report',
  createdAt: '2026-12-29T00:00:00.000Z',
  finishedAt: null,
  expiresAt: '2027-01-05T00:00:00.000Z',
  size: null,
  error: null,
  notices: [],
  attached: false,
  ...more,
});

export interface PageOptions {
  /** The declared variables with their `initial` values. */
  vars?: Vars;
  recordTypes?: ResolvedRecordType[];
  /** The rows a record search finds, and every name. */
  rows?: { id: string }[];
  labels?: Record<string, string>;
  people?: Record<string, string>;
  namesStatus?: LoadStatus;
  /** Without a people lookup, exports or files. */
  without?: ('people' | 'reports' | 'outputs')[];
  /** Whether the blocks are drawn at the start; `page.show` changes it. */
  shown?: boolean;
}

export async function openPage(nodes: BlockNode[], options: PageOptions = {}) {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const files = new Map<string, Followed>();
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  let made = 0;
  const exportPage = vi.fn<ReportsRuntime['exportPage']>(async () => ({ outputId: `o${++made}` }));
  const download = vi.fn<OutputsRuntime['download']>(async () => {});
  /** The variables of each drawing: one entry per time the blocks would ask. */
  const seen: Vars[] = [];
  const followed: (string | null)[] = [];
  let namesStatus: LoadStatus = options.namesStatus ?? 'success';
  let userId = 'u1';
  let shown = options.shown ?? true;
  let setVariable: PageScope['setVariable'] = () => {};

  const useNamesState = (ids: readonly string[]) => {
    const status = useSyncExternalStore(subscribe, () => namesStatus);
    const all = status === 'pending' ? {} : (options.people ?? {});
    return {
      status,
      names: Object.fromEntries(Object.entries(all).filter(([id]) => ids.includes(id))),
    };
  };
  const unused = (): never => {
    throw new Error('not used by these blocks');
  };
  const rows = (options.rows ?? []) as RecordsState['rows'];
  const useRecords = vi.fn<BlockRuntime['useRecords']>(() => ({
    status: 'success',
    rows,
    error: null,
    hasMore: false,
    loadMore: () => {},
    refetch: () => {},
  }));
  const without = new Set(options.without);
  const runtime: Omit<BlockRuntime, 'usePageScope'> = {
    features: ['core', 'reports.pages', 'reports.export'],
    useRecords,
    useRecord: unused,
    useTotals: unused,
    useAction: unused,
    useLabels: (_typeId, ids) => ({
      status: 'success',
      labels: Object.fromEntries(
        Object.entries(options.labels ?? {}).filter(([id]) => ids.includes(id)),
      ),
    }),
    ...(without.has('people')
      ? {}
      : {
          people: {
            usePeople: (query) => ({
              status: 'success',
              people: Object.entries(options.people ?? {})
                .filter(([, name]) => query && name.toLowerCase().startsWith(query.toLowerCase()))
                .map(([id, name]) => ({ id, name })),
            }),
            useNames: (ids) => useNamesState(ids).names,
            useNamesState,
          },
        }),
    ...(without.has('reports') ? {} : { reports: { exportPage } }),
    ...(without.has('outputs')
      ? {}
      : {
          outputs: {
            useOutput: (id) => {
              followed.push(id);
              return useSyncExternalStore(subscribe, () =>
                id === null ? NOTHING : (files.get(id) ?? WAITING),
              );
            },
            download,
          },
        }),
  };

  function Page() {
    const [vars, setVars] = useState<Vars>(() =>
      withInitialPeriods(
        { id: PAGE_ID, type: 'text', v: 1, settings: {}, children: nodes } as BlockNode,
        options.vars ?? {},
        dayIn(new Date().toISOString(), reportTimeZone()),
      ),
    );
    // One function for as long as the page is open, as in the runtime.
    const [set] = useState<PageScope['setVariable']>(() => (name: string, value: ScopeValue) => {
      if (!Object.hasOwn(options.vars ?? {}, name)) throw new Error(`no variable ${name}`);
      setVars((prev) => (Object.is(prev[name], value) ? prev : { ...prev, [name]: value }));
    });
    setVariable = set;
    const who = useSyncExternalStore(subscribe, () => userId);
    const drawn = useSyncExternalStore(subscribe, () => shown);
    const pageScope = useMemo<PageScope>(() => {
      const scope: Scope = { user: { id: who }, now: new Date().toISOString(), page: {}, vars };
      seen.push(vars);
      const recordTypes = options.recordTypes ?? REPORT_TYPES;
      return { pageId: PAGE_ID, scope, recordTypes, setVariable: set };
    }, [vars, who, set]);
    const value = useMemo<BlockRuntime>(
      () => ({ ...runtime, usePageScope: () => pageScope }),
      [pageScope],
    );
    return (
      <BlockRuntimeContext.Provider value={value}>
        {drawn ? nodes.map((n, i) => <BlockBoundary key={i} registry={registry} node={n} />) : null}
      </BlockRuntimeContext.Provider>
    );
  }

  const view: Mounted = mount();
  await view.render(<Page />);
  const tell = () =>
    act(async () => {
      for (const listener of [...listeners]) listener();
    });
  return {
    host: view.host,
    view,
    seen,
    followed,
    exportPage,
    download,
    useRecords,
    vars: () => seen.at(-1) as Vars,
    /** An action or another block sets a variable. */
    set: (values: Vars) =>
      act(async () => {
        for (const [name, value] of Object.entries(values)) setVariable(name, value);
      }),
    show: async (is: boolean) => {
      shown = is;
      await tell();
    },
    signIn: async (id: string) => {
      userId = id;
      await tell();
    },
    names: async (status: LoadStatus) => {
      namesStatus = status;
      await tell();
    },
    /** What the next poll answers; `queryError` is a failed question. */
    answer: async (id: string, next: Partial<PrintOutputInfo>, queryError?: BlockDataError) => {
      files.set(id, {
        status: queryError ? 'error' : 'success',
        output: file(id, next),
        error: queryError ?? null,
      });
      await tell();
    },
  };
}
const NOTHING: Followed = { status: 'success', output: null, error: null };
const WAITING: Followed = { status: 'pending', output: null, error: null };

export type OpenedPage = Awaited<ReturnType<typeof openPage>>;
export const params = (...items: unknown[]) => node('report.params', { items });
export const exporting = (formats: string[] = ['pdf', 'xlsx']) =>
  node('report.export', { formats });
export const period = (more: Record<string, unknown> = {}) => ({
  kind: 'period',
  fromVar: 'from',
  toVar: 'to',
  initial: 'thisMonth',
  ...more,
});

// ---------- what a person does ----------

/** The control a label names. */
export function field<T extends HTMLElement = HTMLInputElement>(host: ParentNode, name: string): T {
  const label = [...host.querySelectorAll('label')].find((l) => l.textContent === name);
  const control = label && document.getElementById(label.htmlFor);
  if (!control) throw new Error(`no field ${name}`);
  return control as T;
}
export const button = (host: ParentNode, name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement;

/** Types into a field or chooses in a select; `bad`: the browser says the date is not whole. */
export async function type(control: HTMLElement, value: string, bad = false): Promise<void> {
  const input = control as HTMLInputElement;
  Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: bad } });
  const proto = Object.getPrototypeOf(input) as object;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
export const press = (control: HTMLElement) =>
  act(async () => {
    control.click();
  });
export const key = (control: HTMLElement, name: string) =>
  act(async () => {
    control.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
  });

/** The browser in `timeZone`, at `now`; undone by `vi.restoreAllMocks` and `vi.useRealTimers`. */
export function at(now: string, timeZone = 'UTC'): void {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...real.call(this), timeZone };
  });
}
