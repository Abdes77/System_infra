// The job `print.outputs.cleanup` (step T10AS05; design part 10, 2.19, 2.20 and 4.2 "Jobs"), run
// through `printOutputsCleanupRun` with a job context whose commits go through `commitChange`,
// and once through `runJobsUntilIdle`. Outputs `done` past `expires_at` and not attached lose
// their bytes first and then become `expired` with their file row deleted; a removal that fails
// leaves the row `done` for the next run; a `failed` row holding a file id is cleaned once;
// attached rows are left; `queued`/`running` rows older than one hour become `failed`
// `print_timeout`; one run changes at most 1,000 rows and asks for `again`; another tenant's
// rows are never touched. The repair of `print.outputAttach` (T10AS07): a file an attach left
// kind `attachment` without a record for more than an hour is an output's again, a younger one is
// left; an output whose file a record claimed is marked attached and never expired or removed.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { enqueueJob, type JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  OUTPUTS_CLEANUP_SLICE,
  PRINT_OUTPUTS_CLEANUP_JOB,
  printOutputsCleanupRun,
} from '../../src/jobs/print-outputs-cleanup.ts';
import { DEAL } from '../procedures/support.ts';
import { inTenant, type PrintWorkspace, printWorkspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** A seam of the object store: every removal is noted, and `onRemove` runs before it. */
const removals = vi.hoisted(() => ({
  seen: [] as string[],
  onRemove: null as null | ((fileId: string) => Promise<void>),
}));

vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...real,
    objectStore: () => {
      const store = real.objectStore();
      if (!store) return store;
      return {
        ...store,
        remove: async (ref: Parameters<typeof store.remove>[0]) => {
          removals.seen.push(ref.fileId);
          if (removals.onRemove) await removals.onRemove(ref.fileId);
          return store.remove(ref);
        },
      };
    },
  };
});

let ws: PrintWorkspace;
let other: PrintWorkspace;
let objects: string;

const stubEnv = () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', objects);
};

/** The context of one run of the job, as the runner gives it; its commits through commitChange. */
function runContext(tenantId: string): JobContext {
  const db = getTenantDb(tenantId);
  return {
    job: PRINT_OUTPUTS_CLEANUP_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${PRINT_OUTPUTS_CLEANUP_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
}

const run = (tenantId = ws.tenantId) => printOutputsCleanupRun(runContext(tenantId));

interface Seed {
  state: 'queued' | 'running' | 'done' | 'failed' | 'expired';
  /** Hours before now. */
  createdHoursAgo?: number;
  /** Hours from now (negative: past). */
  expiresInHours?: number;
  attached?: boolean;
  /** Write a file: its object and its `file_objects` row. */
  file?: boolean;
  /** A file id without object or row. */
  bareFileId?: boolean;
}

/** An output row of `tenantId` as the job would have left it; its id and file id. */
async function seed(
  tenantId: string,
  s: Seed,
): Promise<{ id: string; fileId: string | null; userId: string }> {
  const id = newId();
  const userId = newId();
  const fileId = s.file || s.bareFileId ? newId() : null;
  if (s.file && fileId) {
    await objectStore()?.write({
      tenantId,
      fileId,
      contentType: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF-1.4 test'),
    });
    await inTenant(
      tenantId,
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
       values (current_setting('app.tenant_id')::uuid, $1::uuid, 'print_output', $2,
               'application/pdf', 13, 'clean', $3::uuid)`,
      [fileId, `${fileId}.pdf`, userId],
    );
  }
  const created = s.createdHoursAgo ?? 0;
  await inTenant(
    tenantId,
    `insert into tenant.print_outputs
       (tenant_id, id, user_id, source, format, page_id, type_id, record_id, lang, perm_version,
        state, file_id, size, created_at, expires_at, attached_at)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, $2::uuid, 'print', 'pdf',
             $3::uuid, $4::uuid, $5::uuid, 'en', 1, $6, $7::uuid,
             case when $7::uuid is null then null else 13 end,
             now() - make_interval(hours => $8::int),
             now() + make_interval(hours => $9::int),
             case when $10::boolean then now() else null end)`,
    [
      id,
      userId,
      newId(),
      DEAL,
      newId(),
      s.state,
      fileId,
      created,
      s.expiresInHours ?? 7 * 24 - created,
      s.attached ?? false,
    ],
  );
  return { id, fileId, userId };
}

const outputOf = async (tenantId: string, id: string) =>
  (
    await inTenant<{ state: string; error: string | null; file_id: string | null }>(
      tenantId,
      `select state, error, file_id::text as file_id from tenant.print_outputs
        where tenant_id = current_setting('app.tenant_id')::uuid and id = $1::uuid`,
      [id],
    )
  )[0];

const fileDeleted = async (tenantId: string, fileId: string) =>
  (
    await inTenant<{ deleted: boolean }>(
      tenantId,
      `select deleted_at is not null as deleted from tenant.file_objects
        where tenant_id = current_setting('app.tenant_id')::uuid and id = $1::uuid`,
      [fileId],
    )
  )[0]?.deleted;

const stored = async (tenantId: string, fileId: string) =>
  (await objectStore()?.read({ tenantId, fileId })) !== null;

beforeAll(async () => {
  objects = mkdtempSync(join(tmpdir(), 'erp-cleanup-objects-'));
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await printWorkspace();
  other = await printWorkspace();
}, 240_000);

beforeEach(() => {
  stubEnv();
  removals.seen = [];
  removals.onRemove = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    const ids = [ws.tenantId, other.tenantId];
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 30_000);

describe('print.outputs.cleanup: expired outputs', () => {
  it('removes the bytes before the row changes, then deletes the file row and expires the output', async () => {
    const old = await seed(ws.tenantId, {
      state: 'done',
      file: true,
      createdHoursAgo: 200,
      expiresInHours: -1,
    });
    const fresh = await seed(ws.tenantId, { state: 'done', file: true, createdHoursAgo: 1 });
    const theirs = await seed(other.tenantId, {
      state: 'done',
      file: true,
      createdHoursAgo: 200,
      expiresInHours: -1,
    });
    const atRemoval: { state?: string; deleted?: boolean }[] = [];
    removals.onRemove = async (fileId) => {
      if (fileId !== old.fileId) return;
      atRemoval.push({
        state: (await outputOf(ws.tenantId, old.id))?.state,
        deleted: await fileDeleted(ws.tenantId, fileId),
      });
    };
    expect(await run()).toBeUndefined();
    expect(atRemoval).toEqual([{ state: 'done', deleted: false }]);
    expect(await outputOf(ws.tenantId, old.id)).toMatchObject({ state: 'expired' });
    expect(await fileDeleted(ws.tenantId, old.fileId as string)).toBe(true);
    expect(await stored(ws.tenantId, old.fileId as string)).toBe(false);
    // Not expired yet, and another tenant's: untouched.
    expect(await outputOf(ws.tenantId, fresh.id)).toMatchObject({ state: 'done' });
    expect(await stored(ws.tenantId, fresh.fileId as string)).toBe(true);
    expect(await outputOf(other.tenantId, theirs.id)).toMatchObject({ state: 'done' });
    expect(await fileDeleted(other.tenantId, theirs.fileId as string)).toBe(false);
    expect(await stored(other.tenantId, theirs.fileId as string)).toBe(true);
    expect(removals.seen).not.toContain(theirs.fileId);
    // A second run finds nothing more.
    removals.seen = [];
    expect(await run()).toBeUndefined();
    expect(removals.seen).not.toContain(old.fileId);
  });

  it('leaves the row done when the removal fails, and expires it in the next run', async () => {
    const out = await seed(ws.tenantId, {
      state: 'done',
      file: true,
      createdHoursAgo: 200,
      expiresInHours: -2,
    });
    removals.onRemove = async (fileId) => {
      if (fileId === out.fileId) throw new Error('the store did not answer');
    };
    await run();
    expect(await outputOf(ws.tenantId, out.id)).toMatchObject({ state: 'done' });
    expect(await fileDeleted(ws.tenantId, out.fileId as string)).toBe(false);
    expect(await stored(ws.tenantId, out.fileId as string)).toBe(true);
    removals.onRemove = null;
    await run();
    expect(await outputOf(ws.tenantId, out.id)).toMatchObject({ state: 'expired' });
    expect(await fileDeleted(ws.tenantId, out.fileId as string)).toBe(true);
    expect(await stored(ws.tenantId, out.fileId as string)).toBe(false);
  });

  it('leaves an attached output and its file alone', async () => {
    const out = await seed(ws.tenantId, {
      state: 'done',
      file: true,
      createdHoursAgo: 200,
      expiresInHours: -3,
      attached: true,
    });
    await run();
    expect(await outputOf(ws.tenantId, out.id)).toMatchObject({ state: 'done' });
    expect(await fileDeleted(ws.tenantId, out.fileId as string)).toBe(false);
    expect(await stored(ws.tenantId, out.fileId as string)).toBe(true);
    expect(removals.seen).not.toContain(out.fileId);
  });
});

describe('print.outputs.cleanup: failed outputs with a file', () => {
  it('removes the bytes and the file row once, and clears the file id so the next run skips it', async () => {
    const out = await seed(ws.tenantId, { state: 'failed', file: true, createdHoursAgo: 2 });
    const bare = await seed(ws.tenantId, { state: 'failed', bareFileId: true, createdHoursAgo: 2 });
    await run();
    expect(await outputOf(ws.tenantId, out.id)).toMatchObject({ state: 'failed', file_id: null });
    expect(await fileDeleted(ws.tenantId, out.fileId as string)).toBe(true);
    expect(await stored(ws.tenantId, out.fileId as string)).toBe(false);
    expect(await outputOf(ws.tenantId, bare.id)).toMatchObject({ state: 'failed', file_id: null });
    expect(removals.seen.filter((f) => f === out.fileId)).toHaveLength(1);
    removals.seen = [];
    await run();
    expect(removals.seen).not.toContain(out.fileId);
    expect(removals.seen).not.toContain(bare.fileId);
  });
});

describe('print.outputs.cleanup: stuck outputs', () => {
  it('fails queued and running rows older than one hour with print_timeout, and leaves younger ones', async () => {
    const queued = await seed(ws.tenantId, { state: 'queued', createdHoursAgo: 2 });
    const running = await seed(ws.tenantId, {
      state: 'running',
      createdHoursAgo: 3,
      bareFileId: true,
    });
    const young = await seed(ws.tenantId, { state: 'queued', createdHoursAgo: 0 });
    const theirs = await seed(other.tenantId, { state: 'queued', createdHoursAgo: 2 });
    await run();
    expect(await outputOf(ws.tenantId, queued.id)).toMatchObject({
      state: 'failed',
      error: 'print_timeout',
    });
    expect(await outputOf(ws.tenantId, running.id)).toMatchObject({
      state: 'failed',
      error: 'print_timeout',
      file_id: running.fileId,
    });
    expect(await outputOf(ws.tenantId, young.id)).toMatchObject({ state: 'queued', error: null });
    expect(await outputOf(other.tenantId, theirs.id)).toMatchObject({ state: 'queued' });
    // The failed running row's file is taken by the next run.
    await run();
    expect(await outputOf(ws.tenantId, running.id)).toMatchObject({ file_id: null });
  });
});

describe('print.outputs.cleanup: the slice', () => {
  it('changes at most 1,000 rows per run and asks for again; the next run does the rest', async () => {
    const slice = await printWorkspace();
    await inTenant(
      slice.tenantId,
      `insert into tenant.print_outputs
         (tenant_id, id, user_id, source, format, page_id, lang, perm_version, state, created_at,
          expires_at)
       select current_setting('app.tenant_id')::uuid, gen_random_uuid(), gen_random_uuid(),
              'print', 'pdf', gen_random_uuid(), 'en', 1, 'queued', now() - interval '2 hours',
              now() + interval '6 days'
         from generate_series(1, $1::int)`,
      [OUTPUTS_CLEANUP_SLICE + 1],
    );
    const left = async () =>
      Number(
        (
          await inTenant<{ n: string }>(
            slice.tenantId,
            `select count(*)::text as n from tenant.print_outputs
              where tenant_id = current_setting('app.tenant_id')::uuid and state = 'queued'`,
          )
        )[0]?.n,
      );
    expect(await run(slice.tenantId)).toEqual({ again: { afterSeconds: 1 } });
    expect(await left()).toBe(1);
    expect(await run(slice.tenantId)).toBeUndefined();
    expect(await left()).toBe(0);
    const audit = await inTenant<{ detail: unknown }>(
      slice.tenantId,
      `select detail from tenant.audit_log
        where tenant_id = current_setting('app.tenant_id')::uuid
          and action = 'print.outputs.cleanup'
        order by at`,
    );
    expect(audit.map((a) => a.detail)).toEqual([
      { expired: 0, failedFiles: 0, timedOut: 1000, attachUndone: 0, attachDone: 0 },
      { expired: 0, failedFiles: 0, timedOut: 1, attachUndone: 0, attachDone: 0 },
    ]);
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [slice.tenantId]),
    );
  }, 120_000);
});

describe('print.outputs.cleanup: an attach that stopped between its steps', () => {
  const fileOf = async (tenantId: string, fileId: string) =>
    (
      await inTenant<{ kind: string; deleted: boolean }>(
        tenantId,
        `select kind, deleted_at is not null as deleted from tenant.file_objects
          where tenant_id = current_setting('app.tenant_id')::uuid and id = $1::uuid`,
        [fileId],
      )
    )[0];
  const attachedAt = async (tenantId: string, id: string) =>
    (
      await inTenant<{ attached_at: Date | null }>(
        tenantId,
        `select attached_at from tenant.print_outputs
          where tenant_id = current_setting('app.tenant_id')::uuid and id = $1::uuid`,
        [id],
      )
    )[0]?.attached_at;
  /** The file as the first step of an attach leaves it, `minutesAgo` minutes ago. */
  const started = (tenantId: string, fileId: string, minutesAgo: number) =>
    inTenant(
      tenantId,
      `update tenant.file_objects
          set kind = 'attachment', created_at = now() - make_interval(mins => $2::int)
        where tenant_id = current_setting('app.tenant_id')::uuid and id = $1::uuid`,
      [fileId, minutesAgo],
    );
  /** The file as the record's claim leaves it. */
  const claimed = (tenantId: string, fileId: string) =>
    inTenant(
      tenantId,
      `update tenant.file_objects
          set kind = 'attachment', type_id = $2::uuid, record_id = $3::uuid, field_id = $4::uuid,
              attached_at = now()
        where tenant_id = current_setting('app.tenant_id')::uuid and id = $1::uuid`,
      [fileId, DEAL, newId(), newId()],
    );

  it('puts the kind back after the first step more than an hour ago, and leaves a younger attach', async () => {
    const old = await seed(ws.tenantId, { state: 'done', file: true, createdHoursAgo: 3 });
    const young = await seed(ws.tenantId, { state: 'done', file: true, createdHoursAgo: 3 });
    const theirs = await seed(other.tenantId, { state: 'done', file: true, createdHoursAgo: 3 });
    await started(ws.tenantId, old.fileId as string, 90);
    await started(ws.tenantId, young.fileId as string, 5);
    await started(other.tenantId, theirs.fileId as string, 90);
    await run();
    expect(await fileOf(ws.tenantId, old.fileId as string)).toEqual({
      kind: 'print_output',
      deleted: false,
    });
    expect(await outputOf(ws.tenantId, old.id)).toMatchObject({ state: 'done' });
    expect(await attachedAt(ws.tenantId, old.id)).toBeNull();
    expect(await fileOf(ws.tenantId, young.fileId as string)).toEqual({
      kind: 'attachment',
      deleted: false,
    });
    expect(await fileOf(other.tenantId, theirs.fileId as string)).toEqual({
      kind: 'attachment',
      deleted: false,
    });
    expect(await stored(ws.tenantId, old.fileId as string)).toBe(true);
    const audit = await inTenant<{ detail: { attachUndone: number } }>(
      ws.tenantId,
      `select detail from tenant.audit_log
        where tenant_id = current_setting('app.tenant_id')::uuid
          and action = 'print.outputs.cleanup'
        order by at desc limit 1`,
    );
    expect(audit[0]?.detail.attachUndone).toBe(1);
  });

  it('leaves a file alone that a module took while an attach had stopped', async () => {
    const out = await seed(ws.tenantId, {
      state: 'done',
      file: true,
      createdHoursAgo: 200,
      expiresInHours: -1,
    });
    await started(ws.tenantId, out.fileId as string, 120);
    // As `takeFiles` of `files/take.ts` leaves it.
    await inTenant(
      ws.tenantId,
      `update tenant.file_objects set uploaded_by = null, attached_at = now()
        where tenant_id = current_setting('app.tenant_id')::uuid and id = $1::uuid`,
      [out.fileId],
    );
    await run();
    await run();
    expect(await fileOf(ws.tenantId, out.fileId as string)).toEqual({
      kind: 'attachment',
      deleted: false,
    });
    expect(await stored(ws.tenantId, out.fileId as string)).toBe(true);
    expect(removals.seen).not.toContain(out.fileId);
  });

  it('never expires or removes an output under an attach, and marks one whose file a record claimed attached', async () => {
    const underWay = await seed(ws.tenantId, {
      state: 'done',
      file: true,
      createdHoursAgo: 200,
      expiresInHours: -1,
    });
    const held = await seed(ws.tenantId, {
      state: 'done',
      file: true,
      createdHoursAgo: 200,
      expiresInHours: -1,
    });
    await started(ws.tenantId, underWay.fileId as string, 1);
    await claimed(ws.tenantId, held.fileId as string);
    await run();
    expect(removals.seen).not.toContain(underWay.fileId);
    expect(removals.seen).not.toContain(held.fileId);
    expect(await outputOf(ws.tenantId, underWay.id)).toMatchObject({ state: 'done' });
    expect(await fileOf(ws.tenantId, underWay.fileId as string)).toEqual({
      kind: 'attachment',
      deleted: false,
    });
    expect(await outputOf(ws.tenantId, held.id)).toMatchObject({ state: 'done' });
    expect(await attachedAt(ws.tenantId, held.id)).not.toBeNull();
    expect(await fileOf(ws.tenantId, held.fileId as string)).toEqual({
      kind: 'attachment',
      deleted: false,
    });
    await run();
    expect(await outputOf(ws.tenantId, held.id)).toMatchObject({ state: 'done' });
    expect(await stored(ws.tenantId, held.fileId as string)).toBe(true);
    expect(removals.seen).not.toContain(held.fileId);
    // The attach under way stopped: an hour later its kind is back, and the expired output goes.
    await started(ws.tenantId, underWay.fileId as string, 120);
    await run();
    expect(await fileOf(ws.tenantId, underWay.fileId as string)).toEqual({
      kind: 'print_output',
      deleted: false,
    });
    await run();
    expect(await outputOf(ws.tenantId, underWay.id)).toMatchObject({ state: 'expired' });
    expect(await fileOf(ws.tenantId, underWay.fileId as string)).toEqual({
      kind: 'print_output',
      deleted: true,
    });
  });
});

describe('print.outputs.cleanup: as a job', () => {
  it('runs on the queue for its tenant only', async () => {
    const out = await seed(ws.tenantId, {
      state: 'done',
      file: true,
      createdHoursAgo: 200,
      expiresInHours: -4,
    });
    const theirs = await seed(other.tenantId, {
      state: 'done',
      file: true,
      createdHoursAgo: 200,
      expiresInHours: -4,
    });
    await commitChange(ws.db, {
      actor: { userId: null, staffId: null, requestId: 'print-cleanup-test' },
      action: 'print.test',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => enqueueJob(tx, PRINT_OUTPUTS_CLEANUP_JOB, {}),
      audit: () => ({}),
      events: () => [{ topic: 'print.test', payload: {} }],
    });
    const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    expect(ran.filter((r) => r.job === PRINT_OUTPUTS_CLEANUP_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    expect(await outputOf(ws.tenantId, out.id)).toMatchObject({ state: 'expired' });
    expect(await outputOf(other.tenantId, theirs.id)).toMatchObject({ state: 'done' });
    expect(await stored(other.tenantId, theirs.fileId as string)).toBe(true);
  });
});
