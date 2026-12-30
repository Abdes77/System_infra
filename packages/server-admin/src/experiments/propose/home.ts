// What the AI proposes to test (track TAB4), as code sees it: a proposal is one question to the
// model about one subject and what became of it. `ProposalHome` is the one shape that choosing,
// asking and entering know; the platform fills it in store.ts and a tenant for its own things, and
// nobody else knows which database is behind it. The rules both homes share stand here too: the ways
// between the states, what a change may hold, what is read of a home, the clock, and that no database
// error gets out.
import { authDb, ForbiddenError, type SqlRunner, TenantNotFoundError } from '@erp/db';
import type { Json, Scope, TestVersion } from '@erp/experiments';
import {
  ExperimentError,
  isTestId,
  proposalHash,
  type Reader,
  type TestRow,
  testKind,
} from '@erp/server/experiments';
import type { Spent } from './money.ts';

/** A claim lasts so long from the `now` of `begin`; then the question counts as lost. */
export const PROPOSAL_LEASE_MS = 600_000;
export const DAY_MS = 86_400_000;
/** A written or waiting proposal nobody took up is expired after this. */
export const PROPOSAL_KEPT_MS = 30 * DAY_MS;

export type ProposalState =
  | 'due'
  | 'asking'
  | 'written'
  | 'refused'
  | 'too_few'
  | 'waits'
  | 'started'
  | 'declined';

/** As in a test; the `ref` of version b is null until the kind has made it. */
export type ProposalVersion = Omit<TestVersion, 'ref'> & { ref: string | null };

/** A stored proposal: the row of either home (migrations 4330 and 4331) in camel case. */
export interface Proposal {
  id: string;
  kind: string;
  subject: string;
  state: ProposalState;
  /** Of the new version; null without one, and when the same was proposed before. */
  sha256: string | null;
  /** Version a, in use when the question was asked, and version b. */
  versions: readonly ProposalVersion[] | null;
  /** The AI's own words. */
  reason: string | null;
  /** Why it was refused, or what it still needs. */
  codes: readonly string[];
  forecast: Json;
  amounts: Json;
  testId: string | null;
  /** The `rev` of the draft that staff were shown. */
  testRev: number | null;
  waitsSince: Date | null;
  model: string | null;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** While it is asked, and for good when the true cost is not known: the reserved dollar. */
  costMicroUsd: number;
  holder: string | null;
  leaseUntil: Date | null;
  askedAt: Date | null;
  decidedBy: string | null;
  /** A written proposal is not entered before it. */
  enterAfter: Date | null;
  /** 1 for a new row; every change adds 1. */
  rev: number;
  at: Date;
  updatedAt: Date;
}

export interface ProposalSubject {
  kind: string;
  subject: string;
}

/** A question its holder may ask now. */
export interface Held {
  proposal: Proposal;
  holder: string;
  /** The month its dollar was reserved in, `YYYY-MM` in UTC. */
  month: string;
}

/** What came of a question. */
export interface Saved {
  state: 'written' | 'refused';
  /** The new version; needed for `written`. */
  content?: Json;
  reason?: string | null;
  /** The version in use when the question was asked; needed with `content`. */
  inUse?: { ref: string; content: Json };
  codes: readonly string[];
  spent: Spent;
}

export interface Change {
  state?: ProposalState;
  codes?: readonly string[];
  forecast?: Json;
  amounts?: Json;
  versions?: readonly ProposalVersion[] | null;
  testId?: string | null;
  testRev?: number | null;
  /** In state `written` only. */
  enterAfter?: Date | null;
  /** With `state` only. */
  decidedBy?: string | null;
}

export type EndedTest = Pick<TestRow, 'id' | 'versions' | 'outcome'>;

export interface ProposalHome {
  scope: Scope;
  /** For the functions of a kind that read. */
  read: Reader;
  /** Writes a `due` row for each subject without an unanswered one; answers how many. */
  addDue(subjects: readonly ProposalSubject[], now: Date): Promise<number>;
  /**
   * Claims the `due` row of the subject and reserves the dollar, as one act. A tenant has no `due`
   * rows: there the row is written as `asking`, and then the dollar is reserved.
   */
  begin(
    subject: ProposalSubject,
    holder: string,
    now: Date,
  ): Promise<Held | 'taken' | 'amount_used' | 'off'>;
  /**
   * Settles the money and saves the answer, as one act; null and nothing written without a lease. In a
   * tenant these are two acts, the money first; of a tenant that is gone the money is settled and the
   * answer is null.
   */
  finish(held: Held, saved: Saved, now: Date): Promise<Proposal | null>;
  /** Closes questions whose lease ran out, answers how many; `due` rows older than a day go. */
  closeLost(now: Date): Promise<number>;
  /** Changes an answered proposal; null when `rev` is not the stored one. A tenant takes no `tx`. */
  move(
    id: string,
    rev: number,
    change: Change,
    now: Date,
    tx?: SqlRunner,
  ): Promise<Proposal | null>;
  /** Written proposals whose time to be entered has come, oldest first. */
  toEnter(now: Date, most: number): Promise<Proposal[]>;
  /** Every proposal of the subject, oldest first. */
  of(kind: string, subject: string): Promise<Proposal[]>;
  get(id: string): Promise<Proposal | null>;
  /** The oldest `due` row. */
  nextDue(): Promise<Proposal | null>;
  /** Deletes a row that is still `due`; whether it did. */
  dropDue(id: string): Promise<boolean>;
  /** How many rows were chosen on that UTC day (`YYYY-MM-DD`), of every kind and state. */
  chosenOn(day: string): Promise<number>;
  /** `returnedAt`: the end of the last test that went back. */
  testsOf(kind: string, subject: string): Promise<{ open: boolean; returnedAt: Date | null }>;
  /** The last ended tests of the subject, the newest end first. */
  endedTests(kind: string, subject: string, most: number): Promise<EndedTest[]>;
  /** Written and waiting proposals that nobody took up for 30 days, oldest first. */
  expired(now: Date, most: number): Promise<Proposal[]>;
  /** When the home last asked the model. */
  lastAsked(): Promise<Date | null>;
  /** The hashes of the version in use and of every version tested or proposed before. */
  versionsTried(kind: string, subject: string, inUse: Json): Promise<string[]>;
}

// ---------- the clock ----------

/**
 * The one clock of the proposals: the platform database's. The runner reads it and hands the
 * answer on as `now`. `conn`: a transaction that needs the time takes no second connection.
 */
export function proposalClock(conn: SqlRunner = authDb('admin')): Promise<Date> {
  return ownErrors(async () => {
    const [row] = await conn.query<{ now: Date }>('select clock_timestamp() as now');
    if (!row) throw new ExperimentError('database_failed');
    return row.now;
  });
}

// ---------- the row ----------

type ColumnType = 'uuid' | 'text' | 'text[]' | 'int' | 'bigint' | 'jsonb' | 'timestamptz';

const COLUMNS: Readonly<Record<keyof Proposal, readonly [name: string, type: ColumnType]>> = {
  id: ['id', 'uuid'],
  kind: ['kind', 'text'],
  subject: ['subject', 'text'],
  state: ['state', 'text'],
  sha256: ['sha256', 'text'],
  versions: ['versions', 'jsonb'],
  reason: ['reason', 'text'],
  codes: ['codes', 'text[]'],
  forecast: ['forecast', 'jsonb'],
  amounts: ['amounts', 'jsonb'],
  testId: ['test_id', 'uuid'],
  testRev: ['test_rev', 'int'],
  waitsSince: ['waits_since', 'timestamptz'],
  model: ['model', 'text'],
  requests: ['requests', 'int'],
  inputTokens: ['input_tokens', 'int'],
  outputTokens: ['output_tokens', 'int'],
  costMicroUsd: ['cost_micro_usd', 'bigint'],
  holder: ['holder', 'uuid'],
  leaseUntil: ['lease_until', 'timestamptz'],
  askedAt: ['asked_at', 'timestamptz'],
  decidedBy: ['decided_by', 'uuid'],
  enterAfter: ['enter_after', 'timestamptz'],
  rev: ['rev', 'int'],
  at: ['at', 'timestamptz'],
  updatedAt: ['updated_at', 'timestamptz'],
};
const FIELDS = Object.keys(COLUMNS) as (keyof Proposal)[];
const CHANGED_FIELDS = FIELDS.filter((field) => field !== 'rev');

/** The columns of a `select` or `returning` whose rows are a `Proposal`. */
export const PROPOSAL_COLUMNS: string = FIELDS.map((field) => {
  const [name, type] = COLUMNS[field];
  return `${name}${type === 'bigint' ? '::float8' : ''} as "${field}"`;
}).join(', ');

export type NewValues = Partial<Omit<Proposal, 'rev'>>;

/**
 * The fields of `values` for a `set`, which adds 1 to `rev`; the marks count on from `$<used + 1>`. A
 * field that is not in `values` is not in the answer, and null is SQL null, for a JSON column too.
 */
export function proposalSets(values: NewValues, used: number): { sets: string; params: unknown[] } {
  const fields = CHANGED_FIELDS.filter((field) => values[field] !== undefined);
  return {
    sets: [
      'rev = rev + 1',
      ...fields.map((field, i) => {
        const [name, type] = COLUMNS[field];
        // As text first; `$n::jsonb` stores the same on every connection (packages/db, JSON_TYPES).
        return `${name} = $${used + i + 1}::${type === 'jsonb' ? 'text::jsonb' : type}`;
      }),
    ].join(', '),
    params: fields.map((field) => {
      const value = values[field];
      if (value === null) return null;
      if (value instanceof Date) return value.toISOString();
      return COLUMNS[field][1] === 'jsonb' ? JSON.stringify(value) : value;
    }),
  };
}

// ---------- what may be written ----------

const refuse = (path: string, code: string): never => {
  throw new ExperimentError('invalid', { issues: [{ path, code }] });
};

/** Refuses a kind that is unknown or of the other home: its words must not be stored here. */
export function requireKindOf(scope: Scope, kind: string): void {
  if (testKind(kind)?.scope !== scope) throw new ExperimentError('wrong_home');
}

/** The ways of `move`. Out of `due` and `asking` lead `begin`, `finish` and `closeLost` alone. */
const WAYS: Readonly<Record<ProposalState, readonly ProposalState[]>> = {
  due: [],
  asking: [],
  written: ['refused', 'too_few', 'waits', 'started', 'declined'],
  too_few: ['waits', 'refused', 'declined'],
  waits: ['started', 'refused', 'declined'],
  refused: [],
  started: [],
  declined: [],
};

/** What `change` writes on `row`: refused `wrong_state` off the ways, `invalid` when it does not fit. */
export function changed(row: Proposal, change: Change, now: Date): NewValues {
  const { state, decidedBy, enterAfter, codes, forecast, amounts, versions, testId, testRev } =
    change;
  const others = { codes, forecast, amounts, versions, testId, testRev };
  const next = { ...others, updatedAt: now };
  const inWritten = (state ?? row.state) === 'written';
  if (state === undefined) {
    if (enterAfter && !inWritten) refuse('enterAfter', 'not_written');
    if (decidedBy !== undefined) refuse('decidedBy', 'without_state');
    return { ...next, enterAfter };
  }
  if (!WAYS[row.state].includes(state)) throw new ExperimentError('wrong_state');
  if (enterAfter) refuse('enterAfter', 'not_written');
  const has = (field: 'testId' | 'testRev'): boolean =>
    (change[field] === undefined ? row[field] : change[field]) !== null;
  if ((state === 'waits' || state === 'started') && !has('testId')) refuse('testId', 'required');
  if (state === 'waits' && !has('testRev')) refuse('testRev', 'required');
  return {
    ...next,
    state,
    decidedBy,
    enterAfter: null,
    waitsSince: state === 'waits' ? now : null,
  };
}

/** What `saved` writes on the row beside the money. */
export function answered(saved: Saved): NewValues {
  const { state, content, inUse, codes, reason = null } = saved;
  if (state !== 'written' && state !== 'refused') throw new ExperimentError('wrong_state');
  if (content === undefined) {
    if (state === 'written') refuse('content', 'required');
    return { state, codes, reason };
  }
  if (inUse === undefined) return refuse('inUse', 'required');
  const alive = { droppedAt: null, dropCode: null };
  return {
    state,
    codes,
    reason,
    // Null for a repeat: the unique index holds each version of a subject once.
    sha256: codes.includes('tried_before') ? null : proposalHash(content),
    versions: [
      { key: 'a', ref: inUse.ref, content: inUse.content, ...alive },
      { key: 'b', ref: null, content, ...alive },
    ],
  };
}

/**
 * Saves the answer with `save`, which writes what it is given on the row or changes nothing. When
 * the same version was proposed before, it is saved as refused with that code.
 */
export async function saveAnswer(
  saved: Saved,
  save: (set: NewValues) => Promise<Proposal | null>,
): Promise<Proposal | null> {
  const set = answered(saved);
  try {
    return await save(set);
  } catch (error) {
    if (!(error instanceof ExperimentError && error.code === 'tried_before')) throw error;
  }
  return save(answered({ ...saved, state: 'refused', codes: ['tried_before'] }));
}

// ---------- what is read ----------

export const ago = (now: Date, ms: number): string => new Date(now.getTime() - ms).toISOString();

/**
 * The rows of one of the home's own tables where `where` holds. The marks of `where` and `rest` (order
 * and limit) are those of `params`.
 */
export type ReadRows = <R extends Record<string, unknown>>(
  table: 'experiment_proposals' | 'experiments',
  columns: string,
  where: string,
  params: readonly unknown[],
  rest?: string,
) => Promise<R[]>;

/** The members of a home that only read, for the home whose rows `rows` finds. */
export function proposalReads(
  rows: ReadRows,
): Pick<
  ProposalHome,
  'toEnter' | 'of' | 'get' | 'testsOf' | 'endedTests' | 'expired' | 'lastAsked' | 'versionsTried'
> {
  const proposals = (where: string, params: readonly unknown[], rest?: string) =>
    ownErrors(() =>
      rows<Proposal & Record<string, unknown>>(
        'experiment_proposals',
        PROPOSAL_COLUMNS,
        where,
        params,
        rest,
      ),
    );
  return {
    toEnter: (now, most) =>
      proposals(
        `state = 'written' and (enter_after is null or enter_after <= $1::timestamptz)`,
        [now.toISOString(), most],
        'order by at, id limit $2::int',
      ),

    of: (kind, subject) =>
      proposals('kind = $1 and subject = $2', [kind, subject], 'order by at, id'),

    async get(id) {
      if (!isTestId(id)) return null;
      const [row] = await proposals('id = $1::uuid', [id]);
      return row ?? null;
    },

    testsOf: (kind, subject) =>
      ownErrors(async () => {
        const [row] = await rows<{ open: boolean; returnedAt: Date | null }>(
          'experiments',
          `coalesce(bool_or(state in ('running', 'waits', 'watching')), false) as open,
           max(ended_at) filter (where outcome = 'returned') as "returnedAt"`,
          'kind = $1 and subject = $2',
          [kind, subject],
        );
        return { open: row?.open ?? false, returnedAt: row?.returnedAt ?? null };
      }),

    endedTests: (kind, subject, most) =>
      ownErrors(() =>
        rows<EndedTest & Record<string, unknown>>(
          'experiments',
          'id::text as id, versions, outcome',
          `kind = $1 and subject = $2 and state = 'ended'`,
          [kind, subject, most],
          'order by ended_at desc, id desc limit $3::int',
        ),
      ),

    // Only a waiting proposal has `waits_since`: its days count from there.
    expired: (now, most) =>
      proposals(
        `state in ('written', 'waits') and coalesce(waits_since, at) <= $1::timestamptz`,
        [ago(now, PROPOSAL_KEPT_MS), most],
        'order by coalesce(waits_since, at), id limit $2::int',
      ),

    lastAsked: () =>
      ownErrors(async () => {
        const [row] = await rows<{ at: Date | null }>(
          'experiment_proposals',
          'max(asked_at) as at',
          `not (state = 'refused' and codes && array['amount_used', 'not_asked', 'unavailable'])`,
          [],
        );
        return row?.at ?? null;
      }),

    versionsTried: (kind, subject, inUse) =>
      ownErrors(async () => {
        const of = [kind, subject];
        const tests = await rows<{ versions: readonly TestVersion[] }>(
          'experiments',
          'versions',
          'kind = $1 and subject = $2',
          of,
        );
        const proposed = await rows<{ sha256: string }>(
          'experiment_proposals',
          'sha256',
          'kind = $1 and subject = $2 and sha256 is not null',
          of,
        );
        const tested = tests.flatMap((t) => t.versions).filter((v) => v.key !== 'a');
        return [
          ...new Set([
            proposalHash(inUse),
            ...tested.map((v) => proposalHash(v.content)),
            ...proposed.map((p) => p.sha256),
          ]),
        ];
      }),
  };
}

// ---------- errors ----------

const UNIQUE_CODES: Readonly<Record<string, string>> = {
  experiment_proposals_sha256_key: 'tried_before',
  experiment_proposals_unanswered_idx: 'subject_busy',
  experiment_proposals_test_idx: 'test_taken',
};

/**
 * Runs `work` and turns an error of the database into one of our own with a code: its detail holds
 * the row, and so the text of a version and the AI's reason. `invalid`: a value that a rule of the
 * table or a type refuses. Our own errors, and errors of code without a database, stay as they are;
 * so do the two of the tenant's database that hold at most an id.
 */
export async function ownErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ExperimentError) throw error;
    if (error instanceof TenantNotFoundError || error instanceof ForbiddenError) throw error;
    const { code, constraint_name: constraint } = (error ?? {}) as Record<string, unknown>;
    if (typeof code !== 'string') throw error;
    const rule = typeof constraint === 'string' ? constraint : null;
    const own = code === '23505' && rule !== null ? UNIQUE_CODES[rule] : undefined;
    throw new ExperimentError(own ?? (/^2[23]/.test(code) ? 'invalid' : 'database_failed'), {
      detail: { sqlstate: code, rule },
    });
  }
}

/** What `work` answers; null when it threw the code `gone`: the row is no longer what it was. */
export async function unlessGone<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await ownErrors(work);
  } catch (error) {
    if (error instanceof ExperimentError && error.code === 'gone') return null;
    throw error;
  }
}
