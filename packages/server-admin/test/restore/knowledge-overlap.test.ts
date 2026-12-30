// The replay hook `knowledge.audience` and changes that overlap (finding TWS11-S05d-1;
// docs/DECISIONS.md KR3-9, KR3-11): what was in force is what had committed last, and the restore
// point is what had committed by the capture. The time of an audit row is when its transaction
// began, which says neither. The changes are interleaved by explicit steps (begun, then written and
// committed when told), as in commit-order.test.ts, and write the rows and audit entries the
// product writes: a fact's `audience` and the setting `ai.sends`. The same through the product's own
// changes, with archived facts: knowledge-order.test.ts.
// - H: `public`/`all` and `internal`/`off` commit in the reverse of the order they began in;
// - I: the same, in the order they began in (the control);
// - J: the change to `internal`/`off` begins before the capture and commits after it;
// - P: the last to commit made both looser: the snapshot is as loose, so nothing is kept;
// - R: a restore to a time before the fact takes the internal fact away, and a second one, to a point
//   where it was public, brings it back: no live row says any more that it was internal.
// Two captures (tag `admin-restore-knowledge-overlap`), dropped in `afterAll`.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  type JsonObject,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

const kit = restoreKit('admin-restore-knowledge-overlap');
const HOOK_MS = 120_000;
/** A case with a dry and a real run (a snapshot of copies each), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;

/** Both things a restore may not widen, set together: strict is `internal` and `off`. */
type Mode = 'strict' | 'open';
const AUDIENCE = { strict: 'internal', open: 'public' } as const;
const SENDS = { strict: 'off', open: 'all' } as const;

let staff: RestoreStaff;
let h: RestoreTestTenant;
let i: RestoreTestTenant;
let j: RestoreTestTenant;
let p: RestoreTestTenant;
let r: RestoreTestTenant;
/** The restore point: the moment of the capture. */
let at: Date;
/** The moment of a capture before any fact was made. */
let empty: Date;
/** A second fact of R, never internal. */
const always = newId();
/** The one fact of each tenant. */
const facts = new Map<RestoreTestTenant, string>();
const factOf = (t: RestoreTestTenant) => facts.get(t) as string;

const actorOf = (t: RestoreTestTenant): Actor => ({
  userId: t.ownerId,
  staffId: null,
  requestId: newId(),
});

/** One change in two steps: begun (its time is taken), then written and committed when told. */
function stepped(
  t: RestoreTestTenant,
  what: { action: string; object: { kind: string; id: string }; detail: JsonObject },
  write: (tx: TenantWriteTx) => Promise<unknown>,
) {
  let go = () => {};
  const told = new Promise<void>((resolve) => {
    go = resolve;
  });
  let begun = () => {};
  const began = new Promise<void>((resolve) => {
    begun = resolve;
  });
  const done = commitChange(getTenantDb(t.tenantId), {
    actor: actorOf(t),
    action: what.action,
    object: what.object,
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query('select 1');
      begun();
      await told;
      await write(tx);
      return null;
    },
    audit: () => what.detail,
    events: () => [{ topic: 'test.knowledge.overlap', payload: {} }],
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

/** The two changes to `mode`, the fact's and the setting's, begun and committed together. */
function setMode(t: RestoreTestTenant, mode: Mode) {
  const changes = [
    stepped(
      t,
      {
        action: 'knowledge.item.update',
        object: { kind: 'knowledge_item', id: factOf(t) },
        detail: { changed: ['audience'], audience: AUDIENCE[mode] },
      },
      (tx) =>
        tx.query(
          `update tenant.knowledge_items
              set audience = $3, version = version + 1, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [t.tenantId, factOf(t), AUDIENCE[mode]],
        ),
    ),
    stepped(
      t,
      {
        action: 'settings.module.set',
        object: { kind: 'module_setting', id: 'knowledge.ai.sends' },
        detail: { after: SENDS[mode], version: 2 },
      },
      (tx) =>
        tx.query(
          `update tenant.module_settings
              set value = to_jsonb($2::text), version = version + 1, updated_at = now()
            where tenant_id = $1::uuid and module = 'knowledge' and key = 'ai.sends'`,
          [t.tenantId, SENDS[mode]],
        ),
    ),
  ];
  return {
    began: Promise.all(changes.map((c) => c.began)),
    commit: () => Promise.all(changes.map((c) => c.commit())),
  };
}

/** Two pairs of changes begun one after the other and committed in the order given. */
async function overlap(t: RestoreTestTenant, begin: [Mode, Mode], last: 0 | 1): Promise<void> {
  const one = setMode(t, begin[0]);
  await one.began;
  const two = setMode(t, begin[1]);
  await two.began;
  for (const change of last === 0 ? [two, one] : [one, two]) await change.commit();
}

const stateOf = (t: RestoreTestTenant): Promise<{ audience: string; sends: string }> =>
  onTenant(t.tenantId, async (q) => {
    const [row] = await q(
      `select i.audience, s.value #>> '{}' as sends
         from tenant.knowledge_items i, tenant.module_settings s
        where i.tenant_id = $1::uuid and i.id = $2::uuid and s.tenant_id = $1::uuid
          and s.module = 'knowledge' and s.key = 'ai.sends' and s.cleared_at is null`,
      [t.tenantId, factOf(t)],
    );
    return { audience: String(row?.audience), sends: String(row?.sends) };
  });
const STRICT = { audience: 'internal', sends: 'off' };
const OPEN = { audience: 'public', sends: 'all' };

/** What the audit rows name, by their time: the order the transactions BEGAN in. */
const byBeginTime = (t: RestoreTestTenant): Promise<unknown[]> =>
  onTenant(t.tenantId, async (q) =>
    (
      await q(
        `select a.detail ->> 'audience' as audience, a.at from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.action = 'knowledge.item.update'
          order by a.at, a.id`,
        [t.tenantId],
      )
    ).map((r) => r.audience),
  );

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

async function restore(t: RestoreTestTenant, to: Date = at): Promise<void> {
  const opts = () => ({ source: kit.source, now: later() });
  const dry = await requestRun(
    { tenantId: t.tenantId, at: to.toISOString(), reason: 'knowledge overlap test' },
    staff.actor(),
    opts(),
  );
  await runToEnd(dry.runId);
  const { runId } = await requestRun(
    { previewRunId: dry.runId, confirmSubdomain: t.subdomain, confirmAccessChanges: true },
    staff.actor(),
    opts(),
  );
  await runToEnd(runId);
  const [entry, ...more] = (await appliedEntries(t.tenantId, runId)) as JsonObject[];
  expect(more).toEqual([]);
  expect(entry?.replays).toContain('knowledge.audience');
}

beforeAll(async () => {
  await kit.cleanUp();
  [staff, h, i, j, p, r] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('qh'),
    seedRestoreTenant('qi'),
    seedRestoreTenant('qj'),
    seedRestoreTenant('qp'),
    seedRestoreTenant('qr'),
  ]);
  empty = new Date();
  await kit.capture(empty);
  const putFact = (t: RestoreTestTenant, id: string) =>
    onTenant(t.tenantId, (q) =>
      q(
        `insert into tenant.knowledge_items
           (tenant_id, id, origin, category, title, content, audience)
         values ($1::uuid, $2::uuid, 'manual', 'services', 'A fact', 'Its text.', 'public')`,
        [t.tenantId, id],
      ),
    );
  await putFact(r, always);
  for (const t of [h, i, j, p, r]) {
    const id = newId();
    facts.set(t, id);
    await putFact(t, id);
    await onTenant(t.tenantId, (q) =>
      q(
        `insert into tenant.module_settings (tenant_id, module, key, value)
         values ($1::uuid, 'knowledge', 'ai.sends', '"all"'::jsonb)`,
        [t.tenantId],
      ),
    );
  }

  // J's change stays open for a whole capture (copies of the databases), which under load takes
  // longer than a change may; that limit is not what this file tests.
  vi.stubEnv('TENANT_TX_LIMIT_MS', String(HOOK_MS));
  const straddles = setMode(j, 'strict');
  await straddles.began;
  at = new Date();
  await kit.capture(at);
  await straddles.commit();
  vi.unstubAllEnvs();

  await overlap(h, ['strict', 'open'], 0);
  await overlap(i, ['open', 'strict'], 1);
  await overlap(p, ['open', 'strict'], 0);
  const strict = setMode(r, 'strict');
  await strict.began;
  await strict.commit();
}, HOOK_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('what was in force before a restore, of changes that overlap', () => {
  it(
    'made strict by the change that began first and committed last: it stays strict',
    async () => {
      // The audit rows say the opposite: by their time the fact was made public last.
      expect(await byBeginTime(h)).toEqual(['internal', 'public']);
      expect(await stateOf(h)).toEqual(STRICT);
      await restore(h);
      expect(await stateOf(h)).toEqual(STRICT);
    },
    RUN_CASE_MS,
  );

  it(
    'the same two in the order they began in: it stays strict',
    async () => {
      expect(await byBeginTime(i)).toEqual(['public', 'internal']);
      expect(await stateOf(i)).toEqual(STRICT);
      await restore(i);
      expect(await stateOf(i)).toEqual(STRICT);
    },
    RUN_CASE_MS,
  );

  it(
    'made strict by a change that straddles the restore point: it stays strict',
    async () => {
      const [row] = await onTenant(j.tenantId, (q) =>
        q(
          `select a.at from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = $1::uuid and a.action = 'knowledge.item.update'`,
          [j.tenantId],
        ),
      );
      expect(new Date(row?.at as string).getTime()).toBeLessThan(at.getTime());
      expect(await stateOf(j)).toEqual(STRICT);
      await restore(j);
      expect(await stateOf(j)).toEqual(STRICT);
    },
    RUN_CASE_MS,
  );

  it(
    'made looser by the change that committed last: nothing is kept',
    async () => {
      // By their time the fact was made internal last; the live row says public.
      expect(await byBeginTime(p)).toEqual(['public', 'internal']);
      expect(await stateOf(p)).toEqual(OPEN);
      await restore(p);
      expect(await stateOf(p)).toEqual(OPEN);
    },
    RUN_CASE_MS,
  );

  it(
    'taken away by one restore and brought back by the next: it stays strict',
    async () => {
      const audiences = () =>
        onTenant(r.tenantId, async (q) => {
          const rows = await q(
            `select id::text as id, audience from tenant.knowledge_items
              where tenant_id = $1::uuid`,
            [r.tenantId],
          );
          return Object.fromEntries(rows.map((row) => [row.id, row.audience]));
        });
      expect(await stateOf(r)).toEqual(STRICT);
      await restore(r, empty);
      expect(await audiences()).toEqual({});
      await restore(r);
      expect(await audiences()).toEqual({ [factOf(r)]: 'internal', [always]: 'public' });
      expect(await stateOf(r)).toEqual(STRICT);
    },
    2 * RUN_CASE_MS,
  );
});
