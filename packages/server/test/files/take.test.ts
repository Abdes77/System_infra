// Files a module holds outside any record (track TPREP1, step TPREP1S07; docs/design/part-50.md
// section 4 "Files" and "Guard", section 13 attack 7; records.md §1.8 and §6.8), with the real
// record store, the real sweeps and real transactions that meet:
// - `takeFiles` takes only the person's own upload that is scanning or clean and that nobody holds
//   or held, all or none; two at once, one has it; so with a record's save of the same file;
// - no save, a person's or the system's, claims a file a module holds or let go;
// - `releaseFiles` gives a file to the next sweep and leaves every other file as it is;
// - `heldFile` writes the row before the bytes, so whatever a killed run leaves is found;
// - a registered holder hands its files on, and nobody else's.
import { fileURLToPath } from 'node:url';
import {
  commitChange,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  pollUntil,
  purgeTenant,
  withConn,
} from '@erp/db/testing';
import {
  claimFiles,
  createRecordStore,
  type FieldDef,
  type RecordTypeDef,
  type SchemaView,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { build } from 'esbuild';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ObjectStore, objectStore } from '../../src/adapters/object-store.ts';
import {
  type FileHolder,
  heldFile,
  heldFileStored,
  registerFileHolder,
  releaseFiles,
  type TakenFrom,
  takeFiles,
} from '../../src/files/take.ts';
import {
  ASSISTANT_FILES_SWEEP_JOB,
  sweepAssistantFiles,
} from '../../src/jobs/assistant-files-sweep.ts';
import { FILES_SWEEP_JOB, sweepFiles } from '../../src/jobs/file-jobs.ts';
import { INTAKE_FILE_KIND } from '../../src/kept-files/keep.ts';
import {
  contextOf,
  type FileSpec,
  fileRow,
  fileState,
  hasBytes,
  inTenant,
} from './jobs-support.ts';
import { bytesOf, sha256Hex, useLocalStore } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let store: ObjectStore;
beforeEach(() => {
  useLocalStore();
  store = objectStore() as ObjectStore;
});
// What a test registers is taken back after it.
const undo: (() => void)[] = [];
afterEach(() => {
  for (const remove of undo.splice(0)) remove();
  vi.unstubAllEnvs();
});

/** A field of files on the `json` sample type. */
const FILES = newId();
const base = sampleSchema();
const TYPE: RecordTypeDef = (() => {
  const type = base.types.find((t) => t.storage === 'json') as RecordTypeDef;
  const field: FieldDef = { id: FILES, key: 'files', type: 'attachment' };
  return { ...type, fields: [...type.fields, field] };
})();
const schema: SchemaView = { types: [TYPE] };

const user = newId();
let tenant: TestTenant;
let other: TestTenant;
let db: TenantDb;
beforeAll(async () => {
  tenant = await createTestTenant();
  other = await createTestTenant();
  db = getTenantDb(tenant.tenantId);
}, 60_000);
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
  await purgeTenant(other.tenantId);
});

// ---------- what a module, a record and a sweep do ----------

const actorOf = (userId: string | null) => ({
  userId,
  staffId: null,
  requestId: 'test.files.take',
});

/** One change of a module, in which it calls our functions. */
const inChange = <T>(run: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor: actorOf(user),
    action: 'test.take',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: run,
    audit: () => ({}),
    events: () => [{ topic: 'test.take', payload: {} }],
  });
const take = (fileIds: string[], by: TakenFrom = user) =>
  inChange((tx) => takeFiles({ tx }, { fileIds, by }));
const release = (...fileIds: string[]) => inChange((tx) => releaseFiles({ tx }, { fileIds }));
/** A new record with the file, saved by a person or (null) by the system. */
const save = (userId: string | null, fileId: string) =>
  createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(userId) }).create(
    TYPE.id,
    { values: { [FILES]: [fileId] } as never },
  );
const sweep = () => sweepFiles(contextOf(FILES_SWEEP_JOB, db, undefined));

/** A file of the tenant, uploaded by `user` unless the spec says otherwise. */
const file = (spec: Partial<FileSpec> = {}) =>
  fileRow(tenant, store, { status: 'clean', ...(spec.module ? {} : { by: user }), ...spec });

/** Every column of a file. */
const rowOf = async (id: string, t = tenant) =>
  (
    await inTenant<{ row: Record<string, unknown> }>(
      t,
      `select to_jsonb(f) as row from tenant.file_objects f
        where tenant_id = $1::uuid and id = $2::uuid`,
      [t.tenantId, id],
    )
  )[0]?.row;
const HELD = {
  kind: 'attachment',
  uploaded_by: null,
  type_id: null,
  record_id: null,
  field_id: null,
  attached_at: expect.any(String),
  detached_at: null,
  deleted_at: null,
};

/** The codes of the refusal of `run`; the error itself when it is no refusal of input. */
const refusalOf = (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => 'nothing was refused',
    (error: unknown) =>
      error instanceof ValidationError ? error.issues.map(({ code }) => code) : error,
  );
const UNKNOWN = ['unknown_file'];

/**
 * Two transactions that meet: `first` ran and is not committed, `second` starts and waits for it,
 * then `first` commits. Answers the refusal of `second`.
 */
async function meeting(
  first: (tx: TenantWriteTx) => Promise<unknown>,
  second: () => Promise<unknown>,
): Promise<unknown> {
  let commit = () => {};
  const gate = new Promise<void>((resolve) => {
    commit = resolve;
  });
  let ready = (_pid: number) => {};
  const started = new Promise<number>((resolve) => {
    ready = resolve;
  });
  const one = inChange(async (tx) => {
    await first(tx);
    const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
    ready(Number(me?.pid));
    await gate;
  });
  const pid = await Promise.race([started, one.then(() => Promise.reject(new Error('ended')))]);
  const two = refusalOf(second());
  try {
    await withConn('admin', tenant.target, (c) =>
      pollUntil(async () => {
        const [row] = await c.query<{ n: number }>(
          'select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
          [pid],
        );
        return (row?.n ?? 0) > 0;
      }, 4_000),
    );
  } finally {
    commit();
  }
  await one;
  return two;
}

// ---------- the tests ----------

describe('takeFiles', () => {
  it("takes the person's own uploads, clean or still scanning, and answers them in the order asked", async () => {
    const [a, b] = [await file(), await file({ status: 'scanning' })];
    expect(await take([b, a.toUpperCase()])).toEqual([
      { id: b, name: 'file.txt', contentType: 'text/plain', size: 10, status: 'scanning' },
      { id: a, name: 'file.txt', contentType: 'text/plain', size: 10, status: 'clean' },
    ]);
    expect(await rowOf(a)).toMatchObject({ ...HELD, status: 'clean' });
    expect(await rowOf(b)).toMatchObject({ ...HELD, status: 'scanning' });
    expect(await take([])).toEqual([]);
  });

  it('refuses every other file with one code, and takes nothing of the call', async () => {
    const taken = await file();
    await take([taken]);
    const released = await file();
    await take([released]);
    await release(released);
    const gone = await file();
    await inTenant(
      tenant,
      'update tenant.file_objects set deleted_at = now() where id = $1::uuid',
      [gone],
    );
    const cases: Record<string, string> = {
      "another person's file": await file({ by: newId() }),
      'a file no person uploaded': await file({ by: null }),
      'a file a record holds': await file({ attached: true }),
      'a file a record let go': await file({ detachedAgo: '1 hour' }),
      'a file another module took': taken,
      'a file another module let go': released,
      'a kept file of an intake': await file({ kind: INTAKE_FILE_KIND }),
      'a logo': await file({ kind: 'logo' }),
      'an unfinished upload': await file({ status: 'uploading' }),
      'a failed file': await file({ status: 'failed' }),
      'an infected file': await file({ status: 'infected' }),
      'a file whose bytes are gone': gone,
      'an id that names no file': newId(),
      'a text that is no id': "x'; drop table x; --",
    };
    const good = await file();
    for (const [what, id] of Object.entries(cases)) {
      const before = await rowOf(id).catch(() => undefined);
      expect(await refusalOf(take([good, id])), what).toEqual(UNKNOWN);
      expect(await rowOf(id).catch(() => undefined), what).toEqual(before);
    }
    const foreign = await fileRow(other, store, { status: 'clean', by: user });
    expect(await refusalOf(take([good, foreign]))).toEqual(UNKNOWN);
    expect(await rowOf(foreign, other)).toMatchObject({ uploaded_by: user, attached_at: null });
    // One file is one photo: named twice it is refused too.
    expect(await refusalOf(take([good, good]))).toEqual(UNKNOWN);
    expect(await rowOf(good)).toMatchObject({ uploaded_by: user, attached_at: null });
    await take([good]);
  });

  it('two at once: the second waits and finds it held', async () => {
    const id = await file();
    const refused = await meeting(
      (tx) => takeFiles({ tx }, { fileIds: [id], by: user }),
      () => take([id]),
    );
    expect(refused).toEqual(UNKNOWN);
    expect(await rowOf(id)).toMatchObject(HELD);
  });

  it('two at once that name the same files in another order do not block each other', async () => {
    const ids = [await file(), await file(), await file()];
    const ended = await Promise.allSettled([take(ids), take([...ids].reverse()), take(ids)]);
    expect(ended.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of ended) {
      if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(ValidationError);
    }
  });

  it('takes a file the person handed to the assistant, whose sweep then leaves the file alone', async () => {
    const id = await file();
    await inTenant(
      tenant,
      `insert into tenant.assistant_files
         (tenant_id, file_id, user_id, kind, state, pages, lines, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, 'text', 'ready', 1, '[[1, "a line"]]',
               now() + interval '20 hours')`,
      [tenant.tenantId, id, user],
    );
    await take([id]);
    const before = await rowOf(id);
    expect(
      await sweepAssistantFiles(contextOf(ASSISTANT_FILES_SWEEP_JOB, db, undefined)),
    ).toBeUndefined();
    expect(await rowOf(id)).toEqual(before);
    expect(await hasBytes(store, tenant, id)).toBe(true);
    // The assistant's own copy of the text goes, as for a file a record holds.
    const [given] = await inTenant<{ kept: boolean }>(
      tenant,
      'select lines is not null as kept from tenant.assistant_files where file_id = $1::uuid',
      [id],
    );
    expect(given?.kept).toBe(false);
  });
});

describe('a file of a module and the records', () => {
  it('no save claims it, by the person who uploaded it or by the system, held or let go', async () => {
    const [held, letGo] = [await file(), await file()];
    await take([held, letGo]);
    await release(letGo);
    for (const id of [held, letGo]) {
      const before = await rowOf(id);
      expect(await refusalOf(save(user, id))).toEqual(UNKNOWN);
      expect(await refusalOf(save(null, id))).toEqual(UNKNOWN);
      expect(await rowOf(id)).toEqual(before);
    }
    // Control: both saves work with a file nobody took.
    const [mine, ofNobody] = [await file(), await file({ by: null })];
    const saved = await save(user, mine);
    expect(await rowOf(mine)).toMatchObject({ record_id: saved.id, field_id: FILES });
    expect(await rowOf(ofNobody)).toMatchObject({ record_id: null });
    expect((await save(null, ofNobody)).values[FILES]).toEqual([ofNobody]);
  });

  it('a take and a save of one file at the same moment: the first has it, the second is refused', async () => {
    const taken = await file();
    const refusedSave = await meeting(
      (tx) => takeFiles({ tx }, { fileIds: [taken], by: user }),
      () => save(user, taken),
    );
    expect(refusedSave).toEqual(UNKNOWN);
    expect(await rowOf(taken)).toMatchObject(HELD);

    const claimed = await file();
    const recordId = newId();
    const refusedTake = await meeting(
      (tx) => claimFiles(tx, TYPE, recordId, { userId: user }, { [FILES]: [null, [claimed]] }),
      () => take([claimed]),
    );
    expect(refusedTake).toEqual(UNKNOWN);
    expect(await rowOf(claimed)).toMatchObject({ uploaded_by: user, record_id: recordId });
  });
});

describe('releaseFiles', () => {
  it('lets go once, keeps attached_at, and leaves the files of others as they are', async () => {
    const [id, upload, ofRecord] = [await file(), await file(), await file({ attached: true })];
    await take([id]);
    const [held, others] = [await rowOf(id), [await rowOf(upload), await rowOf(ofRecord)]];
    expect(await release(id, upload, ofRecord, newId(), 'no id')).toBe(1);
    const after = await rowOf(id);
    expect(after).toEqual({ ...held, detached_at: expect.any(String) });
    expect([await rowOf(upload), await rowOf(ofRecord)]).toEqual(others);
    expect(await release(id)).toBe(0);
    expect(await rowOf(id)).toEqual(after);
    expect(await release()).toBe(0);
  });

  it('the next sweep removes the bytes, and leaves a file that is still held', async () => {
    const [held, letGo] = [await file({ age: '25 hours' }), await file()];
    await take([held, letGo]);
    await release(letGo);
    await sweep();
    expect(await fileState(tenant, letGo)).toMatchObject({ deleted: true });
    expect(await hasBytes(store, tenant, letGo)).toBe(false);
    expect(await fileState(tenant, held)).toMatchObject({ status: 'clean', deleted: false });
    expect(await hasBytes(store, tenant, held)).toBe(true);
  });
});

describe('heldFile', () => {
  const bytes = bytesOf('a small picture');
  const made = {
    fileName: 'small.webp',
    contentType: 'image/webp',
    size: bytes.byteLength,
    sha256: sha256Hex(bytes),
  };
  const start = async (): Promise<string> =>
    (await inChange((tx) => heldFile({ tx }, made))).fileId;
  const write = (fileId: string) =>
    store.write({ tenantId: tenant.tenantId, fileId, contentType: made.contentType, bytes });
  const finish = (fileId: string) => inChange((tx) => heldFileStored(tx, fileId));
  /** A day passes for a file. */
  const nextDay = (fileId: string) =>
    inTenant(
      tenant,
      `update tenant.file_objects set created_at = now() - interval '25 hours'
        where id = $1::uuid`,
      [fileId],
    );

  it('writes the row before the bytes, held from the start, and makes it clean once they are stored', async () => {
    const id = await start();
    expect(await rowOf(id)).toMatchObject({
      ...HELD,
      status: 'uploading',
      name: made.fileName,
      content_type: made.contentType,
      size: made.size,
      sha256: made.sha256,
    });
    await write(id);
    await finish(id);
    expect(await rowOf(id)).toMatchObject({ ...HELD, status: 'clean' });
    await nextDay(id);
    await sweep();
    expect(await fileState(tenant, id)).toMatchObject({ status: 'clean', deleted: false });
    expect(await hasBytes(store, tenant, id)).toBe(true);
  });

  it('is not made clean when it was let go meanwhile, is stored already or is an upload of a person', async () => {
    const letGo = await start();
    await release(letGo);
    const done = await start();
    await finish(done);
    const upload = await file({ status: 'uploading' });
    for (const id of [letGo, done, upload, newId()]) {
      const before = await rowOf(id);
      expect(await refusalOf(finish(id))).toEqual(UNKNOWN);
      expect(await rowOf(id)).toEqual(before);
    }
  });

  it('a run killed before or after the bytes leaves nothing the sweep does not find', async () => {
    const [withoutBytes, withBytes, letGo] = [await start(), await start(), await start()];
    await write(withBytes);
    // Young, both are left to the run that may still be at work; one let go is not.
    await release(letGo);
    await sweep();
    expect(await fileState(tenant, withoutBytes)).toMatchObject({ status: 'uploading' });
    expect(await fileState(tenant, withBytes)).toMatchObject({ status: 'uploading' });
    expect(await hasBytes(store, tenant, withBytes)).toBe(true);
    expect(await fileState(tenant, letGo)).toMatchObject({ deleted: true });
    await nextDay(withoutBytes);
    await nextDay(withBytes);
    await sweep();
    for (const id of [withoutBytes, withBytes]) {
      expect(await fileState(tenant, id)).toMatchObject({ status: 'failed', deleted: true });
      expect(await hasBytes(store, tenant, id)).toBe(false);
    }
  });
});

describe('registerFileHolder', () => {
  /** A holder with one thing, `link`, that has the files of `ready` until they are given up. */
  const link = newId();
  const holding = (ready: Set<string>): FileHolder => ({
    giveUp: async (_tx, { id, fileIds }) => fileIds.filter((f) => id === link && ready.has(f)),
  });
  const from = (id: string) => ({ holder: 'test_link', id });

  it('its files go to the module that takes them from that thing, and to no other', async () => {
    const [mine, notReady] = [await file({ module: true }), await file({ module: true })];
    undo.push(registerFileHolder('test_link', holding(new Set([mine]))));
    expect(await refusalOf(take([mine]))).toEqual(UNKNOWN);
    expect(await refusalOf(take([mine], from(newId())))).toEqual(UNKNOWN);
    expect(await refusalOf(take([mine, notReady], from(link)))).toEqual(UNKNOWN);
    expect((await take([mine], from(link))).map((f) => f.id)).toEqual([mine]);
    expect(await rowOf(mine)).toMatchObject(HELD);
  });

  it('cannot give up what no module holds: an upload, a file of a record, one let go', async () => {
    const files = [
      await file(),
      await file({ by: null }),
      await file({ attached: true, by: null }),
      await file({ module: true, detachedAgo: '1 minute' }),
    ];
    undo.push(registerFileHolder('test_link', holding(new Set(files))));
    for (const id of files) {
      const before = await rowOf(id);
      expect(await refusalOf(take([id], from(link)))).toEqual(UNKNOWN);
      expect(await rowOf(id)).toEqual(before);
    }
  });

  it('a holder that is not there, a key twice and a key of no form are errors of the code', async () => {
    const id = await file({ module: true });
    await expect(take([id], from(link))).rejects.toThrow('no holder "test_link" is registered');
    const remove = registerFileHolder('test_link', holding(new Set([id])));
    undo.push(remove);
    expect(() => registerFileHolder('test_link', holding(new Set()))).toThrow(/there already/);
    expect(() => registerFileHolder('Test link', holding(new Set()))).toThrow(TypeError);
    remove();
    await expect(take([id], from(link))).rejects.toThrow('no holder "test_link" is registered');
  });
});

describe('the module files/take.ts', () => {
  it('bundles without better-auth, auth/, billing/ or procedures/', async () => {
    const result = await build({
      entryPoints: [fileURLToPath(new URL('../../src/files/take.ts', import.meta.url))],
      bundle: true,
      write: false,
      metafile: true,
      outdir: 'out',
      platform: 'node',
      format: 'esm',
      packages: 'bundle',
      logLevel: 'silent',
    });
    const inputs = Object.keys(result.metafile.inputs).map((f) => f.replaceAll('\\', '/'));
    expect(inputs.some((f) => f.endsWith('/files/take.ts'))).toBe(true);
    const offending = inputs.filter(
      (f) => /better-auth/.test(f) || /packages\/server\/src\/(auth|billing|procedures)\//.test(f),
    );
    expect(offending).toEqual([]);
  }, 60_000);
});
