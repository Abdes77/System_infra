// The stage and the swap of a real tenant restore (docs/design/part-38.md §2.1, §2.2, §2.6, §2.10,
// §2.14, §3.2, §4.2, §4.4; TRST1S06). One capture for the whole file (tag `admin-restore-swap`):
// every tenant gets a row in every restore and kept table before it and another one after it, so
// a real run must take the restore tables back to the capture, keep the kept rows and leave every
// other tenant alone.
// - A: KR2 (its restore tables equal the snapshot's), a replay hook that throws and one that
//   looks, the counters, the configuration's version numbers and the outbox;
// - B: never run: every row of B in every tenant table keeps its key, xmin and hash;
// - T: a cancel during staging, then a swap over a tiny transaction limit (`needs_command`) and its
//   resume without a limit;
// - R: a run stopped after every step (between staging pages, after the swap's commit before the
//   run row was written, at the start of `finishing`, after its pointers); then a second worker in
//   the swap of another run of it;
// - Q: Q38.16, a source failing with a URL and the reason; then its records moving to the split
//   table after the check (`records_copying` at the swap);
// - U: its record layout changed to another settled one after the check (`changed_since:
//   storage_state` at the swap, after the rows were replaced and rolled back);
// - S (TSCH2S07b): a bound schedule with one hold; bookings written with the real `writeHold`
//   while the swap runs, three real runs of one dry run.
// - V: two posted invoices from before the point; another posted, or one paid, after the check, before
//   and while the swap runs (`changed_since:rt_invoice` at the swap).
// Captures and copies are dropped in `afterAll`.
import { setTimeout as sleep } from 'node:timers/promises';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  listVersions,
  loadConfigInput,
  publish,
} from '@erp/config/server';
import {
  type Actor,
  type Change,
  commitChange,
  getTenantDb,
  type JsonObject,
  RESTORE_SWAP_SQL,
  restoreStagePut,
  type SqlRunner,
  TENANT_TABLES,
  type TenantTableInfo,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, pollUntil, restoreProcessEnv, withConn } from '@erp/db/testing';
import { defineJob, enqueueJob, onEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import {
  closedInvoice,
  documentWrite,
  must,
  newEntity,
} from '../../../db/test/documents/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { formatCursor } from '../../../server/src/feed/cursor.ts';
import { changesSince } from '../../../server/src/feed/since.ts';
import { webhooksCleanupRun } from '../../../server/src/jobs/webhooks-cleanup.ts';
import { type HoldResult, writeHold } from '../../../server/src/schedule/holds.ts';
import { redeliver } from '../../../server/src/webhooks/store.ts';
import {
  type AdvanceOptions,
  advanceRun,
  cancelRun,
  loadRestoreRun,
  type RestoreRun,
  type RestoreRunState,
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
  type Compare,
  captureOf,
  expectRaised,
  fillTables,
  liveRows,
  onTenant,
  SEEDED_HOLD,
  seedSchedule,
  snapshotRows,
  stagePages,
  stateDiff,
  takeEmptySettings,
  targetOf,
  tenantState,
  VERSIONED,
  versionsOf,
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

const kit = restoreKit('admin-restore-swap');
const HOOK_MS = 120_000;
/** A case that runs a whole dry or real run (a snapshot of copies), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;
const hex = () => newId().replaceAll('-', '').slice(-10);
/** Every request's reason holds this mark. */
const MARK = `swap-reason-${hex()}`;
const REASON = `${MARK} restore swap`;
const SOURCE_URL = 'postgres://user:secret@host/db';
const MAIL_TOPIC = 'swaptest.mail.send';
const STAFF_TOPIC = 'job.staff.swaptest';

const byKind = (kind: TenantTableInfo['restore']) =>
  Object.entries(TENANT_TABLES)
    .filter(([, info]) => info.restore === kind)
    .map(([name]) => name)
    .sort();
const RESTORE_TABLES = byKind('restore');
/** Never touched by a run: the kept tables, and the assistant's turns (`transient`, TAS1). */
const LIVE_TABLES = [...byKind('keep'), 'assistant_turns'];
/** Swapped as the restore tables once the check phase found them unchanged (design 2.4). */
const GUARD_TABLES = byKind('guard');
/** Guard tables the swap compares and never writes (`tenant_fn.rule_of_restore`, 3811). */
const NEVER_WRITTEN = ['storage_state'];
/** Loaded from the snapshot, then merged to the greater value (design 2.4). */
const COUNTER_TABLES = byKind('counter');
/** The configuration's tables get their rows from the configuration store, not the factories. */
const CONFIG_TABLES = [
  'config_versions',
  'config_state',
  'config_draft_entries',
  'config_object_revs',
];
const FILL_RESTORE = RESTORE_TABLES.filter((t) => !CONFIG_TABLES.includes(t));

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let r: RestoreTestTenant;
let t: RestoreTestTenant;
let q: RestoreTestTenant;
let u: RestoreTestTenant;
let s: RestoreTestTenant;
let v: RestoreTestTenant;
let takenAt: Date;
let at: Date;
let captures: string[] = [];
let txLimitBefore: string | undefined;
let bBefore: Awaited<ReturnType<typeof tenantState>>;

/** R's import, `running` at the restore point. */
const R_IMPORT = newId();

/** S's one hold at the restore point. */
let sHold = '';
/** Writes a payment of one of V's invoices; answers its id. */
async function paymentOf(c: SqlRunner, invoice: string, entity: string): Promise<string> {
  const row = { ...tenantRows.invoicing_payments?.(v.tenantId).row, id: newId() };
  const made = insertSql('invoicing_payments', {
    ...row,
    document_id: invoice,
    legal_entity_id: entity,
  });
  await c.query(made.text, made.params);
  return row.id;
}
/** V's posted invoice, there at the restore point, and one before it by id. */
let vInvoice = '';
let vFirst = '';

/** A's prepared rows and what the configuration looked like. */
const A = {
  r1: newId(),
  r2: newId(),
  type: newId(),
  c1: newId(),
  c2: newId(),
  c3: newId(),
  e1: '',
  e2: '',
  staffEvent: '',
  x: newId(),
  y: newId(),
  w: newId(),
  z: newId(),
  hook: { id: '', jobId: '' },
  /** The loader's answer once warm at version 2. */
  warm: { version: 0, ids: [] as string[] },
};

// ---- the engine, one step at a time ----

let ahead = 0;
/** A clock past every lease written so far: each call is a new worker after the last stopped. */
const later = (): (() => Date) => {
  ahead += 61_000;
  const offset = ahead;
  return () => new Date(Date.now() + offset);
};

const engine = (extra: Partial<AdvanceOptions> = {}): AdvanceOptions => ({
  leaseOwner: newId(),
  now: later(),
  source: kit.source,
  objectStore: null,
  ...extra,
});

/** One step (budget 0): at most one step of one phase. */
async function step(runId: string, extra: Partial<AdvanceOptions> = {}) {
  return advanceRun(runId, engine({ budgetMs: 0, ...extra }));
}

async function runToEnd(runId: string, extra: Partial<AdvanceOptions> = {}): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine({ budgetMs: 20_000, ...extra }));
    if (res.done || res.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

async function stepUntil(
  runId: string,
  until: (run: RestoreRun) => boolean,
  extra: Partial<AdvanceOptions> = {},
): Promise<RestoreRun> {
  for (let i = 0; i < 400; i++) {
    const run = (await loadRestoreRun(runId)) as RestoreRun;
    if (until(run)) return run;
    if (['done', 'failed', 'cancelled', 'needs_command'].includes(run.state)) {
      throw new Error(`the run ended ${run.state} ${run.errorCode}`);
    }
    await step(runId, extra);
  }
  throw new Error('the run did not get there');
}

/** A finished dry run of the tenant, then the real run of it (not advanced). */
async function realRun(tenant: RestoreTestTenant, previewId?: string): Promise<string> {
  let preview = previewId;
  if (preview === undefined) {
    const { runId } = await requestRun(
      { tenantId: tenant.tenantId, at: at.toISOString(), reason: REASON },
      staff.actor(),
      { source: kit.source },
    );
    const done = await runToEnd(runId);
    expect([done.state, done.errorCode]).toEqual(['done', null]);
    preview = runId;
  }
  const { runId } = await requestRun(
    { previewRunId: preview, confirmSubdomain: tenant.subdomain, confirmAccessChanges: true },
    staff.actor(),
    { source: kit.source },
  );
  return runId;
}

/**
 * The end of a real run that failed in its swap: the tenant's entries of the run are exactly
 * `requested` and `failed` (with the code), none `applied`, and one staff row `finished` with it.
 */
async function expectFailedEntries(tenant: RestoreTestTenant, runId: string, code: string) {
  const log = await onTenant(tenant.tenantId, (qt) =>
    qt(
      `select action, detail from tenant.audit_log
        where tenant_id = $1::uuid and object_kind = 'tenant_restore_run' and object_id = $2
        order by at, id`,
      [tenant.tenantId, runId],
    ),
  );
  expect(log.map((e) => e.action)).toEqual(['tenant.restore.requested', 'tenant.restore.failed']);
  expect(log[1]?.detail).toEqual({ runId, code });
  const rows = await withConn('admin', 'platform', (conn) =>
    conn.query(
      `select detail from platform.staff_audit
        where action = 'tenantRestore.finished' and detail->>'runId' = $1`,
      [runId],
    ),
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]?.detail).toMatchObject({ runId, state: 'failed', code });
}

// ---- rows ----

const actorOf = (tenant: RestoreTestTenant): Actor => ({
  userId: tenant.ownerId,
  staffId: null,
  requestId: newId(),
});

/** How each restore table is compared with the snapshot (the new configuration version aside). */
function restoreCompare(newVersion: number): Record<string, Compare> {
  const out: Record<string, Compare> = {};
  for (const table of RESTORE_TABLES) out[table] = {};
  // The built-in step `records.versions.raise` gives these rows a version of its own
  // (`expectRaised`); every other column is the snapshot's.
  for (const table of VERSIONED) out[table] = { leaveOut: ['version'] };
  out.config_versions = { where: `t.version <> ${Number(newVersion)}` };
  out.config_state = { leaveOut: ['published_version', 'draft_base_version', 'draft_rev'] };
  // The built-in step `records.imports.stop` fails every import the snapshot holds `queued` or
  // `running` (design part 6, 2.11): its status, end and errors are the step's, the rest restored,
  // and it deletes their chunks: R's import is the one with a chunk.
  out.imports = { leaveOut: ['status', 'finished_at', 'errors'] };
  out.import_chunks = { where: `t.import_id <> '${R_IMPORT}'::uuid` };
  return out;
}

/** KR2: every restore table of the tenant equals the snapshot's, table by table. */
async function expectRestored(tenantId: string, newVersion: number): Promise<void> {
  const compare = restoreCompare(newVersion);
  const live = await liveRows(tenantId, compare);
  const snap = await snapshotRows(tenantId, await captureOf(tenantId, captures), compare);
  // Every tenant here got one more setting after the capture.
  expect(await takeEmptySettings(tenantId, live, snap)).toHaveLength(1);
  for (const table of RESTORE_TABLES) expect([table, live[table]]).toEqual([table, snap[table]]);
}

const insertRecord = (
  qq: (t: string, p?: unknown[]) => Promise<unknown>,
  tenantId: string,
  id: string,
) =>
  qq(
    `insert into tenant.records (tenant_id, id, type_id, data)
     values ($1::uuid, $2::uuid, $3::uuid, '{}'::jsonb)`,
    [tenantId, id, A.type],
  );

const setCounter = (
  qq: (t: string, p?: unknown[]) => Promise<unknown>,
  tenantId: string,
  field: string,
  value: number,
) =>
  qq(
    `insert into tenant.record_counters (tenant_id, field_id, type_id, next_value)
     values ($1::uuid, $2::uuid, $3::uuid, $4)
     on conflict (tenant_id, field_id) do update set next_value = excluded.next_value`,
    [tenantId, field, A.type, value],
  );

/** The object ids of a configuration document, sorted. */
const idsOf = (doc: unknown): string[] =>
  ((doc as { objects: { id: string }[] }).objects ?? []).map((o) => o.id).sort();

const recordType = (id: string, key: string) => ({
  id,
  kind: 'record_type' as const,
  key,
  body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
});
/** A record type as an entry of a stored document. */
const docEntry = (id: string, key: string) => ({ ...recordType(id, key), rev: 1 });

/** An event written by a change of the tenant (with its pointer); answers its outbox id. */
async function writeMail(tenant: RestoreTestTenant): Promise<string> {
  return commitChange(getTenantDb(tenant.tenantId), {
    actor: actorOf(tenant),
    action: 'swaptest.mail',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [{ topic: MAIL_TOPIC, payload: {} }],
  }).then(async () => {
    const [row] = await onTenant(tenant.tenantId, (qq) =>
      qq(
        `select id::text as id from tenant.outbox where tenant_id = $1::uuid and topic = $2
          order by created_at desc limit 1`,
        [tenant.tenantId, MAIL_TOPIC],
      ),
    );
    return String(row?.id);
  });
}

/** A webhook delivery that waits for its job, as the fan-out leaves one, and its endpoint. */
async function queueWebhook(tenant: RestoreTestTenant): Promise<{ id: string; jobId: string }> {
  const { tenantId } = tenant;
  const endpoint = { ...tenantRows.webhook_endpoints?.(tenantId).row, id: newId() };
  const id = newId();
  const jobId = await commitChange(getTenantDb(tenantId), {
    actor: actorOf(tenant),
    action: 'swaptest.webhook',
    object: { kind: 'test', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => enqueueJob(tx, 'webhooks.deliver', { deliveryId: id }),
    audit: () => ({}),
    events: () => [{ topic: 'swaptest.webhook', payload: {} }],
  });
  const delivery = {
    ...tenantRows.webhook_deliveries?.(tenantId).row,
    id,
    endpoint_id: endpoint.id,
    next_at: new Date().toISOString(),
    outbox_id: jobId,
  };
  await onTenant(tenantId, async (qt) => {
    for (const [table, row] of [
      ['webhook_endpoints', endpoint],
      ['webhook_deliveries', delivery],
    ] as const) {
      const { text, params } = insertSql(table, row);
      await qt(text, params);
    }
  });
  return { id, jobId };
}

const insertEvent = (
  qq: (t: string, p?: unknown[]) => Promise<unknown>,
  tenantId: string,
  id: string,
  topic: string,
  createdAt: Date | null,
) =>
  qq(
    `insert into tenant.outbox (tenant_id, id, topic, payload, created_at, available_at)
     values ($1::uuid, $2::uuid, $3, '{}'::jsonb, coalesce($4::timestamptz, now()),
       coalesce($4::timestamptz, now()))`,
    [tenantId, id, topic, createdAt?.toISOString() ?? null],
  );

// ---- console capture (Q38.16) ----

function captureOutput(): { lines: string[]; stop(): void } {
  const lines: string[] = [];
  const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
      lines.push(
        args.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : String(x))).join(' '),
      );
    }),
  );
  const streams = [process.stdout, process.stderr].map((stream) => {
    const original = stream.write.bind(stream);
    return vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: never[]) => {
      lines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString());
      return original(chunk as string, ...rest);
    }) as typeof stream.write);
  });
  return {
    lines,
    stop: () => {
      for (const spy of [...spies, ...streams]) spy.mockRestore();
    },
  };
}

beforeAll(async () => {
  await kit.cleanUp();
  txLimitBefore = process.env.TENANT_TX_LIMIT_MS;
  // The staff member and the tenants are independent of each other: made side by side.
  [staff, a, b, r, t, q, u, s, v] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('a'),
    seedRestoreTenant('b'),
    seedRestoreTenant('r'),
    seedRestoreTenant('t'),
    seedRestoreTenant('q'),
    seedRestoreTenant('u'),
    seedRestoreTenant('s'),
    seedRestoreTenant('v'),
  ]);
  // The records of these three are written to the old table, so they are in the old layout: a
  // restore leaves the old tables of a `split` tenant alone (migration 3812).
  await Promise.all([a, r, t].map((tenant) => setRecordStorage(tenant.tenantId, 'legacy')));
  takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);

  // Before the capture: a row in every restore and kept table of every tenant (each tenant's
  // rows in a transaction of its own, the tenants side by side).
  await Promise.all(
    [a, b, r, t, q, u, v].map((tenant) =>
      fillTables(tenant.tenantId, [...FILL_RESTORE, ...LIVE_TABLES]),
    ),
  );
  // A: a record, two counters, a configuration with an open draft, a mail event before the point.
  const db = getTenantDb(a.tenantId);
  await commitVersion(db, actorOf(a), {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [docEntry(A.x, 'x_swap_x')] },
    storage: 2,
  });
  await applyDraftOps(db, actorOf(a), {
    expectedRev: 0,
    ops: [{ op: 'add', object: recordType(A.w, 'x_swap_w') }],
  } as never);
  A.e1 = newId();
  await onTenant(a.tenantId, async (qa) => {
    await insertRecord(qa, a.tenantId, A.r1);
    await setCounter(qa, a.tenantId, A.c1, 5);
    await setCounter(qa, a.tenantId, A.c2, 9);
    await insertEvent(qa, a.tenantId, A.e1, MAIL_TOPIC, new Date(at.getTime() - 60_000));
  });
  // R: records enough for pages of one row; an import `running` at the point, with a chunk.
  await onTenant(r.tenantId, async (qr) => {
    for (let i = 0; i < 3; i++) await insertRecord(qr, r.tenantId, newId());
    await qr(
      `insert into tenant.imports (tenant_id, id, type_id, mode, status, header, rows, created_by)
       values ($1::uuid, $2::uuid, $3::uuid, 'create', 'running', '["name"]'::jsonb, 1, $4::uuid)`,
      [r.tenantId, R_IMPORT, A.type, r.ownerId],
    );
    await qr(
      `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
       values ($1::uuid, $2::uuid, 0, 0, $3::jsonb)`,
      [r.tenantId, R_IMPORT, JSON.stringify([{ commandId: newId(), cells: ['x'] }])],
    );
  });
  sHold = await seedSchedule(s.tenantId);

  [vFirst, vInvoice] = await onTenant(v.tenantId, async (query) => {
    const entity = await newEntity({ query }, v.tenantId);
    const one = await closedInvoice({ query }, v.tenantId, entity);
    const two = await closedInvoice({ query }, v.tenantId, entity);
    await paymentOf({ query }, two.invoice, entity);
    return [one.invoice, two.invoice].sort() as [string, string];
  });

  captures = await kit.capture(takenAt);

  // After the capture: another row in every restore and kept table of every tenant.
  await Promise.all(
    [a, b, r, t, q, u, v].map((tenant) =>
      fillTables(tenant.tenantId, [...FILL_RESTORE, ...LIVE_TABLES]),
    ),
  );
  // A since: R1 removed, R2 added; counters moved; the configuration upgraded to version 2 and
  // the loader warm at it; a mail event and a staff job event after the point.
  A.staffEvent = newId();
  await onTenant(a.tenantId, async (qa) => {
    await qa('delete from tenant.records where tenant_id = $1::uuid and id = $2::uuid', [
      a.tenantId,
      A.r1,
    ]);
    await insertRecord(qa, a.tenantId, A.r2);
    await setCounter(qa, a.tenantId, A.c1, 7);
    await setCounter(qa, a.tenantId, A.c2, 3);
    await setCounter(qa, a.tenantId, A.c3, 4);
    await insertEvent(qa, a.tenantId, A.staffEvent, STAFF_TOPIC, null);
  });
  await commitVersion(db, actorOf(a), {
    source: 'upgrade',
    expectedVersion: 1,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [docEntry(A.x, 'x_swap_x'), docEntry(A.y, 'x_swap_y')],
    },
  });
  const warm = await loadConfigInput(a.tenantId);
  A.warm = { version: warm.version, ids: idsOf(warm.doc) };
  A.e2 = await writeMail(a);
  // A webhook delivery that waits for its job, queued after the point.
  A.hook = await queueWebhook(a);
  // B: a pending mail event, which stays pending.
  await writeMail(b);
  bBefore = await tenantState(b.tenantId);
}, HOOK_MS);

afterAll(async () => {
  if (txLimitBefore === undefined) delete process.env.TENANT_TX_LIMIT_MS;
  else process.env.TENANT_TX_LIMIT_MS = txLimitBefore;
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('A real run of A', () => {
  let previewA = '';
  let run: RestoreRun;
  let keepBefore: Awaited<ReturnType<typeof tenantState>>;
  /** The public links without the one column a restore writes. */
  const linkRows = () =>
    liveRows(a.tenantId, { portal_links: { leaveOut: ['revoked_at'] } }).then(
      (r) => r.portal_links,
    );
  let linksBefore: Awaited<ReturnType<typeof linkRows>>;
  const seen: Record<string, number> = {};

  it(
    'a replay hook that throws rolls the whole swap back: A as before, the run failed, not swapped',
    async () => {
      const runId = await realRun(a);
      previewA = String((await loadRestoreRun(runId))?.previewId);
      const before = await tenantState(a.tenantId);
      const off = registerRestoreReplay({
        name: 'test.swap.throws',
        run: async (_tx, ctx) => {
          if (ctx.tenantId === a.tenantId) throw new Error(`hook failed ${SOURCE_URL}`);
        },
      });
      let failed: RestoreRun;
      try {
        failed = await runToEnd(runId);
      } finally {
        off();
      }
      expect([failed.state, failed.errorCode, failed.swappedAt]).toEqual([
        'failed',
        'internal',
        null,
      ]);
      const diff = stateDiff(before, await tenantState(a.tenantId));
      expect(diff.removed).toEqual([]);
      expect(diff.changed).toEqual([]);
      // Only the run's own entries and their events came: requested before, failed now.
      const unexpected = diff.added
        .filter(([key, row]) => !(/^(audit_log|outbox)\|/.test(key) && row.text.includes(runId)))
        .map(([key]) => key);
      expect(unexpected).toEqual([]);
      expect(await appliedEntries(a.tenantId, runId)).toEqual([]);
      expect(await stagePages(a.tenantId, runId)).toBe(0);
    },
    RUN_CASE_MS,
  );

  it(
    'KR2: replaces A’s restore tables by the snapshot’s in one swap, the kept rows stay',
    async () => {
      keepBefore = await tenantState(a.tenantId);
      linksBefore = await linkRows();
      const versionsBefore = await versionsOf(a.tenantId);
      const off = registerRestoreReplay({
        name: 'test.swap.looks',
        run: async (tx, ctx) => {
          if (ctx.tenantId !== a.tenantId) return;
          const rows = await tx.query<{ id: string }>(
            `select id::text as id from tenant.records
            where tenant_id = $1::uuid and id = any($2::uuid[])`,
            [ctx.tenantId, [A.r1, A.r2]],
          );
          for (const id of [A.r1, A.r2]) seen[id] = rows.filter((x) => x.id === id).length;
        },
      });
      let runId: string;
      try {
        runId = await realRun(a, previewA);
        run = await runToEnd(runId);
      } finally {
        off();
      }
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      expect(run.swappedAt).not.toBeNull();
      expect(run.finishedAt).not.toBeNull();

      // The hook ran inside the swap and saw the restored rows.
      expect(seen).toEqual({ [A.r1]: 1, [A.r2]: 0 });

      // KR2: every restore table equals the snapshot's (the new configuration version aside).
      const config = (await appliedEntries(a.tenantId, run.id))[0] as JsonObject;
      const version = Number((config.config as JsonObject).version);
      await expectRestored(a.tenantId, version);
      await expectRaised(a.tenantId, config, versionsBefore);

      // The kept tables: every row there before is unchanged (events set aside got their
      // `processed_at`), the rows written after the capture among them.
      const ids = (run.report.outbox as { ids: string[] }).ids;
      const after = await tenantState(a.tenantId);
      for (const [key, row] of keepBefore) {
        const table = key.split('|')[0] as string;
        if (!LIVE_TABLES.includes(table)) continue;
        // Events set aside got their `processed_at`, in whichever of the two outbox tables.
        if (table.startsWith('outbox') && ids.some((id) => key.includes(id))) continue;
        // The built-in step `records.totals.rebuild` replaces the rows of this one: checked below.
        if (table === 'totals_rollups') continue;
        // The built-in step `portal.links.revoke` writes `revoked_at` of this one: all else below.
        if (table === 'portal_links') continue;
        expect([key, after.get(key)?.print]).toEqual([key, row.print]);
      }
      for (const table of LIVE_TABLES.filter((x) => !['audit_log', 'outbox'].includes(x))) {
        const rows = [...keepBefore.keys()].filter((k) => k.startsWith(`${table}|`));
        expect([table, rows.length >= 1]).toEqual([table, true]);
      }

      // Every stored total kept its definition, in a new row: the old ones held no data.
      const totalsIn = (state: typeof after) =>
        [...state].filter(([key]) => key.startsWith('totals_rollups|'));
      const kept = totalsIn(keepBefore);
      const made = totalsIn(after);
      expect(made).toHaveLength(kept.length);
      expect(config.totals).toEqual({ marked: kept.length });
      for (const [key] of kept) expect(after.has(key)).toBe(false);
      const hashes = await onTenant(a.tenantId, (qa) =>
        qa(`select def_hash, state from tenant.totals_rollups where tenant_id = $1::uuid`, [
          a.tenantId,
        ]),
      );
      for (const { def_hash: hash, state } of hashes) {
        expect(state).toBe('building');
        expect(kept.filter(([, row]) => row.text.includes(String(hash)))).toHaveLength(1);
      }

      // Every public link is still there as it was, but for the time it ended; every one is over.
      expect(await linkRows()).toEqual(linksBefore);
      expect(config.links).toEqual({ revoked: Object.keys(linksBefore ?? {}).length });
      const [open] = await onTenant(a.tenantId, (qa) =>
        qa(
          `select count(*)::int as n from tenant.portal_links
            where tenant_id = $1::uuid and revoked_at is null`,
          [a.tenantId],
        ),
      );
      expect(open?.n).toBe(0);

      // One applied entry: per-table counts, the set-aside totals and the undo point.
      const applied = await appliedEntries(a.tenantId, run.id);
      expect(applied).toHaveLength(1);
      expect(config.tables).toEqual((run.report.swap as JsonObject).tables);
      expect(config.outbox).toEqual({
        setAside: (run.report.outbox as JsonObject).setAside,
        byTopic: (run.report.outbox as JsonObject).byTopic,
      });
      expect(config.undoAt).toBe(run.report.undoAt);
      expect(JSON.stringify(config)).not.toContain(A.e2);
      const undoAt = new Date(String(run.report.undoAt));
      expect(undoAt.getTime()).toBeLessThan((run.swappedAt as Date).getTime());
      expect(undoAt.getTime() % 1000).toBe(0);

      // The swap's counts are the counting phase's: the live rows deleted, the snapshot's inserted.
      const counted = run.report.tables as Record<string, JsonObject>;
      const swapped = (run.report.swap as { tables: Record<string, JsonObject> }).tables;
      expect(Object.keys(swapped).sort()).toEqual(
        [...RESTORE_TABLES, ...GUARD_TABLES, ...COUNTER_TABLES].sort(),
      );
      for (const table of [...RESTORE_TABLES, ...GUARD_TABLES]) {
        const compared = NEVER_WRITTEN.includes(table);
        expect([table, swapped[table]]).toEqual([
          table,
          compared
            ? { deleted: 0, inserted: 0 }
            : { deleted: counted[table]?.live, inserted: counted[table]?.snapshot },
        ]);
      }
      // The rows of a compared table are the very ones there before: same `xmin`, same content.
      const comparedRows = (state: typeof after) =>
        [...state].filter(([key]) => NEVER_WRITTEN.includes(key.split('|')[0] as string));
      expect(comparedRows(keepBefore).length).toBeGreaterThan(0);
      expect(comparedRows(after)).toEqual(comparedRows(keepBefore));
      expect(await stagePages(a.tenantId)).toBe(0);
    },
    RUN_CASE_MS,
  );

  it('merges a counter: the live greater value kept, the snapshot’s greater taken, a newer one kept', async () => {
    const rows = await onTenant(a.tenantId, (qa) =>
      qa(
        `select field_id::text as id, next_value::int as v from tenant.record_counters
          where tenant_id = $1::uuid and field_id = any($2::uuid[])`,
        [a.tenantId, [A.c1, A.c2, A.c3]],
      ),
    );
    expect(Object.fromEntries(rows.map((x) => [x.id, x.v]))).toEqual({
      [A.c1]: 7,
      [A.c2]: 9,
      [A.c3]: 4,
    });
  });

  it('keeps configuration version numbers moving forward: no stale cache hit after a publish', async () => {
    expect(A.warm).toEqual({ version: 2, ids: [A.x, A.y].sort() });
    const restored = await loadConfigInput(a.tenantId);
    expect(restored.version).toBe(3);
    expect(idsOf(restored.doc)).toEqual([A.x]);
    // The restored draft is based on the new version and its revision moved past every earlier one.
    const draft = await getDraft(getTenantDb(a.tenantId));
    expect(draft?.baseVersion).toBe(3);
    expect(draft?.rev).toBeGreaterThan(1);
    const published = await publish(getTenantDb(a.tenantId), actorOf(a), {
      baseVersion: 3,
      expectedRev: Number(draft?.rev),
    });
    expect(published.version).toBe(4);
    const served = await loadConfigInput(a.tenantId);
    expect(served.version).toBe(4);
    expect(idsOf(served.doc)).toEqual([A.w, A.x].sort());
    expect((await listVersions(getTenantDb(a.tenantId))).map((v) => v.version).sort()).toEqual([
      1, 3, 4,
    ]);
    expect([1, A.warm.version, restored.version, served.version]).toEqual([1, 2, 3, 4]);
  });

  it('sets aside the mail written after the point, which is never delivered; an earlier one is', async () => {
    const outbox = run.report.outbox as { setAside: number; byTopic: JsonObject; ids: string[] };
    expect(outbox.ids).toContain(A.e2);
    expect(outbox.ids).not.toContain(A.e1);
    expect(outbox.ids).not.toContain(A.staffEvent);
    expect(outbox.byTopic[MAIL_TOPIC]).toBe(1);
    expect(outbox.setAside).toBe(outbox.ids.length);
    const states = await onTenant(a.tenantId, (qa) =>
      qa(
        `select id::text as id, processed_at is not null as done from tenant.outbox
          where tenant_id = $1::uuid and id = any($2::uuid[])`,
        [a.tenantId, [A.e1, A.e2, A.staffEvent]],
      ),
    );
    expect(Object.fromEntries(states.map((x) => [x.id, x.done]))).toEqual({
      [A.e1]: false,
      [A.e2]: true,
      [A.staffEvent]: false,
    });
    // The staff event has no job in this file: settled by hand before the queue runs.
    await onTenant(a.tenantId, (qa) =>
      qa(
        `update tenant.outbox set processed_at = now() where tenant_id = $1::uuid and id = $2::uuid`,
        [a.tenantId, A.staffEvent],
      ),
    );
    const delivered: string[] = [];
    const job = defineJob({
      name: 'swaptest.mail',
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        delivered.push(String(ctx.event?.id));
      },
    });
    onEvent(MAIL_TOPIC, job);
    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    // `skipped` here: another process closed the tenant (docs/DECISIONS.md F12-17).
    expect(ran.filter((x) => x.ref === A.e1).map((x) => x.outcome)).toEqual(['done']);
    expect(delivered).toEqual([A.e1]);
  });

  it('T09ES07: a webhook delivery that waited has no job left: stuck at the next cleanup, then sent again', async () => {
    const db = getTenantDb(a.tenantId);
    const delivery = async () => {
      const [row] = await onTenant(a.tenantId, (qa) =>
        qa(
          `select status, attempts, last_code, outbox_id::text as job from tenant.webhook_deliveries
            where tenant_id = $1::uuid and id = $2::uuid`,
          [a.tenantId, A.hook.id],
        ),
      );
      return row;
    };
    const clean = (now: Date) =>
      webhooksCleanupRun(
        {
          job: 'webhooks.cleanup',
          tenantId: a.tenantId,
          attempt: 1,
          lastAttempt: false,
          signal: new AbortController().signal,
          db,
          actor: actorOf(a),
          idempotencyKey: newId(),
          commit: (change) => commitChange(db, change),
        },
        { now },
      );
    // Kept as it was; its job is among the events set aside, so nothing will take it up.
    expect((run.report.outbox as { ids: string[] }).ids).toContain(A.hook.jobId);
    expect(await delivery()).toMatchObject({ status: 'queued', job: A.hook.jobId });
    await clean(new Date());
    expect(await delivery()).toMatchObject({ status: 'queued' });
    await clean(new Date(Date.now() + 25 * 3_600_000));
    expect(await delivery()).toMatchObject({ status: 'expired', last_code: 'stuck', job: null });
    await redeliver(db, actorOf(a), A.hook.id);
    const again = await delivery();
    expect(again).toMatchObject({ status: 'queued', attempts: 0, job: expect.any(String) });
    expect(again?.job).not.toBe(A.hook.jobId);
  });

  it('T06AS04b: writes one feed.all subject row in the swap transaction; an old cursor answers all', async () => {
    const rowsOf = (tenantId: string) =>
      onTenant(tenantId, (qa) =>
        qa(
          `select subject, user_id, txid::text as txid from tenant.change_log
            where tenant_id = $1::uuid and subject = 'feed.all'`,
          [tenantId],
        ),
      );
    const rows = await rowsOf(a.tenantId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.user_id).toBeNull();
    const txid = BigInt(String(rows[0]?.txid));
    const ticks = await onTenant(a.tenantId, (qa) =>
      qa(
        `select txid::text as txid from feed.ticks where tenant_id = $1::uuid and txid = $2::bigint`,
        [a.tenantId, txid.toString()],
      ),
    );
    expect(ticks).toHaveLength(1);
    expect(await rowsOf(b.tenantId)).toEqual([]);

    const [epochRow] = await onTenant(a.tenantId, (qa) =>
      qa(`select epoch::int as epoch from tenant.change_feed_epoch where tenant_id = $1::uuid`, [
        a.tenantId,
      ]),
    );
    const db = getTenantDb(a.tenantId);
    const schema = sampleSchema();
    const policy = systemPolicy();
    const userId = a.ownerId;
    const caller = {
      db,
      databaseId: 'main',
      schema,
      policy,
      userId,
      store: createRecordStore({
        db,
        schema,
        policy,
        actor: { userId, staffId: null, requestId: 'swap-feed-all' },
      }),
      permissionsVersion: 1,
      configVersion: 1,
    };
    const cursor = formatCursor({
      databaseId: 'main',
      epoch: Number(epochRow?.epoch ?? 1),
      txid: txid - 1n,
      issuedAt: Math.floor(Date.now() / 1000),
    });
    const answer = await pollUntil(async () => {
      const got = await changesSince(caller, cursor);
      return got.all ? got : undefined;
    }, 10_000);
    expect(answer).toMatchObject({ all: true, reset: false, types: [], subjects: [] });
  });
});

describe('A swap over the transaction limit', () => {
  let cancelledId = '';

  it(
    'a cancel during staging leaves no stage',
    async () => {
      const runId = await realRun(t);
      cancelledId = runId;
      await stepUntil(
        runId,
        (x) => x.state === 'staging' && typeof x.phaseCursor.table === 'string',
      );
      expect(await stagePages(t.tenantId, runId)).toBeGreaterThan(0);
      expect(await cancelRun(runId, staff.actor(), { source: kit.source })).toEqual({
        state: 'cancelled',
      });
      expect(await stagePages(t.tenantId, runId)).toBe(0);
    },
    RUN_CASE_MS,
  );

  it(
    'ends in needs_command with nothing live changed; a resume without a limit finishes it',
    async () => {
      const runId = await realRun(t);
      // A stage left behind by the earlier, cancelled run is cleared when staging begins.
      await restoreStagePut(t.tenantId, cancelledId, 'records', 0, ['tenant_id'], '[]');
      expect(await stagePages(t.tenantId, cancelledId)).toBe(1);
      await stepUntil(runId, (x) => x.state === 'swapping');
      expect(await stagePages(t.tenantId, cancelledId)).toBe(0);
      const before = await tenantState(t.tenantId);
      let slow = true;
      const off = registerRestoreReplay({
        name: 'test.swap.slow',
        run: async (tx, ctx) => {
          if (slow && ctx.tenantId === t.tenantId) await tx.query('select pg_sleep(2)');
        },
      });
      try {
        process.env.TENANT_TX_LIMIT_MS = '300';
        const output = captureOutput();
        let res: Awaited<ReturnType<typeof step>>;
        try {
          res = await step(runId);
        } finally {
          output.stop();
        }
        expect(res).toEqual({ state: 'needs_command', done: false });
        const waiting = (await loadRestoreRun(runId)) as RestoreRun;
        expect([waiting.state, waiting.swappedAt, waiting.leaseOwner]).toEqual([
          'needs_command',
          null,
          null,
        ]);
        // Nothing live changed: every row of T as it was, the stage kept.
        const diff = stateDiff(before, await tenantState(t.tenantId));
        expect([diff.removed, diff.changed, diff.added.map(([k]) => k)]).toEqual([[], [], []]);
        expect(await stagePages(t.tenantId, runId)).toBeGreaterThan(0);
        expect(await appliedEntries(t.tenantId, runId)).toEqual([]);

        process.env.TENANT_TX_LIMIT_MS = '0';
        slow = false;
        const done = await runToEnd(runId);
        expect([done.state, done.errorCode]).toEqual(['done', null]);
      } finally {
        off();
        if (txLimitBefore === undefined) delete process.env.TENANT_TX_LIMIT_MS;
        else process.env.TENANT_TX_LIMIT_MS = txLimitBefore;
      }
      expect(await appliedEntries(t.tenantId, runId)).toHaveLength(1);
      const version = Number(
        (
          ((await appliedEntries(t.tenantId, runId))[0] as JsonObject).config as
            | JsonObject
            | undefined
        )?.version ?? 0,
      );
      await expectRestored(t.tenantId, version);
      expect(await stagePages(t.tenantId)).toBe(0);
    },
    RUN_CASE_MS,
  );
});

describe('A run stopped after every step', () => {
  it(
    'resumes between staging pages, after the swap’s commit, at finishing and after its pointers',
    async () => {
      const manifest: Record<string, TenantTableInfo> = {
        ...TENANT_TABLES,
        records: { restore: 'restore', pageRows: 1 },
      };
      const runId = await realRun(r);
      const seen: { state: RestoreRunState; cursor: JsonObject }[] = [];
      let afterSwap: RestoreRun | null = null;
      const records = async () =>
        onTenant(r.tenantId, async (qr) => {
          const [row] = await qr(
            'select count(*)::int as n from tenant.records where tenant_id = $1::uuid',
            [r.tenantId],
          );
          return Number(row?.n);
        });
      for (let k = 0; k < 400; k++) {
        const before = (await loadRestoreRun(runId)) as RestoreRun;
        if (before.state === 'done') break;
        await step(runId, { manifest });
        if (before.state === 'swapping' && afterSwap === null) {
          // A stop after the swap's commit, before the run row was written: the row goes back.
          afterSwap = (await loadRestoreRun(runId)) as RestoreRun;
          expect(afterSwap.state).toBe('finishing');
          await withConn('admin', 'platform', (conn) =>
            conn.query(
              `update platform.tenant_restore_runs
                set state = 'swapping', swapped_at = null, report = $2::text::jsonb,
                    phase_cursor = '{}'::jsonb, lease_owner = null, lease_until = null
              where id = $1::uuid`,
              [runId, JSON.stringify(before.report)],
            ),
          );
        }
        // A is never emptied.
        expect(await records()).toBeGreaterThan(0);
        const now = (await loadRestoreRun(runId)) as RestoreRun;
        seen.push({ state: now.state, cursor: now.phaseCursor });
      }
      const run = (await loadRestoreRun(runId)) as RestoreRun;
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      // It stopped between staging pages of one table, at the start of finishing (where TRST1S07's
      // `auth` ends) and after the pointers.
      expect(
        seen.some(
          (s) => s.state === 'staging' && s.cursor.table === 'records' && Number(s.cursor.seq) >= 2,
        ),
      ).toBe(true);
      expect(seen.some((s) => s.state === 'finishing' && Object.keys(s.cursor).length === 0)).toBe(
        true,
      );
      expect(seen.some((s) => s.state === 'finishing' && s.cursor.pointers === true)).toBe(true);
      // The same result as without the stop, the swap once.
      expect(afterSwap).not.toBeNull();
      const first = afterSwap as RestoreRun;
      expect(run.report.swap).toEqual(first.report.swap);
      expect(run.report.undoAt).toEqual(first.report.undoAt);
      expect(run.report.outbox).toEqual(first.report.outbox);
      expect(run.swappedAt?.getTime()).toBe(first.swappedAt?.getTime());
      const applied = await appliedEntries(r.tenantId, runId);
      expect(applied).toHaveLength(1);
      const counted = run.report.tables as Record<string, JsonObject>;
      const swapped = (run.report.swap as { tables: Record<string, JsonObject> }).tables;
      for (const table of RESTORE_TABLES) {
        expect([table, swapped[table]]).toEqual([
          table,
          { deleted: counted[table]?.live, inserted: counted[table]?.snapshot },
        ]);
      }
      const version = Number(
        ((applied[0] as JsonObject).config as JsonObject | undefined)?.version ?? 0,
      );
      await expectRestored(r.tenantId, version);
      expect(await stagePages(r.tenantId)).toBe(0);
    },
    RUN_CASE_MS,
  );
});

describe('the built-in import step', () => {
  it('runs with no hook registered: R’s imports of the point are failed, their chunks gone', async () => {
    // R's run above registered no replay hook: the last two are the product's own.
    const { details, imports, chunks } = await onTenant(r.tenantId, async (qr) => ({
      details: await qr(
        `select detail from tenant.audit_log
          where tenant_id = $1::uuid and action = 'tenant.restore.applied'`,
        [r.tenantId],
      ),
      imports: await qr(
        `select id::text as id, status, finished_at, errors from tenant.imports
          where tenant_id = $1::uuid`,
        [r.tenantId],
      ),
      chunks: await qr(
        `select import_id::text as import_id from tenant.import_chunks
          where tenant_id = $1::uuid`,
        [r.tenantId],
      ),
    }));
    expect(details).toHaveLength(1);
    const detail = details[0]?.detail as JsonObject;
    expect(detail.replays).toEqual([
      'records.versions.raise',
      'config.republish',
      'records.imports.stop',
      'records.totals.rebuild',
      'notifications.sent.keep',
      'inbox.takeover.keep',
      'portal.links.revoke',
      'intake.stop',
      'knowledge.audience',
    ]);
    expect(Number((detail.imports as JsonObject).stopped)).toBeGreaterThanOrEqual(2);
    // The one of the point the test wrote, and the one of the fill (`queued`): both failed.
    expect(imports.map((i) => i.id)).toContain(R_IMPORT);
    for (const row of imports) {
      expect([row.id, row.status]).toEqual([row.id, 'failed']);
      expect(row.finished_at).not.toBeNull();
      expect(row.errors).toContainEqual({ row: 0, field: null, message: 'restored' });
    }
    expect(chunks.map((c) => c.import_id)).not.toContain(R_IMPORT);
  });
});

describe('Q38.16: a real run whose source fails', () => {
  it(
    'leaks no address, password or reason, and leaves no stage',
    async () => {
      const runId = await realRun(q);
      await stepUntil(
        runId,
        (x) => x.state === 'staging' && typeof x.phaseCursor.table === 'string',
      );
      const text = `could not reach ${SOURCE_URL}: ${REASON}`;
      const failing: RestoreSource = {
        ...kit.source,
        reopen: () => Promise.reject(new RestoreSourceError('source_failed', text)),
      };
      const errors: unknown[] = [];
      const output = captureOutput();
      try {
        await runToEnd(runId, { source: failing }).catch((e) => errors.push(e));
      } finally {
        output.stop();
      }
      const run = (await loadRestoreRun(runId)) as RestoreRun;
      expect([run.state, run.errorCode]).toEqual(['failed', 'source_failed']);
      expect(await stagePages(q.tenantId, runId)).toBe(0);
      const texts: string[] = [...output.lines];
      for (const e of errors)
        texts.push(e instanceof Error ? `${e.message} ${e.stack}` : String(e));
      const { reason: _reason, ...rest } = run;
      texts.push(JSON.stringify(rest));
      await onTenant(q.tenantId, async (qq) => {
        const audit = await qq(
          `select detail from tenant.audit_log where tenant_id = $1::uuid and object_id = $2`,
          [q.tenantId, runId],
        );
        expect(audit.length).toBe(2);
        texts.push(...audit.map((x) => JSON.stringify(x.detail)));
      });
      const staffRows = await withConn('admin', 'platform', (conn) =>
        conn.query(
          `select detail from platform.staff_audit
          where action = 'tenantRestore.finished' and detail->>'runId' = $1`,
          [runId],
        ),
      );
      expect(staffRows).toHaveLength(1);
      texts.push(...staffRows.map((x) => JSON.stringify(x.detail)));
      for (const line of texts) {
        expect(line).not.toContain('postgres://');
        expect(line).not.toContain('secret');
        expect(line).not.toContain(MARK);
      }
    },
    RUN_CASE_MS,
  );
});

describe('a record layout change between the check and the swap', () => {
  it(
    'Q: the records moving to the split table after the check refuse the swap, nothing live replaced',
    async () => {
      const layout = await getTenantDb(q.tenantId).read(async (tx) => tx.storage.records);
      const runId = await realRun(q);
      await stepUntil(runId, (x) => x.state === 'swapping');
      const before = await tenantState(q.tenantId);
      // The copy engine's begin (design part-02 2.15), after the check phase passed.
      await setRecordStorage(q.tenantId, 'copying');
      try {
        const ended = await runToEnd(runId);
        expect([ended.state, ended.errorCode, ended.swappedAt]).toEqual([
          'failed',
          'records_copying',
          null,
        ]);
        // Nothing was replaced: only the run's stage went (its pages, cleared as the run failed),
        // the state row changed, and the entries of the state change and of the run's end (with
        // their events) came.
        const diff = stateDiff(before, await tenantState(q.tenantId));
        expect(diff.removed.filter((k) => !k.startsWith('restore_stage|'))).toEqual([]);
        expect(diff.removed.length).toBeGreaterThan(0);
        expect(diff.changed.every((k) => k.startsWith('storage_state|'))).toBe(true);
        const unexpected = diff.added
          .filter(([key]) => !/^(audit_log|outbox|storage_state)\|/.test(key))
          .map(([key]) => key);
        expect(unexpected).toEqual([]);
        expect(await appliedEntries(q.tenantId, runId)).toEqual([]);
        expect(await stagePages(q.tenantId, runId)).toBe(0);
        await expectFailedEntries(q, runId, 'records_copying');
      } finally {
        await setRecordStorage(q.tenantId, layout);
      }
    },
    RUN_CASE_MS,
  );

  it(
    'U: another settled layout after the check refuses the swap once the rows are replaced, all rolled back',
    async () => {
      const layout = await getTenantDb(u.tenantId).read(async (tx) => tx.storage.records);
      expect(layout).not.toBe('copying');
      const other = layout === 'split' ? 'legacy' : 'split';
      const runId = await realRun(u);
      await stepUntil(runId, (x) => x.state === 'swapping');
      // The layout the swap starts under is not the one the snapshot's rows give the tenant: the
      // check phase's guard could not see it. No `copying`, so only the check after the rows
      // were replaced refuses.
      await setRecordStorage(u.tenantId, other);
      const before = await tenantState(u.tenantId);
      try {
        const ended = await runToEnd(runId);
        expect([ended.state, ended.errorCode, ended.swappedAt]).toEqual([
          'failed',
          'changed_since:storage_state',
          null,
        ]);
        // Nothing was replaced: only the run's stage went (cleared as the run failed), and the
        // entries of the run's end (with their events) came. The layout stays the live one.
        const diff = stateDiff(before, await tenantState(u.tenantId));
        expect(diff.removed.filter((k) => !k.startsWith('restore_stage|'))).toEqual([]);
        expect(diff.removed.length).toBeGreaterThan(0);
        expect(diff.changed).toEqual([]);
        const unexpected = diff.added
          .filter(([key]) => !/^(audit_log|outbox)\|/.test(key))
          .map(([key]) => key);
        expect(unexpected).toEqual([]);
        expect(await getTenantDb(u.tenantId).read(async (tx) => tx.storage.records)).toBe(other);
        expect(await appliedEntries(u.tenantId, runId)).toEqual([]);
        expect(await stagePages(u.tenantId, runId)).toBe(0);
        await expectFailedEntries(u, runId, 'changed_since:storage_state');
      } finally {
        await setRecordStorage(u.tenantId, layout);
      }
    },
    RUN_CASE_MS,
  );
});

describe('an invoice written between the check and the end of the swap', () => {
  /** One client transaction of V: `write`, then (once `hold` is done) the commit. */
  const asClient = async (
    write: (c: SqlRunner) => Promise<void>,
    hold: (c: SqlRunner) => Promise<void> = async () => {},
  ) =>
    withConn('client', await targetOf(v.tenantId), async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [v.tenantId]);
      await write(c);
      await hold(c);
      await c.query('commit');
    });
  const pay = async (c: SqlRunner) => {
    await documentWrite(c, true);
    await must(
      c,
      `update tenant.rt_invoice set paid_amount = 777, paid_amount_currency = 'SEK'
        where id = $1::uuid`,
      [vInvoice],
    );
  };
  const post = async (c: SqlRunner) => {
    await closedInvoice(c, v.tenantId, await newEntity(c, v.tenantId));
  };
  /** Waits until another transaction (the swap) waits for this one. */
  const swapWaits = async (c: SqlRunner) => {
    await pollUntil(async () => {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where pg_backend_pid() = any(pg_blocking_pids(pid))`,
      );
      return Number(row?.n) > 0;
    }, 60_000);
  };
  /**
   * Writes V's first invoice again, unchanged, until it is stored behind the second one. Every write
   * takes a free place of the table, which all test files share, and in this one transaction none of
   * them becomes free again: so it ends after as many writes as there are free places before the
   * second invoice, and there are never more of those than places (291 rows fit on a page of 8 kB).
   */
  const storeFirstLast = () =>
    onTenant(v.tenantId, async (qv) => {
      const [size] = await qv(
        `select 291 * (1 + pg_relation_size('tenant.rt_invoice')
                           / current_setting('block_size')::int)::int as places`,
      );
      for (let tries = 0; tries <= Number(size?.places); tries += 1) {
        await qv('update tenant.rt_invoice set note = note where id = $1::uuid', [vFirst]);
        const rows = await qv(
          'select id::text as id from tenant.rt_invoice where id = any($1::uuid[]) order by ctid',
          [[vFirst, vInvoice]],
        );
        if (rows[1]?.id === vFirst) return;
      }
      throw new Error('the first invoice is still stored before the second one');
    });
  const invoicesOf = (state: Awaited<ReturnType<typeof tenantState>>) =>
    [...state].filter(([key]) => /^(rt_invoice|document_renders|invoicing_payments)/.test(key));

  it.each([
    {
      what: 'posted before the swap begins',
      start: async (runId: string) => {
        await asClient(post);
        return runToEnd(runId);
      },
    },
    {
      what: 'paid by a transaction the swap finds open',
      start: async (runId: string) => {
        let ended: Promise<RestoreRun> | undefined;
        await asClient(pay, async (c) => {
          ended = runToEnd(runId);
          await swapWaits(c);
        });
        return ended as Promise<RestoreRun>;
      },
    },
    {
      // A writer of several documents locks them by id, whatever place their rows have.
      what: 'paid by a transaction that locks a second one while the swap waits',
      start: async (runId: string) => {
        let ended: Promise<RestoreRun> | undefined;
        await asClient(
          async (c) => {
            await c.query('select 1 from tenant.rt_invoice where id = $1::uuid for update', [
              vFirst,
            ]);
          },
          async (c) => {
            ended = runToEnd(runId);
            await swapWaits(c);
            // Past `deadlock_timeout` the swap looks for a deadlock no more, so one would end the
            // payment here. Ended in the swap it would not show: the swap is tried again (40P01).
            const [row] = await c.query<{ ms: number }>(
              `select setting::int as ms from pg_settings where name = 'deadlock_timeout'`,
            );
            await sleep(Number(row?.ms) + 500);
            await pay(c);
          },
        );
        return ended as Promise<RestoreRun>;
      },
    },
    {
      // The swap has read the invoices and waits for a record, which it replaces before them.
      what: 'posted while the swap replaces the tables before it',
      start: async (runId: string) => {
        let ended: Promise<RestoreRun> | undefined;
        await asClient(
          async (c) => {
            await post(c);
            const rows = await c.query('select id from tenant.files for update');
            expect(rows.length).toBeGreaterThan(0);
          },
          async (c) => {
            ended = runToEnd(runId);
            await swapWaits(c);
          },
        );
        return ended as Promise<RestoreRun>;
      },
    },
  ])(
    'V: an invoice $what refuses the swap, no invoice lost or rewound',
    async ({ start }) => {
      const runId = await realRun(v);
      await stepUntil(runId, (x) => x.state === 'swapping');
      await storeFirstLast();
      const before = await tenantState(v.tenantId);
      try {
        const ended = await start(runId);
        expect([ended.state, ended.errorCode, ended.swappedAt]).toEqual([
          'failed',
          'changed_since:rt_invoice',
          null,
        ]);
        const after = await tenantState(v.tenantId);
        const diff = stateDiff(before, after);
        expect(diff.removed.filter((k) => !k.startsWith('restore_stage|'))).toEqual([]);
        // What the client wrote is there: a new invoice with its rows, or the payment.
        const wrote = [...diff.added.map(([key]) => key), ...diff.changed];
        expect(wrote.filter((k) => k.startsWith('rt_invoice|'))).toHaveLength(1);
        expect(await appliedEntries(v.tenantId, runId)).toEqual([]);
        expect(await stagePages(v.tenantId, runId)).toBe(0);
        await expectFailedEntries(v, runId, 'changed_since:rt_invoice');
      } finally {
        // As at the restore point again, for the next case.
        const kept = new Set(invoicesOf(before).map(([key]) => key));
        const added = invoicesOf(await tenantState(v.tenantId)).filter(([key]) => !kept.has(key));
        await onTenant(v.tenantId, async (qv) => {
          for (const [key] of added) {
            const [table = '', id] = key.split('|');
            await qv(`delete from tenant.${table} where id = $1::uuid`, [
              (JSON.parse(String(id)) as string[])[1],
            ]);
          }
          await qv(
            `update tenant.rt_invoice set paid_amount = 12345, paid_amount_currency = 'SEK'
              where id = $1::uuid`,
            [vInvoice],
          );
        });
      }
    },
    RUN_CASE_MS,
  );

  it(
    'V: a payment written after the check refuses the swap, and stays',
    async () => {
      const runId = await realRun(v);
      await stepUntil(runId, (x) => x.state === 'swapping');
      const before = invoicesOf(await tenantState(v.tenantId));
      let payment = '';
      try {
        await asClient(async (c) => {
          const [row] = await c.query<{ id: string }>(
            'select legal_entity_id::text as id from tenant.invoicing_payments',
          );
          payment = await paymentOf(c, vInvoice, String(row?.id));
        });
        const ended = await runToEnd(runId);
        expect([ended.state, ended.errorCode, ended.swappedAt]).toEqual([
          'failed',
          'changed_since:invoicing_payments',
          null,
        ]);
        const after = new Map(invoicesOf(await tenantState(v.tenantId)));
        expect(before.map(([key]) => [key, after.get(key)])).toEqual(before);
        expect([...after.keys()].filter((key) => key.includes(payment))).toHaveLength(1);
        expect(after.size).toBe(before.length + 1);
      } finally {
        // As at the restore point again, for the next case.
        await onTenant(v.tenantId, (qv) =>
          qv('delete from tenant.invoicing_payments where id = $1::uuid', [payment]),
        );
      }
    },
    RUN_CASE_MS,
  );

  it(
    'V: a run with the invoices as they were ends done, and not one row of them is written',
    async () => {
      const files = async () => {
        const [row] = await onTenant(v.tenantId, (qv) =>
          qv('select count(*)::int as n from tenant.files'),
        );
        return Number(row?.n);
      };
      await onTenant(v.tenantId, (qv) => qv('delete from tenant.files'));
      expect(await files()).toBe(0);
      const before = invoicesOf(await tenantState(v.tenantId));
      expect(before.map(([key]) => key.split('|')[0])).toEqual(
        expect.arrayContaining([
          'rt_invoice',
          'rt_invoice_line',
          'rt_invoice_tax',
          'invoicing_payments',
        ]),
      );
      const runId = await realRun(v);
      const ended = await runToEnd(runId);
      expect([ended.state, ended.errorCode]).toEqual(['done', null]);
      // Control: the run did put V back.
      expect(await files()).toBeGreaterThan(0);
      // The same rows, `xmin` included.
      expect(invoicesOf(await tenantState(v.tenantId))).toEqual(before);
    },
    RUN_CASE_MS,
  );
});

describe('TS10A: a placement and its column rows (design part-33 3.2)', () => {
  it('restore_swap leaves a placement and its column rows as they are', async () => {
    const tenantId = t.tenantId;
    const typeId = newId();
    const fieldId = newId();
    const table = `rt_m_${newId().replaceAll('-', '')}${'0'.repeat(8)}`;
    const PLACEMENTS = 'record_type_placements';
    const COLUMNS = 'record_type_columns';
    const rowsOf = (qq: (text: string, params?: unknown[]) => Promise<unknown[]>, name: string) =>
      qq(
        `select to_jsonb(x) as row from tenant.${name} x
          where x.tenant_id = $1::uuid order by x.type_id, to_jsonb(x)::text`,
        [tenantId],
      ) as Promise<{ row: JsonObject }[]>;
    const columnsOf = (row: JsonObject | undefined) => Object.keys(row ?? {});
    // The snapshot's rows, written as the generated-migrations phase leaves them (the migrator).
    const snapshot = await onTenant(tenantId, async (qt) => {
      await qt(
        `insert into tenant.record_type_placements
           (tenant_id, type_id, state, table_name, plan, progress, flagged_at, planned_at,
            table_created_at)
         values ($1::uuid, $2::uuid, 'created', $3, '{"columns":1}', '{"cursor":null}',
           now() - interval '2 hours', now() - interval '1 hour', now())`,
        [tenantId, typeId, table],
      );
      await qt(
        `insert into tenant.record_type_columns
           (tenant_id, type_id, field_id, kind, text_class, state, index_state, index_attempts)
         values ($1::uuid, $2::uuid, $3::uuid, 'text', true, 'live', 'ready', 1)`,
        [tenantId, typeId, fieldId],
      );
      return { placements: await rowsOf(qt, PLACEMENTS), columns: await rowsOf(qt, COLUMNS) };
    });
    expect(snapshot.placements.map((x) => [x.row.state, x.row.rev])).toEqual([['created', 2]]);
    expect(snapshot.columns.map((x) => x.row.state)).toEqual(['live']);
    // Live since: the placement cancelled without its table, its column row gone, another type
    // flagged with a requested column row.
    await onTenant(tenantId, async (qt) => {
      await qt(`delete from tenant.record_type_columns where tenant_id = $1::uuid`, [tenantId]);
      await qt(
        `update tenant.record_type_placements set state = 'cancelled', table_name = null
          where tenant_id = $1::uuid and type_id = $2::uuid`,
        [tenantId, typeId],
      );
      const other = newId();
      await qt(
        `insert into tenant.record_type_placements (tenant_id, type_id, state)
         values ($1::uuid, $2::uuid, 'flagged')`,
        [tenantId, other],
      );
      await qt(
        `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state)
         values ($1::uuid, $2::uuid, $3::uuid, 'numeric', 'requested')`,
        [tenantId, other, newId()],
      );
    });
    // The rows with the version of each (`xmin`): what a write would change.
    const versions = () =>
      onTenant(tenantId, async (qt) => {
        const out: unknown[] = [];
        for (const name of [PLACEMENTS, COLUMNS]) {
          out.push(
            await qt(
              `select x.xmin::text as version, to_jsonb(x) as row from tenant.${name} x
                where x.tenant_id = $1::uuid order by to_jsonb(x)::text`,
              [tenantId],
            ),
          );
        }
        return out;
      });
    const live = await versions();
    expect(live.map((rows) => (rows as unknown[]).length)).toEqual([2, 1]);
    // Staged as the engine stages them, swapped in its order (the manifest's names, sorted).
    const runId = newId();
    for (const [name, rows] of [
      [COLUMNS, snapshot.columns],
      [PLACEMENTS, snapshot.placements],
    ] as const) {
      const cols = columnsOf(rows[0]?.row);
      await restoreStagePut(tenantId, runId, name, 0, cols, JSON.stringify(rows.map((x) => x.row)));
    }
    const result = await withConn('admin', await targetOf(tenantId), async (conn) => {
      await conn.query('begin');
      const [row] = await conn.query(RESTORE_SWAP_SQL, [
        tenantId,
        runId,
        [COLUMNS, PLACEMENTS].sort(),
        '{}',
      ]);
      await conn.query('commit');
      return row?.result;
    });
    expect(result).toEqual({
      [COLUMNS]: { deleted: 0, inserted: 0 },
      [PLACEMENTS]: { deleted: 0, inserted: 0 },
    });
    // Neither the snapshot's rows nor an empty table: the live rows, not written; the stage is gone.
    expect(await versions()).toEqual(live);
    expect(await stagePages(tenantId, runId)).toBe(0);
    // Test cleanup: the rows go again (the migrator may delete a placement in any state).
    await onTenant(tenantId, async (qt) => {
      await qt(`delete from tenant.record_type_columns where tenant_id = $1::uuid`, [tenantId]);
      await qt(`delete from tenant.record_type_placements where tenant_id = $1::uuid`, [tenantId]);
    });
  });
});

describe('TSCH2S07b: bookings written while the swap of S runs', () => {
  const SCHEDULE = { schedule_holds: {}, schedule_settings: { leaveOut: ['version'] } };

  /** A real run of S (each of its own dry run: one starts one restore), taken to its swap. */
  async function toSwapping(): Promise<string> {
    const runId = await realRun(s);
    await stepUntil(runId, (x) => x.state === 'swapping');
    return runId;
  }

  /** The rest of a run whose swap is done. */
  async function finish(runId: string): Promise<void> {
    const ended = await runToEnd(runId);
    expect([ended.state, ended.errorCode]).toEqual(['done', null]);
    expect(await appliedEntries(s.tenantId, runId)).toHaveLength(1);
  }

  /** The bookings that hold `SEEDED_HOLD`'s time live. */
  const booked = () =>
    onTenant(s.tenantId, async (qs) =>
      (
        await qs(
          `select booking_id::text as id from tenant.schedule_holds
            where tenant_id = $1::uuid and state <> 'cancelled'
              and starts_at < $3::timestamptz and ends_at > $2::timestamptz`,
          [s.tenantId, SEEDED_HOLD.startsAt.toISOString(), SEEDED_HOLD.endsAt.toISOString()],
        )
      ).map((row) => String(row.id)),
    );

  /** S's schedule equals the snapshot's: its one hold, and no other beside it. */
  async function expectScheduleRestored(): Promise<void> {
    const capture = await captureOf(s.tenantId, captures);
    expect(await liveRows(s.tenantId, SCHEDULE)).toEqual(
      await snapshotRows(s.tenantId, capture, SCHEDULE),
    );
    expect(await booked()).toEqual([sHold]);
  }

  /** A booking of `SEEDED_HOLD`'s time; `held` runs in its transaction once the hold is written. */
  const book = (held: (pid: number) => Promise<void> = async () => {}): Promise<HoldResult> =>
    commitChange(getTenantDb(s.tenantId), {
      actor: actorOf(s),
      action: 'swaptest.book',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const result = await writeHold(
          tx,
          { bookingId: newId(), typeId: newId(), ...SEEDED_HOLD, state: 'held', source: 'manual' },
          {
            rules: {
              timeZone: 'UTC',
              bufferBeforeMinutes: 0,
              bufferAfterMinutes: 0,
              maxPerDay: null,
            },
            refuseOverlap: true,
            dayLimit: false,
          },
        );
        await held(await backendOf((text, params) => tx.query(text, params ?? [])));
        return result;
      },
      audit: () => ({}),
      events: () => [{ topic: 'swaptest.booked', payload: {} }],
    });

  it(
    'TSCH2S07b: the swap waits for a booking being written, which is then rewound with the rest',
    async () => {
      const runId = await toSwapping();
      // Since the point the hold was cancelled, so its time is free for another booking.
      await onTenant(s.tenantId, (qs) =>
        qs(`update tenant.schedule_holds set state = 'cancelled' where tenant_id = $1::uuid`, [
          s.tenantId,
        ]),
      );
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let booking: Promise<HoldResult> | undefined;
      const written = new Promise<number>((resolve, reject) => {
        booking = book(async (pid) => {
          resolve(pid);
          await released;
        });
        booking.catch(reject);
      });
      let swap: ReturnType<typeof step> | undefined;
      let waiting: Awaited<ReturnType<typeof waiterOf>> | undefined;
      try {
        const writer = await written;
        swap = step(runId);
        // The swap waits for the booking.
        waiting = await waiterOf(s.tenantId, writer);
      } finally {
        release();
        await Promise.allSettled([booking, swap]);
      }
      expect(await booking).toEqual({ written: true });
      expect((await swap)?.state).toBe('finishing');
      await expectScheduleRestored();
      // While it waited it had not replaced a row of any table.
      expect(waiting?.written).toEqual([]);
      await finish(runId);
    },
    RUN_CASE_MS,
  );

  it(
    'TSCH2S07b: a booking begun inside the swap waits for it and never overlaps a restored hold',
    async () => {
      const runId = await toSwapping();
      let booking: Promise<PromiseSettledResult<HoldResult>[]> | undefined;
      const off = registerRestoreReplay({
        name: 'test.swap.books',
        run: async (tx, ctx) => {
          if (ctx.tenantId !== s.tenantId) return;
          const swap = await backendOf((text, params) => tx.query(text, params ?? []));
          booking = Promise.allSettled([book()]);
          await waiterOf(s.tenantId, swap);
        },
      });
      try {
        expect((await step(runId)).state).toBe('finishing');
      } finally {
        off();
      }
      // It waited before it read anything (the swap holds the tenant's records lock, KR3-6), so it
      // meets the restored hold, as a retry does.
      expect(await booking).toEqual([
        { status: 'fulfilled', value: { refused: 'schedule_slot_taken' } },
      ]);
      expect(await book()).toEqual({ refused: 'schedule_slot_taken' });
      await expectScheduleRestored();
      await finish(runId);
    },
    RUN_CASE_MS,
  );

  // Added by the review TSCH2S08b: the case above passes without the swap's lock too (the booking
  // then waits for the settings row the swap has deleted). This one begins the booking after the
  // swap has taken its lock and before it has replaced the holds, which only the lock decides.
  it(
    'TSCH2S08b: a booking begun after the swap took its lock and before the holds are replaced waits for it and leaves no hold beside the restored one',
    async () => {
      const runId = await toSwapping();
      // Since the point the hold was cancelled, so its time is free for another booking.
      await onTenant(s.tenantId, (qs) =>
        qs(`update tenant.schedule_holds set state = 'cancelled' where tenant_id = $1::uuid`, [
          s.tenantId,
        ]),
      );
      // Another transaction holds the hold's row, so the swap stops where it deletes the holds:
      // after its lock, before a hold is replaced.
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let blocker: Promise<void> | undefined;
      const blocking = new Promise<number>((resolve, reject) => {
        blocker = onTenant(s.tenantId, async (qs) => {
          await qs('select 1 from tenant.schedule_holds where tenant_id = $1::uuid for update', [
            s.tenantId,
          ]);
          resolve(await backendOf(qs));
          await released;
        });
        blocker.catch(reject);
      });
      let swap: ReturnType<typeof step> | undefined;
      let booking: Promise<PromiseSettledResult<HoldResult>[]> | undefined;
      try {
        const holder = await blocking;
        swap = step(runId);
        const swapping = await waiterOf(s.tenantId, holder);
        booking = Promise.allSettled([book()]);
        // The booking waits for the swap; without the lock it would be written at once.
        await Promise.race([waiterOf(s.tenantId, swapping.pid), booking]);
      } finally {
        release();
        await Promise.allSettled([blocker, swap, booking]);
      }
      expect((await swap)?.state).toBe('finishing');
      // It is judged on the restored holds (KR3-6), and nothing of it is left.
      expect(await booking).toEqual([
        { status: 'fulfilled', value: { refused: 'schedule_slot_taken' } },
      ]);
      await expectScheduleRestored();
      await finish(runId);
    },
    RUN_CASE_MS,
  );

  it(
    'TSCH2S07b: a table marked `lockBeforeSwap` that does not exist live is skipped',
    async () => {
      const marked = Object.keys(TENANT_TABLES).filter((n) => TENANT_TABLES[n]?.lockBeforeSwap);
      expect(marked).toEqual(['schedule_settings']);
      const runId = await toSwapping();
      const swapped = await step(runId, {
        manifest: {
          ...TENANT_TABLES,
          swaptest_not_live: { restore: 'restore', lockBeforeSwap: true },
        },
      });
      expect(swapped.state).toBe('finishing');
      await expectScheduleRestored();
      await finish(runId);
    },
    RUN_CASE_MS,
  );
});

describe('two workers in the swap of one run', () => {
  it(
    'the second stops while the first is about to take the records lock: no deadlock, the run not failed',
    async () => {
      const runId = await realRun(r);
      await stepUntil(runId, (x) => x.state === 'swapping');
      // The first worker, stopped between the two locks of the swap: it holds the run's and, as
      // every write, the tenant's records lock shared.
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let ready = () => {};
      const holding = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const first = commitChange(getTenantDb(r.tenantId, 'admin'), {
        actor: actorOf(r),
        action: 'swaptest.first',
        object: { kind: 'test', id: runId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
            `tenant_restore:${runId}`,
          ]);
          ready();
          await released;
          // Granted only because the second worker has gone.
          await tx.query(LOCK_WRITERS, [r.tenantId]);
          return null;
        },
        audit: () => ({}),
        events: () => [{ topic: 'swaptest.first', payload: {} }],
      });
      first.catch(() => {});
      try {
        await Promise.race([holding, first]);
        await expect(step(runId)).rejects.toMatchObject({ code: 'swap_running' });
      } finally {
        release();
      }
      await first;
      const waiting = (await loadRestoreRun(runId)) as RestoreRun;
      expect([waiting.state, waiting.errorCode, waiting.swappedAt]).toEqual([
        'swapping',
        null,
        null,
      ]);
      const done = await runToEnd(runId);
      expect([done.state, done.errorCode]).toEqual(['done', null]);
      expect(await appliedEntries(r.tenantId, runId)).toHaveLength(1);
    },
    RUN_CASE_MS,
  );
});

describe('a write of the tenant under way when the swap wants the records lock', () => {
  it(
    'one that saves again inside itself, as an event handler does, goes on, and the swap follows',
    async () => {
      const runId = await realRun(r);
      await stepUntil(runId, (x) => x.state === 'swapping');
      const db = getTenantDb(r.tenantId);
      const write = (name: string, apply: Change<null>['apply']) =>
        commitChange(db, {
          actor: actorOf(r),
          action: `swaptest.${name}`,
          object: { kind: 'test', id: runId },
          authorize: async () => {},
          validate: async () => {},
          apply,
          audit: () => ({}),
          events: () => [{ topic: `swaptest.${name}`, payload: {} }],
        });
      let ready = (_pid: number) => {};
      const pid = new Promise<number>((resolve) => {
        ready = resolve;
      });
      let go = () => {};
      const waited = new Promise<void>((resolve) => {
        go = resolve;
      });
      const outer = write('outer', async (tx) => {
        ready(await backendOf((text, params) => tx.query(text, params ?? [])));
        await waited;
        await write('inner', async () => null);
        return null;
      });
      outer.catch(() => {});
      const holder = await Promise.race([pid, outer.then(() => 0)]);
      const swap = runToEnd(runId);
      swap.catch(() => {});
      try {
        await Promise.race([waiterOf(r.tenantId, holder), swap]);
      } finally {
        go();
      }
      await outer;
      const done = await swap;
      expect([done.state, done.errorCode]).toEqual(['done', null]);
    },
    RUN_CASE_MS,
  );

  it(
    'one that does not end: the run stays `swapping` with `swap_busy` and ends when resumed',
    async () => {
      const runId = await realRun(r);
      await stepUntil(runId, (x) => x.state === 'swapping');
      await withConn('migrator', await targetOf(r.tenantId), async (conn) => {
        const key = `erp.records:${r.tenantId}`;
        await conn.query('select pg_advisory_lock_shared(hashtextextended($1, 0))', [key]);
        try {
          await expect(step(runId)).rejects.toMatchObject({ code: 'swap_busy' });
        } finally {
          await conn.query('select pg_advisory_unlock_shared(hashtextextended($1, 0))', [key]);
        }
      });
      const waiting = (await loadRestoreRun(runId)) as RestoreRun;
      expect([waiting.state, waiting.errorCode]).toEqual(['swapping', null]);
      const done = await runToEnd(runId);
      expect([done.state, done.errorCode]).toEqual(['done', null]);
    },
    RUN_CASE_MS,
  );

  it(
    'a lock a hook is not granted ends the run at once; hooks wait without the short limit',
    async () => {
      const runId = await realRun(r);
      const limits: unknown[] = [];
      const off = registerRestoreReplay({
        name: 'swaptest.lock',
        run: async (tx, ctx) => {
          if (ctx.tenantId !== r.tenantId) return;
          const [row] = await tx.query("select current_setting('lock_timeout') as v");
          limits.push(row?.v);
          throw Object.assign(new Error('lock not available'), { code: '55P03' });
        },
      });
      try {
        const run = await runToEnd(runId);
        expect(run.state).toBe('failed');
      } finally {
        off();
      }
      expect(limits).toEqual(['0']);
      expect(await appliedEntries(r.tenantId, runId)).toEqual([]);
    },
    RUN_CASE_MS,
  );
});

describe('a transaction that changes two records, one before and one after the swap comes', () => {
  /** Two new live records of R, by id, in the table its layout reads. */
  const pairOf = async () => {
    const db = getTenantDb(r.tenantId, 'admin');
    const split = await db.read(async (tx) => tx.storage.records === 'split');
    const table = split ? 'tenant.records_v2' : 'tenant.records';
    const ids = [newId(), newId()] as const;
    await onTenant(r.tenantId, async (q) => {
      for (const id of ids) {
        await q(
          `insert into ${table} (tenant_id, id, type_id, data, version)
           values ($1::uuid, $2::uuid, $3::uuid, '{}'::jsonb, 1)`,
          [r.tenantId, id, A.type],
        );
      }
    });
    return { table, ids };
  };
  const change = (table: string) =>
    `update ${table} set updated_at = now() where tenant_id = $1::uuid and id = $2::uuid`;

  it.each([
    ['in the order of their ids', false],
    ['in the opposite order', true],
  ])(
    'a save, %s: the swap waits before it touches a row, both succeed',
    async (_order, turned) => {
      const runId = await realRun(r);
      await stepUntil(runId, (x) => x.state === 'swapping');
      const { table, ids } = await pairOf();
      const [one, two] = turned ? [ids[1], ids[0]] : ids;
      let ready = (_pid: number) => {};
      const pid = new Promise<number>((resolve) => {
        ready = resolve;
      });
      let go = () => {};
      const waited = new Promise<void>((resolve) => {
        go = resolve;
      });
      const save = commitChange(getTenantDb(r.tenantId), {
        actor: actorOf(r),
        action: 'swaptest.two',
        object: { kind: 'test', id: runId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const first = await tx.query(`${change(table)} returning id`, [r.tenantId, one]);
          ready(await backendOf((text, params) => tx.query(text, params ?? [])));
          await waited;
          const second = await tx.query(`${change(table)} returning id`, [r.tenantId, two]);
          return first.length + second.length;
        },
        audit: () => ({}),
        events: () => [{ topic: 'swaptest.two', payload: {} }],
      });
      save.catch(() => {});
      const holder = await Promise.race([pid, save.then(() => 0)]);
      const swap = runToEnd(runId);
      swap.catch(() => {});
      let waiting: Awaited<ReturnType<typeof waiterOf>> | undefined;
      try {
        waiting = await waiterOf(r.tenantId, holder);
      } finally {
        go();
      }
      expect(await save).toBe(2);
      const done = await swap;
      expect([done.state, done.errorCode]).toEqual(['done', null]);
      // It waited for the records lock, not for a row: it had replaced nothing.
      expect(waiting?.written).toEqual([]);
    },
    RUN_CASE_MS,
  );

  it(
    'a tool of the migrator, which takes no records lock: a deadlock ends one try of the swap, not the run',
    async () => {
      const runId = await realRun(r);
      await stepUntil(runId, (x) => x.state === 'swapping');
      const { table, ids } = await pairOf();
      // The swap's tries, seen by a hook that runs under its lock before a row is replaced.
      let tries = 0;
      const off = registerRestoreReplay({
        name: 'swaptest.tries',
        before: async (_tx, ctx) => {
          if (ctx.tenantId === r.tenantId) tries += 1;
        },
        run: async () => {},
      });
      try {
        let swap: Promise<RestoreRun> | undefined;
        // It holds the later record; the swap has deleted the earlier one when it meets it.
        await onTenant(r.tenantId, async (q) => {
          await q(change(table), [r.tenantId, ids[1]]);
          swap = runToEnd(runId);
          swap.catch(() => {});
          await waiterOf(r.tenantId, await backendOf(q));
          await q(change(table), [r.tenantId, ids[0]]);
        });
        const done = await swap;
        expect([done?.state, done?.errorCode, tries]).toEqual(['done', null, 2]);
      } finally {
        off();
      }
      expect(await appliedEntries(r.tenantId, runId)).toHaveLength(1);
    },
    RUN_CASE_MS,
  );
});

describe('B, never run', () => {
  it('keeps every row of every tenant table: key, xmin and hash', async () => {
    const diff = stateDiff(bBefore, await tenantState(b.tenantId));
    expect([diff.removed, diff.changed, diff.added.map(([k]) => k)]).toEqual([[], [], []]);
    expect(bBefore.size).toBeGreaterThan(40);
  });

  it('the stage of every tenant is empty after done, failed and cancelled', async () => {
    for (const tenant of [a, b, r, t, q, u, s, v])
      expect(await stagePages(tenant.tenantId)).toBe(0);
  });
});
