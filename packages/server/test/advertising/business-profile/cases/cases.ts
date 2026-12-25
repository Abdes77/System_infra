// The cases of the Business Profile (autobuild/steps/TADQ-common.md, section 3), written before the
// code they judge. No step that builds that code changes them. `[<id>]` in the title of a test
// means that the case ran there. This file says how a case is read, and imports `node:` modules only.
import { readFileSync } from 'node:fs';

export type CaseStep =
  | 'TADQS02'
  | 'TADQS03a'
  | 'TADQS03b'
  | 'TADQS05'
  | 'TADQS06'
  | 'TADQS08'
  | 'TADQS09';
export type Operation = 'list_accounts' | 'list_locations' | 'get_location';

/** An answer of Google, with the page of its documentation and the day that page was read. */
export interface RecordedAnswer {
  id: string;
  operation: Operation | 'error';
  page: string;
  read: string;
  /** False: `note` says what no page settles. */
  confirmed: boolean;
  note: string;
  status: number;
  body: unknown;
}

export interface ExpectedFacts {
  title: string;
  categories: string[];
  address: Record<'country' | 'region' | 'city' | 'postalCode' | 'street', string | null> | null;
  areas: string[];
  phone: string | null;
  website: string | null;
  hours: string[];
  services: { name: string; text: string | null }[];
  description: string | null;
  language: string | null;
}

interface CaseHead<S extends CaseStep> {
  id: string;
  step: S;
  title: string;
}

/** What `readLocation` makes of an answer. */
export interface ProfileCase extends CaseHead<'TADQS03a'> {
  /** The body, or the id of an answer; `bodyOf` gives the body of either. */
  answer: unknown;
  expect: { id: string; verified: boolean; closed: boolean; facts: ExpectedFacts } | 'refused';
}

export interface CandidateItem {
  id: string;
  title: string;
  city: string | null;
  verified: boolean;
}
/** `at` is the place in `accounts` (the first is 0) whose locations are listed; `token` its next page. */
export interface Cursor {
  accounts: string[];
  at: number;
  token: string | null;
  accountsToken: string | null;
  requests: number;
}
/** The columns of `tenant.ads_business_profiles` that matter. `facts`: `stored` is any valid facts. */
export interface ProfileRow {
  state: 'listing' | 'choose' | 'ready' | 'not_verified' | 'closed' | 'lost' | 'failed';
  location_id: string | null;
  candidates: { items: CandidateItem[]; cursor: Cursor | null } | null;
  more: boolean;
  listed_at: string | null;
  facts: 'stored' | null;
  read_at: string | null;
  next_read_at: string | null;
  asked_at: string | null;
  tried_at: string | null;
  missing_at: string | null;
  error_code: string | null;
}
/**
 * The row after the run. A column that is not here is one the case does not settle. `facts`:
 * `stored` are those of before, `read` those of the answer. A cursor that is `kept` is one with
 * which the list goes on; its members are the builder's. `next_read_at` may lie in a span.
 */
export type ExpectedRow = Partial<
  Omit<ProfileRow, 'candidates' | 'facts' | 'next_read_at'> & {
    candidates: { items: CandidateItem[]; cursor: 'kept' | null } | null;
    facts: 'stored' | 'read' | null;
    next_read_at: string | { from: string; to: string };
  }
>;
/**
 * What a call of `operation` gives: a recorded answer, a body, or a code of `callConnector` alone.
 * `sent`: whether a request reached Google.
 */
export type GivenAnswer = { operation: Operation } & (
  | { answer: string }
  | { status: number; body: unknown }
  | { code: string; sent: boolean; transient?: true }
);
/** The run goes on by itself (`again`), or a retry is queued with this payload. */
export type RunsAgain =
  | { by: 'again'; minutes: number; seconds?: number }
  | { by: 'retry'; minutes: number; payload: RetryPayload };
export interface RetryPayload {
  try: 1 | 2 | 3;
  of: string;
}
export interface RunExpectation {
  /** Requests to Google's two data hosts; the renewal of a token is none. */
  requests: number;
  /** Null: the run does not come back by itself. Left out: the table does not settle it. */
  again?: RunsAgain | null;
  row?: ExpectedRow;
  /** Nothing is written at all. */
  unchanged?: true;
  /** Of the row nothing but these columns changes (beside `version` and `updated_at`). */
  only?: (keyof ProfileRow)[];
}
/**
 * One run of the reading job (step TADQS05) or of the deleting job (TADQS06) at `now`, by the table
 * "States". The answers come in this order, and a request takes no time unless `takes_seconds` says so.
 */
export interface StateCase extends CaseHead<'TADQS05' | 'TADQS06'> {
  line: string;
  /** `connected_at` of the connection's sign-in in `tenant.integration_oauth`; null: there is none. */
  connected_at: string | null;
  /** The key `advertising.business_profile` is off. */
  key_off?: true;
  row: ProfileRow;
  /** The run is a retry. */
  payload?: RetryPayload;
  now: string;
  takes_seconds?: number;
  /**
   * `expect` holds when no continuation of a second is left: the test calls the handler again for
   * each, with the clock where it was, and `requests` counts them all. A run without one passes too.
   */
  through?: true;
  answers: GivenAnswer[];
  expect: RunExpectation;
  /** The run after that, on the row as it then is. */
  then?: {
    by: 'again' | 'schedule';
    now: string;
    answers: GivenAnswer[];
    expect: RunExpectation;
  };
}

interface AttackHead<S extends CaseStep> extends CaseHead<S> {
  /** The planner itself is needed: the case waits for track TADA. */
  needs?: 'tada';
}
/** A call of `callConnector` with a source, against a connector whose three operations are internal. */
export interface SourceAttack extends AttackHead<'TADQS02'> {
  given: { source: string; operation: Operation; input: Record<string, string> };
  expect: {
    ok: boolean;
    code?: string;
    requests: number;
    renewals?: number;
    call_records: number;
  };
}
/** A call of the connector: the answer is a recorded one, or `raw`, the bytes of a 200. */
export interface ConnectorAttack extends AttackHead<'TADQS03b'> {
  given:
    | { operation: Operation; input: Record<string, string>; answer?: string; raw?: string }
    | { act: 'connections.remove' };
  expect: {
    ok: boolean;
    code?: string;
    /** Requests to any of Google's hosts. */
    requests: number;
    output?: Record<string, unknown>;
    /** `detail` of the failed call; null: it has none. */
    detail?: { reason: string } | null;
    connection?: null;
  };
}
export interface GivenTenant {
  connected_at: string | null;
  key_off?: true;
  row: ProfileRow;
}
/** `run` is the tenant whose reading job runs; `act` is what happens to `tenant` instead of a run. */
export interface RunAttack extends AttackHead<'TADQS05' | 'TADQS06'> {
  given: {
    now: string;
    run?: 'A';
    through?: true;
    tenants: { A: GivenTenant; B?: GivenTenant };
    answers?: GivenAnswer[];
    /** Happens to tenant A while Google has not yet answered this request; `row` is then written. */
    meanwhile?: { while_request: number; does: string; row?: ProfileRow };
    act?: string;
    tenant?: 'A';
    then_runs?: 'lifecycle_hourly';
  };
  /** A row that is null does not exist; `unchanged` is byte for byte as before. */
  expect: {
    requests: number;
    tenants: Record<string, ExpectedRow | 'unchanged' | 'as_written_meanwhile' | null>;
  };
}
/** A call of a procedure. `not_callable`: there is no way to it, whatever code says so. */
export interface ProcedureAttack extends AttackHead<'TADQS08'> {
  given: {
    procedure: string;
    as: 'admin' | 'member' | 'api_key';
    connection?: string;
    input?: { locationId: string };
    tenant?: GivenTenant;
    /** What a connection before the row's one had listed. */
    earlier?: { by: 'connection'; listed: string[] };
  };
  expect: {
    refused: 'NOT_FOUND' | 'FORBIDDEN' | 'not_listed' | 'not_callable' | null;
    rows_changed: number;
    jobs_queued: number;
    row?: ExpectedRow;
  };
}
/** Texts of a profile as Google sends them; `service` is the description of a service. */
export interface TextAttack extends AttackHead<'TADQS09'> {
  given: {
    kind: string;
    texts?: Partial<Record<'title' | 'service' | 'description', string>>;
    [more: string]: unknown;
  };
  expect: Record<string, unknown>;
}
export type AttackCase = SourceAttack | ConnectorAttack | RunAttack | ProcedureAttack | TextAttack;
export type AnyCase = ProfileCase | AttackCase | StateCase;

const listOf = <T>(file: string, member: string): T[] =>
  JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))[member];

export const answers = listOf<RecordedAnswer>('./answers.json', 'answers');
export const profileCases = listOf<ProfileCase>('./profiles.json', 'cases');
export const attackCases = listOf<AttackCase>('./attacks.json', 'cases');
export const stateCases = listOf<StateCase>('./states.json', 'cases');

const all: readonly AnyCase[] = [...profileCases, ...attackCases, ...stateCases];

/** The case with this id; an unknown id throws. */
export function caseById(id: string): AnyCase {
  const found = all.find((c) => c.id === id);
  if (found === undefined) throw new Error(`There is no case "${id}"`);
  return found;
}

type CaseOf<S extends CaseStep, C extends AnyCase = AnyCase> = C extends AnyCase
  ? S extends C['step']
    ? C
    : never
  : never;

/** Every case of a step; a step without one throws. A case of the table "States" has a `line`. */
export function casesOf<S extends CaseStep>(step: S): CaseOf<S>[] {
  const found = all.filter((c) => c.step === step);
  if (found.length === 0) throw new Error(`There is no case for the step "${step}"`);
  return found as CaseOf<S>[];
}

/** The recorded answer with this id; an unknown id throws. */
export function answerById(id: string): RecordedAnswer {
  const found = answers.find((a) => a.id === id);
  if (found === undefined) throw new Error(`There is no answer "${id}"`);
  return found;
}

/** The body of a profile case, which holds it or names a recorded answer. */
export function bodyOf(profile: ProfileCase): unknown {
  return typeof profile.answer === 'string' ? answerById(profile.answer).body : profile.answer;
}
