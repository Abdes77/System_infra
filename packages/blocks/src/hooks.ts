// The only way a block reaches data (docs/ARCHITECTURE.md §9, SPEC R41): hooks that read the
// React context `@erp/runtime` provides. Blocks import no API client; the runtime supplies the
// implementations (TanStack Query, actions, page state) through `BlockRuntimeContext`.
import type { ResolvedRecordType } from '@erp/config';
import type { RecordRow, Values, ValuesPatch } from '@erp/records/model';
import { createContext, useContext } from 'react';
import type {
  Action,
  EventPayload,
  RecordsQuery,
  Scope,
  ScopeValue,
  TotalsQuery,
} from './contract.ts';

export type LoadStatus = 'pending' | 'success' | 'error';

/** An error of a data call: the API error code (`CONFLICT`, `FORBIDDEN`, …) and its message. */
export interface BlockDataError {
  code: string;
  message: string;
  /** On `CONFLICT`: the record as it is now on the server. */
  current?: RecordRow;
}

export interface RecordsState {
  status: LoadStatus;
  /** The rows of every page loaded so far. */
  rows: RecordRow[];
  error: BlockDataError | null;
  /** True when a further page exists. */
  hasMore: boolean;
  /** Loads the next page (keyset cursor); does nothing when there is none. */
  loadMore(): void;
  refetch(): void;
}
export interface RecordState {
  status: LoadStatus;
  /** `null` when the record does not exist or the user may not read it. */
  row: RecordRow | null;
  error: BlockDataError | null;
  refetch(): void;
}
export interface MeasureMoney {
  currency: string;
  amount: number;
}
export interface TotalsGroupState {
  key: string | number | boolean | null;
  /** One per measure, in the order of the query; money per currency. */
  values: (number | null | MeasureMoney[])[];
}
export interface TotalsState {
  status: LoadStatus;
  groups: TotalsGroupState[];
  truncated: boolean;
  error: BlockDataError | null;
}
export interface LabelsState {
  status: LoadStatus;
  /** Record id to its label. */
  labels: Readonly<Record<string, string>>;
}

/** What `useAction` gives a block: the five actions and the record changes. */
export interface ActionRunner {
  /** Runs one of the five actions; operands resolve against the payload and the page scope. */
  run(action: Action, payload?: EventPayload): Promise<void>;
  /** Shown at once, undone when the server refuses; rejects with a `BlockDataError`. */
  createRecord(typeId: string, values: Values): Promise<RecordRow>;
  /** Shown at once, undone when the server refuses; on `CONFLICT` rejects with `current`. */
  updateRecord(
    typeId: string,
    id: string,
    expectedVersion: number,
    values: ValuesPatch,
  ): Promise<RecordRow>;
  removeRecord(typeId: string, id: string, expectedVersion: number): Promise<void>;
  /** Prints the open page (PDF); absent where printing is not offered. */
  printPage?(): void;
}

/** The open page as a block sees it. */
export interface PageScope {
  pageId: string;
  /** User, time, page parameters and variables: what operands and expressions read. */
  scope: Scope;
  /** The record types and fields the user sees (from the resolved configuration). */
  recordTypes: readonly ResolvedRecordType[];
  setVariable(name: string, value: ScopeValue): void;
}

/**
 * What the runtime provides. The `use*` members are React hooks and follow the hook rules; the
 * block-facing hooks of this module call them and add nothing.
 */
export interface BlockRuntime {
  /** The tenant's feature keys; a block whose feature is not among them renders nothing. */
  features: readonly string[];
  useRecords(query: RecordsQuery): RecordsState;
  useRecord(typeId: string, id: string | null): RecordState;
  useTotals(query: TotalsQuery): TotalsState;
  useLabels(typeId: string, ids: readonly string[]): LabelsState;
  useAction(): ActionRunner;
  usePageScope(): PageScope;
}

export const BlockRuntimeContext = createContext<BlockRuntime | null>(null);
BlockRuntimeContext.displayName = 'BlockRuntimeContext';

/** The runtime of the surrounding page; throws a clear error outside one. */
export function useBlockRuntime(hook = 'useBlockRuntime'): BlockRuntime {
  const runtime = useContext(BlockRuntimeContext);
  if (!runtime) {
    throw new Error(
      `${hook} must be used inside a block runtime: no BlockRuntimeContext provider (from @erp/runtime) is above this component`,
    );
  }
  return runtime;
}

/** Records of one type, page by page. */
export function useRecords(query: RecordsQuery): RecordsState {
  return useBlockRuntime('useRecords').useRecords(query);
}
/** One record; `id` null reads nothing. */
export function useRecord(typeId: string, id: string | null): RecordState {
  return useBlockRuntime('useRecord').useRecord(typeId, id);
}
/** Totals computed on the server. */
export function useTotals(query: TotalsQuery): TotalsState {
  return useBlockRuntime('useTotals').useTotals(query);
}
/** The labels of records of one type (reference fields). */
export function useLabels(typeId: string, ids: readonly string[]): LabelsState {
  return useBlockRuntime('useLabels').useLabels(typeId, ids);
}
/** Runs actions and record changes. */
export function useAction(): ActionRunner {
  return useBlockRuntime('useAction').useAction();
}
/** Page parameters, variables, user and the visible record types. */
export function usePageScope(): PageScope {
  return useBlockRuntime('usePageScope').usePageScope();
}
