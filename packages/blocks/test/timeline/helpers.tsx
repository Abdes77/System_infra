// A page runtime for the timeline block's tests: one record type with a field of each kind the
// tests change, a timeline and a history served from memory page by page (`loadMore` and `refetch`
// recorded, their state set by the test), and a people lookup that records what it is asked.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { useState } from 'react';
import { vi } from 'vitest';
import type {
  BlockDataError,
  BlockRuntime,
  HistoryEntry,
  MoneyState,
  PageScope,
  Person,
  RecordsQuery,
  TimelineAccess,
  TimelineEntry,
} from '../../src';
import type { CommentEntry } from '../../src/blocks/timeline/entries.ts';

export const DEAL = '0190a2c4-0000-7000-8000-0000000000d1';
export const RECORD = '0190a2c4-0000-7000-8000-0000000000d2';
export const OTHER = '0190a2c4-0000-7000-8000-0000000000d3';
export const COMPANY = '0190a2c4-0000-7000-8000-0000000000d4';
export const ACME = '0190a2c4-0000-7000-8000-0000000000d5';
export const STATUS = '0190a2c4-0000-7000-8000-000000000d11';
export const VALUE = '0190a2c4-0000-7000-8000-000000000d12';
export const CUSTOMER = '0190a2c4-0000-7000-8000-000000000d13';
export const NOTES = '0190a2c4-0000-7000-8000-000000000d14';
export const FUTURE = '0190a2c4-0000-7000-8000-000000000d15';
/** A field this user may not see: no type of these tests has it. */
export const HIDDEN = '0190a2c4-0000-7000-8000-000000000d19';

export const SARA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const BEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const GONE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
/** A member who has no name. */
export const NAMELESS = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

export const fieldOf = (
  id: string,
  key: string,
  type: string,
  name: string,
  extra: object = {},
): ResolvedField =>
  ({
    id,
    key,
    typeId: DEAL,
    type,
    name: { en: name },
    order: 1,
    readonly: false,
    ...extra,
  }) as unknown as ResolvedField;

export function dealType(more: ResolvedField[] = []): ResolvedRecordType {
  return {
    id: DEAL,
    key: 'x_deal',
    name: { en: 'Deal' },
    pluralName: { en: 'Deals' },
    storage: 'json',
    fields: [
      fieldOf(STATUS, 'x_status', 'choice', 'Status', {
        options: [
          { id: 'new', label: { en: 'New' } },
          { id: 'won', label: { en: 'Won' } },
        ],
      }),
      fieldOf(VALUE, 'x_value', 'money', 'Value'),
      fieldOf(CUSTOMER, 'x_customer', 'reference', 'Customer', { targetTypeId: COMPANY }),
      fieldOf(NOTES, 'x_notes', 'longText', 'Notes'),
      ...more,
    ],
    access: {
      read: { allow: true },
      create: { allow: true },
      update: { allow: true },
      delete: { allow: true },
    },
  } as unknown as ResolvedRecordType;
}

const START = Date.parse('2026-12-15T10:12:00.000Z');
/** The time `minutes` before 15 December 2026, 10:12 UTC. */
export const ago = (minutes: number) => new Date(START - minutes * 60_000).toISOString();

export const comment = (
  id: string,
  minutes: number,
  over: Partial<CommentEntry> = {},
): CommentEntry => ({
  k: 'comment',
  id,
  at: ago(minutes),
  author: { id: SARA, name: 'Sara K.' },
  body: `Comment ${id}`,
  mentions: [],
  parentId: null,
  editedAt: null,
  deleted: false,
  mine: false,
  ...over,
});

export const event = (id: string, minutes: number, text: string): TimelineEntry => ({
  k: 'event',
  id,
  at: ago(minutes),
  kind: 'test.happened',
  actor: null,
  text,
});

/** A version that set the status to Won, by Sara. */
export const change = (
  version: number,
  minutes: number,
  over: Partial<HistoryEntry> = {},
): HistoryEntry => ({
  version,
  at: ago(minutes),
  action: 'update',
  actor: { userId: SARA, staff: false, system: false },
  changes: { [STATUS]: ['new', 'won'] },
  ...over,
});

export const refusal = (code: string): BlockDataError => ({ code, message: `refused: ${code}` });

/** One feed as the test sets it; `page` entries are loaded at first and by each `loadMore`. */
export interface FakeFeed<E> {
  entries: E[];
  page: number;
  loading: boolean;
  error: BlockDataError | null;
  loadMore: ReturnType<typeof vi.fn<() => void>>;
  refetch: ReturnType<typeof vi.fn<() => void>>;
}
const feed = <E,>(entries: E[], page: number): FakeFeed<E> => ({
  entries,
  page,
  loading: false,
  error: null,
  loadMore: vi.fn<() => void>(),
  refetch: vi.fn<() => void>(),
});

function useFeed<E>(f: FakeFeed<E>) {
  const [pages, setPages] = useState(1);
  const entries = f.loading ? [] : f.entries.slice(0, pages * f.page);
  const hasMore = !f.loading && entries.length < f.entries.length;
  return {
    entries,
    hasMore,
    loadMore: () => {
      f.loadMore();
      if (hasMore) setPages(pages + 1);
    },
    refetch: () => f.refetch(),
  };
}

/** The records of one related source as the test sets them, `page` more by each `loadMore`. */
export interface FakeRecords extends FakeFeed<RecordRow> {}
export const recordsFeed = (rows: RecordRow[], page = 25): FakeRecords => feed(rows, page);

export interface TimelineRuntime {
  /** The related records by the reference field the query filters on. */
  records: Record<string, FakeRecords>;
  /** Every query `useRecords` was asked, one entry per call. */
  askedRecords: RecordsQuery[];
  /** The runtime as it is now: a member switched off is absent. */
  runtime(options?: { history?: boolean }): BlockRuntime;
  comments: FakeFeed<TimelineEntry>;
  history: FakeFeed<HistoryEntry>;
  /** What `useTimeline` was asked: type, record and limit of every render. */
  asked: [string, string | null, number | undefined][];
  askedHistory: [string, string | null][];
  /** The ids of every names lookup of the block (not those of a `user` field). */
  askedNames: (readonly string[])[];
  /** What `useTimeline` posts with; a test makes it refuse, wait or call a client. */
  post: ReturnType<typeof vi.fn<TimelineAccess['post']>>;
  /** What `useTimeline` edits and removes with; they change nothing unless a test makes them. */
  edit: ReturnType<typeof vi.fn<TimelineAccess['edit']>>;
  remove: ReturnType<typeof vi.fn<TimelineAccess['remove']>>;
  /** The members the lookup knows; a word of a name starting with the search finds them. */
  members: Person[];
  /** How the lookup stands. */
  lookup: 'pending' | 'success';
  scope: PageScope;
}

export function timelineRuntime(
  options: {
    comments?: TimelineEntry[];
    changes?: HistoryEntry[];
    /** Entries of a page of the timeline and of the history. */
    pages?: [number, number];
    types?: ResolvedRecordType[];
    records?: Record<string, FakeRecords>;
    page?: PageScope['scope']['page'];
    /** False: the runtime has no people lookup. */
    lookup?: false;
  } = {},
): TimelineRuntime {
  const unused = (): never => {
    throw new Error('not used by the timeline block');
  };
  const [ofComments, ofChanges] = options.pages ?? [25, 25];
  const out: TimelineRuntime = {
    comments: feed(options.comments ?? [], ofComments),
    history: feed(options.changes ?? [], ofChanges),
    records: options.records ?? {},
    askedRecords: [],
    asked: [],
    askedHistory: [],
    askedNames: [],
    post: vi.fn<TimelineAccess['post']>(async (input) => comment('posted', 0, input)),
    edit: vi.fn<TimelineAccess['edit']>(async (id, body) => comment(id, 0, { body, mine: true })),
    remove: vi.fn<TimelineAccess['remove']>(async () => {}),
    members: [
      { id: SARA, name: 'Sara K.' },
      { id: BEN, name: 'Ben Okafor' },
    ],
    lookup: 'success',
    scope: {
      pageId: '0190a2c4-0000-7000-8000-0000000000aa',
      scope: {
        user: { id: SARA },
        now: ago(0),
        page: options.page ?? { deal: RECORD },
        vars: {},
      },
      recordTypes: options.types ?? [dealType()],
      setVariable: unused,
    },
    runtime: ({ history = true } = {}) => ({
      features: ['core', 'records.comments', ...(history ? ['records.history'] : [])],
      useRecords: (query) => {
        const asked = query as RecordsQuery;
        out.askedRecords.push(asked);
        const first = asked.filter?.root;
        const eq = first?.op === 'and' ? first.args[0] : undefined;
        const field = eq?.op === 'eq' && 'field' in eq.left ? eq.left.field : '';
        const source = out.records[field] ?? recordsFeed([]);
        const state = useFeed(source);
        const { loading, error, entries } = source;
        const status = loading ? 'pending' : error ? 'error' : 'success';
        return { ...state, status, error, rows: error ? entries : state.entries };
      },
      useRecord: unused,
      useTotals: unused,
      useLabels: (_typeId, ids) => ({
        status: 'success',
        labels: Object.fromEntries(
          ids.flatMap((i) =>
            i === ACME ? [[i, 'Acme Ltd']] : i.startsWith('rec-') ? [[i, `Label ${i}`]] : [],
          ),
        ),
      }),
      useAction: unused,
      usePageScope: () => out.scope,
      ...(options.lookup === false
        ? {}
        : {
            people: {
              usePeople: (query) => {
                const q = query.toLowerCase();
                const found = out.members.filter((p) =>
                  p.name
                    .toLowerCase()
                    .split(/\s+/)
                    .some((w) => w.startsWith(q)),
                );
                return {
                  status: out.lookup,
                  people: q && out.lookup === 'success' ? found.slice(0, 10) : [],
                };
              },
              useNames: (ids) => {
                out.askedNames.push(ids);
                return Object.fromEntries(
                  // One member has no name yet; the lookup of people never finds them.
                  [...out.members, { id: NAMELESS, name: '' }].flatMap((p) =>
                    ids.includes(p.id) ? [[p.id, p.name]] : [],
                  ),
                );
              },
            },
          }),
      timeline: {
        useTimeline: (typeId, recordId, opts) => {
          out.asked.push([typeId, recordId, opts?.limit]);
          const state = useFeed(out.comments);
          const { loading, error, entries } = out.comments;
          const status = loading ? 'pending' : error ? 'error' : 'success';
          if (recordId === null) {
            return { ...state, status: 'success', entries: [], hasMore: false, error: null };
          }
          // With an error the entries stay, as they do in the runtime after most failures.
          return { ...state, status, error, entries: error ? entries : state.entries };
        },
        post: (input) => out.post(input),
        edit: (id, body) => out.edit(id, body),
        remove: (id) => out.remove(id),
      },
      ...(history
        ? {
            useRecordHistory: (typeId: string, id: string | null) => {
              out.askedHistory.push([typeId, id]);
              const state = useFeed(out.history);
              const { loading, error, entries } = out.history;
              if (id === null) {
                return { ...state, entries: [], hasMore: false, isLoading: false, error: null };
              }
              return {
                ...state,
                isLoading: loading,
                error,
                entries: error ? entries : state.entries,
              };
            },
          }
        : {}),
    }),
  };
  return out;
}

/** The same runtime in a workspace whose base currency is SEK, with a rate for EUR. */
export function withRates(runtime: BlockRuntime) {
  const useMoney = vi.fn(
    (): MoneyState => ({
      status: 'ready',
      context: {
        entities: [],
        defaultEntityId: RECORD,
        baseCurrency: 'SEK',
        currencies: ['SEK', 'EUR'],
      },
      rates: { base: 'SEK', day: '2026-12-15', rates: { EUR: { rate: '11', stale: false } } },
    }),
  );
  return {
    runtime: { ...runtime, hasMoneyRates: true, useMoney } satisfies BlockRuntime,
    useMoney,
  };
}
