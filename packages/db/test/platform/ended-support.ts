// What the tests of migrations 5990 to 5993 share (ended-workspace, ended-before-release, ended-sweep,
// ended-cancelled, ended-cost): workspaces
// written into the tables as data, the answers of the two functions about them, and time that passes. No
// rule stands here. Times are whole seconds from the `now()` of the transaction; `null`: none; `Infinity`
// as in the database. Each file has a scratch database of its own: thousands of workspaces in one
// transaction would hold up every file that locks one of these tables, and the cursor of the pass over
// Stripe's list is one for all. That does not make a long transaction harmless: the horizon of the change
// feed is the oldest open one of the whole server, so the files that read the feed wait for it. A case with
// many workspaces takes them in parts, each in a transaction of a few seconds, or stores them (`storedFor`).
import { readFileSync } from 'node:fs';
import { beforeAll } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../dated/scratch.ts';

export const DAY = 86_400;
const PLAN = 'ended_plan';
/** The cursor of the pass over Stripe's list. */
export const CURSOR = 'billing.ends_pass';

let env: Env | undefined;
/** Gives the test file that calls it, at its top level, a migrated database of its own. */
export function ownDatabase(): void {
  const databases = scratchDatabases('erp_ended_');
  beforeAll(async () => {
    env = (await databases.createMigrated()).env;
    await onDatabase((c) =>
      c.query(`insert into platform.plans (key, name) values ($1, 'E')`, [PLAN]),
    );
  }, SCRATCH_TIMEOUT_MS);
}
/** Runs `fn` on a connection of the migrator to that database. */
export function onDatabase<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  if (!env) throw new Error('call ownDatabase() at the top of the file');
  return withConn('migrator', 'platform', fn, env);
}
/** The same as the client's server, with its rights. */
export function asClient<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  if (!env) throw new Error('call ownDatabase() at the top of the file');
  return withConn('client', 'platform', fn, env);
}

export type Time = number | null;

export interface Sub {
  id: string;
  status: string;
  ended: Time;
  cancelAt: Time;
  /** Named to the save only: no rule reads the stored one. */
  periodStart: Time;
  periodEnd: Time;
  atPeriodEnd: boolean;
  canceledAt: Time;
  /** `platform.billing_end_checks.period_unpaid`. */
  unpaid: boolean;
  /** `platform.billing_end_checks.end_asked`. */
  asked: boolean;
  /** `platform.billing_end_checks.debt_heard_at`. */
  heard: Time;
  /** `platform.billing_end_checks.debt_known`. */
  known: boolean;
  /** `platform.billing_end_checks.day_stands`. */
  stands: boolean;
  /** `platform.billing_end_checks.paid_at`. */
  paid: Time;
  /** `platform.billing_end_checks.paid_until` (migration 5993). */
  paidUntil: Time;
  /** `platform.billing_end_checks.back_at` and `hold_from` (migration 5995). */
  back: Time;
  holdFrom: Time;
  /** It has a row in `platform.billing_end_checks`, though it may say nothing. */
  noted: boolean;
}
export interface Hold {
  for: number;
  at: number;
  until: number;
}
export interface World {
  id: string;
  closedAt: Time;
  /** The clock of an overdue payment, and when it was last written. */
  since: Time;
  clockAt: Time;
  trialEnds: Time;
  hold: Hold | null;
  grace: Time;
  shut: Time;
  floor: Time;
  /** `tenant_retention.closed_keep_days`. */
  keep: number | null;
  /**
   * A deletion of it, by its days: since when it is under way, and when it ended (null: it has not). Made by
   * the hourly part on its day, or `byStaff` on any.
   */
  deletion: { started: number; finished: Time; byStaff?: true } | null;
  subs: Sub[];
}

export const sub = (status: string, more: Partial<Sub> = {}): Sub => ({
  id: `sub_${uuid()}`,
  status,
  ended: null,
  cancelAt: null,
  periodStart: null,
  periodEnd: null,
  atPeriodEnd: false,
  canceledAt: null,
  unpaid: false,
  asked: false,
  heard: null,
  known: false,
  stands: false,
  paid: null,
  paidUntil: null,
  back: null,
  holdFrom: null,
  noted: false,
  ...more,
});
export const world = (subs: Sub[] = [], more: Partial<World> = {}): World => ({
  id: uuid(),
  closedAt: null,
  since: null,
  clockAt: null,
  trialEnds: null,
  hold: null,
  grace: null,
  shut: null,
  floor: null,
  keep: null,
  deletion: null,
  subs,
  ...more,
});

export async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return onDatabase(async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local timezone = 'UTC'`);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

/**
 * `fn` with what it writes stored, for a case that takes long over many workspaces; then all of it is
 * removed. What has to be undone in between goes into `undone`.
 */
export async function storedFor<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return onDatabase(async (c) => {
    await c.query(`set timezone = 'UTC'`);
    try {
      return await fn(c);
    } finally {
      await c.query('truncate platform.tenants, auth.organization, auth.subscription cascade');
      await c.query('truncate platform.billing_end_checks, platform.billing_notices');
      await c.query('drop schema if exists ended_cost cascade');
      await c.query('reset timezone');
    }
  });
}
/**
 * Seeds many workspaces for `storedFor`, a thousand in a transaction: the times of one workspace are all
 * from the same moment, without which a hold is for another day than the one it ended on and does not stand.
 */
export async function seedStored(c: SqlRunner, worlds: World[]): Promise<void> {
  for (let n = 0; n < worlds.length; n += 1000) {
    await c.query('begin');
    try {
      await seed(c, worlds.slice(n, n + 1000));
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  }
}
/** `fn` in a transaction of its own that is rolled back. */
export async function undone<T>(c: SqlRunner, fn: () => Promise<T>): Promise<T> {
  await c.query('begin');
  try {
    return await fn();
  } finally {
    await c.query('rollback');
  }
}

/** A time as text the database reads (`secs` below). */
const text = (t: Time): string | null =>
  t === null ? null : t === Infinity ? 'infinity' : String(t);
/** SQL: the time a column of `text` holds. */
const secs = (column: string) =>
  `case when ${column} = 'infinity' then 'infinity'::timestamptz
        else now() + make_interval(secs => ${column}::float8) end`;
/** SQL: a time as whole seconds from now; 'infinity' stays. */
const from = (column: string) =>
  `case when ${column} = 'infinity' then 'infinity'
        else round(extract(epoch from (${column} - now())))::text end`;
const timeOf = (v: unknown): Time =>
  v === null || v === undefined ? null : v === 'infinity' ? Infinity : Number(v);

/** Rows of `list` as a table `x` with text columns. */
const rowsOf = (columns: string[]) =>
  `jsonb_to_recordset($1::text::jsonb) as x(${columns.map((c) => `${c} text`).join(', ')})`;

export async function seed(c: SqlRunner, worlds: World[]): Promise<void> {
  const tenants = worlds.map((w) => ({
    id: w.id,
    closed: text(w.closedAt),
    since: text(w.since),
    clock: text(w.clockAt),
    trial: text(w.trialEnds),
    hold_for: text(w.hold?.for ?? null),
    hold_at: text(w.hold?.at ?? null),
    hold_until: text(w.hold?.until ?? null),
    grace: text(w.grace),
    shut: text(w.shut),
    floor: text(w.floor),
    keep: w.keep === null ? null : String(w.keep),
    started: text(w.deletion?.started ?? null),
    finished: text(w.deletion?.finished ?? null),
    staff: w.deletion?.byStaff ? 'yes' : null,
  }));
  const given = [JSON.stringify(tenants)];
  const x = rowsOf(Object.keys(tenants[0] ?? { id: '' }));
  await c.query(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key, closed_at)
     select x.id::uuid, 'E', 'e' || right(replace(x.id, '-', ''), 18),
            case when x.closed is null then 'active' else 'closed' end, 'eu', 'main', '${PLAN}',
            ${secs('x.closed')} from ${x}`,
    given,
  );
  await c.query(
    `insert into platform.tenant_billing
       (tenant_id, past_due_since, clock_event_at, trial_ends_at, end_hold_for, end_hold_at, end_hold_until)
     select x.id::uuid, ${secs('x.since')}, ${secs('x.clock')}, ${secs('x.trial')}, ${secs('x.hold_for')},
            ${secs('x.hold_at')}, ${secs('x.hold_until')} from ${x}`,
    given,
  );
  await c.query(
    `insert into platform.tenant_overrides (tenant_id, grace_until, shut_until, gone_floor)
     select x.id::uuid, ${secs('x.grace')}, ${secs('x.shut')}, ${secs('x.floor')} from ${x}`,
    given,
  );
  await c.query(
    `insert into platform.tenant_retention (tenant_id, closed_keep_days, reason, updated_by)
     select x.id::uuid, x.keep::int, 'test', x.id::uuid from ${x} where x.keep is not null`,
    given,
  );
  await c.query(
    `insert into platform.tenant_operations (id, tenant_id, kind, state, started_at, finished_at,
                                             requested_by)
     select gen_random_uuid(), x.id::uuid, 'delete',
            case when x.finished is null then 'running' else 'cancelled' end,
            ${secs('x.started')}, ${secs('x.finished')},
            case when x.staff is not null then gen_random_uuid() end from ${x} where x.started is not null`,
    given,
  );
  await c.query(
    `insert into auth.organization (id, name, slug, created_at)
     select x.id::uuid, 'E', 'ended-' || x.id, now() from ${x}`,
    given,
  );
  const subs = worlds.flatMap((w) => w.subs.map((s) => ({ tenant: w.id, ...columnsOf(s) })));
  if (subs.length === 0) return;
  const y = rowsOf(Object.keys(subs[0] as object));
  await c.query(
    `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, period_end,
            cancel_at, cancel_at_period_end, canceled_at, ended_at)
     select gen_random_uuid(), '${PLAN}', x.tenant::uuid, x.id, x.status, ${secs('x.period_end')},
            ${secs('x.cancel_at')}, x.at_period_end::boolean, ${secs('x.canceled_at')}, ${secs('x.ended')}
       from ${y}`,
    [JSON.stringify(subs)],
  );
  await c.query(
    `insert into platform.billing_end_checks
       (stripe_subscription_id, period_unpaid, end_asked, debt_heard_at, debt_known, day_stands, paid_at,
        paid_until)
     select x.id, x.unpaid::boolean, x.asked::boolean, ${secs('x.heard')}, x.known::boolean,
            x.stands::boolean, ${secs('x.paid')}, ${secs('x.paid_until')} from ${y}
      where 'true' in (x.unpaid, x.asked, x.known, x.stands, x.noted)
         or x.heard is not null or x.paid is not null or x.paid_until is not null`,
    [JSON.stringify(subs)],
  );
}

const columnsOf = (s: Sub) => ({
  id: s.id,
  status: s.status,
  period_start: text(s.periodStart),
  period_end: text(s.periodEnd),
  cancel_at: text(s.cancelAt),
  at_period_end: String(s.atPeriodEnd),
  canceled_at: text(s.canceledAt),
  ended: text(s.ended),
  unpaid: String(s.unpaid),
  asked: String(s.asked),
  heard: text(s.heard),
  known: String(s.known),
  stands: String(s.stands),
  paid: text(s.paid),
  paid_until: text(s.paidUntil),
  noted: String(s.noted),
});

/** Saves rows as the servers do, through `auth_subscription_save`. `old`: a server that names no `cancel_at`. */
export async function save(c: SqlRunner, list: [World, Sub][], old = false): Promise<void> {
  if (list.length === 0) return;
  const rows = list.map(([w, s]) => ({ tenant: w.id, ...columnsOf(s) }));
  const x = rowsOf(Object.keys(rows[0] as object));
  const saved = await c.query(
    `select platform_api.auth_subscription_save(jsonb_build_object(
              'id', gen_random_uuid(), 'plan', '${PLAN}', 'reference_id', x.tenant,
              'stripe_subscription_id', x.id, 'stripe_customer_id', null, 'status', x.status, 'seats', 1,
              'period_start', ${secs('x.period_start')}, 'period_end', ${secs('x.period_end')}, 'trial_start', null,
              'trial_end', null, 'cancel_at_period_end', x.at_period_end::boolean,
              'canceled_at', ${secs('x.canceled_at')}, 'ended_at', ${secs('x.ended')},
              'billing_interval', 'month')
              || case when $2::boolean then '{}'::jsonb
                      else jsonb_build_object('cancel_at', ${secs('x.cancel_at')}) end) as r
       from ${x}`,
    [JSON.stringify(rows), old],
  );
  if (saved.length !== list.length) throw new Error(`${saved.length} of ${list.length} rows saved`);
}

export interface Answer {
  state: string;
  stage: string;
  restricted: Time;
  shut: Time;
  close: Time;
  endsAt: Time;
  wouldEndAt: Time;
  endedAt: Time;
  dayUnknown: boolean;
  openUntil: Time;
  held: boolean;
  ownUntil: Time;
  payOpensDays: number | null;
  goneAt: Time;
  keepDays: number;
  keepUntil: Time;
  deleteAt: Time;
  cancelled: boolean;
}

/** What `billing_state` and `workspace_end` answer about each, in the order given. */
export async function read(c: SqlRunner, worlds: World[]): Promise<Answer[]> {
  const rows = await c.query(
    `select s.state, s.stage, e.day_unknown, e.held, e.pay_opens_days, e.keep_days, e.cancelled,
            ${['restricted', 'shut', 'close'].map((n) => `${from(`s.${n}_at`)} as ${n}`).join(', ')},
            ${[
              'ends_at',
              'would_end_at',
              'ended_at',
              'open_until',
              'own_until',
              'gone_at',
              'keep_until',
              'delete_at',
            ]
              .map((n) => `${from(`e.${n}`)} as ${n}`)
              .join(', ')}
       from unnest($1::uuid[]) with ordinality as t(id, n)
       cross join lateral platform_api.billing_state(t.id) s
       cross join lateral platform_api.workspace_end(t.id) e
      order by t.n`,
    [worlds.map((w) => w.id)],
  );
  return rows.map((r) => ({
    state: String(r.state),
    stage: String(r.stage),
    restricted: timeOf(r.restricted),
    shut: timeOf(r.shut),
    close: timeOf(r.close),
    endsAt: timeOf(r.ends_at),
    wouldEndAt: timeOf(r.would_end_at),
    endedAt: timeOf(r.ended_at),
    dayUnknown: r.day_unknown as boolean,
    openUntil: timeOf(r.open_until),
    held: r.held as boolean,
    ownUntil: timeOf(r.own_until),
    payOpensDays: r.pay_opens_days as number | null,
    goneAt: timeOf(r.gone_at),
    keepDays: r.keep_days as number,
    keepUntil: timeOf(r.keep_until),
    deleteAt: timeOf(r.delete_at),
    cancelled: r.cancelled as boolean,
  }));
}

export interface Stored {
  since: Time;
  grace: Time;
  shut: Time;
  floor: Time;
  hold: Hold | null;
}
/** What the tables hold of each, in the order given. */
export async function stored(c: SqlRunner, worlds: World[]): Promise<Stored[]> {
  const rows = await c.query(
    `select ${from('b.past_due_since')} as since, ${from('o.grace_until')} as grace,
            ${from('o.shut_until')} as shut, ${from('o.gone_floor')} as floor,
            ${from('b.end_hold_for')} as hold_for, ${from('b.end_hold_at')} as hold_at,
            ${from('b.end_hold_until')} as hold_until
       from unnest($1::uuid[]) with ordinality as t(id, n)
       left join platform.tenant_billing b on b.tenant_id = t.id
       left join platform.tenant_overrides o on o.tenant_id = t.id
      order by t.n`,
    [worlds.map((w) => w.id)],
  );
  return rows.map((r) => ({
    since: timeOf(r.since),
    grace: timeOf(r.grace),
    shut: timeOf(r.shut),
    floor: timeOf(r.floor),
    hold:
      r.hold_until === null
        ? null
        : {
            for: timeOf(r.hold_for) as number,
            at: timeOf(r.hold_at) as number,
            until: timeOf(r.hold_until) as number,
          },
  }));
}

/**
 * Lets time pass: every stored time of each workspace moves back by its seconds. The triggers that note
 * the writer's time are answered by a second statement, which puts back what they wrote.
 */
export async function pass(c: SqlRunner, list: [World, number][]): Promise<void> {
  if (list.length === 0) return;
  const given = [JSON.stringify(list.map(([w, by]) => ({ id: w.id, by: String(by) })))];
  const x = rowsOf(['id', 'by']);
  const back = 'make_interval(secs => x.by::float8)';
  await c.query(
    'create temp table if not exists ended_notes (id uuid, clock timestamptz, floor timestamptz) on commit drop',
  );
  await c.query('truncate ended_notes');
  await c.query(
    `insert into ended_notes
     select x.id::uuid, b.clock_event_at - ${back}, o.gone_floor - ${back} from ${x}
       left join platform.tenant_billing b on b.tenant_id = x.id::uuid
       left join platform.tenant_overrides o on o.tenant_id = x.id::uuid`,
    given,
  );
  await c.query(
    `update platform.tenants t set closed_at = t.closed_at - ${back} from ${x}
      where t.id = x.id::uuid and t.closed_at is not null`,
    given,
  );
  await c.query(
    `update platform.tenant_billing b
        set past_due_since = b.past_due_since - ${back}, trial_ends_at = b.trial_ends_at - ${back},
            end_hold_for = b.end_hold_for - ${back}, end_hold_at = b.end_hold_at - ${back},
            end_hold_until = b.end_hold_until - ${back}
       from ${x} where b.tenant_id = x.id::uuid`,
    given,
  );
  await c.query(
    `update platform.tenant_overrides o
        set grace_until = o.grace_until - ${back}, shut_until = o.shut_until - ${back}
       from ${x} where o.tenant_id = x.id::uuid`,
    given,
  );
  await c.query(
    `update platform.tenant_billing b set clock_event_at = n.clock from ended_notes n where b.tenant_id = n.id`,
  );
  await c.query(
    `update platform.tenant_overrides o set gone_floor = n.floor from ended_notes n where o.tenant_id = n.id`,
  );
  await c.query(
    `update auth.subscription s
        set period_end = s.period_end - ${back}, cancel_at = s.cancel_at - ${back},
            canceled_at = s.canceled_at - ${back}, ended_at = s.ended_at - ${back}
       from ${x} where s.reference_id = x.id::uuid`,
    given,
  );
  await c.query(
    `update platform.billing_end_checks n
        set debt_heard_at = n.debt_heard_at - ${back}, paid_at = n.paid_at - ${back},
            paid_until = n.paid_until - ${back}, back_at = n.back_at - ${back}, hold_from = n.hold_from - ${back}
       from ${x} join auth.subscription s on s.reference_id = x.id::uuid
      where n.stripe_subscription_id = s.stripe_subscription_id
        and (n.debt_heard_at is not null or n.paid_at is not null or n.paid_until is not null
             or n.back_at is not null or n.hold_from is not null)`,
    given,
  );
}

/** The clock of an overdue payment, as an old server writes it. */
export const clock = (c: SqlRunner, list: [World, Time][]) =>
  c.query(
    `select platform_api.billing_set_past_due(x.id::uuid, ${secs('x.since')}) from ${rowsOf(['id', 'since'])}`,
    [JSON.stringify(list.map(([w, since]) => ({ id: w.id, since: text(since) })))],
  );

/** `billing_end_hold`; what it answers, in the order given. */
export async function hold(c: SqlRunner, list: [World, Time][]): Promise<Time[]> {
  const rows = await c.query(
    `select ${from('h.until')} as until
       from jsonb_to_recordset($1::text::jsonb) as x(n int, id text, "end" text)
       cross join lateral (select platform_api.billing_end_hold(x.id::uuid, ${secs('x."end"')}) as until) h
      order by x.n`,
    [JSON.stringify(list.map(([w, end], n) => ({ n, id: w.id, end: text(end) })))],
  );
  return rows.map((r) => timeOf(r.until));
}

/**
 * An invoice of the subscription was paid that names a period to that day (`notePaid` of events.ts); whether it
 * was news, in the order given.
 */
export async function invoicePaid(c: SqlRunner, list: [World, Sub, Time][]): Promise<boolean[]> {
  const rows = await c.query(
    `select platform_api.billing_invoice_paid(x.id::uuid, x.sub, ${secs('x.until')}) as noted
       from ${rowsOf(['n', 'id', 'sub', 'until'])} order by x.n::int`,
    [
      JSON.stringify(
        list.map(([w, s, until], n) => ({ n: String(n), id: w.id, sub: s.id, until: text(until) })),
      ),
    ],
  );
  return rows.map((r) => r.noted as boolean);
}

/** `invoice.paid` of that subscription while no clock runs, from a server that names it (`changeClock`). */
export const paidFor = (c: SqlRunner, list: [World, Sub][]) =>
  c.query(
    `select platform_api.billing_clock_save(x.id::uuid, null, platform_api.billing_clock_at(x.id::uuid), now(),
                                            x.sub) from ${rowsOf(['id', 'sub'])}`,
    [JSON.stringify(list.map(([w, s]) => ({ id: w.id, sub: s.id })))],
  );

/**
 * The same from a server of before migration 5993, which calls with four arguments and names nothing: each
 * period that was given up counts as paid.
 */
export const paidUnclocked = (c: SqlRunner, ...list: World[]) =>
  c.query(
    `select platform_api.billing_clock_save(t.id, null, platform_api.billing_clock_at(t.id), now())
       from unnest($1::uuid[]) as t(id)`,
    [list.map((w) => w.id)],
  );

/** Every mail that names the day is handed over (`billing_end_told`). */
export const told = (c: SqlRunner, list: [World, number][]) =>
  c.query(
    `select platform_api.billing_end_told(x.id::uuid, ${secs('x.until')}) from ${rowsOf(['id', 'until'])}`,
    [JSON.stringify(list.map(([w, until]) => ({ id: w.id, until: text(until) })))],
  );

/**
 * One sweep with its mails: the due notices of `w`, by their keys. `mailed`: each one that names an open-until
 * day is told as its job tells it; else each lapses without a mail. Either way it is marked as sent.
 */
export async function notices(c: SqlRunner, w: World, mailed = true): Promise<string[]> {
  await c.query('select * from platform_api.billing_advance(100000)');
  const rows = await c.query('select * from platform_api.billing_notices_claim(100000)');
  const keys = rows.filter((r) => r.tenant_id === w.id).map((r) => String(r.key));
  for (const key of keys) {
    if (mailed && key.startsWith('ending:')) {
      await c.query(
        `select platform_api.billing_end_told($1::uuid, coalesce(
                  platform_api.billing_notice_day($1::uuid, $2),
                  (select e.open_until from platform_api.workspace_end($1::uuid) e)))`,
        [w.id, key],
      );
    }
    await c.query('select platform_api.billing_notice_sent($1::uuid, $2)', [w.id, key]);
  }
  return keys;
}

/** Staff write both dates (`overrides.setStage`). */
export const dates = (c: SqlRunner, list: [World, Time, Time][]) =>
  c.query(
    `update platform.tenant_overrides o set grace_until = ${secs('x.grace')}, shut_until = ${secs('x.shut')}
       from ${rowsOf(['id', 'grace', 'shut'])} where o.tenant_id = x.id::uuid`,
    [
      JSON.stringify(
        list.map(([w, grace, shut]) => ({ id: w.id, grace: text(grace), shut: text(shut) })),
      ),
    ],
  );

/** How far the pass over Stripe's list is; null: there is none. */
export async function setPass(c: SqlRunner, cursor: string | null): Promise<void> {
  await c.query('delete from platform.job_cursors where name = $1', [CURSOR]);
  if (cursor === null) return;
  await c.query('insert into platform.job_cursors (name, cursor) values ($1, $2)', [
    CURSOR,
    cursor,
  ]);
}

/** `fn` of a migration file as it was written there, made in `schema` instead of `platform_api`. */
export async function oldBody(
  c: SqlRunner,
  file: string,
  fn: string,
  schema: string,
): Promise<void> {
  const text = readFileSync(new URL(`../../migrations/platform/${file}`, import.meta.url), 'utf8');
  const [, ...bodies] = text.split(`create or replace function platform_api.${fn}(`);
  const end = '\n$$;';
  if (bodies.length !== 1 || !bodies[0]?.includes(end)) throw new Error(`${file} has no ${fn}`);
  const body = bodies[0].slice(0, bodies[0].indexOf(end) + end.length);
  await c.query(`create schema if not exists ${schema}`);
  await c.query(`create function ${schema}.${fn}(${body}`);
}
