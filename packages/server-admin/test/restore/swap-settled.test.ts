// A restore run ends `failed` only when its swap is known not to have been applied, and a run whose
// swap was applied always narrows the access and ends the sessions, whoever works on it. One
// capture (tag `admin-restore-settled`) and one tenant per case. Every tenant has one record at the
// restore point that is deleted after it, and a member who joined after it and is signed in: after
// a restore the record is there, the member and the session are gone.
import { AUDIT_LOG_SOURCE, getTenantDb, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RESTORE_SOURCE_REFUSED_RULE } from '../../src/lifecycle/alert-rules.ts';
import {
  type AdvanceOptions,
  advanceRun,
  cancelRun,
  failRun,
  LEASE_SECONDS,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { registerRestoreReplay } from '../../src/restore/replay.ts';
import { type RestoreSource, RestoreSourceError } from '../../src/restore/source.ts';
import { LOCK_WRITERS } from '../../src/restore/versions.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import {
  appliedEntries,
  backendOf,
  onTenant,
  stagePages,
  targetOf,
  waiterOf,
} from './swap-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const kit = restoreKit('admin-restore-settled');
const CASE_MS = 120_000;

interface Case extends RestoreTestTenant {
  table: string;
  lateUser: string;
  lateMember: string;
}
const LABELS = 'ta tb tc td te tf tg th ti tj tk tl tm tn to tp tq tr ts tu tv tw'.split(' ');
const cases = new Map<string, Case>();
const caseOf = (label: string): Case => cases.get(label) as Case;

let staff: RestoreStaff;
let at: Date;

const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('admin', 'platform', (c) => c.query<R>(text, params));
const count = async (text: string, params: unknown[]): Promise<number> =>
  Number((await platform<{ n: number }>(text, params))[0]?.n);

async function seedCase(label: string): Promise<Case> {
  const tenant = await seedRestoreTenant(label);
  const table = (await recordTablesOf(getTenantDb(tenant.tenantId))).records;
  await onTenant(tenant.tenantId, (q) =>
    q(
      `insert into ${table} (tenant_id, id, type_id, data)
       values ($1::uuid, $2::uuid, $3::uuid, '{}'::jsonb)`,
      [tenant.tenantId, newId(), newId()],
    ),
  );
  if (label === 'tw') {
    // The old record table of a tenant in the split layout: the swap leaves it alone.
    await onTenant(tenant.tenantId, (q) =>
      q(
        `insert into tenant.records (tenant_id, id, type_id, data)
         values ($1::uuid, $2::uuid, $3::uuid, '{}'::jsonb)`,
        [tenant.tenantId, newId(), newId()],
      ),
    );
  }
  return { ...tenant, table, lateUser: newId(), lateMember: newId() };
}

async function afterCapture(c: Case): Promise<void> {
  await onTenant(c.tenantId, (q) =>
    q(`delete from ${c.table} where tenant_id = $1::uuid`, [c.tenantId]),
  );
  await platform(`insert into auth."user" (id, name, email) values ($1::uuid, 'Late', $2)`, [
    c.lateUser,
    `late.${c.lateUser.slice(-12)}@restore.test`,
  ]);
  await platform(
    `insert into auth.member (id, organization_id, user_id, role, created_at)
     values ($1::uuid, $2::uuid, $3::uuid, 'admin', now())`,
    [c.lateMember, c.tenantId, c.lateUser],
  );
  await platform(
    `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id,
                               active_organization_id)
     values ($1::uuid, now() + interval '1 day', $2, now(), $3::uuid, $4::uuid, $4::uuid)`,
    [newId(), `tok-${newId()}`, c.lateUser, c.tenantId],
  );
}

const records = async (c: Case): Promise<number> =>
  onTenant(c.tenantId, async (q) =>
    Number(
      (
        await q(`select count(*)::int as n from ${c.table} where tenant_id = $1::uuid`, [
          c.tenantId,
        ])
      )[0]?.n,
    ),
  );
/** The rows of the late member and of their sessions in the tenant. */
const lateAccess = async (c: Case): Promise<[number, number]> => [
  await count('select count(*)::int as n from auth.member where id = $1::uuid', [c.lateMember]),
  await count(
    'select count(*)::int as n from auth.session where user_id = $1::uuid and tenant_id = $2::uuid',
    [c.lateUser, c.tenantId],
  ),
];
const actions = (c: Case, runId: string): Promise<string[]> =>
  onTenant(c.tenantId, async (q) =>
    (
      await q(
        `select a.action from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.object_id = $2 order by a.at, a.id`,
        [c.tenantId, runId],
      )
    ).map((r) => String(r.action)),
  );
const runRow = async (runId: string): Promise<RestoreRun> =>
  (await loadRestoreRun(runId)) as RestoreRun;

const engine = (extra: Partial<AdvanceOptions> = {}): AdvanceOptions => ({
  leaseOwner: newId(),
  source: kit.source,
  objectStore: null,
  ...extra,
});
let ahead = 0;
/** A clock past every lease written so far. */
const later = (): (() => Date) => {
  ahead += (LEASE_SECONDS + 1) * 1000;
  const offset = ahead;
  return () => new Date(Date.now() + offset);
};
/** The snapshot cannot be opened again. */
const gone: RestoreSource = {
  ...kit.source,
  reopen: async () => {
    throw new RestoreSourceError('source_failed', 'the snapshot is gone');
  },
};
const outcome = (p: Promise<unknown>): Promise<unknown> =>
  p.catch((error: unknown) => ({ thrown: (error as { code?: unknown })?.code }));

const start = (c: Case, previewRunId: string) =>
  requestRun(
    { previewRunId, confirmSubdomain: c.subdomain, confirmAccessChanges: true },
    staff.actor(),
    { source: kit.source },
  );

/** A finished preview and its real run, brought to the state `swapping` with no lease held. */
async function toSwap(c: Case): Promise<{ preview: string; runId: string }> {
  const { runId: preview } = await requestRun(
    { tenantId: c.tenantId, at: at.toISOString(), reason: 'settled swaps' },
    staff.actor(),
    { source: kit.source },
  );
  const owner = newId();
  for (let i = 0; i < 100 && (await runRow(preview)).state !== 'done'; i++) {
    await advanceRun(preview, engine({ leaseOwner: owner }));
  }
  const { runId } = await start(c, preview);
  for (let i = 0; i < 400 && (await runRow(runId)).state !== 'swapping'; i++) {
    await advanceRun(runId, engine({ leaseOwner: owner, budgetMs: 0 }));
  }
  expect((await runRow(runId)).state).toBe('swapping');
  await platform(
    `update platform.tenant_restore_runs set lease_owner = null, lease_until = null
      where id = $1::uuid`,
    [runId],
  );
  return { preview, runId };
}

/** Holds the swap of `c` in a replay hook: the rows are replaced, the transaction is open. */
function heldSwap(c: Case) {
  let entered = () => {};
  const inside = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const off = registerRestoreReplay({
    name: `test.settled.${c.subdomain}`,
    run: async (_tx, ctx) => {
      if (ctx.tenantId !== c.tenantId) return;
      entered();
      await gate;
    },
  });
  return { inside, release: () => release(), off };
}

async function workToEnd(runId: string, extra: Partial<AdvanceOptions> = {}): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    if ((await advanceRun(runId, engine({ now: later(), ...extra }))).done) break;
  }
  return runRow(runId);
}

/** The swap was applied once, the run is done and the access is as it must be after it. */
async function expectRestored(c: Case, runId: string): Promise<void> {
  const run = await runRow(runId);
  expect([run.state, run.errorCode, run.swappedAt === null]).toEqual(['done', null, false]);
  expect((run.report.access as JsonObject).appliedAt).toEqual(expect.any(String));
  expect(await appliedEntries(c.tenantId, runId)).toHaveLength(1);
  expect(await actions(c, runId)).not.toContain('tenant.restore.failed');
  expect(await records(c)).toBe(1);
  expect(await lateAccess(c)).toEqual([0, 0]);
  expect(await stagePages(c.tenantId)).toBe(0);
}

beforeAll(async () => {
  await kit.cleanUp();
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  const [owner, ...seeded] = await Promise.all([
    restoreStaffOwner(),
    ...LABELS.map((label) => seedCase(label)),
  ]);
  staff = owner;
  for (const [i, label] of LABELS.entries()) cases.set(label, seeded[i] as Case);
  await kit.capture(takenAt);
  await Promise.all(seeded.map((c) => afterCapture(c)));
}, CASE_MS);

afterAll(async () => {
  for (const c of cases.values()) {
    await platform('delete from auth.session where user_id = $1::uuid', [c.lateUser]);
    await platform('delete from auth.member where id = $1::uuid', [c.lateMember]);
    await platform('delete from auth."user" where id = $1::uuid', [c.lateUser]);
  }
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, CASE_MS);

describe('a second worker while the swap of the first is open', () => {
  it.each([
    ['another lease owner, after the lease ran out', 'ta', false],
    ['the same lease owner (one event, run twice)', 'tb', true],
  ] as const)(
    '%s: it cannot end the run, which goes on to its end',
    async (_title, label, same) => {
      const c = caseOf(label);
      const { runId } = await toSwap(c);
      const held = heldSwap(c);
      const owner = newId();
      try {
        const first = outcome(advanceRun(runId, engine({ leaseOwner: owner })));
        await Promise.race([held.inside, first]);
        const second = await outcome(
          advanceRun(
            runId,
            engine(same ? { leaseOwner: owner, source: gone } : { now: later(), source: gone }),
          ),
        );
        expect(second).toEqual({ thrown: 'swap_running' });
        const open = await runRow(runId);
        expect([open.state, open.errorCode, open.phaseCursor.failing]).toEqual([
          'swapping',
          null,
          undefined,
        ]);
        held.release();
        await first;
      } finally {
        held.release();
        held.off();
      }
      await workToEnd(runId);
      await expectRestored(c, runId);
    },
    CASE_MS,
  );

  it(
    'the end from outside (the feature switched off) waits for the swap of a command too',
    async () => {
      const c = caseOf('tc');
      const { runId } = await toSwap(c);
      await platform(
        `update platform.tenant_restore_runs set state = 'needs_command' where id = $1::uuid`,
        [runId],
      );
      const held = heldSwap(c);
      try {
        const first = outcome(advanceRun(runId, engine()));
        await Promise.race([held.inside, first]);
        expect(await outcome(failRun(runId, 'feature_off', engine({ now: later() })))).toEqual({
          thrown: 'swap_running',
        });
        expect((await runRow(runId)).state).toBe('needs_command');
        held.release();
        await first;
        // The command died right after its commit, before it wrote anything more.
        await platform(
          `update platform.tenant_restore_runs
              set state = 'needs_command', phase_cursor = '{}'::jsonb, swapped_at = null
            where id = $1::uuid`,
          [runId],
        );
      } finally {
        held.release();
        held.off();
      }
      // Asked again after the commit: the run is not ended but brought to its end.
      expect((await runRow(runId)).state).toBe('needs_command');
      expect(await failRun(runId, 'feature_off', engine({ now: later() }))).toEqual({
        state: 'done',
        done: true,
      });
      await expectRestored(c, runId);
    },
    CASE_MS,
  );

  it(
    'a swap whose run was ended or taken over before it held the run’s lock replaces nothing',
    async () => {
      const c = caseOf('td');
      const { runId } = await toSwap(c);
      // The first worker stands before its swap's transaction; the second ends the run meanwhile.
      let reached = () => {};
      const before = new Promise<void>((resolve) => {
        reached = resolve;
      });
      let go = () => {};
      const gate = new Promise<void>((resolve) => {
        go = resolve;
      });
      const slow: RestoreSource = {
        ...kit.source,
        reopen: async (ref) => {
          reached();
          await gate;
          return kit.source.reopen(ref);
        },
      };
      const owner = newId();
      const first = outcome(advanceRun(runId, engine({ leaseOwner: owner, source: slow })));
      await before;
      // The same owner: the lease alone does not tell the two apart.
      expect(await outcome(advanceRun(runId, engine({ leaseOwner: owner, source: gone })))).toEqual(
        { state: 'failed', done: true },
      );
      go();
      await first;
      const run = await runRow(runId);
      expect([run.state, run.errorCode, run.swappedAt]).toEqual(['failed', 'source_failed', null]);
      expect(await appliedEntries(c.tenantId, runId)).toEqual([]);
      expect(await records(c)).toBe(0);
    },
    CASE_MS,
  );

  /** A source whose `reopen` or `close` waits until it is let go. */
  const gated = (call: 'reopen' | 'close', then?: RestoreSource['reopen']) => {
    let reached = () => {};
    const inside = new Promise<void>((resolve) => {
      reached = resolve;
    });
    let go = () => {};
    const gate = new Promise<void>((resolve) => {
      go = resolve;
    });
    const wait = async () => {
      reached();
      await gate;
    };
    const source: RestoreSource = {
      ...kit.source,
      ...(then ? { reopen: then } : {}),
      ...(call === 'reopen'
        ? {
            reopen: async (ref) => {
              await wait();
              return kit.source.reopen(ref);
            },
          }
        : {
            close: async (ref) => {
              await wait();
              await kit.source.close(ref);
            },
          }),
    };
    return { inside, go: () => go(), source };
  };

  const expectUntouched = async (c: Case, runId: string, code: string): Promise<void> => {
    const run = await runRow(runId);
    expect([run.state, run.errorCode, run.swappedAt]).toEqual(['failed', code, null]);
    expect(await appliedEntries(c.tenantId, runId)).toEqual([]);
    expect([await records(c), await lateAccess(c)]).toEqual([0, [1, 1]]);
  };

  it.each([
    ['its copy is gone', 'tl', 'source_failed'],
    ['the feature was switched off', 'to', 'feature_off'],
  ] as const)(
    'a worker of the same owner ends the run (%s) while the first prepares: the first does not undo that',
    async (_title, label, code) => {
      const c = caseOf(label);
      const { runId } = await toSwap(c);
      const owner = newId();
      const slow = gated('reopen');
      const ending = gated('close', code === 'source_failed' ? gone.reopen : undefined);
      try {
        const first = outcome(
          advanceRun(runId, engine({ leaseOwner: owner, source: slow.source })),
        );
        await slow.inside;
        const second = outcome(
          advanceRun(
            runId,
            engine({
              leaseOwner: owner,
              source: ending.source,
              ...(code === 'feature_off' ? { refuseSwap: code } : {}),
            }),
          ),
        );
        await ending.inside;
        slow.go();
        expect(await first).toEqual({ state: 'swapping', done: false });
        expect((await runRow(runId)).phaseCursor.failing).toBe(code);
        ending.go();
        expect(await second).toEqual({ state: 'failed', done: true });
      } finally {
        slow.go();
        ending.go();
      }
      await expectUntouched(c, runId, code);
    },
    CASE_MS,
  );

  it.each([
    [
      'claimed again by the same owner',
      'tp',
      `options = options || jsonb_build_object('claim', gen_random_uuid()::text)`,
    ],
    ['marked as ending', 'tq', `phase_cursor = '{"failing": "source_failed"}'::jsonb`],
  ] as const)(
    'a swap at the door while its run is %s replaces nothing',
    async (_title, label, change) => {
      const c = caseOf(label);
      const { runId } = await toSwap(c);
      let first: Promise<unknown> = Promise.resolve();
      await onTenant(c.tenantId, async (q) => {
        // Every write of the tenant waits for this: the swap's transaction too, before its first step.
        await q(LOCK_WRITERS, [c.tenantId]);
        first = outcome(advanceRun(runId, engine()));
        await waiterOf(c.tenantId, await backendOf(q));
        await platform(`update platform.tenant_restore_runs set ${change} where id = $1::uuid`, [
          runId,
        ]);
      });
      expect(await first).toEqual({ state: 'swapping', done: false });
      // The stage is whole: only the look at the run row held the swap back.
      expect(await stagePages(c.tenantId, runId)).toBeGreaterThan(0);
      expect(await appliedEntries(c.tenantId, runId)).toEqual([]);
      expect(await records(c)).toBe(0);
    },
    CASE_MS,
  );

  it(
    'a second worker stopped by its time limit does not leave the run waiting for the command',
    async () => {
      const c = caseOf('tr');
      const { runId } = await toSwap(c);
      const held = heldSwap(c);
      const limited: RestoreSource = {
        ...kit.source,
        reopen: async () => {
          throw Object.assign(new Error('cancelled'), { code: '57014' });
        },
      };
      try {
        const first = outcome(advanceRun(runId, engine()));
        await Promise.race([held.inside, first]);
        expect(await outcome(advanceRun(runId, engine({ now: later(), source: limited })))).toEqual(
          { thrown: 'swap_running' },
        );
        // And the end from outside leaves a run in this state alone.
        expect(await failRun(runId, 'feature_off', engine({ now: later() }))).toEqual({
          state: 'swapping',
          done: false,
        });
        held.release();
        await first;
      } finally {
        held.release();
        held.off();
      }
      await workToEnd(runId);
      await expectRestored(c, runId);
    },
    CASE_MS,
  );

  it(
    'a stopped worker does not give back the lease of a later claim of its owner',
    async () => {
      const c = caseOf('tv');
      const { runId } = await toSwap(c);
      const owner = newId();
      const slow = gated('reopen', gone.reopen);
      const stale: RestoreSource = {
        ...slow.source,
        reopen: async (ref) => {
          await slow.source.reopen(ref);
          return gone.reopen(ref);
        },
      };
      const held = heldSwap(c);
      try {
        const first = outcome(advanceRun(runId, engine({ leaseOwner: owner, source: stale })));
        await slow.inside;
        const second = outcome(advanceRun(runId, engine({ leaseOwner: owner })));
        await Promise.race([held.inside, second]);
        slow.go();
        expect(await first).toEqual({ thrown: 'swap_running' });
        expect((await runRow(runId)).leaseOwner).toBe(owner);
        held.release();
        expect(await second).toEqual({ state: 'done', done: true });
      } finally {
        slow.go();
        held.release();
        held.off();
      }
      await expectRestored(c, runId);
    },
    CASE_MS,
  );

  it(
    'rows gone from a table the swap leaves alone do not refuse it',
    async () => {
      const c = caseOf('tw');
      // Only the split layout has such a table.
      expect(c.table).toBe('tenant.records_v2');
      await onTenant(c.tenantId, (q) =>
        q('delete from tenant.records where tenant_id = $1::uuid', [c.tenantId]),
      );
      const { runId } = await toSwap(c);
      expect(await advanceRun(runId, engine())).toEqual({ state: 'done', done: true });
      await expectRestored(c, runId);
    },
    CASE_MS,
  );

  it.each([
    ['a table with rows now', 'ts', 1],
    ['a table empty now', 'tu', 0],
  ] as const)(
    'a swap whose staged rows are not all there any more is taken back whole: %s',
    async (_title, label, now) => {
      const c = caseOf(label);
      const { runId } = await toSwap(c);
      const live = newId();
      await onTenant(c.tenantId, async (q) => {
        if (now === 1) {
          await q(
            `insert into ${c.table} (tenant_id, id, type_id, data)
             values ($1::uuid, $2::uuid, $3::uuid, '{}'::jsonb)`,
            [c.tenantId, live, newId()],
          );
        }
        // One page of the table is still there, with none of its rows.
        await q(
          `update tenant.restore_stage set rows = '[]'::jsonb
            where tenant_id = $1::uuid and run_id = $2::uuid and table_name = $3`,
          [c.tenantId, runId, c.table.replace('tenant.', '')],
        );
      });
      expect(await outcome(advanceRun(runId, engine()))).toEqual({ state: 'failed', done: true });
      expect((await runRow(runId)).errorCode).toBe('stage_missing');
      expect(await appliedEntries(c.tenantId, runId)).toEqual([]);
      expect(await records(c)).toBe(now);
    },
    CASE_MS,
  );

  it(
    'the lease is renewed while the swap is open, so no other worker gets the run',
    async () => {
      const c = caseOf('te');
      const { runId } = await toSwap(c);
      const held = heldSwap(c);
      try {
        const first = advanceRun(runId, engine({ renewEveryMs: 50 }));
        first.catch(() => {});
        await Promise.race([held.inside, first]);
        // As if the lease had run out long ago: the working process makes it new.
        await platform(
          `update platform.tenant_restore_runs set lease_until = now() - interval '1 hour'
            where id = $1::uuid`,
          [runId],
        );
        await vi.waitFor(
          async () =>
            expect((await runRow(runId)).leaseUntil?.getTime()).toBeGreaterThan(
              Date.now() + 30_000,
            ),
          { timeout: 10_000, interval: 50 },
        );
        expect(await advanceRun(runId, engine({ source: gone }))).toEqual({
          state: 'swapping',
          done: false,
        });
        held.release();
        expect(await first).toEqual({ state: 'done', done: true });
      } finally {
        held.release();
        held.off();
      }
      await expectRestored(c, runId);
    },
    CASE_MS,
  );
});

describe('a worker killed', () => {
  /** Ends the database connection of the open swap, as the death of its process does. */
  async function killSwap(c: Case): Promise<void> {
    // As the role the run works as there (T12H): who may end a connection is its own role.
    await withConn('ops', await targetOf(c.tenantId), (conn) =>
      conn.query(
        `select pg_terminate_backend(l.pid) from pg_catalog.pg_locks l
          where l.locktype = 'advisory' and l.mode = 'ExclusiveLock' and l.granted
            and l.database = (select oid from pg_catalog.pg_database where datname = current_database())
            and l.classid = ((hashtextextended('erp.records:' || $1::text, 0) >> 32) & 4294967295)::oid
            and l.objid = (hashtextextended('erp.records:' || $1::text, 0) & 4294967295)::oid`,
        [c.tenantId],
      ),
    );
  }

  it(
    'inside its swap: nothing is changed, and the next worker restores',
    async () => {
      const c = caseOf('tf');
      const { runId } = await toSwap(c);
      const held = heldSwap(c);
      const dead = newId();
      try {
        const first = outcome(advanceRun(runId, engine({ leaseOwner: dead })));
        await Promise.race([held.inside, first]);
        // The process is dead: it writes nothing into its run any more.
        await platform(
          `update platform.tenant_restore_runs set lease_owner = $2::uuid where id = $1::uuid`,
          [runId, newId()],
        );
        await killSwap(c);
        held.release();
        await first;
      } finally {
        held.release();
        held.off();
      }
      expect(await appliedEntries(c.tenantId, runId)).toEqual([]);
      expect([(await runRow(runId)).state, await records(c)]).toEqual(['swapping', 0]);
      await workToEnd(runId);
      await expectRestored(c, runId);
    },
    CASE_MS,
  );

  /** The run row as a worker that died right after the commit of its swap left it. */
  const diedAfterCommit = async (
    c: Case,
    state: string,
    cursor: JsonObject = {},
  ): Promise<{ runId: string; preview: string }> => {
    const { runId, preview } = await toSwap(c);
    const row = await runRow(runId);
    // The swap commits; the first save after it finds the run taken over, as if it never came.
    const held = heldSwap(c);
    try {
      const first = outcome(advanceRun(runId, engine()));
      await Promise.race([held.inside, first]);
      await platform(
        `update platform.tenant_restore_runs set lease_owner = $2::uuid where id = $1::uuid`,
        [runId, newId()],
      );
      held.release();
      await first;
    } finally {
      held.release();
      held.off();
    }
    expect((await runRow(runId)).state).toBe('swapping');
    expect(await appliedEntries(c.tenantId, runId)).toHaveLength(1);
    await platform(
      `update platform.tenant_restore_runs
          set state = $2, phase_cursor = $3::text::jsonb, report = $4::text::jsonb,
              lease_owner = null, lease_until = null
        where id = $1::uuid`,
      [runId, state, JSON.stringify(cursor), JSON.stringify(row.report)],
    );
    expect(await lateAccess(c)).toEqual([1, 1]);
    return { runId, preview };
  };

  it.each([
    ['in its phase, the copy gone', 'tg', 'swapping', {}],
    ['waiting for the command', 'th', 'needs_command', {}],
    [
      'already ending failed',
      'ti',
      'swapping',
      { failing: 'source_failed', staffAuditId: '00000000-0000-4000-8000-000000000009' },
    ],
  ] as const)(
    'after the commit, the run %s: the access is narrowed and the sessions ended',
    async (_title, label, state, cursor) => {
      const c = caseOf(label);
      const { runId } = await diedAfterCommit(c, state, cursor);
      await workToEnd(runId, { source: { ...gone, close: kit.source.close } });
      await expectRestored(c, runId);
    },
    CASE_MS,
  );

  it(
    'a preview whose restore was applied starts no second one, whatever its run says',
    async () => {
      const c = caseOf('tj');
      const { runId, preview } = await diedAfterCommit(c, 'swapping');
      // As a version before this one left it.
      await platform(
        `update platform.tenant_restore_runs
            set state = 'failed', error_code = 'source_failed', finished_at = now()
          where id = $1::uuid`,
        [runId],
      );
      await expect(start(c, preview)).rejects.toMatchObject({ code: 'preview_used' });
      // The refused start is no open run, and both logs say what became of it.
      const [refused] = await platform<{ id: string; state: string; error_code: string }>(
        `select id, state, error_code from platform.tenant_restore_runs
          where preview_id = $1::uuid and id <> $2::uuid`,
        [preview, runId],
      );
      expect([refused?.state, refused?.error_code]).toEqual(['failed', 'preview_used']);
      expect(await actions(c, String(refused?.id))).toEqual(['tenant.restore.failed']);
    },
    CASE_MS,
  );

  it(
    'a preview whose run changed nothing can be started again',
    async () => {
      const c = caseOf('tk');
      const { runId, preview } = await toSwap(c);
      expect(await outcome(advanceRun(runId, engine({ source: gone })))).toEqual({
        state: 'failed',
        done: true,
      });
      const again = await start(c, preview);
      await cancelRun(again.runId, staff.actor(), { source: kit.source });
    },
    CASE_MS,
  );
});

describe('a stored reference that is not of the run', () => {
  const tamper = (runId: string) =>
    platform(
      `update platform.tenant_restore_runs
          set source_ref = jsonb_set(source_ref, '{runId}', to_jsonb($2::text)) where id = $1::uuid`,
      [runId, newId()],
    );
  const alerts = (c: Case) =>
    RESTORE_SOURCE_REFUSED_RULE.evaluate({ now: new Date(), tenantIds: [c.tenantId] });
  /** The source, counting what the engine asks of it by a reference. */
  const counting = () => {
    const calls: string[] = [];
    const source: RestoreSource = {
      ...kit.source,
      reopen: (ref) => {
        calls.push('reopen');
        return kit.source.reopen(ref);
      },
      close: (ref) => {
        calls.push('close');
        return kit.source.close(ref);
      },
    };
    return { calls, source };
  };

  it(
    'before the swap: the run ends with its reason, nothing is read or deleted, staff are told',
    async () => {
      const c = caseOf('tm');
      const { runId } = await toSwap(c);
      expect(await alerts(c)).toEqual([]);
      await tamper(runId);
      const { calls, source } = counting();
      expect(await advanceRun(runId, engine({ source }))).toEqual({ state: 'failed', done: true });
      expect((await runRow(runId)).errorCode).toBe('source_refused');
      expect(calls).toEqual([]);
      expect(await records(c)).toBe(0);
      expect(await alerts(c)).toEqual([
        {
          key: `restore_source_refused:${runId}`,
          subjectId: c.tenantId,
          params: { tenantId: c.tenantId, runId },
        },
      ]);
    },
    CASE_MS,
  );

  it(
    'after the swap: the run goes on to its end, the copy is left and staff are told',
    async () => {
      const c = caseOf('tn');
      const { runId } = await toSwap(c);
      const held = heldSwap(c);
      const { calls, source } = counting();
      try {
        const first = outcome(advanceRun(runId, engine({ budgetMs: 0, source })));
        await Promise.race([held.inside, first]);
        held.release();
        await first;
      } finally {
        held.release();
        held.off();
      }
      expect((await runRow(runId)).state).toBe('finishing');
      await tamper(runId);
      calls.length = 0;
      await workToEnd(runId, { source });
      await expectRestored(c, runId);
      expect(calls).toEqual([]);
      expect((await runRow(runId)).report).toMatchObject({
        snapshotLeft: true,
        sourceRefused: true,
      });
      expect(await alerts(c)).toHaveLength(1);
    },
    CASE_MS,
  );
});
