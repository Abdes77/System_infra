// K1, the attack cases of track TIMPDW: a stored import line that carries `version`, the version of
// the record its row was decided on (autobuild/SPEC.md Q40.600 to Q40.602; docs/design/
// part-40-changes.md D10 and section 9, case 10), in the world of world.ts. Tenant A is the
// attacker's, B the target. `records.importStart` never writes a version, so a case stores the
// import and its chunk itself, with the event `importStart` writes, and the job runs through the
// queue as in the worker. The edits between decision and write go through the real request path.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyDraftOps,
  getDraft,
  listVersions,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { recordTablesOf, testJsonColumn } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { RECORDS_IMPORT_JOB } from '../../src/jobs/records-import.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from './api.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

// The world's jobs (invitation mails among them) run with the imports.
process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-k1-import-version-'));
delete process.env.RESEND_API_KEY;

const actor = { userId: null, staffId: null, requestId: 'k1-import-version' };
const app = testApp();
let w: World;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(app);
  await grantTenantFeature(w.a.ids.tenantId, 'records.csv');
  // The world's own outbox of A is worked off once, so a case's run of the jobs is its own.
  await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
}, 240_000);

afterAll(async () => {
  await closeJobsHarness();
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId];
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 30_000);

/** The owner of A calls a procedure on A's host; it must answer 200. */
async function call(path: string, input: unknown): Promise<unknown> {
  const who = { host: w.a.ids.host, cookie: w.a.owner.cookie };
  const res = await callAs(app, who, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
/** A record of the shared type in A, made by the owner; answers its id. */
async function record(name: string): Promise<string> {
  const made = await call('records.create', {
    typeId: w.shared.sharedTypeId,
    values: { [w.shared.nameFieldId]: name },
  });
  return (made as { id: string }).id;
}

interface Stored {
  version: number;
  deleted: boolean;
  data: Record<string, unknown>;
}
/** The record of the shared type as tenant `t` stores it, a deleted one too; null for none. */
async function storedIn(t: Tenant, id: string): Promise<Stored | null> {
  const { records } = await recordTablesOf(t.db, w.shared.sharedTypeId);
  const [row] = await asTableOwner(
    t.ids.tenantId,
    `select version, deleted_at is not null as deleted,
            ${testJsonColumn(w.shared.sharedTypeId)} as data from ${records}
      where tenant_id = $1::uuid and type_id = $2::uuid and id = $3::uuid`,
    [t.ids.tenantId, w.shared.sharedTypeId, id],
  );
  return (row ?? null) as Stored | null;
}

interface Line {
  id: string;
  name: string;
  version?: number;
}
/** Stores an upsert of the shared type in A by `userId` with its event; answers the import's id. */
async function storeImport(lines: Line[], userId = w.a.ids.ownerId): Promise<string> {
  const importId = newId();
  const stored = lines.map(({ id, name, ...version }) => ({
    commandId: newId(),
    cells: [id, name],
    ...version,
  }));
  await commitChange(w.a.db, {
    actor,
    action: 'import.start',
    object: { kind: 'import', id: importId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.imports (tenant_id, id, type_id, mode, header, rows, created_by)
         values ($1::uuid, $2::uuid, $3::uuid, 'upsert', '["id","x_name"]'::jsonb, $4, $5::uuid)`,
        [tx.tenantId, importId, w.shared.sharedTypeId, stored.length, userId],
      );
      await tx.query(
        `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
         values ($1::uuid, $2::uuid, 0, 0, $3::jsonb)`,
        [tx.tenantId, importId, JSON.stringify(stored)],
      );
    },
    audit: () => ({ importId }),
    events: () => [jobEvent(RECORDS_IMPORT_JOB, { importId })],
  });
  return importId;
}

/** Runs A's jobs, in which the import runs once, and answers the import as it ended. */
async function finished(importId: string) {
  const ran = await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
  const outcomes = ran.filter((r) => r.job === RECORDS_IMPORT_JOB).map((r) => r.outcome);
  expect(new Set(outcomes)).toEqual(new Set(['done']));
  const [row] = await asTableOwner(
    w.a.ids.tenantId,
    `select status, created, updated, failed, errors from tenant.imports
      where tenant_id = $1::uuid and id = $2::uuid`,
    [w.a.ids.tenantId, importId],
  );
  return row as Record<string, unknown>;
}
const imported = async (lines: Line[], userId?: string) =>
  finished(await storeImport(lines, userId));

/** An import that wrote nothing and refused its only row with `message`. */
const refused = (message: string) => ({
  status: 'done',
  created: 0,
  updated: 0,
  failed: 1,
  errors: [{ row: 2, field: null, message }],
});

/** Publishes a role of A that reads and creates the shared type but never updates it. */
async function publishReader(): Promise<string> {
  const id = newId();
  const body = {
    name: { en: 'Import reader' },
    grants: {},
    rules: {
      [w.shared.sharedTypeId]: {
        read: { allow: true },
        create: { allow: true },
        update: { allow: false },
      },
    },
  };
  const draft = await getDraft(w.a.db);
  const view = await applyDraftOps(w.a.db, actor, {
    expectedRev: draft?.rev ?? 0,
    ops: [{ op: 'add', object: { id, kind: 'role', key: 'x_import_reader', body } }],
  });
  const versions = await listVersions(w.a.db);
  await publish(w.a.db, actor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
  return id;
}

/** Gives the member of A exactly this role, as seen at once (the role cache is cleared). */
async function memberRole(roleId: string): Promise<void> {
  await setUserRoles(w.a.db, actor, w.a.ids.memberId, [roleId]);
  resetLoaderCaches();
}

describe('TIMPDW attacks: a line with a version', () => {
  it('II-01 the id of a record of another tenant: not_found, nothing created, that tenant unchanged', async () => {
    const target = w.b.ids.recordId;
    const theirs = await storedIn(w.b, target);
    expect(theirs).toMatchObject({ deleted: false });
    const before = await fingerprint(w.b);
    const state = await imported([
      { id: target, name: 'k1v foreign', version: Number(theirs?.version) },
    ]);
    expect(changed(before, await fingerprint(w.b)), 'B changed').toEqual([]);
    expect(leaksOf(state, w.b)).toEqual([]);
    expect(await storedIn(w.a, target)).toBeNull();
    expect(state).toEqual(refused('not_found'));
  }, 60_000);

  it('II-02 an edit between decision and write stays, and the row is refused', async () => {
    const id = await record('k1v decided');
    const importId = await storeImport([{ id, name: 'k1v by the file', version: 1 }]);
    await call('records.update', {
      typeId: w.shared.sharedTypeId,
      id,
      expectedVersion: 1,
      values: { [w.shared.nameFieldId]: 'k1v by the person' },
    });
    const state = await finished(importId);
    expect(await storedIn(w.a, id)).toMatchObject({
      version: 2,
      data: { [w.shared.nameFieldId]: 'k1v by the person' },
    });
    expect(state).toEqual(refused('conflict'));
  }, 60_000);

  it('II-02 a record deleted between decision and write is not created again', async () => {
    const id = await record('k1v to delete');
    const importId = await storeImport([{ id, name: 'k1v again', version: 1 }]);
    await call('records.remove', { typeId: w.shared.sharedTypeId, id, expectedVersion: 1 });
    const before = await storedIn(w.a, id);
    const state = await finished(importId);
    expect(before).toMatchObject({ deleted: true });
    expect(await storedIn(w.a, id)).toEqual(before);
    expect(state).toEqual(refused('not_found'));
  }, 60_000);

  it('IIC-01 an importer who may read but not change the record: the same refusal with a version as without', async () => {
    const id = await record('k1v readable');
    const before = await storedIn(w.a, id);
    await memberRole(await publishReader());
    try {
      const without = await imported([{ id, name: 'k1v no version' }], w.a.ids.memberId);
      const state = await imported([{ id, name: 'k1v version', version: 1 }], w.a.ids.memberId);
      expect(state).toEqual(refused('forbidden'));
      expect(state).toEqual(without);
      expect(await storedIn(w.a, id)).toEqual(before);
    } finally {
      await memberRole(w.shared.roleId);
    }
    // Control: with the right to update, the same line of the same member is written.
    const state = await imported([{ id, name: 'k1v version', version: 1 }], w.a.ids.memberId);
    expect(state).toMatchObject({ status: 'done', updated: 1, failed: 0 });
  }, 60_000);

  it('IIC-02 an importer who is no member any more: the import fails and nothing is written', async () => {
    const id = await record('k1v left');
    const before = await storedIn(w.a, id);
    const importId = await storeImport(
      [{ id, name: 'k1v by nobody', version: 1 }],
      w.a.ids.spareId,
    );
    await call('members.remove', { userId: w.a.ids.spareId });
    expect(await finished(importId)).toMatchObject({
      status: 'failed',
      created: 0,
      updated: 0,
      errors: [{ row: 0, field: null, message: 'no_access' }],
    });
    expect(await storedIn(w.a, id)).toEqual(before);
  }, 60_000);
});
