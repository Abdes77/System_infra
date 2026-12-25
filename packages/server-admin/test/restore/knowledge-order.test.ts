// The replay hook `knowledge.audience` when changes overlap (finding TWS11-S05d-1; docs/DECISIONS.md
// KR3-9 and KR3-11): what was in force before a tenant restore is what the live rows say, not the
// audit row with the latest time. That time is when a transaction began, which says neither which
// of two changes came last nor whether one is in the snapshot. The cases H, I and J of
// commit-order.test.ts with a fact's audience and with `ai.sends`, through the product's own
// changes (`updateItem`, `setTenantValue`, `archiveItem`) and whole runs. The transactions are
// interleaved by explicit steps, never by waiting for a time (`held`):
// - H: two changes commit in the reverse of the order they began in; the stricter one is last;
// - I: the control: two in the order they began in; the last one wins, the looser one too;
// - J: the change that made it strict began before the capture and committed after it. The audit
//   rows of two of its three changes are dated two minutes before the point, as those of a change
//   that began then: no window before the point is long enough to find them;
// - a fact marked internal and then archived comes back active, and internal.
// One capture (tag `admin-restore-knowledge-order`), dropped in `afterAll`.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  getTenantDb,
  registerPreCommitCheck,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  archiveItem,
  type KnowledgeAudience,
  updateItem,
} from '../../../server/src/knowledge/items.ts';
import type { AiSends } from '../../../server/src/knowledge/settings.ts';
import { setTenantValue } from '../../../server/src/settings-module/store.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { appliedEntries, onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-knowledge-order');
const HOOK_MS = 120_000;
/** A case with a dry and a real run (a snapshot of copies each), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;
/** The versions the rows have at the point. */
const FACT_VERSION = 3;
const SETTING_VERSION = 1;

let staff: RestoreStaff;
let h: RestoreTestTenant;
let i: RestoreTestTenant;
let j: RestoreTestTenant;
/** The restore point: the moment of the capture. */
let at: Date;

/** The facts; every one is public at the point. */
const H = { marked: newId(), untouched: newId() };
const I = { eased: newId(), marked: newId(), archived: newId() };
const J = { marked: newId(), markedLongBefore: newId(), untouched: newId() };

// ---- the product's changes in steps ----

interface Held {
  /** Its transaction has begun (its time is taken); it has read and locked no row. */
  began: Promise<void>;
  /** Lets it do its work and commit; answers once it has. */
  commit(): Promise<void>;
}

/** Runs a change of the product that stops right after its transaction began, until `commit`. */
function held(t: RestoreTestTenant, run: (db: TenantDb, actor: Actor) => Promise<unknown>): Held {
  const requestId = newId();
  let begun = () => {};
  const began = new Promise<void>((resolve) => {
    begun = resolve;
  });
  let go = () => {};
  const told = new Promise<void>((resolve) => {
    go = resolve;
  });
  const off = registerPreCommitCheck(async (change) => {
    if (change.actor.requestId !== requestId) return;
    begun();
    await told;
  });
  const done = run(getTenantDb(t.tenantId), { userId: t.ownerId, staffId: null, requestId })
    .then(() => {})
    .finally(off);
  done.catch(() => {});
  return {
    began: Promise.race([began, done]),
    commit: () => {
      go();
      return done;
    },
  };
}

const mark = (
  t: RestoreTestTenant,
  id: string,
  audience: KnowledgeAudience,
  expectedVersion: number,
): Held => held(t, (db, actor) => updateItem(db, actor, { id, expectedVersion, audience }));

const sends = (t: RestoreTestTenant, value: AiSends, expectedVersion: number): Held =>
  held(t, (db, actor) =>
    setTenantValue(db, actor, { module: 'knowledge', key: 'ai.sends', value, expectedVersion }),
  );

/** Begins `one`, then `two`, both open; then commits them in the order given. */
async function overlap(
  one: () => Held,
  two: () => Held,
  order: 'as begun' | 'reversed',
): Promise<void> {
  const first = one();
  await first.began;
  const second = two();
  await second.began;
  for (const change of order === 'as begun' ? [first, second] : [second, first]) {
    await change.commit();
  }
}

// ---- rows ----

/** The tenant at the point: its facts, all public, and `ai.sends` at `all`. */
const atPoint = (t: RestoreTestTenant, facts: Record<string, string>): Promise<void> =>
  onTenant(t.tenantId, async (q) => {
    for (const id of Object.values(facts)) {
      await q(
        `insert into tenant.knowledge_items
           (tenant_id, id, origin, category, title, content, audience, version)
         values ($1::uuid, $2::uuid, 'manual', 'services', 'A fact', 'As it was.', 'public', $3)`,
        [t.tenantId, id, FACT_VERSION],
      );
    }
    await q(
      `insert into tenant.module_settings (tenant_id, module, key, value, version)
       values ($1::uuid, 'knowledge', 'ai.sends', '"all"'::jsonb, $2)`,
      [t.tenantId, SETTING_VERSION],
    );
  });

interface State {
  /** By the fact's name: its audience, and `archived` when it is. */
  facts: Record<string, string>;
  sends: unknown;
}

const stateOf = (t: RestoreTestTenant, facts: Record<string, string>): Promise<State> =>
  onTenant(t.tenantId, async (q) => {
    const rows = await q(
      `select id::text as id, audience || case when archived_at is null then '' else ' archived' end
                as is
         from tenant.knowledge_items where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    const [setting] = await q(
      `select value from tenant.module_settings
        where tenant_id = $1::uuid and module = 'knowledge' and key = 'ai.sends'`,
      [t.tenantId],
    );
    const by = new Map(rows.map((r) => [String(r.id), String(r.is)]));
    return {
      facts: Object.fromEntries(Object.entries(facts).map(([n, id]) => [n, by.get(id) ?? 'gone'])),
      sends: setting?.value,
    };
  });

/** The versions a client can hold: every fact's by id, and the setting's. */
const versionsOf = (t: RestoreTestTenant): Promise<Map<string, number>> =>
  onTenant(t.tenantId, async (q) => {
    const rows = await q(
      `select id::text as key, version from tenant.knowledge_items where tenant_id = $1::uuid
       union all
       select key, version from tenant.module_settings
        where tenant_id = $1::uuid and module = 'knowledge'`,
      [t.tenantId],
    );
    return new Map(rows.map((r) => [String(r.key), Number(r.version)]));
  });

/** What the audit rows of one object name, by their time: the order the changes BEGAN in. */
const byBeginTime = (t: RestoreTestTenant, object: string): Promise<string[]> =>
  onTenant(t.tenantId, async (q) =>
    (
      await q(
        `select coalesce(a.detail ->> 'audience', a.detail ->> 'after') as named
           from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.object_id = $2
            and (a.detail ? 'audience' or a.detail ? 'after')
          order by a.at, a.id`,
        [t.tenantId, object],
      )
    ).map((r) => String(r.named)),
  );
const SENDS = 'knowledge.ai.sends';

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

/** A dry run and a real run to the point; every version is then above the one it had. */
async function restore(t: RestoreTestTenant): Promise<void> {
  const before = await versionsOf(t);
  const dry = await requestRun(
    { tenantId: t.tenantId, at: at.toISOString(), reason: 'knowledge order test' },
    staff.actor(),
    { source: kit.source, now: later() },
  );
  const previewRunId = (await runToEnd(dry.runId)).id;
  const { runId } = await requestRun(
    { previewRunId, confirmSubdomain: t.subdomain, confirmAccessChanges: true },
    staff.actor(),
    { source: kit.source, now: later() },
  );
  await runToEnd(runId);
  expect(await appliedEntries(t.tenantId, runId)).toHaveLength(1);
  const after = await versionsOf(t);
  expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
  for (const [key, version] of before) expect(after.get(key), key).toBeGreaterThan(version);
}

beforeAll(async () => {
  await kit.cleanUp();
  [staff, h, i, j] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('koh'),
    seedRestoreTenant('koi'),
    seedRestoreTenant('koj'),
  ]);
  await Promise.all([atPoint(h, H), atPoint(i, I), atPoint(j, J)]);

  // The changes of J stay open for a whole capture (copies of the databases), which under load
  // takes longer than a change may; that limit is not what this file tests.
  vi.stubEnv('TENANT_TX_LIMIT_MS', String(HOOK_MS));
  const straddle = [
    mark(j, J.marked, 'internal', FACT_VERSION),
    mark(j, J.markedLongBefore, 'internal', FACT_VERSION),
    sends(j, 'off', SETTING_VERSION),
  ];
  await Promise.all(straddle.map((x) => x.began));
  at = new Date();
  await kit.capture(at);
  for (const change of straddle) await change.commit();
  vi.unstubAllEnvs();
  // Two of them began two minutes earlier still.
  await onTenant(j.tenantId, async (q) => {
    for (const table of ['tenant.audit_log', 'tenant.audit_log_v2']) {
      await q(
        `update ${table} set at = at - interval '2 minutes'
          where tenant_id = $1::uuid and object_id = any($2::text[])`,
        [j.tenantId, [J.markedLongBefore, SENDS]],
      );
    }
  });

  // H: the stricter one begins first and commits last.
  await overlap(
    () => mark(h, H.marked, 'internal', FACT_VERSION + 1),
    () => mark(h, H.marked, 'public', FACT_VERSION),
    'reversed',
  );
  await overlap(
    () => sends(h, 'off', SETTING_VERSION + 1),
    () => sends(h, 'public', SETTING_VERSION),
    'reversed',
  );

  // I: committed in the order they began in.
  await overlap(
    () => mark(i, I.eased, 'internal', FACT_VERSION),
    () => mark(i, I.eased, 'public', FACT_VERSION + 1),
    'as begun',
  );
  await overlap(
    () => mark(i, I.marked, 'public', FACT_VERSION),
    () => mark(i, I.marked, 'internal', FACT_VERSION + 1),
    'as begun',
  );
  await overlap(
    () => sends(i, 'off', SETTING_VERSION),
    () => sends(i, 'all', SETTING_VERSION + 1),
    'as begun',
  );
  await mark(i, I.archived, 'internal', FACT_VERSION).commit();
  await held(i, (db, actor) =>
    archiveItem(db, actor, { id: I.archived, expectedVersion: FACT_VERSION + 1, archived: true }),
  ).commit();
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a restore keeps what was in force when changes overlap', () => {
  it(
    'H: two that commit in the reverse of the order they began in: the last commit counts',
    async () => {
      // The audit rows say the opposite: by their time the looser one came last.
      expect(await byBeginTime(h, H.marked)).toEqual(['internal', 'public']);
      expect(await byBeginTime(h, SENDS)).toEqual(['off', 'public']);
      const inForce = { facts: { marked: 'internal', untouched: 'public' }, sends: 'off' };
      expect(await stateOf(h, H)).toEqual(inForce);
      await restore(h);
      expect(await stateOf(h, H)).toEqual(inForce);
    },
    RUN_CASE_MS,
  );

  it(
    'I: two in the order they began in: the last wins; an archived internal fact is internal',
    async () => {
      expect(await byBeginTime(i, I.eased)).toEqual(['internal', 'public']);
      expect(await byBeginTime(i, I.marked)).toEqual(['public', 'internal']);
      expect(await byBeginTime(i, SENDS)).toEqual(['off', 'all']);
      expect(await stateOf(i, I)).toEqual({
        facts: { eased: 'public', marked: 'internal', archived: 'internal archived' },
        sends: 'all',
      });
      await restore(i);
      expect(await stateOf(i, I)).toEqual({
        facts: { eased: 'public', marked: 'internal', archived: 'internal' },
        sends: 'all',
      });
    },
    RUN_CASE_MS,
  );

  it(
    'J: one that began before the point and committed after it counts, however long before',
    async () => {
      const dated = await onTenant(j.tenantId, (q) =>
        q(
          `select a.object_id, extract(epoch from $2::timestamptz - a.at)::float8 as before
             from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = $1::uuid and a.object_id = any($3::text[])`,
          [j.tenantId, at.toISOString(), [J.marked, J.markedLongBefore, SENDS]],
        ),
      );
      const seconds = new Map(dated.map((r) => [String(r.object_id), Number(r.before)]));
      expect(seconds.get(J.marked)).toBeGreaterThan(0);
      expect(seconds.get(J.markedLongBefore)).toBeGreaterThan(120);
      expect(seconds.get(SENDS)).toBeGreaterThan(120);
      const inForce = {
        facts: { marked: 'internal', markedLongBefore: 'internal', untouched: 'public' },
        sends: 'off',
      };
      expect(await stateOf(j, J)).toEqual(inForce);
      await restore(j);
      expect(await stateOf(j, J)).toEqual(inForce);
    },
    RUN_CASE_MS,
  );
});
