// The seams between the file steps of track T03 (T03S14 to T03S20) and the record store, found
// when step T03S21 read them as one diff, over the API with the local object store and the jobs:
// - a record deleted by a `cascade` rule, through the job `records.links.apply`, lets go of its
//   files (they are detached and left to the sweep); a record a `clear` rule empties keeps them;
// - `files.info` and `files.download` of a type the caller may not read at all are `NOT_FOUND`,
//   like an unreadable record (permissions.md §5.4), not the `FORBIDDEN` of `records.get`.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { LINKS_APPLY_JOB } from '../../src/jobs/record-jobs.ts';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { useLocalStore } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const FILES = newId();
/** `reference` to a deal, `onDelete: 'cascade'`. */
const PARENT = newId();
/** `reference` to a deal with the default rule `clear`. */
const LINK = newId();
/** A role with no rule on deals: the type is not readable at all. */
const BLIND_ROLE = newId();

const extra: ConfigObject[] = [
  {
    id: FILES,
    kind: 'field',
    key: 'x_seam_files',
    rev: 1,
    body: { typeId: DEAL, type: 'attachment', name: { en: 'Files' }, order: 200 },
  },
  {
    id: PARENT,
    kind: 'field',
    key: 'x_seam_parent',
    rev: 1,
    body: {
      typeId: DEAL,
      type: 'reference',
      name: { en: 'Parent' },
      order: 201,
      targetTypeId: DEAL,
      onDelete: 'cascade',
    },
  },
  {
    id: LINK,
    kind: 'field',
    key: 'x_seam_link',
    rev: 1,
    body: { typeId: DEAL, type: 'reference', name: { en: 'Link' }, order: 202, targetTypeId: DEAL },
  },
  {
    id: BLIND_ROLE,
    kind: 'role',
    key: 'x_seam_blind',
    rev: 1,
    body: { name: { en: 'Blind' }, grants: {}, rules: {} },
  },
] as ConfigObject[];

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface FileState {
  record_id: string | null;
  field_id: string | null;
  detached: boolean;
}

const app = testApp();
let ws: Workspace;
let admin: Member;
let blind: Member;
let objectsDir: string;
const seedActor = { userId: null, staffId: null, requestId: 'files-seams-seed' };

/** Runs `sql` in the workspace's tenant as the owner of the tables. */
const inTenant = <T>(sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

const call = <T>(m: Member, path: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));

/** A clean attachment of `m`, held by no record, written as the scanner leaves one. */
async function fileOf(m: Member): Promise<string> {
  const id = newId();
  await inTenant(
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, 'attachment', 'seam.txt',
             'text/plain', 12, 'clean', $2::uuid)`,
    [id, m.userId],
  );
  return id;
}

const stateOf = async (id: string): Promise<FileState | undefined> =>
  (
    await inTenant<FileState>(
      `select record_id::text as record_id, field_id::text as field_id,
              detached_at is not null as detached
         from tenant.file_objects where id = $1::uuid`,
      [id],
    )
  )[0];

async function deal(values: Record<string, unknown>): Promise<Row> {
  const res = await call<Row>(admin, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: `Seam ${newId().slice(-6)}`, [STAGE]: 'lead', ...values },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

beforeAll(async () => {
  objectsDir = useLocalStore();
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace('standard', extra);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'files.attachments',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"files.attachments": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"files.attachments": true}'::jsonb`,
      [ws.tenantId],
    );
  });
  admin = ws.members.admin;
  blind = ws.mover;
  await setUserRoles(ws.db, seedActor, blind.userId, [BLIND_ROLE]);
  vi.unstubAllEnvs();
}, 120_000);
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await conn.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 30_000);
beforeEach(() => {
  useLocalStore();
  vi.stubEnv('FILES_DIR', objectsDir);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the file seams of track T03', () => {
  it('a record the job records.links.apply deletes by a cascade rule lets go of its files; a record it clears keeps them', async () => {
    const [ofChild, ofGrandchild, ofCleared] = [
      await fileOf(admin),
      await fileOf(admin),
      await fileOf(admin),
    ];
    const parent = await deal({});
    const child = await deal({ [PARENT]: parent.id, [FILES]: [ofChild] });
    const grandchild = await deal({ [PARENT]: child.id, [FILES]: [ofGrandchild] });
    const cleared = await deal({ [LINK]: parent.id, [FILES]: [ofCleared] });
    for (const [file, row] of [
      [ofChild, child],
      [ofGrandchild, grandchild],
      [ofCleared, cleared],
    ] as const) {
      expect(await stateOf(file)).toEqual({ record_id: row.id, field_id: FILES, detached: false });
    }

    const removed = await call(admin, 'records.remove', {
      typeId: DEAL,
      id: parent.id,
      expectedVersion: parent.version,
    });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    const applied = ran.filter((r) => r.job === LINKS_APPLY_JOB).map((r) => r.outcome);
    // One run for the parent, then one for each record its cascade deleted.
    expect(applied).toEqual(['done', 'done', 'done']);

    // The cascade deleted the child and its child; each let go of its file, which stays its own.
    for (const id of [child.id, grandchild.id]) {
      const got = await call(admin, 'records.get', { typeId: DEAL, id });
      expect(got.status).toBe(200);
      expect(got.data === null || (got.data as { json?: unknown }).json === null).toBe(true);
    }
    expect(await stateOf(ofChild)).toEqual({
      record_id: child.id,
      field_id: FILES,
      detached: true,
    });
    expect(await stateOf(ofGrandchild)).toEqual({
      record_id: grandchild.id,
      field_id: FILES,
      detached: true,
    });
    // The cleared record lost its link only: its file is still held and listed.
    const kept = await call<Row>(admin, 'records.get', { typeId: DEAL, id: cleared.id });
    expect(kept.data.values[LINK]).toBeUndefined();
    expect(kept.data.values[FILES]).toEqual([ofCleared]);
    expect(await stateOf(ofCleared)).toEqual({
      record_id: cleared.id,
      field_id: FILES,
      detached: false,
    });
    const listed = await call<{ files: { id: string }[] }>(admin, 'files.info', {
      typeId: DEAL,
      recordId: cleared.id,
      fieldId: FILES,
    });
    expect(listed.data.files.map((f) => f.id)).toEqual([ofCleared]);
    // A file let go of can no longer be read through the deleted record.
    const gone = await call<{ code?: string }>(admin, 'files.info', {
      typeId: DEAL,
      recordId: child.id,
      fieldId: FILES,
    });
    expect([gone.status, gone.data.code]).toEqual([404, 'NOT_FOUND']);
  }, 120_000);

  it('files.info and files.download of a type the caller may not read at all are NOT_FOUND, as records.get is FORBIDDEN', async () => {
    const file = await fileOf(admin);
    const held = await deal({ [FILES]: [file] });
    // Control: the admin reads and downloads it.
    const own = await call<{ url: string }>(admin, 'files.download', {
      typeId: DEAL,
      recordId: held.id,
      fieldId: FILES,
      fileId: file,
    });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    // The store itself refuses the type to the blind member.
    const get = await call<{ code?: string }>(blind, 'records.get', { typeId: DEAL, id: held.id });
    expect([get.status, get.data.code]).toEqual([403, 'FORBIDDEN']);
    for (const [path, input] of [
      ['files.info', { typeId: DEAL, recordId: held.id, fieldId: FILES }],
      ['files.download', { typeId: DEAL, recordId: held.id, fieldId: FILES, fileId: file }],
    ] as const) {
      const res = await call<{ code?: string }>(blind, path, input);
      expect([res.status, res.data.code], path).toEqual([404, 'NOT_FOUND']);
      expect(JSON.stringify(res.data)).not.toContain(file);
    }
  });
});
