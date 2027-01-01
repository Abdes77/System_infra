// The data layer of the runtime (docs/ARCHITECTURE.md section 9): `RuntimeDataProvider` supplies
// `BlockRuntimeContext` and implements `useRecords`, `useRecord`, `useTotals` and `useLabels` on
// TanStack Query, and the record changes of `useAction` (`createRecord`, `updateRecord`,
// `removeRecord`) with an optimistic cache update; with `people.list` in its client also the
// people lookup (`usePeople`, `useNames`); with `org.unitsList` and the feature `org.units` the
// unit lookup of `org-units.ts`; with `comments` in its client and the feature
// `records.comments` also a record's timeline (`timeline.ts`); with `records.history` in its client
// and that feature the history of a record (`history.ts`); with `print.*` the printing, made files
// and e-mail previews of `print.ts`; with `formulas.plans` and `records.computed` the plans and
// computed values of `formulas.ts`; with `inbox` or `schedule` and their features the inbox and the
// meetings (`inbox.ts`, `meetings.ts`); with `files` and `files.attachments` the files of a record
// (`files.ts`); with `call` of its own the views and the settings of the modules (`modules.ts`,
// `module-settings.ts`). A read that names a
// view of the configuration (`viewId`) is expanded by `views.ts` to the view's ordinary query first
// (docs/design/part-09.md 2.35). Everything lives in memory; a `device` boot
// (docs/design/part-13.md 2.11) fills the client before the first render, follows it, and is handed
// every new `me` answer (design 2.9: the feature gone, a support session, new versions).
// With the feature `changes.feed` and `changes` in its client the runtime follows the change feed
// (`feed.ts`, docs/design/part-06.md 2.7, 4.1) instead of re-reading every query every 30 s.
// With the option `offline` (docs/design/part-21.md 2.13, 2.14) the four reads are answered by
// this device when the server gives no answer, and show the changes waiting in its queue; while
// the device has an active grant, the record changes go into that queue first (design 2.10).

import type { TenantContract } from '@erp/api-contract';
import {
  type ActionRunner,
  type AskRunner,
  type BlockRuntime,
  BlockRuntimeContext,
  type CsvTransfer,
  type HistoryState,
  type LabelsState,
  type MoneyRates,
  type MoneyState,
  type PageScope,
  type PeopleLookup,
  type PeopleNamesState,
  type PeopleState,
  type RecordOpener,
  type RecordState,
  type RecordsQuery,
  type RecordsState,
  type TimelineAccess,
  type TimelineEntry,
  type TimelineOptions,
  type TimelineState,
  type TotalsQuery,
  type TotalsState,
  type UnitsLookup,
  type ViewRecordsQuery,
  type ViewTotalsQuery,
} from '@erp/blocks';
import type { ResolvedDataSource, ResolvedRecordType, ResolvedView } from '@erp/config';
import { newId } from '@erp/db/id';
import type { Scope } from '@erp/records/expr';
import type { RecordRow, RecordTypeDef, ValuesPatch } from '@erp/records/model';
import type { ContractRouterClient } from '@orpc/contract';
import {
  onlineManager,
  type QueryClient,
  QueryClientProvider,
  type QueryKey,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';
import type { DeviceBoot } from '../device/boot.ts';
import { QueueFullError, QueueRecordGoneError } from '../offline/errors.ts';
import { overlayLabels, overlayList, overlayRecord, type PendingView } from '../offline/overlay.ts';
import type { QueueChange } from '../offline/types.ts';
import type { OfflineRuntime, OfflineWrites, SubmitAnswer } from '../offline-app/runtime.ts';
import {
  clearClient,
  createRuntimeQueryClient,
  FEED_ME_POLL_MS,
  feedPolling,
  followOwner,
  followPolling,
  followRefusals,
  gateFeedPolling,
  isWithheld,
  leaveTo,
  namesForgotten,
  nextPage,
  type OwnCache,
  onNamesForgotten,
  onOtherUser,
  onOwner,
  ownCache,
  ownerOf,
  POLL_MS,
  pollEvery,
  queryOf,
  registerRuntimeClient,
  rereadEmptied,
  rereadType,
  sameOwner,
  serveOffline,
  setFeedPolling,
  tenureOf,
} from './cache.ts';
import { createDataSourcesAccess } from './data-sources.ts';
import {
  endedWithoutAnswer,
  errorCodeOf,
  OFFLINE_CODE,
  OfflineError,
  RuntimeDataError,
  toDataError,
} from './errors.ts';
import { startFeed } from './feed.ts';
import { createFormulasAccess, type FormulasApi } from './formulas.ts';
import { historyOptions, historyState } from './history.ts';
import { createInboxAccess } from './inbox.ts';
import type { InvoicingApi, TaxCodesApi } from './invoicing.ts';
import {
  historyKey,
  labelsKey,
  listKey,
  listPrefix,
  ME_KEY,
  peopleNamesKey,
  peopleSearchKey,
  personKey,
  recordKey,
  timelineKey,
  totalsKey,
  typeKey,
} from './keys.ts';
import { later } from './live/later.ts';
import { whenAwake } from './live/rest.ts';
import { createMeetingsAccess } from './meetings.ts';
import { useSettingsLayer, withModuleSettings } from './module-settings.ts';
import { createModulesAccess, useModuleCatalogue } from './modules.ts';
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
import { ORG_UNITS_FEATURE, type OrgUnitsApi, useOrgUnits } from './org-units.ts';
import { type Ask, askFor } from './own.ts';
import {
  createEmailTemplatesRuntime,
  createOutputsRuntime,
  createPrintRuntime,
  type PrintApi,
  PrintLanguage,
} from './print.ts';
import {
  CURRENCIES_FEATURE,
  labelsOptions,
  listOptions,
  moneyContextOptions,
  moneyRatesOptions,
  recordOptions,
  totalsOptions,
  withConvertRule,
} from './queries.ts';
import { createReportsRuntime, type ReportsApi } from './reports.ts';
import {
  createTimelineAccess,
  sendOnce,
  type TimelineData,
  timelineLimit,
  timelineOptions,
  timelineState,
  type WriteRetry,
  withRetry,
} from './timeline.ts';
import { useImportJobs } from './use-import-jobs.ts';
import { expandView, type ViewExpandError } from './views.ts';

type RecordsClient = ContractRouterClient<TenantContract>['records'];
type InboxClient = ContractRouterClient<TenantContract>['inbox'];
type ScheduleClient = ContractRouterClient<TenantContract>['schedule'];
/**
 * The import as a job (`records.importStart`, `importStatus`, `importCancel`, design part 6,
 * 2.11): a client that leaves one out offers no `CsvTransfer.jobs` (`use-import-jobs.ts`).
 */
type JobImport = 'importStart' | 'importStatus' | 'importCancel';
/**
 * The procedures a client may leave out: the import job, and `history` (feature
 * `records.history`), without which the runtime offers no history of a record.
 */
type OptionalRecords = JobImport | 'history';

/** The part of the tenant API the data layer calls. */
export type RuntimeApi = {
  /** Who is signed in; what members say of themselves (`me.setName`) is the app's own business. */
  me: Pick<ContractRouterClient<TenantContract>['me'], 'get'>;
  records: Omit<RecordsClient, OptionalRecords> & Partial<Pick<RecordsClient, OptionalRecords>>;
  /**
   * The chat's questions (`ai.ask`, feature `ai.chat`; a client without it offers no chat) and the
   * user's stored conversations (feature `ai.history`; offered only when the client has all four)
   * and the changes an answer proposed (feature `ai.actions`; only when it has both).
   */
  ai?: Partial<
    Pick<
      ContractRouterClient<TenantContract>['ai'],
      | 'ask'
      | 'converse'
      | 'conversationList'
      | 'conversationGet'
      | 'conversationRemove'
      | 'actionConfirm'
      | 'actionDismiss'
    >
  >;
  /** Members by name (`people.list`); a client without it offers no people lookup. */
  people?: Pick<ContractRouterClient<TenantContract>['people'], 'list'>;
  /**
   * The org units (`org.unitsList`); with the feature `org.units` the runtime offers a unit
   * lookup, a client without it offers none.
   */
  org?: OrgUnitsApi;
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
   * Invoices (`invoicing.*`); with the feature `invoicing.core` the runtime offers `invoicing`, a
   * client without it offers none. The tax codes (`finance.tax.codes.list`) also need `finance.tax`.
   */
  invoicing?: InvoicingApi;
  finance?: { tax: { codes: TaxCodesApi } };
  /**
   * The rows of a data source (`dataSources.rows`); with the feature `datasources.core` the
   * runtime offers `dataSources`, a client without it offers none.
   */
  dataSources?: Pick<ContractRouterClient<TenantContract>['dataSources'], 'rows'>;
  /**
   * The inbox (`inbox.*`); with the feature `inbox.core` the runtime offers `inbox`, a client
   * without it offers none.
   */
  inbox?: {
    conversations: Pick<
      InboxClient['conversations'],
      'list' | 'get' | 'setStatus' | 'assign' | 'replyOptions' | 'takeOver' | 'release'
    >;
    leads: Pick<InboxClient['leads'], 'list' | 'timeline' | 'markRead'>;
    messages: Pick<InboxClient['messages'], 'send' | 'retry' | 'approveDraft' | 'discardDraft'>;
  };
  /**
   * The meetings (`schedule.*`); with the feature `schedule.core` the runtime offers `meetings`, a
   * client without it offers none.
   */
  schedule?: Pick<ScheduleClient, 'slots' | 'book' | 'cancel'> & {
    bookings: Pick<ScheduleClient['bookings'], 'upcoming'>;
  };
  /**
   * The files a record holds (`files.*`); with the feature `files.attachments` the runtime offers
   * `recordFiles`, and the inbox the files of a message. A client without it offers neither.
   */
  files?: Pick<ContractRouterClient<TenantContract>['files'], 'info' | 'download'>;
  /**
   * Sharing a screen (`screens.share`); with the features `assistant.screens` and
   * `assistant.share` the runtime offers `ShareScreen`, a client without it offers none.
   */
  screens?: Pick<ContractRouterClient<TenantContract>['screens'], 'share'>;
  /**
   * The settings of the registry (`settings.module.*`), which `modules.settings` reads and writes;
   * a client without them has those of no module of the registry.
   */
  settings?: {
    module: Pick<
      ContractRouterClient<TenantContract>['settings']['module'],
      'get' | 'set' | 'reset'
    >;
  };
  /**
   * Calls a procedure by its path (`members.remove`), for what modules name (design part 60, 4.3).
   * The app gives it (`module-call.ts`): it sends only what the app's own catalogue names and
   * rejects every other path with `NOT_FOUND`. A bare oRPC client answers any property, so
   * `api.call` proves nothing: ask `Object.hasOwn(api, 'call')`.
   */
  call?(procedure: string, input: unknown): Promise<unknown>;
};

/** The code behind `recordFiles`, loaded when the first field with a file is drawn. */
const recordFilesLayer = later(() => import('./files.ts'));
const invoicingLayer = later(() => import('./invoicing.ts'));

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
  /** Opens a record at the page that shows it; a runtime without it offers none. */
  useRecordOpener?(): RecordOpener;
  /** Opens an address of the app; without it the browser follows the links of blocks. */
  useAddressOpener?(): (href: string) => void;
}

export interface RecordChanges {
  createRecord(typeId: string, values: ValuesPatch): Promise<RecordRow>;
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
  /** The record types and fields the user sees (`ResolvedConfig.recordTypes`). */
  recordTypes?: readonly ResolvedRecordType[];
  /**
   * The data sources of the configuration (`ResolvedConfig.dataSources`): rows are asked only for
   * one listed here; without them every data source is `data_source_unavailable`.
   */
  dataSources?: readonly ResolvedDataSource[];
  /** The builder's preview as oneself (`BlockRuntime.building`). */
  building?: boolean;
  /** Opens the page that says who can see a record (`BlockRuntime.recordAccess`). */
  onRecordAccess?: (typeId: string, recordId: string) => void;
  /**
   * Offline use of this device (docs/design/part-21.md 2.13, 2.14), for a device whose user turned
   * it on. Without it nothing is read from the device and no change waits in a queue.
   */
  offline?: OfflineRuntime;
}

/** The offline runtime as one render sees it; a new object when any of it changed. */
interface OfflineView {
  offline: OfflineRuntime;
  pending: PendingView;
  open: boolean;
  /** No connection. */
  away: boolean;
}

/** One object, so that a provider without data sources keeps the same runtime member. */
const NO_DATA_SOURCES: readonly ResolvedDataSource[] = [];

interface DataContext {
  api: RuntimeApi;
  tenantId: string;
  userId: string;
  /** The tenant's feature keys, as `me.get` answered. */
  features: readonly string[];
  view: OfflineView | null;
  /** The cache as this user's work may use it, also when it ends after somebody else signed in. */
  cache: OwnCache;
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
  // A proposal that cannot be confirmed or dismissed.
  ['expired', 'PROPOSAL_EXPIRED'],
  ['not_open', 'PROPOSAL_NOT_OPEN'],
  ['answer_withheld', 'PROPOSAL_WITHHELD'],
  ['limit_runs', 'PROPOSAL_LIMIT'],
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

/** `ask` for the calls of the chat: they reject with the block's error. */
const chatAsk =
  (ask: Ask): Ask =>
  async (call) => {
    try {
      return await ask(call);
    } catch (error) {
      throw toAskError(error);
    }
  };

type AiApi = Required<NonNullable<RuntimeApi['ai']>>;
type HistoryApi = Pick<
  AiApi,
  'converse' | 'conversationList' | 'conversationGet' | 'conversationRemove'
>;
type ActionsApi = Pick<AiApi, 'actionConfirm' | 'actionDismiss'>;

/** Whether the client can store conversations: all four procedures are in it. */
function hasHistoryApi(ai: RuntimeApi['ai']): ai is HistoryApi {
  return (
    ai?.converse !== undefined &&
    ai.conversationList !== undefined &&
    ai.conversationGet !== undefined &&
    ai.conversationRemove !== undefined
  );
}

/** Whether the client can decide a proposed change: both procedures are in it. */
function hasActionsApi(ai: RuntimeApi['ai']): ai is ActionsApi {
  return ai?.actionConfirm !== undefined && ai.actionDismiss !== undefined;
}

/** The members of the chat's runner on the user's stored conversations. */
function historyMembers(
  ai: HistoryApi,
  ask: Ask,
): Required<Pick<AskRunner, 'converse' | 'list' | 'get' | 'remove'>> {
  // The chat reads by itself too (on opening, after an answer, when the hour of a proposal is over),
  // and not through a query: both reads wait between the two factors of a sign-in, as queries do.
  // One that waited is not made for the next person.
  const read = <T,>(call: () => Promise<T>) => whenAwake(() => ask(call));
  return {
    converse: async (input) => {
      const { conversationId, title, message } = await ask(() => ai.converse(input));
      return {
        conversationId,
        title,
        seq: message.seq,
        createdAt: message.createdAt,
        stopped: message.stopped,
        parts: message.parts,
        answer: message.parts.flatMap((p) => (p.kind === 'text' ? [p.text] : [])).join('\n\n'),
      };
    },
    list: (cursor) => read(() => ai.conversationList(cursor === undefined ? {} : { cursor })),
    get: (id) => read(() => ai.conversationGet({ id })),
    remove: async (id) => {
      await ask(() => ai.conversationRemove({ id }));
    },
  };
}

/** The members of the chat's runner on the changes an answer proposed. */
function actionMembers(
  ai: ActionsApi,
  ask: Ask,
  client: QueryClient,
  cache: OwnCache,
  tenantId: string,
): Required<Pick<AskRunner, 'confirm' | 'dismiss'>> {
  return {
    confirm: async (proposalId) => {
      try {
        const outcome = await ask(() => ai.actionConfirm({ proposalId }));
        // A started workflow names no type: its changes arrive as any other person's.
        if (outcome.typeId !== undefined) rereadType(client, cache, tenantId, outcome.typeId);
        return outcome;
      } catch (error) {
        applyConflict(cache, tenantId, error);
        throw error;
      }
    },
    dismiss: async (proposalId) => {
      await ask(() => ai.actionDismiss({ proposalId }));
    },
  };
}

const mapStatus = (s: 'pending' | 'success' | 'error') => s;

// ---------- offline use ----------

const readView = (offline: OfflineRuntime): OfflineView => ({
  offline,
  pending: offline.pending(),
  open: offline.source.open(),
  away: offline.connection.state() === 'offline',
});

/** The view of `offline` as a store of React: read again at each change it tells of. */
function viewStore(offline: OfflineRuntime) {
  let view = readView(offline);
  const reread = (): void => {
    const next = readView(offline);
    if (next.pending !== view.pending || next.open !== view.open || next.away !== view.away) {
      view = next;
    }
  };
  return {
    get: () => view,
    subscribe(listener: () => void): () => void {
      const changed = () => {
        reread();
        listener();
      };
      const stops = [offline.subscribe(changed), offline.connection.subscribe(changed)];
      // What changed between the first render and this moment.
      changed();
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}

const noView = { get: () => null, subscribe: () => () => {} };

function useOfflineView(offline: OfflineRuntime | undefined): OfflineView | null {
  const store = useMemo(() => (offline ? viewStore(offline) : noView), [offline]);
  return useSyncExternalStore<OfflineView | null>(store.subscribe, store.get);
}

interface ReadResult {
  status: 'pending' | 'success' | 'error';
  data: unknown;
  error: unknown;
  readonly isFetching: boolean;
}

/**
 * What a read shows of its query. What the server refused is no longer in the cache
 * (`followRefusals`). With offline use, data of this device is not shown once the window has closed
 * (`withheld`); and `OFFLINE` beside data that may be shown only says that there is no more of it
 * here.
 */
function shownOf(
  q: ReadResult,
  client: QueryClient,
  key: QueryKey,
  view: OfflineView | null,
): { status: ReadResult['status']; error: RuntimeDataError | null; withheld: boolean } {
  if (view && q.data !== undefined) {
    const query = queryOf(client, key);
    if (query && isWithheld(query, view.offline)) {
      if (q.error) return { status: 'error', error: toDataError(q.error), withheld: true };
      return q.isFetching
        ? { status: 'pending', error: null, withheld: true }
        : { status: 'error', error: NOT_SHOWN, withheld: true };
    }
    if (errorCodeOf(q.error) === OFFLINE_CODE) {
      return { status: 'success', error: null, withheld: false };
    }
  }
  return {
    status: mapStatus(q.status),
    error: q.error ? toDataError(q.error) : null,
    withheld: false,
  };
}

const NOT_SHOWN = new OfflineError();

// ---------- the changes waiting in the queue, over an answer ----------

/** A type the configuration does not have: a filter on its fields holds for no created row. */
const unknownType = (id: string): RecordTypeDef => ({ id, key: id, storage: 'json', fields: [] });

/** `select` of a list: `pending` over its pages. */
const listSelect =
  ({ source }: OfflineRuntime, pending: PendingView, query: RecordsQuery) =>
  (data: ListData): ListData =>
    overlayList(
      data,
      query,
      pending,
      source.scope(),
      source.type(query.typeId) ?? unknownType(query.typeId),
    );

/** `select` of a record: `pending` over its row. */
const recordSelect =
  (pending: PendingView, typeId: string, id: string) =>
  (row: RecordRow | null): RecordRow | null =>
    overlayRecord(row, typeId, id, pending);

/** `select` of labels: `pending` over their texts. */
const labelsSelect =
  ({ source }: OfflineRuntime, pending: PendingView, typeId: string, ids: readonly string[]) =>
  (labels: Record<string, string>): Readonly<Record<string, string>> =>
    overlayLabels(labels, typeId, ids, pending, source.labelFieldId(typeId) ?? undefined);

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
  const { api, tenantId, view } = useData();
  const client = useQueryClient();
  const read = useExpanded<RecordsQuery>(query, 'list', views, scope);
  const asked = read.query ?? NO_LIST;
  const offline = view?.offline;
  const pending = view?.pending;
  const select = useMemo(
    () => (offline && pending ? listSelect(offline, pending, asked) : undefined),
    [offline, pending, asked],
  );
  const q = useInfiniteQuery({
    ...listOptions(api, tenantId, asked, offline),
    ...(select ? { select } : {}),
    enabled: read.error === null,
  });
  const shown = shownOf(q, client, listKey(tenantId, asked), view);
  const data = shown.withheld ? undefined : (q.data as ListData | undefined);
  const rows = useMemo(() => data?.pages.flatMap((p) => p.rows) ?? [], [data]);
  const { fetchNextPage, refetch, isFetchingNextPage } = q;
  // Without a connection there is no next page: this device holds only what was read.
  const hasNextPage = q.hasNextPage && !view?.away && !shown.withheld;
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
    status: shown.status,
    rows,
    error: shown.error,
    hasMore: hasNextPage,
    loadMore: () => {
      if (hasNextPage && !isFetchingNextPage) {
        nextPage(client, listKey(tenantId, asked), fetchNextPage);
      }
    },
    refetch: async () => {
      await refetch();
    },
  };
}

/** `asks` false: what a block's read of this record holds, followed without a request (`useHeldRecord`). */
function useRecordImpl(typeId: string, id: string | null, asks = true): RecordState {
  const { api, tenantId, view } = useData();
  const client = useQueryClient();
  const pending = view?.pending;
  const select = useMemo(
    () => (pending ? recordSelect(pending, typeId, id ?? '') : undefined),
    [pending, typeId, id],
  );
  const q = useQuery({
    ...recordOptions(api, tenantId, typeId, id ?? '', view?.offline),
    ...(select ? { select } : {}),
    enabled: asks && id !== null,
  });
  const shown = shownOf(q, client, recordKey(tenantId, typeId, id ?? ''), view);
  return {
    status: id === null ? 'success' : shown.status,
    row: id === null || shown.withheld ? null : (q.data ?? null),
    error: shown.error,
    refetch: () => void q.refetch(),
  };
}

/**
 * The record as the block that reads it shows it, for the head of the page around that block: it
 * never asks the server, and is `pending` until the block's read has answered.
 */
export const useHeldRecord = (typeId: string, id: string): RecordState =>
  useRecordImpl(typeId, id, false);

function useTotalsImpl(
  query: TotalsQuery | ViewTotalsQuery,
  views?: readonly ResolvedView[],
  scope: Scope | null = null,
): TotalsState {
  const { api, tenantId, features, view } = useData();
  const client = useQueryClient();
  const read = useExpanded<TotalsQuery>(query, 'totals', views, scope);
  // The query as it is sent, so that the key below is the one the answer is stored under.
  const asked = withConvertRule(read.query ?? NO_TOTALS, features);
  const q = useQuery({
    ...totalsOptions(api, tenantId, asked, features, view?.offline),
    enabled: read.error === null,
  });
  if (read.error) {
    return {
      status: 'error',
      groups: [],
      truncated: false,
      error: read.error,
      refetch: async () => {},
    };
  }
  const shown = shownOf(q, client, totalsKey(tenantId, asked), view);
  const data = shown.withheld ? undefined : q.data;
  return {
    status: shown.status,
    groups: data?.groups ?? [],
    truncated: data?.truncated ?? false,
    ...(data?.capped ? { capped: true as const } : {}),
    ...(data?.conversion ? { conversion: data.conversion } : {}),
    ...(data?.computedAt !== undefined ? { computedAt: data.computedAt } : {}),
    ...(data?.advice ? { advice: data.advice } : {}),
    error: shown.error,
    refetch: async () => {
      await q.refetch();
    },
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
                { rate: r.rate, stale: r.stale, day: r.day },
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
  const { api, tenantId, view } = useData();
  const client = useQueryClient();
  const key = labelsKey(tenantId, typeId, ids);
  const offline = view?.offline;
  const pending = view?.pending;
  // By the ids themselves: a block gives a new array on each render.
  const asked = key[4].join();
  const select = useMemo(
    () => (offline && pending ? labelsSelect(offline, pending, typeId, key[4]) : undefined),
    [offline, pending, typeId, asked],
  );
  const q = useQuery({
    ...labelsOptions(api, tenantId, typeId, ids, offline),
    ...(select ? { select } : {}),
    enabled: ids.length > 0,
  });
  const shown = shownOf(q, client, key, view);
  return {
    status: ids.length === 0 ? 'success' : shown.status,
    labels: shown.withheld ? {} : (q.data ?? {}),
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
  const { api, tenantId, cache } = useData();
  const list = api.people?.list;
  if (!list) throw new Error('people.list is not in the client given to RuntimeDataProvider');
  return { list, tenantId, cache };
}

/** Remembers each name a call answered, so that `useNames` does not ask for it again. */
function rememberNames(
  client: OwnCache,
  tenantId: string,
  people: readonly { id: string; name: string }[],
): void {
  for (const p of people) client.setQueryData(personKey(tenantId, p.id), p.name);
}

function usePeopleImpl(query: string): PeopleState {
  const { list, tenantId, cache } = usePeopleList();
  const text = query.trim().slice(0, PEOPLE_QUERY_MAX);
  const q = useQuery({
    queryKey: peopleSearchKey(tenantId, text),
    queryFn: async () => {
      const found = await list({ query: text, limit: PEOPLE_LIMIT });
      rememberNames(cache, tenantId, found.people);
      return found.people;
    },
    enabled: text !== '',
    staleTime: PEOPLE_STALE_MS,
  });
  if (text === '') return { status: 'success', people: [] };
  return { status: mapStatus(q.status), people: q.data ?? [] };
}

function useNamesStateImpl(ids: readonly string[]): PeopleNamesState {
  const { list, tenantId, cache } = usePeopleList();
  const client = useQueryClient();
  // The remembered names have no observer: this hook is told when a refusal took them.
  const subscribe = useCallback((l: () => void) => onNamesForgotten(client, l), [client]);
  useSyncExternalStore(subscribe, () => namesForgotten(client));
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
      rememberNames(cache, tenantId, people);
      const found = new Set(people.map((p) => p.id));
      for (const id of missing) {
        if (!found.has(id)) cache.setQueryData(personKey(tenantId, id), null);
      }
      return Object.fromEntries(people.map((p) => [p.id, p.name])) as Record<string, string>;
    },
    enabled: missing.length > 0,
    // An answered call is not repeated (its ids are known from then on); a failed one is, so
    // that one lost request does not leave the names out until the page is opened again: every
    // 30 s, or every 300 s while the change feed runs.
    refetchInterval: (query) =>
      query.state.status === 'error'
        ? pollEvery(client, feedPolling(client) ? FEED_ME_POLL_MS : POLL_MS)
        : false,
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
  const same = useMemo(() => JSON.parse(signature) as Record<string, string>, [signature]);
  // The names of an earlier answer (`placeholderData`) are not yet the answer for these ids.
  const waits = missing.length > 0 && (q.isPlaceholderData || q.isPending);
  const status = missing.length === 0 ? 'success' : waits ? 'pending' : mapStatus(q.status);
  return { status, names: same };
}

const peopleLookup: PeopleLookup = {
  usePeople: usePeopleImpl,
  useNames: (ids) => useNamesStateImpl(ids).names,
  useNamesState: useNamesStateImpl,
};

// ---------- org units ----------

/** One object for every provider; `features` may lose the key while a component still calls it. */
const unitsLookup: UnitsLookup = {
  useUnits() {
    const { api, tenantId, features } = useData();
    return useOrgUnits(api.org, tenantId, features.includes(ORG_UNITS_FEATURE));
  },
};

// ---------- timeline ----------

function useTimelineImpl(
  typeId: string,
  recordId: string | null,
  options?: TimelineOptions,
): TimelineState {
  const { api, tenantId } = useData();
  const client = useQueryClient();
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
    {
      status,
      data,
      error,
      hasNextPage,
      isFetchingNextPage,
      fetchNextPage: () =>
        nextPage(client, timelineKey(tenantId, typeId, recordId, limit), fetchNextPage),
      refetch,
    },
    entries,
    reading,
  );
}

function useRecordHistoryImpl(typeId: string, id: string | null): HistoryState {
  const { api, tenantId } = useData();
  const client = useQueryClient();
  const q = useInfiniteQuery({
    ...historyOptions(api.records, tenantId, typeId, id ?? ''),
    enabled: id !== null,
  });
  const { data, isPending, error, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = q;
  const entries = useMemo(() => data?.pages.flatMap((p) => p.entries) ?? [], [data]);
  return historyState(
    {
      isPending,
      error,
      hasNextPage,
      isFetchingNextPage,
      fetchNextPage: () => nextPage(client, historyKey(tenantId, typeId, id ?? ''), fetchNextPage),
      refetch,
    },
    entries,
    id !== null,
  );
}

// ---------- changes ----------

interface MutationContext {
  snapshot: Snapshot;
}

/** Puts the server's current row back after a `CONFLICT`, or takes the rollback as it is. */
function applyConflict(client: OwnCache, tenantId: string, error: unknown): void {
  const e = toDataError(error);
  if (e.code === 'CONFLICT' && e.current) replaceRow(client, tenantId, e.current);
}

/** A write is repeated at most this often, and only when no HTTP answer came. */
export const MAX_WRITE_RETRIES = 2;

/**
 * How a write of this user is repeated: with the same `commandId`, half a second and then a second
 * after the failure. Not without a connection, where it would only fail again, and never once
 * somebody else has signed in: it would be sent in their name. (Not TanStack Query's own repeat:
 * that one waits for the window's focus, however long, and sends then.)
 */
const writeRetryOf = (cache: OwnCache): WriteRetry => ({
  shouldRetry: (failureCount, error) =>
    failureCount < MAX_WRITE_RETRIES && endedWithoutAnswer(error) && onlineManager.isOnline(),
  delay: (failureCount) => 500 * 2 ** failureCount,
  maySend: cache.mine,
});

/** Offline use that writes through the queue. */
interface Writing {
  offline: OfflineRuntime;
  writes: OfflineWrites;
}

/** The row with this id as the cache holds it, the newest version of its record and lists. */
function cachedRow(
  client: OwnCache,
  tenantId: string,
  typeId: string,
  id: string,
): RecordRow | null {
  let found = client.getQueryData<RecordRow | null>(recordKey(tenantId, typeId, id)) ?? null;
  const lists = client.getQueriesData<ListData>({ queryKey: listPrefix(tenantId, typeId) });
  for (const [, data] of lists) {
    for (const page of data?.pages ?? []) {
      for (const row of page.rows) {
        if (row.id === id && (!found || row.version > found.version)) found = row;
      }
    }
  }
  return found;
}

/** A record the user just made, as this device knows it before the server has answered. */
function localRow(userId: string, typeId: string, id: string, sent: ValuesPatch): RecordRow {
  const now = new Date().toISOString();
  return {
    id,
    typeId,
    ownerId: userId,
    createdAt: now,
    createdBy: userId,
    updatedAt: now,
    updatedBy: userId,
    version: 1,
    values: applyPatch({}, sent),
  };
}

/**
 * The version a change is sent as made on. A record whose create still waits on this device shows
 * version 0. A form keeps the row it was opened on, so its save may come after that create was
 * sent: the record then began as version 1, and the server refuses 0. While the create waits the
 * queue does not read this version.
 */
const madeOn = (version: number): number => Math.max(version, 1);

/**
 * Record changes with an optimistic cache update; rolls back when the server refuses. Each user
 * action makes one `commandId` that the write carries, so a repeat writes nothing twice. While
 * offline use is active (design 2.10) a change goes into the device's queue first: nothing
 * optimistic enters the cache (the overlay shows the queued change), only the server's row does.
 */
export function useRecordChanges(): RecordChanges {
  const { api, tenantId, userId, view, cache } = useData();
  const client = useQueryClient();
  const retry = writeRetryOf(cache);
  const offline = view?.offline;

  const settle = (typeId: string) => rereadType(client, cache, tenantId, typeId);
  const begin = async (typeId: string): Promise<MutationContext> => {
    await cache.cancelQueries({ queryKey: typeKey(tenantId, typeId) });
    return { snapshot: snapshotType(cache, tenantId, typeId) };
  };
  const fail = (error: unknown, context: MutationContext | undefined) => {
    if (context) restore(cache, context.snapshot);
    applyConflict(cache, tenantId, error);
  };

  const create = useMutation<
    RecordRow,
    unknown,
    { typeId: string; id: string; values: ValuesPatch; commandId: string },
    MutationContext
  >({
    mutationFn: (v) => withRetry(retry, () => api.records.create(v) as Promise<RecordRow>),
    onMutate: async (v) => {
      const context = await begin(v.typeId);
      const now = new Date().toISOString();
      insertRow(cache, tenantId, {
        id: v.id,
        typeId: v.typeId,
        ownerId: userId,
        createdAt: now,
        createdBy: userId,
        updatedAt: now,
        updatedBy: userId,
        version: 1,
        values: applyPatch({}, v.values),
      });
      return context;
    },
    onError: (error, _v, context) => fail(error, context),
    onSuccess: (row) => replaceRow(cache, tenantId, row),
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
    mutationFn: (v) => withRetry(retry, () => api.records.update(v) as Promise<RecordRow>),
    onMutate: async (v) => {
      const context = await begin(v.typeId);
      const now = new Date().toISOString();
      changeRow(cache, tenantId, v.typeId, v.id, (row) => ({
        ...row,
        values: applyPatch(row.values, v.values),
        version: v.expectedVersion + 1,
        updatedAt: now,
        updatedBy: userId,
      }));
      return context;
    },
    onError: (error, _v, context) => fail(error, context),
    onSuccess: (row) => replaceRow(cache, tenantId, row),
    onSettled: (_row, _error, v) => settle(v.typeId),
  });

  const remove = useMutation<
    { id: string },
    unknown,
    { typeId: string; id: string; expectedVersion: number; commandId: string },
    MutationContext
  >({
    mutationFn: (v) => withRetry(retry, () => api.records.remove(v)),
    onMutate: async (v) => {
      const context = await begin(v.typeId);
      dropRow(cache, tenantId, v.typeId, v.id);
      return context;
    },
    onError: (error, _v, context) => fail(error, context),
    onSettled: (_r, _error, v) => settle(v.typeId),
  });

  /**
   * One change through the queue: the cache takes the server's row, or its current row after a
   * conflict, and nothing else. Reads under way are cancelled just before, so none of them puts
   * the older row back.
   */
  const submit = async (via: Writing, change: QueueChange): Promise<SubmitAnswer> => {
    const { typeId, recordId } = change;
    const cancel = () => cache.cancelQueries({ queryKey: typeKey(tenantId, typeId) });
    let answer: SubmitAnswer;
    try {
      answer = await askFor(cache)(() => via.writes.submit(change));
    } catch (error) {
      // Refused on this device: nothing was queued or sent.
      if (!(error instanceof QueueFullError || error instanceof QueueRecordGoneError)) {
        await cancel();
        applyConflict(cache, tenantId, error);
        settle(typeId);
      }
      throw toDataError(error);
    }
    if (answer.kind === 'applied') {
      await cancel();
      if (change.kind === 'remove') dropRow(cache, tenantId, typeId, recordId);
      else if (answer.row) replaceRow(cache, tenantId, answer.row);
      settle(typeId);
    } else if (via.offline.connection.state() !== 'offline') {
      // No answer in time, or the server kept an earlier command back: what it holds is read
      // again, and the queued change stays on top of it.
      settle(typeId);
    }
    return answer;
  };
  /** The queue to write through, if offline use is active at this moment. */
  const writing = (): Writing | null =>
    offline?.writes?.active() ? { offline, writes: offline.writes } : null;

  const { mutateAsync: createAsync } = create;
  const { mutateAsync: updateAsync } = update;
  const { mutateAsync: removeAsync } = remove;
  return useMemo(
    () => ({
      createRecord: async (typeId, values) => {
        const via = writing();
        if (via) {
          const id = newId();
          const answer = await submit(via, { kind: 'create', typeId, recordId: id, values });
          if (answer.kind === 'applied' && answer.row) return answer.row;
          return localRow(userId, typeId, id, values);
        }
        try {
          return await createAsync({ typeId, id: newId(), values, commandId: newId() });
        } catch (error) {
          throw toDataError(error);
        }
      },
      updateRecord: async (typeId, id, expectedVersion, values) => {
        const via = writing();
        if (via) {
          const answer = await submit(via, {
            kind: 'update',
            typeId,
            recordId: id,
            base: madeOn(expectedVersion),
            values,
          });
          if (answer.kind === 'applied' && answer.row) return answer.row;
          // The row as the overlay shows it; one this device never read has only the change.
          const cached = cachedRow(cache, tenantId, typeId, id);
          const row = overlayRecord(cached, typeId, id, via.offline.pending()) ?? {
            ...localRow(userId, typeId, id, {}),
            ownerId: null,
          };
          return {
            ...row,
            values: applyPatch(row.values, values),
            version: expectedVersion + 1,
            updatedAt: new Date().toISOString(),
            updatedBy: userId,
          };
        }
        try {
          return await updateAsync({
            typeId,
            id,
            expectedVersion: madeOn(expectedVersion),
            values,
            commandId: newId(),
          });
        } catch (error) {
          throw toDataError(error);
        }
      },
      removeRecord: async (typeId, id, expectedVersion) => {
        const via = writing();
        if (via) {
          const base = madeOn(expectedVersion);
          await submit(via, { kind: 'remove', typeId, recordId: id, base });
          return;
        }
        try {
          await removeAsync({
            typeId,
            id,
            expectedVersion: madeOn(expectedVersion),
            commandId: newId(),
          });
        } catch (error) {
          throw toDataError(error);
        }
      },
    }),
    [createAsync, updateAsync, removeAsync, offline, client, cache, tenantId, userId],
  );
}

function notProvided(what: string): never {
  throw new Error(`${what} is not provided: pass it in the extension of RuntimeDataProvider`);
}

// ---------- the provider ----------

/** True when `offline` is the offline use of a user who is not `client`'s. */
function isOthers(offline: OfflineRuntime | undefined, client: QueryClient): boolean {
  const owner = ownerOf(client);
  return offline?.owner !== undefined && owner !== null && !sameOwner(offline.owner, owner);
}

/**
 * `useSyncExternalStore` for who is signed in. React attaches its listener one task after the
 * drawing, and draws a change in between a task late: a browser may paint the user of before in the
 * meantime. A listener of our own covers that gap, from the drawing itself (a layout effect) until
 * React's is there; never both, also when a Suspense hides the tree and shows it again, which runs
 * only the layout effect anew.
 */
function useStoreAtOnce<T>(subscribe: (listener: () => void) => () => void, read: () => T): T {
  const [, drawAgain] = useReducer((n: number) => n + 1, 0);
  const own = useRef<(() => void) | undefined>(undefined);
  /** The `subscribe` React's listener is attached with, while it is. */
  const attached = useRef<typeof subscribe | undefined>(undefined);
  const attach = useCallback(
    (listener: () => void) => {
      own.current?.();
      attached.current = subscribe;
      const stop = subscribe(listener);
      return () => {
        attached.current = undefined;
        stop();
      };
    },
    [subscribe],
  );
  const drawn = useSyncExternalStore(attach, read);
  useLayoutEffect(() => {
    if (attached.current === subscribe) return;
    // Not in the tick itself, which may be one of React's own: right behind it, in the same task.
    const stop = subscribe(() => queueMicrotask(() => flushSync(drawAgain)));
    own.current = stop;
    // Changed since it was read, by an effect of a component below for one.
    if (!Object.is(read(), drawn)) drawAgain();
    return stop;
  }, [subscribe]);
  return drawn;
}

/**
 * The time of one user with `client`: another number once somebody else is signed in, and offline
 * use only while it is that user's. As a store of React, whose changes are drawn in the tick they
 * come in, before the browser paints.
 */
function useTenure(
  client: QueryClient,
  given: OfflineRuntime | undefined,
): { tenure: number; offline: OfflineRuntime | undefined } {
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = [
        onOwner(client, listener),
        // The shell's client, or another runtime's, may learn it first: this one goes with it.
        onOtherUser((now) => leaveTo(client, now)),
      ];
      return () => {
        for (const stop of stops) stop();
      };
    },
    [client],
  );
  const tenure = useStoreAtOnce(subscribe, () => tenureOf(client));
  const others = useStoreAtOnce(subscribe, () => isOthers(given, client));
  return { tenure, offline: others ? undefined : given };
}

/**
 * Draws the caller anew in the tick in which `client` becomes another user's (`followOwner`), before
 * the browser paints. TanStack Query tells its own observers a task later, so a component that
 * shows who is signed in would name the user of before for one more frame.
 */
export function useOwnerOf(client: QueryClient): void {
  const subscribe = useCallback((listener: () => void) => onOwner(client, listener), [client]);
  useStoreAtOnce(subscribe, () => tenureOf(client));
}

/**
 * Supplies `BlockRuntimeContext`. It reads `me.get` first (every 30 s, and on focus): the tenant
 * and user it names key the cache, the feature keys it lists go to the blocks, and a new
 * `permissionsVersion` empties the cache. Another user or tenant empties it in the tick in which
 * the answer comes (`followOwner`), and everything below is drawn anew, before the browser paints:
 * no block, form or half-written text of the user before is left. With the change feed `me.get` is read every 300 s, when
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
  recordTypes,
  dataSources,
  building = false,
  onRecordAccess,
  offline: given,
}: RuntimeDataProviderProps) {
  const [owned] = useState(() => {
    const client = queryClient ?? createRuntimeQueryClient();
    // Before anything is mounted, so every query follows the feed's polling switch.
    gateFeedPolling(client);
    // Before anything else listens to the client, so nobody sees another user's `me` beside the
    // data of the one before.
    followOwner(client);
    followRefusals(client);
    // Before the first render, so the first page is drawn from the confirmed copy.
    device?.hydrate(client);
    return client;
  });
  const { tenure, offline } = useTenure(owned, given);
  // Before anything below reads: its queries take the client's defaults as they render.
  serveOffline(owned, offline);
  // After the effects of the hooks below, so their queries no longer ask the device.
  useEffect(() => {
    if (!offline) rereadEmptied(owned);
  }, [owned, offline]);
  const connection = offline?.connection;
  useEffect(() => (connection ? followPolling(owned, connection) : undefined), [owned, connection]);
  useEffect(() => {
    // The cache lives and dies with the provider's client; nothing is kept elsewhere.
    return registerRuntimeClient(owned);
  }, [owned]);
  useEffect(() => device?.attach(owned), [device, owned]);
  return (
    <QueryClientProvider client={owned}>
      <MeGate
        key={tenure}
        api={api}
        fallback={fallback}
        extension={extension}
        device={device}
        dependentsOf={dependentsOf}
        views={views}
        recordTypes={recordTypes}
        dataSources={dataSources}
        building={building}
        onRecordAccess={onRecordAccess}
        offline={offline}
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
  recordTypes,
  dataSources,
  building,
  onRecordAccess,
  offline,
}: {
  api: RuntimeApi;
  children: ReactNode;
  fallback: ReactNode;
  extension: RuntimeExtension | undefined;
  device: DeviceBoot | undefined;
  dependentsOf: ((typeId: string) => readonly string[]) | undefined;
  views: readonly ResolvedView[] | undefined;
  recordTypes: readonly ResolvedRecordType[] | undefined;
  dataSources: readonly ResolvedDataSource[] | undefined;
  building: boolean;
  onRecordAccess: ((typeId: string, recordId: string) => void) | undefined;
  offline: OfflineRuntime | undefined;
}) {
  const client = useQueryClient();
  const cache = useMemo(() => ownCache(client), [client]);
  const view = useOfflineView(offline);
  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: () => api.me.get(),
    // Features, the billing stage and the tenant's status follow `me.get`: every 300 s while the
    // feed runs (and on its versions and refusals), else every 30 s.
    refetchInterval: () => pollEvery(client, feedPolling(client) ? FEED_ME_POLL_MS : POLL_MS),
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
  // Other rights of the same user (another user mounts this component anew).
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (permissionsVersion === undefined) return;
    const before = seen.current;
    seen.current = permissionsVersion;
    if (before !== null && before !== permissionsVersion) clearClient(client, true);
  }, [client, permissionsVersion]);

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
    () =>
      tenantId && userId && features ? { api, tenantId, userId, features, view, cache } : null,
    [api, tenantId, userId, features, view, cache],
  );
  // CSV import and export exist only for a tenant with the feature; a real import changes records.
  // Imports that run on the server are followed here, so they outlive the dialog.
  const hasCsv = features?.includes('records.csv') ?? false;
  const jobs = useImportJobs({ api, client, cache, offered: hasCsv, tenantId, userId });
  /** What a press asks for: for this user, and for nobody after them. */
  const ask = useMemo(() => askFor(cache), [cache]);
  const csv = useMemo<CsvTransfer | undefined>(() => {
    /** The call for the user who asks, with its refusal in the runtime's words. */
    const own = <T,>(call: () => Promise<T>): Promise<T> =>
      ask(call).catch((error: unknown) => {
        throw toDataError(error);
      });
    return hasCsv
      ? {
          exportCsv: (query) => own(() => api.records.exportCsv(query)),
          importCsv: async (request) => {
            try {
              // Once: a file carries no command id, so a repeat could write its rows twice. A file
              // chosen before somebody else signed in is not sent, nor checked, as theirs.
              return await own(() =>
                sendOnce(writeRetryOf(cache), () => api.records.importCsv(request)),
              );
            } finally {
              if (!request.dryRun && tenantId) {
                rereadType(client, cache, tenantId, request.typeId);
              }
            }
          },
          ...(jobs ? { jobs } : {}),
        }
      : undefined;
  }, [hasCsv, api, client, cache, ask, tenantId, jobs]);
  // The chat exists only for a tenant with the feature `ai.chat`; its stored conversations also
  // need `ai.history` and a sign-in of the user (a support session never stores, design 2.22). A
  // preview cannot be told apart here: the server's refusal is `HISTORY_UNAVAILABLE`. Deciding a
  // proposed change needs `ai.actions` on top of the stored conversations.
  // The memo hangs on `api` for the reason given at printing below.
  const hasChat = (features?.includes('ai.chat') ?? false) && api.ai?.ask !== undefined;
  const hasHistory =
    hasChat &&
    (features?.includes('ai.history') ?? false) &&
    me.data?.support === null &&
    hasHistoryApi(api.ai);
  const hasActions =
    hasHistory && (features?.includes('ai.actions') ?? false) && hasActionsApi(api.ai);
  const asker = useMemo<AskRunner | undefined>(() => {
    const ai = api.ai;
    const question = ai?.ask;
    if (!hasChat || !question) return undefined;
    const own = chatAsk(ask);
    const runner: AskRunner = {
      ask: async (messages) => {
        const { answer, stopped } = await own(() => question({ messages: [...messages] }));
        return { answer, stopped };
      },
    };
    if (hasHistory && hasHistoryApi(ai)) Object.assign(runner, historyMembers(ai, own));
    if (hasActions && hasActionsApi(ai) && tenantId !== undefined) {
      Object.assign(runner, actionMembers(ai, own, client, cache, tenantId));
    }
    return runner;
  }, [hasChat, hasHistory, hasActions, api, ask, client, cache, tenantId]);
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
        ? createOutputsRuntime(api.print, { useTenantId: useTenantIdImpl, mine: cache.mine })
        : undefined,
    [hasOutputs, api, cache],
  );
  const emails = useMemo(
    () =>
      hasEmails && api.print
        ? createEmailTemplatesRuntime(api.print, { useTenantId: useTenantIdImpl, mine: cache.mine })
        : undefined,
    [hasEmails, api, cache],
  );
  // Exports exist for a tenant with `reports.export` whose client has `reports.export`; they
  // send the language `PrintLanguage` keeps (the memo hangs on `api` for the reason above).
  const hasReports = withExport && api.reports?.export !== undefined;
  const printLang = useRef<string | null>(null);
  const reporter = useMemo(
    () =>
      hasReports && api.reports
        ? createReportsRuntime(api.reports, { language: () => printLang.current, ask })
        : undefined,
    [hasReports, api, ask],
  );
  const printer = useMemo(
    () =>
      hasPrint && api.print && outputs
        ? createPrintRuntime(api.print, {
            useTenantId: useTenantIdImpl,
            language: () => printLang.current,
            mine: cache.mine,
            outputs,
            emails,
          })
        : undefined,
    [hasPrint, outputs, emails, api, cache],
  );
  // The people lookup exists when the client can call `people.list` (feature `core`).
  const hasPeopleList = api.people?.list !== undefined;
  // The unit lookup exists for a tenant with `org.units` when the client can call `org.unitsList`;
  // nothing is asked until a component calls `useUnits`.
  const hasOrgUnits =
    (features?.includes(ORG_UNITS_FEATURE) ?? false) && api.org?.unitsList !== undefined;
  // The timeline exists for a tenant with `records.comments` when the client can call `comments`.
  const comments = api.comments;
  const hasTimeline = (features?.includes('records.comments') ?? false) && comments !== undefined;
  const timeline = useMemo<TimelineAccess | undefined>(
    () =>
      hasTimeline && comments && tenantId && userId
        ? createTimelineAccess({
            comments,
            client: cache,
            tenantId,
            me: { id: userId, name: userName },
            retry: writeRetryOf(cache),
            useTimeline: useTimelineImpl,
          })
        : undefined,
    [hasTimeline, comments, cache, tenantId, userId, userName],
  );
  // A record's history exists for a tenant with `records.history` whose client can call it.
  const hasRecordHistory =
    (features?.includes('records.history') ?? false) && api.records.history !== undefined;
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
  // The inbox and the meetings: each decides by the features and the client whether it is there
  // (the memos hang on `api` for the reason above).
  const mayCustomize = me.data?.grants.customize === true;
  const inbox = useMemo(
    () =>
      tenantId && userId && features
        ? createInboxAccess({ api, client, tenantId, userId, features, mayCustomize })
        : undefined,
    [api, client, tenantId, userId, features, mayCustomize],
  );
  const meetings = useMemo(
    () =>
      tenantId && userId && features
        ? createMeetingsAccess({ api, client, tenantId, userId, features, mayCustomize })
        : undefined,
    [api, client, tenantId, userId, features, mayCustomize],
  );
  // Invoices exist for a tenant with `invoicing.core` whose client has `invoicing.*` (the memo
  // hangs on `api` for the reason above).
  const hasInvoicing =
    (features?.includes('invoicing.core') ?? false) && api.invoicing?.documents !== undefined;
  const hasTaxCodes =
    (features?.includes('finance.tax') ?? false) && api.finance?.tax?.codes !== undefined;
  const invoicing = useMemo<BlockRuntime['invoicing'] | undefined>(() => {
    const own = api.invoicing;
    if (!hasInvoicing || !own || !tenantId) return;
    // Whose a change is is asked right before its send (`askFor` in `invoicing.ts`), after a load
    // as well: one that waited while somebody else signed in ends `UNAUTHENTICATED`, unsent.
    const { hook, call } = invoicingLayer(
      (module) =>
        module.createInvoicingRuntime({
          invoicing: own,
          taxCodes: hasTaxCodes ? api.finance?.tax.codes : undefined,
          client,
          cache,
          tenantId,
          retry: writeRetryOf(cache),
        }),
      () => true,
    );
    return {
      useCalculation: hook('useCalculation'),
      usePayments: hook('usePayments'),
      useTaxCodes: hook('useTaxCodes'),
      useSettings: hook('useSettings'),
      post: call('post'),
      credit: call('credit'),
      recordPayment: call('recordPayment'),
      voidPayment: call('voidPayment'),
    };
  }, [hasInvoicing, hasTaxCodes, api, client, cache, tenantId]);
  // The files of a record exist for a tenant with `files.attachments` whose client has `files`.
  const recordFiles = useMemo<BlockRuntime['recordFiles'] | undefined>(() => {
    if (!features?.includes('files.attachments') || !api.files) return;
    const { hook, call } = recordFilesLayer(
      (module) => module.createRecordFiles(api, tenantId, userId, ask),
      cache.mine,
    );
    return { useFiles: hook('useFiles'), open: call('open') };
  }, [api, cache, ask, tenantId, userId, features]);
  // What modules name is there, or not, for as long as this runtime lives. An oRPC client answers
  // every name, so only a `call` of its own counts. What a person may not use is null in it. It hangs
  // on the parts of `me` that say what they may use, not on `me` itself, whose numbers change often.
  const [hasModules] = useState(() => Object.hasOwn(api, 'call'));
  const catalogue = useModuleCatalogue();
  const grants = me.data?.grants;
  const moduleViews = useMemo(
    () =>
      hasModules && tenantId && userId && features && grants
        ? createModulesAccess({
            call: (procedure, input) => (api as Required<RuntimeApi>).call(procedure, input),
            tenantId,
            userId,
            features,
            grants,
            client,
            cache,
            catalogue,
          })
        : undefined,
    [hasModules, api, tenantId, userId, features, grants, client, cache, catalogue],
  );
  const stage = me.data?.stage;
  const settingsMenu = me.data?.shell?.settings;
  const settingsLayer = useSettingsLayer();
  // One member: the settings (`module-settings.ts`) over the views.
  const modules = useMemo(
    () =>
      moduleViews && tenantId && features && grants
        ? withModuleSettings(moduleViews, {
            api,
            client,
            cache,
            tenantId,
            features,
            grants,
            stage,
            menu: settingsMenu,
            layer: settingsLayer,
          })
        : undefined,
    [
      moduleViews,
      api,
      client,
      cache,
      tenantId,
      features,
      grants,
      stage,
      settingsMenu,
      settingsLayer,
    ],
  );
  const runtime = useMemo<BlockRuntime | null>(
    () =>
      features
        ? {
            features,
            ...(views ? { views } : {}),
            ...(recordTypes ? { recordTypes } : {}),
            ...(csv ? { csv } : {}),
            ...(hasPeopleList ? { people: peopleLookup } : {}),
            ...(hasOrgUnits ? { orgUnits: unitsLookup } : {}),
            ...(timeline ? { timeline } : {}),
            ...(hasRecordHistory ? { useRecordHistory: useRecordHistoryImpl } : {}),
            ...(printer ? { print: printer } : {}),
            ...(outputs ? { outputs } : {}),
            ...(emails ? { emails } : {}),
            ...(recordFiles && { recordFiles }),
            ...(reporter ? { reports: reporter } : {}),
            ...(formulasAccess ? { formulas: formulasAccess } : {}),
            ...(hasMoney ? { useMoney: useMoneyImpl } : {}),
            hasMoneyRates: features.includes(CURRENCIES_FEATURE),
            ...(invoicing ? { invoicing } : {}),
            ...(dataSourcesAccess ? { dataSources: dataSourcesAccess } : {}),
            ...(inbox ? { inbox } : {}),
            ...(meetings ? { meetings } : {}),
            ...(building ? { building } : {}),
            ...(modules ? { modules } : {}),
            ...(onRecordAccess ? { recordAccess: { open: onRecordAccess } } : {}),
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
            ...(extension?.useRecordOpener ? { useRecordOpener: extension.useRecordOpener } : {}),
            ...(extension?.useAddressOpener
              ? { useAddressOpener: extension.useAddressOpener }
              : {}),
          }
        : null,
    [
      features,
      views,
      recordTypes,
      extension,
      csv,
      hasChat,
      asker,
      hasPeopleList,
      hasOrgUnits,
      timeline,
      hasRecordHistory,
      printer,
      outputs,
      emails,
      recordFiles,
      formulasAccess,
      reporter,
      hasMoney,
      invoicing,
      dataSourcesAccess,
      inbox,
      meetings,
      building,
      modules,
      onRecordAccess,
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
