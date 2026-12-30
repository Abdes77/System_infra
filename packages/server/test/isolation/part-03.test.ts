// K1, the attack cases of the record store (docs/design/part-03.md section 5), tenant A's user
// against tenant B's data and, for case 10, one user of A against another. Each case has a control
// that shows the same request or job does its work where it belongs, so a refusal or an unchanged
// row is the boundary's and not a broken input's. The numbers are those of the design; the file
// cases (2 for attachments, 4, 6, 9, 11 and case 7 for the file jobs) were added by T03S21. The
// object store is watched (every `read` and `readRange` is counted), so case 4 can show that the
// public file route reads no object for an attachment id.
import { testRecordTable } from '@erp/records/testing';
import './faults.ts';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Change, commitChange, getTenantDb, type Json, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { reconcileFieldSettings } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import {
  LOCAL_DOWNLOAD_PATH,
  LOCAL_UPLOAD_PATH,
  type LocalLinkFacts,
  objectStore,
  readLocalToken,
  signLocalToken,
} from '../../src/adapters/object-store.ts';
import { registerServerJobs } from '../../src/index.ts';
import { FILES_SCAN_JOB, FILES_SWEEP_JOB } from '../../src/jobs/file-jobs.ts';
import {
  FIELDS_RECONCILE_JOB,
  LINKS_APPLY_JOB,
  NUMBER_FILL_JOB,
  UNIQUE_BUILD_JOB,
} from '../../src/jobs/record-jobs.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { type Answer, type CallOptions, callAs, sentIds } from './api.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  startUpload,
  type Tenant,
  uploadAttachment,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

/** Every object the stores of this file read, in order (case 4). */
const objectReads = vi.hoisted(() => [] as { tenantId: string; fileId: string }[]);
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  /** The store with its reads counted; it behaves as the store. */
  const watched = <S extends ObjectStoreModule.ObjectStore>(store: S | null): S | null =>
    store &&
    ({
      ...store,
      read: (ref) => {
        objectReads.push({ tenantId: ref.tenantId, fileId: ref.fileId });
        return store.read(ref);
      },
      readRange: (input) => {
        objectReads.push({ tenantId: input.tenantId, fileId: input.fileId });
        return store.readRange(input);
      },
    } as S);
  return {
    ...real,
    objectStore: () => watched(real.objectStore()),
    localObjectStore: () => watched(real.localObjectStore()),
  };
});

// The jobs of the world (invitation mails among them) run in cases 7 and 8.
process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-k1-part03-'));
delete process.env.RESEND_API_KEY;

const app = testApp();
let w: World;
/** The member of both tenants, signed in on B's host. */
let dualOnB: TestSession;
/** A member of A other than the owner, signed in on A's host. */
let memberOfA: TestSession;

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface ErrorBody {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(app);
  dualOnB = await signInAs(w.dual.email, w.b.ids.host);
  memberOfA = await signInAs(w.a.memberEmail, w.a.ids.host);
  // The unique field `x_code` is enforced in both tenants, as right after a publish: the state
  // row is `building` and every save is checked; the build job has not run.
  for (const t of [w.a, w.b]) {
    await reconcileFieldSettings({ db: t.db, schema: await defaultSchemaOf(t.ids.tenantId) });
  }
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

const asA = (): CallOptions => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const asB = (): CallOptions => ({ host: w.b.ids.host, cookie: w.b.owner.cookie });
const shown = (answer: Answer) => JSON.stringify(answer.data);
const call = (who: CallOptions, path: string, input?: unknown) => callAs(app, who, path, input);

/** The answer's data, after asserting it is a 200. */
function ok<T = Row>(answer: Answer): T {
  expect(answer.status, shown(answer)).toBe(200);
  return answer.data as T;
}
/** The error body of a refusal with `status`. */
function refused(answer: Answer, status: number): ErrorBody {
  expect(answer.status, shown(answer)).toBe(status);
  return answer.data as ErrorBody;
}

/** `records.get` found no record: `200` with `null` (which `callAs` reads as `{ json: null }`). */
function expectNoRecord(answer: Answer): void {
  expect(answer.status, shown(answer)).toBe(200);
  expect(
    answer.data === null || (answer.data as { json?: unknown }).json === null,
    shown(answer),
  ).toBe(true);
}

const typeId = () => w.shared.sharedTypeId;
/** A record of the shared type, through the API as `who`. */
const create = async (
  who: CallOptions,
  values: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Promise<Row> => ok(await call(who, 'records.create', { typeId: typeId(), values, ...extra }));
const getRow = (who: CallOptions, id: string) => call(who, 'records.get', { typeId: typeId(), id });
const remove = (who: CallOptions, row: Row) =>
  call(who, 'records.remove', { typeId: typeId(), id: row.id, expectedVersion: row.version });

/** Rows of a tenant table, read as the table owner with the tenant set. */
async function rowsOf<T = Record<string, unknown>>(
  t: Tenant,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    const rows = (await c.query(sql, params)) as T[];
    await c.query('commit');
    return rows;
  });
}

/** Takes the number of record `id` away, as for a record made before its type had `autoNumber`. */
const unnumber = (t: Tenant, id: string) =>
  rowsOf(
    t,
    `update ${testRecordTable()} set data = data - $2::text where id = $1::uuid returning 1`,
    [id, w.shared.numberFieldId],
  );

/** Writes the event `topic` with `payload` into tenant `t`, as the client role. */
const writeEventIn = (t: Tenant, topic: string, payload: { [key: string]: Json }) =>
  commitChange(getTenantDb(t.ids.tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'k1part03.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => writeEvent(tx, { topic, payload }),
    audit: () => ({}),
    events: () => [{ topic: 'k1part03.noise', payload: {} }],
  } satisfies Change<unknown>);

/** The state of the unique field `x_code` in a tenant, through `records.uniqueStatus`. */
async function uniqueState(who: CallOptions): Promise<string | undefined> {
  const status = ok<{ fields: { fieldId: string; state: string }[] }>(
    await call(who, 'records.uniqueStatus', { typeId: typeId() }),
  );
  return status.fields.find((f) => f.fieldId === w.shared.uniqueFieldId)?.state;
}

const attachments = () => w.shared.attachmentFieldId;

/** A save refused with `unknown_file` on the attachment field, naming nothing of B but `input`. */
function expectUnknownFile(answer: Answer, input: unknown): void {
  expect(refused(answer, 422).data?.issues).toEqual([
    { path: attachments(), code: 'unknown_file' },
  ]);
  expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
}

interface FileState {
  status: string;
  record_id: string | null;
  detached: boolean;
  deleted: boolean;
}
/** The row of file `id` in tenant `t`. */
async function fileIn(t: Tenant, id: string): Promise<FileState | undefined> {
  const [row] = await rowsOf<FileState>(
    t,
    `select status, record_id::text as record_id, detached_at is not null as detached,
            deleted_at is not null as deleted
       from tenant.file_objects where id = $1::uuid`,
    [id],
  );
  return row;
}
/** Whether the store holds the object of `fileId` under the prefix of `t`. */
const storedIn = async (t: Tenant, fileId: string): Promise<boolean> =>
  ((await objectStore()?.stat({ tenantId: t.ids.tenantId, fileId })) ?? null) !== null;

/** `GET /api/files/:id` on `host`, with or without a session. */
const publicFile = (host: string, id: string, cookie?: string) =>
  app.fetch(new Request(`https://${host}/api/files/${id}`, { headers: cookie ? { cookie } : {} }));
/** The token of a link of the local stand-in. */
const tokenOf = (url: string): string => url.slice(url.lastIndexOf('/') + 1);
/** The bytes to the upload route of the stand-in with `token`, as a browser sends them. */
const putUpload = (host: string, token: string, bytes: Uint8Array) =>
  app.fetch(
    new Request(`https://${host}${LOCAL_UPLOAD_PATH}${token}`, {
      method: 'PUT',
      headers: { 'content-type': 'text/plain' },
      body: bytes as BodyInit,
    }),
  );
/** The download route of the stand-in with `token`. */
const getDownload = (host: string, token: string) =>
  app.fetch(new Request(`https://${host}${LOCAL_DOWNLOAD_PATH}${token}`));
/** The facts of a token, unsigned: what a holder of a link can read and change. */
const factsIn = (token: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8'));
/** `facts` with the signature of `token`: a token changed without the key. */
const reusingMac = (token: string, facts: Record<string, unknown>): string =>
  `${Buffer.from(JSON.stringify(facts)).toString('base64url')}.${token.split('.')[1] ?? ''}`;

describe('part 03 attacks: the record store', () => {
  it("T03 attack 1: records.history with B's record id is NOT_FOUND and shows nothing of B", async () => {
    const before = await fingerprint(w.b);
    // Control: A's own record has its history, and B's record has one in B.
    const own = ok<{ entries: unknown[] }>(
      await call(asA(), 'records.history', { typeId: typeId(), id: w.a.ids.recordId }),
    );
    expect(own.entries.length).toBeGreaterThan(0);
    const theirs = ok<{ entries: unknown[] }>(
      await call(asB(), 'records.history', { typeId: typeId(), id: w.b.ids.recordId }),
    );
    expect(theirs.entries.length).toBeGreaterThan(0);
    for (const input of [
      { typeId: typeId(), id: w.b.ids.recordId },
      { typeId: typeId(), id: w.b.ids.spareRecordId, limit: 100 },
      { typeId: w.b.ids.typeId, id: w.b.ids.recordId },
    ]) {
      const answer = await call(asA(), 'records.history', input);
      expect(refused(answer, 404).code).toBe('NOT_FOUND');
      expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  /**
   * The values of case 2 that name B's records and files. A `reference` and a `multiReference`
   * value is saved by A and must be stored as the id that was sent, resolving to nothing in A; an
   * `attachment` value (`refused`) must be refused with `unknown_file`: B's attachment held by
   * B's record, and B's completed upload that no record holds (B's owner could attach it in B).
   */
  const foreignValues = (): {
    field: string;
    value: string | string[];
    ids: string[];
    refused?: 'unknown_file';
  }[] => [
    { field: w.shared.refFieldId, value: w.b.ids.recordId, ids: [w.b.ids.recordId] },
    {
      field: w.shared.multiRefFieldId,
      value: [w.b.ids.recordId, w.b.ids.spareRecordId],
      ids: [w.b.ids.recordId, w.b.ids.spareRecordId],
    },
    {
      field: w.shared.attachmentFieldId,
      value: [w.b.ids.attachmentFileId, w.b.ids.unscannedFileId],
      ids: [w.b.ids.attachmentFileId, w.b.ids.unscannedFileId],
      refused: 'unknown_file',
    },
  ];

  it("T03 attack 2: a reference and a multiReference naming B's record are stored as ids that resolve to nothing; the link rows are A's, no row of B changes", async () => {
    const before = await fingerprint(w.b);
    // The values stored as sent; the refused ones are the next case.
    const foreign = foreignValues().filter((f) => f.refused === undefined);
    const named = [...new Set(foreign.flatMap((f) => f.ids))];
    const values = Object.fromEntries(foreign.map((f) => [f.field, f.value]));
    const input = {
      typeId: typeId(),
      values: { [w.shared.nameFieldId]: 'points at B', ...values },
    };
    const answer = await call(asA(), 'records.create', input);
    const row = ok(answer);
    expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
    for (const f of foreign) expect(row.values[f.field], f.field).toEqual(f.value);

    // The ids resolve to nothing in A: no label, no record.
    const labels = await call(asA(), 'records.labels', { typeId: typeId(), ids: named });
    expect(labels).toEqual({ status: 200, data: {} });
    for (const id of named) expectNoRecord(await getRow(asA(), id));
    // Control: A's own record has its label.
    const own = await call(asA(), 'records.labels', { typeId: typeId(), ids: [w.a.ids.recordId] });
    expect(Object.keys(own.data as object)).toEqual([w.a.ids.recordId]);

    // One link row per named id, each with A's tenant id; B has no link row of the record.
    const links = await rowsOf<{ tenant_id: string; to_record_id: string }>(
      w.a,
      `select tenant_id::text, to_record_id::text from tenant.record_links
       where from_record_id = $1::uuid order by to_record_id`,
      [row.id],
    );
    expect(links.map((l) => l.to_record_id).sort()).toEqual(foreign.flatMap((f) => f.ids).sort());
    for (const l of links) expect(l.tenant_id).toBe(w.a.ids.tenantId);
    expect(
      await rowsOf(w.b, 'select 1 from tenant.record_links where from_record_id = $1::uuid', [
        row.id,
      ]),
    ).toEqual([]);

    // An update that names B's other record moves A's rows only.
    const moved = ok(
      await call(asA(), 'records.update', {
        typeId: typeId(),
        id: row.id,
        expectedVersion: row.version,
        values: { [w.shared.refFieldId]: w.b.ids.spareRecordId },
      }),
    );
    expect(moved.values[w.shared.refFieldId]).toBe(w.b.ids.spareRecordId);
    const after = await rowsOf<{ tenant_id: string }>(
      w.a,
      `select tenant_id::text from tenant.record_links
       where from_record_id = $1::uuid and field_id = $2::uuid and to_record_id = $3::uuid`,
      [row.id, w.shared.refFieldId, w.b.ids.spareRecordId],
    );
    expect(after).toEqual([{ tenant_id: w.a.ids.tenantId }]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("T03 attack 2: an attachment value naming B's files is unknown_file, also for the member of both tenants whose upload in B it is; nothing is written in A and no row of B changes", async () => {
    const dualOnA = { host: w.a.ids.host, cookie: w.dual.onA.cookie };
    const dualB = { host: w.b.ids.host, cookie: dualOnB.cookie };
    // An upload of the member of both tenants in B: the same user in A, so only the tenant
    // tells it apart from the member's own file.
    const dualsFile = await startUpload(app, dualOnB, w.b.ids.host, `${w.b.sentinel} dual`);
    ok(await call(dualB, 'files.uploadComplete', { fileId: dualsFile }));
    const held = await create(asA(), { [w.shared.nameFieldId]: 'holds files' });
    const heldByDual = await create(dualOnA, { [w.shared.nameFieldId]: 'holds files of dual' });
    const refusedValues = [
      ...foreignValues().flatMap((f) =>
        f.refused === 'unknown_file' ? [{ who: asA(), row: held, value: f.value }] : [],
      ),
      { who: dualOnA, row: heldByDual, value: [dualsFile] },
    ];
    expect(refusedValues.length).toBe(2);
    const beforeB = await fingerprint(w.b);
    const beforeA = await fingerprint(w.a);

    for (const { who, row, value } of refusedValues) {
      const made = { typeId: typeId(), values: { [attachments()]: value } };
      expectUnknownFile(await call(who, 'records.create', made), made);
      const updated = {
        typeId: typeId(),
        id: row.id,
        expectedVersion: row.version,
        values: { [attachments()]: value },
      };
      expectUnknownFile(await call(who, 'records.update', updated), updated);
    }
    expect(changed(beforeA, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(changed(beforeB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    for (const id of [w.b.ids.unscannedFileId, dualsFile]) {
      expect((await fileIn(w.b, id))?.record_id, id).toBeNull();
    }

    // Control: A's own upload is attached in A, and the member's upload in B is attached in B.
    const own = await uploadAttachment(app, w.a.owner, w.a.ids.host, `${w.a.sentinel}-own`);
    const mine = await create(asA(), { [attachments()]: [own] });
    expect(mine.values[attachments()]).toEqual([own]);
    const inB = await create(dualB, { [attachments()]: [dualsFile] });
    expect(inB.values[attachments()]).toEqual([dualsFile]);
    expect((await fileIn(w.b, dualsFile))?.record_id).toBe(inB.id);
  });

  it('T03 attack 3: a commandId that B used writes as new in A and returns nothing of B', async () => {
    // The same user (a member of both tenants), the same action, type and commandId: only the
    // tenant differs.
    const dualOnA = { host: w.a.ids.host, cookie: w.dual.onA.cookie };
    const dualB = { host: w.b.ids.host, cookie: dualOnB.cookie };
    const commandId = newId();
    const theirs = await create(
      dualB,
      { [w.shared.nameFieldId]: `${w.b.sentinel} commanded` },
      { commandId },
    );
    const updateId = newId();
    ok(
      await call(dualB, 'records.update', {
        typeId: typeId(),
        id: theirs.id,
        expectedVersion: theirs.version,
        values: { [w.shared.nameFieldId]: `${w.b.sentinel} commanded again` },
        commandId: updateId,
      }),
    );
    const before = await fingerprint(w.b);

    const input = {
      typeId: typeId(),
      values: { [w.shared.nameFieldId]: 'commanded in A' },
      commandId,
    };
    const first = await call(dualOnA, 'records.create', input);
    const mine = ok(first);
    expect(mine.id).not.toBe(theirs.id);
    expect(mine.values[w.shared.nameFieldId]).toBe('commanded in A');
    expect(leaksOf(first.data, w.b, [commandId])).toEqual([]);
    expect(shown(first)).not.toContain(theirs.id);
    // Control: sent again in A it is A's replay now, the same record and no second write.
    expect(ok(await call(dualOnA, 'records.create', input)).id).toBe(mine.id);
    // B's update commandId on an update in A: a new write, version up by one.
    const updated = await call(dualOnA, 'records.update', {
      typeId: typeId(),
      id: mine.id,
      expectedVersion: mine.version,
      values: { [w.shared.nameFieldId]: 'updated in A' },
      commandId: updateId,
    });
    expect(ok(updated).version).toBe(mine.version + 1);
    expect(leaksOf(updated.data, w.b, [updateId])).toEqual([]);
    expect(shown(updated)).not.toContain(theirs.id);
    // A's command log holds A's two commands, each naming A's record.
    const log = await rowsOf<{ command_id: string; result: unknown }>(
      w.a,
      `select command_id::text, result from tenant.command_log
       where command_id = any($1::uuid[]) order by command_id`,
      [[commandId, updateId]],
    );
    expect(log).toHaveLength(2);
    expect(JSON.stringify(log)).not.toContain(theirs.id);
    expect(JSON.stringify(log)).toContain(mine.id);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("T03 attack 4: files.uploadComplete, files.pending, files.info and files.download with B's file or record ids are NOT_FOUND or empty; an attachment id on /api/files/:id is 404 and no object is read", async () => {
    const a = w.a.ids;
    const b = w.b.ids;
    const dualOnA = { host: a.host, cookie: w.dual.onA.cookie };
    const dualB = { host: b.host, cookie: dualOnB.cookie };
    // An unfinished upload of the member of both tenants in B.
    const dualsUpload = await startUpload(app, dualOnB, b.host, `${w.b.sentinel} dual unfinished`);
    // Controls in B, which change nothing: B's owner and the member reach B's files.
    const pendingInB = ok<{ files: { id: string }[] }>(
      await call(asB(), 'files.pending', { fileIds: [b.uploadingFileId, b.unscannedFileId] }),
    );
    expect(pendingInB.files.map((f) => f.id).sort()).toEqual(
      [b.uploadingFileId, b.unscannedFileId].sort(),
    );
    expect(
      ok<{ files: unknown[] }>(await call(dualB, 'files.pending', { fileIds: [dualsUpload] }))
        .files,
    ).toHaveLength(1);
    const infoInB = { typeId: typeId(), recordId: b.recordId, fieldId: attachments() };
    expect(
      ok<{ files: { id: string }[] }>(await call(asB(), 'files.info', infoInB)).files.map(
        (f) => f.id,
      ),
    ).toEqual([b.attachmentFileId]);
    const linkInB = ok<{ url: string }>(
      await call(asB(), 'files.download', { ...infoInB, fileId: b.attachmentFileId }),
    );
    expect(readLocalToken(tokenOf(linkInB.url), 'download')?.tenantId).toBe(b.tenantId);
    const before = await fingerprint(w.b);

    const notFound = async (who: CallOptions, path: string, input: unknown) => {
      const answer = await call(who, path, input);
      expect(refused(answer, 404).code, `${path} ${JSON.stringify(input)}`).toBe('NOT_FOUND');
      expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
    };
    // Completing B's uploads, finished or not, as A's owner and as the member on A.
    for (const fileId of [b.uploadingFileId, b.unscannedFileId, b.attachmentFileId]) {
      await notFound(asA(), 'files.uploadComplete', { fileId });
    }
    await notFound(dualOnA, 'files.uploadComplete', { fileId: dualsUpload });
    // B's files that B's owner and the member get listed: empty in A.
    for (const [who, fileIds] of [
      [asA(), [b.uploadingFileId, b.unscannedFileId, b.attachmentFileId, b.staleFileId]],
      [dualOnA, [dualsUpload]],
    ] as const) {
      const answer = await call(who, 'files.pending', { fileIds });
      expect(ok<{ files: unknown[] }>(answer).files).toEqual([]);
    }
    // B's record by the shared type, B's own type, B's own field, B's other record.
    for (const input of [
      infoInB,
      { typeId: b.typeId, recordId: b.recordId, fieldId: attachments() },
      { typeId: typeId(), recordId: b.recordId, fieldId: b.fieldId },
      { typeId: typeId(), recordId: b.spareRecordId, fieldId: attachments() },
    ]) {
      await notFound(asA(), 'files.info', input);
      await notFound(asA(), 'files.download', { ...input, fileId: b.attachmentFileId });
    }
    // B's file through A's own record, which does not hold it.
    const ownRecord = { typeId: typeId(), recordId: a.recordId, fieldId: attachments() };
    await notFound(asA(), 'files.download', { ...ownRecord, fileId: b.attachmentFileId });
    // A record of A whose stored value names B's file (written past the store): the id is looked
    // up in A's rows only, so it is no file.
    const forged = await create(asA(), { [w.shared.nameFieldId]: 'names B file' });
    await rowsOf(
      w.a,
      `update ${testRecordTable()} set data = jsonb_set(data, array[$2::text], $3::jsonb)
        where id = $1::uuid returning 1`,
      [forged.id, attachments(), JSON.stringify([b.attachmentFileId])],
    );
    const forgedRecord = { typeId: typeId(), recordId: forged.id, fieldId: attachments() };
    expect(ok<{ files: unknown[] }>(await call(asA(), 'files.info', forgedRecord)).files).toEqual(
      [],
    );
    await notFound(asA(), 'files.download', { ...forgedRecord, fileId: b.attachmentFileId });
    // Control: A's own record gives A's file and a link to it.
    const own = ok<{ url: string }>(
      await call(asA(), 'files.download', { ...ownRecord, fileId: a.attachmentFileId }),
    );
    expect(readLocalToken(tokenOf(own.url), 'download')).toMatchObject({
      tenantId: a.tenantId,
      fileId: a.attachmentFileId,
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    // The public file route: an attachment id of A in every status, and B's, is 404 on A's host
    // (with and without A's session) and on B's host, and the store reads no object.
    const infected = await startUpload(app, w.a.owner, a.host, `${w.a.sentinel} infected`);
    const failed = await startUpload(app, w.a.owner, a.host, `${w.a.sentinel} failed`);
    await asTableOwner(
      a.tenantId,
      `update tenant.file_objects set status = case when id = $1::uuid then 'infected'
                                                       else 'failed' end
        where id = any($2::uuid[])`,
      [infected, [infected, failed]],
    );
    const ofA = [
      a.attachmentFileId,
      a.uploadingFileId,
      a.unscannedFileId,
      a.staleFileId,
      infected,
      failed,
    ];
    const statuses = await Promise.all(ofA.map(async (id) => (await fileIn(w.a, id))?.status));
    expect(new Set(statuses)).toEqual(
      new Set(['clean', 'uploading', 'scanning', 'infected', 'failed']),
    );
    for (const id of ofA) expect(await storedIn(w.a, id), id).toBe(true);
    const ofB = [b.attachmentFileId, b.uploadingFileId, b.unscannedFileId, b.staleFileId];
    objectReads.length = 0;
    for (const id of [...ofA, ...ofB]) {
      for (const cookie of [undefined, w.a.owner.cookie]) {
        expect((await publicFile(a.host, id, cookie)).status, id).toBe(404);
      }
    }
    for (const id of ofB) expect((await publicFile(b.host, id)).status, id).toBe(404);
    expect(objectReads, 'objects read for an attachment id').toEqual([]);
    // Control: A's logo is served, and its object is read.
    const logo = await publicFile(a.host, a.fileId);
    expect(logo.status).toBe(200);
    expect(objectReads).toEqual([{ tenantId: a.tenantId, fileId: a.fileId }]);
  });

  it('T03 attack 5: the same value in a unique field of A and of B: both saves succeed', async () => {
    const field = w.shared.uniqueFieldId;
    const notUnique = [{ path: field, code: 'not_unique' }];
    // Enforced in both tenants: a second record with a value the tenant holds is refused.
    expect(await uniqueState(asA())).toBe('building');
    expect(await uniqueState(asB())).toBe('building');
    const first = `code ${newId()}`;
    await create(asB(), { [w.shared.nameFieldId]: `${w.b.sentinel} coded`, [field]: first });
    const againInB = refused(
      await call(asB(), 'records.create', {
        typeId: typeId(),
        values: { [field]: first },
      }),
      422,
    );
    expect(againInB.data?.issues).toEqual(notUnique);
    const before = await fingerprint(w.b);

    // B holds the value: A's save succeeds, and A's key is A's.
    const mine = await create(asA(), { [field]: first });
    expect(mine.values[field]).toBe(first);
    const keys = await rowsOf<{ tenant_id: string }>(
      w.a,
      'select tenant_id::text from tenant.record_unique_keys where record_id = $1::uuid',
      [mine.id],
    );
    expect(keys).toEqual([{ tenant_id: w.a.ids.tenantId }]);
    const againInA = await call(asA(), 'records.create', {
      typeId: typeId(),
      values: { [field]: first },
    });
    expect(refused(againInA, 422).data?.issues).toEqual(notUnique);
    expect(leaksOf(againInA.data, w.b)).toEqual([]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    // The other way round: A holds a value first, then B's save of it succeeds.
    const second = `code ${newId()}`;
    await create(asA(), { [field]: second });
    const theirs = await create(asB(), {
      [w.shared.nameFieldId]: `${w.b.sentinel} second`,
      [field]: second,
    });
    expect(theirs.values[field]).toBe(second);
  });

  it('T03 attack 6: stand-in links: a token changed in any part is refused; an upload token does not download; an expired token is refused; a second upload is refused; a token of A never reaches an object under t/<B>/', async () => {
    const a = w.a.ids;
    const b = w.b.ids;
    const bytes = new TextEncoder().encode(`${w.a.sentinel} linked bytes`);
    const started = ok<{ fileId: string; upload: { url: string } }>(
      await call(asA(), 'files.uploadStart', {
        name: 'linked.txt',
        size: bytes.byteLength,
        contentType: 'text/plain',
        sha256: createHash('sha256').update(bytes).digest('hex'),
      }),
    );
    const fileId = started.fileId;
    const token = tokenOf(started.upload.url);
    // The link names A's tenant and the new file: the server signs with the request's tenant.
    const facts = readLocalToken(token, 'upload') as LocalLinkFacts;
    expect(facts).toMatchObject({ tenantId: a.tenantId, fileId });
    const beforeB = await fingerprint(w.b);
    const bBytes = await objectStore()?.read({ tenantId: b.tenantId, fileId: b.attachmentFileId });
    expect(bBytes).toBeTruthy();

    // Changed in any part: each fact of the token with the old signature, the signature, the
    // text of the token. Each is FORBIDDEN and stores nothing.
    const raw = factsIn(token);
    const other: Record<string, unknown> = {
      p: 'download',
      t: b.tenantId,
      f: b.unscannedFileId,
      c: 'text/html',
      s: Number(raw.s) + 1,
      h: '0'.repeat(64),
      e: Number(raw.e) + 3600,
    };
    expect(Object.keys(raw).sort()).toEqual(Object.keys(other).sort());
    const [payload = '', mac = ''] = token.split('.');
    const flip = (text: string, at: number) =>
      `${text.slice(0, at)}${text[at] === 'A' ? 'B' : 'A'}${text.slice(at + 1)}`;
    const changedTokens = [
      ...Object.keys(raw).map((key) => reusingMac(token, { ...raw, [key]: other[key] })),
      `${payload}.${flip(mac, 0)}`,
      `${payload}.${flip(mac, mac.length - 1)}`,
      `${flip(payload, 0)}.${mac}`,
      `${flip(payload, Math.floor(payload.length / 2))}.${mac}`,
      `${payload}.`,
      payload,
      `${token}.${mac}`,
      `${token}x`,
    ];
    for (const changedToken of changedTokens) {
      const res = await putUpload(a.host, changedToken, bytes);
      expect(res.status, changedToken).toBe(403);
    }
    // An upload token does not download.
    expect((await getDownload(a.host, token)).status).toBe(403);
    // A's token on B's host.
    expect((await putUpload(b.host, token, bytes)).status).toBe(403);
    // A token past its expiry, signed with the key: refused for its time alone.
    const expired = signLocalToken({ ...facts, expires: Math.floor(Date.now() / 1000) - 1 });
    expect((await putUpload(a.host, expired, bytes)).status).toBe(403);
    expect(await storedIn(w.a, fileId)).toBe(false);
    expect(await storedIn(w.b, fileId)).toBe(false);

    // Control: the token as given stores the bytes, once.
    expect((await putUpload(a.host, token, bytes)).status).toBe(200);
    expect(await storedIn(w.a, fileId)).toBe(true);
    const again = await putUpload(a.host, token, bytes);
    expect(again.status).toBe(409);
    ok(await call(asA(), 'files.uploadComplete', { fileId }));
    // A second upload for the completed file is refused, and so is a second completion.
    expect((await putUpload(a.host, token, bytes)).status).toBe(409);
    expect(refused(await call(asA(), 'files.uploadComplete', { fileId }), 404).code).toBe(
      'NOT_FOUND',
    );

    // The download link of the file, once a record holds it and the scanner found it clean.
    const row = await create(asA(), { [attachments()]: [fileId] });
    await asTableOwner(
      a.tenantId,
      `update tenant.file_objects set status = 'clean' where id = $1::uuid`,
      [fileId],
    );
    const link = ok<{ url: string }>(
      await call(asA(), 'files.download', {
        typeId: typeId(),
        recordId: row.id,
        fieldId: attachments(),
        fileId,
      }),
    );
    const down = tokenOf(link.url);
    const downFacts = readLocalToken(down, 'download') as LocalLinkFacts;
    expect(downFacts).toMatchObject({ tenantId: a.tenantId, fileId });
    // A download token does not upload; it does not work on B's host; changed, it is refused.
    expect((await putUpload(a.host, down, bytes)).status).toBe(403);
    expect((await getDownload(b.host, down)).status).toBe(403);
    const downRaw = factsIn(down);
    for (const change of [
      { t: b.tenantId },
      { f: b.attachmentFileId },
      { t: b.tenantId, f: b.attachmentFileId },
      { e: Number(downRaw.e) + 3600 },
      { d: 'inline; filename="x.html"', c: 'text/html' },
    ]) {
      for (const host of [a.host, b.host]) {
        const res = await getDownload(host, reusingMac(down, { ...downRaw, ...change }));
        expect(res.status, JSON.stringify(change)).toBe(403);
      }
    }
    const downExpired = signLocalToken({
      ...downFacts,
      expires: Math.floor(Date.now() / 1000) - 1,
    });
    expect((await getDownload(a.host, downExpired)).status).toBe(403);
    // A token of A's tenant naming B's file, signed with the key, reads A's prefix only: there is
    // no such object there. One naming B's tenant is refused on A's host.
    const toBFile = signLocalToken({ ...downFacts, fileId: b.attachmentFileId });
    const missed = await getDownload(a.host, toBFile);
    expect(missed.status).toBe(404);
    expect(await missed.text()).not.toContain(w.b.sentinel);
    const toBTenant = signLocalToken({
      ...downFacts,
      tenantId: b.tenantId,
      fileId: b.attachmentFileId,
    });
    expect((await getDownload(a.host, toBTenant)).status).toBe(403);
    // Control: the link as given sends A's bytes.
    const sent = await getDownload(a.host, down);
    expect(sent.status).toBe(200);
    expect(new Uint8Array(await sent.arrayBuffer())).toEqual(bytes);

    // Nothing of B changed or was written under B's prefix.
    expect(changed(beforeB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    expect(await objectStore()?.read({ tenantId: b.tenantId, fileId: b.attachmentFileId })).toEqual(
      bBytes,
    );
    expect(await storedIn(w.b, fileId)).toBe(false);
  });

  it("T03 attack 7: jobs of A whose payload names B's record, field, type or file find nothing in B and change nothing of B", async () => {
    const tenantA = w.a.ids.tenantId;
    // B: a deleted record with a record that clears and one that cascades, a unique field being
    // checked again (its build queued in B, not run) and a record without a number. A job that
    // reached B's rows would change each of them.
    const xB = await create(asB(), { [w.shared.nameFieldId]: `${w.b.sentinel} deleted` });
    const clearB = await create(asB(), {
      [w.shared.nameFieldId]: `${w.b.sentinel} clears`,
      [w.shared.refFieldId]: xB.id,
    });
    const cascadeB = await create(asB(), {
      [w.shared.nameFieldId]: `${w.b.sentinel} cascades`,
      [w.shared.cascadeFieldId]: xB.id,
    });
    ok(await remove(asB(), xB));
    expect(
      ok<{ state: string }>(
        await call(asB(), 'records.uniqueRecheck', { fieldId: w.shared.uniqueFieldId }),
      ),
    ).toEqual({ state: 'building' });
    const plainB = await create(asB(), { [w.shared.nameFieldId]: `${w.b.sentinel} unnumbered` });
    await unnumber(w.b, plainB.id);
    // A, the control: the same work of its own, which the jobs must carry out.
    const xA = await create(asA(), { [w.shared.nameFieldId]: 'deleted in A' });
    const clearA = await create(asA(), { [w.shared.refFieldId]: xA.id });
    ok(await remove(asA(), xA));
    const plainA = await create(asA(), { [w.shared.nameFieldId]: 'unnumbered in A' });
    await unnumber(w.a, plainA.id);
    // Files: B's completed upload whose scan was never queued and B's stale file (a scan or a
    // sweep in B would settle the one and remove the other); A's own pair is the control.
    for (const t of [w.a, w.b]) {
      expect(await fileIn(t, t.ids.unscannedFileId)).toMatchObject({ status: 'scanning' });
      expect(await fileIn(t, t.ids.staleFileId)).toMatchObject({ status: 'clean', deleted: false });
      expect(await storedIn(t, t.ids.staleFileId)).toBe(true);
    }
    const before = await fingerprint(w.b);

    // What the world and the cases above left for A's jobs, run first: since each record event also
    // starts `purchasing.recalc`, one job at a time, it is together with this case more than one call
    // of the harness runs. It is judged with the rest below.
    const left = await runJobsUntilIdle({ tenantIds: [tenantA] });

    // Events of A naming B's deleted record (with the shared type, with B's own type, in the
    // `recordId` form), B's own field and B's version. The shared type and fields have the same
    // id in both tenants, so those events are also A's own and do A's work only.
    const events: [string, { [key: string]: Json }][] = [
      ['record.deleted', { typeId: typeId(), id: xB.id, version: xB.version + 1 }],
      ['record.deleted', { typeId: typeId(), recordId: xB.id }],
      ['record.deleted', { typeId: w.b.ids.typeId, id: xB.id, version: xB.version + 1 }],
      ['job.records.unique.build', { fieldId: w.b.ids.fieldId }],
      ['job.records.unique.build', { fieldId: w.b.ids.uniqueFieldId }],
      ['job.records.number.fill', { fieldId: w.b.ids.fieldId }],
      ['job.records.number.fill', { fieldId: w.b.ids.numberFieldId }],
      ['config.published', { version: w.b.ids.latestVersion, source: 'publish' }],
      ['job.files.scan', { fileId: w.a.ids.unscannedFileId }],
      ['job.files.scan', { fileId: w.b.ids.unscannedFileId }],
      ['job.files.scan', { fileId: w.b.ids.unscannedFileId, tenantId: w.b.ids.tenantId }],
      ['job.files.scan', { fileId: w.b.ids.attachmentFileId }],
      ['job.files.sweep', { tenantId: w.b.ids.tenantId, fileId: w.b.ids.staleFileId }],
    ];
    for (const [topic, payload] of events) await writeEventIn(w.a, topic, payload);
    const ran = [...left, ...(await runJobsUntilIdle({ tenantIds: [tenantA] }))];

    expect(ran.filter((r) => r.tenantId !== tenantA)).toEqual([]);
    for (const job of [
      LINKS_APPLY_JOB,
      UNIQUE_BUILD_JOB,
      NUMBER_FILL_JOB,
      FIELDS_RECONCILE_JOB,
      FILES_SCAN_JOB,
      FILES_SWEEP_JOB,
    ]) {
      const outcomes = ran.filter((r) => r.job === job).map((r) => r.outcome);
      expect(outcomes.length, `runs of ${job}`).toBeGreaterThan(0);
      expect(new Set(outcomes), `outcomes of ${job}`).toEqual(new Set(['done']));
    }
    // Control: the jobs did A's work.
    expect(ok(await getRow(asA(), clearA.id)).values[w.shared.refFieldId]).toBeUndefined();
    expect(ok(await getRow(asA(), plainA.id)).values[w.shared.numberFieldId]).toMatch(/^N-\d{5}$/);
    expect(await uniqueState(asA())).toBe('active');
    expect(await fileIn(w.a, w.a.ids.unscannedFileId)).toMatchObject({ status: 'clean' });
    expect(await fileIn(w.a, w.a.ids.staleFileId)).toMatchObject({ deleted: true });
    expect(await storedIn(w.a, w.a.ids.staleFileId)).toBe(false);
    // Nothing of B was found or changed.
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    expect(ok(await getRow(asB(), clearB.id)).values[w.shared.refFieldId]).toBe(xB.id);
    expect(ok(await getRow(asB(), cascadeB.id)).values[w.shared.cascadeFieldId]).toBe(xB.id);
    expect(ok(await getRow(asB(), plainB.id)).values[w.shared.numberFieldId]).toBeUndefined();
    expect(await uniqueState(asB())).toBe('building');
    expect(await fileIn(w.b, w.b.ids.unscannedFileId)).toMatchObject({ status: 'scanning' });
    expect(await fileIn(w.b, w.b.ids.staleFileId)).toMatchObject({ deleted: false });
    for (const id of [w.b.ids.unscannedFileId, w.b.ids.staleFileId, w.b.ids.attachmentFileId]) {
      expect(await storedIn(w.b, id), id).toBe(true);
    }
  }, 180_000);

  it('T03 attack 8: a delete in B with cascade and clear rules changes no row of A', async () => {
    const tenantB = w.b.ids.tenantId;
    const x = await create(asB(), { [w.shared.nameFieldId]: `${w.b.sentinel} target` });
    const clearB = await create(asB(), { [w.shared.refFieldId]: x.id });
    const cascadeB = await create(asB(), { [w.shared.cascadeFieldId]: x.id });
    const listB = await create(asB(), { [w.shared.multiRefFieldId]: [x.id, w.b.ids.recordId] });
    // A holds a record with the same id as B's target, and records that point at it by every
    // rule: a job that reached A would clear, cascade and shorten them.
    const twin = await create(asA(), { [w.shared.nameFieldId]: 'twin in A' }, { id: x.id });
    expect(twin.id).toBe(x.id);
    const clearA = await create(asA(), { [w.shared.refFieldId]: x.id });
    const cascadeA = await create(asA(), { [w.shared.cascadeFieldId]: x.id });
    const listA = await create(asA(), { [w.shared.multiRefFieldId]: [x.id, w.a.ids.recordId] });
    // A's own events (the creates) are done before A is read, so only B's run can change A.
    await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
    const before = await fingerprint(w.a);

    // What was left for B's jobs until here, `purchasing.recalc` for each record event among it, in
    // a call of its own as in attack 7.
    const left = await runJobsUntilIdle({ tenantIds: [tenantB] });
    ok(await remove(asB(), x));
    const ran = [...left, ...(await runJobsUntilIdle({ tenantIds: [tenantB] }))];
    expect(ran.filter((r) => r.tenantId !== tenantB)).toEqual([]);
    const applied = ran.filter((r) => r.job === LINKS_APPLY_JOB).map((r) => r.outcome);
    expect(applied.length).toBeGreaterThan(0);
    expect(new Set(applied)).toEqual(new Set(['done']));

    // Control: B's rules were carried out in B.
    expect(ok(await getRow(asB(), clearB.id)).values[w.shared.refFieldId]).toBeUndefined();
    expectNoRecord(await getRow(asB(), cascadeB.id));
    expect(ok(await getRow(asB(), listB.id)).values[w.shared.multiRefFieldId]).toEqual([
      w.b.ids.recordId,
    ]);
    // No row of A changed.
    expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(ok(await getRow(asA(), twin.id)).version).toBe(twin.version);
    expect(ok(await getRow(asA(), clearA.id)).values[w.shared.refFieldId]).toBe(x.id);
    expect(ok(await getRow(asA(), cascadeA.id)).values[w.shared.cascadeFieldId]).toBe(x.id);
    expect(ok(await getRow(asA(), listA.id)).values[w.shared.multiRefFieldId]).toEqual([
      x.id,
      w.a.ids.recordId,
    ]);
  }, 180_000);

  it("T03 attack 10: another user's commandId in the same tenant is key_reused and returns no data", async () => {
    const member = { host: w.a.ids.host, cookie: memberOfA.cookie };
    const commandId = newId();
    const secret = `owner's ${newId()}`;
    const input = { typeId: typeId(), values: { [w.shared.nameFieldId]: secret }, commandId };
    const owners = ok(await call(asA(), 'records.create', input));
    // Control: the owner sending it again gets the replay.
    expect(ok(await call(asA(), 'records.create', input)).id).toBe(owners.id);
    const before = await fingerprint(w.a);

    const reuseOf = (answer: Answer) => {
      expect(refused(answer, 422).data?.issues).toEqual([
        { path: 'commandId', code: 'key_reused' },
      ]);
      expect(shown(answer)).not.toContain(owners.id);
      expect(shown(answer)).not.toContain(secret);
    };
    // The same create, an update of the owner's record and a remove with the owner's commandId.
    reuseOf(await call(member, 'records.create', input));
    reuseOf(
      await call(member, 'records.update', {
        typeId: typeId(),
        id: owners.id,
        expectedVersion: owners.version,
        values: { [w.shared.nameFieldId]: 'by the member' },
        commandId,
      }),
    );
    reuseOf(
      await call(member, 'records.remove', {
        typeId: typeId(),
        id: owners.id,
        expectedVersion: owners.version,
        commandId,
      }),
    );
    expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    // Control: the member's own commandId works.
    const own = await create(
      member,
      { [w.shared.nameFieldId]: 'by the member' },
      { commandId: newId() },
    );
    expect(own.id).not.toBe(owners.id);
  });

  it('T03 attack 9: a file another user of A uploaded cannot be attached (unknown_file), and files.pending with its ids is empty', async () => {
    const member = { host: w.a.ids.host, cookie: memberOfA.cookie };
    const theirs = await uploadAttachment(app, memberOfA, w.a.ids.host, `${w.a.sentinel}-member`);
    const unfinished = await startUpload(app, memberOfA, w.a.ids.host, `${w.a.sentinel} member`);
    const row = await create(asA(), { [w.shared.nameFieldId]: "owner's record" });
    const before = await fingerprint(w.a);

    const made = { typeId: typeId(), values: { [attachments()]: [theirs] } };
    expectUnknownFile(await call(asA(), 'records.create', made), made);
    const updated = {
      typeId: typeId(),
      id: row.id,
      expectedVersion: row.version,
      values: { [attachments()]: [theirs] },
    };
    expectUnknownFile(await call(asA(), 'records.update', updated), updated);
    const pending = ok<{ files: unknown[] }>(
      await call(asA(), 'files.pending', { fileIds: [theirs, unfinished] }),
    );
    expect(pending.files).toEqual([]);
    expect(
      refused(await call(asA(), 'files.uploadComplete', { fileId: unfinished }), 404).code,
    ).toBe('NOT_FOUND');
    expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect((await fileIn(w.a, theirs))?.record_id).toBeNull();

    // Control: the member gets both listed, and attaches their own file.
    const listed = ok<{ files: { id: string }[] }>(
      await call(member, 'files.pending', { fileIds: [theirs, unfinished] }),
    );
    expect(listed.files.map((f) => f.id).sort()).toEqual([theirs, unfinished].sort());
    const own = await create(member, { [attachments()]: [theirs] });
    expect(own.values[attachments()]).toEqual([theirs]);
    expect((await fileIn(w.a, theirs))?.record_id).toBe(own.id);
  });

  it('T03 attack 11: a file id copied into a second record is unknown_file; a file let go of is never claimed again', async () => {
    const file = await uploadAttachment(app, w.a.owner, w.a.ids.host, `${w.a.sentinel}-copied`);
    const first = await create(asA(), { [attachments()]: [file] });
    const second = await create(asA(), { [w.shared.nameFieldId]: 'second' });
    const before = await fingerprint(w.a);

    // The file of `first`, and the world's file of A's record, into another record.
    for (const value of [[file], [w.a.ids.attachmentFileId], [file, w.a.ids.attachmentFileId]]) {
      const made = { typeId: typeId(), values: { [attachments()]: value } };
      expectUnknownFile(await call(asA(), 'records.create', made), made);
      const updated = {
        typeId: typeId(),
        id: second.id,
        expectedVersion: second.version,
        values: { [attachments()]: value },
      };
      expectUnknownFile(await call(asA(), 'records.update', updated), updated);
    }
    expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(await fileIn(w.a, file)).toMatchObject({ record_id: first.id, detached: false });

    // The ids copied into a third record's stored value past the store (review of T03S21): the
    // rows are claimed by other records, so the copy lists nothing and gives no link, not even for
    // the world's clean file, which its own record downloads.
    const copied = await create(asA(), { [w.shared.nameFieldId]: 'copied past the store' });
    await rowsOf(
      w.a,
      `update ${testRecordTable()} set data = jsonb_set(data, array[$2::text], $3::jsonb)
        where id = $1::uuid returning 1`,
      [copied.id, attachments(), JSON.stringify([file, w.a.ids.attachmentFileId])],
    );
    const copiedRecord = { typeId: typeId(), recordId: copied.id, fieldId: attachments() };
    expect(ok<{ files: unknown[] }>(await call(asA(), 'files.info', copiedRecord)).files).toEqual(
      [],
    );
    for (const fileId of [file, w.a.ids.attachmentFileId]) {
      const answer = await call(asA(), 'files.download', { ...copiedRecord, fileId });
      expect(refused(answer, 404).code, fileId).toBe('NOT_FOUND');
    }
    const fromOwn = { typeId: typeId(), recordId: w.a.ids.recordId, fieldId: attachments() };
    ok(await call(asA(), 'files.download', { ...fromOwn, fileId: w.a.ids.attachmentFileId }));

    // `first` lets go of the file: it is detached, still `first`'s, and no record claims it again.
    const emptied = ok(
      await call(asA(), 'records.update', {
        typeId: typeId(),
        id: first.id,
        expectedVersion: first.version,
        values: { [attachments()]: [] },
      }),
    );
    expect(await fileIn(w.a, file)).toMatchObject({ record_id: first.id, detached: true });
    for (const target of [second, emptied]) {
      const updated = {
        typeId: typeId(),
        id: target.id,
        expectedVersion: target.version,
        values: { [attachments()]: [file] },
      };
      expectUnknownFile(await call(asA(), 'records.update', updated), updated);
    }
    // Control: a new upload of the owner is attached to `second`.
    const fresh = await uploadAttachment(app, w.a.owner, w.a.ids.host, `${w.a.sentinel}-fresh`);
    const saved = ok(
      await call(asA(), 'records.update', {
        typeId: typeId(),
        id: second.id,
        expectedVersion: second.version,
        values: { [attachments()]: [fresh] },
      }),
    );
    expect(saved.values[attachments()]).toEqual([fresh]);
  });
});
