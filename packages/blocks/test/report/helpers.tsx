// A page runtime for the tests of the report blocks, over the fixtures of `@erp/print`'s own report
// tests: totals the test answers by query, names it gives or withholds, and a store so that a later
// answer is drawn as a poll would. `paper` is the print context with the server's words and the same
// answers, for the tests that compare a page with the PDF.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import type { DocNode } from '@erp/print';
import type { Scope } from '@erp/records/expr';
import { act, useSyncExternalStore } from 'react';
import { vi } from 'vitest';
import { REPORT_TYPES, reportCtx, SCOPE } from '../../../print/test/report/fixtures.ts';
import type {
  BlockRuntime,
  LoadStatus,
  MoneyState,
  RecordsState,
  TotalsGroupState,
  TotalsQuery,
  TotalsState,
} from '../../src';
import { reportTimeZone } from '../../src/report/context.ts';

export const NODE_ID = '0190a2c4-0000-7000-8000-0000000000e9';
export const node = (type: string, settings: unknown): BlockNode =>
  ({ id: NODE_ID, type, v: 1, settings }) as BlockNode;

export const ready = (
  groups: TotalsGroupState[],
  more: Partial<TotalsState> = {},
): TotalsState => ({
  status: 'success',
  groups,
  truncated: false,
  error: null,
  ...more,
});
export const PENDING: TotalsState = {
  status: 'pending',
  groups: [],
  truncated: false,
  error: null,
};
export const failed = (
  code: string,
  issue?: { path: string; code: string },
  more: Partial<TotalsState> = {},
): TotalsState => ({
  ...PENDING,
  status: 'error',
  error: { code, message: 'server words that never show', ...(issue ? { issues: [issue] } : {}) },
  ...more,
});

export interface Names {
  /** By `<typeId>:<id>`. */
  labels?: Record<string, string>;
  people?: Record<string, string>;
  status?: LoadStatus;
}
export interface ReportOptions {
  /** The answer to a query: the grouped one, or the foot (without `groupBy`). */
  totals: (query: TotalsQuery) => TotalsState;
  /** The answer to a list read; without it the block may read none. */
  records?: (query: Parameters<BlockRuntime['useRecords']>[0]) => RecordsState;
  names?: Names;
  recordTypes?: ResolvedRecordType[];
  scope?: Scope;
  building?: boolean;
  money?: MoneyState;
}

export function reportRuntime(options: ReportOptions) {
  let now = options;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const useNow = () => useSyncExternalStore(subscribe, () => now);
  const useTotals = vi.fn((query: Parameters<BlockRuntime['useTotals']>[0]) =>
    useNow().totals(query as TotalsQuery),
  );
  const useRecords = vi.fn<BlockRuntime['useRecords']>((query) => {
    const { records } = useNow();
    return records ? records(query) : unused();
  });
  const useLabels = vi.fn<BlockRuntime['useLabels']>((typeId, ids) => {
    const { labels = {}, status = 'success' } = useNow().names ?? {};
    const found = ids.flatMap((id) => {
      const label = labels[`${typeId}:${id}`];
      return label === undefined ? [] : [[id, label] as const];
    });
    return { status, labels: Object.fromEntries(found) };
  });
  const useNamesState = vi.fn((ids: readonly string[]) => {
    const { people = {}, status = 'success' } = useNow().names ?? {};
    const found = ids.flatMap((id) => (people[id] === undefined ? [] : [[id, people[id]]]));
    return { status, names: Object.fromEntries(found) as Record<string, string> };
  });
  const useMoney = vi.fn(
    (): MoneyState => useNow().money ?? { status: 'ready', context: null, rates: null },
  );
  const unused = (): never => {
    throw new Error('not used by a report block');
  };
  const scope = {
    pageId: '0190a2c4-0000-7000-8000-0000000000ea',
    scope: options.scope ?? SCOPE,
    recordTypes: options.recordTypes ?? REPORT_TYPES,
    setVariable: unused,
  };
  const runtime: BlockRuntime = {
    features: ['core', 'reports.pages'],
    useRecords,
    useRecord: unused,
    useTotals,
    useLabels,
    useMoney,
    people: {
      usePeople: unused,
      useNames: (ids) => useNamesState(ids).names,
      useNamesState,
    },
    useAction: unused,
    usePageScope: () => scope,
    ...(options.building ? { building: true as const } : {}),
  };
  /** What the next poll answers. */
  const answer = async (next: Partial<ReportOptions>) => {
    await act(async () => {
      now = { ...now, ...next };
      for (const listener of [...listeners]) listener();
    });
  };
  return { runtime, answer, useTotals, useLabels, useNamesState, useMoney, useRecords };
}

/** Grouped rows and their foot. */
export const answers =
  (
    groups: TotalsGroupState[],
    foot?: TotalsGroupState['values'],
    more: Partial<TotalsState> = {},
  ) =>
  (query: TotalsQuery): TotalsState =>
    query.groupBy ? ready(groups, more) : ready([{ key: null, values: foot ?? [] }]);

/** The server's print context with the answers and names of a page. */
export function paper(options: ReportOptions, lang = 'en') {
  return reportCtx({
    lang,
    scope: options.scope ?? SCOPE,
    recordTypes: options.recordTypes ?? REPORT_TYPES,
    timeZone: reportTimeZone(),
    labels: options.names?.labels ?? {},
    people: options.names?.people ?? {},
    totals: (need) => {
      const { status, error: _error, ...result } = options.totals(need as TotalsQuery);
      return status === 'success' ? result : null;
    },
  });
}

/** The first table of a printed block as rows of texts: headings, rows, foot. */
export function printedCells(doc: DocNode | null): string[][] {
  const table = doc?.kind === 'stack' ? doc.children.find((n) => n.kind === 'table') : null;
  if (table?.kind !== 'table') throw new Error('no table was printed');
  return [table.columns, ...table.rows, ...(table.foot ?? [])];
}

/** The table on the page as rows of texts; empty when there is none. */
export const shownCells = (host: ParentNode): string[][] =>
  [...host.querySelectorAll('table tr')].map((tr) =>
    [...tr.children].map((cell) => cell.textContent ?? ''),
  );
