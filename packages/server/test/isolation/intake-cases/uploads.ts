// Cases 1 and 10 of docs/design/part-40-core.md section 6 (decision C15) at the files of an
// import: only the maker of the project puts files into it, what arrives is what was announced, and
// a source file is never an attachment: no procedure of the attachments finds it, no record holds
// it, no byte of it comes back out.
//
// The files of case 10 belong to the very person who calls, in the status in which an attachment
// is taken; an attachment of the same person beside it is taken. So only the kind tells them apart.
import { newId } from '@erp/db/id';
import { recordTablesOf, testJsonColumn } from '@erp/records/testing';
import { expect, it } from 'vitest';
import type { TestSession } from '../../../src/testing.ts';
import { bytesOf, sha256Hex } from '../../files/support.ts';
import type { Answer } from '../api.ts';
import { changed, uploadAttachment } from '../world.ts';
import {
  type At,
  addProject,
  call,
  colleagues,
  expectAsUnknown,
  type IntakeWorld,
  okOf,
  resetIntake,
  rowsOf,
  sqlOf,
  storeOf,
  TEST_MS,
} from './support.ts';

const announce = (name: string, bytes: Uint8Array) => ({
  name,
  size: bytes.byteLength,
  sha256: sha256Hex(bytes),
});

interface Started {
  sourceId: string;
  upload: { url: string; method: string; headers: Record<string, string> };
}

/** The owner announces `bytes` for the world's project, their size as given; nothing is sent yet. */
async function started(
  s: IntakeWorld,
  bytes: Uint8Array,
  size = bytes.byteLength,
): Promise<Started & { fileId: string }> {
  const { ids } = s.w.a;
  const data = okOf<Started>(
    await call(s, s.owner, 'intake.files.start', {
      projectId: ids.intakeProjectId,
      ...announce('people.csv', bytes),
      size,
    }),
    'intake.files.start by the owner',
  );
  const [row] = await sqlOf(
    ids.tenantId,
    'select file_id::text as file_id from tenant.intake_sources where id = $1::uuid',
    [data.sourceId],
  );
  return { ...data, fileId: String(row?.file_id) };
}

async function put(s: IntakeWorld, { upload }: Started, bytes: Uint8Array): Promise<void> {
  const answer = await s.app.fetch(
    new Request(new URL(upload.url, `https://${s.w.a.ids.host}`), {
      method: upload.method,
      headers: upload.headers,
      body: bytes as BodyInit,
    }),
  );
  expect(answer.status, 'the upload link').toBe(200);
}

const complete = (s: IntakeWorld, who: TestSession, sourceId: string): Promise<Answer> =>
  call(s, who, 'intake.files.complete', { projectId: s.w.a.ids.intakeProjectId, sourceId });

/** A source of the owner, uploaded through the procedures of the import. */
async function uploaded(s: IntakeWorld, text = 'Id,Name\n7,Someone\n') {
  const source = await started(s, bytesOf(text));
  await put(s, source, bytesOf(text));
  okOf(await complete(s, s.owner, source.sourceId), 'intake.files.complete by the owner');
  expect(await sourceState(s, source.sourceId)).toBe('uploaded');
  expect(await fileRow(s, source.fileId)).toMatchObject({
    kind: 'intake_source',
    status: 'scanning',
    uploaded_by: s.w.a.ids.ownerId,
    record_id: null,
  });
  return source;
}

const sourceState = async (s: IntakeWorld, id: string) =>
  (
    await sqlOf(s.w.a.ids.tenantId, 'select state from tenant.intake_sources where id = $1::uuid', [
      id,
    ])
  )[0]?.state;
const fileRow = async (s: IntakeWorld, id: string) =>
  (
    await sqlOf(
      s.w.a.ids.tenantId,
      `select kind, status, uploaded_by::text as uploaded_by, record_id::text as record_id
         from tenant.file_objects where id = $1::uuid`,
      [id],
    )
  )[0];

const refusedWith = (answer: Answer, code: string, what: string) => {
  expect(answer, `${what}: ${JSON.stringify(answer.data)}`).toMatchObject({
    status: 422,
    data: { code: 'VALIDATION' },
  });
  const { data } = answer.data as { data?: { issues?: { code: string }[] } };
  expect(
    data?.issues?.map((i) => i.code),
    what,
  ).toEqual([code]);
};

export function cases(at: At): void {
  it(
    "TIMPS1 case 1: files.start by a colleague puts no file into the owner's project",
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      await started(s, bytesOf('Id\n1\n'));
      const before = await rowsOf(s.w.a);
      const file = announce('theirs.csv', bytesOf('Id\n2\n'));
      for (const [who, session] of colleagues(s)) {
        await expectAsUnknown(
          s,
          session,
          'intake.files.start',
          { projectId: ids.intakeProjectId, ...file },
          { projectId: newId(), ...file },
          who,
        );
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 1: files.complete by a colleague completes nothing, with a project of their own neither',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const bytes = bytesOf('Id,Name\n3,Someone\n');
      const source = await started(s, bytes);
      await put(s, source, bytes);
      const { sourceId } = source;
      const theirs = await addProject(ids, s.admin.userId);
      const second = await addProject(ids, ids.ownerId);
      const before = await rowsOf(s.w.a);
      const path = 'intake.files.complete';
      for (const [who, session] of colleagues(s)) {
        await expectAsUnknown(
          s,
          session,
          path,
          { projectId: ids.intakeProjectId, sourceId },
          { projectId: newId(), sourceId: newId() },
          who,
        );
      }
      for (const [who, projectId] of [
        [s.admin, theirs.projectId],
        [s.owner, second.projectId],
      ] as const) {
        await expectAsUnknown(
          s,
          who,
          path,
          { projectId, sourceId },
          { projectId, sourceId: newId() },
        );
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
      expect(await sourceState(s, sourceId)).toBe('uploading');
      okOf(await complete(s, s.owner, sourceId), 'the owner completes it');
      expect(await sourceState(s, sourceId)).toBe('uploaded');
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 1: files.remove by a colleague removes nothing, with a project of their own neither',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const path = 'intake.files.remove';
      const gone = await uploaded(s);
      okOf(
        await call(s, s.owner, path, { projectId: ids.intakeProjectId, sourceId: gone.sourceId }),
        'the owner removes a file',
      );
      expect(await sourceState(s, gone.sourceId)).toBeUndefined();
      const sourceId = ids.intakeSourceId;
      const ref = { tenantId: ids.tenantId, fileId: ids.intakeFileId };
      expect(await storeOf().stat(ref), 'the bytes before').not.toBeNull();
      const theirs = await addProject(ids, s.admin.userId);
      const second = await addProject(ids, ids.ownerId);
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        await expectAsUnknown(
          s,
          session,
          path,
          { projectId: ids.intakeProjectId, sourceId },
          { projectId: newId(), sourceId: newId() },
          who,
        );
      }
      for (const [who, projectId] of [
        [s.admin, theirs.projectId],
        [s.owner, second.projectId],
      ] as const) {
        await expectAsUnknown(
          s,
          who,
          path,
          { projectId, sourceId },
          { projectId, sourceId: newId() },
        );
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
      expect(await storeOf().stat(ref), 'the bytes after').not.toBeNull();
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 10: files.pending does not list a source file to the person who uploaded it',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const { fileId } = await uploaded(s);
      const attachment = await uploadAttachment(s.app, s.owner, ids.host, `${ids.subdomain} p`);
      const { files } = okOf<{ files: { id: string }[] }>(
        await call(s, s.owner, 'files.pending', {
          fileIds: [fileId, ids.intakeFileId, attachment],
        }),
        'files.pending',
      );
      expect(files.map((f) => f.id)).toEqual([attachment]);
      // The route that serves a stored file by its id knows logos and icons only.
      const route = await s.app.fetch(
        new Request(`https://${ids.host}/api/files/${fileId}`, {
          headers: { cookie: s.owner.cookie },
        }),
      );
      expect(route.status).toBe(404);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 10: files.uploadComplete does not find an open upload of the import',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const bytes = bytesOf('Id,Name\n8,Someone\n');
      const source = await started(s, bytes);
      await put(s, source, bytes);
      const before = await rowsOf(s.w.a);
      await expectAsUnknown(
        s,
        s.owner,
        'files.uploadComplete',
        { fileId: source.fileId },
        { fileId: newId() },
      );
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
      expect(
        await storeOf().stat({ tenantId: ids.tenantId, fileId: source.fileId }),
        'the bytes',
      ).not.toBeNull();
      // It was open and whole: the import itself completes it.
      okOf(await complete(s, s.owner, source.sourceId), 'intake.files.complete');
      expect(await sourceState(s, source.sourceId)).toBe('uploaded');
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 10: a source file is refused as the value of an attachment field, as unknown_file',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const { fileId } = await uploaded(s);
      const values = (id: string) => ({
        [ids.nameFieldId]: 'Holder',
        [ids.attachmentFieldId]: [id],
      });
      const create = (id: string) =>
        call(s, s.owner, 'records.create', { typeId: ids.sharedTypeId, values: values(id) });
      // An attachment of the same person in the same status is taken.
      const attachment = await uploadAttachment(s.app, s.owner, ids.host, `${ids.subdomain} v`);
      expect(await fileRow(s, attachment)).toMatchObject({
        kind: 'attachment',
        status: 'scanning',
      });
      const holder = okOf<{ id: string; version: number }>(await create(attachment), 'the holder');

      const created = await create(fileId);
      refusedWith(created, 'unknown_file', 'records.create');
      expect(created).toEqual(await create(newId()));
      const updated = await call(s, s.owner, 'records.update', {
        typeId: ids.sharedTypeId,
        id: holder.id,
        expectedVersion: holder.version,
        values: { [ids.attachmentFieldId]: [attachment, fileId] },
      });
      refusedWith(updated, 'unknown_file', 'records.update');
      expect((await fileRow(s, fileId))?.record_id).toBeNull();
      const { files } = okOf<{ files: { id: string }[] }>(
        await call(s, s.owner, 'files.info', {
          typeId: ids.sharedTypeId,
          recordId: holder.id,
          fieldId: ids.attachmentFieldId,
        }),
        'files.info',
      );
      expect(files.map((f) => f.id)).toEqual([attachment]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 10: files.info and files.download find no source file, not even one a record names',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const { fileId } = await uploaded(s);
      const attachment = await uploadAttachment(s.app, s.owner, ids.host, `${ids.subdomain} d`);
      const { id: recordId } = okOf<{ id: string }>(
        await call(s, s.owner, 'records.create', {
          typeId: ids.sharedTypeId,
          values: { [ids.attachmentFieldId]: [attachment] },
        }),
        'the holder',
      );
      // The worst case, written past the store: the record's value names the source file, and its
      // row says that this field holds it and that it is clean. Only its kind is left to refuse it.
      const { records } = await recordTablesOf(s.w.a.db, ids.sharedTypeId);
      const json = testJsonColumn(ids.sharedTypeId);
      await sqlOf(
        ids.tenantId,
        `update ${records} set ${json} = jsonb_set(${json}, array[$2::text], $3::jsonb)
          where id = $1::uuid`,
        [recordId, ids.attachmentFieldId, JSON.stringify([attachment, fileId])],
      );
      await sqlOf(
        ids.tenantId,
        `update tenant.file_objects
            set status = 'clean', scanned_at = now(), attached_at = now(),
                type_id = $2::uuid, record_id = $3::uuid, field_id = $4::uuid
          where id = any($1::uuid[])`,
        [[attachment, fileId], ids.sharedTypeId, recordId, ids.attachmentFieldId],
      );
      const field = { typeId: ids.sharedTypeId, recordId, fieldId: ids.attachmentFieldId };
      const row = okOf<{ values: Record<string, unknown> }>(
        await call(s, s.owner, 'records.get', { typeId: ids.sharedTypeId, id: recordId }),
        'the record',
      );
      expect(row.values[ids.attachmentFieldId]).toEqual([attachment, fileId]);
      const { files } = okOf<{ files: { id: string }[] }>(
        await call(s, s.owner, 'files.info', field),
        'files.info',
      );
      expect(files.map((f) => f.id)).toEqual([attachment]);
      okOf(
        await call(s, s.owner, 'files.download', { ...field, fileId: attachment }),
        'files.download of the attachment',
      );
      await expectAsUnknown(
        s,
        s.owner,
        'files.download',
        { ...field, fileId },
        { ...field, fileId: newId() },
      );
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 10: a source with other bytes than announced is never uploaded, however often it is completed',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      await uploaded(s); // the right bytes are taken
      const right = bytesOf('Id,Name\n9,Someone\n');
      const { byteLength } = right;
      // The last one has the announced hash, so that its size alone (what counts against the
      // storage of the workspace) is left to refuse it.
      for (const [what, size, wrong] of [
        ['another hash', byteLength, bytesOf('Id,Name\n9,Anybody\n')],
        ['another size and hash', byteLength, bytesOf('Id,Name\n9,Someone else\n')],
        ['more bytes than announced', byteLength - 1, right],
      ] as const) {
        expect(wrong.byteLength === size, `${what}: the size`).toBe(what === 'another hash');
        const { sourceId, fileId } = await started(s, right, size);
        // A store that kept other bytes than the link allowed.
        const ref = { tenantId: ids.tenantId, fileId };
        await storeOf().write({ ...ref, contentType: 'text/csv', bytes: wrong });
        refusedWith(await complete(s, s.owner, sourceId), 'file_content', what);
        expect(await sourceState(s, sourceId), what).toBe('failed');
        expect(await storeOf().stat(ref), `${what}: the bytes`).toBeNull();
        // Asked again, as it is and after the right bytes came late: still not a source.
        await complete(s, s.owner, sourceId);
        expect(await sourceState(s, sourceId), `${what}, again`).toBe('failed');
        await storeOf().write({ ...ref, contentType: 'text/csv', bytes: right });
        await complete(s, s.owner, sourceId);
        expect(await sourceState(s, sourceId), `${what}, bytes put late`).toBe('failed');
        expect((await fileRow(s, fileId))?.status, what).toBe('failed');
      }
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 10: an upload never completed, or completed without bytes, is no uploaded source',
    async () => {
      const s = at();
      await resetIntake(s);
      const bytes = bytesOf('Id,Name\n10,Someone\n');
      const open = await started(s, bytes);
      await put(s, open, bytes);
      expect(await sourceState(s, open.sourceId)).toBe('uploading');
      expect((await fileRow(s, open.fileId))?.status).toBe('uploading');
      const empty = await started(s, bytes);
      refusedWith(await complete(s, s.owner, empty.sourceId), 'file_content', 'no bytes');
      await complete(s, s.owner, empty.sourceId);
      expect(await sourceState(s, empty.sourceId)).toBe('failed');
      expect(await sourceState(s, open.sourceId), 'the open one').toBe('uploading');
    },
    TEST_MS,
  );
}
