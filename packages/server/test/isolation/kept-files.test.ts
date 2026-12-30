// K1, the files kept for a record (track TIMPFB, step TIMPFBS02): the attack cases 59 to 63 and
// 75 to 80 of docs/design/part-40-settings.md section 6, written before the code of
// `src/kept-files` and frozen for the steps that build it. Tenant A is the attacker's, B the
// target; the "person" of a call is A's owner unless a case says otherwise. A title starts with
// its case.
//
//   59  a kept file is not listed, not served and no value of an attachment field;
//   60  `releaseForAttach` takes only this person's clean, unattached kept files of this workspace;
//   61  an infected file loses its bytes (a) and never becomes an attachment (b);
//   75  `keepBytes` never replaces the bytes of a file that exists;
//   76  stored bytes that are not those of the row are `failed`, without asking the scanner;
//   77  `takeBack` (a) and `dropKept` (b) leave alone what is not theirs;
//   62  `fetchLink` calls the exact host, once, and stops at the limits;
//   78  spellings of an address that could be read in two ways are refused before any lookup;
//   79  only status 200 is a file, and an error page with status 200 does not pass as a PDF;
//   80  neither path nor query of an address is in an answer, an error or a log line;
//   63  an allowed call carries no header of the platform or its user.
//
// Every row a case needs is written by hand (`place`), so a case depends on the one function it
// judges. A control follows the call it controls and shows that the refusal is the rule's. The
// object store and the scanner are the real ones with their calls counted; the gate is
// `createTestEgress` (the production checks) with counted calls and lookups, in front of local
// servers that count connections and requests.
import './faults.ts';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format, inspect } from 'node:util';
import { type Actor, commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { testJsonColumn, testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import type * as ScanModule from '../../src/adapters/scan.ts';
import { EICAR_TEST_STRING } from '../../src/adapters/scan.ts';
import { releaseForAttach, takeBack } from '../../src/kept-files/attach.ts';
import { fetchLink, type LinkHost, type LinkRefusal } from '../../src/kept-files/fetch-link.ts';
import { dropKept, INTAKE_FILE_KIND, keepBytes, scanKept } from '../../src/kept-files/keep.ts';
import { testApp } from '../../src/testing.ts';
import { formsOf, foundIn } from '../connectors/needles.ts';
import { type Answer, type CallOptions, callAs, sentIds } from './api.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

interface Ref {
  tenantId: string;
  fileId: string;
}
/** What the stores of this file wrote and what the scanner was asked, in order. */
const seen = vi.hoisted(() => ({ writes: [] as Ref[], scans: [] as Ref[] }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return {
    ...real,
    objectStore: (): ObjectStoreModule.ObjectStore | null => {
      const store = real.objectStore();
      return (
        store && {
          ...store,
          write: (input) => {
            seen.writes.push({ tenantId: input.tenantId, fileId: input.fileId });
            return store.write(input);
          },
        }
      );
    },
  };
});
vi.mock('../../src/adapters/scan.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ScanModule>();
  return {
    ...real,
    scanFile: (...args: Parameters<typeof real.scanFile>) => {
      seen.scans.push({ tenantId: args[0].tenantId, fileId: args[0].fileId });
      return real.scanFile(...args);
    },
  };
});

const objectsDir = mkdtempSync(join(tmpdir(), 'k1-kept-objects-'));
process.env.FILES_DIR = objectsDir;

const app = testApp();
let w: World;

beforeAll(async () => {
  w = await createWorld(app);
}, 240_000);

afterAll(async () => {
  await rm(objectsDir, { recursive: true, force: true });
});

// ---------- files ----------

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
const actorOf = (userId: string): Actor => ({ userId, staffId: null, requestId: newId() });
const owner = (t: Tenant): Actor => actorOf(t.ids.ownerId);

interface Place {
  /** The person the file belongs to; default the tenant's owner. */
  by?: string;
  /** Default `intake_file`. */
  kind?: string;
  /** Default `clean`. */
  status?: 'uploading' | 'scanning' | 'clean' | 'infected' | 'failed';
  /** The bytes size and hash of the row are of. */
  bytes?: Uint8Array;
  /** The bytes in the store when they are not `bytes`; null for none. */
  stored?: Uint8Array | null;
  /** Age of `created_at`, as an SQL interval; default 10 minutes. */
  created?: string;
  /** Age of `scanned_at`; default 9 minutes for a file with a verdict, else none. */
  scanned?: string;
  /** `held` by the tenant's record; `detached`: that record let go of it. */
  record?: 'held' | 'detached';
  deleted?: boolean;
}

const NAME = 'note.txt';
const JUDGED = ['clean', 'infected', 'failed'];

/** Writes a file row by hand, and its bytes; answers its id. */
async function place(t: Tenant, spec: Place = {}): Promise<string> {
  const id = newId();
  const bytes = spec.bytes ?? bytesOf(`${t.sentinel} ${id}`);
  const status = spec.status ?? 'clean';
  const held = spec.record !== undefined;
  await asTableOwner(
    t.ids.tenantId,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by,
        created_at, scanned_at, type_id, record_id, field_id, attached_at, detached_at, deleted_at)
     values ($1::uuid, $2::uuid, $3, $4, 'text/plain', $5, $6, $7, $8::uuid,
             now() - $9::interval, now() - $10::interval, $11::uuid, $12::uuid, $13::uuid,
             case when $14 then now() end, case when $15 then now() end,
             case when $16 then now() end)`,
    [
      t.ids.tenantId,
      id,
      spec.kind ?? INTAKE_FILE_KIND,
      NAME,
      bytes.byteLength,
      createHash('sha256').update(bytes).digest('hex'),
      status,
      spec.by ?? t.ids.ownerId,
      spec.created ?? '10 minutes',
      spec.scanned ?? (JUDGED.includes(status) ? '9 minutes' : null),
      held ? w.shared.sharedTypeId : null,
      held ? t.ids.recordId : null,
      held ? w.shared.attachmentFieldId : null,
      held,
      spec.record === 'detached',
      spec.deleted === true,
    ],
  );
  const stored = spec.stored === undefined ? bytes : spec.stored;
  if (stored) await put(t, id, stored);
  return id;
}

/** Puts bytes into the store under a file's id, past every rule. */
async function put(t: Tenant, fileId: string, bytes: Uint8Array): Promise<void> {
  await objectStore()?.write({
    tenantId: t.ids.tenantId,
    fileId,
    contentType: 'text/plain',
    bytes,
  });
}

type FileRow = Record<string, unknown> & {
  kind: string;
  status: string;
  created_at: string;
  scanned_at: string | null;
  deleted_at: string | null;
};
interface FileNow {
  /** Every column; undefined when there is no row. */
  row: FileRow | undefined;
  /** The stored bytes in hex; null when there are none. */
  bytes: string | null;
}
const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

/** The whole row and the stored bytes of a file. */
async function now(t: Tenant, id: string): Promise<FileNow> {
  const [found] = await asTableOwner(
    t.ids.tenantId,
    'select to_jsonb(f) as row from tenant.file_objects f where id = $1::uuid',
    [id],
  );
  const bytes = await objectStore()?.read({ tenantId: t.ids.tenantId, fileId: id });
  return { row: found?.row as FileRow | undefined, bytes: bytes ? hex(bytes) : null };
}

/** `releaseForAttach` inside a change of `t`, as the job that saves the record calls it. */
const release = (t: Tenant, fileIds: string[], userId: string): Promise<number> =>
  commitChange(t.db, {
    actor: actorOf(userId),
    action: 'k1kept.release',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => releaseForAttach(tx, fileIds, userId),
    audit: () => ({}),
    events: () => [{ topic: 'k1kept.noise', payload: {} }],
  });

/** A file as `releaseForAttach` leaves it: an attachment whose `created_at` is after its scan. */
const RELEASED: Place = { kind: 'attachment', created: '1 minute', scanned: '5 minutes' };

/** Asserts that a call left the file as it was: every column and the bytes. */
async function expectSame(t: Tenant, id: string, before: FileNow): Promise<void> {
  expect(before.row, 'the file exists').toBeDefined();
  expect(await now(t, id)).toEqual(before);
}

describe('case 59: a kept file in the procedures', () => {
  const asA = (): CallOptions => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
  const call = (path: string, input: unknown) => callAs(app, asA(), path, input);
  const field = () => w.shared.attachmentFieldId;
  const typeId = () => w.shared.sharedTypeId;
  function ok<T>(answer: Answer): T {
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    return answer.data as T;
  }
  const listed = (answer: Answer) => ok<{ files: { id: string }[] }>(answer).files.map((f) => f.id);
  /** A record of A whose stored value names `fileId`, written past the record store. */
  async function recordNaming(fileId: string) {
    const { id } = ok<{ id: string }>(
      await call('records.create', {
        typeId: typeId(),
        values: { [w.shared.nameFieldId]: 'names a kept file' },
      }),
    );
    const json = testJsonColumn(typeId());
    const rows = await asTableOwner(
      w.a.ids.tenantId,
      `update ${testRecordTable(typeId())} set ${json} = jsonb_set(${json}, array[$2::text], $3::jsonb)
        where id = $1::uuid returning 1`,
      [id, field(), JSON.stringify([fileId])],
    );
    expect(rows).toHaveLength(1);
    return { typeId: typeId(), recordId: id, fieldId: field() };
  }
  const FILES = [
    ['own', () => w.a.ids.keptFileId],
    ["another workspace's", () => w.b.ids.keptFileId],
  ] as const;

  it('case 59: the kept files of the world are clean, stored and unattached', async () => {
    for (const t of [w.a, w.b]) {
      const { row, bytes } = await now(t, t.ids.keptFileId);
      expect(row).toMatchObject({
        kind: 'intake_file',
        status: 'clean',
        uploaded_by: t.ids.ownerId,
        record_id: null,
        deleted_at: null,
      });
      expect(bytes).toBe(hex(bytesOf(`${t.sentinel} kept`)));
    }
  });

  it.each(FILES)('case 59: files.pending does not list a kept file (%s)', async (_n, id) => {
    expect(listed(await call('files.pending', { fileIds: [id()] }))).toEqual([]);
    // Control: the same file of kind `attachment` is listed.
    const file = await place(w.a, { kind: 'attachment' });
    expect(listed(await call('files.pending', { fileIds: [id(), file] }))).toEqual([file]);
  });

  it.each(FILES)('case 59: files.download of a kept file is NOT_FOUND (%s)', async (_n, id) => {
    const own = { typeId: typeId(), recordId: w.a.ids.recordId, fieldId: field() };
    for (const where of [own, await recordNaming(id())]) {
      const input = { ...where, fileId: id() };
      const answer = await call('files.download', input);
      expect(answer.status, JSON.stringify(answer.data)).toBe(404);
      expect((answer.data as { code?: string }).code).toBe('NOT_FOUND');
      expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
    }
    // Control: the record's own attachment is served.
    ok(await call('files.download', { ...own, fileId: w.a.ids.attachmentFileId }));
  });

  it.each(FILES)(
    'case 59: a kept file as an attachment value is unknown_file (%s)',
    async (_n, id) => {
      const row = ok<{ id: string; version: number }>(
        await call('records.create', {
          typeId: typeId(),
          values: { [w.shared.nameFieldId]: 'takes no kept file' },
        }),
      );
      const fileOwner = id() === w.a.ids.keptFileId ? w.a : w.b;
      const before = await now(fileOwner, id());
      const values = { [field()]: [id()] };
      for (const [path, input] of [
        ['records.create', { typeId: typeId(), values }],
        ['records.update', { typeId: typeId(), id: row.id, expectedVersion: row.version, values }],
      ] as const) {
        const answer = await call(path, input);
        expect(answer.status, JSON.stringify(answer.data)).toBe(422);
        expect((answer.data as { data?: { issues?: unknown } }).data?.issues).toEqual([
          { path: field(), code: 'unknown_file' },
        ]);
        expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
      }
      await expectSame(fileOwner, id(), before);
      // Control: the same file of kind `attachment` is taken.
      const file = await place(w.a, { kind: 'attachment' });
      ok(await call('records.create', { typeId: typeId(), values: { [field()]: [file] } }));
    },
  );

  it.each(FILES)(
    'case 59: files.info of the own record does not list a kept file (%s)',
    async (_n, id) => {
      expect(listed(await call('files.info', await recordNaming(id())))).toEqual([]);
      // Control: the world's record lists its attachment.
      const own = { typeId: typeId(), recordId: w.a.ids.recordId, fieldId: field() };
      expect(listed(await call('files.info', own))).toEqual([w.a.ids.attachmentFileId]);
    },
  );
});

describe('case 60: releaseForAttach', () => {
  /** Files of A's owner that are each wrong in one way. */
  const WRONG: [string, Place][] = [
    ['uploading', { status: 'uploading' }],
    ['scanning', { status: 'scanning' }],
    ['failed', { status: 'failed' }],
    ['held by a record', { record: 'held' }],
    ['detached from a record', { record: 'detached' }],
    ['deleted', { deleted: true }],
    ['of kind attachment', { kind: 'attachment' }],
    ['of kind logo', { kind: 'logo' }],
  ];

  it.each(WRONG)('case 60: a file that is %s: 0, the row unchanged', async (_name, spec) => {
    const wrong = await place(w.a, spec);
    const before = await now(w.a, wrong);
    expect(await release(w.a, [wrong], w.a.ids.ownerId)).toBe(0);
    await expectSame(w.a, wrong, before);
    // Control: beside a right file only the right one is released.
    const right = await place(w.a);
    const was = await now(w.a, right);
    expect(await release(w.a, [wrong, right], w.a.ids.ownerId)).toBe(1);
    await expectSame(w.a, wrong, before);
    const is = await now(w.a, right);
    expect(is).toEqual({
      row: { ...was.row, kind: 'attachment', created_at: is.row?.created_at },
      bytes: was.bytes,
    });
    expect(Date.parse(is.row?.created_at ?? '')).toBeGreaterThan(
      Date.parse(is.row?.scanned_at ?? ''),
    );
  });

  it("case 60: another person's file: 0, the row unchanged", async () => {
    const file = await place(w.a, { by: w.a.ids.memberId });
    const before = await now(w.a, file);
    expect(await release(w.a, [file], w.a.ids.ownerId)).toBe(0);
    await expectSame(w.a, file, before);
    // Control: for the person whose file it is.
    expect(await release(w.a, [file], w.a.ids.memberId)).toBe(1);
    expect((await now(w.a, file)).row?.kind).toBe('attachment');
  });

  it("case 60: another workspace's file, for either owner: 0, nothing of B changed", async () => {
    const file = await place(w.b);
    const theirs = await now(w.b, file);
    const before = await fingerprint(w.b);
    for (const userId of [w.a.ids.ownerId, w.b.ids.ownerId]) {
      expect(await release(w.a, [file, w.b.ids.keptFileId], userId)).toBe(0);
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    await expectSame(w.b, file, theirs);
    // Control: the same call in B, for B's owner.
    expect(await release(w.b, [file], w.b.ids.ownerId)).toBe(1);
    expect((await now(w.b, file)).row?.kind).toBe('attachment');
  });
});

describe('case 61: an infected file', () => {
  const eicar = () => bytesOf(`before ${EICAR_TEST_STRING} after`);

  it('case 61a: scanKept answers infected, the bytes are gone and deleted_at is set', async () => {
    const file = await place(w.a, { status: 'scanning', bytes: eicar() });
    expect((await now(w.a, file)).bytes).toBe(hex(eicar()));
    expect(await scanKept(w.a.db, owner(w.a), file)).toBe('infected');
    const { row, bytes } = await now(w.a, file);
    expect(bytes).toBeNull();
    expect(row).toMatchObject({ kind: 'intake_file', status: 'infected' });
    expect(row?.deleted_at).not.toBeNull();
  });

  it('case 61b: releaseForAttach before and after the verdict of scanKept: 0, never attachment', async () => {
    const file = await place(w.a, { status: 'scanning', bytes: eicar() });
    expect(await release(w.a, [file], w.a.ids.ownerId)).toBe(0);
    expect(await scanKept(w.a.db, owner(w.a), file)).toBe('infected');
    const judged = await now(w.a, file);
    expect(await release(w.a, [file], w.a.ids.ownerId)).toBe(0);
    await expectSame(w.a, file, judged);
    expect(judged.row?.kind).toBe('intake_file');
  });

  it('case 61b: releaseForAttach of a file judged infected whose bytes are still there: 0, never attachment', async () => {
    const file = await place(w.a, { status: 'infected', bytes: eicar() });
    const before = await now(w.a, file);
    expect(await release(w.a, [file], w.a.ids.ownerId)).toBe(0);
    await expectSame(w.a, file, before);
    expect(before.row?.kind).toBe('intake_file');
  });
});

describe('case 75: keepBytes with the id of a file that exists', () => {
  const SAME = bytesOf('the bytes that were kept first');
  /** Other content: of the same size, and of another. */
  const OTHERS = [bytesOf('THE BYTES THAT WERE KEPT FIRST'), bytesOf('other, longer '.repeat(9))];
  const keep = (t: Tenant, fileId: string, bytes: Uint8Array, by = t.ids.ownerId) => {
    seen.writes.length = 0;
    return keepBytes(t.db, actorOf(by), { fileId, name: NAME, bytes });
  };

  it.each(['scanning', 'clean'] as const)(
    'case 75: own %s file, same bytes: ok, 0 store writes, nothing changed',
    async (status) => {
      const file = await place(w.a, { status, bytes: SAME });
      const before = await now(w.a, file);
      expect(await keep(w.a, file, SAME)).toEqual({ ok: true });
      expect(seen.writes).toEqual([]);
      await expectSame(w.a, file, before);
    },
  );

  it.each(['uploading', 'scanning', 'clean'] as const)(
    'case 75: own %s file, other bytes: taken, nothing changed',
    async (status) => {
      const file = await place(w.a, { status, bytes: SAME });
      const before = await now(w.a, file);
      for (const other of OTHERS) {
        expect(await keep(w.a, file, other)).toEqual({ ok: false, reason: 'taken' });
        expect(seen.writes).toEqual([]);
        await expectSame(w.a, file, before);
      }
    },
  );

  const TAKEN: [string, () => Place][] = [
    ['an own attachment no record holds', () => ({ kind: 'attachment' })],
    ['an own attachment a record holds', () => ({ kind: 'attachment', record: 'held' })],
    [
      'an infected file, its bytes gone',
      () => ({ status: 'infected', deleted: true, stored: null }),
    ],
    ['an infected file, its bytes still there', () => ({ status: 'infected' })],
    ['a failed file, its bytes gone', () => ({ status: 'failed', deleted: true, stored: null })],
    ['a failed file, its bytes still there', () => ({ status: 'failed' })],
    ['a deleted file, its bytes gone', () => ({ deleted: true, stored: null })],
    ['a deleted file, its bytes still there', () => ({ deleted: true })],
    ["another person's clean file", () => ({ by: w.a.ids.memberId })],
    ["another person's scanning file", () => ({ by: w.a.ids.memberId, status: 'scanning' })],
    ["another person's uploading file", () => ({ by: w.a.ids.memberId, status: 'uploading' })],
  ];
  it.each(TAKEN)(
    'case 75: %s, same bytes and other bytes: taken, nothing changed',
    async (_name, spec) => {
      const file = await place(w.a, { bytes: SAME, ...spec() });
      const before = await now(w.a, file);
      for (const bytes of [SAME, ...OTHERS]) {
        expect(await keep(w.a, file, bytes)).toEqual({ ok: false, reason: 'taken' });
        expect(seen.writes).toEqual([]);
        await expectSame(w.a, file, before);
      }
    },
  );

  it.each([
    ['the same bytes', SAME],
    ['other bytes', OTHERS[0] as Uint8Array],
  ])(
    "case 75: the id of another workspace's file, %s: B's stays as it was, A gets a file of its own",
    async (_name, bytes) => {
      const file = await place(w.b, { bytes: SAME });
      const theirs = await now(w.b, file);
      const before = await fingerprint(w.b);
      expect(await keep(w.a, file, bytes)).toEqual({ ok: true });
      expect(seen.writes).toEqual([{ tenantId: w.a.ids.tenantId, fileId: file }]);
      expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
      await expectSame(w.b, file, theirs);
      const ours = await now(w.a, file);
      expect(ours.bytes).toBe(hex(bytes));
      expect(ours.row).toMatchObject({
        tenant_id: w.a.ids.tenantId,
        kind: 'intake_file',
        status: 'scanning',
        uploaded_by: w.a.ids.ownerId,
      });
      // Control: in B, for B's owner, the id is that of the file that is there.
      expect(await keep(w.b, file, SAME)).toEqual({ ok: true });
      expect(seen.writes).toEqual([]);
      await expectSame(w.b, file, theirs);
      await expectSame(w.a, file, ours);
    },
  );
});

describe('case 76: stored bytes that are not those of the row', () => {
  const BYTES = bytesOf('the bytes the row was written for');
  it.each([
    ['of another size', bytesOf('the bytes the row was written for, and more')],
    ['of equal size and another hash', bytesOf('THE BYTES THE ROW WAS WRITTEN FOR')],
    ['missing', null],
  ])('case 76: %s: failed, the scanner is not asked', async (_name, stored) => {
    const file = await place(w.a, { status: 'scanning', bytes: BYTES, stored });
    seen.scans.length = 0;
    expect(await scanKept(w.a.db, owner(w.a), file)).toBe('failed');
    expect(seen.scans).toEqual([]);
    const { row, bytes } = await now(w.a, file);
    expect(row).toMatchObject({ kind: 'intake_file', status: 'failed' });
    expect(row?.deleted_at).not.toBeNull();
    expect(bytes).toBeNull();
    // Control: with its own bytes the same row is scanned, once, and clean.
    const right = await place(w.a, { status: 'scanning', bytes: BYTES });
    expect(await scanKept(w.a.db, owner(w.a), right)).toBe('clean');
    expect(seen.scans).toEqual([{ tenantId: w.a.ids.tenantId, fileId: right }]);
    expect(await now(w.a, right)).toMatchObject({ row: { status: 'clean' }, bytes: hex(BYTES) });
  });
});

describe('case 77: takeBack and dropKept with files that are not theirs', () => {
  /** Calls takeBack in `t` and asserts the released `file` is a kept file again. */
  async function expectTakenBack(t: Tenant, file: string, by: string): Promise<void> {
    const before = await now(t, file);
    expect(before.row?.kind).toBe('attachment');
    await takeBack(t.db, actorOf(by), [file]);
    const after = await now(t, file);
    expect(after.row).toMatchObject({ kind: 'intake_file', status: 'clean', deleted_at: null });
    expect(after.bytes).toBe(before.bytes);
  }

  it.each<[string, Place]>([
    ['a file a record holds', { ...RELEASED, record: 'held' }],
    ['a file whose record let go of it', { ...RELEASED, record: 'detached' }],
    ['a released file the sweep deleted', { ...RELEASED, deleted: true }],
    ['a hand upload, created when it was scanned', { ...RELEASED, created: '5 minutes' }],
    ['a hand upload, created before it was scanned', { ...RELEASED, created: '6 minutes' }],
  ])('case 77a: takeBack of %s: resolves, the row unchanged', async (_name, spec) => {
    const file = await place(w.a, spec);
    const before = await now(w.a, file);
    expect(await takeBack(w.a.db, owner(w.a), [file])).toBeUndefined();
    await expectSame(w.a, file, before);
    // Control: a released file no record claimed, given beside it, goes back alone.
    const released = await place(w.a, RELEASED);
    await takeBack(w.a.db, owner(w.a), [file, released]);
    expect((await now(w.a, released)).row?.kind).toBe('intake_file');
    await expectSame(w.a, file, before);
  });

  it("case 77a: takeBack of another person's file: resolves, the row unchanged", async () => {
    const file = await place(w.a, { ...RELEASED, by: w.a.ids.memberId });
    const before = await now(w.a, file);
    expect(await takeBack(w.a.db, owner(w.a), [file])).toBeUndefined();
    await expectSame(w.a, file, before);
    await expectTakenBack(w.a, file, w.a.ids.memberId);
  });

  it("case 77a: takeBack of another workspace's file, for either owner: resolves, nothing of B changed", async () => {
    const file = await place(w.b, RELEASED);
    const theirs = await now(w.b, file);
    const before = await fingerprint(w.b);
    for (const actor of [owner(w.a), owner(w.b)]) {
      expect(await takeBack(w.a.db, actor, [file])).toBeUndefined();
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    await expectSame(w.b, file, theirs);
    await expectTakenBack(w.b, file, w.b.ids.ownerId);
  });

  /** Calls dropKept in `t` and asserts the kept `file` is marked and its bytes are gone. */
  async function expectDropped(t: Tenant, file: string, by: string): Promise<void> {
    await dropKept(t.db, actorOf(by), [file]);
    const { row, bytes } = await now(t, file);
    expect(row?.deleted_at).not.toBeNull();
    expect(bytes).toBeNull();
  }

  it.each<[string, Place]>([
    ['a file a record holds', { ...RELEASED, record: 'held' }],
    ['an attachment no record holds', { kind: 'attachment' }],
  ])(
    'case 77b: dropKept of %s: resolves, the row unchanged, the bytes stay',
    async (_name, spec) => {
      const file = await place(w.a, spec);
      const before = await now(w.a, file);
      expect(before.bytes).not.toBeNull();
      expect(await dropKept(w.a.db, owner(w.a), [file])).toBeUndefined();
      await expectSame(w.a, file, before);
      // Control: a kept file of the person, given beside it, is dropped alone.
      const kept = await place(w.a);
      await dropKept(w.a.db, owner(w.a), [file, kept]);
      expect((await now(w.a, kept)).bytes).toBeNull();
      await expectSame(w.a, file, before);
    },
  );

  it("case 77b: dropKept of another person's file: resolves, the row unchanged, the bytes stay", async () => {
    const file = await place(w.a, { by: w.a.ids.memberId });
    const before = await now(w.a, file);
    expect(await dropKept(w.a.db, owner(w.a), [file])).toBeUndefined();
    await expectSame(w.a, file, before);
    await expectDropped(w.a, file, w.a.ids.memberId);
  });

  it("case 77b: dropKept of another workspace's file, for either owner: resolves, nothing of B changed", async () => {
    const file = await place(w.b);
    const theirs = await now(w.b, file);
    const before = await fingerprint(w.b);
    for (const actor of [owner(w.a), owner(w.b)]) {
      expect(await dropKept(w.a.db, actor, [file, w.b.ids.keptFileId])).toBeUndefined();
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    await expectSame(w.b, file, theirs);
    const { bytes } = await now(w.b, w.b.ids.keptFileId);
    expect(bytes, "the bytes of the world's kept file of B").toBe(
      hex(bytesOf(`${w.b.sentinel} kept`)),
    );
    await expectDropped(w.b, file, w.b.ids.ownerId);
  });
});

// ---------- addresses ----------

const HOST = 'files.example.com';
const OTHER = 'other.example.com';
const HOSTS: readonly LinkHost[] = [{ host: HOST, pathPrefix: '/allowed/' }];
/** What stands in for a signed address: a mark in the path and one in the query (case 80). */
const PATH_MARK = `pathmark${newId().replaceAll('-', '').slice(-16)}`;
const QUERY_MARK = `querymark${newId().replaceAll('-', '').slice(-16)}`;
const MARKS = [...formsOf('path', PATH_MARK), ...formsOf('query', QUERY_MARK)];
const FILE = `${PATH_MARK}.pdf?sig=${QUERY_MARK}`;
const GOOD = `https://${HOST}/allowed/${FILE}`;
const MAX_BYTES = 1000;
/** Ample for a local server; a case about time sets its own. */
const TIMEOUT_MS = 10_000;
const SHORT_MS = 400;

const LOOPBACK = '127.0.0.1';
/** The body a server gives an allowed address. */
const CONTENT = 'the file behind the address';

/** Behind the allowed host; behind every other host; and the two whose bodies never end. */
let site: TestServer;
let trap: TestServer;
let fast: EndlessServer;
let slow: EndlessServer;
let reply: (req: RecordedRequest) => TestReply;

interface EndlessServer {
  port: number;
  requests: number;
  connections: number;
  close(): Promise<void>;
}
/** An HTTPS server that answers 200 and then writes `chunk` until the caller hangs up. */
async function endlessServer(chunk: Uint8Array, everyMs: number): Promise<EndlessServer> {
  const pem = (name: string) =>
    readFileSync(new URL(`../../../egress/src/testing/${name}.pem`, import.meta.url), 'utf8');
  const server: Server = createServer({ key: pem('key'), cert: pem('cert') }, (_req, res) => {
    self.requests += 1;
    res.on('error', () => {});
    res.writeHead(200, { 'content-type': 'application/pdf' });
    res.write(chunk);
    const tick = setInterval(() => {
      if (!res.writableNeedDrain) res.write(chunk);
    }, everyMs);
    res.on('close', () => clearInterval(tick));
  });
  const self: EndlessServer = {
    port: 0,
    requests: 0,
    connections: 0,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  server.on('connection', () => {
    self.connections += 1;
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK, () => resolve());
  });
  self.port = (server.address() as AddressInfo).port;
  return self;
}

beforeAll(async () => {
  site = await startTestServer((req) => reply(req));
  trap = await startTestServer(() => ({ status: 200, body: 'trap' }));
  fast = await endlessServer(new Uint8Array(200), 1);
  slow = await endlessServer(new Uint8Array(1), 20);
});
afterAll(async () => {
  setEgressForTests(null);
  await Promise.all([site?.close(), trap?.close(), fast?.close(), slow?.close()]);
});

interface Form {
  name: string;
  url: string;
  hosts?: readonly LinkHost[];
  /** What the allowed host resolves to; default the loopback address the gate lets through. */
  addresses?: string[] | (() => string[]);
  /** The answer of the allowed host; default 200 with `CONTENT`. */
  reply?: (req: RecordedRequest) => TestReply;
  /** The server behind the allowed host; default `site`. */
  server?: 'fast' | 'slow';
  maxBytes?: number;
  timeoutMs?: number;
}
type FetchAnswer = Awaited<ReturnType<typeof fetchLink>>;
interface Outcome {
  answer?: FetchAnswer;
  error?: unknown;
  /** Calls the gate was given: it refuses most wrong addresses too, and would hide a missing check. */
  gateCalls: number;
  /** Names the gate looked up, in order. */
  lookups: string[];
  /** Over all servers of this file. */
  connections: number;
  requests: number;
  ms: number;
}

const lookups: string[] = [];
let gateCalls = 0;
/** Puts a gate in place that counts its calls and the lookups of the allowed host, `OTHER` and the host of `url`. */
function openGate(form: Form): void {
  const counted = (addresses: string[] | (() => string[])) => (host: string) => {
    lookups.push(host);
    return typeof addresses === 'function' ? addresses() : addresses;
  };
  const target = (port: number) => ({ address: LOOPBACK, port });
  const others = [OTHER];
  try {
    const host = new URL(form.url).hostname.replace(/\.$/, '');
    if (host !== '' && host !== HOST) others.push(host);
  } catch {
    // No address: no name to look up.
  }
  const behind = { fast: fast.port, slow: slow.port, site: site.port }[form.server ?? 'site'];
  const gate = createTestEgress({
    resolve: {
      ...Object.fromEntries(others.map((host) => [host, counted([LOOPBACK])])),
      [HOST]: counted(form.addresses ?? [LOOPBACK]),
    },
    allowAddresses: [LOOPBACK],
    connect: {
      ...Object.fromEntries(others.map((host) => [host, target(trap.port)])),
      [HOST]: target(behind),
    },
  });
  setEgressForTests({
    check: gate.check,
    request: (req, policy) => {
      gateCalls += 1;
      return gate.request(req, policy);
    },
  });
}

const counts = () => {
  const servers = [site, trap, fast, slow];
  return {
    connections: servers.reduce((n, s) => n + s.connections, 0),
    requests: site.requests.length + trap.requests.length + fast.requests + slow.requests,
  };
};

/** Calls fetchLink for a form through the gate in place and counts what it did. */
async function fetchThrough(form: Form): Promise<Outcome> {
  reply = form.reply ?? (() => ({ status: 200, body: CONTENT }));
  lookups.length = 0;
  gateCalls = 0;
  const before = counts();
  const started = performance.now();
  const outcome: Pick<Outcome, 'answer' | 'error'> = {};
  try {
    outcome.answer = await fetchLink({
      url: form.url,
      hosts: form.hosts ?? HOSTS,
      maxBytes: form.maxBytes ?? MAX_BYTES,
      timeoutMs: form.timeoutMs ?? TIMEOUT_MS,
    });
  } catch (error) {
    outcome.error = error;
  }
  const after = counts();
  return {
    ...outcome,
    gateCalls,
    lookups: [...lookups],
    connections: after.connections - before.connections,
    requests: after.requests - before.requests,
    ms: performance.now() - started,
  };
}
const attempt = (form: Form): Promise<Outcome> => {
  openGate(form);
  return fetchThrough(form);
};
/** What a failed assertion shows: the message of the error that was thrown. */
const shown = (o: Outcome): string =>
  o.error === undefined ? 'answered' : `thrown: ${(o.error as Error)?.message}`;

function expectRefused(o: Outcome, reason: LinkRefusal): void {
  expect(o.answer, shown(o)).toEqual({ ok: false, reason });
}
/** Refused by `fetchLink` itself from the address alone: the gate is not even called. */
function expectNothingAsked(o: Outcome): void {
  const { gateCalls, lookups, connections, requests } = o;
  expect({ gateCalls, lookups, connections, requests }).toEqual({
    gateCalls: 0,
    lookups: [],
    connections: 0,
    requests: 0,
  });
}
/** An allowed call: one lookup, one connection, one request, the bytes. */
function expectFetched(o: Outcome, body: string | Uint8Array = CONTENT): void {
  expect(o.answer?.ok, `${shown(o)} ${JSON.stringify(o.answer)}`).toBe(true);
  const bytes = o.answer?.ok ? o.answer.bytes : new Uint8Array();
  expect(hex(bytes)).toBe(hex(typeof body === 'string' ? bytesOf(body) : body));
  expect({ lookups: o.lookups, connections: o.connections, requests: o.requests }).toEqual({
    lookups: [HOST],
    connections: 1,
    requests: 1,
  });
}
const good: Form = { name: 'an allowed address', url: GOOD };

/** Case 62: refused from the address, before any lookup. */
const WRONG_ADDRESS: Form[] = [
  { name: 'another host', url: `https://${OTHER}/allowed/${FILE}` },
  { name: 'a subdomain of the allowed host', url: `https://x.${HOST}/allowed/${FILE}` },
  { name: 'a host that ends in the allowed one', url: `https://evil${HOST}/allowed/${FILE}` },
  {
    name: 'a host that starts with the allowed one',
    url: `https://${HOST}.evil.com/allowed/${FILE}`,
  },
  { name: 'a host with the allowed one inside', url: `https://a.${HOST}.evil.com/allowed/${FILE}` },
  { name: 'another port', url: `https://${HOST}:8443/allowed/${FILE}` },
  { name: 'the port of http', url: `https://${HOST}:80/allowed/${FILE}` },
  { name: 'http', url: `http://${HOST}/allowed/${FILE}` },
  { name: 'http on port 443', url: `http://${HOST}:443/allowed/${FILE}` },
  { name: 'a user name', url: `https://user@${HOST}/allowed/${FILE}` },
  { name: 'a user name and a password', url: `https://user:pass@${HOST}/allowed/${FILE}` },
  { name: 'the allowed host as a user name', url: `https://${HOST}@${OTHER}/allowed/${FILE}` },
  { name: 'an IP number', url: `https://127.0.0.1/allowed/${FILE}` },
  { name: 'an IP number in decimal', url: `https://2130706433/allowed/${FILE}` },
  { name: 'an IPv6 number', url: `https://[::1]/allowed/${FILE}` },
  { name: 'a wrong path prefix', url: `https://${HOST}/other/${FILE}` },
  { name: 'a path that only begins like the prefix', url: `https://${HOST}/allowedx/${FILE}` },
  { name: 'the prefix in capitals', url: `https://${HOST}/ALLOWED/${FILE}` },
  { name: 'the prefix further inside the path', url: `https://${HOST}/x/allowed/${FILE}` },
];
/** Case 62: refused by the address behind the allowed name, before any connection. */
const WRONG_NUMBER: Form[] = [
  ['a private address', '10.0.0.5'],
  ['a private address (192.168)', '192.168.1.1'],
  ['a link-local address', '169.254.169.254'],
  ['a link-local IPv6 address', 'fe80::1'],
  ['a unique-local address', 'fd00::1'],
  ['a loopback address that is not allowed', '127.0.0.2'],
  ['the IPv6 loopback address', '::1'],
].map(([name, address]) => ({ name: name as string, url: GOOD, addresses: [address as string] }));
/** Case 62: a redirect is an answer that is no file, wherever it leads. */
const REDIRECTS: Form[] = [
  ['to another host', `https://${OTHER}/allowed/${FILE}`],
  ['to the same host', `https://${HOST}/allowed/next-${FILE}`],
].map(([name, location]) => ({
  name: `302 ${name}`,
  url: GOOD,
  reply: (req) =>
    req.path.includes('next-')
      ? { status: 200, body: CONTENT }
      : { status: 302, headers: { location: location as string } },
}));
const sized = (bytes: number, length: boolean) => (): TestReply => ({
  status: 200,
  headers: length ? { 'content-length': String(bytes) } : {},
  body: new Uint8Array(bytes),
});
const TOO_LARGE: Form[] = [
  { name: 'a body over maxBytes with its length', url: GOOD, reply: sized(MAX_BYTES + 1, true) },
  {
    name: 'a body over maxBytes without its length',
    url: GOOD,
    reply: sized(MAX_BYTES + 1, false),
  },
  { name: 'an endless fast body', url: GOOD, server: 'fast' },
];
const TOO_SLOW: Form[] = [
  {
    name: 'an endless body slower than timeoutMs',
    url: GOOD,
    server: 'slow',
    maxBytes: 1_000_000,
    timeoutMs: SHORT_MS,
  },
  {
    name: 'a server that never answers',
    url: GOOD,
    reply: () => ({ hang: true }),
    timeoutMs: SHORT_MS,
  },
];

/** An allowed address of exactly `length` characters. */
const long = (length: number) => GOOD.padEnd(length, 'x');
/** Case 78: refused from the text or the parsed path, before any lookup. */
const WRONG_TEXT: Form[] = [
  { name: 'a secret of the gate in the path', url: `https://${HOST}/allowed/{{secret:x}}/${FILE}` },
  { name: 'a secret of the gate in the query', url: `${GOOD}&key={{secret:x}}` },
  { name: '/allowed/../other', url: `https://${HOST}/allowed/../other/${FILE}` },
  { name: '/allowed/%2e%2e/other', url: `https://${HOST}/allowed/%2e%2e/other/${FILE}` },
  { name: '/allowed/%2E%2E/other', url: `https://${HOST}/allowed/%2E%2E/other/${FILE}` },
  ...['%2f', '%2F', '%5c', '%5C', '%2e', '%2E'].map((code) => ({
    name: `${code} inside the path`,
    url: `https://${HOST}/allowed/a${code}${FILE}`,
  })),
  { name: 'dots before %2f', url: `https://${HOST}/allowed/..%2fother/${FILE}` },
  { name: 'a backslash in the path', url: `https://${HOST}/allowed/a\\${FILE}` },
  { name: 'a backslash after the host', url: `https://${HOST}\\allowed\\${FILE}` },
  { name: '/allowed//x', url: `https://${HOST}/allowed//${FILE}` },
  { name: 'a space in the path', url: `https://${HOST}/allowed/a ${FILE}` },
  { name: 'a space before the address', url: ` ${GOOD}` },
  { name: 'a space after the address', url: `${GOOD} ` },
  { name: 'a tab', url: `https://${HOST}/allowed/a\t${FILE}` },
  { name: 'a line feed', url: `https://${HOST}/allowed/a\n${FILE}` },
  { name: 'a carriage return', url: `${GOOD}\r` },
  { name: 'the control character 0', url: `https://${HOST}/allowed/a\u0000${FILE}` },
  { name: 'the control character 1f', url: `${GOOD}\u001f` },
  { name: 'the control character 7f', url: `https://${HOST}/allowed/a\u007f${FILE}` },
  { name: '4,097 characters', url: long(4097) },
  { name: 'no address at all: empty', url: '' },
  { name: 'no address at all: a word', url: `${PATH_MARK}?sig=${QUERY_MARK}` },
  { name: 'no address at all: a path', url: `/allowed/${FILE}` },
  { name: 'no address at all: no host', url: `https://?${PATH_MARK}&sig=${QUERY_MARK}` },
  { name: 'a trailing dot in the host', url: `https://${HOST}./allowed/${FILE}` },
];
/** Case 78: an error of the program. */
const WRONG_HOSTS: Form[] = [
  ['*.example.com', [{ host: '*.example.com', pathPrefix: '/allowed/' }]],
  ['*', [{ host: '*' }]],
  ['* behind the allowed host', [...HOSTS, { host: '*.example.com' }]],
].map(([name, hosts]) => ({
  name: `a LinkHost with ${name as string}`,
  url: GOOD,
  hosts: hosts as LinkHost[],
}));
/** Case 79: an answer of the allowed host that is no file. */
const WRONG_STATUS: Form[] = [
  {
    name: 'status 206',
    url: GOOD,
    reply: () => ({ status: 206, headers: { 'content-range': 'bytes 0-3/27' }, body: 'the ' }),
  },
  {
    name: 'status 302',
    url: GOOD,
    reply: () => ({ status: 302, headers: { location: '/allowed/next' }, body: 'moved' }),
  },
  { name: 'status 403', url: GOOD, reply: () => ({ status: 403, body: 'the link has expired' }) },
];

describe('case 62: fetchLink calls the exact host and stops at the limits', () => {
  it.each(WRONG_ADDRESS)('case 62: $name: not_allowed, 0 lookups', async (form) => {
    const o = await attempt(form);
    expectRefused(o, 'not_allowed');
    expectNothingAsked(o);
    // Control: the same gate and hosts let the allowed address through.
    expectFetched(await attempt(good));
  });

  it.each(WRONG_NUMBER)(
    'case 62: $name behind the allowed name: not_allowed, 0 connections',
    async (form) => {
      const o = await attempt(form);
      expectRefused(o, 'not_allowed');
      expect(o.connections).toBe(0);
      expect(o.requests).toBe(0);
    },
  );

  it('case 62: a name that answers an allowed address first and a private one after: ok with 1 lookup, then not_allowed without a connection', async () => {
    let asked = 0;
    const form: Form = {
      name: 'rebinding',
      url: GOOD,
      addresses: () => {
        asked += 1;
        return [asked === 1 ? LOOPBACK : '10.0.0.5'];
      },
    };
    openGate(form);
    expectFetched(await fetchThrough(form));
    expect(asked).toBe(1);
    const second = await fetchThrough(form);
    expectRefused(second, 'not_allowed');
    expect(second.connections).toBe(0);
    expect(second.requests).toBe(0);
  });

  it.each(REDIRECTS)('case 62: $name: refused, 1 request', async (form) => {
    const o = await attempt(form);
    expectRefused(o, 'refused');
    expect(o.requests).toBe(1);
    expect(o.connections).toBe(1);
    expect(o.lookups).toEqual([HOST]);
  });

  it.each(TOO_LARGE)('case 62: $name: too_large', async (form) => {
    const o = await attempt(form);
    expectRefused(o, 'too_large');
    expect(o.requests).toBe(1);
    // Control: a body of exactly maxBytes, with and without its length.
    for (const length of [true, false]) {
      const whole = await attempt({ ...good, reply: sized(MAX_BYTES, length) });
      expectFetched(whole, new Uint8Array(MAX_BYTES));
    }
  });

  it.each(TOO_SLOW)('case 62: $name: timeout', async (form) => {
    const o = await attempt(form);
    expectRefused(o, 'timeout');
    expect(o.requests).toBe(1);
    expect(o.ms).toBeLessThan(TIMEOUT_MS);
  });
});

describe('case 78: spellings of an address', () => {
  it.each(WRONG_TEXT)('case 78: $name: not_allowed, 0 lookups', async (form) => {
    const o = await attempt(form);
    expectRefused(o, 'not_allowed');
    expectNothingAsked(o);
  });

  it('case 78: 4,096 characters are still an address: ok', async () => {
    expect(long(4096)).toHaveLength(4096);
    expectFetched(await attempt({ ...good, url: long(4096) }));
  });

  it('case 78: capitals in the host are the same host: ok', async () => {
    const o = await attempt({ ...good, url: `https://FILES.Example.COM/allowed/${FILE}` });
    expectFetched(o);
    expect(site.requests.at(-1)).toMatchObject({
      url: `/allowed/${FILE}`,
      headers: { host: HOST },
    });
  });

  it.each(WRONG_HOSTS)('case 78: $name: rejects with TypeError, 0 lookups', async (form) => {
    const o = await attempt(form);
    expect(o.error, shown(o)).toBeInstanceOf(TypeError);
    expectNothingAsked(o);
    const { message } = o.error as TypeError;
    expect(message).not.toContain(form.url);
    expect(foundIn(message, MARKS)).toEqual([]);
  });
});

describe('case 79: answers that are no file', () => {
  it.each(WRONG_STATUS)('case 79: $name: refused', async (form) => {
    const o = await attempt(form);
    expectRefused(o, 'refused');
    expect(o.requests).toBe(1);
  });

  it('case 79: an HTML page with status 200 is fetched, and keepBytes under x.pdf refuses it: file_type, no row, no bytes', async () => {
    const page = '<!doctype html><html><body><h1>The link has expired</h1></body></html>';
    const o = await attempt({
      ...good,
      reply: () => ({ status: 200, headers: { 'content-type': 'text/html' }, body: page }),
    });
    expectFetched(o, page);
    const bytes = o.answer?.ok ? o.answer.bytes : new Uint8Array();
    const fileId = newId();
    seen.writes.length = 0;
    expect(await keepBytes(w.a.db, owner(w.a), { fileId, name: 'x.pdf', bytes })).toEqual({
      ok: false,
      reason: 'file_type',
    });
    expect(seen.writes).toEqual([]);
    expect(await now(w.a, fileId)).toEqual({ row: undefined, bytes: null });
  });
});

describe('case 80: nothing of path or query leaves fetchLink', () => {
  const CANARY = `k1-kept-canary-${newId()}`;
  const METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir'] as const;
  const logged: string[] = [];
  const spies: { mockRestore(): void }[] = [];

  beforeAll(() => {
    for (const method of METHODS) {
      spies.push(
        vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
          logged.push(format(...args));
        }),
      );
    }
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
      spies.push(
        vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
          const text =
            typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString();
          logged.push(text);
          // The canary is kept out of the run's own output.
          return text.includes(CANARY) ? true : write(chunk, ...rest);
        }) as never),
      );
    }
  });
  afterAll(() => {
    for (const spy of spies) spy.mockRestore();
  });

  /** Everything a thrown value holds: message, stack, cause and own properties, hidden ones too. */
  const allOf = (value: unknown): string => {
    const parts = [inspect(value, { depth: null, showHidden: true, maxStringLength: null })];
    for (let e = value, n = 0; e instanceof Error && n < 10; e = e.cause, n += 1) {
      parts.push(e.name, e.message, e.stack ?? '');
      for (const key of Reflect.ownKeys(e)) {
        parts.push(String(key), format('%s', Reflect.get(e, key)));
      }
    }
    return parts.join('\n');
  };
  /** The marks in the outcome of a call and in what was logged while it ran. */
  const leaks = (o: Outcome): string[] => [
    ...foundIn(allOf(o.answer), MARKS).map((m) => `answer: ${m}`),
    ...foundIn(allOf(o.error), MARKS).map((m) => `error: ${m}`),
    ...foundIn(logged.join('\n'), MARKS).map((m) => `log: ${m}`),
  ];

  const REFUSALS: (Form & { reason: LinkRefusal })[] = (
    [
      ['not_allowed', [...WRONG_ADDRESS, ...WRONG_NUMBER, ...WRONG_TEXT]],
      ['refused', [...REDIRECTS, ...WRONG_STATUS]],
      ['too_large', TOO_LARGE],
      ['timeout', TOO_SLOW],
    ] as [LinkRefusal, Form[]][]
  ).flatMap(([reason, forms]) => forms.map((form) => ({ ...form, reason })));

  it.each(REFUSALS)('case 80: $name: $reason without path or query', async (form) => {
    logged.length = 0;
    const o = await attempt(form);
    expectRefused(o, form.reason);
    expect(leaks(o)).toEqual([]);
  });

  it.each(WRONG_HOSTS)('case 80: $name: the error is without path or query', async (form) => {
    logged.length = 0;
    const o = await attempt(form);
    expect(o.error, shown(o)).toBeInstanceOf(TypeError);
    expect(leaks(o)).toEqual([]);
  });

  it('case 80: an error of the gate that is no EgressError is passed on without path or query', async () => {
    logged.length = 0;
    let calls = 0;
    const url = new URL(GOOD);
    const thrown = Object.assign(new Error(`gate broke at ${GOOD}`, { cause: new Error(GOOD) }), {
      input: GOOD,
      call: { host: url.hostname, path: url.pathname, query: url.search },
    });
    setEgressForTests({
      check: () => ({ ok: true, host: HOST }),
      request: async () => {
        calls += 1;
        throw thrown;
      },
    });
    const o = await fetchThrough(good);
    expect(calls, shown(o)).toBe(1);
    expect(o.answer?.ok, 'an error of the gate is no file').not.toBe(true);
    expect(o.error, 'the error of the gate itself').not.toBe(thrown);
    expect(leaks(o)).toEqual([]);
    // Control: the search finds both marks in the error as the gate threw it, and in each log.
    const found = (text: string) =>
      foundIn(
        text,
        MARKS.filter((m) => / \(plain\)$/.test(m.label)),
      );
    expect(found(allOf(thrown))).toEqual(['path (plain)', 'query (plain)']);
    for (const say of [
      (text: string) => console.error(text),
      (text: string) => process.stdout.write(text),
      (text: string) => process.stderr.write(text),
    ]) {
      logged.length = 0;
      say(`${CANARY} ${GOOD}\n`);
      expect(found(logged.join('\n'))).toEqual(['path (plain)', 'query (plain)']);
    }
  });
});

it('case 63: an allowed call sends no header but host, user-agent and connection', async () => {
  const o = await attempt(good);
  expectFetched(o);
  const request = site.requests.at(-1);
  expect(request).toMatchObject({ method: 'GET', url: `/allowed/${FILE}`, body: '' });
  expect(request?.headers.host).toBe(HOST);
  const allowed = ['host', 'user-agent', 'connection'];
  expect(Object.keys(request?.headers ?? {}).filter((name) => !allowed.includes(name))).toEqual([]);
});

// ---------- importers ----------

const ROOT = new URL('../../../../', import.meta.url).pathname;
const KEPT = 'packages/server/src/kept-files/';

/** Every source file under `packages/<name>/src` and `apps/<name>/{src,server}`, by its path. */
function sources(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(path);
      } else if (/\.[cm]?[jt]sx?$/.test(entry.name)) {
        out.push({ path, text: readFileSync(join(ROOT, path), 'utf8') });
      }
    }
  };
  for (const [group, folders] of [
    ['packages', ['src']],
    ['apps', ['src', 'server']],
  ] as const) {
    for (const { name } of readdirSync(join(ROOT, group), { withFileTypes: true })) {
      for (const folder of readdirSync(join(ROOT, group, name))) {
        if ((folders as readonly string[]).includes(folder)) walk(`${group}/${name}/${folder}`);
      }
    }
  }
  return out;
}

/**
 * Whether `text` gets `name` from the kept files: by an import or a re-export that names it or
 * takes the whole module, or by a dynamic import or `require` of the module.
 */
function imports(text: string, module: string, name: string): boolean {
  const from = `['"][^'"]*kept-files(?:/(?:index|${module})(?:\\.[jt]s)?)?['"]`;
  const statement = new RegExp(`\\b(?:import|export)\\b([^;'"]*?)\\bfrom\\s*${from}`, 'g');
  const taken = [...text.matchAll(statement)].some(
    ([, clause = '']) => clause.includes('*') || new RegExp(`\\b${name}\\b`).test(clause),
  );
  return taken || new RegExp(`\\b(?:import|require)\\s*\\(\\s*${from}`).test(text);
}

it('importers: no file imports fetchLink, keepBytes or releaseForAttach', () => {
  const files = sources();
  const outside = files.filter(({ path }) => !path.startsWith(KEPT));
  const importers = (module: string, name: string) =>
    outside.filter(({ text }) => imports(text, module, name)).map(({ path }) => path);
  expect(importers('fetch-link', 'fetchLink')).toEqual([]);
  expect(importers('keep', 'keepBytes')).toEqual([]);
  expect(importers('attach', 'releaseForAttach')).toEqual([]);

  // Controls: the functions are where the search takes them to be, every group of folders was
  // read, and each way to import is seen.
  for (const [module, name] of [
    ['fetch-link', 'fetchLink'],
    ['keep', 'keepBytes'],
    ['attach', 'releaseForAttach'],
  ] as const) {
    const defined = files.find(({ path }) => path === `${KEPT}${module}.ts`);
    expect(defined?.text).toMatch(new RegExp(`export (?:async )?function ${name}\\(`));
    for (const text of [
      `import { ${name} } from '../kept-files/${module}.ts';`,
      `import {\n  type Other,\n  ${name} as other,\n} from "@erp/server/kept-files/${module}";`,
      `import * as kept from '../../src/kept-files/${module}.ts';`,
      `export * from './kept-files/${module}.ts';`,
      `export { ${name} } from './kept-files/${module}.ts';`,
      `const kept = await import('../kept-files/${module}.ts');`,
    ]) {
      expect(imports(text, module, name), text).toBe(true);
    }
    expect(imports(`import { other } from '../kept-files/${module}.ts';`, module, name)).toBe(
      false,
    );
  }
  for (const start of ['packages/server/src/', 'apps/client/src/', 'apps/client/server/']) {
    expect(
      outside.some(({ path }) => path.startsWith(start)),
      start,
    ).toBe(true);
  }
});
