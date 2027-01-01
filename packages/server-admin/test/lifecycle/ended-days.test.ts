// The days a workspace is kept (track TUI26, step TUI26S04a; autobuild/SPEC.md D7 and D8): 90 for who was a
// customer, 30 for a trial that never paid, longer where somebody chose it, never earlier than told. The
// number stands in `platform_api.workspace_end`; here the lifecycle and the staff procedures that read it.
// The hourly part and the runner are the product's, on an injected time more than a year ahead for this
// file's tenants only, as in auto.test.ts; what the procedures say is on the real time.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DELETION_ADVERTISING_RULE,
  DELETION_DUE_RULE,
  DELETION_REFUNDS_RULE,
  DELETION_STUCK_RULE,
  DELETION_UNTOLD_RULE,
  DELETION_WITHHELD_RULE,
} from '../../src/lifecycle/alert-rules.ts';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { createDeleteRunner, type DeleteRunnerOptions } from '../../src/lifecycle/delete.ts';
import { createOperation, DELETE_AT_SQL, GONE_SQL } from '../../src/lifecycle/operations.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import { setTrialEnd } from '../trials/support.ts';
import {
  giveBillingUser,
  newTenant,
  operationRow,
  quietly,
  runToEnd,
  setAutoDelete,
  setStatus,
  storeTenantFile,
  stubStores,
  unique,
  useFakeInbox,
} from './delete-support.ts';

useOwnDatabase();

useFakeInbox();

const DAY = 86_400_000;
const HOUR = 3_600_000;
const T0 = new Date(Math.floor((Date.now() + 400 * DAY) / DAY) * DAY + 10 * HOUR);
const at = (ms: number): Date => new Date(T0.getTime() + ms);
const PREFIX = unique('ended_days');
const app = staffApp();
const tenants: string[] = [];
let stores: ReturnType<typeof stubStores>;
let owner: StaffTestSession;

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

beforeAll(async () => {
  stores = stubStores();
  owner = await signInStaff('owner');
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [tenants]);
});

interface Workspace {
  id: string;
  email: string;
}
/** A workspace with a stored file, the key and a person to tell, closed at `closedAt` unless null. */
async function workspace(closedAt: Date | null): Promise<Workspace> {
  const { tenantId: id } = await newTenant('edd', 'active');
  tenants.push(id);
  await storeTenantFile(stores.objects, id, 'bytes');
  await setAutoDelete(id);
  const email = await giveBillingUser(id);
  if (closedAt) await closeAt(id, closedAt);
  return { id, email };
}
const closeAt = (id: string, time: Date) =>
  sql(`update platform.tenants set status = 'closed', closed_at = $2 where id = $1::uuid`, [
    id,
    time.toISOString(),
  ]);
/** Its subscription was cancelled and is over since `end`, the last day it paid for. */
const wasCustomer = (id: string, end: Date) =>
  sql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_subscription_id, status, period_end, cancel_at_period_end, ended_at)
     values ($1::uuid, 'standard', $2::uuid, $3, 'canceled', $4, true, $4)`,
    [newId(), id, unique('sub_'), end.toISOString()],
  );
const keepDays = (id: string, days: number) =>
  sql(
    `insert into platform.tenant_retention (tenant_id, closed_keep_days, reason, updated_by)
     values ($1::uuid, $2, 'asked', $3::uuid)`,
    [id, days, newId()],
  );

const hourly = async (now: Date, ...ids: string[]) => {
  const report = await createAutoDeletions()({
    now,
    left: () => 60_000,
    databaseNow: async () => now,
    cursorPrefix: PREFIX,
    tenantIds: ids,
  });
  return report.detail as Record<string, unknown>;
};
type Op = { id: string; state: string; error_code: string | null; day: string; told: boolean };
/** The deletions of the workspace, oldest first, `day` being the time they wait for. */
const ops = (id: string) =>
  sql<Op>(
    `select id::text as id, state, error_code, notice_sent_at is not null as told,
            to_char(not_before at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as day
       from platform.tenant_operations where tenant_id = $1::uuid and kind = 'delete'
      order by created_at, id`,
    [id],
  );
/** Runs the deletion at `now`, by both clocks, until it ends or waits; its last state. */
const runAt = async (opId: string, now: Date, options: DeleteRunnerOptions = {}) =>
  (
    await quietly(() =>
      runToEnd(opId, {
        runner: createDeleteRunner({
          onlyTables: ['file_objects'],
          cancelSubscriptions: false,
          ...options,
        }),
        // Its first run is 61 s after the base.
        base: new Date(now.getTime() - 61_000),
        databaseNow: async () => now,
      }),
    )
  ).state;
/** Whether everything of it is there: its row and its stored file. */
const untouched = async (id: string): Promise<boolean> =>
  (await sql('select 1 as one from platform.tenants where id = $1::uuid', [id])).length === 1 &&
  existsSync(join(stores.objectsDir, 't', id));
const dayOf = (t: Date): string => t.toISOString().slice(0, 10);

/** Not made a moment before `days - 7` after the closing, told then, gone after `days` and not before. */
async function keptFor(w: Workspace, closing: Date, days: number): Promise<void> {
  const on = (day: number) => new Date(closing.getTime() + day * DAY);
  const since = Date.now();
  await hourly(new Date(on(days - 7).getTime() - 1), w.id);
  expect(await ops(w.id)).toEqual([]);
  expect(await hourly(on(days - 7), w.id)).toMatchObject({ created: 1, noticesSent: 1 });
  const [op] = await ops(w.id);
  expect(op).toMatchObject({ state: 'queued', told: true, day: on(days).toISOString() });
  const mail = await readFakeInboxSince(w.email, since);
  expect(mail.map((m) => m.subject?.includes(dayOf(on(days))))).toEqual([true]);
  expect(await runAt(op?.id as string, new Date(on(days).getTime() - 1))).toBe('queued');
  expect(await untouched(w.id)).toBe(true);
  expect(await runAt(op?.id as string, on(days))).toBe('done');
  expect(await untouched(w.id)).toBe(false);
}

describe('how long a closed workspace is kept', () => {
  it('a former customer closed today: nothing on day 23, told on day 83, gone on day 90', async () => {
    const w = await workspace(T0);
    await wasCustomer(w.id, at(-DAY));
    await hourly(at(23 * DAY), w.id);
    await hourly(at(30 * DAY), w.id);
    expect(await ops(w.id)).toEqual([]);
    await keptFor(w, T0, 90);
  }, 60_000);

  it('a stored 30 counts as 90', async () => {
    const w = await workspace(T0);
    await wasCustomer(w.id, at(-DAY));
    await keepDays(w.id, 30);
    await keptFor(w, T0, 90);
  }, 60_000);

  it('a stored 400 stays', async () => {
    const w = await workspace(T0);
    await wasCustomer(w.id, at(-DAY));
    await keepDays(w.id, 400);
    await hourly(at(120 * DAY), w.id);
    await keptFor(w, T0, 400);
  }, 60_000);

  it('a trial without a card that never paid goes after 30', async () => {
    const w = await workspace(null);
    await setTrialEnd(w.id, -40);
    await closeAt(w.id, T0);
    await keptFor(w, T0, 30);
  }, 60_000);

  it('closed with 200 paid days left: nothing on day 90 of the closing, gone 90 days after the last paid day', async () => {
    const w = await workspace(T0);
    await wasCustomer(w.id, at(200 * DAY));
    await hourly(at(90 * DAY), w.id);
    await hourly(at(200 * DAY), w.id);
    expect(await ops(w.id)).toEqual([]);
    await keptFor(w, at(200 * DAY), 90);
  }, 60_000);

  it('a deletion that waits since before that counted ends extended, and nothing is removed', async () => {
    const w = await workspace(at(-90 * DAY));
    await wasCustomer(w.id, at(110 * DAY));
    for (const run of ['runner', 'hourly part'] as const) {
      const { id: opId } = await createOperation(w.id, 'delete', { reason: 'automatic' });
      await sql(
        `update platform.tenant_operations
            set created_at = $2, notice_sent_at = $2, not_before = $3 where id = $1::uuid`,
        [opId, at(-7 * DAY).toISOString(), T0.toISOString()],
      );
      if (run === 'runner') expect(await runAt(opId, T0)).toBe('cancelled');
      else expect(await hourly(T0, w.id)).toMatchObject({ extended: 1, created: 0 });
      expect(await operationRow(opId)).toMatchObject({
        state: 'cancelled',
        error_code: 'extended',
      });
    }
    expect(await untouched(w.id)).toBe(true);
  }, 60_000);

  it('closed for a debt: the end the deletion itself gives its subscription puts nothing off', async () => {
    const w = await workspace(T0);
    const stripeId = unique('sub_');
    const save = (status: string, ended: Date | null) =>
      sql(`select platform_api.auth_subscription_save($1::text::jsonb)`, [
        JSON.stringify({
          ...{ id: newId(), plan: 'standard', reference_id: w.id, status, seats: 1 },
          ...{ stripe_subscription_id: stripeId, stripe_customer_id: null },
          ...{ period_start: at(-20 * DAY), period_end: at(345 * DAY), billing_interval: 'year' },
          ...{ cancel_at_period_end: false, cancel_at: null, canceled_at: ended, ended_at: ended },
        }),
      ]);
    await save('unpaid', null);
    await sql(
      `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, $2)
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [w.id, at(-20 * DAY).toISOString()],
    );
    expect(await hourly(at(83 * DAY), w.id)).toMatchObject({ created: 1, noticesSent: 1 });
    const [op] = await ops(w.id);
    let ended = 0;
    const state = await runAt(op?.id as string, at(90 * DAY), {
      async afterPhase(next) {
        if (next !== 'retain') return;
        ended += 1;
        await save('canceled', at(90 * DAY));
      },
    });
    expect({ ended, state }).toEqual({ ended: 1, state: 'done' });
    expect(await untouched(w.id)).toBe(false);
  }, 60_000);

  it('a closing on day 40 after the end counts from the closing', async () => {
    const w = await workspace(T0);
    await wasCustomer(w.id, at(-40 * DAY));
    await keptFor(w, T0, 90);
  }, 60_000);
});

describe('a deletion that waits since the days were 30', () => {
  /** Made 7 days before day 30 of a closing `closedDays` ago, told unless `told` is false. */
  async function waiting(closedDays: number, told = true): Promise<Workspace & { opId: string }> {
    const w = await workspace(at(-closedDays * DAY));
    await wasCustomer(w.id, at(-(closedDays + 1) * DAY));
    const { id: opId } = await createOperation(w.id, 'delete', { reason: 'automatic' });
    const made = at((23 - closedDays) * DAY).toISOString();
    await sql(
      `update platform.tenant_operations
          set created_at = $2, notice_sent_at = case when $3::boolean then $2::timestamptz end,
              not_before = $4
        where id = $1::uuid`,
      [opId, made, told, at((30 - closedDays) * DAY).toISOString()],
    );
    return { ...w, opId };
  }

  it('ends extended on its day, nothing is removed, and it is made and announced anew', async () => {
    const w = await waiting(30);
    const since = Date.now();
    expect(await runAt(w.opId, T0)).toBe('cancelled');
    expect(await ops(w.id)).toMatchObject([{ state: 'cancelled', error_code: 'extended' }]);
    expect(await untouched(w.id)).toBe(true);
    // No hold: day 83 of the closing, and not before.
    await hourly(new Date(at(53 * DAY).getTime() - 1), w.id);
    expect(await ops(w.id)).toHaveLength(1);
    expect(await hourly(at(53 * DAY), w.id)).toMatchObject({ created: 1, noticesSent: 1 });
    expect((await ops(w.id))[1]).toMatchObject({
      state: 'queued',
      told: true,
      day: at(60 * DAY).toISOString(),
    });
    const mail = await readFakeInboxSince(w.email, since);
    expect(mail.map((m) => m.subject?.includes(dayOf(at(60 * DAY))))).toEqual([true]);
  }, 60_000);

  it('ends with the next hour already, so that nobody is told a day that is not kept', async () => {
    const [told, untold, taken] = [await waiting(25), await waiting(25, false), await waiting(25)];
    // As `tenants.delete` takes it over, here with the word that a lost file may be given up.
    const word = { acceptLostFiles: { reason: 'nobody has it any more', files: 1, by: null } };
    await sql(
      `update platform.tenant_operations
          set requested_by = $2::uuid, cursor = cursor || $3::text::jsonb where id = $1::uuid`,
      [taken.opId, owner.staffId, JSON.stringify(word)],
    );
    const since = Date.now();
    const detail = await hourly(T0, told.id, untold.id, taken.id);
    expect(detail).toMatchObject({ extended: 2, created: 0, noticesSent: 0 });
    for (const w of [told, untold]) {
      expect(await ops(w.id)).toMatchObject([{ state: 'cancelled', error_code: 'extended' }]);
      expect(await readFakeInboxSince(w.email, since)).toEqual([]);
      expect(await untouched(w.id)).toBe(true);
    }
    // What staff took over is theirs, its word included.
    expect(await ops(taken.id)).toMatchObject([{ state: 'queued', error_code: null }]);
    expect((await operationRow(taken.opId))?.cursor).toMatchObject(word);
    expect(await hourly(at(HOUR), told.id, untold.id)).not.toHaveProperty('extended');
  });

  it('is left to its runner once it has begun, and ends extended there', async () => {
    const w = await waiting(30);
    await sql(
      `update platform.tenant_operations
          set cursor = cursor || '{"phase":"documents"}', progress = '{"waitingFor":"refunds"}'
        where id = $1::uuid`,
      [w.opId],
    );
    expect(await hourly(T0, w.id)).not.toHaveProperty('extended');
    expect(await ops(w.id)).toMatchObject([{ state: 'queued', error_code: null }]);
    expect(await runAt(w.opId, T0)).toBe('cancelled');
    expect(await ops(w.id)).toMatchObject([{ state: 'cancelled', error_code: 'extended' }]);
    expect(await untouched(w.id)).toBe(true);
  }, 60_000);

  it('ends too while it waits for refunds before it has begun', async () => {
    const w = await waiting(30);
    await sql(
      `update platform.tenant_operations
          set cursor = '{"phase":"check","waiting":{"for":"refunds","refunds":1}}',
              progress = '{"waitingFor":"refunds","refunds":1}'
        where id = $1::uuid`,
      [w.opId],
    );
    expect(await hourly(T0, w.id)).toMatchObject({ extended: 1 });
    expect(await ops(w.id)).toMatchObject([{ state: 'cancelled', error_code: 'extended' }]);
    expect(await untouched(w.id)).toBe(true);
  });

  /**
   * How many wait for a row of backend `pid`, or to write in the table behind somebody who waits to lock it whole:
   * opening a workspace does that (`reopen.ts`) in another file, and it is not the one that is meant here.
   */
  const writersWaiting = async (pid: number): Promise<number> => {
    const waiting = await sql<{ pid: number }>(
      `select pid from pg_locks
        where not granted
          and ((locktype = 'transactionid' and $1::int = any(pg_blocking_pids(pid)))
               or (relation = 'platform.tenant_operations'::regclass and mode = 'RowExclusiveLock'))`,
      [pid],
    );
    return waiting.length;
  };

  it.each([
    ['the runner takes', `state = 'running', lease_until = now() + interval '1 hour'`, 'running'],
    ['staff take over', `requested_by = gen_random_uuid()`, 'queued'],
  ])('one that %s in the same moment is left alone', async (_who, set, state) => {
    const w = await waiting(30);
    const { report, blocked } = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query(`update platform.tenant_operations set ${set} where id = $1::uuid`, [w.opId]);
      // The hourly part reads the row as it was, and waits for the one that holds it.
      const run = hourly(T0, w.id);
      let waits = 0;
      for (let i = 0; i < 100 && waits === 0; i += 1) {
        await new Promise((done) => setTimeout(done, 20));
        waits = await writersWaiting(me?.pid as number);
      }
      await c.query('commit');
      return { report: await run, blocked: waits };
    });
    expect(blocked).toBeGreaterThan(0);
    expect(report).not.toHaveProperty('extended');
    expect(await ops(w.id)).toMatchObject([{ state, error_code: null }]);
  });

  it('waits on while it is paused, and is replaced once the key is on and the right day comes', async () => {
    const w = await waiting(25);
    await setAutoDelete(w.id, false);
    expect(await hourly(T0, w.id)).toMatchObject({ paused: 1 });
    await setAutoDelete(w.id);
    expect(await hourly(at(HOUR), w.id)).toMatchObject({ replaced: 0, created: 0 });
    expect(await ops(w.id)).toMatchObject([{ state: 'queued' }]);
    expect(await hourly(at(58 * DAY), w.id)).toMatchObject({ replaced: 1, created: 1 });
  });

  it('goes on when it is past its line, however long the workspace is kept by now', async () => {
    const w = await waiting(100);
    let stopped = false;
    const first = await runAt(w.opId, T0, {
      async afterLine() {
        if (stopped) return;
        stopped = true;
        await keepDays(w.id, 400);
        throw new Error('test stop after the line');
      },
    });
    expect(stopped).toBe(true);
    // The run after the stop carries it to its end: the longer days are not asked for any more.
    expect(first).toBe('done');
    expect((await operationRow(w.opId))?.error_code).toBeNull();
    expect(await untouched(w.id)).toBe(false);
  }, 60_000);
});

describe('a deletion whose workspace has no row any more', () => {
  it('has no day, is not gone, and every alert about deletions answers', async () => {
    const gone = newId();
    tenants.push(gone);
    for (const [state, reason, progress] of [
      ['queued', 'automatic', '{}'],
      ['cancelled', 'automatic', '{"waitingFor":"refunds"}'],
      ['failed', null, '{}'],
    ]) {
      await sql(
        `insert into platform.tenant_operations
           (id, tenant_id, kind, state, reason, progress, not_before, notice_sent_at)
         values ($1::uuid, $2::uuid, 'delete', $3, $4, $5::text::jsonb, $6, $7)`,
        [newId(), gone, state, reason, progress, at(DAY).toISOString(), at(-DAY).toISOString()],
      );
    }
    const rows = await sql(
      `select ${DELETE_AT_SQL} as day, ${GONE_SQL} as gone from platform.tenant_operations o
         left join platform.tenants t on t.id = o.tenant_id where o.tenant_id = $1::uuid`,
      [gone],
    );
    expect(rows).toEqual(Array.from({ length: 3 }, () => ({ day: null, gone: false })));
    for (const rule of [
      ...[DELETION_DUE_RULE, DELETION_UNTOLD_RULE, DELETION_WITHHELD_RULE],
      ...[DELETION_REFUNDS_RULE, DELETION_ADVERTISING_RULE, DELETION_STUCK_RULE],
    ]) {
      expect(await rule.evaluate({ now: T0, tenantIds: [gone] }), rule.code).toEqual([]);
    }
    // One without its switch in the way is named with the day it waits for, though nobody can be asked.
    await sql(
      `update platform.tenant_operations set reason = null where tenant_id = $1::uuid and state = 'queued'`,
      [gone],
    );
    const due = await DELETION_DUE_RULE.evaluate({ now: T0, tenantIds: [gone] });
    expect(due.map((c) => c.params)).toEqual([{ tenantId: gone, day: dayOf(at(DAY)) }]);
  });
});

describe('never earlier than told', () => {
  const call = async (path: string, input: object) => {
    const res = await app.call(path, input, owner.cookie);
    expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as Record<string, unknown>;
  };
  const ago = (days: number) => new Date(Math.floor(Date.now() / 1000) * 1000 - days * DAY);
  const dayFor = async (tenantId: string) =>
    Date.parse((await call('lifecycle.retention', { tenantId })).deleteAt as string);
  const reopen = async (tenantId: string) => {
    const { closedAt } = await call('tenants.get', { tenantId });
    return call('tenants.reopen', { tenantId, reason: 'asked', expectedClosedAt: closedAt });
  };

  it("opened again, staff's date given and cleared, and closed again: the day only moves later", async () => {
    const { tenantId } = await newTenant('edf', 'active');
    tenants.push(tenantId);
    const end = ago(60);
    await wasCustomer(tenantId, end);
    // Shut, never closed: from the day access ended.
    expect(await dayFor(tenantId)).toBe(end.getTime() + 90 * DAY);
    const closing = ago(20);
    await closeAt(tenantId, closing);
    const told = await dayFor(tenantId);
    expect(told).toBe(closing.getTime() + 90 * DAY);

    // Open again and shut, for its subscription is over: the days run from the closing, not from the end.
    expect(await reopen(tenantId)).toMatchObject({ status: 'active', shut: true });
    expect(await dayFor(tenantId)).toBe(told);

    const later = new Date(Date.now() + 5 * DAY).toISOString();
    await call('overrides.setStage', { tenantId, shutUntil: later, reason: 'one more week' });
    expect((await call('lifecycle.retention', { tenantId })).deleteAt).toBeNull();
    await call('overrides.setStage', { tenantId, shutUntil: null, reason: 'taken back' });
    expect(await dayFor(tenantId)).toBeGreaterThanOrEqual(told);

    await call('tenants.close', { tenantId });
    const again = await dayFor(tenantId);
    expect(again).toBeGreaterThanOrEqual(told);
    expect(again).toBeGreaterThanOrEqual(Date.now() - HOUR + 90 * DAY);
  });

  it('closed with 200 paid days left, opened and closed again: the day is the one he had been told', async () => {
    const { tenantId } = await newTenant('edi', 'active');
    tenants.push(tenantId);
    const last = ago(-200);
    await wasCustomer(tenantId, last);
    const told = last.getTime() + 90 * DAY;
    const keptUntil = async () => {
      const { keep } = (await call('tenants.get', { tenantId })).billing as {
        keep: { days: number; until: string };
      };
      return [keep.days, Date.parse(keep.until)];
    };
    expect(await keptUntil()).toEqual([90, told]);
    for (const _ of ['closed', 'closed again']) {
      await call('tenants.close', { tenantId });
      expect(await dayFor(tenantId)).toBe(told);
      expect(await keptUntil()).toEqual([90, told]);
      // Nobody can use it for that: closed is closed.
      expect((await call('overrides.get', { tenantId })).billing).toMatchObject({ stage: 'shut' });
      expect(await reopen(tenantId)).not.toHaveProperty('shut');
      expect((await call('lifecycle.retention', { tenantId })).deleteAt).toBeNull();
      expect(await keptUntil()).toEqual([90, told]);
    }
  });

  it('a closing dated before an earlier one does not bring the day forward', async () => {
    const { tenantId } = await newTenant('edg', 'active');
    tenants.push(tenantId);
    await wasCustomer(tenantId, ago(60));
    await closeAt(tenantId, ago(10));
    const told = await dayFor(tenantId);
    await reopen(tenantId);
    await closeAt(tenantId, ago(50));
    expect(await dayFor(tenantId)).toBe(told);
    // Nor does opening it once more lower what stands.
    await reopen(tenantId);
    expect(await dayFor(tenantId)).toBe(told);
  });

  it('the days of an open one that pays, or owes, are not counted', async () => {
    const { tenantId } = await newTenant('edh', 'active');
    tenants.push(tenantId);
    expect(await call('lifecycle.retention', { tenantId })).toMatchObject({
      closedKeepDays: 90,
      deleteAt: null,
    });
    await wasCustomer(tenantId, ago(3));
    await sql(
      `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, $2)
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [tenantId, ago(80).toISOString()],
    );
    // Shut for its debt, which began before its last paid day.
    expect((await call('overrides.get', { tenantId })).billing).toMatchObject({ stage: 'shut' });
    expect((await call('lifecycle.retention', { tenantId })).deleteAt).toBeNull();
    await setStatus(tenantId, 'closed');
    expect(await dayFor(tenantId)).toBeGreaterThan(Date.now() + 89 * DAY);
  });
});
