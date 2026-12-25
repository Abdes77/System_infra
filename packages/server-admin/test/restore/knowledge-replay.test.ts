// The replay hook `knowledge.audience` (TWS5S09): a tenant restore never widens who may know a
// fact, nor what of the facts may go to an AI provider. Of what was in force before the restore
// and what the snapshot holds, the stricter stays.
// - Two whole runs over one capture (tag `admin-restore-knowledge`): A, whose facts were marked
//   and whose setting was first set after the point, and C, whose facts are staged without the
//   column `audience`, as from a snapshot before migration 4540. B is never run and holds facts
//   with the same ids and changes of its own: none of its rows changes.
// - The two steps of the hook alone, in a change of the admin role, in the order of the swap: what
//   is in force is read, the rows are put back as the snapshot has them, the repair runs (twice).
//   The setting case by case, changes written to either log table, and the tenant every statement
//   is bound to.
// - Who has the hook: a process that loads only the staff jobs (the command line's is in
//   tools/tenant-restore/test/cli.test.ts).
// Changes that overlap, or straddle the point, are in knowledge-order.test.ts.
// Rows of the restore point are written by SQL, without an audit entry: the capture is dated
// back, so an entry written now would lie after the point.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { type Actor, commitChange, getTenantDb, restoreStagePut } from '@erp/db';
import { newId } from '@erp/db/id';
import { useTestLogFlag } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { keepStricterAfterRestore, readKnowledgeInForce } from '@erp/server/knowledge/restore';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  archiveItem,
  createItem,
  type KnowledgeAudience,
  pinItem,
  readItem,
  updateItem,
} from '../../../server/src/knowledge/items.ts';
import type { AiSends } from '../../../server/src/knowledge/settings.ts';
import { resetTenantValue, setTenantValue } from '../../../server/src/settings-module/store.ts';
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
import { onTenant, type Query, tenantState } from './swap-support.ts';

const kit = restoreKit('admin-restore-knowledge');
const HOOK_MS = 120_000;
const RUN_CASE_MS = 120_000;
/** A cold `tsx` start on a busy machine; the case waits longer than its child. */
const CHILD_MS = 60_000;
const SPAWN_CASE_MS = 70_000;
const SETTING = { module: 'knowledge', key: 'ai.sends' } as const;

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let c: RestoreTestTenant;
/** The tenant of the facts' cases without a run. */
let d: RestoreTestTenant;
let at: Date;

/** The facts, named for what happened to them since the point. */
const F = {
  markedInternal: newId(),
  madePublic: newId(),
  untouched: newId(),
  internalThenText: newId(),
  internalThenPublic: newId(),
  internalBefore: newId(),
};
const C = { markedInternal: newId(), untouched: newId(), internalAtPoint: newId() };

const actorOf = (tenant: RestoreTestTenant): Actor => ({
  userId: tenant.ownerId,
  staffId: null,
  requestId: newId(),
});

// ---- rows ----

/** A fact as the restore point holds it, at version 3. */
const putFact = (tenant: RestoreTestTenant, id: string, audience: KnowledgeAudience) =>
  onTenant(tenant.tenantId, (q) =>
    q(
      `insert into tenant.knowledge_items
         (tenant_id, id, origin, category, title, content, audience, version, updated_at)
       values ($1::uuid, $2::uuid, 'manual', 'services', 'At the point', 'As it was.', $3, 3,
               '2026-01-05T08:00:00Z')`,
      [tenant.tenantId, id, audience],
    ),
  );

/** The tenant's facts by id: every column but the generated one. */
async function factsOf(tenant: RestoreTestTenant): Promise<Record<string, FactRow>> {
  const rows = await onTenant(tenant.tenantId, (q) =>
    q(
      `select to_jsonb(i) - 'search' as fact from tenant.knowledge_items i
        where i.tenant_id = $1::uuid`,
      [tenant.tenantId],
    ),
  );
  return Object.fromEntries(rows.map((r) => [(r.fact as FactRow).id, r.fact as FactRow]));
}
interface FactRow {
  id: string;
  audience: string;
  version: number;
  updated_at: string;
  [column: string]: unknown;
}

const change = async (
  tenant: RestoreTestTenant,
  id: string,
  input: { audience?: KnowledgeAudience; content?: string },
): Promise<void> => {
  const db = getTenantDb(tenant.tenantId);
  const expectedVersion = (await readItem(db, id))?.version as number;
  await updateItem(db, actorOf(tenant), { id, expectedVersion, ...input });
};

interface SettingRow {
  value: unknown;
  version: number;
  cleared: boolean;
  updatedBy: string | null;
}

type Stored = { value: unknown; version: number } | null;

/** Replaces the tenant's row of the setting, as a restore does; null: the snapshot has none. */
async function replaceSetting(q: Query, tenant: RestoreTestTenant, row: Stored): Promise<void> {
  await q('delete from tenant.module_settings where tenant_id = $1::uuid', [tenant.tenantId]);
  if (row === null) return;
  await q(
    `insert into tenant.module_settings (tenant_id, module, key, value, cleared_at, version)
     values ($1::uuid, 'knowledge', 'ai.sends', $2::text::jsonb,
             case when $2::text is null then now() end, $3)`,
    [tenant.tenantId, row.value === null ? null : JSON.stringify(row.value), row.version],
  );
}
const putSetting = (tenant: RestoreTestTenant, row: Stored): Promise<void> =>
  onTenant(tenant.tenantId, (q) => replaceSetting(q, tenant, row));

async function settingOf(tenant: RestoreTestTenant): Promise<SettingRow | null> {
  const [row] = await onTenant(tenant.tenantId, (q) =>
    q(
      `select value, version, cleared_at is not null as cleared, updated_by::text as updated_by
         from tenant.module_settings
        where tenant_id = $1::uuid and module = 'knowledge' and key = 'ai.sends'`,
      [tenant.tenantId],
    ),
  );
  if (row === undefined) return null;
  return {
    value: row.value,
    version: Number(row.version),
    cleared: row.cleared === true,
    updatedBy: row.updated_by === null ? null : String(row.updated_by),
  };
}

/** One change of the setting by the tenant's owner: a value, or `reset`. */
async function setSends(tenant: RestoreTestTenant, value: AiSends | 'reset'): Promise<void> {
  const db = getTenantDb(tenant.tenantId);
  const version = (await settingOf(tenant))?.version ?? null;
  if (value === 'reset') {
    await resetTenantValue(db, actorOf(tenant), { ...SETTING, expectedVersion: version as number });
  } else {
    await setTenantValue(db, actorOf(tenant), { ...SETTING, value, expectedVersion: version });
  }
}

// ---- the engine and the repair ----

let ahead = 0;
/** Each call is a new worker, after the lease of the last one. */
const engine = (budgetMs: number): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs,
  };
};

async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine(20_000));
    if (res.done || res.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

/** A finished dry run of the tenant, then its real run (not advanced). */
async function realRun(tenant: RestoreTestTenant): Promise<string> {
  const dry = await requestRun(
    { tenantId: tenant.tenantId, at: at.toISOString(), reason: 'knowledge restore test' },
    staff.actor(),
    { source: kit.source },
  );
  const preview = await runToEnd(dry.runId);
  expect([preview.state, preview.errorCode]).toEqual(['done', null]);
  const { runId } = await requestRun(
    { previewRunId: dry.runId, confirmSubdomain: tenant.subdomain, confirmAccessChanges: true },
    staff.actor(),
    { source: kit.source },
  );
  return runId;
}

/**
 * The hook's two steps in a change of the admin role, as the swap runs them: `putBack` replaces
 * the rows by those of the snapshot, between the two.
 */
async function restoreRows(
  tenant: RestoreTestTenant,
  putBack: (q: Query) => Promise<unknown>,
): Promise<void> {
  await commitChange(getTenantDb(tenant.tenantId, 'admin'), {
    actor: { userId: null, staffId: staff.staffId, requestId: newId() },
    action: 'test.restore.repair',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const inForce = await readKnowledgeInForce(tx);
      await putBack((text, params) => tx.query(text, params));
      await keepStricterAfterRestore(tx, inForce);
      // The second run finds nothing to change.
      await keepStricterAfterRestore(tx, inForce);
      return null;
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.restore.repair', payload: {} }],
  });
}

let bBefore: Awaited<ReturnType<typeof tenantState>>;
let aAtPoint: Record<string, FactRow>;

beforeAll(async () => {
  await kit.cleanUp();
  [staff, a, b, c, d] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('ka'),
    seedRestoreTenant('kb'),
    seedRestoreTenant('kc'),
    seedRestoreTenant('kd'),
  ]);
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);

  // At the point. B holds two of A's ids.
  for (const [name, id] of Object.entries(F)) {
    await putFact(a, id, name === 'madePublic' ? 'internal' : 'public');
  }
  await putFact(b, F.markedInternal, 'public');
  await putFact(b, F.untouched, 'public');
  await putSetting(b, { value: 'all', version: 1 });
  await putFact(c, C.markedInternal, 'public');
  await putFact(c, C.untouched, 'public');
  await putFact(c, C.internalAtPoint, 'internal');
  await putSetting(c, { value: 'all', version: 1 });
  aAtPoint = await factsOf(a);
  await kit.capture(takenAt);

  // Since the point, through the store. An entry that names an audience the live row does not have
  // decides nothing.
  await onTenant(a.tenantId, (q) =>
    q(
      `insert into tenant.audit_log (tenant_id, id, at, action, object_kind, object_id, detail)
       values ($1::uuid, $2::uuid, $3::timestamptz, 'knowledge.item.update', 'knowledge_item', $4,
               '{"changed": ["audience"], "audience": "internal"}'::jsonb)`,
      [a.tenantId, newId(), new Date(at.getTime() - 60_000).toISOString(), F.internalBefore],
    ),
  );
  await change(a, F.markedInternal, { audience: 'internal' });
  await change(a, F.madePublic, { audience: 'public' });
  await change(a, F.untouched, { content: 'Another text.' });
  await change(a, F.internalThenText, { audience: 'internal' });
  await change(a, F.internalThenText, { content: 'Another text.' });
  await change(a, F.internalThenPublic, { audience: 'internal' });
  await change(a, F.internalThenPublic, { audience: 'public' });
  // Made after the point: gone with the restore, whatever its entry says.
  await createItem(getTenantDb(a.tenantId), actorOf(a), {
    category: 'services',
    title: 'Later',
    content: 'Made later.',
    audience: 'internal',
  });
  await setSends(a, 'off');
  // B marks the fact A left alone; A's own row of that id must not follow.
  await change(b, F.untouched, { audience: 'internal' });
  await setSends(b, 'public');
  await change(c, C.markedInternal, { audience: 'internal' });
  await setSends(c, 'public');
  bBefore = await tenantState(b.tenantId);
}, HOOK_MS);

afterEach(() => {
  useTestLogFlag(null);
  vi.restoreAllMocks();
});

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a whole restore', () => {
  it(
    'keeps a fact internal and the setting off; the rest is as in the snapshot, and B is untouched',
    async () => {
      const run = await runToEnd(await realRun(a));
      expect([run.state, run.errorCode]).toEqual(['done', null]);

      const after = await factsOf(a);
      expect(Object.keys(after).sort()).toEqual(Object.values(F).sort());
      const audiences = Object.entries(F).map(([name, id]) => [name, after[id]?.audience]);
      expect(Object.fromEntries(audiences)).toEqual({
        markedInternal: 'internal',
        madePublic: 'internal',
        untouched: 'public',
        internalThenText: 'internal',
        internalThenPublic: 'public',
        internalBefore: 'public',
      });
      // The swap gives every row one version above the greatest live one, 5 (KR3-1); a fact the
      // hook marks gets the next.
      const raised = 6;
      for (const [id, was] of Object.entries(aAtPoint)) {
        const now = after[id] as FactRow;
        if (id === F.markedInternal || id === F.internalThenText) {
          expect(now.version).toBe(raised + 1);
          expect(Date.parse(now.updated_at)).toBeGreaterThan(at.getTime());
          const { audience, version, updated_at } = now;
          expect(now).toEqual({ ...was, audience, version, updated_at });
        } else {
          expect(now).toEqual({ ...was, version: raised });
        }
      }
      // The snapshot has no row of the setting; the live one was version 1, its empty form 2.
      expect(await settingOf(a)).toEqual({
        value: 'off',
        version: 3,
        cleared: false,
        updatedBy: a.ownerId,
      });
      expect(await tenantState(b.tenantId)).toEqual(bBefore);
    },
    RUN_CASE_MS,
  );

  it(
    'a snapshot without the column: a fact marked internal since is internal, not the default',
    async () => {
      const runId = await realRun(c);
      for (let i = 0; i < 400; i++) {
        if ((await loadRestoreRun(runId))?.state === 'swapping') break;
        await advanceRun(runId, engine(0));
      }
      expect((await loadRestoreRun(runId))?.state).toBe('swapping');
      // The staged page as a snapshot from before migration 4540 gives it.
      const [page] = await onTenant(c.tenantId, (q) =>
        q(
          `select columns, (select jsonb_agg(r - 'audience' - 'taken_at')
                              from jsonb_array_elements(rows) r)::text as rows
             from tenant.restore_stage
            where tenant_id = $1::uuid and run_id = $2::uuid and table_name = 'knowledge_items'
              and seq = 0`,
          [c.tenantId, runId],
        ),
      );
      const columns = page?.columns as string[];
      expect(columns).toContain('audience');
      const old = columns.filter((name) => name !== 'audience' && name !== 'taken_at');
      const rows = String(page?.rows);
      expect(await restoreStagePut(c.tenantId, runId, 'knowledge_items', 0, old, rows)).toBe(3);

      const run = await runToEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      const after = await factsOf(c);
      expect(Object.values(C).map((id) => [after[id]?.audience, after[id]?.version])).toEqual([
        ['internal', 6],
        ['public', 5],
        // It came back as the default, public (the raised version is 5, so the hook wrote it), and
        // the live row said internal.
        ['internal', 6],
      ]);
      // `all` in the snapshot, `public` since.
      expect(await settingOf(c)).toMatchObject({ value: 'public', version: 4, cleared: false });
    },
    RUN_CASE_MS,
  );
});

describe('the setting ai.sends', () => {
  /** The row at the point, the changes since, and the row after the repair. */
  const cases: [string, Stored, (AiSends | 'reset')[], Stored][] = [
    ['off since, all in the snapshot', v('all', 1), ['off'], v('off', 3)],
    ['off since, public in the snapshot', v('public', 1), ['off'], v('off', 3)],
    ['off since, no row in the snapshot', null, ['off'], v('off', 2)],
    ['off since, reset in the snapshot', v(null, 4), ['off'], v('off', 6)],
    ['public since, all in the snapshot', v('all', 1), ['public'], v('public', 3)],
    ['all since, public in the snapshot', v('public', 1), ['all'], v('public', 1)],
    ['all since, no row in the snapshot', null, ['all'], null],
    ['public since, off in the snapshot', v('off', 1), ['public'], v('off', 1)],
    ['a reset since, all in the snapshot', v('all', 1), ['reset'], v('public', 3)],
    ['a reset since, off in the snapshot', v('off', 1), ['reset'], v('off', 1)],
    ['off, then all: the last one was in force', v('public', 1), ['off', 'all'], v('public', 1)],
    ['no change since', v('all', 1), [], v('all', 1)],
  ];
  function v(value: unknown, version: number): Stored {
    return { value, version };
  }

  it.each(cases)('%s', async (_name, snapshot, since, expected) => {
    const tenant = await seedRestoreTenant('ks');
    await putSetting(tenant, snapshot);
    for (const value of since) await setSends(tenant, value);
    await restoreRows(tenant, (q) => replaceSetting(q, tenant, snapshot));
    const row = await settingOf(tenant);
    expect(row && { value: row.value, version: row.version }).toEqual(expected);
    expect(row?.cleared ?? false).toBe(false);
  });

  it('the version is above the restored one when that is the greater', async () => {
    const tenant = await seedRestoreTenant('kv');
    await setSends(tenant, 'off');
    await restoreRows(tenant, (q) => replaceSetting(q, tenant, { value: 'all', version: 9 }));
    expect(await settingOf(tenant)).toMatchObject({ value: 'off', version: 10 });
  });

  it('a restored value that is not one of the three counts as off and stays', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tenant = await seedRestoreTenant('ki');
    await setSends(tenant, 'public');
    await restoreRows(tenant, (q) =>
      replaceSetting(q, tenant, { value: 'everything', version: 1 }),
    );
    expect(await settingOf(tenant)).toMatchObject({ value: 'everything', version: 1 });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('everything');
  });

  it('a value in force that is not one of the three counts as off, and off is kept', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tenant = await seedRestoreTenant('kj');
    await putSetting(tenant, { value: 'everything', version: 4 });
    await restoreRows(tenant, (q) => replaceSetting(q, tenant, v('all', 1)));
    expect(await settingOf(tenant)).toMatchObject({ value: 'off', version: 5, cleared: false });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('everything');
  });

  it('no row in force counts as the default, public', async () => {
    const tenant = await seedRestoreTenant('kn');
    await restoreRows(tenant, (q) => replaceSetting(q, tenant, v('all', 1)));
    expect(await settingOf(tenant)).toEqual({
      value: 'public',
      version: 2,
      cleared: false,
      updatedBy: null,
    });
    await restoreRows(tenant, (q) => replaceSetting(q, tenant, v('off', 1)));
    expect(await settingOf(tenant)).toMatchObject({ value: 'off', version: 1 });
  });
});

describe('the facts without a run', () => {
  /** Puts the fact back as the snapshot holds it. */
  const rewind = (id: string) => (q: Query) =>
    q(
      `update tenant.knowledge_items set audience = 'public', version = 3, archived_at = null
        where tenant_id = $1::uuid and id = $2::uuid`,
      [d.tenantId, id],
    );

  it.each([
    ['internal in the old table, public in the new one', 'internal', 'public', 'public', 3],
    ['public in the old table, internal in the new one', 'public', 'internal', 'internal', 4],
  ] as const)(
    'the last change counts, whichever log table has it: %s',
    async (_name, first, second, audience, version) => {
      const id = newId();
      await putFact(d, id, 'public');
      useTestLogFlag('legacy');
      await change(d, id, { audience: first });
      useTestLogFlag('v2');
      await change(d, id, { audience: second });
      // A later change that names no audience leaves it as it is.
      const db = getTenantDb(d.tenantId);
      const expectedVersion = (await readItem(db, id))?.version as number;
      await pinItem(db, actorOf(d), { id, expectedVersion, pinned: true });
      useTestLogFlag(null);
      await restoreRows(d, rewind(id));
      expect((await factsOf(d))[id]).toMatchObject({ audience, version });
    },
  );

  it('an archived internal fact that comes back active and public is internal', async () => {
    const id = newId();
    await putFact(d, id, 'public');
    await change(d, id, { audience: 'internal' });
    await archiveItem(getTenantDb(d.tenantId), actorOf(d), {
      id,
      expectedVersion: 4,
      archived: true,
    });
    await restoreRows(d, rewind(id));
    expect((await factsOf(d))[id]).toMatchObject({
      audience: 'internal',
      version: 4,
      archived_at: null,
    });
  });

  it('a repair of one tenant reads and writes no other tenant', async () => {
    // B's rows would match by id: D has the same fact, internal in B; B's setting is `public`.
    await putFact(d, F.untouched, 'public');
    await putSetting(d, { value: 'all', version: 1 });
    await restoreRows(d, async () => {});
    expect((await factsOf(d))[F.untouched]).toMatchObject({ audience: 'public', version: 3 });
    expect(await settingOf(d)).toMatchObject({ value: 'all', version: 1 });
    expect(await tenantState(b.tenantId)).toEqual(bBefore);
  });
});

describe('who has the hook', () => {
  it(
    'a process that loads the staff jobs, once',
    () => {
      const child = spawnSync(
        process.execPath,
        [
          '--import',
          'tsx',
          '--input-type=module',
          '-e',
          `import { registerStaffJobs } from './src/jobs/index.ts';
           import { restoreReplays } from './src/restore/replay.ts';
           registerStaffJobs();
           console.log(JSON.stringify(restoreReplays().map((h) => h.name)));
           process.exit(0);`,
        ],
        { cwd: resolve(import.meta.dirname, '../..'), encoding: 'utf8', timeout: CHILD_MS },
      );
      expect([child.status, child.stdout.trim()], child.stderr).toEqual([
        0,
        '["knowledge.audience"]',
      ]);
    },
    SPAWN_CASE_MS,
  );
});
