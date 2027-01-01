// The built-in restore step `records.imports.stop` (docs/design/part-06.md 2.11, T06CS05b): a
// tenant restore leaves no CSV import that would resume. `tenant.imports` and
// `tenant.import_chunks` are restored, `tenant.command_log` is kept, so an import the restore point
// holds `queued` or `running` would skip the rows whose commands were claimed after the point: the
// swap fails it (`finished_at`, the error `restored`) and deletes its chunks. A finished import is
// untouched, and another tenant's running import is never seen. One capture (tag
// `admin-restore-imports`), one dry run and one real run of A, with no replay hook but
// the product's own `intake.stop`, `knowledge.audience` and `preparation.erasures`.
import { type JsonObject, TENANT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  BUILT_IN_REPLAYS,
  IMPORTS_STOP,
  restoreReplays,
  TOTALS_REBUILD,
  VERSIONS_RAISE,
} from '../../src/restore/replay.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { appliedEntries, onTenant, type Query } from './swap-support.ts';

const kit = restoreKit('admin-restore-imports');
const HOOK_MS = 120_000;
const RUN_CASE_MS = 120_000;
const REASON = `imports-restore-${newId().slice(-10)} restore`;

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let at: Date;

/** A's imports at the restore point, and B's. */
const I = { running: newId(), queued: newId(), done: newId(), later: newId(), bRunning: newId() };
const TYPE = newId();

let ahead = 0;
const engine = (): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs: 20_000,
  };
};

async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine());
    if (res.done || res.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

async function addImport(
  q: Query,
  tenant: RestoreTestTenant,
  id: string,
  status: string,
  chunks: number,
): Promise<void> {
  const finished = status === 'done' ? 'now()' : 'null';
  await q(
    `insert into tenant.imports
       (tenant_id, id, type_id, mode, status, header, rows, next_row, created, failed, errors,
        created_by, finished_at)
     values ($1::uuid, $2::uuid, $3::uuid, 'create', $4, '["name"]'::jsonb, 600, 0, 0, 0,
             '[]'::jsonb, $5::uuid, ${finished})`,
    [tenant.tenantId, id, TYPE, status, tenant.ownerId],
  );
  for (let seq = 0; seq < chunks; seq++) {
    await q(
      `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
       values ($1::uuid, $2::uuid, $3, $4, $5::jsonb)`,
      [
        tenant.tenantId,
        id,
        seq,
        seq * 500,
        JSON.stringify([{ commandId: newId(), cells: ['personal data'] }]),
      ],
    );
  }
}

/** The tenant's imports by id, and the import ids of its chunks. */
async function importsOf(tenant: RestoreTestTenant) {
  return onTenant(tenant.tenantId, async (q) => {
    const rows = await q(
      `select id::text as id, status, rows, next_row, created, failed, errors, created_by::text
              as created_by, to_char(finished_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') as finished_at
         from tenant.imports where tenant_id = $1::uuid`,
      [tenant.tenantId],
    );
    const chunks = await q(
      `select import_id::text as import_id from tenant.import_chunks where tenant_id = $1::uuid`,
      [tenant.tenantId],
    );
    return {
      imports: new Map(rows.map((r) => [String(r.id), r])),
      chunks: chunks.map((c) => String(c.import_id)),
    };
  });
}

let aBefore: Awaited<ReturnType<typeof importsOf>>;
let bBefore: Awaited<ReturnType<typeof importsOf>>;

beforeAll(async () => {
  await kit.cleanUp();
  [staff, a, b] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('ia'),
    seedRestoreTenant('ib'),
  ]);
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  // At the point: A has a running import with two chunks, a queued one with one, a done one.
  await onTenant(a.tenantId, async (q) => {
    await addImport(q, a, I.running, 'running', 2);
    await addImport(q, a, I.queued, 'queued', 1);
    await addImport(q, a, I.done, 'done', 0);
  });
  await onTenant(b.tenantId, (q) => addImport(q, b, I.bRunning, 'running', 1));
  aBefore = await importsOf(a);
  await kit.capture(takenAt);
  // After the point: an import A started later, which the restore takes away with its chunk.
  await onTenant(a.tenantId, (q) => addImport(q, a, I.later, 'running', 1));
  bBefore = await importsOf(b);
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a tenant restore and the imports of the restore point', () => {
  it('the import tables are restore tables and the step is built in', () => {
    expect(TENANT_TABLES.imports?.restore).toBe('restore');
    expect(TENANT_TABLES.import_chunks?.restore).toBe('restore');
    expect([...BUILT_IN_REPLAYS]).toContain(IMPORTS_STOP);
  });

  it(
    'with no hook registered but `intake.stop`: a running or queued import ends failed without chunks; a done one is untouched',
    async () => {
      expect(restoreReplays().map((h) => h.name)).toEqual([
        'intake.stop',
        'knowledge.audience',
        'preparation.erasures',
      ]);
      const dry = await requestRun(
        { tenantId: a.tenantId, at: at.toISOString(), reason: REASON },
        staff.actor(),
        { source: kit.source },
      );
      const preview = await runToEnd(dry.runId);
      expect([preview.state, preview.errorCode]).toEqual(['done', null]);
      // The dry run changed nothing.
      expect((await importsOf(a)).chunks.sort()).toEqual([...aBefore.chunks, I.later].sort());

      const { runId } = await requestRun(
        { previewRunId: dry.runId, confirmSubdomain: a.subdomain, confirmAccessChanges: true },
        staff.actor(),
        { source: kit.source },
      );
      const run = await runToEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['done', null]);

      const after = await importsOf(a);
      // The import started after the point is gone with its chunk; the three of the point are back.
      expect([...after.imports.keys()].sort()).toEqual([I.running, I.queued, I.done].sort());
      for (const id of [I.running, I.queued]) {
        const row = after.imports.get(id) as JsonObject;
        const was = aBefore.imports.get(id) as JsonObject;
        expect(row.status).toBe('failed');
        expect(row.finished_at).not.toBeNull();
        expect(row.errors).toEqual([{ row: 0, field: null, message: 'restored' }]);
        expect({ ...row, status: null, finished_at: null, errors: null }).toEqual({
          ...was,
          status: null,
          finished_at: null,
          errors: null,
        });
      }
      expect(after.imports.get(I.done)).toEqual(aBefore.imports.get(I.done));
      // No chunk is left: the stopped imports' are deleted, the later one's went with the swap.
      expect(after.chunks).toEqual([]);

      const [detail] = (await appliedEntries(a.tenantId, runId)) as JsonObject[];
      expect(detail?.replays).toEqual([
        VERSIONS_RAISE,
        'config.republish',
        IMPORTS_STOP,
        TOTALS_REBUILD,
        'notifications.sent.keep',
        'inbox.takeover.keep',
        'portal.links.revoke',
        'intake.stop',
        'knowledge.audience',
        'preparation.erasures',
      ]);
      expect(detail?.imports).toEqual({ stopped: 2 });

      // Another tenant's running import is never seen.
      expect(await importsOf(b)).toEqual(bBefore);
    },
    RUN_CASE_MS,
  );
});
