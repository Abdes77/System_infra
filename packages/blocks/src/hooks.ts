// The only way a block reaches data (docs/ARCHITECTURE.md §9, SPEC R41): hooks that read the
// React context `@erp/runtime` provides. Blocks import no API client; the runtime supplies the
// implementations (TanStack Query, actions, page state) through `BlockRuntimeContext`.
import type { ResolvedDataSource, ResolvedRecordType, ResolvedView } from '@erp/config';
import type { Plan } from '@erp/formula';
import type { Expr, Scope as ExprScope } from '@erp/records/expr';
import type { FieldValue, RecordRow, Values, ValuesPatch } from '@erp/records/model';
import { createContext, useContext, useMemo, useState } from 'react';
import type {
  Action,
  EventPayload,
  RecordSort,
  RecordsQuery,
  Scope,
  ScopeValue,
  TotalsQuery,
  ViewRecordsQuery,
  ViewTotalsQuery,
} from './contract.ts';
import type { InboxAccess, InboxFile } from './inbox.ts';
import type { MeetingsAccess } from './meetings.ts';
import type { ModulesAccess } from './modules.ts';

export type LoadStatus = 'pending' | 'success' | 'error';

/** An error of a data call: the API error code (`CONFLICT`, `FORBIDDEN`, …) and its message. */
export interface BlockDataError {
  code: string;
  message: string;
  /** On `CONFLICT`: the record as it is now on the server. */
  current?: RecordRow;
  /** On `CONFLICT` after a refused merge: the ids of the fields that clash. */
  fields?: string[];
  /** On `CONFLICT`: why it was refused, when the server says (for example `referenced`). */
  reason?: string;
  /**
   * On `VALIDATION`: what was refused, by input path and code (for example `outputId`,
   * `print_stale`); `ruleId` names the rule of the record type that did not hold. On `QUERY_LIMIT`:
   * one issue, its code (`FILTER_NOT_INDEXED`, `FILTER_INDEX_FILLING`, `QUERY_TOO_SLOW`) at the id
   * of the field it names, `''` without one.
   */
  issues?: { path: string; code: string; ruleId?: string }[];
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
  /** Asks again. A runtime may give a promise: it settles when the answer is here. */
  refetch(): void | Promise<void>;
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
  /** The key of the second grouping; present exactly when the query had `thenBy`. */
  key2?: string | number | boolean | null;
  /** One per measure, in the order of the query; money per currency. */
  values: (number | null | MeasureMoney[])[];
}
/** One rate a converted total used: from the currency to the target of `convert`. */
export interface TotalsConversionRate {
  rate: string;
  day: string;
  source: 'manual' | 'ecb';
  stale: boolean;
}
/** How a total with `convert` was converted (the `conversion` of `records.totals`). */
export interface TotalsConversion {
  /** The target currency. */
  currency: string;
  day: string;
  rateType: string;
  /** The rate of each converted currency other than the target. */
  rates: Record<string, TotalsConversionRate>;
  /** Currencies without a rate: their amounts stay in the answer unconverted. */
  missing: string[];
}
/**
 * The `advice.reason` of `records.totals`, declared here because blocks import no API contract;
 * the runtime assigns the API's answer to it.
 */
export type TotalsAdviceReason =
  | 'preparing'
  | 'behind'
  | 'scope'
  | 'filter'
  | 'group'
  | 'measure'
  | 'none';
export interface TotalsState {
  status: LoadStatus;
  groups: TotalsGroupState[];
  truncated: boolean;
  /** Present when the query had `convert` and the server sent how it converted. */
  conversion?: TotalsConversion;
  /** Set when an ungrouped count stopped at the server's cap: the real number is larger. */
  capped?: true;
  /**
   * Present on a total the server answered from stored totals: the ISO instant up to which it is
   * complete. Absent on a total computed on the records.
   */
  computedAt?: string;
  /** Present only in a builder preview: why stored totals did not answer. */
  advice?: { reason: TotalsAdviceReason };
  error: BlockDataError | null;
  /** Asks the server again and resolves once it has answered or failed; never rejects. */
  refetch?(): Promise<void>;
}

/** One entity of the money context: names and the base currency, never a tax number. */
export interface MoneyContextEntity {
  id: string;
  code: string;
  name: string;
  baseCurrency: string;
  timeZone: string;
  fiscalYearStartMonth: number;
  isDefault: boolean;
  archived: boolean;
}
/**
 * What `money.context` answers (docs/design/part-14.md 4.3), declared here because blocks import
 * no API contract; the runtime assigns the API's answer to it.
 */
export interface MoneyContext {
  entities: MoneyContextEntity[];
  defaultEntityId: string | null;
  /** The default entity's base currency, or `USD` without one. */
  baseCurrency: string;
  /** The currencies a money value may be entered in. */
  currencies: string[];
}
/** The day's rates against `base`: 1 unit of the currency is `rate` units of `base`. */
export interface MoneyRates {
  base: string;
  day: string;
  /** By currency code; `day` is the day the rate is from, which may lie before the table's. */
  rates: Record<string, { rate: string; stale: boolean; day?: string }>;
}
export interface MoneyState {
  status: 'loading' | 'ready' | 'error';
  context: MoneyContext | null;
  /** Only with `useMoney({ rates: true })` and the feature `money.currencies`. */
  rates: MoneyRates | null;
}
export interface LabelsState {
  status: LoadStatus;
  /** Record id to its label. */
  labels: Readonly<Record<string, string>>;
}

/** The plans of one record type the caller may see: one type of the `formulas.plans` answer. */
export interface TypePlans {
  /** Computed fields by field id; `mode` says where the value lives (`read` and `job` are asked
   * of the server through `useComputed`). */
  computed: Record<string, { plan: Plan; mode: 'save' | 'read' | 'job' }>;
  /** Default value plans by field id. */
  defaults: Record<string, Plan>;
  /** Show-when plans by field id. */
  showWhen: Record<string, Plan>;
  /** Rules; `plan` is null for a rule that reads something hidden (the server checks it). */
  rules: { id: string; plan: Plan | null; fieldId?: string; message: Record<string, string> }[];
}

/** One computed value as `records.computed` answers it: `stale` only when the value is stale. */
export interface ComputedEntry {
  value: FieldValue | null;
  /** Something the user may not see was left out of the inputs. */
  partial: boolean;
  /** True while a `job` field's stored value is being recalculated. */
  stale?: boolean;
  /** The formula's evaluation error (the value is empty). */
  error?: string;
}

/** The computed values of the rows shown: record id to field id to entry. */
export interface ComputedState {
  values: Record<string, Record<string, ComputedEntry>>;
  loading: boolean;
  error: BlockDataError | null;
}

/** What `useAction` gives a block: the five actions and the record changes. */
export interface ActionRunner {
  /** Runs one of the five actions; operands resolve against the payload and the page scope. */
  run(action: Action, payload?: EventPayload): Promise<void>;
  /**
   * Shown at once, undone when the server refuses; rejects with a `BlockDataError`. A `null` is a
   * field the person cleared: it stays empty, also when it has a default value.
   */
  createRecord(typeId: string, values: ValuesPatch): Promise<RecordRow>;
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

/** The query of a CSV export: the records of one type the user sees, as the list shows them. */
export interface CsvExportQuery {
  typeId: string;
  filter?: Expr;
  sort?: RecordSort[];
}
/** What a CSV export gives: the file's text and how many rows it holds. */
export interface CsvExportResult {
  csv: string;
  rows: number;
  /** True when more rows exist than one file holds. */
  truncated: boolean;
  /** Up to when the data reaches; present when a delayed copy answered. */
  asOf?: string;
}
export interface CsvImportRequest {
  typeId: string;
  mode: 'create' | 'upsert';
  /** Validates and reports without writing. */
  dryRun: boolean;
  /** The text of the file. */
  csv: string;
}
/** An import's answer: counts and the first row errors (the header is row 1). */
export interface CsvImportResult {
  dryRun: boolean;
  rows: number;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
  /** The columns the import did not take, each with a short code; absent when it took all. */
  notices?: { field: string; code: string }[];
}
/** An import that runs on the server, as last read. */
export interface CsvImportJob {
  importId: string;
  typeId: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  rows: number;
  done: number;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
  /** The last read failed; reading goes on. */
  unreachable?: boolean;
}
/** The imports the user started in this browser, at most one per record type. */
export interface CsvImportJobs {
  /** Rejects with a `BlockDataError`. */
  start(input: { typeId: string; mode: 'create' | 'upsert'; csv: string }): Promise<CsvImportJob>;
  cancel(typeId: string): Promise<void>;
  /** Forgets a finished import. */
  dismiss(typeId: string): void;
  /** The same object until something changed (a snapshot for `useSyncExternalStore`). */
  current(typeId: string): CsvImportJob | null;
  /** Calls `listener` after every change; returns the function that stops it. */
  subscribe(listener: () => void): () => void;
}
/** CSV in and out of a record type, with the user's own permissions (feature `records.csv`). */
export interface CsvTransfer {
  /** Rejects with a `BlockDataError`. */
  exportCsv(query: CsvExportQuery): Promise<CsvExportResult>;
  /** Rejects with a `BlockDataError`; `FORBIDDEN` when the user may not write the type. */
  importCsv(request: CsvImportRequest): Promise<CsvImportResult>;
  /** Imports that go on after the dialog is closed; absent when the runtime offers none. */
  jobs?: CsvImportJobs;
}

/** One message of a chat: what the user wrote or what the assistant answered. */
export interface AskMessage {
  role: 'user' | 'assistant';
  content: string;
}
/**
 * One part of an answer (`AnswerPart` of the API contract): the text, a component the model chose,
 * a change it proposed, or a page the user can open. A component holds only references; every value
 * is read again with the viewer's rights. A proposal changes nothing until the user confirms it.
 */
export type AskPart =
  | { kind: 'text'; text: string }
  | { kind: 'record'; typeId: string; id: string }
  | { kind: 'table'; typeId: string; ids: string[]; fieldIds: string[] }
  | {
      kind: 'chart';
      typeId: string;
      /** The totals as the API takes them: a block's query, with the values it was bound to. */
      query: TotalsQuery & { scope?: Pick<ExprScope, 'today' | 'page' | 'vars'> };
      chart: 'bar' | 'line' | 'pie';
    }
  | {
      kind: 'proposal';
      proposalId: string;
      action: 'create' | 'update' | 'workflow' | 'action';
      state: 'proposed' | 'confirmed' | 'dismissed' | 'failed' | 'expired' | 'running' | 'unknown';
      /** Until when it can be confirmed. */
      expiresAt: string;
      typeId?: string;
      /** The record an update changes; of a create only once it is confirmed. */
      recordId?: string;
      workflowId?: string;
      workflowName?: string;
      /** The proposed values, only of fields the user may write now. */
      values?: ValuesPatch;
      /** The run a confirmed workflow start made. */
      runId?: string;
      /** Why a failed one failed. */
      code?: string;
      /** Confirm was pressed and nothing is decided yet: it can be confirmed again, not dismissed. */
      begun?: true;
      /** What a proposal of the assistant's own turns asks, drawn by the server. */
      card?: ActionCard;
      /** The fingerprint of the card. */
      cardHash?: string;
    }
  | { kind: 'page'; pageId: string; recordId?: string };

/** A value of a card; whatever has a name (a record, a person, an option) stands by it. */
export type ActionCardValue =
  | string
  | number
  | boolean
  | null
  | { amount: number; currency: string }
  | string[];
/** The card of a proposal: what would run, one row for each thing it says. */
export interface ActionCard {
  kind: 'card';
  path: string;
  /** Catalog keys, as is `labelKey`. */
  titleKey: string;
  rows: {
    label?: Record<string, string>;
    labelKey?: string;
    /** The field type of the value. */
    type?: string;
    value: ActionCardValue;
    /** The value as it is now. */
    old?: ActionCardValue;
  }[];
}

/**
 * What a question gets: the answer text, and `step_limit` when the model gave none in six steps or,
 * in a stored conversation, in the time a question has.
 */
export interface AskAnswer {
  answer: string;
  stopped: 'done' | 'step_limit';
  /** The answer as parts, when it came from a stored conversation. */
  parts?: AskPart[];
}

/** A question inside a stored conversation. */
export interface ConverseInput {
  /** Null starts a new conversation. */
  conversationId: string | null;
  /** The caller's id of this question; asking it again answers the stored answer. */
  messageId: string;
  text: string;
}
/** The answer of a question inside a stored conversation; `answer` is its text parts. */
export interface ConverseAnswer extends Omit<AskAnswer, 'stopped' | 'parts'> {
  /** `declined`: the model declined; the question is stored, the answer has no parts. */
  stopped: AskAnswer['stopped'] | 'declined';
  parts: AskPart[];
  conversationId: string;
  /** The conversation's title (its first question, shortened). */
  title: string;
  /** The answer's position in the conversation. */
  seq: number;
  createdAt: string;
}
/** One conversation as the list shows it. */
export interface ConversationItem {
  id: string;
  title: string;
  updatedAt: string;
  /** As stored: a conversation whose access changed is closed when it is next read. */
  closed: boolean;
}
/** A page of the user's conversations, newest first; `nextCursor` is null on the last one. */
export interface ConversationPage {
  items: ConversationItem[];
  nextCursor: string | null;
}
/** One stored message. */
export interface ConversationMessage {
  seq: number;
  role: AskMessage['role'];
  parts: AskPart[];
  /** Null for a question. */
  stopped: ConverseAnswer['stopped'] | null;
  /**
   * The answer drew on records the user may no longer read: it has no parts, but for the bare
   * proposals that the assistant saved.
   */
  withheld: boolean;
  createdAt: string;
}
/**
 * A stored conversation with its messages in order; a closed one has only the withheld answers in
 * which the assistant saved something.
 */
export interface Conversation {
  id: string;
  title: string;
  closed: boolean;
  closedReason: 'access_changed' | null;
  messages: ConversationMessage[];
}

/** What a confirmed proposal did. */
export interface ProposalOutcome {
  state: 'confirmed';
  /** The record it wrote. */
  typeId?: string;
  recordId?: string;
  version?: number;
  /** The run it started. */
  runId?: string;
}

/**
 * Questions about the records the user may read (feature `ai.chat`). The server runs
 * the model; the last message must be the user's.
 *
 * `converse`, `list`, `get` and `remove` work on the user's stored conversations. They are all
 * present or all absent: present only with the features `ai.history` and `ai.chat`, and never in a
 * support session. Each rejects with a `BlockDataError`; its code is `HISTORY_UNAVAILABLE` when
 * this session or preview stores nothing (ask with `ask` instead).
 *
 * `confirm` and `dismiss` decide a change an answer proposed (an `AskPart` of the kind `proposal`).
 * Both are present or both are absent: present only with the features `ai.actions`, `ai.history` and
 * `ai.chat`, and never in a support session. The server performs the command it stored; the browser
 * sends the proposal's id only, never the write. Each rejects with a `BlockDataError`:
 * - `PROPOSAL_EXPIRED` (its hour is over), `PROPOSAL_NOT_OPEN` (it is decided already, or failed
 *   before), `PROPOSAL_WITHHELD` (the answer drew on a record the user may no longer read),
 *   `CONVERSATION_CLOSED` (the user's access changed), `HISTORY_UNAVAILABLE`;
 * - `NOT_FOUND` (no such proposal of this user), `TENANT_READ_ONLY`;
 * - `confirm` also with `PROPOSAL_LIMIT` (the month's workflow runs are used up), `QUOTA_EXCEEDED`
 *   (no room for a new record), `FORBIDDEN`, `CONFLICT` (the record changed in the meantime) and
 *   `VALIDATION` (a value is not valid).
 */
export interface AskRunner {
  /** Rejects with a `BlockDataError`; its code is `DAILY_LIMIT` when the day's questions are used up. */
  ask(messages: readonly AskMessage[]): Promise<AskAnswer>;
  /**
   * Also rejects with `CONVERSATION_CLOSED` (the user's access changed), `CONVERSATION_FULL` and
   * `DAILY_LIMIT`.
   */
  converse?(input: ConverseInput): Promise<ConverseAnswer>;
  /** The page after `cursor` (a `nextCursor` of this call); without one, the newest page. */
  list?(cursor?: string): Promise<ConversationPage>;
  get?(id: string): Promise<Conversation>;
  /** Deletes the conversation with its messages. */
  remove?(id: string): Promise<void>;
  /**
   * Performs the proposal once; a second confirm answers the same and performs nothing more. The
   * lists, records and totals of the record's type are then read again.
   */
  confirm?(proposalId: string): Promise<ProposalOutcome>;
  /** Turns the proposal down; a second dismiss does nothing more. */
  dismiss?(proposalId: string): Promise<void>;
}

/** One member of the tenant as every member sees them: no email, no role. */
export interface Person {
  id: string;
  /** `''` for a member without a name. */
  name: string;
}
/** The members whose name matches a search (`people.list`). */
export interface PeopleState {
  status: LoadStatus;
  people: Person[];
}
/** The names of some members by user id, and whether they are still being asked for. */
export interface PeopleNamesState {
  status: LoadStatus;
  names: Record<string, string>;
}
/** The tenant's people lookup; absent when the runtime's client cannot call `people.list`. */
export interface PeopleLookup {
  /** At most 10 members a word of whose name starts with `query`; nothing for an empty query. */
  usePeople(query: string): PeopleState;
  /** The names of these user ids, by id; ids of people who are not members are left out. */
  useNames(ids: readonly string[]): Record<string, string>;
  /** `useNames` that also says whether the names are here yet (`usePeopleNamesState`). */
  useNamesState?(ids: readonly string[]): PeopleNamesState;
}

/** One org unit of the workspace, as the unit fields show it. */
export interface UnitOption {
  id: string;
  /** The name by language. */
  name: Record<string, string>;
  /** The names from the top of the tree down to this unit's own, in the reader's language. */
  path: string[];
  /** How many units stand above it: 0 at the top. */
  depth: number;
  archived: boolean;
}
/** The units of the workspace in tree order, archived ones too (`org.unitsList`). */
export interface UnitsState {
  /** `error` only while there are no units to show: a failed re-read keeps the last ones. */
  status: LoadStatus;
  units: UnitOption[];
  /** Asks again (after an error). */
  refetch(): void;
}
/**
 * The tenant's unit lookup; absent without the feature `org.units` or when the runtime's client
 * cannot call `org.unitsList`.
 */
export interface UnitsLookup {
  /** One request serves every component that calls it. */
  useUnits(): UnitsState;
}

/** A member as a timeline names them. */
export interface TimelinePerson {
  id: string;
  name: string;
}
/**
 * One entry of a record's timeline, as `comments.list` gives it: a comment (a deleted one keeps
 * its place while it has a reply, without body or mentions) or an activity entry with its text.
 * `pending` marks a write the server has not answered yet.
 */
export type TimelineEntry =
  | {
      k: 'comment';
      id: string;
      at: string;
      author: TimelinePerson;
      body: string;
      mentions: TimelinePerson[];
      parentId: string | null;
      editedAt: string | null;
      deleted: boolean;
      mine: boolean;
      pending?: boolean;
    }
  | {
      k: 'event';
      id: string;
      at: string;
      kind: string;
      actor: TimelinePerson | null;
      text: string;
    };
/** The loaded pages of a record's timeline, newest first. */
export interface TimelineState {
  status: LoadStatus;
  entries: TimelineEntry[];
  error: BlockDataError | null;
  /** True when a further page exists. */
  hasMore: boolean;
  /** Loads the next page; does nothing when there is none. */
  loadMore(): void;
  refetch(): void;
}
export interface TimelineOptions {
  /** Entries of one page: 5 to 50, default 25 (the block's `pageSize`). */
  limit?: number;
}
/** A comment to post: on the record, or a reply to one of its comments (`parentId`). */
export interface TimelinePost {
  typeId: string;
  recordId: string;
  body: string;
  parentId?: string;
}
/**
 * A record's comments and activity (feature `records.comments`). Each write shows at once and is
 * taken back when the server refuses; it rejects with a `BlockDataError` whose `reason` is the
 * refusal's code (`empty`, `too_long`, `too_many_mentions`, `invalid_parent`).
 */
export interface TimelineAccess {
  useTimeline(typeId: string, recordId: string | null, options?: TimelineOptions): TimelineState;
  post(input: TimelinePost): Promise<TimelineEntry>;
  edit(id: string, body: string): Promise<TimelineEntry>;
  remove(id: string): Promise<void>;
}

/**
 * One version of a record, as `records.history` gives it: who changed which field, and when.
 * `changes` holds only fields the reader may see now, by field id, each as `[old, new]`; null is
 * an empty value.
 */
export interface HistoryEntry {
  /** The record's version after the change; it names the entry within its record. */
  version: number;
  at: string;
  action: 'create' | 'update' | 'delete';
  /** `staff`: support made the change (the person is not named); `system`: neither a user nor staff. */
  actor: { userId: string | null; staff: boolean; system: boolean };
  changes: Record<string, [FieldValue | null, FieldValue | null]>;
  /** What made the change when it was not made on this record itself. */
  cause?: { kind: 'link' | 'number'; typeId?: string; recordId?: string };
}
/** The loaded pages of a record's history, newest first. */
export interface HistoryState {
  entries: HistoryEntry[];
  /** True until the first page is there or refused; a further page or a refetch leaves it false. */
  isLoading: boolean;
  /**
   * Why the last read failed. The entries read before it stay, except when the user may not read
   * the record any more or it is gone (`NOT_FOUND`, `FORBIDDEN`): then there are none.
   */
  error: BlockDataError | null;
  /** True when a further page exists. */
  hasMore: boolean;
  /** Loads the next page; does nothing when there is none. */
  loadMore(): void;
  refetch(): void;
}
/** The paper of a built document: portrait dimensions, margins, and whether to turn the page. */
export interface PrintPaper {
  widthMm: number;
  heightMm: number;
  marginsMm: { top: number; end: number; bottom: number; start: number };
  landscape: boolean;
}
/** A catalog key of the print namespace and how often it applied; never record data. */
export interface PrintNotice {
  key: string;
  count: number;
}
/** The document of a print template for one record, as `print.preview` builds it. */
export interface PreviewDoc {
  html: string;
  headerHtml: string | null;
  footerHtml: string | null;
  paper: PrintPaper;
  dir: 'ltr' | 'rtl';
  title: string;
  notices: PrintNotice[];
  /**
   * The fields hidden from the caller that a `legal` template uses, for a caller whose own published
   * grants hold `config.edit.pages`. For everyone else, and for any other template, it is empty,
   * which does not mean that nothing is hidden: whether something is, is not said.
   */
  strictProblems: string[];
}
/** One file the user asked for (`PrintOutput` of the API contract). */
export interface PrintOutputInfo {
  id: string;
  source: 'print' | 'report';
  format: 'pdf' | 'xlsx';
  /** `queued` and `running` while the job works; `done` with a file; `failed`; `expired`. */
  state: 'queued' | 'running' | 'done' | 'failed' | 'expired';
  title: string;
  /** ISO times (UTC). */
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string;
  size: number | null;
  /** The code of a failure (`print_member_missing`, `renderer_failed`, ...). */
  error: string | null;
  notices: PrintNotice[];
  attached: boolean;
}
/** The subject, HTML and plain text of an e-mail template, as `print.emailPreview` builds them. */
export interface EmailPreviewDoc {
  subject: string;
  html: string;
  text: string;
}
/**
 * The files the user asked for, whatever made them: a print template or a report export. Errors
 * are `BlockDataError`s; a refusal keeps its `issues` (for example `outputId` `print_stale`).
 */
export interface OutputsRuntime {
  /**
   * One of the user's files; polls each second while it is queued or running, at most two
   * minutes (then status `error` with code `print_timeout`).
   */
  useOutput(outputId: string | null): {
    status: LoadStatus;
    output: PrintOutputInfo | null;
    error: BlockDataError | null;
  };
  /** Opens the file's download link; rejects with a `BlockDataError`. */
  download(outputId: string): Promise<void>;
}
/** Previews of e-mail templates (feature `print.emails`, with or without `print.templates`). */
export interface EmailTemplatesRuntime {
  /**
   * The e-mail template for one record, in the page's language and the browser's time zone. With
   * a null `recordId` it asks nothing, unless `withoutRecord`: a template without a record type.
   */
  useEmailPreview(input: { pageId: string; recordId: string | null; withoutRecord?: boolean }): {
    status: LoadStatus;
    email: EmailPreviewDoc | null;
    error: BlockDataError | null;
  };
}
/**
 * Print templates and the files made from them (docs/design/part-10.md 4.2 "Client"). Errors are
 * `BlockDataError`s; a refusal keeps its `issues` (for example `outputId` `print_stale`).
 */
export interface PrintRuntime extends OutputsRuntime {
  /** The print templates the user has for records of `typeId`. */
  useTemplates(typeId: string): {
    status: LoadStatus;
    templates: { pageId: string; title: string }[];
  };
  /** The document of a template for one record; a null `recordId` asks nothing. */
  usePreview(input: { pageId: string; recordId: string | null }): {
    status: LoadStatus;
    doc: PreviewDoc | null;
    error: BlockDataError | null;
  };
  /** Asks for the PDF; rejects with a `BlockDataError`. */
  render(input: { pageId: string; recordId: string }): Promise<{ outputId: string }>;
  /**
   * `EmailTemplatesRuntime.useEmailPreview` without its error and never without a record; absent
   * without the feature `print.emails`. Blocks use `useEmailTemplates()`.
   */
  useEmailPreview?(input: { pageId: string; recordId: string | null }): {
    status: LoadStatus;
    email: EmailPreviewDoc | null;
  };
}

/**
 * What an invoice or a credit note amounts to, and all that stands against posting it. Amounts are
 * minor units of `currency`; `issues` is empty when a posting would go through as far as is known.
 */
export interface InvoicingCalculation {
  currency: string;
  /** The day whose rates apply, `YYYY-MM-DD`. */
  taxPoint: string;
  lines: {
    id: string;
    net: number | null;
    category: string | null;
    rate: string | null;
    /** The code the rules decided, which may differ from the one chosen on the line. */
    taxCode: string | null;
    /** Why the line has its tax, `invoicing:taxReason.<reason>`; null on a posted one and a credit note. */
    reason: string | null;
    issue?: string | undefined;
    /** What a person should confirm before posting; texts `invoicing:warning.<code>`. */
    warnings?: string[] | undefined;
  }[];
  /** One row per tax category and rate. */
  breakdown: {
    category: string;
    rate: string;
    taxCode: string | null;
    taxable: number;
    tax: number;
    exemptionCode: string | null;
    exemptionText: string | null;
  }[];
  /** Null, like the others, while an issue stands against the figures. */
  netTotal: number | null;
  taxTotal: number | null;
  total: number | null;
  /** The path of a line is `lines.<id>`; the texts of the codes are `invoicing:issue.<code>`. */
  issues: { path: string; code: string }[];
}
export type InvoicingPaymentMethod = 'bank' | 'card' | 'cash' | 'other';
/** The posted record, with what a person should confirm of its lines (`lines.<id>`), if anything. */
export type PostedInvoice = RecordRow & {
  warnings?: { path: string; code: string }[] | undefined;
};
/** Money paid on an invoice or, with a negative amount, paid back. A voided one does not count. */
export interface InvoicingPayment {
  id: string;
  documentId: string;
  /** `YYYY-MM-DD` */
  paidOn: string;
  /** Minor units. */
  amount: { amount: number; currency: string };
  method: InvoicingPaymentMethod;
  reference: string;
  note: string;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  createdBy: string | null;
}
/** The answer to `recordPayment`. */
export type InvoicingRecordedPayment = InvoicingPayment & {
  /**
   * There when an earlier ask with the same input ended without an answer: this may be the payment
   * that one made, so ONE payment stands and not two (`voidedAt` is set when it was voided since).
   * A screen says so (the text `payment.maybeEarlier` of `invoicing`) and never only "recorded"; who
   * means a second payment asks once more.
   */
  maybeEarlier?: true;
};
/** A tax code of a company's country pack as it stands on one day; names are language maps. */
export interface InvoicingTaxCode {
  id: string;
  code: string;
  name: Record<string, string>;
  category: string;
  rateClass: string;
  country: string;
  /** A decimal in percent. */
  rate: string;
  exemptionCode?: string | undefined;
  exemptionText?: Record<string, string> | undefined;
  packId: string;
  packVersion: string;
  purchaseKind?: string | undefined;
  providerRated: boolean;
  /** `sales`, `purchases` or `both`. */
  appliesTo: string;
  /** Whether the company's settings offer the code in forms. */
  offered: boolean;
  source: 'pack';
}
/** The invoicing settings of a company; `version` 0 while they are the defaults. */
export interface InvoicingSettingsInfo {
  legalEntityId: string;
  paymentTermsDays: number;
  accounts: {
    kind: 'iban' | 'bankgiro' | 'plusgiro';
    account: string;
    bic?: string | undefined;
  }[];
  ocr: boolean;
  peppolId: string;
  printPageId: string | null;
  emailPageId: string | null;
  footer: Record<string, string>;
  version: number;
  updatedAt: string | null;
}
interface InvoicingRead {
  status: LoadStatus;
  /** `FORBIDDEN` when a figure, or a value it is made of, is hidden from the user. */
  error: BlockDataError | null;
  refetch(): void;
}
/**
 * Invoices (docs/design/part-15.md 4.6). A null id reads nothing. The changes reject with a
 * `BlockDataError`, a refusal with its `issues`. `post`, `credit` and `recordPayment` are done once
 * however often they are sent: one that failed without an answer may be called again with the same
 * input, and answers what the first one made. Only while the page stays open: after a reload, or with
 * another input, it is a new one, so a screen shows the payments read again before it offers a repeat.
 * The code of all this is loaded at its first use: a hook suspends meanwhile, and a failed load throws
 * a `BlockChunkError`; a change then rejects with `noAnswer: false` (`BlockDataError` and that
 * member): nothing was sent. Without the member, a refusal with a code of the API did nothing either;
 * after any other failure nobody knows whether the change was made.
 */
export interface InvoicingRuntime {
  /**
   * The figures of a draft come from here, and a screen shows these, not those of the record: the
   * stored ones of a waiting credit note are not computed again when another credit note of the same
   * invoice is posted, while this read and the posting go by what is posted.
   */
  useCalculation(
    documentId: string | null,
  ): InvoicingRead & { calculation: InvoicingCalculation | null };
  /**
   * The newest day first, voided ones too. `FORBIDDEN`, and no payments, for who may not see the paid
   * amount: they may still record a payment, but nothing tells them of one that was voided since.
   */
  usePayments(documentId: string | null): InvoicingRead & { payments: InvoicingPayment[] };
  /** The codes of `day` (today where the company is); none without the feature `finance.tax`. */
  useTaxCodes(
    legalEntityId: string | null,
    day?: string,
  ): InvoicingRead & { codes: InvoicingTaxCode[] };
  useSettings(
    legalEntityId: string | null,
  ): InvoicingRead & { settings: InvoicingSettingsInfo | null };
  /**
   * Posts a draft; `exchangeRate` is the company's currency for one unit of the invoice's.
   * `expectedTotal` is the total shown, in minor units: always send it, as a line changed by somebody
   * else shows only there. On `stale_version` load the draft again and show it; never repeat the
   * posting by itself.
   */
  post(input: {
    id: string;
    expectedVersion: number;
    exchangeRate?: string;
    expectedTotal?: { amount: number; currency: string };
  }): Promise<PostedInvoice>;
  /** Makes the draft of a credit note of a posted invoice and answers its id. */
  credit(input: { id: string }): Promise<{ id: string }>;
  recordPayment(input: {
    documentId: string;
    paidOn: string;
    amount: { amount: number; currency: string };
    method: InvoicingPaymentMethod;
    reference?: string;
    note?: string;
  }): Promise<InvoicingRecordedPayment>;
  voidPayment(input: { id: string; reason: string }): Promise<InvoicingPayment>;
}

/** The value of one page variable an export sends. */
export type ReportVarValue = string | number | boolean | null;
/**
 * Exports of a report page (docs/design/part-10.md 4.3 "Client"). `exportPage` rejects with a
 * `BlockDataError`; a refusal keeps its `issues` (`pageId` `too_many`, `print_unavailable`, ...).
 * The file's state is read with `useOutputs().useOutput(outputId)`.
 */
export interface ReportsRuntime {
  exportPage(input: {
    pageId: string;
    vars: Record<string, ReportVarValue>;
    format: 'pdf' | 'xlsx';
  }): Promise<{ outputId: string }>;
}

/** A file of an `attachment` field (`files.info`). */
export interface RecordFile extends InboxFile {
  /** Only on a `failed` one: it is kept, but nobody could check it for malware. */
  uncheckable?: boolean | undefined;
}
export interface FilesState {
  status: LoadStatus;
  /** In no order, and without those that are not there anymore: match them with the field's ids. */
  files: readonly RecordFile[];
  error: BlockDataError | null;
  /** Asks again; does nothing while a read is under way. */
  refetch(): void;
}
/** The files of a record's `attachment` fields. */
export interface RecordFilesAccess {
  /**
   * A hook: the files of one field, whose value is `ids`. Asked again only when the ids change, at
   * `refetch`, or when a field with an unchecked or a missing file is opened again. Suspends while
   * its code is loaded; a failed load throws a `BlockChunkError`.
   */
  useFiles(typeId: string, recordId: string, fieldId: string, ids: readonly string[]): FilesState;
  /**
   * Opens one file in a new tab; call it in the press. Rejects with a `BlockDataError` when the file
   * is refused (the tab is closed again) or the browser opens no tab.
   */
  open(typeId: string, recordId: string, fieldId: string, fileId: string): Promise<void>;
}

/** The rows of a data source, as `dataSources.rows` answers them (docs/design/part-09.md 4.6). */
export interface DataSourceRowsState {
  status: LoadStatus;
  columns: {
    key: string;
    name: Record<string, string>;
    type: 'text' | 'number' | 'boolean' | 'date' | 'datetime';
  }[];
  /** One list of cells per row, in the order of `columns`. */
  rows: (string | number | boolean | null)[][];
  /** Whether the outside system answered more rows than these. */
  truncated: boolean;
  /** When the outside system answered them (ISO, UTC); null while there are none. */
  fetchedAt: string | null;
  /** A `VALIDATION` refusal keeps its `issues` (for example `dataSource` `upstream_status`). */
  error: BlockDataError | null;
  /** Asks the server again; it decides from its cache. */
  refetch(): void;
}

/** The state of a data source the user is not given, or of a runtime without data sources. */
export const DATA_SOURCE_UNAVAILABLE: DataSourceRowsState = Object.freeze({
  status: 'error',
  columns: [],
  rows: [],
  truncated: false,
  fetchedAt: null,
  error: Object.freeze({
    code: 'NOT_FOUND',
    reason: 'data_source_unavailable',
    message: 'The data source is not available',
  }),
  refetch() {},
});

/** The open page as a block sees it. */
export interface PageScope {
  pageId: string;
  /** User, time, page parameters and variables: what operands and expressions read. */
  scope: Scope;
  /** The record types and fields the user sees (from the resolved configuration). */
  recordTypes: readonly ResolvedRecordType[];
  setVariable(name: string, value: ScopeValue): void;
}

/** Opens records at the page of the user's app that shows their type. */
export interface RecordOpener {
  /** The address of the record's page; null when no page the user can open shows the type. */
  hrefOf(typeId: string, id: string): string | null;
  /** Opens it over what is open, which stays; does nothing when `hrefOf` is null. */
  open(typeId: string, id: string): void;
}

/** The way from a record to the page that says who can see it. */
export interface RecordAccess {
  open(typeId: string, recordId: string): void;
}

/**
 * What the runtime provides. The `use*` members are React hooks and follow the hook rules; the
 * block-facing hooks of this module call them and add nothing.
 */
export interface BlockRuntime {
  /** The tenant's feature keys; a block whose feature is not among them renders nothing. */
  features: readonly string[];
  /**
   * The views of the user's configuration (`ResolvedConfig.views`); absent when the runtime has
   * none. A query with a `viewId` reads only a view listed here.
   */
  views?: readonly ResolvedView[];
  /** The record types and fields the user sees, on an open page or not. */
  recordTypes?: readonly ResolvedRecordType[];
  /**
   * The data sources of the user's configuration (`ResolvedConfig.dataSources`) and their rows;
   * absent without the feature `datasources.core` or its client.
   */
  dataSources?: {
    list: readonly ResolvedDataSource[];
    /** A data source not in `list` gives `DATA_SOURCE_UNAVAILABLE` and no call. */
    useRows(
      dataSourceId: string,
      params: Readonly<Record<string, string | number | boolean | null>>,
    ): DataSourceRowsState;
  };
  /** A query with a `viewId` is expanded to the view's `records.list` query first. */
  useRecords(query: RecordsQuery | ViewRecordsQuery): RecordsState;
  useRecord(typeId: string, id: string | null): RecordState;
  /** A query with a `viewId` is expanded to the view's `records.totals` query first. */
  useTotals(query: TotalsQuery | ViewTotalsQuery): TotalsState;
  useLabels(typeId: string, ids: readonly string[]): LabelsState;
  useAction(): ActionRunner;
  usePageScope(): PageScope;
  /** Opens a record at the page that shows it, on an open page or not. */
  useRecordOpener?(): RecordOpener;
  /**
   * Opens an address of the app (`/settings/navigation`) without loading the app again, on an open
   * page or not; absent where the browser follows the link.
   */
  useAddressOpener?(): (href: string) => void;
  /**
   * Shows who can see a record, at the app's own page; absent for whom the app does not offer it,
   * and a block then draws no sign of it.
   */
  recordAccess?: RecordAccess;
  /** CSV import and export; absent when the tenant does not have the feature `records.csv`. */
  csv?: CsvTransfer;
  /** The chat's question runner; absent when the tenant does not have the feature `ai.chat`. */
  useAsk?(): AskRunner;
  /**
   * The tenant's money context and, on request, the day's rates; absent when the runtime's client
   * cannot call `money.context`.
   */
  useMoney?(opts?: { rates?: boolean }): MoneyState;
  /** Whether the tenant has the feature `money.currencies`; absent: no. */
  hasMoneyRates?: boolean;
  /** Members by name (mentions, the `user` field, pickers). */
  people?: PeopleLookup;
  /** The units of the workspace (the `orgUnit` field); absent without the feature `org.units`. */
  orgUnits?: UnitsLookup;
  /** Comments and activity of a record; absent without the feature `records.comments`. */
  timeline?: TimelineAccess;
  /**
   * Who changed which field of a record and when; absent without the feature `records.history` or
   * its client. A null id reads nothing.
   */
  useRecordHistory?(typeId: string, id: string | null): HistoryState;
  /** Print templates and files; absent without the feature `print.templates` or its client. */
  print?: PrintRuntime;
  /** Invoices and their payments; absent without the feature `invoicing.core` or its client. */
  invoicing?: InvoicingRuntime;
  /**
   * The user's made files; there with the feature `print.templates` or `reports.export` and a
   * client that can read them. `print` has the same two members.
   */
  outputs?: OutputsRuntime;
  /** Previews of e-mail templates; absent without the feature `print.emails` or its client. */
  emails?: EmailTemplatesRuntime;
  /** The files of a record; absent without the feature `files.attachments` or its client. */
  recordFiles?: RecordFilesAccess;
  /** Exports of a report page; absent without the feature `reports.export` or its client. */
  reports?: ReportsRuntime;
  /**
   * The published formula plans and the computed values of `read` fields; absent when the client
   * has no `formulas.plans` or `records.computed`. Not gated on the feature `records.formulas`
   * (a tenant without it gets empty plans).
   */
  formulas?: {
    /** The plans of the type, loaded once per configuration version; null when it has none. */
    usePlans(typeId: string): TypePlans | null;
    /** The computed values of the records `ids`; refetched while one is `stale`. */
    useComputed(typeId: string, ids: readonly string[]): ComputedState;
  };
  /** The inbox (`useInbox`); absent without the feature `inbox.core` or its client. */
  inbox?: InboxAccess;
  /** The meetings (`useMeetings`); absent without the feature `schedule.core` or its client. */
  meetings?: MeetingsAccess;
  /**
   * True only in the builder's preview seen as oneself, never while it shows the app as roles: a
   * block may then name what a builder must repair. It is a hint for what to draw, not a right.
   */
  building?: true;
  /**
   * The data, operations and settings that modules name (`useModuleRows`, `useModuleRow`,
   * `useOperation`, `useModuleSettings`); absent when the runtime's client has no `call`. It is
   * there, or not, for as long as the runtime lives: what a person may not use is `null` in it.
   */
  modules?: ModulesAccess;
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

/**
 * Records of one type, page by page; with a `viewId`, the records of that view (its type, filter
 * and sort, with the block's own filter joined by `and`). A view not in the user's configuration
 * gives the error `NOT_FOUND` (reason `view_unavailable`) and no call.
 */
export function useRecords(query: RecordsQuery | ViewRecordsQuery): RecordsState {
  return useBlockRuntime('useRecords').useRecords(query);
}
/** One record; `id` null reads nothing. */
export function useRecord(typeId: string, id: string | null): RecordState {
  return useBlockRuntime('useRecord').useRecord(typeId, id);
}
/**
 * Totals computed on the server; with a `viewId`, the totals of that view (its type, filter,
 * grouping and measures, with the block's own filter joined by `and`).
 */
export function useTotals(query: TotalsQuery | ViewTotalsQuery): TotalsState {
  return useBlockRuntime('useTotals').useTotals(query);
}
/** A view of the user's configuration by its id; null when the runtime has no such view. */
export function useView(viewId: string): ResolvedView | null {
  const views = useBlockRuntime('useView').views;
  return views?.find((v) => v.id === viewId) ?? null;
}
const NO_RECORD_TYPES: readonly ResolvedRecordType[] = Object.freeze([]);
/**
 * The record types and fields the user sees, for a block that may stand outside an open page
 * (`usePageScope` throws there); none when the runtime has none.
 */
export function useRecordTypes(): readonly ResolvedRecordType[] {
  return useBlockRuntime('useRecordTypes').recordTypes ?? NO_RECORD_TYPES;
}
/** Opens a record at the page that shows its type; `null` when the runtime opens none. */
export function useRecordOpener(): RecordOpener | null {
  const runtime = useBlockRuntime('useRecordOpener');
  return runtime.useRecordOpener ? runtime.useRecordOpener() : null;
}
/** Opens an address of the app, for a link of a block; `null` when the browser follows it. */
export function useAddressOpener(): ((href: string) => void) | null {
  const runtime = useBlockRuntime('useAddressOpener');
  return runtime.useAddressOpener ? runtime.useAddressOpener() : null;
}
/** A data source of the user's configuration by its id; null when the runtime has none. */
export function useDataSource(dataSourceId: string): ResolvedDataSource | null {
  const dataSources = useBlockRuntime('useDataSource').dataSources;
  return dataSources?.list.find((d) => d.id === dataSourceId) ?? null;
}
/**
 * The rows of a data source for the values `params`; `DATA_SOURCE_UNAVAILABLE` when the runtime
 * offers no data sources. A block that calls it names the feature `datasources.core`: the runtime
 * member goes only with that feature, and the block boundary then unmounts the block.
 */
export function useDataSourceRows(
  dataSourceId: string,
  params: Readonly<Record<string, string | number | boolean | null>>,
): DataSourceRowsState {
  const dataSources = useBlockRuntime('useDataSourceRows').dataSources;
  return dataSources ? dataSources.useRows(dataSourceId, params) : DATA_SOURCE_UNAVAILABLE;
}
/** The labels of records of one type (reference fields). */
export function useLabels(typeId: string, ids: readonly string[]): LabelsState {
  return useBlockRuntime('useLabels').useLabels(typeId, ids);
}
/** Runs actions and record changes. */
export function useAction(): ActionRunner {
  return useBlockRuntime('useAction').useAction();
}
/** Shows who can see a record; `null` for whom the app does not offer it. */
export function useRecordAccess(): RecordAccess | null {
  return useBlockRuntime('useRecordAccess').recordAccess ?? null;
}
/** CSV import and export; `null` when the tenant does not have `records.csv`. */
export function useCsv(): CsvTransfer | null {
  return useBlockRuntime('useCsv').csv ?? null;
}
/** Asks a question about the user's records; `null` when the tenant does not have `ai.chat`. */
export function useAsk(): AskRunner | null {
  const runtime = useBlockRuntime('useAsk');
  return runtime.useAsk ? runtime.useAsk() : null;
}
const NO_MONEY: MoneyState = Object.freeze({
  status: 'ready',
  context: null,
  rates: null,
}) as MoneyState;
/**
 * The money context (entities, base currency, usable currencies) and, with `rates: true`, the
 * day's rates. Without the runtime's `useMoney`: ready, with no context and no rates. Nothing is
 * asked of the server until a block calls it.
 */
export function useMoney(opts?: { rates?: boolean }): MoneyState {
  const runtime = useBlockRuntime('useMoney');
  return runtime.useMoney ? runtime.useMoney(opts) : NO_MONEY;
}
/**
 * Whether the workspace has exchange rates (the feature `money.currencies`). It asks nothing of
 * the server, so a block can decide with it before it calls `useMoney`, which always does.
 */
export function hasMoneyRates(): boolean {
  return useBlockRuntime('hasMoneyRates').hasMoneyRates === true;
}
/** Print templates and files; `null` when the runtime offers no printing. */
export function usePrint(): BlockRuntime['print'] | null {
  return useBlockRuntime('usePrint').print ?? null;
}
/** Invoices and their payments; `null` when the runtime offers none. */
export function useInvoicing(): InvoicingRuntime | null {
  return useBlockRuntime('useInvoicing').invoicing ?? null;
}
/** The user's made files (state and download); `null` when the runtime offers none. */
export function useOutputs(): OutputsRuntime | null {
  return useBlockRuntime('useOutputs').outputs ?? null;
}
/** Previews of e-mail templates; `null` when the runtime offers none. */
export function useEmailTemplates(): EmailTemplatesRuntime | null {
  return useBlockRuntime('useEmailTemplates').emails ?? null;
}
/** The files of a record; `null` when the runtime offers none. */
export function useRecordFiles(): RecordFilesAccess | null {
  return useBlockRuntime('useRecordFiles').recordFiles ?? null;
}
/**
 * Exports the open page as PDF or spreadsheet; `null` when the runtime offers no exports. The
 * page's id and its variables come from `usePageScope()`, so a block sends only the format.
 */
export function useReports(): {
  exportPage(input: { format: 'pdf' | 'xlsx' }): Promise<{ outputId: string }>;
} | null {
  const runtime = useBlockRuntime('useReports');
  const reports = runtime.reports;
  // `reports` never changes within one runtime, so the page hook is called on every render or on none.
  const page = reports ? runtime.usePageScope() : null;
  const pageId = page?.pageId;
  const sourceVars = page?.scope.vars;
  return useMemo(() => {
    if (!reports || pageId === undefined) return null;
    const vars: Record<string, ReportVarValue> = {};
    for (const [name, value] of Object.entries(sourceVars ?? {})) {
      if (
        value === null ||
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      ) {
        vars[name] = value;
      }
    }
    return { exportPage: ({ format }) => reports.exportPage({ pageId, vars, format }) };
  }, [reports, pageId, sourceVars]);
}

const NO_COMPUTED: ComputedState = Object.freeze({
  values: Object.freeze({}),
  loading: false,
  error: null,
}) as ComputedState;

/** The published plans of a record type; null when the runtime has none or the type has none. */
export function useFormulaPlans(typeId: string): TypePlans | null {
  const formulas = useBlockRuntime('useFormulaPlans').formulas;
  return formulas ? formulas.usePlans(typeId) : null;
}
/**
 * The values of the `read` and `job` fields of records `ids`, with their `partial` and `stale`
 * states; empty and not loading when the runtime has no formulas.
 */
export function useComputed(typeId: string, ids: readonly string[]): ComputedState {
  const formulas = useBlockRuntime('useComputed').formulas;
  return formulas ? formulas.useComputed(typeId, ids) : NO_COMPUTED;
}
const NO_PEOPLE: PeopleState = Object.freeze({
  status: 'success',
  people: [],
}) as PeopleState;
const NO_NAMES: Record<string, string> = Object.freeze({}) as Record<string, string>;

/** Members whose name matches `query`; empty when the runtime has no people lookup. */
export function usePeople(query: string): PeopleState {
  const runtime = useBlockRuntime('usePeople');
  return runtime.people ? runtime.people.usePeople(query) : NO_PEOPLE;
}
/** The names of members by user id; empty when the runtime has no people lookup. */
export function usePeopleNames(ids: readonly string[]): Record<string, string> {
  const runtime = useBlockRuntime('usePeopleNames');
  return runtime.people ? runtime.people.useNames(ids) : NO_NAMES;
}
/**
 * `usePeopleNames` with a status, for a block that says something in place of a missing name: while
 * it is `pending` the name may still come. `success` at once when the runtime cannot tell.
 */
export function usePeopleNamesState(ids: readonly string[]): PeopleNamesState {
  const people = useBlockRuntime('usePeopleNamesState').people;
  if (people?.useNamesState) return people.useNamesState(ids);
  return { status: 'success', names: people ? people.useNames(ids) : NO_NAMES };
}
/** Whether the runtime can look people up (the picker of the `user` field needs it). */
export function hasPeople(): boolean {
  return useBlockRuntime('hasPeople').people !== undefined;
}
const NO_UNITS: UnitsState = Object.freeze({
  status: 'success',
  units: [],
  refetch: () => {},
}) as UnitsState;

/**
 * The units of the workspace in tree order; empty when the runtime has no unit lookup. The lookup
 * comes and goes with the feature `org.units` while blocks stay on screen, and a component must
 * call the same hooks on every render. So one that was drawn with the lookup keeps calling it and
 * gets no units once it is gone; one that was drawn without it gets units only when it is drawn
 * anew: let the parent ask `hasUnits()` and draw a component of its own for each case.
 */
export function useUnits(): UnitsState {
  const lookup = useBlockRuntime('useUnits').orgUnits;
  const [first] = useState(lookup);
  const called = first && (lookup ?? first);
  const state = called ? called.useUnits() : NO_UNITS;
  return lookup ? state : NO_UNITS;
}
/** Whether the runtime can look units up (the `orgUnit` field needs it). */
export function hasUnits(): boolean {
  return useBlockRuntime('hasUnits').orgUnits !== undefined;
}
/** What `useTimeline` gives: the loaded timeline, the writes, and whether the runtime has one. */
export type TimelineHook = TimelineState & {
  post(input: TimelinePost): Promise<TimelineEntry>;
  edit(id: string, body: string): Promise<TimelineEntry>;
  remove(id: string): Promise<void>;
  /** False when the runtime has no timeline (the feature `records.comments` is off). */
  available: boolean;
};

/** The refusal of a write without a timeline: a `BlockDataError` of code `NOT_FOUND`. */
function noTimeline(): Promise<never> {
  const error = Object.assign(new Error('The timeline is not available'), {
    code: 'NOT_FOUND',
  }) as Error & BlockDataError;
  return Promise.reject(error);
}
const NO_TIMELINE: TimelineHook = Object.freeze({
  status: 'success',
  entries: [],
  error: null,
  hasMore: false,
  loadMore: () => {},
  refetch: () => {},
  post: noTimeline,
  edit: noTimeline,
  remove: noTimeline,
  available: false,
}) as TimelineHook;

/**
 * A record's comments and activity, newest first, and the writes on them; `recordId` null reads
 * nothing. Without the runtime's timeline: no entries, `available: false`, and writes that
 * reject with `NOT_FOUND`.
 */
export function useTimeline(
  typeId: string,
  recordId: string | null,
  options?: TimelineOptions,
): TimelineState & {
  post(input: TimelinePost): Promise<TimelineEntry>;
  edit(id: string, body: string): Promise<TimelineEntry>;
  remove(id: string): Promise<void>;
  available: boolean;
} {
  const timeline = useBlockRuntime('useTimeline').timeline;
  if (!timeline) return NO_TIMELINE;
  const state = timeline.useTimeline(typeId, recordId, options);
  return {
    ...state,
    post: timeline.post,
    edit: timeline.edit,
    remove: timeline.remove,
    available: true,
  };
}
/**
 * Who changed which field of a record and when, newest first, page by page; a null `id` reads
 * nothing. `null` when the runtime offers no history (the tenant does not have `records.history`).
 * The tenant may gain or lose that key while a block is on screen, and the hooks behind the member
 * come and go with it: a block whose own feature is another key calls this in a component of its
 * own, with `useBlockRuntime().useRecordHistory !== undefined` in its `key`.
 */
export function useRecordHistory(typeId: string, id: string | null): HistoryState | null {
  const runtime = useBlockRuntime('useRecordHistory');
  // The member never changes within one runtime, so its hooks run on every render or on none.
  return runtime.useRecordHistory ? runtime.useRecordHistory(typeId, id) : null;
}
/** Page parameters, variables, user and the visible record types. */
export function usePageScope(): PageScope {
  return useBlockRuntime('usePageScope').usePageScope();
}
