// A whole restore by the engine on a database in state B (T12H repair 8; review of the merge of main
// 2efc83bb8, S2): a dry run and a real run of it, from the claim to `done`, where `erp_admin` holds
// nothing in the tenant schemas. Point 4 of `tenant_fn.rule_of_restore` asks for the role that holds the
// rights there (migration 4581); before it every such run ended as `invalid_table` at its first page.
//
// The file has a scratch database of its own, platform and tenant side in one (`scratchInState`); the
// snapshot is a copy taken in state B as well. The request itself still opens the tenant as `erp_admin`
// (`asRequest` of engine.ts, until T12HS09a): for it alone the database is led back to state A.
import { commitVersion } from '@erp/config/server';
import { commitChange, getTenantDb, type JsonObject, TENANT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import {
  closeConnections,
  restoreProcessEnv,
  type ScratchInState,
  scratchInState,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { flipToOps, giveBack } from '../../../db/src/ops-reach.ts';
import { forgetReach } from '../../../db/src/reach.ts';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { cleanState, leadProcess, on, tenantUrl } from '../../../db/test/ops-role/support.ts';
import {
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  type RestoreKit,
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import {
  appliedEntries,
  type Compare,
  captureOf,
  fillTables,
  liveRows,
  onTenant,
  snapshotRows,
  stagePages,
  stateDiff,
  takeEmptySettings,
  tenantState,
  VERSIONED,
} from './swap-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});

const HOOK_MS = 240_000;
const CASE_MS = 240_000;

const byKind = (kind: string): string[] =>
  Object.entries(TENANT_TABLES)
    .filter(([, info]) => info.restore === kind)
    .map(([name]) => name)
    .sort();
const RESTORE_TABLES = byKind('restore');
const KEEP_TABLES = byKind('keep');
/** The configuration's tables get their rows from the configuration store, not the factories. */
const CONFIG_TABLES = [
  'config_versions',
  'config_state',
  'config_draft_entries',
  'config_object_revs',
];
const FILL = [...RESTORE_TABLES.filter((t) => !CONFIG_TABLES.includes(t)), ...KEEP_TABLES];

let own: ScratchInState;
let back = (): void => {};
let kit: RestoreKit;
let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let at: Date;
let captures: string[] = [];

/** What the process keeps about the database, which another state makes wrong. */
function forget(): void {
  resetRegistryCaches();
  forgetReach('main');
}

/** `work` while the database is in state A; before and after it is in state B, whole. */
async function inStateA<T>(work: () => Promise<T>): Promise<T> {
  const url = tenantUrl(own.env);
  await on(url, (sql) => giveBack(sql, 'main'));
  forget();
  const result = await work();
  await on(url, (sql) => flipToOps(sql, 'main'));
  forget();
  expect(await on(url, cleanState)).toBe('B');
  return result;
}

/** Runs the engine until the run has ended, as the staff job calls it. */
async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const { done, state } = await advanceRun(runId, {
      leaseOwner: runId,
      source: kit.source,
      objectStore: null,
    });
    if (done || state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

const configOf = (...keys: string[]) => ({
  schemaVersion: 1,
  objects: keys.map((key) => ({
    id: newId(),
    kind: 'record_type' as const,
    key,
    rev: 1,
    body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
  })),
});

/** An event of the tenant that waits, with its pointer. */
const writeEvent = (tenant: RestoreTestTenant, topic: string): Promise<unknown> =>
  commitChange(getTenantDb(tenant.tenantId), {
    actor: { userId: tenant.ownerId, staffId: null, requestId: newId() },
    action: 'statebtest.event',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [{ topic, payload: {} }],
  });

beforeAll(async () => {
  own = await scratchInState('B');
  back = leadProcess(own.env);
  forget();
  kit = restoreKit('admin-restore-state-b', own.env);
  await kit.cleanUp();
  [staff, a, b] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('a'),
    seedRestoreTenant('b'),
  ]);
  // The factories write the old record table, which a restore leaves alone in the layout `split`.
  await setRecordStorage(a.tenantId, 'legacy');
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  const first = configOf('x_state_b_one');
  await commitVersion(
    getTenantDb(a.tenantId),
    { userId: a.ownerId, staffId: null, requestId: newId() },
    { source: 'provision', expectedVersion: null, pins: [], doc: first, storage: 2 },
  );
  await Promise.all([a, b].map((tenant) => fillTables(tenant.tenantId, FILL)));
  captures = await kit.capture(takenAt);
  // Since the restore point: another row in every table, another configuration, waiting events.
  await Promise.all([a, b].map((tenant) => fillTables(tenant.tenantId, FILL)));
  await commitVersion(
    getTenantDb(a.tenantId),
    { userId: a.ownerId, staffId: null, requestId: newId() },
    {
      source: 'upgrade',
      expectedVersion: 1,
      pins: [],
      doc: { ...first, objects: [...first.objects, ...configOf('x_state_b_two').objects] },
    },
  );
  await Promise.all([a, b].map((tenant) => writeEvent(tenant, 'statebtest.mail.send')));
}, HOOK_MS);

afterAll(async () => {
  await kit?.cleanUp();
  await closeConnections();
  back();
  forget();
  await own?.drop();
  restoreProcessEnv(envBefore);
  vi.resetModules();
}, HOOK_MS);

describe('a restore on a database in state B', () => {
  it(
    'runs from the request to its end as erp_ops: the rows of the point are back, the rest is untouched',
    async () => {
      // erp_admin holds nothing there, so nothing below can have been its work.
      await expect(
        on(tenantUrl(own.env, 'ADMIN'), (sql) => sql.unsafe('select 1 from tenant.records')),
      ).rejects.toMatchObject({ code: '42501' });

      const { runId: previewId } = await inStateA(() =>
        requestRun(
          { tenantId: a.tenantId, at: at.toISOString(), reason: 'restore in state B' },
          staff.actor(),
          { source: kit.source },
        ),
      );
      const preview = await runToEnd(previewId);
      expect([preview.state, preview.errorCode]).toEqual(['done', null]);

      const { runId } = await inStateA(() =>
        requestRun(
          {
            previewRunId: previewId,
            confirmSubdomain: a.subdomain,
            confirmAccessChanges: true,
          },
          staff.actor(),
          { source: kit.source },
        ),
      );
      const [before, others] = [await tenantState(a.tenantId), await tenantState(b.tenantId)];
      const run = await runToEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      expect(run.swappedAt).not.toBeNull();
      expect(await on(tenantUrl(own.env), cleanState)).toBe('B');

      // Every restore table is that of the snapshot, but for what the steps of the swap write.
      const [applied, ...more] = (await appliedEntries(a.tenantId, runId)) as JsonObject[];
      expect(more).toEqual([]);
      const config = (applied as JsonObject).config as JsonObject;
      const compare: Record<string, Compare> = {};
      for (const table of RESTORE_TABLES) compare[table] = {};
      for (const table of VERSIONED) compare[table] = { leaveOut: ['version'] };
      compare.config_versions = {
        where: `t.version <> ${Number(config.version)}`,
      };
      compare.config_state = {
        leaveOut: ['published_version', 'draft_base_version', 'draft_rev'],
      };
      compare.imports = { leaveOut: ['status', 'finished_at', 'errors'] };
      const live = await liveRows(a.tenantId, compare);
      const snap = await snapshotRows(a.tenantId, await captureOf(a.tenantId, captures), compare);
      await takeEmptySettings(a.tenantId, live, snap);
      for (const table of RESTORE_TABLES)
        expect([table, live[table]]).toEqual([table, snap[table]]);
      // And there was something to undo in nearly all of them.
      const { tables } = run.report.swap as { tables: Record<string, JsonObject> };
      const undone = RESTORE_TABLES.filter(
        (table) => Number(tables[table]?.deleted) > Number(tables[table]?.inserted),
      );
      expect(undone.length).toBeGreaterThan(RESTORE_TABLES.length / 2);

      // No kept row is gone, no row of the other tenant changed, and no page is left.
      const gone = stateDiff(before, await tenantState(a.tenantId)).removed;
      expect(
        gone.filter((key) => {
          const table = String(key.split('|')[0]);
          // The step `records.totals.rebuild` makes these anew.
          return KEEP_TABLES.includes(table) && table !== 'totals_rollups';
        }),
      ).toEqual([]);
      const diff = stateDiff(others, await tenantState(b.tenantId));
      expect(diff).toEqual({ removed: [], changed: [], added: [] });
      expect(await stagePages(a.tenantId)).toBe(0);

      // The queue was rebuilt by the role of the reach, and the log says so.
      const rebuilt = await onTenant(a.tenantId, (q) =>
        q(
          `select distinct detail->>'role' as role from tenant.audit_log
            where tenant_id = $1::uuid and action = 'jobs.rebuild'
           union select distinct detail->>'role' from tenant.audit_log_v2
            where tenant_id = $1::uuid and action = 'jobs.rebuild'`,
          [a.tenantId],
        ),
      );
      expect(rebuilt).toEqual([{ role: 'ops' }]);
      const finished = await withConn('admin', 'platform', (c) =>
        c.query(
          `select detail->>'state' as state from platform.staff_audit
            where action = 'tenantRestore.finished' and detail->>'runId' = $1`,
          [runId],
        ),
      );
      expect(finished).toEqual([{ state: 'done' }]);
    },
    CASE_MS,
  );
});
