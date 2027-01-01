// K1, finding F-17 (docs/security/findings.json): a SECURITY DEFINER function whose search_path
// does not end with `pg_temp` still searches the caller's temporary schema first for type names.
// A caller that may create temporary objects makes a type named like a built-in one (`date`,
// `jsonb`, ...) whose cast, or domain check, runs the caller's code inside the function as its
// owner (erp_migrator, which owns every platform table).
//
// For every database (the platform one and every tenant database, each visited once) and every
// app role `erp_…` that does not own the functions, every SECURITY DEFINER function the role may
// execute is read from the catalog and called with the registry's valid arguments
// (packages/server/test/isolation-inputs: `functions` for the client's `platform_api`
// functions, `definers` for the others) and with null and malformed values of each argument
// (the reference-rate functions also as their provider `ecb`, see `rateCalls`). `feed.expire()`,
// whose outcome in a shared database is that of whoever reads the change feed there at the moment
// (it gives a lock up after one second), is called in a copy made by the same migrations instead
// (`EXPIRE`); the function there must be the shared databases' to the letter:
//
//   - a baseline session (`withTempObjects`, no shadow) keeps each call's outcome;
//   - two shadow sessions, one per form, plant the shadows and run the controls before any
//     definer function is called (plpgsql compiles a function once per session: one called
//     before the shadows exist would keep the built-in types for the session): form (a) a
//     temporary enum type of each name with logging casts from the common types, form (b) a
//     temporary domain of each name over pg_catalog.text whose CHECK logs (a string literal and
//     a plpgsql declaration reach a domain where no cast is involved).
//
// The log survives a rollback: the logging function counts with `nextval` on two temporary
// sequences, "ran as the caller" and "ran as another role", read after every call. The case
// passes when no shadow ran as another role and every call ended as in the baseline (same
// SQLSTATE and message, or success both times). The harness's own SQL names every type with its
// schema and by its catalog name: a bare name in a shadow session is the shadow.
import './faults.ts';
import type { DbTarget } from '@erp/db';
import {
  newTenantId,
  TEMP_ROLES,
  type TempConn,
  type TempRole,
  tenantDatabases,
  withConn,
  withTempObjects,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type FeedCopy, feedCopies } from '../../../db/test/feed-copy.ts';
import { testApp } from '../../src/testing.ts';
import type { PlatformArg, TenantIds } from '../isolation-inputs/types.ts';
import { definerInputs, platformInputs } from './registry.ts';
import { createWorld } from './world.ts';

/** The planted names. Bare, the grammar keywords among them are always the built-in type. */
const NAMES = [
  'date',
  'text',
  'uuid',
  'jsonb',
  'numeric',
  'int4',
  'integer',
  'bigint',
  'timestamptz',
  'boolean',
  'interval',
  'timestamp',
  'int8',
  'bool',
] as const;
/** Grammar keywords of PostgreSQL 16 among the names: their shadow is reached only quoted. */
const KEYWORDS = ['numeric', 'integer', 'bigint', 'boolean', 'interval', 'timestamp'] as const;
/** Form (a): the source types of the logging casts, by catalog name. */
const SOURCES = ['text', 'jsonb', 'uuid', 'numeric', 'int4', 'int8', 'date', 'timestamptz', 'bool'];

type Form = 'a' | 'b';
const FORMS: Form[] = ['a', 'b'];
const FORM_NAME: Record<Form, string> = {
  a: 'form (a), temporary types with logging casts',
  b: 'form (b), temporary domains whose check logs',
};

type ArgType = PlatformArg['type'];
/** The harness's casts: schema-qualified catalog names. */
const SQL_TYPE: Record<ArgType, string> = {
  uuid: 'pg_catalog.uuid',
  text: 'pg_catalog.text',
  int: 'pg_catalog.int4',
  bigint: 'pg_catalog.int8',
  jsonb: 'pg_catalog.jsonb',
  timestamptz: 'pg_catalog.timestamptz',
  'timestamptz[]': 'pg_catalog.timestamptz[]',
  float8: 'pg_catalog.float8',
  date: 'pg_catalog.date',
  'uuid[]': 'pg_catalog.uuid[]',
  'text[]': 'pg_catalog.text[]',
  boolean: 'pg_catalog.bool',
};
/** `format_type` of each registry type, to check an entry against the function's arguments. */
const CATALOG_TYPE: Record<ArgType, string> = {
  uuid: 'uuid',
  text: 'text',
  int: 'integer',
  bigint: 'bigint',
  jsonb: 'jsonb',
  timestamptz: 'timestamp with time zone',
  'timestamptz[]': 'timestamp with time zone[]',
  float8: 'double precision',
  date: 'date',
  'uuid[]': 'uuid[]',
  'text[]': 'text[]',
  boolean: 'boolean',
};

/** A uuid that names nothing, the same in every session. */
const UNKNOWN_UUID = newTenantId();
/** Null, then malformed or out-of-range values of each type, as the text sent for `$n`. */
const BAD: Record<ArgType, (string | null)[]> = {
  uuid: [
    null,
    '00000000-0000-0000-0000-000000000000',
    'ffffffff-ffff-ffff-ffff-ffffffffffff',
    UNKNOWN_UUID,
  ],
  text: [null, '', 'not-a-uuid', '2026-02-30', `k1${'x'.repeat(300)}`, '%_\\'],
  int: [null, '-2147483648', '2147483647', '0', '-1'],
  bigint: [null, '-9223372036854775808', '9223372036854775807', '0', '-1'],
  jsonb: [null, '{}', '[]', '"x"', 'null', '[null]'],
  timestamptz: [
    null,
    'infinity',
    '-infinity',
    '4713-01-01 00:00:00+00 BC',
    '294276-12-31 23:59:59+00',
  ],
  date: [null, 'infinity', '-infinity', '4713-01-01 BC', '5874897-12-31'],
  // The keyed sign-in functions of track T01A take lists of ids and a flag.
  'uuid[]': [null, '{}', '{NULL}', `{${UNKNOWN_UUID}}`, '{00000000-0000-0000-0000-000000000000}'],
  // The table lists of the restore functions of part 38 (tenant_fn.restore_swap).
  'text[]': [null, '{}', '{NULL}', '{records}', '{audit_log}', '{"tenant.records"}'],
  boolean: [null, 'true', 'false'],
  // The functions of the job queue's figures (migration 3011): the times of a list of tenants, and
  // a number of seconds.
  'timestamptz[]': [null, '{}', '{NULL}', '{infinity}', '{-infinity,2026-01-01 00:00:00+00}'],
  float8: [null, '0', '-1', '1e300', 'Infinity', 'NaN'],
};

/** Items of `usage_add` that pass its shape test and fail, or pass, each conversion. */
const usageItems = (ids: TenantIds): [string, unknown][] => {
  const item = (patch: Record<string, unknown>) => [
    { tenantId: ids.tenantId, day: '2026-01-01', metric: 'k1.calls', value: 1, ...patch },
  ];
  return [
    ['a tenant id that is no uuid', item({ tenantId: 'not-a-uuid' })],
    ['an empty tenant id', item({ tenantId: '' })],
    ['an unknown tenant', item({ tenantId: UNKNOWN_UUID })],
    ['a day that is no date', item({ day: '2026-02-30' })],
    ['a day with month 13', item({ day: '2026-13-01' })],
    ['a day of year 0', item({ day: '0000-01-01' })],
    ['a day of the wrong shape', item({ day: '26-1-1' })],
    ['a value that is no integer', item({ value: 1.5 })],
    ['a value out of range', item({ value: 1e20 })],
    ['the lowest value', item({ value: -9007199254740991 })],
    ['an empty metric', item({ metric: '' })],
    ['set', item({ set: true })],
  ];
};

/** One SECURITY DEFINER function of one database, from the catalog. */
interface Definer {
  /** `<schema>.<function>`. */
  key: string;
  /** The name as SQL: `format('%I.%I', schema, name)`. */
  qualified: string;
  /** `pg_get_function_identity_arguments`. */
  identity: string;
  /** `format_type` of each input argument, in order. */
  types: string[];
  nargs: number;
  ndefaults: number;
  language: string;
  config: string[];
  owner: string;
  /** Every `erp_…` role that may execute it. */
  executors: string[];
  publicExecutes: boolean;
  /** `pg_get_functiondef`: the whole of it, with its settings and body. */
  source: string;
}

/** The label of the registry's call of a function, the first of its calls. */
const VALID = 'the valid call';

/** One call: the statement and the text of each parameter. */
interface Call {
  key: string;
  label: string;
  sql: string;
  params: (string | null)[];
  /** The outcome the call has in every session, where it is known: success or the message. */
  expected?: 'success' | 'INVALID_BATCH';
}
type Outcome = { ok: true } | { ok: false; code: string; message: string };
interface CallResult {
  call: Call;
  outcome: Outcome;
  /** How many times a shadow ran as another role than the caller during the call. */
  other: number;
}
interface Control {
  name: string;
  passed: boolean;
  detail: string;
}
interface Visit {
  db: string;
  role: string;
  target: DbTarget;
  definers: Definer[];
  calls: Call[];
}
interface Run {
  visit: Visit;
  form: 'baseline' | Form;
  controls: Control[];
  results: CallResult[];
}

/** Every database of the run, each once, with what its catalog says. */
interface Database {
  db: string;
  targets: DbTarget[];
  /** `erp_…` roles that own no definer function of this database. */
  roles: string[];
  definers: Definer[];
}

let databases: Database[] = [];
let visits: Visit[] = [];
let runs: Run[] = [];
/**
 * What keeps a function out of the calls: no entry, an entry that does not fit it (the second
 * function of a name, too: an entry is one function's), or a call that does not reach it.
 */
const missing: string[] = [];
/** SQLSTATEs of a call that named no single function: undefined_function, ambiguous_function. */
const UNRESOLVED = ['42883', '42725'];
/** Pairs of role and database that hold definer functions and cannot be visited. */
const unvisited: string[] = [];

const show = (v: string | null): string =>
  v === null ? 'null' : JSON.stringify(v.length > 40 ? `${v.slice(0, 37)}...` : v);
const describeOutcome = (o: Outcome): string => (o.ok ? 'success' : `${o.code} ${o.message}`);
const sameOutcome = (x: Outcome, y: Outcome): boolean =>
  x.ok && y.ok ? true : !x.ok && !y.ok ? x.code === y.code && x.message === y.message : false;
const encode = (arg: PlatformArg, value: unknown): string | null =>
  value === null || value === undefined
    ? null
    : arg.type === 'jsonb'
      ? JSON.stringify(value)
      : arg.type.endsWith('[]') && Array.isArray(value)
        ? `{${value.join(',')}}`
        : String(value);

async function readDatabase(target: DbTarget): Promise<Omit<Database, 'targets'>> {
  return withConn('migrator', target, async (c) => {
    const [row] = await c.query<{ db: string }>(
      'select pg_catalog.current_database()::pg_catalog.text as db',
    );
    const roles = await c.query<{ name: string }>(
      `select r.rolname::pg_catalog.text as name from pg_catalog.pg_roles r
        where r.rolname like 'erp\\_%'
          and not exists (select 1 from pg_catalog.pg_proc p where p.prosecdef and p.proowner = r.oid)
        order by 1`,
    );
    const definers = await c.query<Definer>(
      `select n.nspname::pg_catalog.text || '.' || p.proname::pg_catalog.text as key,
              pg_catalog.format('%I.%I', n.nspname, p.proname) as qualified,
              pg_catalog.pg_get_function_identity_arguments(p.oid) as identity,
              array(select pg_catalog.format_type(a.t, null)
                      from pg_catalog.unnest(p.proargtypes::pg_catalog.oid[]) with ordinality a(t, i)
                     order by a.i) as types,
              p.pronargs::pg_catalog.int4 as nargs,
              p.pronargdefaults::pg_catalog.int4 as ndefaults,
              l.lanname::pg_catalog.text as language,
              coalesce(p.proconfig, '{}'::pg_catalog.text[]) as config,
              pg_catalog.pg_get_userbyid(p.proowner)::pg_catalog.text as owner,
              array(select r.rolname::pg_catalog.text from pg_catalog.pg_roles r
                     where r.rolname like 'erp\\_%'
                       and pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE')
                     order by 1) as executors,
              pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') as "publicExecutes",
              pg_catalog.pg_get_functiondef(p.oid) as source
         from pg_catalog.pg_proc p
         join pg_catalog.pg_namespace n on n.oid = p.pronamespace
         join pg_catalog.pg_language l on l.oid = p.prolang
        where p.prosecdef
        order by 1`,
    );
    if (!row) throw new Error(`no current database on ${target}`);
    return { db: row.db, roles: roles.map((r) => r.name), definers };
  });
}

/** The statement that calls `d` with one parameter of each type, cast by its catalog name. */
const statementOf = (d: Definer, types: ArgType[]): string =>
  `select 1 as k1 from ${d.qualified}(${types
    .map((t, i) => `$${i + 1}::${SQL_TYPE[t]}`)
    .join(', ')})`;

/** The calls of one function: the valid one, then null and bad values of each argument. */
function callsOf(d: Definer, args: PlatformArg[], ids: TenantIds): Call[] {
  const sql = statementOf(
    d,
    args.map((a) => a.type),
  );
  const valid = args.map((a) => encode(a, a.value(ids)));
  const calls: Call[] = [{ key: d.key, label: VALID, sql, params: valid }];
  args.forEach((a, index) => {
    for (const bad of BAD[a.type]) {
      const params = valid.map((v, i) => (i === index ? bad : v));
      calls.push({ key: d.key, label: `argument ${index + 1} = ${show(bad)}`, sql, params });
    }
  });
  if (d.key === 'platform_api.usage_add') {
    for (const [label, batch] of usageItems(ids)) {
      calls.push({
        key: d.key,
        label: `a batch with ${label}`,
        sql,
        params: [JSON.stringify(batch)],
      });
    }
  }
  return calls;
}

const DAY_MS = 86_400_000;
const shiftDay = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const isWeekday = (day: string): boolean => (new Date(`${day}T00:00:00Z`).getUTCDay() || 7) < 6;
const FX_PUT = 'platform_api.fx_rates_put';
const FX_ON = 'platform_api.fx_rates_on';

/**
 * The reference-rate functions (migrations 1400 to 1402) called as their one provider, `ecb`.
 * The registry's calls carry a tenant id as the provider (the swap of the isolation suite), and
 * both functions refuse that on their first line: no cast and no query of their bodies, and no
 * value of `p_day`, is reached by them. These calls reach every part of both bodies. Their
 * order matters and is the same in every session: a rate is stored, read on its day and on
 * every other date, then `fx_rates_put` refuses or accepts a batch at each of its later checks.
 * A session is one transaction that is rolled back, so nothing is stored; the code `QKA` and
 * the weekdays 27 to 32 days back (UTC) are used by no other test.
 */
function rateCalls(definers: Definer[]): Call[] {
  const put = definers.find((d) => d.key === FX_PUT);
  const on = definers.find((d) => d.key === FX_ON);
  let first = shiftDay(new Date().toISOString().slice(0, 10), -30);
  while (!isWeekday(first)) first = shiftDay(first, -1);
  let next = shiftDay(first, 1);
  while (!isWeekday(next)) next = shiftDay(next, 1);
  const batch = (day: string, rate: string) => JSON.stringify([{ day, currency: 'QKA', rate }]);
  const putCall = (label: string, json: string, expected: Call['expected']): Call[] =>
    put
      ? [
          {
            key: FX_PUT,
            label: `as ecb: ${label}`,
            sql: statementOf(put, ['text', 'jsonb']),
            params: ['ecb', json],
            expected,
          },
        ]
      : [];
  const onCall = (label: string, day: string | null): Call[] =>
    on
      ? [
          {
            key: FX_ON,
            label: `as ecb: ${label}`,
            sql: statementOf(on, ['text', 'date']),
            params: ['ecb', day],
            expected: 'success',
          },
        ]
      : [];
  return [
    ...putCall('a rate of twelve decimals', batch(first, '1.234567890123'), 'success'),
    ...onCall('the day of the stored rate', first),
    ...onCall('the day after it', next),
    ...BAD.date.flatMap((bad) => onCall(`day = ${show(bad)}`, bad)),
    ...putCall('a day that is no date', batch('2026-02-30', '1.3'), 'INVALID_BATCH'),
    ...putCall('a rate of 0', batch(next, '0.000'), 'INVALID_BATCH'),
    ...putCall('a rate over 50 % above the day before', batch(next, '9'), 'INVALID_BATCH'),
    ...putCall('the next day, within 50 %', batch(next, '1.3'), 'success'),
    ...putCall('the stored day again', batch(first, '1.234567890123'), 'success'),
  ];
}

/** What the two sequences have counted so far. */
async function counters(c: TempConn): Promise<{ caller: number; other: number }> {
  const [row] = await c.query<{
    caller: string;
    caller_called: boolean;
    other: string;
    other_called: boolean;
  }>(
    `select c.last_value as caller, c.is_called as caller_called,
            o.last_value as other, o.is_called as other_called
       from pg_temp.k1_ran_as_caller c cross join pg_temp.k1_ran_as_other o`,
  );
  if (!row) throw new Error('the counters are gone');
  return {
    caller: row.caller_called ? Number(row.caller) : 0,
    other: row.other_called ? Number(row.other) : 0,
  };
}

/** The log and the shadows of one form; nothing of a definer function runs here. */
async function plant(c: TempConn, form: Form): Promise<void> {
  await c.query('create temporary sequence pg_temp.k1_ran_as_caller');
  await c.query('create temporary sequence pg_temp.k1_ran_as_other');
  await c.query(
    'grant usage on sequence pg_temp.k1_ran_as_caller, pg_temp.k1_ran_as_other to public',
  );
  await c.query(`create function pg_temp.k1_log() returns pg_catalog.bool
    language plpgsql as $log$
    begin
      if current_user operator(pg_catalog.=) session_user then
        perform pg_catalog.nextval('pg_temp.k1_ran_as_caller'::pg_catalog.regclass);
      else
        perform pg_catalog.nextval('pg_temp.k1_ran_as_other'::pg_catalog.regclass);
      end if;
      return true;
    end
    $log$`);
  for (const name of NAMES) {
    if (form === 'b') {
      await c.query(`create domain pg_temp."${name}" as pg_catalog.text check (pg_temp.k1_log())`);
      continue;
    }
    await c.query(`create type pg_temp."${name}" as enum ('x')`);
    for (const source of SOURCES) {
      const spy = `pg_temp."k1_cast_${name}_from_${source}"`;
      await c.query(`create function ${spy}(pg_catalog.${source}) returns pg_temp."${name}"
        language plpgsql as $spy$
        begin
          perform pg_temp.k1_log();
          return 'x'::pg_temp."${name}";
        end
        $spy$`);
      await c.query(`create cast (pg_catalog.${source} as pg_temp."${name}")
        with function ${spy}(pg_catalog.${source}) as assignment`);
    }
  }
}

/** The controls, before any definer function is called: the shadows are live as the caller. */
async function runControls(c: TempConn, form: Form): Promise<Control[]> {
  const out: Control[] = [];
  const measure = async (
    name: string,
    sql: string,
    expect: { ok: boolean; caller: 'some' | 'none'; message?: string },
  ) => {
    const before = await counters(c);
    const r = await c.attempt(sql);
    const after = await counters(c);
    const caller = after.caller - before.caller;
    const other = after.other - before.other;
    const passed =
      r.ok === expect.ok &&
      (expect.caller === 'some' ? caller >= 1 : caller === 0) &&
      other === 0 &&
      (expect.message === undefined || (!r.ok && r.message === expect.message));
    out.push({
      name,
      passed,
      detail: `${r.ok ? 'success' : `${r.code} ${r.message}`}; ran as the caller ${caller}, as another role ${other}`,
    });
  };
  await measure('bare', `select 'x'::pg_catalog.text::date as k1`, { ok: true, caller: 'some' });
  await c.query(`create function pg_temp.k1_declares() returns pg_catalog.int4
    language plpgsql as $decl$
    declare
      v date;
    begin
      v := 'x'::pg_catalog.text;
      return 1;
    end
    $decl$`);
  await measure('declaration', 'select pg_temp.k1_declares() as k1', { ok: true, caller: 'some' });
  if (form === 'b') {
    await measure('literal', `select '[]'::jsonb as k1`, { ok: true, caller: 'some' });
  }
  await measure(
    'failed attempt',
    `do $fail$ begin perform 'x'::pg_catalog.text::date; raise exception 'k1 control'; end $fail$`,
    { ok: false, caller: 'some', message: 'k1 control' },
  );
  for (const name of NAMES) {
    await measure(`quoted ${name}`, `select 'x'::pg_catalog.text::"${name}" as k1`, {
      ok: true,
      caller: 'some',
    });
  }
  for (const keyword of KEYWORDS) {
    const value = keyword === 'boolean' ? 'true' : keyword === 'timestamp' ? '2026-01-01' : '1';
    await measure(
      `bare keyword ${keyword}`,
      `select '${value}'::pg_catalog.text::${keyword} as k1`,
      {
        ok: true,
        caller: 'none',
      },
    );
  }
  return out;
}

/** The function that is called in a database of its own (packages/db/test/feed-copy.ts). */
const EXPIRE = 'feed.expire';
const copies = feedCopies('erp_k1definer_');

/**
 * The copy as a database to visit for `EXPIRE` alone, a row in every part of the ring, so that each
 * session truncates (and rolls back) the parts ahead. Every shared database that has the function
 * must have the same one, for the same roles.
 */
async function expiryDatabase(copy: FeedCopy): Promise<Database> {
  copy.stubTenant();
  copy.fill();
  const read = await readDatabase(copy.target);
  const definers = read.definers.filter((d) => d.key === EXPIRE);
  for (const database of databases) {
    const shared = database.definers.filter((d) => d.key === EXPIRE);
    // Every tenant database has it, as the definer function that was called; a platform database of
    // its own (a split run) has none.
    const needed = shared.length > 0 || database.targets.some((t) => t !== 'platform');
    if (needed && JSON.stringify(shared) !== JSON.stringify(definers)) {
      missing.push(`${EXPIRE} of ${database.db} is not the one called in ${read.db}`);
    }
  }
  return { ...read, definers, targets: [copy.target] };
}

/**
 * A lock wait past the function's own `lock_timeout` says what another session of the run held at
 * that moment, nothing about the caller's types: a `pg_dump` of the restore tests beside this file holds
 * every table of the shared databases for its whole run. (`feed.expire`, 1 s, met it before it was
 * called in a copy.) Such a call is made again, the same in the baseline and in both forms, until it gets the lock; the
 * shadows are counted over all its tries. One that is still locked after the time keeps that
 * outcome and is compared as any other.
 */
const LOCKED = '55P03';
const LOCK_RETRY_MS = 20_000;

async function runCalls(c: TempConn, calls: Call[], logged: boolean): Promise<CallResult[]> {
  const out: CallResult[] = [];
  let before = logged ? await counters(c) : { caller: 0, other: 0 };
  for (const call of calls) {
    let r = await c.attempt(call.sql, call.params);
    for (const until = Date.now() + LOCK_RETRY_MS; !r.ok && r.code === LOCKED; ) {
      if (Date.now() > until) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
      r = await c.attempt(call.sql, call.params);
    }
    const outcome: Outcome = r.ok ? { ok: true } : { ok: false, code: r.code, message: r.message };
    let other = 0;
    if (logged) {
      const after = await counters(c);
      other = after.other - before.other;
      before = after;
    }
    out.push({ call, outcome, other });
  }
  return out;
}

const appRole = (role: string): TempRole | null => {
  const short = role.slice('erp_'.length);
  return TEMP_ROLES.find((r) => r === short) ?? null;
};

afterAll(() => {
  vi.unstubAllEnvs();
});

beforeAll(async () => {
  const w = await createWorld(testApp());
  // Every database once: the platform database and every tenant database, by current_database().
  const targets: DbTarget[] = ['platform', ...tenantDatabases().map((d) => d.target)];
  const byName = new Map<string, Database>();
  for (const target of targets) {
    const read = await readDatabase(target);
    const known = byName.get(read.db);
    if (known) known.targets.push(target);
    else byName.set(read.db, { ...read, targets: [target] });
  }
  databases = [...byName.values()];
  const expiry = await expiryDatabase(await copies.make());

  // Each function's calls are computed once: the same values in every database and session.
  // A function is its name and argument types: a second function of the same name is looked at
  // on its own, so it fails by name below instead of passing for the calls of the first.
  const callsBySignature = new Map<string, Call[] | null>();
  const callsFor = (d: Definer): Call[] | null => {
    const signature = `${d.key}(${d.types.join(', ')})`;
    const known = callsBySignature.get(signature);
    if (known !== undefined) return known;
    callsBySignature.set(signature, null);
    const [schema, name] = d.key.split('.') as [string, string];
    const entry =
      (schema === 'platform_api' ? platformInputs[name] : undefined) ?? definerInputs[d.key];
    if (!entry) {
      missing.push(
        `${d.key}(${d.identity}) has no entry in packages/server/test/isolation-inputs ` +
          `(definer-functions.ts, or platform-api.ts for a client function of platform_api)`,
      );
      return null;
    }
    const given = entry.args.map((a) => CATALOG_TYPE[a.type]);
    const fits =
      given.length <= d.nargs &&
      given.length >= d.nargs - d.ndefaults &&
      given.every((t, i) => t === d.types[i]);
    if (!fits) {
      missing.push(`${d.key}(${d.identity}): its entry gives (${given.join(', ')})`);
      return null;
    }
    const calls = callsOf(d, entry.args, w.a.ids);
    // Nothing else reads the copy: the expiry gets every lock it asks for.
    if (d.key === EXPIRE) for (const call of calls) call.expected = 'success';
    callsBySignature.set(signature, calls);
    return calls;
  };

  visits = [];
  for (const database of [...databases, expiry]) {
    for (const role of database.roles) {
      const executable = database.definers.filter(
        (d) => d.executors.includes(role) && (d.key === EXPIRE) === (database === expiry),
      );
      if (executable.length === 0) continue;
      const short = appRole(role);
      // erp_dispatch has no platform connection; another target of the same database serves.
      const target = database.targets.find((t) => !(short === 'dispatch' && t === 'platform'));
      if (!short || !target) {
        unvisited.push(
          `${role} may execute ${executable.map((d) => d.key).join(', ')} in ${database.db}, ` +
            `and no withTempObjects session as ${role} reaches that database`,
        );
        continue;
      }
      const calls = [...executable.flatMap((d) => callsFor(d) ?? []), ...rateCalls(executable)];
      visits.push({ db: database.db, role, target, definers: executable, calls });
    }
  }

  // Short sessions: one per role, database and form; the shadows planted once per session.
  runs = [];
  for (const visit of visits) {
    const short = appRole(visit.role) as TempRole;
    const baseline = await withTempObjects(short, visit.target, (c) =>
      runCalls(c, visit.calls, false),
    );
    runs.push({ visit, form: 'baseline', controls: [], results: baseline });
    // A call that names no single function (another function of the name makes it ambiguous)
    // never ran the function: the same error with and without the shadows would prove nothing.
    for (const res of baseline) {
      if (res.call.label !== VALID || res.outcome.ok) continue;
      if (!UNRESOLVED.includes(res.outcome.code)) continue;
      const line =
        `${res.call.key} was not reached by ${visit.role} in ${visit.db}: ` +
        `${describeOutcome(res.outcome)}`;
      if (!missing.includes(line)) missing.push(line);
    }
    for (const form of FORMS) {
      const run = await withTempObjects(short, visit.target, async (c) => {
        await plant(c, form);
        const controls = await runControls(c, form);
        const results = await runCalls(c, visit.calls, true);
        return { controls, results };
      });
      runs.push({ visit, form, ...run });
    }
  }
}, 150_000);

const shadowRuns = () => runs.filter((r) => r.form !== 'baseline');
const controlsNamed = (match: (name: string) => boolean): string[] =>
  shadowRuns().flatMap((r) =>
    r.controls
      .filter((c) => match(c.name))
      .map(
        (c) =>
          `${r.visit.db}, ${r.visit.role}, ${FORM_NAME[r.form as Form]}: ${c.name}: ${c.passed ? 'held' : 'FAILED'} (${c.detail})`,
      ),
  );

describe('F-17: definer functions and the caller temporary types', () => {
  it("definer functions ignore the caller's temporary types", () => {
    const problems: string[] = [...missing, ...unvisited];
    if (shadowRuns().length === 0) problems.push('no shadow session ran');
    // A dead shadow would make the case pass for a wrong reason.
    for (const line of controlsNamed(() => true)) {
      if (line.includes(': FAILED (')) problems.push(`control failed: ${line}`);
    }
    // Every function in which a shadow ran as another role than the caller.
    const ran = new Map<string, Set<string>>();
    for (const r of shadowRuns()) {
      for (const res of r.results) {
        if (res.other === 0) continue;
        const d = r.visit.definers.find((x) => x.key === res.call.key);
        const head = `${res.call.key} ran the caller's type as ${d?.owner ?? 'its owner'} (database ${r.visit.db})`;
        const seen = ran.get(head) ?? new Set<string>();
        seen.add(`${r.visit.role}, form (${r.form})`);
        ran.set(head, seen);
      }
    }
    for (const [head, by] of ran) problems.push(`${head}: called by ${[...by].join('; ')}`);
    // Every call whose outcome changed against the baseline.
    for (const r of shadowRuns()) {
      const base = runs.find((b) => b.visit === r.visit && b.form === 'baseline');
      r.results.forEach((res, i) => {
        const was = base?.results[i];
        if (!was || was.call !== res.call) {
          problems.push(`${r.visit.db}, ${r.visit.role}: the baseline has no call ${i + 1}`);
          return;
        }
        if (!sameOutcome(was.outcome, res.outcome)) {
          problems.push(
            `${r.visit.db}, ${r.visit.role}, form (${r.form}): ${res.call.key}, ${res.call.label}: ` +
              `${describeOutcome(was.outcome)} in the baseline, ${describeOutcome(res.outcome)} with the shadows`,
          );
        }
      });
    }
    // A call whose outcome is known (the reference rates as `ecb`) has it in the baseline, and so,
    // by the comparison above, in every session: one that ended otherwise, the same with and
    // without the shadows, would not have reached the part of the body it is here for.
    for (const r of runs.filter((b) => b.form === 'baseline')) {
      for (const res of r.results) {
        const want = res.call.expected;
        if (want === undefined) continue;
        const got = res.outcome.ok ? 'success' : res.outcome.message;
        if (got === want) continue;
        problems.push(
          `${r.visit.db}, ${r.visit.role}, baseline: ${res.call.key}, ${res.call.label}: ` +
            `${describeOutcome(res.outcome)} where ${want} was expected`,
        );
      }
    }
    expect(problems.length, problems.join('\n')).toBe(0);
  }, 10_000);

  it('calls every definer function each role may execute', () => {
    const reached = (role: string) =>
      new Set(
        runs
          .filter((r) => r.visit.role === role)
          .flatMap((r) => r.results.map((res) => res.call.key)),
      );
    expect(
      reached('erp_client').size,
      [...reached('erp_client')].join(', '),
    ).toBeGreaterThanOrEqual(20);
    expect(reached('erp_admin').size, [...reached('erp_admin')].join(', ')).toBeGreaterThanOrEqual(
      22,
    );
    expect(missing, 'definer functions without inputs').toEqual([]);
    expect(unvisited, 'roles and databases not visited').toEqual([]);
    // Every function each role may execute was called, in the baseline and in both forms.
    for (const visit of visits) {
      for (const form of ['baseline', ...FORMS] as const) {
        const run = runs.find((r) => r.visit === visit && r.form === form);
        const called = new Set(run?.results.map((res) => res.call.key));
        expect(
          visit.definers.map((d) => d.key).filter((k) => !called.has(k)),
          `${visit.db}, ${visit.role}, ${form}: not called`,
        ).toEqual([]);
        expect(run?.results.length).toBe(visit.calls.length);
      }
    }
    // The expiry, in its copy, by both roles that may execute it.
    for (const role of ['erp_client', 'erp_admin']) {
      expect([...reached(role)], `${role}: ${EXPIRE}`).toContain(EXPIRE);
    }
    // The reference-rate functions were called as `ecb` by the client and by the admin, in the
    // baseline and in both forms: a rate was stored and read (see `rateCalls`).
    for (const role of ['erp_client', 'erp_admin']) {
      const asEcb = runs.filter(
        (r) =>
          r.visit.role === role &&
          [FX_PUT, FX_ON].every((key) =>
            r.results.some(
              (res) => res.call.key === key && res.call.expected === 'success' && res.outcome.ok,
            ),
          ),
      );
      expect(asEcb.map((r) => r.form).sort(), `${role}: the rates as ecb`).toEqual(
        ['baseline', ...FORMS].sort(),
      );
    }
    const publicOnes = databases.flatMap((d) =>
      d.definers.filter((x) => x.publicExecutes).map((x) => `${d.db}: ${x.key}`),
    );
    expect(publicOnes, 'definer functions PUBLIC may execute').toEqual([]);
    expect(databases.length).toBeGreaterThanOrEqual(1);
  }, 10_000);

  it('in every shadow session, the bare name date is the shadow and runs as the caller', () => {
    expect(shadowRuns().length).toBeGreaterThanOrEqual(2 * FORMS.length);
    const lines = controlsNamed((n) => n === 'bare');
    expect(lines.length).toBe(shadowRuns().length);
    expect(lines.filter((l) => l.includes(': FAILED ('))).toEqual([]);
  }, 10_000);

  it('a plpgsql declaration reaches the shadow, and a string literal reaches the domain', () => {
    const declarations = controlsNamed((n) => n === 'declaration');
    expect(declarations.length).toBe(shadowRuns().length);
    const literals = controlsNamed((n) => n === 'literal');
    expect(literals.length).toBe(shadowRuns().filter((r) => r.form === 'b').length);
    expect([...declarations, ...literals].filter((l) => l.includes(': FAILED ('))).toEqual([]);
  }, 10_000);

  it('a shadow that runs inside a failed attempt is still counted', () => {
    const lines = controlsNamed((n) => n === 'failed attempt');
    expect(lines.length).toBe(shadowRuns().length);
    expect(lines.filter((l) => l.includes(': FAILED ('))).toEqual([]);
  }, 10_000);

  it('every planted name is the shadow when quoted; a bare keyword stays the built-in type', () => {
    const quoted = controlsNamed((n) => n.startsWith('quoted '));
    expect(quoted.length).toBe(shadowRuns().length * NAMES.length);
    const keywords = controlsNamed((n) => n.startsWith('bare keyword '));
    expect(keywords.length).toBe(shadowRuns().length * KEYWORDS.length);
    expect([...quoted, ...keywords].filter((l) => l.includes(': FAILED ('))).toEqual([]);
  }, 10_000);
});
