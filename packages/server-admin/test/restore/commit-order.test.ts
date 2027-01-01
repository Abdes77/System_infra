// What a restore point means for changes that overlap (order 334; docs/DECISIONS.md KR3-9 to
// KR3-11): the state of the snapshot, so what had committed by then. A row's time is when its
// transaction began, which says neither whether it is in the snapshot nor which change came last.
// The transactions are interleaved by explicit steps (`held`: begun and written, then committed
// when told), never by waiting for a time. `at` is the moment of the capture:
// - A: changes with an event, and invitations: `early` commits before the capture; `late` begins
//   before it and commits after it; `after` begins after it. The dry run and the real run must
//   take `late` with `after`, and leave `early`;
// - B: the same `late` change and invitation in a tenant that is never run;
// - H: a setting that may only become stricter. Two changes commit in the reverse of the order
//   they began in, before the restore; a replay hook keeps the stricter of now and then;
// - I: the same two, in the order they began in (the control);
// - J: the change that made it strict straddles the restore point.
// One capture (tag `admin-restore-commit-order`), dropped in `afterAll`.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  type JsonObject,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { registerRestoreReplay } from '../../src/restore/replay.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { appliedEntries, onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-commit-order');
const HOOK_MS = 120_000;
/** A case with a dry and a real run (a snapshot of copies each), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;
const TOPIC = 'ordertest.mail.send';
const SET = 'ordertest.setting.set';

type Query = (text: string, params?: readonly unknown[]) => Promise<Record<string, unknown>[]>;

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let h: RestoreTestTenant;
let i: RestoreTestTenant;
let j: RestoreTestTenant;
/** The restore point: the moment of the capture. */
let at: Date;

/** The rows of A and B by when they were made. */
const events = { early: newId(), late: newId(), after: newId(), lateOfB: newId() };
const invitations = { early: newId(), late: newId(), after: newId(), lateOfB: newId() };

// ---- transactions in steps ----

interface Held<T> {
  /** Its transaction has done its work (it has not committed). */
  ready: Promise<void>;
  /** Lets it commit; answers once it has. */
  commit(): Promise<T>;
}

/** Runs `work` in the transaction `run` opens, which commits only when `commit` is called. */
function held<T>(run: (body: (did: T) => Promise<T>) => Promise<T>): Held<T> {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let done = () => {};
  const wrote = new Promise<void>((resolve) => {
    done = resolve;
  });
  const all = run(async (did) => {
    done();
    await released;
    return did;
  });
  all.catch(() => {});
  return {
    ready: Promise.race([wrote, all.then(() => {})]),
    commit: () => {
      release();
      return all;
    },
  };
}

const actorOf = (t: RestoreTestTenant): Actor => ({
  userId: t.ownerId,
  staffId: null,
  requestId: newId(),
});

/** One change of the tenant through the write path. */
const change = <T>(
  t: RestoreTestTenant,
  action: string,
  detail: JsonObject,
  apply: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> =>
  commitChange(getTenantDb(t.tenantId), {
    actor: actorOf(t),
    action,
    object: { kind: 'test', id: t.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => detail,
    events: () => [{ topic: action, payload: {} }],
  });

/** A change that queues the mail `id` (an outbox row of the topic), as a job is queued. */
const mail = (t: RestoreTestTenant, id: string): Held<null> =>
  held((body) =>
    change(t, 'ordertest.mail', {}, async (tx) => {
      await tx.query(
        `insert into tenant.outbox (tenant_id, id, topic, payload)
         values ($1::uuid, $2::uuid, $3, '{}'::jsonb)`,
        [t.tenantId, id, TOPIC],
      );
      return body(null);
    }),
  );

/** An invitation of the tenant, made as the sign-in library makes one. */
const invite = (t: RestoreTestTenant, id: string): Held<null> =>
  held((body) =>
    withConn('admin', 'platform', async (conn) => {
      const q: Query = (text, params) => conn.query(text, params ?? []);
      await q('begin');
      await q(
        `insert into auth.invitation (id, organization_id, email, role, status, expires_at,
                                      created_at, inviter_id)
         values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '2 days', now(),
                 $4::uuid)`,
        [id, t.tenantId, `invitee.${newId()}@restore-order.test`, t.ownerId],
      );
      await body(null);
      await q('commit');
      return null;
    }),
  );

// ---- the setting (the tenant's schedule settings hold it) ----

const readMode = async (q: Query, tenantId: string): Promise<string> => {
  const [row] = await q(
    `select bindings ->> 'mode' as mode from tenant.schedule_settings where tenant_id = $1::uuid`,
    [tenantId],
  );
  return String(row?.mode);
};
const writeMode = (q: Query, tenantId: string, mode: string) =>
  q(
    `insert into tenant.schedule_settings (tenant_id, bindings)
     values ($1::uuid, jsonb_build_object('mode', $2::text))
     on conflict (tenant_id) do update
       set bindings = excluded.bindings, version = tenant.schedule_settings.version + 1`,
    [tenantId, mode],
  );
const queryOf =
  (tx: TenantWriteTx): Query =>
  (text, params) =>
    tx.query(text, params ?? []);

/** A change of the setting in two steps: begun (its time and its lock are taken), then written. */
function setMode(t: RestoreTestTenant, mode: string) {
  let go = () => {};
  const told = new Promise<void>((resolve) => {
    go = resolve;
  });
  let begun = () => {};
  const began = new Promise<void>((resolve) => {
    begun = resolve;
  });
  const done = change(t, SET, { mode }, async (tx) => {
    await tx.query('select 1');
    begun();
    await told;
    await writeMode(queryOf(tx), t.tenantId, mode);
    return null;
  });
  done.catch(() => {});
  return {
    began: Promise.race([began, done.then(() => {})]),
    commit: () => {
      go();
      return done;
    },
  };
}

/** The modes the audit rows name, by their time: the order the transactions BEGAN in. */
const byBeginTime = (t: RestoreTestTenant): Promise<string[]> =>
  onTenant(t.tenantId, async (q) =>
    (
      await q(
        `select a.detail ->> 'mode' as mode from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.action = $2 order by a.at, a.id`,
        [t.tenantId, SET],
      )
    ).map((r) => String(r.mode)),
  );
const modeNow = (t: RestoreTestTenant): Promise<string> =>
  onTenant(t.tenantId, (q) => readMode(q as Query, t.tenantId));

// ---- the engine ----

let ahead = 60_000;
/** A clock past every lease, and far enough ahead that the capture's moment may be restored to. */
const later = (): (() => Date) => {
  ahead += 61_000;
  const offset = ahead;
  return () => new Date(Date.now() + offset);
};
const engine = (): AdvanceOptions => ({
  leaseOwner: newId(),
  now: later(),
  source: kit.source,
  objectStore: null,
  budgetMs: 20_000,
});

async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let n = 0; n < 20; n++) {
    const res = await advanceRun(runId, engine());
    if (res.done || res.state === 'needs_command') break;
  }
  const run = (await loadRestoreRun(runId)) as RestoreRun;
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}

async function preview(t: RestoreTestTenant): Promise<RestoreRun> {
  const { runId } = await requestRun(
    { tenantId: t.tenantId, at: at.toISOString(), reason: 'commit order test' },
    staff.actor(),
    { source: kit.source, now: later() },
  );
  return runToEnd(runId);
}

async function restore(t: RestoreTestTenant, dry?: RestoreRun): Promise<RestoreRun> {
  const previewRunId = (dry ?? (await preview(t))).id;
  const { runId } = await requestRun(
    { previewRunId, confirmSubdomain: t.subdomain, confirmAccessChanges: true },
    staff.actor(),
    { source: kit.source, now: later() },
  );
  const run = await runToEnd(runId);
  expect(await appliedEntries(t.tenantId, runId)).toHaveLength(1);
  return run;
}

/** Runs the restore with a hook that keeps the stricter of what is in force and what was then. */
async function restoreKeepingStricter(t: RestoreTestTenant): Promise<{ atPoint: string }> {
  const seen = { atPoint: '' };
  const off = registerRestoreReplay<string>({
    name: 'test.order.stricter',
    before: async (tx, ctx) => readMode(queryOf(tx), ctx.tenantId),
    run: async (tx, ctx, inForce) => {
      if (ctx.tenantId !== t.tenantId) return;
      seen.atPoint = await readMode(queryOf(tx), ctx.tenantId);
      if (inForce === 'strict') await writeMode(queryOf(tx), ctx.tenantId, 'strict');
    },
  });
  try {
    await restore(t);
  } finally {
    off();
  }
  return seen;
}

beforeAll(async () => {
  await kit.cleanUp();
  [staff, a, b, h, i, j] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('oa'),
    seedRestoreTenant('ob'),
    seedRestoreTenant('oh'),
    seedRestoreTenant('oi'),
    seedRestoreTenant('oj'),
  ]);
  for (const t of [h, i, j]) {
    await onTenant(t.tenantId, (q) => writeMode(q as Query, t.tenantId, 'open'));
  }

  // The changes below stay open for a whole capture (copies of the databases), which under load
  // takes longer than a change may; that limit is not what this file tests.
  vi.stubEnv('TENANT_TX_LIMIT_MS', String(HOOK_MS));
  // Before the capture: `early` commits, `late` is written and stays open, as J's change does.
  await mail(a, events.early).commit();
  await invite(a, invitations.early).commit();
  const open = [
    mail(a, events.late),
    invite(a, invitations.late),
    mail(b, events.lateOfB),
    invite(b, invitations.lateOfB),
  ];
  const straddles = setMode(j, 'strict');
  await Promise.all([...open.map((x) => x.ready), straddles.began]);

  at = new Date();
  await kit.capture(at);

  await Promise.all([...open.map((x) => x.commit()), straddles.commit()]);
  vi.unstubAllEnvs();
  await mail(a, events.after).commit();
  await invite(a, invitations.after).commit();

  // H: `strict` begins first and commits last. I: the same, committed in the order they began.
  const first = setMode(h, 'strict');
  await first.began;
  const second = setMode(h, 'open');
  await second.began;
  await second.commit();
  await first.commit();
  const one = setMode(i, 'open');
  await one.began;
  const two = setMode(i, 'strict');
  await two.began;
  await one.commit();
  await two.commit();
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a change that began before the restore point and committed after it', () => {
  let dry: RestoreRun;

  const outboxOf = (run: RestoreRun) => run.report.outbox as { setAside: number; ids: string[] };
  const removedOf = (run: RestoreRun) =>
    (run.report.access as { invitationsRemoved: string[] }).invitationsRemoved;
  const pending = (t: RestoreTestTenant, ids: string[]) =>
    onTenant(t.tenantId, async (q) =>
      (
        await q(
          `select id::text as id from tenant.outbox
            where tenant_id = $1::uuid and id = any($2::uuid[]) and processed_at is null
            order by 1`,
          [t.tenantId, ids],
        )
      ).map((r) => String(r.id)),
    );
  const invited = async (t: RestoreTestTenant): Promise<string[]> =>
    (
      await withConn('admin', 'platform', (conn) =>
        conn.query<{ id: string }>(
          'select id::text as id from auth.invitation where organization_id = $1::uuid order by 1',
          [t.tenantId],
        ),
      )
    ).map((r) => r.id);

  it('its rows carry a time before the point', async () => {
    const [event] = await onTenant(a.tenantId, (q) =>
      q('select created_at from tenant.outbox where tenant_id = $1::uuid and id = $2::uuid', [
        a.tenantId,
        events.late,
      ]),
    );
    expect(new Date(event?.created_at as string).getTime()).toBeLessThan(at.getTime());
    const [row] = await withConn('admin', 'platform', (conn) =>
      conn.query<{ created_at: string }>(
        'select created_at from auth.invitation where id = $1::uuid',
        [invitations.late],
      ),
    );
    expect(new Date(String(row?.created_at)).getTime()).toBeLessThan(at.getTime());
  });

  it(
    'the preview counts its event and its invitation with those after the point',
    async () => {
      dry = await preview(a);
      const ids = outboxOf(dry).ids;
      expect(ids).toContain(events.late);
      expect(ids).toContain(events.after);
      expect(ids).not.toContain(events.early);
      expect(removedOf(dry)).toEqual([invitations.late, invitations.after].sort());
      // Nothing is done yet.
      expect(await pending(a, Object.values(events))).toHaveLength(3);
      expect(await invited(a)).toHaveLength(3);
    },
    RUN_CASE_MS,
  );

  it(
    'the restore sets its event aside and deletes its invitation, as the preview said',
    async () => {
      const real = await restore(a, dry);
      expect(await pending(a, Object.values(events))).toEqual([events.early]);
      expect(await invited(a)).toEqual([invitations.early]);
      expect(removedOf(real)).toEqual(removedOf(dry));
      // The real run adds the event of its own request, made after the preview.
      const said = outboxOf(dry).ids;
      expect(outboxOf(real).ids).toEqual(expect.arrayContaining(said));
      expect(outboxOf(real).setAside).toBe(outboxOf(real).ids.length);

      // A stop after the swap's commit, before the run row was written: the same report again.
      await withConn('admin', 'platform', (conn) =>
        conn.query(
          `update platform.tenant_restore_runs
              set state = 'swapping', swapped_at = null, report = report - 'outbox',
                  phase_cursor = '{}'::jsonb, lease_owner = null, lease_until = null,
                  finished_at = null
            where id = $1::uuid`,
          [real.id],
        ),
      );
      const resumed = await runToEnd(real.id);
      expect(outboxOf(resumed)).toEqual(outboxOf(real));
      expect(await appliedEntries(a.tenantId, real.id)).toHaveLength(1);
    },
    RUN_CASE_MS,
  );

  it('leaves the same rows of another tenant alone', async () => {
    expect(await pending(b, [events.lateOfB])).toEqual([events.lateOfB]);
    expect(await invited(b)).toEqual([invitations.lateOfB]);
  });
});

describe('a replay hook that keeps the stricter of what is in force and what was then', () => {
  it(
    'two changes that commit in the reverse of the order they began in: the last commit counts',
    async () => {
      // The audit rows say the opposite: by their time `open` came last.
      expect(await byBeginTime(h)).toEqual(['strict', 'open']);
      expect(await modeNow(h)).toBe('strict');
      expect(await restoreKeepingStricter(h)).toEqual({ atPoint: 'open' });
      expect(await modeNow(h)).toBe('strict');
    },
    RUN_CASE_MS,
  );

  it(
    'the same two in the order they began in',
    async () => {
      expect(await byBeginTime(i)).toEqual(['open', 'strict']);
      expect(await modeNow(i)).toBe('strict');
      expect(await restoreKeepingStricter(i)).toEqual({ atPoint: 'open' });
      expect(await modeNow(i)).toBe('strict');
    },
    RUN_CASE_MS,
  );

  it(
    'a change that straddles the point is not in the snapshot and still counts as in force',
    async () => {
      const [row] = await onTenant(j.tenantId, (q) =>
        q(`select a.at from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid and a.action = $2`, [
          j.tenantId,
          SET,
        ]),
      );
      expect(new Date(row?.at as string).getTime()).toBeLessThan(at.getTime());
      expect(await restoreKeepingStricter(j)).toEqual({ atPoint: 'open' });
      expect(await modeNow(j)).toBe('strict');
    },
    RUN_CASE_MS,
  );
});
