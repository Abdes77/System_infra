// The data layer of the runtime (docs/ARCHITECTURE.md section 9): `RuntimeDataProvider` supplies
// `BlockRuntimeContext` and implements `useRecords`, `useRecord`, `useTotals` and `useLabels` on
// TanStack Query, and the record changes of `useAction` (`createRecord`, `updateRecord`,
// `removeRecord`) with an optimistic cache update; with `people.list` in its client also the
// people lookup (`usePeople`, `useNames`); with `comments` in its client and the feature
// `records.comments` also a record's timeline (`timeline.ts`); with `print.*` the printing, made
// files and e-mail previews of `print.ts`; with `formulas.plans` and `records.computed` the plans and computed values of
// `formulas.ts`. A read that names a view (`viewId`) is expanded by `views.ts` to the view's
// ordinary query first (docs/design/part-09.md 2.35). Everything lives in memory; a `device` boot
// (docs/design/part-13.md 2.11) fills the client before the first render, follows it, and is
// handed every new `me` answer (design 2.9: the feature gone, a support session, new versions).
// With the feature `changes.feed` and `changes` in its client the runtime follows the change feed
// (`feed.ts`, docs/design/part-06.md 2.7, 4.1) instead of re-reading every query every 30 s.

import type { TenantContract } from '@erp/api-contract';
import {
  type ActionRunner,
  type AskRunner,
  type BlockRuntime,
  BlockRuntimeContext,
  type CsvTransfer,
  type LabelsState,
  type MoneyRates,
  type MoneyState,
  type PageScope,
  type PeopleLookup,
  type PeopleState,
  type RecordState,
  type RecordsQuery,
  type RecordsState,
  type TimelineAccess,
  type TimelineEntry,
  type TimelineOptions,
  type TimelineState,
  type TotalsQuery,
  type TotalsState,
  type ViewRecordsQuery,
  type ViewTotalsQuery,
} from '@erp/blocks';
import type { ResolvedDataSource, ResolvedView } from '@erp/config';
import { newId } from '@erp/db/id';
import type { Scope } from '@erp/records/expr';
import type { RecordRow, Values, ValuesPatch } from '@erp/records/model';
import type { ContractRouterClient } from '@orpc/contract';
import {
  type QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { DeviceBoot } from '../device/boot.ts';
import {
  clearClient,
  createRuntimeQueryClient,
  FEED_ME_POLL_MS,
  feedPolling,
  gateFeedPolling,
  markFresh,
  POLL_MS,
  registerRuntimeClient,
  setFeedPolling,
} from './cache.ts';
import { createDataSourcesAccess } from './data-sources.ts';
import { endedWithoutAnswer, errorCodeOf, RuntimeDataError, toDataError } from './errors.ts';
import { startFeed } from './feed.ts';
import { createFormulasAccess, type FormulasApi } from './formulas.ts';
import { labelsKey, ME_KEY, peopleNamesKey, peopleSearchKey, personKey, typeKey } from './keys.ts';
import { watchMoneyChanges } from './money.ts';
import {
  applyPatch,
  changeRow,
  dropRow,
  insertRow,
  type ListData,
  replaceRow,
  restore,
  type Snapshot,
  snapshotType,
} from './optimistic.ts';
import {
  createEmailTemplatesRuntime,
  createOutputsRuntime,
  createPrintRuntime,
  type PrintApi,
  PrintLanguage,
} from './print.ts';
import {
  CURRENCIES_FEATURE,
  listOptions,
  moneyContextOptions,
  moneyRatesOptions,
  recordOptions,
  totalsOptions,
} from './queries.ts';
import { createReportsRuntime, type ReportsApi } from './reports.ts';
import {
  createTimelineAccess,
  type TimelineData,
  timelineLimit,
  timelineOptions,
  timelineState,
} from './timeline.ts';
import { expandView, type ViewExpandError } from './views.ts';

type RecordsClient = ContractRouterClient<TenantContract>['records'];
/**
 * The import as a job (`records.importStart`, `importStatus`, `importCancel`, design part 6,
 * 2.11): the data layer never calls them, so a client (a preview) may leave them out.
 */
type JobImport = 'importStart' | 'importStatus' | 'importCancel';

/** The part of the tenant API the data layer calls. */
export type RuntimeApi = Pick<ContractRouterClient<TenantContract>, 'me'> & {
  records: Omit<RecordsClient, JobImport> & Partial<Pick<RecordsClient, JobImport>>;
  /**
   * The chat's questions (`ai.ask`, feature `ai.chat`; a client without it offers no chat) and the
   * user's stored conversations (feature `ai.history`; offered only when the client has all four).
   */
  ai?: Partial<
    Pick<
      ContractRouterClient<TenantContract>['ai'],
      'ask' | 'converse' | 'conversationList' | 'conversationGet' | 'conversationRemove'
    >
  >;
  /** Members by name (`people.list`); a client without it offers no people lookup. */
  people?: Pick<ContractRouterClient<TenantContract>['people'], 'list'>;
  /** Starts a button workflow (`workflows.start`); a client without it cannot run one. */
  workflows?: Pick<ContractRouterClient<TenantContract>['workflows'], 'start'>;
  /**
   * A record's comments (`comments.*`); with the feature `records.comments` the runtime offers a
   * timeline, a client without it offers none.
   */
  comments?: Pick<
    ContractRouterClient<TenantContract>['comments'],
    'list' | 'create' | 'edit' | 'remove'
  >;
  /** Print templates and files (`print.*`); a client without it offers no printing. */
  print?: PrintApi;
  /** Exports of a report page (`reports.export`); a client without it offers none. */
  reports?: ReportsApi;
  /**
   * The change feed (`changes.since`); with the feature `changes.feed` it replaces the 30-second
   * polling. A client without it polls as before.
   */
  changes?: Pick<ContractRouterClient<TenantContract>['changes'], 'since'>;
  /**
   * The published formula plans (`formulas.plans`, feature `core`); with it and `records.computed`
   * the runtime offers `formulas`, a client without it offers none.
   */
  formulas?: Pick<ContractRouterClient<TenantContract>['formulas'], 'plans'>;
  /**
   * The money context (`money.context`, feature `core`) and the day's rates (`money.rates.table`,
   * feature `money.currencies`); with them the runtime offers `useMoney`, a client without it
   * offers none. The shell asks neither: a block that calls `useMoney` does.
   */
  money?: Pick<ContractRouterClient<TenantContract>['money'], 'context'> & {
    rates?: Pick<ContractRouterClient<TenantContract>['money']['rates'], 'table'>;
  };
  /**
   * The rows of a data source (`dataSources.rows`); with the feature `datasources.core` the
   * runtime offers `dataSources`, a client without it offers none.
   */
  dataSources?: Pick<ContractRouterClient<TenantContract>['dataSources'], 'rows'>;
};

/** The feature key of the change feed. */
const FEED_FEATURE = 'changes.feed';

/** What the page runtime (S049) adds: the actions and the page scope. */
export interface RuntimeExtension {
  /** Builds the action runner; gets the record changes of the data layer. */
  useAction?(changes: RecordChanges): ActionRunner;
  usePageScope?(): PageScope;
  /** The chat's question runner; the data layer's own (from `ai.ask`) is used when absent. */
  useAsk?(): AskRunner;
  /**
   * The scope of the open page, or null outside one; a view's filter is bound to it before the
   * query (its `page.` and `vars.` variables). Called in the block's render; it never throws.
   */
  useScope?(): Scope | null;
}

export interface RecordChanges {
  createRecord(typeId: string, values: Values): Promise<RecordRow>;
  updateRecord(
    typeId: string,
    id: string,
    expectedVersion: number,
    values: ValuesPatch,
  ): Promise<RecordRow>;
  removeRecord(typeId: string, id: string, expectedVersion: number): Promise<void>;
}

export interface RuntimeDataProviderProps {
  api: RuntimeApi;
  children: ReactNode;
  /** Shown until `me.get` has answered once. */
  fallback?: ReactNode;
  /** The page runtime's actions and page scope. */
  extension?: RuntimeExtension;
  /** A client to use instead of a fresh one (tests read the cache through it). */
  queryClient?: QueryClient;
  /**
   * A start from the device copy (docs/design/part-13.md 2.11): its confirmed rows are put into
   * the client before the first render, and it follows the client from mount to unmount.
   */
  device?: DeviceBoot;
  /**
   * The types whose data on screen shows data of `typeId` (`dependentsFromTypes` of the
   * configuration); the change feed re-reads them with it. Without it only the named type is.
   */
  dependentsOf?: (typeId: string) => readonly string[];
  /**
   * The views of the configuration (`ResolvedConfig.views`): a read with a `viewId` reads only a
   * view listed here; without them every view read is `view_unavailable`.
   */
  views?: readonly ResolvedView[];
  /**
   * The data sources of the configuration (`ResolvedConfig.dataSources`): rows are asked only for
   * one listed here; without them every data source is `data_source_unavailable`.
   */
  dataSources?: readonly ResolvedDataSource[];
  /** The builder's preview as oneself (`BlockRuntime.building`). */
  building?: boolean;
}

/** One object, so that a provider without data sources keeps the same runtime member. */
const NO_DATA_SOURCES: readonly ResolvedDataSource[] = [];

interface DataContext {
  api: RuntimeApi;
  tenantId: string;
  userId: string;
  /** The tenant's feature keys, as `me.get` answered. */
  features: readonly string[];
}
const DataCtx = createContext<DataContext | null>(null);

function useData(): DataContext {
  const ctx = useContext(DataCtx);
  if (!ctx) throw new Error('RuntimeDataProvider is missing above this component');
  return ctx;
}

/** The `VALIDATION` issues of the chat that are codes of their own for a block. */
const ASK_ISSUE_CODES = new Map([
  ['daily_limit', 'DAILY_LIMIT'],
  ['conversation_closed', 'CONVERSATION_CLOSED'],
  ['conversation_full', 'CONVERSATION_FULL'],
  // This session or preview stores nothing: the block asks with `ask` instead (design 2.22).
  ['support_session', 'HISTORY_UNAVAILABLE'],
  ['preview', 'HISTORY_UNAVAILABLE'],
]);

/** A failed question or conversation call: some issues are codes of their own, the rest as ever. */
function toAskError(error: unknown): RuntimeDataError {
  const failure = toDataError(error);
  if (failure.code !== 'VALIDATION') return failure;
  for (const issue of failure.issues ?? []) {
    const code = ASK_ISSUE_CODES.get(issue.code);
    if (code) return new RuntimeDataError(code, failure.message);
  }
  return failure;
}

/** Runs one call of the chat; it rejects with the block's error. */
async function askCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw toAskError(error);
  }
}

type HistoryApi = Required<NonNullable<RuntimeApi['ai']>>;

/** Whether the client can store conversations: all four procedures are in it. */
function hasHistoryApi(ai: RuntimeApi['ai']): ai is HistoryApi {
  return (
    ai?.converse !== undefined &&
    ai.conversationList !== undefined &&
    ai.conversationGet !== undefined &&
    ai.conversationRemove !== undefined
  );
}

/** The members of the chat's runner on the user's stored conversations. */
function historyMembers(
  ai: HistoryApi,
): Required<Pick<AskRunner, 'converse' | 'list' | 'get' | 'remove'>> {
  return {
    converse: (input) =>
      askCall(async () => {
        const { conversationId, title, message } = await ai.converse(input);
        return {
          conversationId,
          title,
          seq: message.seq,
          createdAt: message.createdAt,
          stopped: message.stopped,
          parts: message.parts,
          answer: message.parts.flatMap((p) => (p.kind === 'text' ? [p.text] : [])).join('\n\n'),
        };
      }),
    list: (cursor) => askCall(() => ai.conversationList(cursor === undefined ? {} : { cursor })),
    get: (id) => askCall(() => ai.conversationGet({ id })),
    remove: (id) =>
      askCall(async () => {
        await ai.conversationRemove({ id });
      }),
  };
}

const mapStatus = (s: 'pending' | 'success' | 'error') => s;

// ---------- reads ----------

/** The error a block sees for a view query that was not expanded; nothing was called. */
function viewError(failure: ViewExpandError['error']): RuntimeDataError {
  return failure === 'view_unavailable'
    ? new RuntimeDataError(
        'NOT_FOUND',
        'The view is not in the configuration of this user',
        undefined,
        {
          reason: 'view_unavailable',
        },
      )
    : new RuntimeDataError(
        'VALIDATION',
        "The view's filter joined with the block's filter is too large or too deep",
        undefined,
        { reason: 'too_complex' },
      );
}

/**
 * A read as the API gets it: a query with a `typeId` as it is, one with a `viewId` expanded by
 * `expandView` (or its error). The same answer while the query, the views and the scope are the
 * same, so a block's effects do not run again on every render.
 */
function useExpanded<Q extends RecordsQuery | TotalsQuery>(
  query: Q | ViewRecordsQuery | ViewTotalsQuery,
  use: 'list' | 'totals',
  views: readonly ResolvedView[] | undefined,
  scope: Scope | null,
): { query: Q; error: null } | { query: null; error: RuntimeDataError } {
  const signature = JSON.stringify(query);
  const isView = 'viewId' in query;
  return useMemo(() => {
    if (!('viewId' in query)) return { query, error: null };
    const expanded =
      use === 'list'
        ? expandView({ views }, query, 'list', scope ?? undefined)
        : expandView({ views }, query, 'totals', scope ?? undefined);
    if ('error' in expanded) return { query: null, error: viewError(expanded.error) };
    return { query: expanded as Q, error: null };
  }, [signature, use, isView ? views : null, isView ? scope : null]);
}

/** The query a disabled read is keyed by: an empty type id names no record type. */
const NO_LIST: RecordsQuery = { typeId: '' };
const NO_TOTALS: TotalsQuery = { typeId: '', measures: [] };
const noop = () => {};

function useRecordsImpl(
  query: RecordsQuery | ViewRecordsQuery,
  views?: readonly ResolvedView[],
  scope: Scope | null = null,
): RecordsState {
  const { api, tenantId } = useData();
  const read = useExpanded<RecordsQuery>(query, 'list', views, scope);
  const q = useInfiniteQuery({
    ...listOptions(api, tenantId, read.query ?? NO_LIST),
    enabled: read.error === null,
  });
  const data = q.data as ListData | undefined;
  const rows = useMemo(() => data?.pages.flatMap((p) => p.rows) ?? [], [data]);
  const { fetchNextPage, refetch, hasNextPage, isFetchingNextPage } = q;
  if (read.error) {
    return {
      status: 'error',
      rows: [],
      error: read.error,
      hasMore: false,
      loadMore: noop,
      refetch: noop,
    };
  }
  return {
    status: mapStatus(q.status),
    rows,
    error: q.error ? toDataError(q.error) : null,
    hasMore: hasNextPage,
    loadMore: () => {
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    },
    refetch: () => void refetch(),
  };
}

function useRecordImpl(typeId: string, id: string | null): RecordState {
  const { api, tenantId } = useData();
  const q = useQuery({
    ...recordOptions(api, tenantId, typeId, id ?? ''),
    enabled: id !== null,
  });
  return {
    status: id === null ? 'success' : mapStatus(q.status),
    row: id === null ? null : (q.data ?? null),
    error: q.error ? toDataError(q.error) : null,
    refetch: () => void q.refetch(),
  };
}

function useTotalsImpl(
  query: TotalsQuery | ViewTotalsQuery,
  views?: readonly ResolvedView[],
  scope: Scope | null = null,
): TotalsState {
  const { api, tenantId, features } = useData();
  const read = useExpanded<TotalsQuery>(query, 'totals', views, scope);
  const q = useQuery({
    ...totalsOptions(api, tenantId, read.query ?? NO_TOTALS, features),
    enabled: read.error === null,
  });
  if (read.error) return { status: 'error', groups: [], truncated: false, error: read.error };
  return {
    status: mapStatus(q.status),
    groups: q.data?.groups ?? [],
    truncated: q.data?.truncated ?? false,
    ...(q.data?.capped ? { capped: true as const } : {}),
    ...(q.data?.conversion ? { conversion: q.data.conversion } : {}),
    error: q.error ? toDataError(q.error) : null,
  };
}

/**
 * The money context, asked the first time a block calls this, and with `rates: true` and the
 * feature `money.currencies` the day's rates. Both are read again after a `money.*` change made
 * in this browser (`watchMoneyChanges`).
 */
function useMoneyImpl(opts?: { rates?: boolean }): MoneyState {
  const { api, tenantId, features } = useData();
  const context = useQuery(moneyContextOptions(api, tenantId));
  const wantRates =
    opts?.rates === true && features.includes(CURRENCIES_FEATURE) && api.money?.rates !== undefined;
  const rates = useQuery({ ...moneyRatesOptions(api, tenantId), enabled: wantRates });
  const table = rates.data;
  const mapped = useMemo<MoneyRates | null>(
    () =>
      table
        ? {
            base: table.base,
            day: table.day,
            rates: Object.fromEntries(
              Object.entries(table.rates).map(([code, r]) => [
                code,
                { rate: r.rate, stale: r.stale },
              ]),
            ),
          }
        : null,
    [table],
  );
  const failed = context.isError || (wantRates && rates.isError);
  const waiting = context.isPending || (wantRates && rates.isPending);
  return {
    status: failed ? 'error' : waiting ? 'loading' : 'ready',
    context: context.data ?? null,
    rates: wantRates ? mapped : null,
  };
}

function useLabelsImpl(typeId: string, ids: readonly string[]): LabelsState {
  const { api, tenantId } = useData();
  const q = useQuery({
    queryKey: labelsKey(tenantId, typeId, ids),
    queryFn: () => api.records.labels({ typeId, ids: [...new Set(ids)] }),
    enabled: ids.length > 0,
  });
  return {
    status: ids.length === 0 ? 'success' : mapStatus(q.status),
    labels: q.data ?? {},
  };
}

/** The tenant of the provider, for the print hooks. */
function useTenantIdImpl(): string {
  return useData().tenantId;
}

// ---------- people ----------

/** People in one search answer, and the most a search may send (`people.list`). */
const PEOPLE_LIMIT = 10;
const PEOPLE_QUERY_MAX = 80;
/** User ids in one `people.list` call. */
const PEOPLE_IDS_MAX = 100;
/** How long a search answer is fresh; the server keeps its member list as long. */
const PEOPLE_STALE_MS = 30_000;

function usePeopleList() {
  const { api, tenantId } = useData();
  const list = api.people?.list;
  if (!list) throw new Error('people.list is not in the client given to RuntimeDataProvider');
  return { list, tenantId };
}

/** Remembers each name a call answered, so that `useNames` does not ask for it again. */
function rememberNames(
  client: QueryClient,
  tenantId: string,
  people: readonly { id: string; name: string }[],
): void {
  for (const p of people) client.setQueryData(personKey(tenantId, p.id), p.name);
}

function usePeopleImpl(query: string): PeopleState {
  const { list, tenantId } = usePeopleList();
  const client = useQueryClient();
  const text = query.trim().slice(0, PEOPLE_QUERY_MAX);
  const q = useQuery({
    queryKey: peopleSearchKey(tenantId, text),
    queryFn: async () => {
      const found = await list({ query: text, limit: PEOPLE_LIMIT });
      rememberNames(client, tenantId, found.people);
      return found.people;
    },
    enabled: text !== '',
    staleTime: PEOPLE_STALE_MS,
  });
  if (text === '') return { status: 'success', people: [] };
  return { status: mapStatus(q.status), people: q.data ?? [] };
}

function useNamesImpl(ids: readonly string[]): Record<string, string> {
  const { list, tenantId } = usePeopleList();
  const client = useQueryClient();
  const wanted = [...new Set(ids)].sort();
  // `null`: asked, and not a member; `undefined`: never asked.
  const known = (id: string) => client.getQueryData<string | null>(personKey(tenantId, id));
  const missing = wanted.filter((id) => known(id) === undefined);
  const q = useQuery({
    queryKey: peopleNamesKey(tenantId, missing),
    queryFn: async () => {
      const chunks: string[][] = [];
      for (let i = 0; i < missing.length; i += PEOPLE_IDS_MAX) {
        chunks.push(missing.slice(i, i + PEOPLE_IDS_MAX));
      }
      const answers = await Promise.all(chunks.map((chunk) => list({ ids: chunk })));
      const people = answers.flatMap((a) => a.people);
      rememberNames(client, tenantId, people);
      const found = new Set(people.map((p) => p.id));
      for (const id of missing) {
        if (!found.has(id)) client.setQueryData(personKey(tenantId, id), null);
      }
      return Object.fromEntries(people.map((p) => [p.id, p.name])) as Record<string, string>;
    },
    enabled: missing.length > 0,
    // An answered call is not repeated (its ids are known from then on); a failed one is, so
    // that one lost request does not leave the names out until the page is opened again: every
    // 30 s, or every 300 s while the change feed runs.
    refetchInterval: (query) =>
      query.state.status === 'error' ? (feedPolling(client) ? FEED_ME_POLL_MS : POLL_MS) : false,
    refetchOnWindowFocus: false,
    // A remembered name leaves the cache after a few minutes and is asked again: until the
    // answer is here the names of the last answer stay (never those of another tenant).
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === tenantId ? previous : undefined,
  });
  const names: Record<string, string> = {};
  for (const id of wanted) {
    const remembered = known(id);
    // `null` (asked, not a member) wins over the name an earlier answer gave.
    const name = remembered !== undefined ? remembered : q.data?.[id];
    if (typeof name === 'string') names[id] = name;
  }
  // The same object while the names are the same, so that a block's effects do not run again.
  const signature = JSON.stringify(names);
  return useMemo(() => JSON.parse(signature) as Record<string, string>, [signature]);
}

const peopleLookup: PeopleLookup = { usePeople: usePeopleImpl, useNames: useNamesImpl };

// ---------- timeline ----------

function useTimelineImpl(
  typeId: string,
  recordId: string | null,
  options?: TimelineOptions,
): TimelineState {
  const { api, tenantId } = useData();
  const comments = api.comments;
  if (!comments) throw new Error('comments is not in the client given to RuntimeDataProvider');
  const limit = timelineLimit(options?.limit);
  const q = useInfiniteQuery({
    ...timelineOptions(comments, tenantId, typeId, recordId, limit),
    enabled: recordId !== null,
  });
  const data = q.data as TimelineData | undefined;
  const reading = recordId !== null;
  const entries = useMemo<TimelineEntry[]>(
    () => (reading ? (data?.pages.flatMap((p) => p.entries) ?? []) : []),
    [data, reading],
  );
  const { status, error, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = q;
  return timelineState(
    { status, data, error, hasNextPage, isFetchingNextPage, fetchNextPage, refetch },
    entries,
    reading,
  );
}

// ---------- changes ----------

interface MutationContext {
  snapshot: Snapshot;
}

/** Puts the server's current row back after a `CONFLICT`, or takes the rollback as it is. */
function applyConflict(client: QueryClient, tenantId: string, error: unknown): void {
  const e = toDataError(error);
  if (e.code === 'CONFLICT' && e.current) replaceRow(client, tenantId, e.current);
}

/** A write is repeated at most this often, and only when no HTTP answer came. */
export const MAX_WRITE_RETRIES = 2;

// TanStack Query repeats the mutation function with the same variables, so the `commandId` made
// for the action stays the same on each repeat.
const writeRetry = (failureCount: number, error: unknown): boolean =>
  failureCount < MAX_WRITE_RETRIES && endedWithoutAnswer(error);
const writeRetryDelay = (failureCount: number): number => 500 * 2 ** failureCount;
const timelineRetry = { shouldRetry: writeRetry, delay: writeRetryDelay };

/**
 * Record changes with an optimistic cache update; rolls back when the server refuses. Each user
 * action makes one `commandId` that the write carries, so a repeat writes nothing twice.
 */
export function useRecordChanges(): RecordChanges {
  const { api, tenantId, userId } = useData();
  const client = useQueryClient();

  // The type's totals are asked fresh for 5 seconds from here (`markFresh`), then re-read.
  const settle = (typeId: string) => {
    markFresh(client, tenantId, typeId);
    void client.invalidateQueries({ queryKey: typeKey(tenantId, typeId) });
  };
  const begin = async (typeId: string): Promise<MutationContext> => {
    await client.cancelQueries({ queryKey: typeKey(tenantId, typeId) });
    return { snapshot: snapshotType(client, tenantId, typeId) };
  };
  const fail = (error: unknown, context: MutationContext | undefined) => {
    if (context) restore(client, context.snapshot);
    applyConflict(client, tenantId, error);
  };

  const create = useMutation<
    RecordRow,
    unknown,
    { typeId: string; id: string; values: Values; commandId: string },
    MutationContext
  >({
    retry: writeRetry,
    retryDelay: writeRetryDelay,
    mutationFn: (v) => api.records.create(v) as Promise<RecordRow>,
    onMutate: async (v) => {
      const context = await begin(v.typeId);
      const now = new Date().toISOString();
      insertRow(client, tenantId, {
        id: v.id,
        typeId: v.typeId,
        ownerId: userId,
        createdAt: now,
        createdBy: userId,
        updatedAt: now,
        updatedBy: userId,
        version: 1,
        values: v.values,
      });
      return context;
    },
    onError: (error, _v, context) => fail(error, context),
    onSuccess: (row) => replaceRow(client, tenantId, row),
    onSettled: (_row, _error, v) => settle(v.typeId),
  });

  const update = useMutation<
    RecordRow,
    unknown,
    {
      typeId: string;
      id: string;
      expectedVersion: number;
      values: ValuesPatch;
      commandId: string;
    },
    MutationContext
  >({
    retry: writeRetry,
    retryDelay: writeRetryDelay,
    mutationFn: (v) => api.records.update(v) as Promise<RecordRow>,
    onMutate: async (v) => {
      const context = await begin(v.typeId);
      const now = new Date().toISOString();
      changeRow(client, tenantId, v.typeId, v.id, (row) => ({
        ...row,
        values: applyPatch(row.values, v.values),
        version: v.expectedVersion + 1,
        updatedAt: now,
        updatedBy: userId,
      }));
      return context;
    },
    onError: (error, _v, context) => fail(error, context),
    onSuccess: (row) => replaceRow(client, tenantId, row),
    onSettled: (_row, _error, v) => settle(v.typeId),
  });

  const remove = useMutation<
    { id: string },
    unknown,
    { typeId: string; id: string; expectedVersion: number; commandId: string },
    MutationContext
  >({
    retry: writeRetry,
    retryDelay: writeRetryDelay,
    mutationFn: (v) => api.records.remove(v),
    onMutate: async (v) => {
      const context = await begin(v.typeId);
      dropRow(client, tenantId, v.typeId, v.id);
      return context;
    },
    onError: (error, _v, context) => fail(error, context),
    onSettled: (_r, _error, v) => settle(v.typeId),
  });

  const { mutateAsync: createAsync } = create;
  const { mutateAsync: updateAsync } = update;
  const { mutateAsync: removeAsync } = remove;
  return useMemo(
    () => ({
      createRecord: async (typeId, values) => {
        try {
          return await createAsync({ typeId, id: newId(), values, commandId: newId() });
        } catch (error) {
          throw toDataError(error);
        }
      },
      updateRecord: async (typeId, id, expectedVersion, values) => {
        try {
          return await updateAsync({ typeId, id, expectedVersion, values, commandId: newId() });
        } catch (error) {
          throw toDataError(error);
        }
      },
      removeRecord: async (typeId, id, expectedVersion) => {
        try {
          await removeAsync({ typeId, id, expectedVersion, commandId: newId() });
        } catch (error) {
          throw toDataError(error);
        }
      },
    }),
    [createAsync, updateAsync, removeAsync],
  );
}

function notProvided(what: string): never {
  throw new Error(`${what} is not provided: pass it in the extension of RuntimeDataProvider`);
}

// ---------- the provider ----------

/**
 * Supplies `BlockRuntimeContext`. It reads `me.get` first (every 30 s, and on focus): the tenant
 * and user it names key the cache, the feature keys it lists go to the blocks, and a new tenant or
 * `permissionsVersion` empties the cache. With the change feed `me.get` is read every 300 s, when
 * an answer of the feed carries other versions, and at once when a poll is refused.
 */
export function RuntimeDataProvider({
  api,
  children,
  fallback = null,
  extension,
  queryClient,
  device,
  dependentsOf,
  views,
  dataSources,
  building = false,
}: RuntimeDataProviderProps) {
  const [owned] = useState(() => {
    const client = queryClient ?? createRuntimeQueryClient();
    // Before anything is mounted, so every query follows the feed's polling switch.
    gateFeedPolling(client);
    // Before the first render, so the first page is drawn from the confirmed copy.
    device?.hydrate(client);
    return client;
  });
  useEffect(() => {
    // The cache lives and dies with the provider's client; nothing is kept elsewhere.
    return registerRuntimeClient(owned);
  }, [owned]);
  useEffect(() => device?.attach(owned), [device, owned]);
  return (
    <QueryClientProvider client={owned}>
      <MeGate
        api={api}
        fallback={fallback}
        extension={extension}
        device={device}
        dependentsOf={dependentsOf}
        views={views}
        dataSources={dataSources}
        building={building}
      >
        {children}
      </MeGate>
    </QueryClientProvider>
  );
}

function MeGate({
  api,
  children,
  fallback,
  extension,
  device,
  dependentsOf,
  views,
  dataSources,
  building,
}: {
  api: RuntimeApi;
  children: ReactNode;
  fallback: ReactNode;
  extension: RuntimeExtension | undefined;
  device: DeviceBoot | undefined;
  dependentsOf: ((typeId: string) => readonly string[]) | undefined;
  views: readonly ResolvedView[] | undefined;
  dataSources: readonly ResolvedDataSource[] | undefined;
  building: boolean;
}) {
  const client = useQueryClient();
  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: () => api.me.get(),
    // Features, the billing stage and the tenant's status follow `me.get`: every 300 s while the
    // feed runs (and on its versions and refusals), else every 30 s.
    refetchInterval: () => (feedPolling(client) ? FEED_ME_POLL_MS : POLL_MS),
  });

  // The change feed: for a tenant with the feature, when the client can call `changes.since`.
  const meTenant = me.data?.tenant.id;
  // The user keys the one poller of the profile's tabs (`erp.feed.<tenant id>.<user id>`).
  const meUser = me.data?.user.id;
  const hasFeedKey = me.data?.features.includes(FEED_FEATURE) ?? false;
  const feedRuns = hasFeedKey && api.changes !== undefined && meTenant !== undefined;
  const meKnown = me.data !== undefined;
  // The polling switch: off while the feed runs, back as it was when it stops or on unmount.
  useEffect(() => {
    if (!meKnown) return;
    return setFeedPolling(client, feedRuns);
  }, [client, meKnown, feedRuns]);
  const held = useRef<{ permissionsVersion: number; configVersion: number } | null>(null);
  held.current = me.data
    ? { permissionsVersion: me.data.permissionsVersion, configVersion: me.data.configVersion }
    : null;
  const dependents = useRef(dependentsOf);
  dependents.current = dependentsOf;
  const hasDependents = dependentsOf !== undefined;
  useEffect(() => {
    const changes = api.changes;
    if (!feedRuns || meTenant === undefined || !changes) return;
    const rereadMe = (): void => {
      void client.refetchQueries({ queryKey: ME_KEY, exact: true }, { cancelRefetch: false });
    };
    return startFeed({
      api: { changes },
      client,
      tenantId: meTenant,
      ...(meUser !== undefined ? { userId: meUser } : {}),
      onVersions(permissionsVersion, configVersion) {
        const now = held.current;
        if (
          now &&
          (now.permissionsVersion !== permissionsVersion || now.configVersion !== configVersion)
        ) {
          rereadMe();
        }
      },
      // A refused poll (key taken away, session ended): `me.get` at once, so the feed stops
      // within one poll when the key is gone.
      onRefused: rereadMe,
      ...(hasDependents ? { dependentsOf: (typeId) => dependents.current?.(typeId) ?? [] } : {}),
    });
  }, [api, client, feedRuns, meTenant, meUser, hasDependents]);

  const tenantId = me.data?.tenant.id;
  const permissionsVersion = me.data?.permissionsVersion;
  const seen = useRef<{ tenantId: string; permissionsVersion: number } | null>(null);
  useEffect(() => {
    if (tenantId === undefined || permissionsVersion === undefined) return;
    const before = seen.current;
    seen.current = { tenantId, permissionsVersion };
    if (
      before &&
      (before.tenantId !== tenantId || before.permissionsVersion !== permissionsVersion)
    ) {
      clearClient(client, true);
    }
  }, [client, tenantId, permissionsVersion]);

  // Every new `me` goes to the device boot: without the feature or in a support session its copy
  // is wiped, under new versions the entries of the old ones are dropped.
  const meData = me.data;
  useEffect(() => {
    if (device && meData) void device.follow(meData);
  }, [device, meData]);

  // A refused session: nothing fetched for it may stay.
  const errorStamp = me.errorUpdatedAt;
  const unauthenticated = errorCodeOf(me.error) === 'UNAUTHENTICATED';
  useEffect(() => {
    if (unauthenticated && errorStamp) clearClient(client, true);
  }, [client, unauthenticated, errorStamp]);

  const userId = me.data?.user.id;
  const userName = me.data?.user.name ?? '';
  const features = me.data?.features;
  const data = useMemo(
    () => (tenantId && userId && features ? { api, tenantId, userId, features } : null),
    [api, tenantId, userId, features],
  );
  // CSV import and export exist only for a tenant with the feature; a real import changes records.
  const hasCsv = features?.includes('records.csv') ?? false;
  const csv = useMemo<CsvTransfer | undefined>(
    () =>
      hasCsv
        ? {
            exportCsv: async (query) => {
              try {
                return await api.records.exportCsv(query);
              } catch (error) {
                throw toDataError(error);
              }
            },
            importCsv: async (request) => {
              try {
                return await api.records.importCsv(request);
              } catch (error) {
                throw toDataError(error);
              } finally {
                if (!request.dryRun && tenantId) {
                  markFresh(client, tenantId, request.typeId);
                  void client.invalidateQueries({ queryKey: typeKey(tenantId, request.typeId) });
                }
              }
            },
          }
        : undefined,
    [hasCsv, api, client, tenantId],
  );
  // The chat exists only for a tenant with the feature `ai.chat`; its stored conversations also
  // need `ai.history` and a sign-in of the user (a support session never stores, design 2.22). A
  // preview cannot be told apart here: the server's refusal is `HISTORY_UNAVAILABLE`.
  // The memo hangs on `api` for the reason given at printing below.
  const hasChat = (features?.includes('ai.chat') ?? false) && api.ai?.ask !== undefined;
  const hasHistory =
    hasChat &&
    (features?.includes('ai.history') ?? false) &&
    me.data?.support === null &&
    hasHistoryApi(api.ai);
  const asker = useMemo<AskRunner | undefined>(() => {
    const ai = api.ai;
    const ask = ai?.ask;
    if (!hasChat || !ask) return undefined;
    const runner: AskRunner = {
      ask: (messages) =>
        askCall(async () => {
          const result = await ask({ messages: [...messages] });
          return { answer: result.answer, stopped: result.stopped };
        }),
    };
    return hasHistory && hasHistoryApi(ai) ? { ...runner, ...historyMembers(ai) } : runner;
  }, [hasChat, hasHistory, api]);
  // A made file is followed and downloaded by a tenant that can make one: with `print.templates`
  // or with `reports.export`. E-mail previews need `print.emails` alone, print templates
  // `print.templates` alone; each also needs its part of `print.*` in the client.
  // The memos hang on `api`, not on `api.print`: an oRPC client answers each property read with a
  // new proxy, which would make a new member (and runtime) on every render.
  const withTemplates = features?.includes('print.templates') ?? false;
  const withExport = features?.includes('reports.export') ?? false;
  const hasOutputs = (withTemplates || withExport) && api.print?.outputGet !== undefined;
  const hasEmails =
    (features?.includes('print.emails') ?? false) && api.print?.emailPreview !== undefined;
  const hasPrint = withTemplates && api.print?.templates !== undefined;
  const outputs = useMemo(
    () =>
      hasOutputs && api.print
        ? createOutputsRuntime(api.print, { useTenantId: useTenantIdImpl })
        : undefined,
    [hasOutputs, api],
  );
  const emails = useMemo(
    () =>
      hasEmails && api.print
        ? createEmailTemplatesRuntime(api.print, { useTenantId: useTenantIdImpl })
        : undefined,
    [hasEmails, api],
  );
  // Exports exist for a tenant with `reports.export` whose client has `reports.export`; they
  // send the language `PrintLanguage` keeps (the memo hangs on `api` for the reason above).
  const hasReports = withExport && api.reports?.export !== undefined;
  const printLang = useRef<string | null>(null);
  const reporter = useMemo(
    () =>
      hasReports && api.reports
        ? createReportsRuntime(api.reports, { language: () => printLang.current })
        : undefined,
    [hasReports, api],
  );
  const printer = useMemo(
    () =>
      hasPrint && api.print && outputs
        ? createPrintRuntime(api.print, {
            useTenantId: useTenantIdImpl,
            language: () => printLang.current,
            outputs,
            emails,
          })
        : undefined,
    [hasPrint, outputs, emails, api],
  );
  // The people lookup exists when the client can call `people.list` (feature `core`).
  const hasPeopleList = api.people?.list !== undefined;
  // The timeline exists for a tenant with `records.comments` when the client can call `comments`.
  const comments = api.comments;
  const hasTimeline = (features?.includes('records.comments') ?? false) && comments !== undefined;
  const timeline = useMemo<TimelineAccess | undefined>(
    () =>
      hasTimeline && comments && tenantId && userId
        ? createTimelineAccess({
            comments,
            client,
            tenantId,
            me: { id: userId, name: userName },
            retry: timelineRetry,
            useTimeline: useTimelineImpl,
          })
        : undefined,
    [hasTimeline, comments, client, tenantId, userId, userName],
  );
  // Plans and computed values exist when the client can call `formulas.plans` and
  // `records.computed`; `formulas.plans` is feature `core`, so the feature `records.formulas` is
  // not asked. The memo hangs on `api` (an oRPC client answers each property read with a new proxy).
  const hasFormulas = api.formulas?.plans !== undefined && api.records.computed !== undefined;
  const configVersion = me.data?.configVersion;
  const formulasAccess = useMemo<BlockRuntime['formulas'] | undefined>(
    () =>
      hasFormulas && api.formulas && tenantId && configVersion !== undefined
        ? createFormulasAccess({
            formulas: api.formulas as FormulasApi,
            records: api.records,
            tenantId,
            configVersion,
          })
        : undefined,
    [hasFormulas, api, tenantId, configVersion],
  );
  // Money exists when the client can call `money.context` (feature `core`); nothing is asked
  // until a block calls `useMoney`. A change of `money.*` made in this browser reads it again.
  const hasMoney = api.money?.context !== undefined;
  useEffect(() => {
    if (!hasMoney || !tenantId) return;
    return watchMoneyChanges(client, tenantId);
  }, [hasMoney, client, tenantId]);
  // Data sources exist for a tenant with `datasources.core` whose client has `dataSources.rows`
  // (the memo hangs on `api` for the reason above).
  const hasDataSources =
    (features?.includes('datasources.core') ?? false) && api.dataSources?.rows !== undefined;
  const dataSourcesAccess = useMemo<BlockRuntime['dataSources'] | undefined>(
    () =>
      hasDataSources && api.dataSources && tenantId
        ? createDataSourcesAccess(api.dataSources, tenantId, dataSources ?? NO_DATA_SOURCES)
        : undefined,
    [hasDataSources, api, tenantId, dataSources],
  );
  const runtime = useMemo<BlockRuntime | null>(
    () =>
      features
        ? {
            features,
            ...(views ? { views } : {}),
            ...(csv ? { csv } : {}),
            ...(hasPeopleList ? { people: peopleLookup } : {}),
            ...(timeline ? { timeline } : {}),
            ...(printer ? { print: printer } : {}),
            ...(outputs ? { outputs } : {}),
            ...(emails ? { emails } : {}),
            ...(reporter ? { reports: reporter } : {}),
            ...(formulasAccess ? { formulas: formulasAccess } : {}),
            ...(hasMoney ? { useMoney: useMoneyImpl } : {}),
            ...(dataSourcesAccess ? { dataSources: dataSourcesAccess } : {}),
            ...(building ? { building } : {}),
            ...(hasChat
              ? {
                  useAsk() {
                    if (extension?.useAsk) return extension.useAsk();
                    if (!asker) return notProvided('useAsk');
                    return asker;
                  },
                }
              : {}),
            // The page scope is read here, in the block's render inside the open page, so a
            // view's filter is bound to the page the block is on.
            useRecords(query) {
              const scope = extension?.useScope ? extension.useScope() : null;
              return useRecordsImpl(query, views, scope);
            },
            useRecord: useRecordImpl,
            useTotals(query) {
              const scope = extension?.useScope ? extension.useScope() : null;
              return useTotalsImpl(query, views, scope);
            },
            useLabels: useLabelsImpl,
            useAction() {
              const changes = useRecordChanges();
              if (extension?.useAction) return extension.useAction(changes);
              return {
                ...changes,
                run: () => notProvided('useAction().run'),
              };
            },
            usePageScope() {
              if (extension?.usePageScope) return extension.usePageScope();
              return notProvided('usePageScope');
            },
          }
        : null,
    [
      features,
      views,
      extension,
      csv,
      hasChat,
      asker,
      hasPeopleList,
      timeline,
      printer,
      outputs,
      emails,
      formulasAccess,
      reporter,
      hasMoney,
      dataSourcesAccess,
      building,
    ],
  );

  if (!data || !runtime) return <>{fallback}</>;
  return (
    <DataCtx.Provider value={data}>
      <BlockRuntimeContext.Provider value={runtime}>
        {printer || reporter ? <PrintLanguage into={printLang} /> : null}
        {children}
      </BlockRuntimeContext.Provider>
    </DataCtx.Provider>
  );
}

export { endedWithoutAnswer, RuntimeDataError };
