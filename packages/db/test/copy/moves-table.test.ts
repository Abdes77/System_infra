// The moves of tenants between databases (TS6DS01b, docs/design/part-30.md 3.5): the checks and
// grants of `platform.tenant_moves` (migration 3030), the functions the client API announces
// a move through, and the owner tools that leave a moving tenant alone (`src/move-guard.ts`):
// `pnpm db:logs switch`, `pnpm db:storage revert` and `pnpm feed:reset` (`pnpm db:online` is in
// ../migrate/online.test.ts). Everything runs in one scratch database, which is platform and tenant
// database in one: a move in a working state in the shared one would refuse other files' runs.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { main as feedReset } from '../../../../tools/db/feed-reset.mjs';
import { main as dbLogs } from '../../../../tools/db/logs.mjs';
import { main as dbStorage } from '../../../../tools/db/storage.mjs';
import type { MoveState, SqlRunner } from '../../src/contract.ts';
import { PlatformApiError } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  MOVING_STATES,
  movesInProgress,
  WINDOW_STATES,
  withToolLocks,
} from '../../src/move-guard.ts';
import { platformApi } from '../../src/platform-api.ts';
import { withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const STATES: readonly MoveState[] = [
  'scheduled',
  'copying',
  'ready',
  'read_only',
  'verifying',
  'switching',
  'switched',
  'cleaning',
  'done',
  'aborted',
  'failed',
];
const CLOSED: readonly MoveState[] = ['done', 'aborted', 'failed'];
const BEFORE_SWITCH = STATES.slice(0, 6);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const dbs = scratchDatabases('erp_ts6d_moves_');
let db: ScratchDb;
const as = <T>(role: 'client' | 'admin' | 'migrator', fn: (c: SqlRunner) => Promise<T>) =>
  withConn(role, 'platform', fn, db.env);
const api = (role: 'client' | 'admin' = 'client') => platformApi(role, db.env);

const codeOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: string; message?: string }) => String(e.code ?? e.message),
  );

/** A new active tenant of the scratch database, in `databaseId` and its region. */
async function newTenant(databaseId = 'main'): Promise<string> {
  const id = newId();
  await as('migrator', (c) =>
    c.query(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select $1::uuid, 'Move', $2, 'active', region, id, 'moves'
         from platform.databases where id = $3`,
      [id, `m${id.replaceAll('-', '').slice(-20)}`, databaseId],
    ),
  );
  return id;
}

interface MovePatch {
  state?: MoveState | 'gone';
  /** ms from now to the window (default two days). */
  windowIn?: number;
  windowAt?: Date;
  minutes?: number | null;
  /** ms since the move was made (default 0). */
  age?: number;
  sent?: boolean;
  reason?: string;
  to?: string;
}

/** Inserts a move of the tenant from `main` as `role`; its id. */
async function plant(
  tenantId: string,
  p: MovePatch = {},
  role: 'client' | 'admin' | 'migrator' = 'migrator',
): Promise<{ id: string; windowAt: Date }> {
  const id = newId();
  const windowAt = p.windowAt ?? new Date(Date.now() + (p.windowIn ?? 2 * DAY));
  await as(role, (c) =>
    c.query(
      `insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, state, window_at, expected_minutes,
          reason, notice_sent_at, created_at)
       values ($1::uuid, $2::uuid, 'main', $3, $4, $5::timestamptz, $6::int, $7,
               case when $8::boolean then now() end, $9::timestamptz)`,
      [
        id,
        tenantId,
        p.to ?? 'other',
        p.state ?? 'scheduled',
        windowAt.toISOString(),
        p.minutes === undefined ? 5 : p.minutes,
        p.reason ?? 'a secret reason',
        p.sent ?? false,
        new Date(Date.now() - (p.age ?? 0)).toISOString(),
      ],
    ),
  );
  return { id, windowAt };
}

const setState = (id: string, state: MoveState) =>
  as('migrator', (c) =>
    c.query('update platform.tenant_moves set state = $2 where id = $1::uuid', [id, state]),
  );
const sentAt = async (id: string): Promise<Date | null> => {
  const [row] = await as('migrator', (c) =>
    c.query<{ at: Date | null }>(
      'select notice_sent_at as at from platform.tenant_moves where id = $1::uuid',
      [id],
    ),
  );
  if (!row) throw new Error(`no move ${id}`);
  return row.at;
};

beforeAll(async () => {
  db = await dbs.createMigrated();
  // `db:logs switch` begins nothing while a database that is in use has no address. Of the rows that this
  // file adds, none has rows of a tenant: each one is this database once more.
  for (const id of ['OTHER', 'NA1', 'CA1']) {
    db.env[`MIGRATOR_TENANT_DATABASE_URL_${id}`] = db.env.MIGRATOR_TENANT_DATABASE_URL as string;
  }
  await as('migrator', async (c) => {
    await c.query(`insert into platform.plans (key, name) values ('moves', 'Moves')`);
    await c.query(
      `insert into platform.databases (id, region, state, accepts_new)
       select 'other', region, 'active', false from platform.databases where id = 'main'`,
    );
    // A database switched long ago: `db:logs switch` has no flag to set and nothing to wait for.
    await c.query(
      `insert into lifecycle.settings (key, value, updated_at)
       values ('logs', 'v2', now() - interval '1 day')
       on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`,
    );
  });
}, SCRATCH_TIMEOUT_MS);

afterEach(async () => {
  await as('migrator', async (c) => {
    await c.query('delete from platform.tenant_moves');
    await c.query(`update platform.tenants set status = 'closed', closed_at = now()`);
  });
});

describe('platform.tenant_moves (migration 3030)', () => {
  it('holds one open move per tenant; closed moves do not count', async () => {
    const a = await newTenant();
    const b = await newTenant();
    for (const state of CLOSED) await plant(a, { state });
    const open = await plant(a);
    for (const state of STATES) {
      const expected = CLOSED.includes(state) ? 'accepted' : '23505';
      expect(await codeOf(plant(a, { state })), state).toBe(expected);
    }
    await plant(b);
    await setState(open.id, 'done');
    expect(await codeOf(plant(a))).toBe('accepted');
  });

  it('refuses a state outside the list, a move to its own database, a short or long reason and an unknown tenant or database', async () => {
    const t = await newTenant();
    expect(await codeOf(plant(t, { state: 'gone' }))).toBe('23514');
    expect(await codeOf(plant(t, { to: 'main' }))).toBe('23514');
    expect(await codeOf(plant(t, { reason: 'ab' }))).toBe('23514');
    expect(await codeOf(plant(t, { reason: 'x'.repeat(501) }))).toBe('23514');
    expect(await codeOf(plant(t, { to: 'nowhere' }))).toBe('23503');
    expect(await codeOf(plant(newId()))).toBe('23503');
    for (const reason of ['abc', 'x'.repeat(500)]) {
      expect(await codeOf(plant(t, { reason, state: 'done' }))).toBe('accepted');
    }
  });

  it('is closed to erp_client and open to erp_admin; nobody else may run the functions', async () => {
    const t = await newTenant();
    const { id } = await plant(t);
    for (const text of [
      'select id from platform.tenant_moves',
      `update platform.tenant_moves set state = 'done'`,
      'delete from platform.tenant_moves',
    ]) {
      expect(await codeOf(as('client', (c) => c.query(text))), text).toBe('42501');
    }
    expect(await codeOf(plant(t, { state: 'done' }, 'client'))).toBe('42501');
    expect(await codeOf(plant(t, { state: 'done' }, 'admin'))).toBe('accepted');
    const changed = await as('admin', (c) =>
      c.query(`update platform.tenant_moves set error = 'x' where id = $1::uuid returning id`, [
        id,
      ]),
    );
    expect(changed).toEqual([{ id }]);
    const grants = await as('migrator', (c) =>
      c.query<{ name: string; grantees: string }>(
        `select p.proname::text as name,
                (select string_agg(case a.grantee when 0 then 'public'
                                     else a.grantee::regrole::text end, ',' order by 1)
                   from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where a.grantee <> p.proowner) as grantees
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname like 'tenant\\_move%' order by 1`,
      ),
    );
    expect(grants.map((g) => [g.name, g.grantees.split(',').sort()])).toEqual([
      ['tenant_move_notice', ['erp_admin', 'erp_client']],
      ['tenant_move_notice_sent', ['erp_admin', 'erp_client']],
      ['tenant_moves_due_notices', ['erp_admin', 'erp_client']],
      ['tenant_moves_due_notices_region', ['erp_admin', 'erp_client']],
    ]);
  });
});

describe('platform_api.tenant_move_notice', () => {
  it('answers the window, the minutes and the state for its tenant only, nothing else of the move', async () => {
    const a = await newTenant();
    const b = await newTenant();
    const { windowAt } = await plant(a, { windowIn: HOUR, minutes: 7 });
    for (const role of ['client', 'admin'] as const) {
      expect(await api(role).tenant_move_notice(a)).toEqual({
        windowAt,
        expectedMinutes: 7,
        state: 'scheduled',
      });
      expect(await api(role).tenant_move_notice(b)).toBeNull();
      expect(await api(role).tenant_move_notice(newId())).toBeNull();
    }
    const [raw] = await as('client', (c) =>
      c.query('select * from platform_api.tenant_move_notice($1::uuid)', [a]),
    );
    expect(Object.keys(raw ?? {}).sort()).toEqual(['expected_minutes', 'state', 'window_at']);
  });

  it('starts 24 hours before the window', async () => {
    const early = await newTenant();
    const near = await newTenant();
    await plant(early, { windowIn: DAY + 60_000 });
    await plant(near, { windowIn: DAY - 60_000, minutes: null });
    expect(await api().tenant_move_notice(early)).toBeNull();
    expect(await api().tenant_move_notice(near)).toMatchObject({ expectedMinutes: null });
  });

  it('stays until the switch and is gone from switched on', async () => {
    const t = await newTenant();
    // A window that has begun: the notice stays while the tenant is read-only.
    const { id } = await plant(t, { windowIn: -60_000 });
    for (const state of STATES) {
      await setState(id, state);
      const notice = await api().tenant_move_notice(t);
      expect(notice?.state ?? null, state).toBe(BEFORE_SWITCH.includes(state) ? state : null);
    }
  });
});

describe('platform_api.tenant_moves_due_notices and tenant_move_notice_sent', () => {
  const dueIds = async (limit = 100) =>
    (await api().tenant_moves_due_notices(limit)).map((d) => d.id);

  it('lists the moves to announce, the oldest window first, with ids, window and minutes only', async () => {
    const [a, b, c] = [await newTenant(), await newTenant(), await newTenant()];
    const late = await plant(a, { windowIn: 3 * DAY, minutes: 9 });
    const soon = await plant(b, { windowIn: DAY, state: 'copying' });
    const middle = await plant(c, { windowIn: 2 * DAY, state: 'ready' });
    const due = await api().tenant_moves_due_notices(100);
    expect(due.map((d) => d.id)).toEqual([soon.id, middle.id, late.id]);
    expect(due[2]).toEqual({
      id: late.id,
      tenantId: a,
      windowAt: late.windowAt,
      expectedMinutes: 9,
    });
    expect(await dueIds(1)).toEqual([soon.id]);
    const [raw] = await as('client', (q) =>
      q.query('select * from platform_api.tenant_moves_due_notices(1)'),
    );
    expect(Object.keys(raw ?? {}).sort()).toEqual([
      'expected_minutes',
      'id',
      'tenant_id',
      'window_at',
    ]);
  });

  it('leaves out a sent one, a passed window and every state from read_only on', async () => {
    const [sent, passed, t] = [await newTenant(), await newTenant(), await newTenant()];
    await plant(sent, { sent: true });
    await plant(passed, { windowIn: -1000 });
    const { id } = await plant(t);
    for (const state of STATES) {
      await setState(id, state);
      const due = ['scheduled', 'copying', 'ready'].includes(state) ? [id] : [];
      expect(await dueIds(), state).toEqual(due);
    }
  });

  it('holds a move without its minutes back for an hour, then announces it without', async () => {
    const [young, old] = [await newTenant(), await newTenant()];
    await plant(young, { minutes: null, age: HOUR - 60_000 });
    const { id } = await plant(old, { minutes: null, age: HOUR + 60_000 });
    const due = await api().tenant_moves_due_notices(100);
    expect(due).toMatchObject([{ id, expectedMinutes: null }]);
  });

  it('refuses a limit outside 1 to 100 with INVALID_LIMIT', async () => {
    for (const limit of [0, -1, 101, null as unknown as number]) {
      const call = api().tenant_moves_due_notices(limit);
      await expect(call, String(limit)).rejects.toBeInstanceOf(PlatformApiError);
      expect(await codeOf(api().tenant_moves_due_notices(limit)), String(limit)).toBe(
        'INVALID_LIMIT',
      );
    }
  });

  it('for one region: the same rows, order and limit, only of the tenants that region serves', async () => {
    db.psql(
      `insert into platform.databases (id, region) values ('na1', 'na'), ('ca1', 'ca')
       on conflict (id) do nothing`,
    );
    const [e1, e2, n, c, sent] = [
      await newTenant(),
      await newTenant(),
      await newTenant('na1'),
      await newTenant('ca1'),
      await newTenant('na1'),
    ];
    const near = await plant(n, { windowIn: HOUR });
    const nearer = await plant(c, { windowIn: HOUR / 2, minutes: null, age: HOUR + 60_000 });
    const far = await plant(e1, { windowIn: 3 * DAY, minutes: 9 });
    const middle = await plant(e2, { windowIn: 2 * DAY });
    await plant(sent, { sent: true });
    for (const role of ['client', 'admin'] as const) {
      const of = (region: string, limit = 100) =>
        api(role).tenant_moves_due_notices_region(region, limit);
      expect(await of('eu')).toEqual([
        { id: middle.id, tenantId: e2, windowAt: middle.windowAt, expectedMinutes: 5 },
        { id: far.id, tenantId: e1, windowAt: far.windowAt, expectedMinutes: 9 },
      ]);
      expect((await of('eu', 1)).map((d) => d.id)).toEqual([middle.id]);
      // `na` serves `ca`; `ca` itself serves nobody, and neither does a region nobody has.
      expect((await of('na')).map((d) => d.id)).toEqual([nearer.id, near.id]);
      expect(await of('ca')).toEqual([]);
      expect(await of('nowhere')).toEqual([]);
      expect(await of(null as unknown as string)).toEqual([]);
    }
    // The old one, which a release that still runs calls, has them all.
    expect(await dueIds()).toEqual([nearer.id, near.id, middle.id, far.id]);
    for (const limit of [0, 101, null as unknown as number]) {
      expect(await codeOf(api().tenant_moves_due_notices_region('eu', limit)), String(limit)).toBe(
        'INVALID_LIMIT',
      );
    }
  });

  it('marks the announced window once, and leaves a rescheduled move due', async () => {
    const t = await newTenant();
    const { id, windowAt } = await plant(t);
    const [read] = await api().tenant_moves_due_notices(100);
    // Rescheduled between the read and the mark: the new window is not announced yet.
    const moved = new Date(windowAt.getTime() + HOUR);
    const reschedule = (at: Date) =>
      as('migrator', (c) =>
        c.query('update platform.tenant_moves set window_at = $2::timestamptz where id = $1', [
          id,
          at.toISOString(),
        ]),
      );
    await reschedule(moved);
    await api().tenant_move_notice_sent(id, read?.windowAt as Date);
    expect(await sentAt(id)).toBeNull();
    expect(await api().tenant_moves_due_notices(100)).toMatchObject([{ id, windowAt: moved }]);
    // Another move's id marks nothing.
    await api().tenant_move_notice_sent(newId(), moved);
    expect(await sentAt(id)).toBeNull();

    await api().tenant_move_notice_sent(id, moved);
    const first = await sentAt(id);
    expect(first).not.toBeNull();
    expect(await dueIds()).toEqual([]);
    await api().tenant_move_notice_sent(id, moved);
    expect(await sentAt(id)).toEqual(first);
  });

  it('marks a window with microseconds, which a JavaScript date cannot hold', async () => {
    const t = await newTenant();
    const { id } = await plant(t);
    await as('migrator', (c) =>
      c.query(
        `update platform.tenant_moves
            set window_at = date_trunc('second', window_at) + interval '123456 microseconds'
          where id = $1::uuid`,
        [id],
      ),
    );
    const [due] = await api().tenant_moves_due_notices(1);
    await api().tenant_move_notice_sent(id, due?.windowAt as Date);
    expect(await sentAt(id)).not.toBeNull();
  });
});

describe('the owner tools wait for a move (move-guard.ts)', () => {
  type Tool = (
    argv: string[],
    io: { out: (l: string) => void; err: (l: string) => void },
    env: Record<string, string>,
  ) => Promise<number>;
  async function run(tool: unknown, argv: string[]) {
    const out: string[] = [];
    const err: string[] = [];
    const code = await (tool as Tool)(
      argv,
      { out: (l) => out.push(l), err: (l) => err.push(l) },
      db.env,
    );
    return { code, out, err };
  }
  const inTenant = <T>(tenantId: string, fn: (c: SqlRunner) => Promise<T>) =>
    withConn(
      'migrator',
      'tenant',
      async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        const result = await fn(c);
        await c.query('commit');
        return result;
      },
      db.env,
    );
  const epochOf = async (tenantId: string): Promise<number> => {
    const [row] = await inTenant(tenantId, (c) =>
      c.query<{ epoch: string }>(
        'select epoch::text as epoch from tenant.change_feed_epoch where tenant_id = $1::uuid',
        [tenantId],
      ),
    );
    return Number(row?.epoch ?? 1);
  };

  it('movesInProgress names the moves from copying to switching, of every tenant or of one', async () => {
    const [a, b] = [await newTenant(), await newTenant()];
    const ofA = await plant(a);
    const ofB = await plant(b, { state: 'copying' });
    for (const state of STATES) {
      await setState(ofA.id, state);
      const working = (MOVING_STATES as readonly string[]).includes(state);
      const one = working ? [{ id: ofA.id, tenantId: a, state }] : [];
      expect(await as('migrator', (c) => movesInProgress(c, a)), state).toEqual(one);
      const all = await as('migrator', (c) => movesInProgress(c));
      expect(all, state).toEqual([...one, { id: ofB.id, tenantId: b, state: 'copying' }]);
    }
    expect(MOVING_STATES).toEqual(['copying', 'ready', 'read_only', 'verifying', 'switching']);
  });

  it('a platform database without the table has no move', async () => {
    const older = await as('migrator', async (c) => {
      await c.query('begin');
      await c.query('drop table platform.tenant_moves');
      const moves = await movesInProgress(c);
      await c.query('rollback');
      return moves;
    });
    expect(older).toEqual([]);
  });

  it('withToolLocks answers the move that refuses one tenant or null', async () => {
    const [a, b] = [await newTenant(), await newTenant()];
    const { id } = await plant(a, { state: 'ready' });
    const found = await withToolLocks(db.env, {}, async (guarded) => {
      const moveOf = async (t: string) => (await guarded(t, async () => {})).refused?.move ?? null;
      return [await moveOf(a), await moveOf(b)];
    });
    expect(found).toEqual([{ id, tenantId: a, state: 'ready' }, null]);
  });

  it('db:storage revert refuses a moving tenant by name, in every working state', async () => {
    const t = await newTenant();
    const { id } = await plant(t);
    for (const state of STATES) {
      await setState(id, state);
      const r = await run(dbStorage, ['revert', '--tenant', t]);
      if ((MOVING_STATES as readonly string[]).includes(state)) {
        expect(r, state).toEqual({
          code: 1,
          out: [],
          err: [
            `db:storage: tenant ${t}: refused: its move ${id} is in state ${state}; run this again when the move has ended`,
          ],
        });
      } else {
        expect([r.code, r.err], state).toEqual([0, []]);
      }
    }
  });

  it('feed:reset --tenant refuses in the window only: a tenant that is being copied is raised', async () => {
    const t = await newTenant();
    const { id } = await plant(t);
    for (const state of STATES) {
      await setState(id, state);
      const before = await epochOf(t);
      const r = await run(feedReset, ['--tenant', t]);
      if ((WINDOW_STATES as readonly string[]).includes(state)) {
        expect(r.code, state).toBe(1);
        expect(r.out, state).toEqual(['feed:reset 0 tenants']);
        expect(r.err[0], state).toContain(
          `tenant ${t}: refused: its move ${id} is in state ${state}`,
        );
        expect(await epochOf(t), state).toBe(before);
      } else {
        expect([r.code, r.err], state).toEqual([0, []]);
        expect(await epochOf(t), state).toBe(before + 1);
      }
    }
  });

  it('feed:reset --all skips the tenant in its window, raises the others and exits 1', async () => {
    const [moving, copied, still] = [await newTenant(), await newTenant(), await newTenant()];
    await plant(moving, { state: 'verifying' });
    await plant(copied, { state: 'copying' });
    const r = await run(feedReset, ['--all']);
    expect(r.code).toBe(1);
    expect(r.out).toHaveLength(3);
    expect(r.out.at(-1)).toBe('feed:reset 2 tenants');
    expect(r.err).toEqual([
      expect.stringContaining(`tenant ${moving}: refused: `),
      'feed:reset: 1 tenant(s) failed',
    ]);
    expect([await epochOf(moving), await epochOf(copied), await epochOf(still)]).toEqual([1, 2, 2]);
  });

  it('db:logs switch leaves a moving tenant out with a line, switches the others and exits 1', async () => {
    const tenants: string[] = [];
    // One tenant per state, each with one row in the old audit table.
    for (const state of STATES) {
      const t = await newTenant();
      tenants.push(t);
      await plant(t, { state });
      await inTenant(t, (c) =>
        c.query(
          `insert into tenant.audit_log (tenant_id, id, action, object_kind, object_id)
           values ($1::uuid, $2::uuid, 'test.create', 'test', $2)`,
          [t, newId()],
        ),
      );
    }
    const oldRows = async (t: string) => {
      const [row] = await inTenant(t, (c) =>
        c.query<{ n: number }>(
          'select count(*)::int as n from tenant.audit_log where tenant_id = $1::uuid',
          [t],
        ),
      );
      return row?.n;
    };
    const r = await run(dbLogs, ['switch']);
    expect(r.code).toBe(1);
    expect(r.err).toEqual(['db:logs: 5 tenant(s) skipped while they are being moved']);
    expect(r.out.at(-1)).toContain('6 tenant(s): copied 6, deleted 6, mismatched 0');
    for (const [i, state] of STATES.entries()) {
      const t = tenants[i] as string;
      const skipped = (MOVING_STATES as readonly string[]).includes(state);
      const lines = r.out.filter((l) => l.startsWith(`tenant ${t}: skipped: `));
      expect(lines, state).toHaveLength(skipped ? 1 : 0);
      expect(await oldRows(t), state).toBe(skipped ? 1 : 0);
    }
    // The moves have ended: the same command switches the rest and exits 0.
    await as('migrator', (c) => c.query(`update platform.tenant_moves set state = 'done'`));
    const again = await run(dbLogs, ['switch']);
    expect([again.code, again.err]).toEqual([0, []]);
    expect(again.out.at(-1)).toContain('5 tenant(s): copied 5, deleted 5, mismatched 0');
  });
});
