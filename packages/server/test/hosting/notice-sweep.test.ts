// The sweep `hosting-notice` (docs/design/part-30.md 2.22): each due move is announced by one event
// in the tenant of that move, which its handler makes one mail per admin; what a stop, a
// reschedule, a failing tenant and a second process change about that. The database is this file's
// own, so the sweep runs with its real platform functions, cursor and limit; a case gives each
// "process" a memory of its own and moves the clock on by hand.
import { type OutboxHandler, platformApi, processOutbox, rescheduleTenantMove } from '@erp/db';
import { closedQueueEnv, createTestTenant } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { type Budget, jobs, outboxHandlers } from '../../src/cron.ts';
import {
  HOSTING_MOVE_SCHEDULED,
  HOSTING_NOTICE_BATCH,
  HOSTING_NOTICE_CURSOR,
  HOSTING_NOTICE_EVERY_MS,
  HOSTING_NOTICE_JOB,
  type HostingNoticeOptions,
  hostingNoticeMemory,
  hostingNoticeSweepJob,
} from '../../src/hosting/notice-sweep.ts';
import { testApp } from '../../src/testing.ts';
import { ROLE_IDS, type Workspace } from '../procedures/support.ts';
import {
  HOUR,
  hostingWorld,
  MINUTE,
  onPlatform,
  type PlantedMove,
  plantMove,
  removeMoves,
  setHosting,
} from './support.ts';

const world = hostingWorld('sweep');
const started = Date.now();
const actor = { userId: null, staffId: null, requestId: 'hosting-notice-sweep-test' };
/** The id the route happens to call the job with; no tenant has it. */
const ANY_TENANT = '0a1b2c3d-0000-4000-8000-00000000abcd';

/** The clock of the runs: each case starts past the cursor of the one before. */
let clock = Date.now();
const later = (ms = HOSTING_NOTICE_EVERY_MS) => {
  clock += ms;
};

beforeAll(async () => {
  // A second admin in A.
  await setUserRoles(world.a.db, actor, world.a.mover.userId, [ROLE_IDS.viewer, ROLE_IDS.admin]);
});
afterEach(async () => {
  await removeMoves();
  later();
});

const budget = (ms = 50_000): Budget => ({ remainingMs: () => ms, expired: () => ms <= 0 });

/** One process: `run()` is one call of the route a minute after the last one of any process. */
function sweeper(options: HostingNoticeOptions = {}) {
  const lines: string[] = [];
  const job = hostingNoticeSweepJob({
    now: () => new Date(clock),
    memory: hostingNoticeMemory(),
    log: (line) => lines.push(line),
    ...options,
  });
  return { lines, run: (b = budget()) => job.run(ANY_TENANT, b) };
}

type Notice = { moveId: string; windowAt: string; expectedMinutes: number | null };
const listed = <T>(sql: string): T[] => JSON.parse(world.db.psql(sql) || '[]') as T[];
/** The events of a move, and the tenants they are in, oldest first (either outbox). */
const eventsOf = (move: PlantedMove) =>
  listed<{ tenantId: string; payload: Notice }>(
    `select json_agg(json_build_object('tenantId', o.tenant_id, 'payload', o.payload) order by o.id)
       from (select id, tenant_id, topic, payload from tenant.outbox
             union all select id, tenant_id, topic, payload from tenant.outbox_v2) o
      where o.topic = '${HOSTING_MOVE_SCHEDULED}' and o.payload::text like '%${move.id}%'`,
  );
const auditsOf = (move: PlantedMove) =>
  listed<Record<string, unknown>>(
    `select json_agg(json_build_object('tenantId', a.tenant_id, 'kind', a.object_kind,
              'user', a.actor_user_id, 'staff', a.actor_staff_id, 'detail', a.detail) order by a.id)
       from (select id, tenant_id, action, object_kind, object_id, actor_user_id, actor_staff_id,
                    detail from tenant.audit_log
             union all
             select id, tenant_id, action, object_kind, object_id, actor_user_id, actor_staff_id,
                    detail from tenant.audit_log_v2) a
      where a.action = '${HOSTING_MOVE_SCHEDULED}' and a.object_id = '${move.id}'`,
  );
const marked = async (move: PlantedMove): Promise<boolean> => {
  const rows = await onPlatform((c) =>
    c.query<{ sent: boolean }>(
      `select notice_sent_at is not null as sent from platform.tenant_moves where id = $1::uuid`,
      [move.id],
    ),
  );
  return rows[0]?.sent === true;
};

/** Delivers the events of a workspace and counts its mails about the window, per admin. */
async function mails(ws: Workspace, windowAt: Date): Promise<number[]> {
  const topic = HOSTING_MOVE_SCHEDULED;
  const handlers = { [topic]: outboxHandlers[topic] as OutboxHandler };
  expect((await processOutbox({ handlers, tenantId: ws.tenantId })).failed).toBe(0);
  const at = `${windowAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  const people = ws === world.a ? [ws.members.admin, ws.mover] : [ws.members.admin];
  return Promise.all(
    [...people, ws.members.viewer].map(
      async ({ email }) =>
        (await readFakeInboxSince(email, started)).filter((m) => m.subject.includes(at)).length,
    ),
  );
}
/** One mail for each admin of A, none for its viewer; the same of B. */
const ONCE = { a: [1, 1, 0], b: [1, 0] };
const NONE = { a: [0, 0, 0], b: [0, 0] };

const rescheduled = async (move: PlantedMove, windowIn: number): Promise<PlantedMove> => {
  const windowAt = new Date(Date.now() + windowIn);
  const result = await onPlatform((c) => rescheduleTenantMove(c, { id: move.id, windowAt }));
  expect(result).toEqual({ id: move.id });
  return { ...move, windowAt };
};

describe('the jobs of the every-minute sweep', () => {
  it('have the entry after the advertising managers and before the rates', () => {
    const names = jobs.map((j) => j.name);
    expect(HOSTING_NOTICE_JOB).toBe('hosting-notice');
    expect(names.slice(-3)).toEqual(['ads-managers', HOSTING_NOTICE_JOB, 'money-rates-fetch']);
  });
});

describe('hostingNoticeSweepJob', () => {
  it('writes one event and one audit row in the tenant of the move, and each admin gets one mail', async () => {
    const a = await plantMove(world.a.tenantId, 50 * HOUR, { minutes: 12 });
    const b = await plantMove(world.b.tenantId, 51 * HOUR, { minutes: null, age: 2 * HOUR });
    const p = sweeper();
    await p.run();
    expect(p.lines).toEqual([]);
    for (const [move, expectedMinutes] of [
      [a, 12],
      [b, null],
    ] as const) {
      const notice = { moveId: move.id, windowAt: move.windowAt.toISOString(), expectedMinutes };
      expect(eventsOf(move)).toEqual([{ tenantId: move.tenantId, payload: notice }]);
      expect(auditsOf(move)).toEqual([
        { tenantId: move.tenantId, kind: 'tenant_move', user: null, staff: null, detail: notice },
      ]);
      expect(await marked(move)).toBe(true);
    }
    expect(await mails(world.a, a.windowAt)).toEqual(ONCE.a);
    expect(await mails(world.b, b.windowAt)).toEqual(ONCE.b);
    // Nobody hears of the other's move.
    expect(await mails(world.a, b.windowAt)).toEqual(NONE.a);
    expect(await mails(world.b, a.windowAt)).toEqual(NONE.b);

    later();
    await p.run();
    expect(eventsOf(a)).toHaveLength(1);
    expect(eventsOf(b)).toHaveLength(1);
    expect(await mails(world.a, a.windowAt)).toEqual(ONCE.a);
  });

  it('waits an hour for the minutes of a move', async () => {
    const move = await plantMove(world.a.tenantId, 52 * HOUR, { minutes: null });
    await sweeper().run();
    expect(eventsOf(move)).toEqual([]);
    expect(await marked(move)).toBe(false);
  });

  it('asks the database nothing for a minute, and another process only reads the cursor', async () => {
    const calls: string[] = [];
    const real = platformApi();
    const platform: HostingNoticeOptions['platform'] = {
      job_cursor_get: (name) => {
        calls.push(`get ${name}`);
        return real.job_cursor_get(name);
      },
      job_cursor_set: (name, value) => {
        calls.push(`set ${name}`);
        return real.job_cursor_set(name, value);
      },
      tenant_moves_due_notices_region: (region, limit) => {
        calls.push(`due ${region} ${limit}`);
        return real.tenant_moves_due_notices_region(region, limit);
      },
      tenant_move_notice_sent: (id, at) => real.tenant_move_notice_sent(id, at),
    };
    const [get, set] = [`get ${HOSTING_NOTICE_CURSOR}`, `set ${HOSTING_NOTICE_CURSOR}`];
    const p = sweeper({ platform });
    await p.run();
    expect(calls).toEqual([get, set, 'due eu 50']);
    await p.run();
    later(HOSTING_NOTICE_EVERY_MS - 1);
    await p.run();
    expect(calls).toHaveLength(3);
    const other = sweeper({ platform });
    await other.run();
    await other.run();
    expect(calls.slice(3)).toEqual([get]);
    later(1);
    await p.run();
    expect(calls.slice(4)).toEqual([get, set, 'due eu 50']);
    // Too little time left: nothing is asked.
    later();
    await p.run(budget(1_000));
    expect(calls).toHaveLength(7);
  });

  it('a stop between the event and the mark: a second event, still one mail', async () => {
    const move = await plantMove(world.a.tenantId, 53 * HOUR);
    const real = platformApi();
    let stops = 1;
    const p = sweeper({
      platform: {
        ...real,
        tenant_move_notice_sent: async (id, at) => {
          if (stops-- > 0) throw new Error('stopped with a secret text');
          await real.tenant_move_notice_sent(id, at);
        },
      },
    });
    await p.run();
    expect(p.lines).toEqual([`hosting.notice_failed tenant ${move.tenantId}: Error`]);
    expect(await marked(move)).toBe(false);
    expect(await mails(world.a, move.windowAt)).toEqual(ONCE.a);
    later();
    await p.run();
    expect(eventsOf(move)).toHaveLength(2);
    expect(await marked(move)).toBe(true);
    expect(await mails(world.a, move.windowAt)).toEqual(ONCE.a);
  });

  it('a move that gets another window is announced again', async () => {
    const move = await plantMove(world.a.tenantId, 54 * HOUR);
    const p = sweeper();
    await p.run();
    const moved = await rescheduled(move, 78 * HOUR);
    later();
    await p.run();
    expect(eventsOf(move).map((e) => e.payload.windowAt)).toEqual([
      move.windowAt.toISOString(),
      moved.windowAt.toISOString(),
    ]);
    expect(await marked(move)).toBe(true);
    expect(await mails(world.a, move.windowAt)).toEqual(ONCE.a);
    expect(await mails(world.a, moved.windowAt)).toEqual(ONCE.a);
  });

  it('also when it gets it between the event and the mark', async () => {
    const move = await plantMove(world.a.tenantId, 55 * HOUR);
    const real = platformApi();
    let moved = move;
    const p = sweeper({
      platform: {
        ...real,
        tenant_move_notice_sent: async (id, at) => {
          if (moved === move) moved = await rescheduled(move, 79 * HOUR);
          await real.tenant_move_notice_sent(id, at);
        },
      },
    });
    await p.run();
    expect(p.lines).toEqual([]);
    expect(await marked(move)).toBe(false);
    later();
    await p.run();
    expect(eventsOf(move).map((e) => e.payload.windowAt)).toEqual([
      move.windowAt.toISOString(),
      moved.windowAt.toISOString(),
    ]);
    expect(await marked(move)).toBe(true);
    expect(await mails(world.a, moved.windowAt)).toEqual(ONCE.a);
  });

  it('a tenant that refuses the write and one whose database does not answer are one line each; the next is told', async () => {
    const [closed] = Object.values(closedQueueEnv());
    vi.stubEnv('CLIENT_TENANT_DATABASE_URL_GONE', closed as string);
    world.db.psql(
      `insert into platform.databases (id, region, accepts_new)
       select 'gone', region, false from platform.databases where id = 'main'`,
    );
    const { tenantId } = await createTestTenant({ subdomain: 'gone' });
    world.db.psql(`update platform.tenants set database_id = 'gone' where id = '${tenantId}'`);
    const silent = await plantMove(tenantId, 56 * HOUR, { from: 'gone' });
    const refused = await plantMove(world.a.tenantId, 57 * HOUR);
    const next = await plantMove(world.b.tenantId, 58 * HOUR);
    const p = sweeper();
    await setHosting(world.a.tenantId, 'read_only');
    try {
      await p.run();
    } finally {
      await setHosting(world.a.tenantId, null);
    }
    expect(p.lines).toEqual([
      `hosting.notice_failed tenant ${tenantId}: ECONNREFUSED`,
      `hosting.notice_failed tenant ${world.a.tenantId}: TENANT_MOVING`,
    ]);
    expect(await marked(silent)).toBe(false);
    expect(await marked(refused)).toBe(false);
    expect(eventsOf(refused)).toEqual([]);
    expect(await marked(next)).toBe(true);
    expect(await mails(world.b, next.windowAt)).toEqual(ONCE.b);
    // Once the workspace can be written again, it is told.
    later();
    await p.run();
    expect(await marked(refused)).toBe(true);
    expect(await mails(world.a, refused.windowAt)).toEqual(ONCE.a);
  });

  it('a tenant that uses up the time of a run comes last in the next one', async () => {
    const slow = await plantMove(world.a.tenantId, 59 * HOUR);
    const next = await plantMove(world.b.tenantId, 60 * HOUR);
    const p = sweeper();
    await setHosting(world.a.tenantId, 'read_only');
    try {
      // Enough for the start and for one move.
      for (const move of [slow, next]) {
        let asked = 0;
        const oneMove: Budget = {
          remainingMs: () => (asked++ < 2 ? 50_000 : 0),
          expired: () => false,
        };
        await p.run(oneMove);
        expect(await marked(move)).toBe(move === next);
        later();
      }
      expect(p.lines).toHaveLength(1);
    } finally {
      await setHosting(world.a.tenantId, null);
    }
  });

  it('fifty nearer moves of another region, which its own deployment does not take, hold back no notice of this one', async () => {
    // 50 tenants that `na` serves, each with a due move whose window is before the one of A.
    world.db.psql(
      `insert into platform.databases (id, region, accepts_new) values ('far', 'na', true);
       insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         select gen_random_uuid(), 'Far', 'far' || n, 'active', 'na', 'far', 'standard'
           from generate_series(1, ${HOSTING_NOTICE_BATCH}) n;
       insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, window_at, expected_minutes, reason)
         select gen_random_uuid(), id, 'far', 'other', now() + interval '1 hour', 5, 'a test'
           from platform.tenants where database_id = 'far'`,
    );
    const move = await plantMove(world.a.tenantId, 63 * HOUR);
    const p = sweeper();
    try {
      await p.run();
      expect(p.lines).toEqual([]);
      expect(eventsOf(move)).toHaveLength(1);
      expect(await marked(move)).toBe(true);
      expect(await mails(world.a, move.windowAt)).toEqual(ONCE.a);
      // Those of the other region wait for their own deployment.
      expect(
        await onPlatform((c) =>
          c.query(
            `select count(*)::int as due from platform.tenant_moves
              where from_database_id = 'far' and notice_sent_at is null`,
          ),
        ),
      ).toEqual([{ due: HOSTING_NOTICE_BATCH }]);
    } finally {
      world.db.psql(
        `delete from platform.tenant_moves where from_database_id = 'far';
         delete from platform.tenants where database_id = 'far';
         delete from platform.databases where id = 'far'`,
      );
    }
  });

  it('two runs at once: one of a process does the work, two processes send one mail', async () => {
    const first = await plantMove(world.a.tenantId, 61 * HOUR);
    const p = sweeper();
    await Promise.all([p.run(), p.run()]);
    expect(eventsOf(first)).toHaveLength(1);
    expect(await mails(world.a, first.windowAt)).toEqual(ONCE.a);

    later();
    const both = await rescheduled(first, 85 * HOUR);
    const others = [sweeper(), sweeper()];
    await Promise.all(others.map((o) => o.run()));
    expect(others.flatMap((o) => o.lines)).toEqual([]);
    const announced = eventsOf(first).slice(1);
    expect([1, 2]).toContain(announced.length);
    expect(new Set(announced.map((e) => e.payload.windowAt))).toEqual(
      new Set([both.windowAt.toISOString()]),
    );
    expect(await marked(first)).toBe(true);
    expect(await mails(world.a, both.windowAt)).toEqual(ONCE.a);
  });

  it('a platform function that fails is one line, and the next turn tries again', async () => {
    const real = platformApi();
    let fails = true;
    const move = await plantMove(world.b.tenantId, 62 * HOUR);
    const p = sweeper({
      platform: {
        ...real,
        tenant_moves_due_notices_region: async (region, limit) => {
          if (fails) throw new Error('no answer');
          return real.tenant_moves_due_notices_region(region, limit);
        },
      },
    });
    await p.run();
    expect(p.lines).toEqual(['hosting.notice_failed platform: Error']);
    fails = false;
    later();
    await p.run();
    expect(await marked(move)).toBe(true);
  });
});

describe('a move with 0 hours of notice', () => {
  const noticeOf = async () =>
    (await testApp().as(world.a.members.viewer.session, world.a.host).call('hosting.notice')).data;

  it('is announced like any other while its window is ahead', async () => {
    const move = await plantMove(world.a.tenantId, 30 * MINUTE, { noticeHours: 0 });
    await sweeper().run();
    expect(eventsOf(move)).toHaveLength(1);
    expect(await marked(move)).toBe(true);
    expect(await mails(world.a, move.windowAt)).toEqual(ONCE.a);
    expect(await noticeOf()).toEqual({
      windowAt: move.windowAt.toISOString(),
      expectedMinutes: 5,
      state: 'scheduled',
    });
  });

  it('is not mailed once its window has passed, and hosting.notice still answers', async () => {
    const move = await plantMove(world.a.tenantId, -MINUTE, { noticeHours: 0, state: 'ready' });
    await sweeper().run();
    expect(eventsOf(move)).toEqual([]);
    expect(await marked(move)).toBe(false);
    expect(await mails(world.a, move.windowAt)).toEqual(NONE.a);
    expect(await noticeOf()).toMatchObject({ state: 'ready' });
  });
});
