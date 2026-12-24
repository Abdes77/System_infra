// What the tests of the sweep and of forgetting share: small tenants of their own, a part that
// keeps its rows in an existing tenant table (`ai_conversations`, one row a thing, its title says
// what the thing is), runs through a real queue and the real runner, and what a run left behind.
// Runs are sent with `ref: null`, as a schedule sends them, never as an event (jobs/personal-sweep.ts).
import { commitVersion } from '@erp/config/server';
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  markPersonal,
  OUTBOX_SOURCE,
  ownRows,
  type PersonalUser,
  personalUser,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import {
  defineJob,
  type JobContext,
  type JobResult,
  jobByName,
  type RunOutcome,
  runJob,
} from '@erp/jobs';
import { personalBatch } from '../../src/personal/batch.ts';
import type { PersonalPartEntry } from '../../src/personal/parts.ts';
import { type SweepOptions, sweepRun } from '../../src/personal/sweep.ts';
import { seedTenant } from '../../src/testing.ts';
import { rowsOf } from '../notifications/support.ts';
import { unique } from '../request-path/support.ts';

const actor = { userId: null, staffId: null, requestId: 'sweep-tests' };
const DAY = 86_400_000;
/** The time every run of these tests judges by, unless it says otherwise. */
export const NOW = new Date('2026-06-15T12:00:00.000Z');
export const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * DAY);

export interface SweepTenant {
  tenantId: string;
  db: TenantDb;
  /** The id of its one member of the sign-in library's own making. */
  member: string;
}

/** A tenant with one member; with `setUp: false` it has no configuration yet. */
export async function sweepTenant(
  options: { setUp?: boolean; plan?: string } = {},
): Promise<SweepTenant> {
  const email = `${unique('sweep')}@example.test`;
  const { tenantId, users } = await seedTenant({
    subdomain: unique('sweep'),
    plan: options.plan ?? 'standard',
    users: [email],
  });
  const db = getTenantDb(tenantId);
  if (options.setUp !== false) {
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: { schemaVersion: 1, objects: [] },
    });
  }
  return { tenantId, db, member: users[email] as string };
}

/** `count` more members of the tenant, in ascending order of their ids. */
export async function addMembers(t: SweepTenant, count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId()).sort();
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into auth."user" (id, name, email)
       select id, 'Member', id::text || '@example.test' from unnest($1::uuid[]) id`,
      [ids],
    );
    await c.query(
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       select gen_random_uuid(), $1::uuid, id, 'member', now() from unnest($2::uuid[]) id`,
      [t.tenantId, ids],
    );
  });
  return ids;
}

const change = (db: TenantDb, apply: (tx: TenantWriteTx) => Promise<void>) =>
  commitChange(db, {
    actor,
    action: 'test.seed',
    object: { kind: 'test', id: 'seed' },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.seeded', payload: {} }],
  });

async function insertThings(
  tx: TenantWriteTx,
  userId: string,
  titles: readonly string[],
): Promise<void> {
  await tx.query(
    `insert into tenant.ai_conversations (tenant_id, id, user_id, title, access_digest, expires_at)
     select $1::uuid, gen_random_uuid(), $2::uuid, title, repeat('0', 64), '2999-01-01'
       from unnest($3::text[]) title`,
    [tx.tenantId, userId, titles],
  );
}

/** What a user's own change does: the mark and its lock first, then rows of the part. */
export const writeThings = (t: SweepTenant, userId: string, titles: readonly string[]) =>
  change(t.db, async (tx) => {
    await markPersonal(tx, personalUser(tx.tenantId, userId), 'fields', true);
    await insertThings(tx, userId, titles);
  });

/** Rows of `personal_users` for `userIds`, as an earlier sweep left them, with `things` each. */
export async function seedUsers(
  t: SweepTenant,
  userIds: readonly string[],
  row: { goneSince?: Date | null; sweptAt?: Date | null; things?: readonly string[] } = {},
): Promise<void> {
  await change(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.personal_users (tenant_id, user_id, has_fields, gone_since, swept_at)
       select $1::uuid, id, true, $3::timestamptz, $4::timestamptz from unnest($2::uuid[]) id`,
      [
        tx.tenantId,
        userIds,
        row.goneSince?.toISOString() ?? null,
        row.sweptAt?.toISOString() ?? null,
      ],
    );
    for (const id of row.things ? userIds : []) await insertThings(tx, id, row.things ?? []);
  });
}

/** A user who is no member of any tenant. */
export async function leaver(
  t: SweepTenant,
  row: Parameters<typeof seedUsers>[2] = {},
): Promise<string> {
  const id = newId();
  await seedUsers(t, [id], row);
  return id;
}

export interface UserState {
  goneSince: string | null;
  sweptAt: string | null;
  /** The titles of the user's things, sorted. */
  things: string[];
}

/** Every user that has a row or a thing in the tenant; no row: `goneSince` and `sweptAt` `-`. */
export async function stateOf(t: SweepTenant): Promise<Record<string, UserState>> {
  const rows = await rowsOf<{ user_id: string; gone_since: Date | null; swept_at: Date | null }>(
    t.tenantId,
    'select user_id, gone_since, swept_at from tenant.personal_users where tenant_id = $1::uuid',
    [t.tenantId],
  );
  const things = await rowsOf<{ user_id: string; title: string }>(
    t.tenantId,
    `select user_id, title from tenant.ai_conversations where tenant_id = $1::uuid
      order by title collate "C"`,
    [t.tenantId],
  );
  const state: Record<string, UserState> = {};
  for (const r of rows) {
    state[r.user_id] = {
      goneSince: r.gone_since?.toISOString() ?? null,
      sweptAt: r.swept_at?.toISOString() ?? null,
      things: [],
    };
  }
  for (const { user_id, title } of things) {
    state[user_id] ??= { goneSince: '-', sweptAt: '-', things: [] };
    state[user_id].things.push(title);
  }
  return state;
}

export interface LogRow {
  object_kind: string;
  object_id: string;
  detail: unknown;
  actor_user_id: string | null;
  actor_staff_id: string | null;
  request_id: string | null;
}
/** The audit rows of the action `personal.changed`, oldest first. */
export const auditOf = (t: SweepTenant): Promise<LogRow[]> =>
  rowsOf<LogRow>(
    t.tenantId,
    `select a.object_kind, a.object_id, a.detail, a.actor_user_id, a.actor_staff_id, a.request_id
       from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action = 'personal.changed' order by a.id`,
    [t.tenantId],
  );
/** What those rows say was done, in order. */
export const didOf = async (t: SweepTenant): Promise<unknown[]> =>
  (await auditOf(t)).map((row) => (row.detail as { did?: unknown }).did);
/** The events of the topic `personal.swept`. */
export const eventsOf = (t: SweepTenant): Promise<{ topic: string; payload: unknown }[]> =>
  rowsOf(
    t.tenantId,
    `select o.topic, o.payload from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.topic = 'personal.swept'`,
    [t.tenantId],
  );
/** The rows the change feed got that no seed of these tests wrote. */
export const feedOf = (t: SweepTenant): Promise<Record<string, unknown>[]> =>
  rowsOf(
    t.tenantId,
    `select subject, user_id from tenant.change_log
      where tenant_id = $1::uuid and (subject = 'personal' or user_id is not null)`,
    [t.tenantId],
  );

/** Deletes up to `batch` things of the user: those titled `title`, or any. */
async function deleteThings(
  tx: TenantWriteTx,
  who: PersonalUser,
  batch: number,
  title: string | null,
): Promise<{ read: number; deleted: number }> {
  const found = await tx.query<{ id: string }>(
    `select id from tenant.ai_conversations
      where tenant_id = $1::uuid and user_id = $2::uuid and ($3::text is null or title = $3)
      order by id limit $4 for update`,
    [who.tenantId, who.userId, title, batch],
  );
  if (found.length === 0) return { read: 0, deleted: 0 };
  const gone = await tx.query(
    `delete from tenant.ai_conversations
      where tenant_id = $1::uuid and user_id = $2::uuid and id = any($3::uuid[])
      returning 1 as deleted`,
    [who.tenantId, who.userId, found.map((row) => row.id)],
  );
  return { read: found.length, deleted: gone.length };
}

/** A part whose rows are things; its sweep deletes those titled `lost`, `batch` at a time. */
export function thingsPart(batch = 2, over: Partial<PersonalPartEntry> = {}): PersonalPartEntry {
  return {
    key: 'fields',
    feature: 'personal.fields',
    forget: (tx, who) => deleteThings(tx, who, batch, null),
    async sweep({ who, commit }) {
      let read = batch;
      while (read === batch) {
        ({ read } = await commit(
          personalBatch('delete', (tx) => deleteThings(tx, who, batch, 'lost')),
        ));
      }
    },
    ...over,
  };
}
/** A part that holds nothing; `sweep` as given. */
export const emptyPart = (
  key: PersonalPartEntry['key'],
  sweep?: PersonalPartEntry['sweep'],
): PersonalPartEntry => ({
  key,
  feature: `personal.${key}`,
  forget: async () => ({ read: 0, deleted: 0 }),
  ...(sweep ? { sweep } : {}),
});

// ---- runs ----

const TEST_JOB = 'personal.sweep.test';
/** The bodies of the runs under way, by tenant. */
const bodies = new Map<string, (ctx: JobContext) => Promise<JobResult>>();
let scratch: ScratchQueue | undefined;

/** Opens the file's queue; `dropQueue` in `afterAll`. */
export async function openQueue(): Promise<ScratchQueue> {
  scratch = await scratchQueue({ retryDelay: 0 });
  return scratch;
}
export async function dropQueue(): Promise<void> {
  await scratch?.drop();
  scratch = undefined;
}

export interface Ran {
  outcome: RunOutcome;
  /** What the run threw. */
  error?: unknown;
  /** Its changes that landed. */
  commits: number;
}

export interface RunOptions extends SweepOptions {
  /** Kills the run right after its n-th change: that one stays, and it writes nothing more. */
  killAfter?: number;
}

/**
 * One run of `sweepRun` for the tenant as the worker makes it: a job of the queue, run by `runJob`.
 * After a run that failed or asked for the next one, the job is the one that run left in the queue.
 */
export async function runSweep(t: SweepTenant, options: RunOptions = {}): Promise<Ran> {
  if (!scratch) throw new Error('runSweep: call openQueue first');
  const { queue } = scratch;
  const { killAfter = Number.POSITIVE_INFINITY, ...sweep } = options;
  const { tenantId } = t;
  if (!jobByName(TEST_JOB)) {
    defineJob({
      name: TEST_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: async (ctx) => bodies.get(ctx.tenantId)?.(ctx),
    });
  }
  const ran: Ran = { outcome: 'skipped', commits: 0 };
  bodies.set(tenantId, async (ctx) => {
    const commit: JobContext['commit'] = async (given) => {
      if (ran.commits >= killAfter) throw new Error('killed');
      const result = await ctx.commit(given);
      ran.commits += 1;
      if (ran.commits >= killAfter) throw new Error('killed');
      return result;
    };
    try {
      return await sweepRun({ ...ctx, commit }, { now: NOW, ...sweep });
    } catch (error) {
      ran.error = error;
      throw error;
    }
  });
  // Answers null when the last run's continuation or repetition waits: then it is that one's turn.
  await queue.send('bulk', { v: 1, job: TEST_JOB, tenantId, ref: null, n: 0 });
  for (let i = 0; i < 100; i++) {
    const [job] = await queue.fetch('bulk', { batchSize: 1, tenantIds: [tenantId] });
    if (job) {
      ran.outcome = await runJob(job, { queue, timeLimitMs: 100_000 });
      return ran;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('runSweep: no job of the tenant came up');
}

/** The rows of `personal_users` of one user, by the wall's own condition: 0 or 1. */
export async function hasRow(t: SweepTenant, userId: string): Promise<boolean> {
  const own = ownRows('personal_users', personalUser(t.tenantId, userId));
  const found = await t.db.read((tx) =>
    tx.query(`select 1 from tenant.personal_users where ${own.text}`, [...own.params]),
  );
  return found.length === 1;
}
