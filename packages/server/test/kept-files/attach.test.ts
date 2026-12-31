// `releaseForAttach` and `takeBack` (track TIMPFB, step TIMPFBS04; docs/design/part-40-settings.md
// 4.2) with the real record store, the real print outputs and the real sweep: what a job does with
// a kept file from the bytes to the link, what it does when the save fails, and what happens when
// two transactions meet. The attack cases are in `test/isolation/kept-files.test.ts`.
import type { ConfigObject } from '@erp/config';
import { type Actor, type Change, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createRecordStore, type RecordRow, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import {
  FILES_SCAN_JOB,
  FILES_SWEEP_JOB,
  scanUpload,
  sweepFiles,
} from '../../src/jobs/file-jobs.ts';
import { releaseForAttach, takeBack } from '../../src/kept-files/attach.ts';
import { dropKept, keepBytes, scanKept } from '../../src/kept-files/keep.ts';
import {
  attachStart,
  claimOutput,
  createOutput,
  finishOutput,
  storeOutputFile,
} from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import { contextOf } from '../files/jobs-support.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// ---------- the seam ----------

/** What happens once inside the change of an audit action: its statements ran, it is still open. */
const seam = vi.hoisted(() => ({
  inside: new Map<string, (tx: TenantWriteTx) => Promise<unknown>>(),
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>): Promise<T> =>
      real.commitChange(db, {
        ...change,
        apply: async (tx) => {
          const out = await change.apply(tx);
          const then = seam.inside.get(change.action);
          seam.inside.delete(change.action);
          await then?.(tx);
          return out;
        },
      }),
  };
});

// ---------- the workspace ----------

const FILES = newId();
const filesField = {
  id: FILES,
  kind: 'field',
  key: 'x_kept_files',
  rev: 1,
  body: { typeId: DEAL, type: 'attachment', name: { en: 'Files' }, order: 200 },
} as ConfigObject;

const app = testApp();
let ws: Workspace;
let person: Member;
let me: Actor;
let store: RecordStore;

beforeAll(async () => {
  useLocalStore();
  ws = await crmWorkspace('standard', [filesField]);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'files.attachments',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"files.attachments": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [ws.tenantId],
    );
  });
  person = ws.members.admin;
  me = { userId: person.userId, staffId: null, requestId: 'kept-attach-test' };
  store = createRecordStore({
    db: ws.db,
    schema: await publishedSchema(ws.tenantId),
    policy: systemPolicy(),
    actor: { userId: person.userId, staffId: null, requestId: 'kept-attach-test' },
  });
}, 120_000);
afterEach(() => {
  // A point no change reached would make a test prove nothing.
  expect([...seam.inside.keys()], 'changes never reached').toEqual([]);
});
afterAll(() => {
  vi.unstubAllEnvs();
});

/** Runs `sql` in the workspace as the owner of the tables. */
const inTenant = <T>(sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

type FileRow = Record<string, unknown> & {
  kind: string;
  created_at: string;
  scanned_at: string | null;
};
/** Every column of a file, times with their microseconds. */
const rowOf = async (id: string): Promise<FileRow> => {
  const [found] = await inTenant<{ row: FileRow }>(
    'select to_jsonb(f) as row from tenant.file_objects f where id = $1::uuid',
    [id],
  );
  return found?.row as FileRow;
};
const storedOf = async (fileId: string) =>
  (await objectStore()?.read({ tenantId: ws.tenantId, fileId })) ?? null;
/** Makes a file older: `created_at` and, for a scanned one, `scanned_at` an hour after it. */
const age = (id: string, hours: number) =>
  inTenant(
    `update tenant.file_objects
        set created_at = now() - make_interval(hours => $2::int),
            scanned_at = case when scanned_at is not null
                              then now() - make_interval(hours => $2::int - 1) end
      where id = $1::uuid`,
    [id, hours],
  );

const TEXT = bytesOf('the file of a deal');
const scan = (id: string) => scanKept(ws.db, me, id);
const drop = (...ids: string[]) => dropKept(ws.db, me, ids);
const back = (...ids: string[]) => takeBack(ws.db, me, ids);

/** A file kept and judged clean the way a job does it. */
async function kept({ judged = true } = {}): Promise<string> {
  const fileId = newId();
  expect(await keepBytes(ws.db, me, { fileId, name: 'secretname.txt', bytes: TEXT })).toEqual({
    ok: true,
  });
  if (judged) expect(await scan(fileId)).toBe('clean');
  return fileId;
}

/** A change of the caller, as the job that attaches writes one; `begun` runs before its effect. */
const inChange = <T>(
  apply: (tx: TenantWriteTx) => Promise<T>,
  {
    action = 'test.change',
    begun = async () => {},
  }: { action?: string; begun?: () => Promise<void> } = {},
): Promise<T> =>
  commitChange(ws.db, {
    actor: me,
    action,
    object: { kind: 'test', id: newId() },
    authorize: begun,
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.noise', payload: {} }],
  });
const RELEASE = 'test.release';
const release = (ids: string[], begun?: () => Promise<void>) =>
  inChange((tx) => releaseForAttach(tx, ids, person.userId), {
    action: RELEASE,
    ...(begun ? { begun } : {}),
  });

/** A file kept, judged clean and released. */
async function released(): Promise<string> {
  const id = await kept();
  expect(await release([id])).toBe(1);
  return id;
}

const deal = (): Promise<RecordRow> =>
  store.create(DEAL, { values: { [NAME]: `Kept ${newId().slice(-6)}`, [STAGE]: 'lead' } });
/** The ordinary save: `ids` become the value of the attachment field. */
const save = (row: RecordRow, ids: string[]) =>
  store.update(DEAL, row.id, { expectedVersion: row.version, values: { [FILES]: ids } });
const filesOf = async (row: RecordRow) => (await store.get(DEAL, row.id))?.values[FILES] ?? [];
const unknownFile = { issues: [{ path: FILES, code: 'unknown_file' }] };

/** The audit rows and events that name the file, as text. */
async function writesAbout(id: string): Promise<{ audit: string[]; outbox: string[] }> {
  const audit = await inTenant<{ row: string }>(
    `select row_to_json(a)::text as row from tenant.audit_log a
      where action like 'file.%' order by at, id`,
  );
  const outbox = await inTenant<{ row: string }>(
    `select json_build_object('topic', topic, 'payload', payload)::text as row
       from tenant.outbox where topic like 'files.%' order by created_at, id`,
  );
  const about = (rows: { row: string }[]) => rows.map((r) => r.row).filter((r) => r.includes(id));
  return { audit: about(audit), outbox: about(outbox) };
}

/** Waits until the transaction of backend `pid` keeps another one waiting. */
const untilBlocked = (pid: number): Promise<void> =>
  withConn('admin', 'tenant', async (c) => {
    await vi.waitFor(
      async () => {
        const [row] = await c.query<{ n: number }>(
          'select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
          [pid],
        );
        expect(row?.n).toBeGreaterThan(0);
      },
      { timeout: 10_000, interval: 20 },
    );
  });

/**
 * Two real transactions that meet: `first` stops before the commit of its change `action`, `second`
 * starts and has to wait for it, then `first` commits. Answers how both calls ended.
 */
async function meet<A, B>(action: string, first: () => Promise<A>, second: () => Promise<B>) {
  let go = () => {};
  const gate = new Promise<void>((resolve) => {
    go = resolve;
  });
  const pid = new Promise<number>((resolve) => {
    seam.inside.set(action, async (tx) => {
      const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      resolve(row?.pid as number);
      await gate;
    });
  });
  const one = Promise.allSettled([first()]);
  try {
    const holder = await Promise.race([pid, one.then(() => null)]);
    if (holder === null) throw new Error(`the first call never reached "${action}"`);
    const two = Promise.allSettled([second()]);
    await untilBlocked(holder);
    go();
    return { first: (await one)[0], second: (await two)[0] };
  } finally {
    go();
  }
}
const fulfilled = <T>(value: T) => ({ status: 'fulfilled', value });

// ---------- one after the other ----------

describe('a kept file on its way to a record', () => {
  it('kept, judged, released and saved: the record holds it and files.download gives its link', async () => {
    const row = await deal();
    const id = await kept();
    // Control: the same save before the release is refused.
    await expect(save(row, [id])).rejects.toMatchObject(unknownFile);
    expect(await release([id])).toBe(1);
    const saved = await save(row, [id]);
    expect(saved.values[FILES]).toEqual([id]);
    expect(await rowOf(id)).toMatchObject({
      kind: 'attachment',
      status: 'clean',
      type_id: DEAL,
      record_id: row.id,
      field_id: FILES,
      detached_at: null,
      deleted_at: null,
    });

    const link = await app.as(person.session, ws.host).call('files.download', {
      typeId: DEAL,
      recordId: row.id,
      fieldId: FILES,
      fileId: id,
    });
    expect(link.status, JSON.stringify(link.data)).toBe(200);
    const { url } = link.data as { url: string };
    const got = await app.fetch(new Request(new URL(url, `https://${ws.host}`)));
    expect(got.status).toBe(200);
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(TEXT);

    // The clean-up of a job that runs again changes nothing now.
    const held = await rowOf(id);
    await back(id);
    await drop(id);
    expect(await rowOf(id)).toEqual(held);
    expect(await storedOf(id)).toEqual(TEXT);
  });

  it.each<[string, (row: RecordRow, id: string) => Promise<unknown>, object]>([
    [
      'another save changed the field meanwhile',
      async (row, id) => {
        await save(row, [await released()]);
        return save(row, [id]);
      },
      { code: 'CONFLICT' },
    ],
    [
      'another file of the value is refused, so its claim is rolled back',
      (row, id) => save(row, [id, newId()]),
      unknownFile,
    ],
  ])(
    'a save that fails (%s), then takeBack, then dropKept: no bytes',
    async (_why, fail, error) => {
      const [row, id] = [await deal(), await released()];
      await expect(fail(row, id)).rejects.toMatchObject(error);
      // Control: a released file is no kept file, so without takeBack its bytes would stay.
      await drop(id);
      expect(await storedOf(id)).toEqual(TEXT);
      await back(id);
      expect(await rowOf(id)).toMatchObject({ kind: 'intake_file', status: 'clean' });
      await drop(id);
      expect(await storedOf(id)).toBeNull();
      expect((await rowOf(id)).deleted_at).not.toBeNull();
      expect(await filesOf(row)).not.toContain(id);
    },
  );

  it('a file taken back can be released and saved again', async () => {
    const row = await deal();
    const id = await released();
    await back(id);
    await expect(save(row, [id])).rejects.toMatchObject(unknownFile);
    expect(await release([id])).toBe(1);
    expect((await save(row, [id])).values[FILES]).toEqual([id]);
  });

  it('releaseForAttach counts the files it changed; other ids and repeats add nothing', async () => {
    const [one, two, scanning] = [await kept(), await kept(), await kept({ judged: false })];
    expect(await release([one, one, two, scanning, newId(), 'no-id'])).toBe(2);
    expect((await rowOf(scanning)).kind).toBe('intake_file');
    expect(await release([one, two])).toBe(0);
    expect(await release([])).toBe(0);
  });
});

describe('takeBack', () => {
  it('takes back the unclaimed files only, in one change that names their ids and nothing more', async () => {
    const row = await deal();
    const [claimed, one, two] = [await released(), await released(), await released()];
    await save(row, [claimed]);
    const before = await rowOf(one);
    await back(claimed, one, two, one, newId(), 'no-id');
    // Only the kind changed.
    expect(await rowOf(one)).toEqual({ ...before, kind: 'intake_file' });
    expect((await rowOf(two)).kind).toBe('intake_file');
    expect((await rowOf(claimed)).kind).toBe('attachment');
    const { audit, outbox } = await writesAbout(one);
    expect(JSON.parse(audit.at(-1) as string)).toMatchObject({
      action: 'file.keep.take_back',
      actor_user_id: person.userId,
      object_id: ws.tenantId,
      detail: { fileIds: expect.arrayContaining([one, two]) },
    });
    const event = JSON.parse(outbox.at(-1) as string);
    expect(event.topic).toBe('files.kept.taken_back');
    expect(event.payload.fileIds.toSorted()).toEqual([one, two].toSorted());
    expect([...audit, ...outbox].join()).not.toContain('secretname');
  });

  it('with nothing to take back it resolves and writes nothing', async () => {
    const id = await kept();
    const before = [await rowOf(id), await writesAbout('')];
    expect(await back(id, newId())).toBeUndefined();
    expect(await back('no-id')).toBeUndefined();
    expect(await back()).toBeUndefined();
    expect([await rowOf(id), await writesAbout('')]).toEqual(before);
  });

  it('throws without a person', async () => {
    const id = await released();
    const nobody: Actor = { userId: null, staffId: null, requestId: newId() };
    await expect(takeBack(ws.db, nobody, [id])).rejects.toThrow('the actor must be a person');
    await expect(takeBack(ws.db, nobody, [])).rejects.toThrow('the actor must be a person');
    expect((await rowOf(id)).kind).toBe('attachment');
  });
});

describe('takeBack of files it must leave alone', () => {
  /** Uploads as the product does (start, the link, complete, the scan job): clean, unattached. */
  async function uploadedByHand(): Promise<string> {
    const client = app.as(person.session, ws.host);
    const started = await client.call('files.uploadStart', {
      name: 'by-hand.txt',
      size: TEXT.byteLength,
      contentType: 'text/plain',
      sha256: sha256Hex(TEXT),
    });
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    const { fileId, upload } = started.data as {
      fileId: string;
      upload: { url: string; method: string; headers: Record<string, string> };
    };
    const put = await app.fetch(
      new Request(new URL(upload.url, `https://${ws.host}`), {
        method: upload.method,
        headers: upload.headers,
        body: TEXT as BodyInit,
      }),
    );
    expect(put.status).toBe(200);
    expect((await client.call('files.uploadComplete', { fileId })).status).toBe(200);
    await scanUpload(contextOf(FILES_SCAN_JOB, ws.db, { fileId }));
    return fileId;
  }

  /** The file of a finished print output of the person. */
  async function printed(): Promise<{ outputId: string; fileId: string }> {
    const userId = person.userId;
    const output = await inChange((tx) =>
      createOutput(tx, { userId, pageId: newId(), lang: 'en', permVersion: 1 }),
    );
    const claimed = await inChange((tx) => claimOutput(tx, { outputId: output.id, userId }));
    const fileId = claimed?.fileId as string;
    const file = await storeOutputFile(ws.tenantId, fileId, TEXT, 'application/pdf', 'out.pdf');
    await inChange((tx) => finishOutput(tx, { outputId: output.id, userId, file }));
    return { outputId: output.id, fileId };
  }

  it.each<[string, () => Promise<string>, object]>([
    [
      'a hand upload',
      uploadedByHand,
      { kind: 'attachment', status: 'clean', record_id: null, scanned_at: expect.any(String) },
    ],
    [
      'a print output',
      async () => (await printed()).fileId,
      { kind: 'print_output', status: 'clean', record_id: null, scanned_at: null },
    ],
    [
      'a print output on its way to a record',
      async () => {
        const ref = await printed();
        await attachStart(ws.db, me, { ...ref, userId: person.userId });
        return ref.fileId;
      },
      { kind: 'attachment', status: 'clean', record_id: null, scanned_at: null },
    ],
    [
      'a detached file',
      async () => {
        const id = await released();
        const saved = await save(await deal(), [id]);
        await save(saved, []);
        return id;
      },
      { kind: 'attachment', status: 'clean', detached_at: expect.any(String) },
    ],
  ])('%s stays as it is, and dropKept leaves its bytes', async (_name, make, state) => {
    const id = await make();
    const before = await rowOf(id);
    expect(before).toMatchObject({ uploaded_by: person.userId, deleted_at: null, ...state });
    // Control: a released file beside it goes back.
    const mine = await released();
    await back(id, mine);
    expect((await rowOf(mine)).kind).toBe('intake_file');
    await drop(id, mine);
    expect(await rowOf(id)).toEqual(before);
    expect(await storedOf(id)).toEqual(TEXT);
    expect(await storedOf(mine)).toBeNull();
  });
});

it('files.sweep leaves a released file alone for 24 hours after its release, however old it is', async () => {
  const sweep = () => sweepFiles(contextOf(FILES_SWEEP_JOB, ws.db, undefined));
  const [id, control] = [await kept(), await released()];
  await age(id, 30);
  expect(await release([id])).toBe(1);
  await age(control, 30);
  await sweep();
  expect(await rowOf(id)).toMatchObject({ kind: 'attachment', deleted_at: null });
  expect(await storedOf(id)).toEqual(TEXT);
  // Control: an attachment that old, which no record claimed, was swept in the same run.
  expect((await rowOf(control)).deleted_at).not.toBeNull();
  expect(await storedOf(control)).toBeNull();
  await age(id, 23);
  await sweep();
  expect(await storedOf(id)).toEqual(TEXT);
  await age(id, 25);
  await sweep();
  expect(await storedOf(id)).toBeNull();
});

// ---------- transactions that meet ----------

describe('a claim and takeBack at the same moment', () => {
  it('the claim first: takeBack waits, then leaves the file to the record', async () => {
    const row = await deal();
    const id = await released();
    const ended = await meet(
      'record.update',
      () => save(row, [id]),
      () => back(id),
    );
    expect(ended.first.status).toBe('fulfilled');
    expect(ended.second).toEqual(fulfilled(undefined));
    expect(await rowOf(id)).toMatchObject({ kind: 'attachment', record_id: row.id });
    expect(await filesOf(row)).toEqual([id]);
    await drop(id);
    expect(await storedOf(id)).toEqual(TEXT);
  });

  it('takeBack first: the save waits, then is refused, and the file is a kept one', async () => {
    const row = await deal();
    const id = await released();
    const ended = await meet(
      'file.keep.take_back',
      () => back(id),
      () => save(row, [id]),
    );
    expect(ended.first).toEqual(fulfilled(undefined));
    expect(ended.second).toMatchObject({ status: 'rejected', reason: unknownFile });
    expect(await rowOf(id)).toMatchObject({ kind: 'intake_file', record_id: null });
    expect(await filesOf(row)).not.toContain(id);
  });
});

describe('a release and dropKept at the same moment', () => {
  it('the release first: dropKept waits, then leaves row and bytes', async () => {
    const id = await kept();
    const ended = await meet(
      RELEASE,
      () => release([id]),
      () => drop(id),
    );
    expect(ended).toEqual({ first: fulfilled(1), second: fulfilled(undefined) });
    expect(await rowOf(id)).toMatchObject({ kind: 'attachment', deleted_at: null });
    expect(await storedOf(id)).toEqual(TEXT);
    expect((await save(await deal(), [id])).values[FILES]).toEqual([id]);
  });

  it('dropKept first: the release waits, then changes nothing, and the bytes are gone', async () => {
    const id = await kept();
    const ended = await meet(
      'file.keep.drop',
      () => drop(id),
      () => release([id]),
    );
    expect(ended).toEqual({ first: fulfilled(undefined), second: fulfilled(0) });
    const row = await rowOf(id);
    expect(row.kind).toBe('intake_file');
    expect(row.deleted_at).not.toBeNull();
    expect(await storedOf(id)).toBeNull();
  });
});

describe('a release and the verdict of the scan at the same moment', () => {
  /** A release in a new transaction changes the file, and `takeBack` can undo it. */
  async function expectReleasable(id: string): Promise<void> {
    expect(await rowOf(id)).toMatchObject({ kind: 'intake_file', status: 'clean' });
    expect(await release([id])).toBe(1);
    const row = await rowOf(id);
    expect(row.kind).toBe('attachment');
    expect(Date.parse(row.created_at)).toBeGreaterThanOrEqual(Date.parse(row.scanned_at as string));
    await back(id);
    expect((await rowOf(id)).kind).toBe('intake_file');
  }

  it('a release that began before the verdict, which it then sees: 0; in a new transaction: 1', async () => {
    const id = await kept({ judged: false });
    let seen: unknown;
    const count = await inChange(
      async (tx) => {
        [seen] = await tx.query(
          `select status, scanned_at > now() as later from tenant.file_objects
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id],
        );
        return releaseForAttach(tx, [id], person.userId);
      },
      { begun: async () => expect(await scan(id)).toBe('clean') },
    );
    expect(seen).toEqual({ status: 'clean', later: true });
    expect(count).toBe(0);
    await expectReleasable(id);
  });

  it('a verdict that is not committed when the release runs: 0; in a new transaction: 1', async () => {
    const id = await kept({ judged: false });
    let count: number | undefined;
    seam.inside.set('file.keep.scan', async () => {
      count = await release([id]);
    });
    expect(await scan(id)).toBe('clean');
    expect(count).toBe(0);
    await expectReleasable(id);
  });
});
