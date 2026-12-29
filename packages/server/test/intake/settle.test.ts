// One end for every run (docs/design/part-40-core.md 5.4; autobuild/SPEC.md Q40.116; step
// TIMPS1S09b): `settleRun` and `ledgerOf`. The ledger, the staged rows and the imports are plain SQL,
// as the load of TIMPS will write them; the records are written through the record store with the
// ledger's command ids, and where the import's own path matters by the real job `records.import`.
// The attack cases stand in ../isolation/intake-cases/settle.ts.
import { type Actor, commitChange, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { RUN_LIMIT_MS } from '@erp/jobs';
import type { RecordStore } from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CANCELLED_WRITES_MS,
  type KnownOf,
  type LedgerRow,
  ledgerOf,
  settleRun,
} from '../../src/intake/settle.ts';
import type { RunKind, RunState } from '../../src/intake/store.ts';
import { RECORDS_IMPORT_TOPIC, runImport } from '../../src/jobs/records-import.ts';
import { writeCommandRow } from '../../src/procedures/csv-import.ts';
import { DEAL, NAME, objectOf, STAGE } from '../procedures/support.ts';
import {
  createDeal,
  type LedgerRow as Hand,
  ledger,
  type MarkWorkspace,
  markWorkspace,
} from './mark-support.ts';
import { addRun, call, logOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** Called after each write of the importer's store in the job `records.import`. */
const hooks = vi.hoisted(() => ({ afterWrite: null as null | (() => Promise<void>) }));
vi.mock('../../src/notifications/recipient.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/notifications/recipient.ts')>();
  const recipientAccess: typeof real.recipientAccess = async (...args) => {
    const found = await real.recipientAccess(...args);
    if (!found) return found;
    const create: RecordStore['create'] = async (...given) => {
      const made = await found.store.create(...given);
      await hooks.afterWrite?.();
      return made;
    };
    return { ...found, store: { ...found.store, create } };
  };
  return { ...real, recipientAccess };
});

const actor: Actor = { userId: null, staffId: null, requestId: 'intake-settle-test' };
let ws: MarkWorkspace;
let projectId: string;

beforeAll(async () => {
  ws = await markWorkspace();
  await grantTenantFeature(ws.tenantId, 'records.csv');
  projectId = ws.quiet.projectId;
}, 60_000);
beforeEach(async () => {
  hooks.afterWrite = null;
  await sql(ws, `update tenant.intake_runs set state = 'done' where tenant_id = $1::uuid`);
  for (const table of ['rows', 'objects', 'links', 'writes']) {
    await sql(ws, `delete from tenant.intake_${table} where tenant_id = $1::uuid`);
  }
});

const settle = (runId: string, options: Parameters<typeof settleRun>[3] = {}) =>
  settleRun(ws.db, actor, runId, options);
/** Settles a run whose page is read already when `between` runs, and not yet looked at again. */
async function settleWith(runId: string, between: () => Promise<void>) {
  let times = 0;
  const off = registerPreCommitCheck(async ({ action, object }) => {
    if (action !== 'intake.run.settle' || object.id !== runId) return;
    times += 1;
    await between();
  });
  const answer = await settle(runId).finally(off);
  expect(times).toBe(1);
  return answer;
}
const newRun = (state: RunState = 'done', kind: RunKind = 'load') =>
  addRun(ws, { projectId, kind, state });
const setRun = (runId: string, state: RunState) =>
  sql(ws, `update tenant.intake_runs set state = $3 where tenant_id = $1::uuid and id = $2::uuid`, [
    runId,
    state,
  ]);
/** An import as the hand-over makes it, in the state its job left it. */
async function addImport(status: string, commandIds: string[] = [], ids: string[] = []) {
  const id = newId();
  const lines = commandIds.map((commandId, i) => ({
    commandId,
    cells: [ids[i], `Deal ${i}`, 'lead'],
  }));
  await sql(
    ws,
    `insert into tenant.imports (tenant_id, id, type_id, mode, status, header, rows, created_by)
     values ($1::uuid, $2::uuid, $3::uuid, 'upsert', $4, '["id","name","stage"]', $5, $6::uuid)`,
    [id, DEAL, status, lines.length, ws.members.admin.userId],
  );
  await sql(
    ws,
    `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
     values ($1::uuid, $2::uuid, 0, 0, $3::jsonb)`,
    [id, JSON.stringify(lines)],
  );
  return id;
}
const setImport = (id: string, status: string) =>
  sql(ws, 'update tenant.imports set status = $3 where tenant_id = $1::uuid and id = $2::uuid', [
    id,
    status,
  ]);

interface Handed {
  commandId: string;
  recordId: string;
  key: string;
}
let place = 0;
/** One ledger row of `runId` about row `key`; its import is gone unless `more` names one. */
async function hand(runId: string, key: string, more: Partial<Hand> = {}): Promise<Handed> {
  place += 1;
  const row = {
    run_id: runId,
    command_id: newId(),
    record_id: newId(),
    row_no: place,
    source_key: key,
    ...more,
  };
  await ledger(ws, [row]);
  return { commandId: row.command_id, recordId: row.record_id, key };
}
const create = (row: Handed) => createDeal(ws, { id: row.recordId, commandId: row.commandId });
const update = (recordId: string, expectedVersion: number, commandId?: string) =>
  ws.store.update(DEAL, recordId, {
    expectedVersion,
    values: { [NAME]: `Changed ${expectedVersion}` } as Parameters<
      RecordStore['update']
    >[2]['values'],
    ...(commandId ? { commandId } : {}),
  });

/** Staging as a collect and a preview leave it: table 1 with these rows from row 1 on. */
async function stage(keys: (string | null)[], object: { key?: string; state?: string } = {}) {
  await sql(ws, 'delete from tenant.intake_rows where tenant_id = $1::uuid');
  await sql(ws, 'delete from tenant.intake_objects where tenant_id = $1::uuid');
  await sql(
    ws,
    `insert into tenant.intake_objects
       (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, profiles, state)
     values ($1::uuid, $2::uuid, 1, $3, 'Deals', '["Id","Name"]', 's', $4, '[]', $5)`,
    [projectId, object.key ?? 'deals', keys.length, object.state ?? 'ready'],
  );
  await sql(
    ws,
    `insert into tenant.intake_rows
       (tenant_id, project_id, object_no, row_no, cells, source_key, source_changed_at)
     select $1::uuid, $2::uuid, 1, n, jsonb_build_array(key, 'Name of ' || key), key,
            timestamptz '2026-12-01T10:00:00.123456Z'
       from unnest($3::text[]) with ordinality g(key, n)`,
    [projectId, keys],
  );
}
const stagedRows = async () =>
  (
    await sql<{ row: unknown }>(
      ws,
      `select jsonb_build_array(source_key, result, reason) as row from tenant.intake_rows
        where tenant_id = $1::uuid order by row_no`,
    )
  ).map((r) => r.row);

/** The ledger of a run as `[key, state, action, version]`, in its order. */
const ends = async (runId: string) =>
  (await ledgerOf(ws.db, runId)).map((r) => [r.sourceKey, r.state, r.action, r.version]);

interface Link {
  record_id: string;
  record_version: number;
  content_hash: string | null;
  source_owner: string | null;
  changed: string | null;
  run_id: string;
}
const links = async (): Promise<Record<string, Link>> =>
  Object.fromEntries(
    (
      await sql<Link & { key: string }>(
        ws,
        `select source_key as key, record_id::text as record_id, record_version, content_hash,
                source_owner, run_id::text as run_id,
                to_char(source_changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') as changed
           from tenant.intake_links where tenant_id = $1::uuid order by source_key`,
      )
    ).map(({ key, ...link }) => [key, link]),
  );
const OLD_RUN = newId();
/** The link of an earlier import. */
const link = (key: string, recordId: string, version: number) =>
  sql(
    ws,
    `insert into tenant.intake_links
       (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version,
        content_hash, source_owner, source_changed_at, run_id)
     values ($1::uuid, $2::uuid, 'deals', $3, $4::uuid, $5::uuid, $6, 'old hash', 'old@example.test',
             '2026-01-01T00:00:00Z', $7::uuid)`,
    [projectId, key, DEAL, recordId, version, OLD_RUN],
  );
const oldLink = (recordId: string, version: number): Link => ({
  record_id: recordId,
  record_version: version,
  content_hash: 'old hash',
  source_owner: 'old@example.test',
  changed: '2026-01-01T00:00:00.000000',
  run_id: OLD_RUN,
});
const newLink = (row: Handed, version: number, runId: string, changed: string | null = null) => ({
  record_id: row.recordId,
  record_version: version,
  content_hash: null,
  source_owner: null,
  changed,
  run_id: runId,
});
const CHANGED = '2026-12-01T10:00:00.123456';
const settled = async (runId: string) =>
  (await logOf(ws, runId)).filter((l) => l.log === 'audit' && l.name === 'intake.run.settle');

describe('what a row became', () => {
  it('created, updated and refused rows of one run, after the command log forgot them', async () => {
    const runId = await newRun('failed');
    await stage(['i:new', 'i:changed', 'i:never']);
    const importId = await addImport('done');
    const made = await hand(runId, 'i:new', { row_no: 1, import_id: importId });
    const recordId = await createDeal(ws);
    await link('i:changed', recordId, 1);
    const changed = await hand(runId, 'i:changed', {
      row_no: 2,
      import_id: importId,
      record_id: recordId,
    });
    await hand(runId, 'i:never', { row_no: 3, import_id: importId });
    // As the import writes a row: a create, and an update of the record it finds.
    const type = { id: DEAL, ...(objectOf('record_type', 'deal').body as object) } as never;
    for (const row of [made, changed]) {
      const values = { [NAME]: `Imported ${row.key}`, [STAGE]: 'lead' } as never;
      const given = { id: row.recordId, values };
      await writeCommandRow(ws.store, type, 'upsert', given, row.commandId, async () => false);
    }
    const forgotten = await sql(
      ws,
      'delete from tenant.command_log where tenant_id = $1::uuid and command_id = any($2::uuid[]) returning 1',
      [[made.commandId, changed.commandId]],
    );
    expect(forgotten).toHaveLength(2);

    expect(await settle(runId)).toEqual({ done: true, written: 2, refused: 1 });
    expect(await ends(runId)).toEqual([
      ['i:new', 'written', 'create', 1],
      ['i:changed', 'written', 'update', 2],
      ['i:never', 'refused', null, null],
    ]);
    expect(await stagedRows()).toEqual([
      ['i:new', 'created', null],
      ['i:changed', 'updated', null],
      ['i:never', 'skipped', 'not_reached'],
    ]);
    // Nobody handed a function that gives hash and owner.
    expect(await links()).toEqual({
      'i:new': newLink(made, 1, runId, CHANGED),
      'i:changed': newLink(changed, 2, runId, CHANGED),
    });
    // Ids and numbers only; the event tells the state the run is in.
    const at = { projectId, runId };
    const log = (await logOf(ws, runId)).filter((l) => /settle|changed/.test(l.name));
    expect(log).toHaveLength(2);
    expect(log).toEqual(
      expect.arrayContaining([
        {
          log: 'audit',
          name: 'intake.run.settle',
          object: `intake_run ${runId}`,
          detail: { ...at, written: 2, refused: 1 },
        },
        {
          log: 'event',
          name: 'intake.run.changed',
          object: null,
          detail: { ...at, state: 'failed' },
        },
      ]),
    );
  });

  it('does not count as use of the project: the days of its raw data go on', async () => {
    const touched = () =>
      sql(
        ws,
        'select touched_at::text from tenant.intake_projects where id = $2::uuid and tenant_id = $1::uuid',
        [projectId],
      );
    const runId = await newRun();
    await create(await hand(runId, 'i:1'));
    const before = await touched();
    expect(await settle(runId)).toEqual({ done: true, written: 1, refused: 0 });
    expect(await touched()).toEqual(before);
  });

  it('with staging gone the ledger and the links are complete all the same', async () => {
    const runId = await newRun();
    const made = await hand(runId, 'i:1', { row_no: 1 });
    await hand(runId, 'i:2', { row_no: 2 });
    await create(made);
    const knownOf = vi.fn<KnownOf>(async () => new Map());
    expect(await settle(runId, { knownOf })).toEqual({ done: true, written: 1, refused: 1 });
    expect(await ends(runId)).toEqual([
      ['i:1', 'written', 'create', 1],
      ['i:2', 'refused', null, null],
    ]);
    expect(await links()).toEqual({ 'i:1': newLink(made, 1, runId) });
    expect(knownOf).not.toHaveBeenCalled();
  });
});

describe('which staged row it was', () => {
  /** A hash and an owner for every row it is shown, which it writes down. */
  const known = () => {
    const seen: string[] = [];
    const knownOf: KnownOf = async (rows) =>
      new Map(
        rows.map((row) => {
          seen.push(`${row.sourceKey}@${row.rowNo} ${JSON.stringify(row.cells)}`);
          return [
            row.commandId,
            { contentHash: `hash of ${row.sourceKey}`, sourceOwner: `${row.sourceKey}@old.test` },
          ];
        }),
      );
    return { seen, knownOf };
  };

  it("hash and owner come from the caller's function, for the rows staging still knows", async () => {
    const runId = await newRun();
    await stage(['i:1', 'i:2']);
    const one = await hand(runId, 'i:1', { row_no: 1 });
    await hand(runId, 'i:2', { row_no: 2 });
    const three = await hand(runId, 'i:3', { row_no: 3 });
    await create(one);
    await create(three);
    const { seen, knownOf } = known();
    expect(await settle(runId, { knownOf })).toEqual({ done: true, written: 2, refused: 1 });
    expect(seen).toEqual(['i:1@1 ["i:1","Name of i:1"]']);
    expect(await links()).toEqual({
      'i:1': {
        ...newLink(one, 1, runId, CHANGED),
        content_hash: 'hash of i:1',
        source_owner: 'i:1@old.test',
      },
      'i:3': newLink(three, 1, runId),
    });
  });

  it.each<[string, () => Promise<void>, unknown[]]>([
    [
      'the rows in another order',
      () => stage(['i:2', 'i:1']),
      [
        ['i:2', null, null],
        ['i:1', null, null],
      ],
    ],
    [
      'rows without a key yet, before the preview',
      () => stage([null, null]),
      [
        [null, null, null],
        [null, null, null],
      ],
    ],
    [
      'another table in its place, with the same keys',
      () => stage(['i:1', 'i:2'], { key: 'companies' }),
      [
        ['i:1', null, null],
        ['i:2', null, null],
      ],
    ],
    [
      'a table a restore left behind',
      () => stage(['i:1', 'i:2'], { state: 'stale' }),
      [
        ['i:1', null, null],
        ['i:2', null, null],
      ],
    ],
  ])(
    'open rows, then a new collect that puts %s: no foreign hash, owner or result',
    async (_, collect, untouched) => {
      const runId = await newRun('cancelled');
      await stage(['i:1', 'i:2']);
      const one = await hand(runId, 'i:1', { row_no: 1, state: 'open' });
      await hand(runId, 'i:2', { row_no: 2, state: 'open' });
      await create(one);
      await collect();
      const { seen, knownOf } = known();
      expect(await settle(runId, { knownOf })).toEqual({ done: true, written: 1, refused: 1 });
      expect(seen).toEqual([]);
      expect(await links()).toEqual({ 'i:1': newLink(one, 1, runId) });
      expect(await stagedRows()).toEqual(untouched);
    },
  );
});

describe('which rows are settled', () => {
  it('an active import is left alone, also of a run that is over; then its end is asked', async () => {
    const importId = await addImport('queued');
    const runId = await newRun('failed');
    const mine = await hand(runId, 'i:1', { import_id: importId });
    await hand(runId, 'i:2', { import_id: importId, state: 'open' });
    const gone = await hand(runId, 'i:3');
    await create(mine);
    await create(gone);
    expect(await settle(runId)).toEqual({ done: true, written: 1, refused: 0 });
    const left = [
      ['i:1', 'handed', null, null],
      ['i:2', 'open', null, null],
      ['i:3', 'written', 'create', 1],
    ];
    expect(await ends(runId)).toEqual(left);
    await setImport(importId, 'running');
    expect(await settle(runId)).toEqual({ done: true, written: 0, refused: 0 });
    expect(await ends(runId)).toEqual(left);
    expect(Object.keys(await links())).toEqual(['i:3']);
    // Nothing to settle: nothing written, no entry either.
    expect(await settled(runId)).toHaveLength(1);
    await setImport(importId, 'failed');
    expect(await settle(runId)).toEqual({ done: true, written: 1, refused: 1 });
    expect(Object.keys(await links())).toEqual(['i:1', 'i:3']);
  });

  it('rows of a finished import are settled while their load is still active', async () => {
    const runId = await newRun('running');
    const importId = await addImport('done');
    await create(await hand(runId, 'i:1', { import_id: importId }));
    // Without an import there is only the run to ask.
    await create(await hand(runId, 'i:2', { import_id: null, line: null }));
    expect(await settle(runId)).toEqual({ done: true, written: 1, refused: 0 });
    await setRun(runId, 'done');
    expect(await settle(runId)).toEqual({ done: true, written: 1, refused: 0 });
  });

  it("only this run's rows, of this workspace; an unknown or malformed id settles nothing", async () => {
    const runId = await newRun();
    const other = await newRun();
    await create(await hand(runId, 'i:1'));
    await create(await hand(other, 'i:2'));
    for (const id of [newId(), 'x', projectId]) {
      expect(await settle(id)).toEqual({ done: true, written: 0, refused: 0 });
      expect(await ledgerOf(ws.db, id)).toEqual([]);
    }
    expect(await settle(runId)).toEqual({ done: true, written: 1, refused: 0 });
    expect(await ends(other)).toEqual([['i:2', 'handed', null, null]]);
  });

  it('a row that was undone, kept, refused or written before keeps its state', async () => {
    const runId = await newRun();
    for (const state of ['undone', 'kept', 'refused', 'written']) {
      await create(await hand(runId, `i:${state}`, { state }));
    }
    expect(await settle(runId)).toEqual({ done: true, written: 0, refused: 0 });
    expect((await ends(runId)).map((r) => r[1])).toEqual(['undone', 'kept', 'refused', 'written']);
    expect(await links()).toEqual({});
  });

  it('a row handed over again between the reading and the commit is not touched', async () => {
    const runId = await newRun('running');
    const row = await hand(runId, 'i:1', { state: 'open' });
    const other = await hand(runId, 'i:2');
    const importId = await addImport('queued');
    const answer = await settleWith(runId, async () => {
      await sql(
        ws,
        `update tenant.intake_writes set state = 'handed', import_id = $3::uuid
          where tenant_id = $1::uuid and command_id = $2::uuid`,
        [row.commandId, importId],
      );
    });
    expect(answer).toEqual({ done: true, written: 0, refused: 1 });
    expect(await ends(runId)).toEqual([
      ['i:1', 'handed', null, null],
      [other.key, 'refused', null, null],
    ]);
  });
});

describe('a cancelled import that still writes', () => {
  it('is waited for: a row written after the cancel is written, not refused', async () => {
    expect(CANCELLED_WRITES_MS).toBeGreaterThan(RUN_LIMIT_MS);
    const runId = await newRun('cancelled');
    const ids = [newId(), newId()];
    const commandIds = [newId(), newId(), newId()];
    // The third row is one the import refuses: its id is none.
    const importId = await addImport('running', commandIds, [...ids, 'no id']);
    for (const [i, command_id] of commandIds.entries()) {
      const record_id = ids[i] ?? newId();
      await hand(runId, `i:${i}`, { command_id, record_id, import_id: importId, line: i });
    }
    const WAITS = { done: false, written: 0, refused: 0 };
    // After its first row the person cancels, and the run is settled at once.
    let during: unknown;
    hooks.afterWrite = async () => {
      hooks.afterWrite = null;
      const who = ws.members.admin.session;
      const cancelled = await call(ws, who, 'records.importCancel', { importId });
      expect(cancelled).toMatchObject({ status: 200, data: { status: 'cancelled' } });
      during = await settle(runId);
    };
    const event = {
      id: newId(),
      topic: RECORDS_IMPORT_TOPIC,
      payload: { importId },
      createdAt: new Date(),
    };
    const ctx: JobContext = {
      job: 'records.import',
      tenantId: ws.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: ws.db,
      actor,
      event,
      idempotencyKey: `records.import:${event.id}`,
      commit: (write) => commitChange(ws.db, write),
    };
    await runImport(ctx);
    expect(during, 'settled in the middle of the slice').toEqual(WAITS);
    // The slice went on: the second record was written after the cancel.
    const versions = await sql(
      ws,
      `select 1 from tenant.record_versions
        where tenant_id = $1::uuid and record_id = any($2::uuid[])`,
      [ids],
    );
    expect(versions).toHaveLength(2);
    expect(await settle(runId)).toEqual(WAITS);
    expect((await ends(runId)).map((r) => r[1])).toEqual(['handed', 'handed', 'handed']);

    const cancelledAgo = (ms: number) =>
      sql(
        ws,
        `update tenant.imports set finished_at = now() - $3::int * interval '1 millisecond'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [importId, ms],
      );
    await cancelledAgo(CANCELLED_WRITES_MS - 5000);
    expect(await settle(runId)).toEqual(WAITS);
    await cancelledAgo(CANCELLED_WRITES_MS + 1);
    expect(await settle(runId)).toEqual({ done: true, written: 2, refused: 1 });
    expect(await ends(runId)).toEqual([
      ['i:0', 'written', 'create', 1],
      ['i:1', 'written', 'create', 1],
      ['i:2', 'refused', null, null],
    ]);
    expect(Object.keys(await links())).toEqual(['i:0', 'i:1']);
  });

  it('the other rows of the run do not wait with it', async () => {
    const runId = await newRun('cancelled');
    const importId = await addImport('cancelled');
    await sql(
      ws,
      'update tenant.imports set finished_at = now() where tenant_id = $1::uuid and id = $2::uuid',
      [importId],
    );
    await create(await hand(runId, 'i:1', { import_id: importId }));
    await create(await hand(runId, 'i:2'));
    expect(await settle(runId)).toEqual({ done: false, written: 1, refused: 0 });
    expect(await ends(runId)).toEqual([
      ['i:1', 'handed', null, null],
      ['i:2', 'written', 'create', 1],
    ]);
  });
});

describe('the four passes', () => {
  it('pass 2 follows pass 1 in the same call: the link moves twice, the row stays created', async () => {
    const runId = await newRun();
    await stage(['i:1', 'i:2']);
    const one = await hand(runId, 'i:1', { row_no: 1 });
    const two = await hand(runId, 'i:2', { row_no: 2 });
    const later = { pass: 2, state: 'handed' };
    const oneAgain = await hand(runId, 'i:1', { ...later, row_no: 1, record_id: one.recordId });
    await hand(runId, 'i:2', { ...later, row_no: 2, record_id: two.recordId });
    await create(one);
    await create(two);
    await update(one.recordId, 1, oneAgain.commandId);
    expect(await settle(runId)).toEqual({ done: true, written: 3, refused: 1 });
    expect(await ends(runId)).toEqual([
      ['i:1', 'written', 'create', 1],
      ['i:2', 'written', 'create', 1],
      ['i:1', 'written', 'update', 2],
      ['i:2', 'refused', null, null],
    ]);
    expect(await links()).toEqual({
      'i:1': newLink(one, 2, runId, CHANGED),
      'i:2': newLink(two, 1, runId, CHANGED),
    });
    // The references of the second row were not reached, but the row itself was created.
    expect(await stagedRows()).toEqual([
      ['i:1', 'created', null],
      ['i:2', 'created', null],
    ]);
  });

  it.each<[number, RunKind]>([
    [3, 'people'],
    [4, 'files'],
  ])(
    'pass %i, a run of kind %s without an import: once that run is not active',
    async (pass, kind) => {
      const runId = await newRun('queued', kind);
      const bare = { pass, import_id: null, line: null, object_no: 0, row_no: 0 };
      const recordId = await createDeal(ws);
      await link('i:1', recordId, 1);
      const written = await hand(runId, 'i:1', { ...bare, record_id: recordId });
      await update(recordId, 1, written.commandId);
      // One whose link an undo took away: the record is not linked again.
      const unlinked = await hand(runId, 'i:2', bare);
      await create(unlinked);
      await hand(runId, 'i:3', bare);
      for (const state of ['queued', 'running', 'paused'] as const) {
        await setRun(runId, state);
        expect(await settle(runId), state).toEqual({ done: true, written: 0, refused: 0 });
      }
      await setRun(runId, 'failed');
      expect(await settle(runId)).toEqual({ done: true, written: 2, refused: 1 });
      expect((await ends(runId)).map((r) => r[1])).toEqual(['written', 'written', 'refused']);
      // Only the version moves: hash, owner and run are those of the row itself.
      expect(await links()).toEqual({ 'i:1': oldLink(recordId, 2) });
    },
  );
});

describe('the version of a link', () => {
  /** A record at version `at` whose version `at` the import wrote; the versions before by people. */
  async function writtenAt(runId: string, key: string, at: number, more: Partial<Hand> = {}) {
    const recordId = await createDeal(ws);
    for (let v = 1; v < at - 1; v += 1) await update(recordId, v);
    const row = await hand(runId, key, { record_id: recordId, ...more });
    await update(recordId, at - 1, row.commandId);
    return row;
  }

  it('moves only to the next one; a change a person made in between still shows', async () => {
    const runId = await newRun();
    const rows: Record<string, Handed> = {};
    for (const [key, version] of [
      ['behind 1', 3],
      ['behind 2', 2],
      ['equal', 4],
      ['later', 5],
    ] as const) {
      rows[key] = await writtenAt(runId, key, 4);
      await link(key, rows[key].recordId, version);
      // The same for a later pass, which brings neither hash nor owner nor run.
      const again = `${key}, pass 2`;
      rows[again] = await writtenAt(runId, again, 4, { pass: 2 });
      await link(again, rows[again].recordId, version);
    }
    expect(await settle(runId)).toEqual({ done: true, written: 8, refused: 0 });
    const was = (key: string, version: number) => oldLink(rows[key]?.recordId ?? '', version);
    expect(await links()).toEqual({
      'behind 1': newLink(rows['behind 1'] as Handed, 4, runId),
      'behind 1, pass 2': was('behind 1, pass 2', 4),
      'behind 2': newLink(rows['behind 2'] as Handed, 2, runId),
      'behind 2, pass 2': was('behind 2, pass 2', 2),
      equal: newLink(rows.equal as Handed, 4, runId),
      'equal, pass 2': was('equal, pass 2', 4),
      // It tells of a later import already: nothing of this write belongs on it.
      later: was('later', 5),
      'later, pass 2': was('later, pass 2', 5),
    });
  });

  /** What a restore does to a record: a new, higher version, and no row in the history. */
  const raise = async (recordId: string, version: number) => {
    const { records } = await recordTablesOf(ws.db);
    const raised = await sql(
      ws,
      `update ${records} set version = $3 where tenant_id = $1::uuid and id = $2::uuid returning 1`,
      [recordId, version],
    );
    expect(raised).toHaveLength(1);
  };

  it('settled after a restore raised the record: at its version when nobody wrote since', async () => {
    const runId = await newRun();
    const made = await hand(runId, 'made');
    await create(made);
    const changed = await writtenAt(runId, 'changed', 3);
    await link('changed', changed.recordId, 2);
    // Two passes of one row: the second one is in the history when the first one is settled.
    const twice = await writtenAt(runId, 'twice', 2);
    await link('twice', twice.recordId, 1);
    const again = await hand(runId, 'twice', { record_id: twice.recordId, pass: 2 });
    await update(twice.recordId, 2, again.commandId);
    // A person's change before the import's write, after it, and after the restore.
    const before = await writtenAt(runId, 'person before', 3);
    await link('person before', before.recordId, 1);
    const after = await writtenAt(runId, 'person after', 2);
    await link('person after', after.recordId, 1);
    await update(after.recordId, 2);
    const later = await writtenAt(runId, 'person later', 2);
    await link('person later', later.recordId, 1);
    for (const row of [made, changed, twice, before, after, later]) await raise(row.recordId, 9);
    await update(later.recordId, 9);
    expect(await settle(runId)).toEqual({ done: true, written: 7, refused: 0 });
    expect(await links()).toEqual({
      made: newLink(made, 9, runId),
      changed: newLink(changed, 9, runId),
      twice: newLink(twice, 9, runId),
      'person before': newLink(before, 1, runId),
      'person after': newLink(after, 2, runId),
      'person later': newLink(later, 2, runId),
    });
    // The ledger says what each write made, not what the restore made of it.
    expect((await ends(runId)).map(([key, , , version]) => [key, version])).toEqual([
      ['made', 1],
      ['changed', 3],
      ['twice', 2],
      ['twice', 3],
      ['person before', 3],
      ['person after', 2],
      ['person later', 2],
    ]);
  });

  it('a restore between the reading of the rows and their commit: a write it took back is none', async () => {
    const runId = await newRun();
    // A person wrote version 2 last, the import version 3, which the restore takes back.
    const back = await writtenAt(runId, 'taken back', 3);
    const kept = await writtenAt(runId, 'kept', 2);
    await link('kept', kept.recordId, 1);
    const answer = await settleWith(runId, async () => {
      const gone = await sql(
        ws,
        `delete from tenant.record_versions
          where tenant_id = $1::uuid and record_id = $2::uuid and version = 3 returning 1`,
        [back.recordId],
      );
      expect(gone).toHaveLength(1);
      for (const { recordId } of [back, kept]) await raise(recordId, 9);
    });
    expect(answer).toEqual({ done: true, written: 1, refused: 1 });
    expect(await ends(runId)).toEqual([
      ['taken back', 'refused', null, null],
      ['kept', 'written', 'update', 2],
    ]);
    // No link that would call the person's version the import's.
    expect(await links()).toEqual({ kept: newLink(kept, 9, runId) });
  });

  it('a link to another record stays as it is', async () => {
    const runId = await newRun();
    const first = await createDeal(ws);
    await link('i:1', first, 1);
    await create(await hand(runId, 'i:1'));
    expect(await settle(runId)).toEqual({ done: true, written: 1, refused: 0 });
    expect(await links()).toEqual({ 'i:1': oldLink(first, 1) });
  });
});

it('a row that has its result is not called skipped for a second id that wrote nothing', async () => {
  const runId = await newRun();
  await stage(['i:1']);
  const made = await hand(runId, 'i:1', { row_no: 1 });
  await create(made);
  await hand(runId, 'i:1', { row_no: 1 });
  expect(await settle(runId)).toEqual({ done: true, written: 1, refused: 1 });
  expect(await stagedRows()).toEqual([['i:1', 'created', null]]);
});

describe('in slices, twice and at once', () => {
  /** `n` rows of a run, all but every tenth written, straight into ledger and history. */
  async function many(runId: string, n: number): Promise<void> {
    await sql(
      ws,
      `with made as (
         select n, gen_random_uuid() as command_id, gen_random_uuid() as record_id
           from generate_series(1, $3::int) n
       ), handed as (
         insert into tenant.intake_writes
           (tenant_id, command_id, run_id, seq, import_id, line, object_no, row_no, type_id,
            record_id, source_object, source_key)
         select $1::uuid, command_id, $2::uuid, n, $5::uuid, n, 1, n, $4::uuid, record_id, 'deals',
                'i:' || n from made)
       insert into tenant.record_versions
         (tenant_id, type_id, record_id, version, action, command_id)
       select $1::uuid, $4::uuid, record_id, 1, 'create', command_id from made where n % 10 <> 0`,
      [runId, n, DEAL, newId()],
    );
  }
  /** The run's rows by state, and its links. */
  const totals = async (runId: string) =>
    (
      await sql(
        ws,
        `select count(*) filter (where state = 'handed')::int as handed,
                count(*) filter (where state = 'written')::int as written,
                count(*) filter (where state = 'refused')::int as refused,
                (select count(*)::int from tenant.intake_links
                  where tenant_id = $1::uuid and run_id = $2::uuid) as linked
           from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid`,
        [runId],
      )
    )[0];
  const PAGE = { written: 900, refused: 100 };

  it('5,000 rows, 1,000 a commit, as many commits as a slice holds', async () => {
    const runId = await newRun();
    await many(runId, 5000);
    // Each look at the clock is one step: a slice of two steps holds two commits.
    let now = 0;
    const slice = { clock: () => now++, sliceMs: 2 };
    expect(await settle(runId, slice)).toEqual({ done: false, written: 1800, refused: 200 });
    expect(await totals(runId)).toEqual({
      handed: 3000,
      written: 1800,
      refused: 200,
      linked: 1800,
    });
    expect(await settle(runId, { sliceMs: 0 })).toEqual({ done: false, ...PAGE });
    expect(await settle(runId, slice)).toEqual({ done: false, written: 1800, refused: 200 });
    expect(await settle(runId, slice)).toEqual({ done: true, written: 0, refused: 0 });
    expect(await totals(runId)).toEqual({ handed: 0, written: 4500, refused: 500, linked: 4500 });
    expect((await settled(runId)).map((l) => l.detail)).toEqual(
      Array.from({ length: 5 }, () => ({ projectId, runId, ...PAGE })),
    );
  });

  it('cut off between two commits: the first one stays, the next call goes on', async () => {
    const runId = await newRun();
    await many(runId, 1500);
    await stage(Array.from({ length: 1500 }, (_, i) => `i:${i + 1}`));
    let batches = 0;
    const knownOf: KnownOf = async () => {
      batches += 1;
      if (batches === 2) throw new Error('cut off');
      return new Map();
    };
    await expect(settle(runId, { knownOf })).rejects.toThrow('cut off');
    const first = { handed: 500, written: 900, refused: 100, linked: 900 };
    expect(await totals(runId)).toEqual(first);
    expect(await settle(runId)).toEqual({ done: true, written: 450, refused: 50 });
    expect(await totals(runId)).toEqual({ handed: 0, written: 1350, refused: 150, linked: 1350 });
  });

  it('two calls at once and a third one settle each row once', async () => {
    const runId = await newRun();
    await many(runId, 1200);
    const both = await Promise.all([settle(runId), settle(runId)]);
    expect(both.map((b) => b.done)).toEqual([true, true]);
    expect(both.reduce((n, b) => n + b.written, 0)).toBe(1080);
    expect(both.reduce((n, b) => n + b.refused, 0)).toBe(120);
    const state = async () => [await ledgerOf(ws.db, runId, { limit: 2000 }), await links()];
    const before = await state();
    const entries = (await settled(runId)).length;
    expect(await settle(runId)).toEqual({ done: true, written: 0, refused: 0 });
    expect(await state()).toEqual(before);
    expect(await settled(runId)).toHaveLength(entries);
  });
});

describe('ledgerOf', () => {
  it('gives the rows by seq in pages, with everything the ledger holds of them', async () => {
    const runId = await newRun();
    const importId = newId();
    const rows: Handed[] = [];
    for (let i = 0; i < 5; i += 1) {
      rows.push(await hand(runId, `i:${i}`, { import_id: importId, line: i, row_no: i + 1 }));
    }
    const pages: LedgerRow[][] = [];
    for (;;) {
      const page = await ledgerOf(ws.db, runId, { after: pages.at(-1)?.at(-1), limit: 2 });
      if (page.length === 0) break;
      pages.push(page);
    }
    expect(pages.map((p) => p.length)).toEqual([2, 2, 1]);
    expect(pages.flat().map((r) => r.commandId)).toEqual(rows.map((r) => r.commandId));
    expect(pages[0]?.[1]).toEqual({
      commandId: rows[1]?.commandId,
      seq: expect.any(Number),
      importId,
      line: 1,
      objectNo: 1,
      rowNo: 2,
      pass: 1,
      typeId: DEAL,
      recordId: rows[1]?.recordId,
      sourceObject: 'deals',
      sourceKey: 'i:1',
      state: 'handed',
      action: null,
      version: null,
      undoCommandId: null,
      keptReason: null,
    });
  });
});
