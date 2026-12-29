// `keepBytes`, `scanKept` and `dropKept` (track TIMPFB, step TIMPFBS03; docs/design/part-40-settings.md
// 4.2) where calls meet: a call is held at a named point while the file goes on without it. The
// attack cases with files that are not the caller's are in `test/isolation/kept-files.test.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import {
  type Actor,
  type Change,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import {
  MAX_ATTACHMENT_BYTES,
  type ObjectRef,
  type ObjectStore,
  objectStore,
} from '../../src/adapters/object-store.ts';
import type * as ScanModule from '../../src/adapters/scan.ts';
import { EICAR_TEST_STRING, type ScanResult } from '../../src/adapters/scan.ts';
import { DETECT_BYTES } from '../../src/files/detect.ts';
import { dropKept, INTAKE_FILE_KIND, keepBytes, scanKept } from '../../src/kept-files/keep.ts';
import { MAX_UPLOADING_PER_USER } from '../../src/procedures/files.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { fileState, hasBytes, inTenant, writesOf } from '../files/jobs-support.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// ---------- the seams ----------

/** Where a call can be held; `commit` stands for a change of `keep.ts`, by its audit action. */
type Point =
  | `before ${string}` // before the change `<action>` begins
  | `inside ${string}` // its statement ran, its transaction is open
  | `after ${string}` // it is committed
  | 'before write'
  | 'after write';

const seam = vi.hoisted(() => ({
  /** What happens at a point, once; `inside` a change it gets the transaction. */
  at: new Map<string, (tx?: TenantWriteTx) => Promise<unknown>>(),
  writes: [] as { fileId: string; contentType: string; bytes: Uint8Array }[],
  reads: [] as string[],
  scans: [] as string[],
  /** Transactions open now, and how many were when the scanner was asked. */
  open: 0,
  openWhenAsked: [] as number[],
  /** The scanner; null: the real one. */
  scan: null as ((ref: { fileId: string }) => Promise<unknown>) | null,
  /** The store keeps no hash (`ObjectStat.sha256` is optional). */
  noHash: false,
  /** Ids the store fails to write or to remove, and `stat` as a whole. */
  failing: { write: new Set<string>(), remove: new Set<string>(), stat: false },
}));

const reach = vi.hoisted(() => async (point: string, tx?: TenantWriteTx): Promise<void> => {
  const then = seam.at.get(point);
  seam.at.delete(point);
  await then?.(tx);
});

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: async <T>(db: TenantDb, change: Change<T>): Promise<T> => {
      await reach(`before ${change.action}`);
      seam.open += 1;
      let result: T;
      try {
        result = await real.commitChange(db, {
          ...change,
          apply: async (tx) => {
            const out = await change.apply(tx);
            await reach(`inside ${change.action}`, tx);
            return out;
          },
        });
      } finally {
        seam.open -= 1;
      }
      await reach(`after ${change.action}`);
      return result;
    },
  };
});

vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  const refuse = (what: string) => {
    throw new real.ObjectStoreError('store_failed', `${what} refused`);
  };
  return {
    ...real,
    objectStore: (): ObjectStoreModule.ObjectStore | null => {
      const store = real.objectStore();
      if (!store) return null;
      return {
        ...store,
        async write(input) {
          await reach('before write');
          const { fileId, contentType, bytes } = input;
          seam.writes.push({ fileId, contentType, bytes });
          if (seam.failing.write.has(fileId)) refuse('write');
          await store.write(input);
          await reach('after write');
        },
        async stat(ref) {
          if (seam.failing.stat) refuse('stat');
          const stat = await store.stat(ref);
          if (!stat || !seam.noHash) return stat;
          return { size: stat.size, contentType: stat.contentType };
        },
        read(ref) {
          seam.reads.push(ref.fileId);
          return store.read(ref);
        },
        async remove(ref) {
          if (seam.failing.remove.has(ref.fileId)) refuse('remove');
          await store.remove(ref);
        },
      };
    },
  };
});

vi.mock('../../src/adapters/scan.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ScanModule>();
  return {
    ...real,
    scanFile: async (ref: ObjectRef): Promise<ScanResult> => {
      seam.scans.push(ref.fileId);
      seam.openWhenAsked.push(seam.open);
      return seam.scan ? ((await seam.scan(ref)) as ScanResult) : real.scanFile(ref);
    },
  };
});

/** Does `then` the first time a call reaches `point`. */
const at = (point: Point, then: (tx?: TenantWriteTx) => Promise<unknown>): void => {
  seam.at.set(point, then);
};

// ---------- the workspace ----------

let tenant: TestTenant;
let other: TestTenant;
let db: TenantDb;
let store: ObjectStore;
const PERSON = newId();
const actorOf = (userId: string | null): Actor => ({ userId, staffId: null, requestId: newId() });
const me = actorOf(PERSON);

beforeAll(async () => {
  tenant = await createTestTenant();
  other = await createTestTenant();
  db = getTenantDb(tenant.tenantId);
  const read = db.read.bind(db);
  vi.spyOn(db, 'read').mockImplementation(async (fn) => {
    seam.open += 1;
    try {
      return await read(fn);
    } finally {
      seam.open -= 1;
    }
  });
}, 60_000);
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
  await purgeTenant(other.tenantId);
});
beforeEach(() => {
  useLocalStore();
  store = objectStore() as ObjectStore;
  seam.at.clear();
  for (const list of [seam.writes, seam.reads, seam.scans, seam.openWhenAsked]) list.length = 0;
  seam.scan = null;
  seam.noHash = false;
  seam.failing = { write: new Set(), remove: new Set(), stat: false };
});
afterEach(() => {
  // A point no call reached would make a test prove nothing.
  expect([...seam.at.keys()], 'points never reached').toEqual([]);
  vi.unstubAllEnvs();
});

const TEXT = bytesOf('the bytes of the first call');
/** Of the same size, so only the hash tells the two apart. */
const OTHER = bytesOf('THE BYTES OF THE FIRST CALL');
const EICAR = bytesOf(`head ${EICAR_TEST_STRING} tail`);
const taken = { ok: false, reason: 'taken' };
const ok = { ok: true };

const keep = (fileId: string, bytes: Uint8Array = TEXT, name = 'note.txt', actor = me) =>
  keepBytes(db, actor, { fileId, name, bytes });
const scan = (fileId: string) => scanKept(db, me, fileId);
const drop = (...fileIds: string[]) => dropKept(db, me, fileIds);

/** The columns of a file these tests look at. */
interface Row {
  kind: string;
  name: string;
  content_type: string;
  size: number;
  sha256: string;
  status: string;
  scanned: boolean;
  scan_detail: string | null;
  uploaded_by: string;
  record_id: string | null;
  deleted: boolean;
}
const rowsOf = (fileId: string) =>
  inTenant<Row>(
    tenant,
    `select kind, name, content_type, size::int as size, sha256, status,
            scanned_at is not null as scanned, scan_detail, uploaded_by::text as uploaded_by,
            record_id::text as record_id, deleted_at is not null as deleted
       from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
    [tenant.tenantId, fileId],
  );
const rowOf = async (fileId: string): Promise<Row> => (await rowsOf(fileId))[0] as Row;
/** Sets columns of a file by hand. */
const set = (fileId: string, columns: string) =>
  inTenant(
    tenant,
    `update tenant.file_objects set ${columns} where tenant_id = $1::uuid and id = $2::uuid`,
    [tenant.tenantId, fileId],
  );
const age = (fileId: string, interval: string) =>
  set(fileId, `created_at = now() - interval '${interval}'`);

/** As `releaseForAttach` does. */
const RELEASE = `update tenant.file_objects set kind = 'attachment', created_at = now()
  where tenant_id = $1::uuid and id = $2::uuid and kind = 'intake_file' and status = 'clean'
    and record_id is null and deleted_at is null`;
const release = (fileId: string) => inTenant(tenant, RELEASE, [tenant.tenantId, fileId]);
/** As `claimFiles` does (`packages/records/src/store/attachments.ts`). */
const claim = (fileId: string) =>
  inTenant(
    tenant,
    `update tenant.file_objects
        set type_id = $3::uuid, record_id = $4::uuid, field_id = $5::uuid, attached_at = now(),
            detached_at = null
      where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment' and record_id is null
        and deleted_at is null and status in ('scanning', 'clean')`,
    [tenant.tenantId, fileId, newId(), newId(), newId()],
  );

const stored = (fileId: string) => store.read({ tenantId: tenant.tenantId, fileId });
const has = (fileId: string) => hasBytes(store, tenant, fileId);
/** Puts bytes in the store past every rule, not counted as a write of a call. */
async function put(fileId: string, bytes: Uint8Array): Promise<void> {
  await store.write({ tenantId: tenant.tenantId, fileId, contentType: 'text/plain', bytes });
  seam.writes.length = 0;
}

/** A kept file in a state the functions themselves lead to; answers its id. */
async function file(
  status: 'uploading' | 'scanning' | 'clean' | 'infected' | 'failed' = 'clean',
  bytes: Uint8Array = TEXT,
): Promise<string> {
  const id = newId();
  expect(await keep(id, bytes)).toEqual(ok);
  if (status !== 'scanning') await set(id, `status = '${status}'`);
  seam.writes.length = 0;
  return id;
}

/** Waits until the transaction of backend `pid` keeps another one waiting. */
async function untilBlocked(pid: number): Promise<void> {
  await withConn('admin', tenant.target, async (c) => {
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
}

// ---------- keepBytes ----------

describe('keepBytes, one call', () => {
  it('stores the bytes and leaves the file scanning, a row of its kind, person, size and hash', async () => {
    const id = newId();
    expect(await keep(id, TEXT, 'a/b/\u202enote.TXT ')).toEqual(ok);
    expect(await rowsOf(id)).toEqual([
      {
        kind: INTAKE_FILE_KIND,
        name: 'note.TXT',
        content_type: 'text/plain',
        size: TEXT.byteLength,
        sha256: sha256Hex(TEXT),
        status: 'scanning',
        scanned: false,
        scan_detail: null,
        uploaded_by: PERSON,
        record_id: null,
        deleted: false,
      },
    ]);
    expect(await stored(id)).toEqual(TEXT);
  });

  it('refuses before any write: empty, too large, a type that is none or not the name’s', async () => {
    const before = await writesOf(tenant);
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const [name, bytes, reason] of [
      ['note.txt', new Uint8Array(0), 'empty'],
      ['note.txt', new Uint8Array(MAX_ATTACHMENT_BYTES + 1).fill(97), 'file_size'],
      ['note.exe', TEXT, 'file_type'],
      ['note', TEXT, 'file_type'],
      ['', TEXT, 'file_type'],
      ['note.pdf', TEXT, 'file_type'],
      ['note.txt', png, 'file_type'],
      ['note.txt', Uint8Array.from([97, 0, 98]), 'file_type'],
    ] as const) {
      const id = newId();
      expect(await keep(id, bytes, name), name).toEqual({ ok: false, reason });
      expect(await rowsOf(id)).toEqual([]);
    }
    expect(seam.writes).toEqual([]);
    expect(await writesOf(tenant)).toEqual(before);
    // Control: the largest file is kept.
    expect(await keep(newId(), new Uint8Array(MAX_ATTACHMENT_BYTES).fill(97))).toEqual(ok);
  });

  it('takes a text file whose 4,096th byte cuts a character, and refuses one that ends in a cut character', async () => {
    const cut = bytesOf(`${'a'.repeat(DETECT_BYTES - 1)}é and more`);
    expect(cut[DETECT_BYTES - 1]).toBe(0xc3);
    expect(await keep(newId(), cut)).toEqual(ok);
    // The whole file, of exactly 4,096 bytes: nothing follows that could complete the character.
    expect(await keep(newId(), cut.slice(0, DETECT_BYTES))).toEqual({
      ok: false,
      reason: 'file_type',
    });
  });

  it('throws without a person, with an id that is none, and without a store before the row', async () => {
    const id = newId();
    for (const call of [
      () => keep(id, TEXT, 'note.txt', actorOf(null)),
      () => scanKept(db, actorOf(null), id),
      () => dropKept(db, actorOf(null), [id]),
    ]) {
      await expect(call()).rejects.toThrow('the actor must be a person');
    }
    await expect(keep('no-id')).rejects.toThrow('the file id');
    vi.stubEnv('NODE_ENV', 'production');
    expect(objectStore()).toBeNull();
    await expect(keep(id)).rejects.toThrow('no object store is configured');
    expect(await rowsOf(id)).toEqual([]);
  });

  it('writes ids, size, type and status to the audit log and the outbox, never the name or the bytes', async () => {
    const id = newId();
    const dropped = newId();
    expect(await keep(id, bytesOf('secretcontent'), 'secretname.txt')).toEqual(ok);
    expect(await scan(id)).toBe('clean');
    expect(await keep(dropped, EICAR, 'secretname.txt')).toEqual(ok);
    expect(await scan(dropped)).toBe('infected');
    await drop(id);
    const { audit, outbox } = await writesOf(tenant);
    const about = (rows: unknown[]) =>
      rows.map((r) => JSON.stringify(r)).filter((r) => r.includes(id) || r.includes(dropped));
    expect(about(audit)).toHaveLength(8);
    expect(about(outbox)).toHaveLength(8);
    expect([...about(audit), ...about(outbox)].join()).not.toMatch(/secret|EICAR/);
  });
});

describe('keepBytes, the same call again', () => {
  it('twice: ok, one row, one write, nothing more in the audit log', async () => {
    const id = newId();
    expect(await keep(id)).toEqual(ok);
    const before = await writesOf(tenant);
    expect(await keep(id)).toEqual(ok);
    expect(await rowsOf(id)).toHaveLength(1);
    expect(seam.writes).toHaveLength(1);
    expect(await writesOf(tenant)).toEqual(before);
  });

  it('two at once: both ok, one row, one object', async () => {
    const id = newId();
    expect(await Promise.all([keep(id), keep(id)])).toEqual([ok, ok]);
    expect(await rowsOf(id)).toHaveLength(1);
    expect(await rowOf(id)).toMatchObject({ status: 'scanning', sha256: sha256Hex(TEXT) });
    expect(await stored(id)).toEqual(TEXT);
    expect(await scan(id)).toBe('clean');
  });

  it('after a cut: writes again, with the content type of the row', async () => {
    const id = newId();
    seam.failing.write.add(id);
    await expect(keep(id)).rejects.toThrow('write refused');
    expect(await rowOf(id)).toMatchObject({ status: 'uploading' });
    seam.failing.write.clear();
    expect(await keep(id, TEXT, 'note.csv')).toEqual(ok);
    expect(seam.writes.map((w) => w.contentType)).toEqual(['text/plain', 'text/plain']);
    expect(await rowOf(id)).toMatchObject({ status: 'scanning', content_type: 'text/plain' });
  });

  it.each([
    ['uploading', false, true, 1],
    ['scanning', false, true, 0],
    ['clean', false, true, 0],
    ['infected', false, false, 0],
    ['failed', false, false, 0],
    ['uploading', true, false, 0],
    ['scanning', true, false, 0],
    ['clean', true, false, 0],
    ['infected', true, false, 0],
    ['failed', true, false, 0],
  ] as const)(
    'an own %s file (deleted: %s), same bytes: ok %s, %i writes; other bytes, another person: taken',
    async (status, deleted, isOk, writes) => {
      const id = await file(status);
      if (deleted) await set(id, 'deleted_at = now()');
      const before = await rowOf(id);
      expect(await keep(id, OTHER)).toEqual(taken);
      expect(await keep(id, TEXT, 'note.txt', actorOf(newId()))).toEqual(taken);
      expect(seam.writes).toEqual([]);
      expect(await rowOf(id)).toEqual(before);
      expect(await keep(id)).toEqual(isOk ? ok : taken);
      expect(seam.writes).toHaveLength(writes);
      expect(await rowOf(id)).toEqual(writes ? { ...before, status: 'scanning' } : before);
    },
  );
});

describe('keepBytes held around its write while the file goes on', () => {
  /** What another run does with the file; `bytes` are those of both runs. */
  const finish = async (id: string, bytes: Uint8Array) => expect(await keep(id, bytes)).toEqual(ok);
  const MEANWHILE: [string, Uint8Array, (id: string) => Promise<void>, Partial<Row>][] = [
    [
      'stored by another run',
      TEXT,
      (id) => finish(id, TEXT),
      { kind: 'intake_file', status: 'scanning' },
    ],
    [
      'scanned clean',
      TEXT,
      async (id) => {
        await finish(id, TEXT);
        expect(await scan(id)).toBe('clean');
      },
      { kind: 'intake_file', status: 'clean' },
    ],
    [
      'released',
      TEXT,
      async (id) => {
        await finish(id, TEXT);
        expect(await scan(id)).toBe('clean');
        await release(id);
      },
      { kind: 'attachment', status: 'clean', record_id: null },
    ],
    [
      'released and claimed',
      TEXT,
      async (id) => {
        await finish(id, TEXT);
        expect(await scan(id)).toBe('clean');
        await release(id);
        await claim(id);
      },
      { kind: 'attachment', status: 'clean', record_id: expect.any(String) as unknown as string },
    ],
    [
      'judged infected',
      EICAR,
      async (id) => {
        await finish(id, EICAR);
        expect(await scan(id)).toBe('infected');
      },
      { kind: 'intake_file', status: 'infected', deleted: true },
    ],
    [
      'judged infected, its bytes not removed yet',
      EICAR,
      async (id) => {
        await finish(id, EICAR);
        await set(id, `status = 'infected'`);
      },
      { kind: 'intake_file', status: 'infected', deleted: false },
    ],
    [
      'judged failed',
      TEXT,
      async (id) => {
        await age(id, '25 hours');
        expect(await scan(id)).toBe('failed');
      },
      { kind: 'intake_file', status: 'failed', deleted: true },
    ],
    ['dropped', TEXT, (id) => drop(id), { kind: 'intake_file', status: 'failed', deleted: true }],
    [
      'marked deleted while it is uploading',
      TEXT,
      async (id) => {
        await set(id, 'deleted_at = now()');
      },
      { kind: 'intake_file', status: 'uploading', deleted: true },
    ],
    [
      'stored and dropped',
      TEXT,
      async (id) => {
        await finish(id, TEXT);
        await drop(id);
      },
      { kind: 'intake_file', status: 'scanning', deleted: true },
    ],
  ];

  // `after write` is between steps 3 and 4; `before write` lets the bytes arrive last of all.
  const POINTS = ['after write', 'before write'] as const;
  it.each(POINTS.flatMap((point) => MEANWHILE.map((m) => [point, ...m] as const)))(
    '%s, meanwhile %s',
    async (point, _name, bytes, meanwhile, row) => {
      const id = newId();
      at(point, () => meanwhile(id));
      const bad = row.deleted === true || row.status === 'infected';
      expect(await keep(id, bytes)).toEqual(bad ? taken : ok);
      expect(await rowOf(id)).toMatchObject(row);
      expect(await stored(id)).toEqual(bad ? null : bytes);
    },
  );

  it.each([
    ["another person's", `status = 'scanning', uploaded_by = '${newId()}'`],
    ["another person's, still uploading", `uploaded_by = '${newId()}'`],
    ['of another kind', `status = 'clean', kind = 'logo'`],
    ['of another kind, still uploading', `kind = 'logo'`],
  ])('after write, meanwhile %s: taken, the bytes stay', async (_name, columns) => {
    const id = newId();
    let before: Row | undefined;
    at('after write', async () => {
      await set(id, columns);
      before = await rowOf(id);
    });
    expect(await keep(id)).toEqual(taken);
    expect(await rowOf(id)).toEqual(before);
    expect(await has(id)).toBe(true);
  });
});

describe('two calls of keepBytes with one id and different bytes', () => {
  /** One row and one object, both of `winner`, and every write carried its bytes. */
  async function expectOnly(id: string, winner: Uint8Array): Promise<void> {
    const rows = await rowsOf(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ size: winner.byteLength, sha256: sha256Hex(winner) });
    expect(seam.writes.map((w) => sha256Hex(w.bytes))).toEqual([sha256Hex(winner)]);
    expect(sha256Hex((await stored(id)) as Uint8Array)).toBe(rows[0]?.sha256);
  }

  it('the second before the insert of the first: the second wins', async () => {
    const id = newId();
    at('before file.keep.start', async () => expect(await keep(id, OTHER)).toEqual(ok));
    expect(await keep(id)).toEqual(taken);
    await expectOnly(id, OTHER);
  });

  it('the second before the insert of the first commits: it waits, then is taken', async () => {
    const id = newId();
    let second: Promise<unknown> = Promise.resolve();
    at('inside file.keep.start', async (tx) => {
      const [first] = (await tx?.query<{ pid: number }>('select pg_backend_pid() as pid')) ?? [];
      second = keep(id, OTHER);
      await untilBlocked(first?.pid as number);
    });
    expect(await keep(id)).toEqual(ok);
    expect(await second).toEqual(taken);
    await expectOnly(id, TEXT);
  });

  it.each(['after file.keep.start', 'before write', 'after write', 'after file.keep'] as const)(
    'the second at "%s" of the first: taken',
    async (point) => {
      const id = newId();
      at(point, async () => expect(await keep(id, OTHER)).toEqual(taken));
      expect(await keep(id)).toEqual(ok);
      await expectOnly(id, TEXT);
      expect(await scan(id)).toBe('clean');
      await expectOnly(id, TEXT);
    },
  );

  it('the second after a clean verdict on the first: taken, the file stays clean', async () => {
    const id = newId();
    expect(await keep(id)).toEqual(ok);
    expect(await scan(id)).toBe('clean');
    expect(await keep(id, OTHER)).toEqual(taken);
    await expectOnly(id, TEXT);
    expect(await rowOf(id)).toMatchObject({ status: 'clean', deleted: false });
  });

  it.each(['before file.keep.start', 'before write'] as const)(
    'one call whose buffer the caller fills with other bytes "%s", the file clean and claimed by then: its own bytes are written',
    async (point) => {
      const id = newId();
      // A Buffer over shared memory, as a reader that reuses it for its next file hands one over.
      const reused = Buffer.from(TEXT);
      at(point, async () => {
        expect(await keep(id)).toEqual(ok);
        expect(await scan(id)).toBe('clean');
        await release(id);
        await claim(id);
        reused.set(OTHER);
      });
      // Before the insert the id is one of a claimed file by then; before the write it is ours.
      expect(await keep(id, reused)).toEqual(point === 'before write' ? ok : taken);
      expect(Buffer.from(OTHER).equals(reused), 'the buffer was reused').toBe(true);
      expect(await rowOf(id)).toMatchObject({ kind: 'attachment', status: 'clean' });
      expect(seam.writes.map((w) => sha256Hex(w.bytes))).toEqual(
        seam.writes.map(() => sha256Hex(TEXT)),
      );
      expect(await stored(id)).toEqual(TEXT);
    },
  );

  it('no update in src/kept-files sets size or sha256, and none deletes a row', () => {
    const folder = new URL('../../src/kept-files/', import.meta.url);
    const text = readdirSync(folder)
      .map((name) => readFileSync(new URL(name, folder), 'utf8'))
      .join('\n');
    const updates = [...text.matchAll(/\bupdate\s+tenant\.file_objects\b([^`]*)/gi)].map(
      ([, rest = '']) => rest.split(/\bwhere\b/i)[0] as string,
    );
    // Every statement was read: step 4, the verdict, the end of a removal and the drop.
    expect(updates.length).toBeGreaterThanOrEqual(4);
    expect(updates.filter((u) => /\bset\b/i.test(u))).toHaveLength(updates.length);
    for (const columns of updates) expect(columns).not.toMatch(/\b(?:size|sha256)\b/i);
    expect(text).not.toMatch(/\bdo\s+update\b|\bdelete\s+from\b/i);
  });
});

// ---------- scanKept ----------

describe('scanKept', () => {
  it('judges a clean file once, outside any transaction, and answers from the row after that', async () => {
    const id = await file('scanning');
    expect(await scan(id)).toBe('clean');
    expect(await rowOf(id)).toMatchObject({ status: 'clean', scanned: true, deleted: false });
    const before = await writesOf(tenant);
    expect(await scan(id)).toBe('clean');
    expect(seam.scans).toEqual([id]);
    expect(seam.openWhenAsked).toEqual([0]);
    expect(await writesOf(tenant)).toEqual(before);
  });

  it('sees an open transaction when there is one (control of the count above)', async () => {
    const seen: number[] = [];
    at('inside file.keep.start', async () => seen.push(seam.open));
    await keep(newId());
    await db.read(async () => seen.push(seam.open));
    expect(seen).toEqual([1, 1]);
    expect(seam.open).toBe(0);
  });

  it.each([
    ['clean', 'failed'],
    ['scanning', 'failed'],
    ['uploading', 'failed'],
    ['failed', 'failed'],
    ['infected', 'infected'],
  ] as const)('a deleted %s row: %s, nothing asked or written', async (status, answer) => {
    const id = await file(status);
    await set(id, 'deleted_at = now()');
    const before = [await rowOf(id), await writesOf(tenant)];
    expect(await scan(id)).toBe(answer);
    expect(seam.scans).toEqual([]);
    expect([await rowOf(id), await writesOf(tenant)]).toEqual(before);
  });

  it('an unknown, foreign or other-kind id: failed; a released file: clean; nothing written', async () => {
    const theirs = await file('scanning');
    await set(theirs, `uploaded_by = '${newId()}'`);
    const logo = await file('scanning');
    await set(logo, `kind = 'logo'`);
    const upload = await file('scanning');
    await set(upload, `kind = 'attachment'`);
    const deleted = await file();
    await set(deleted, `kind = 'attachment', deleted_at = now()`);
    const elsewhere = newId();
    const there = getTenantDb(other.tenantId);
    await keepBytes(there, me, { fileId: elsewhere, name: 'note.txt', bytes: TEXT });
    const released = await file();
    await release(released);
    const ids = [theirs, logo, upload, deleted, released];
    const before = [await Promise.all(ids.map(rowOf)), await writesOf(tenant)];
    for (const id of [newId(), 'no-id', theirs, logo, upload, deleted, elsewhere]) {
      expect(await scan(id), id).toBe('failed');
    }
    expect(await scan(released)).toBe('clean');
    expect(seam.scans).toEqual([]);
    expect([await Promise.all(ids.map(rowOf)), await writesOf(tenant)]).toEqual(before);
    expect(await fileState(other, elsewhere)).toMatchObject({ status: 'scanning' });
  });

  it('compares the bytes themselves when the store knows no hash', async () => {
    seam.noHash = true;
    const right = await file('scanning');
    expect(await scan(right)).toBe('clean');
    expect(seam.reads).toContain(right);
    const wrong = await file('scanning');
    await put(wrong, OTHER);
    seam.scans.length = 0;
    expect(await scan(wrong)).toBe('failed');
    expect(seam.scans).toEqual([]);
    expect(await rowOf(wrong)).toMatchObject({ status: 'failed', deleted: true });
    expect(await has(wrong)).toBe(false);
  });

  it('dropped while the scanner is asked: failed, whatever the verdict, no bytes', async () => {
    for (const verdict of ['clean', 'infected'] as const) {
      const id = await file('scanning');
      seam.scan = async () => {
        await drop(id);
        return { verdict };
      };
      expect(await scan(id)).toBe('failed');
      expect(await rowOf(id)).toMatchObject({ status: 'scanning', scanned: false, deleted: true });
      expect(await has(id)).toBe(false);
    }
  });

  it.each([
    ['clean', 'infected'],
    ['infected', 'clean'],
  ] as const)(
    'another scan said %s first, this one says %s: the row answers',
    async (first, late) => {
      const id = await file('scanning');
      seam.scan = async () => {
        seam.scan = async () => ({ verdict: first });
        expect(await scan(id)).toBe(first);
        return { verdict: late };
      };
      expect(await scan(id)).toBe(first);
      expect(await rowOf(id)).toMatchObject({ status: first, deleted: first === 'infected' });
      expect(await has(id)).toBe(first === 'clean');
    },
  );

  // The person and the kind stand in the update itself, not only in the read before the scanner.
  it.each([
    ["another person's", `uploaded_by = '${newId()}'`],
    ['of another kind', `kind = 'logo'`],
  ])('%s by the time of the verdict: failed, row and bytes as they are', async (_name, columns) => {
    for (const bytes of [TEXT, EICAR]) {
      const id = await file('scanning', bytes);
      let before: Row | undefined;
      at('before file.keep.scan', async () => {
        await set(id, columns);
        before = await rowOf(id);
      });
      expect(await scan(id)).toBe('failed');
      expect(await rowOf(id)).toEqual(before);
      expect(await has(id)).toBe(true);
    }
  });

  it.each([
    ['pending', async () => ({ verdict: 'pending' as const, detail: 'ACCESS_DENIED' })],
    [
      'throwing',
      async () => {
        throw new Error('scanner down');
      },
    ],
  ])('a %s scanner: asked again within 24 hours, failed after them', async (name, answer) => {
    seam.scan = answer;
    const id = await file('scanning');
    await age(id, '23 hours 59 minutes');
    const before = [await rowOf(id), await writesOf(tenant)];
    if (name === 'pending') expect(await scan(id)).toBe('pending');
    else await expect(scan(id)).rejects.toThrow('scanner down');
    expect([await rowOf(id), await writesOf(tenant)]).toEqual(before);
    expect(await has(id)).toBe(true);
    await age(id, '24 hours 1 minute');
    expect(await scan(id)).toBe('failed');
    expect(seam.scans).toEqual([id, id]);
    const row = await rowOf(id);
    expect(row).toMatchObject({ status: 'failed', scanned: true, deleted: true });
    expect(row.scan_detail).toMatch(/^no verdict within 24 hours/);
    expect(await has(id)).toBe(false);
  });

  it('a store that cannot be asked: its error within 24 hours, failed after them', async () => {
    seam.failing.stat = true;
    const id = await file('scanning');
    await expect(scan(id)).rejects.toThrow('stat refused');
    expect(await rowOf(id)).toMatchObject({ status: 'scanning', deleted: false });
    await age(id, '24 hours 1 minute');
    expect(await scan(id)).toBe('failed');
  });

  it('a verdict that comes after 24 hours still counts', async () => {
    const id = await file('scanning');
    await age(id, '30 hours');
    expect(await scan(id)).toBe('clean');
  });

  it('an uploading file: pending, failed without its bytes once 24 hours old', async () => {
    const id = await file('uploading');
    await age(id, '23 hours 59 minutes');
    expect(await scan(id)).toBe('pending');
    expect(await rowOf(id)).toMatchObject({ status: 'uploading', deleted: false });
    await age(id, '24 hours 1 minute');
    expect(await scan(id)).toBe('failed');
    expect(await rowOf(id)).toMatchObject({ status: 'failed', deleted: true });
    expect(await has(id)).toBe(false);
    expect(seam.scans).toEqual([]);
  });

  it('an uploading file 24 hours old that is stored at that moment is judged, not failed', async () => {
    const id = await file('uploading');
    await age(id, '25 hours');
    at('before file.keep.scan', async () => expect(await keep(id)).toEqual(ok));
    expect(await scan(id)).toBe('clean');
    expect(await rowOf(id)).toMatchObject({ status: 'clean', deleted: false });
    expect(await has(id)).toBe(true);
  });

  it('a store that fails to remove: the verdict stands, the next call finishes the removal', async () => {
    const id = await file('scanning', EICAR);
    seam.failing.remove.add(id);
    for (let n = 0; n < 2; n++) {
      await expect(scan(id)).rejects.toThrow('remove refused');
      expect(await rowOf(id)).toMatchObject({ status: 'infected', deleted: false });
      expect(await has(id)).toBe(true);
    }
    seam.failing.remove.clear();
    expect(await scan(id)).toBe('infected');
    expect(await rowOf(id)).toMatchObject({ status: 'infected', deleted: true });
    expect(await has(id)).toBe(false);
    expect(seam.scans).toEqual([id]);
  });
});

// ---------- dropKept ----------

describe('dropKept', () => {
  it('marks files of every status and removes their bytes; an uploading one becomes failed', async () => {
    const statuses = ['uploading', 'scanning', 'clean', 'infected', 'failed'] as const;
    const ids: string[] = [];
    for (const status of statuses) ids.push(await file(status));
    await drop(...ids, ...ids, newId(), 'no-id');
    const rows = await Promise.all(ids.map(rowOf));
    expect(rows.map((r) => r.status)).toEqual(['failed', ...statuses.slice(1)]);
    expect(rows.map((r) => r.deleted)).toEqual(ids.map(() => true));
    expect(await Promise.all(ids.map(has))).toEqual(ids.map(() => false));
    // Again, and with nothing to do: no further row in the audit log.
    const before = await writesOf(tenant);
    await drop(...ids);
    await drop();
    expect(await writesOf(tenant)).toEqual(before);
  });

  it('removes the bytes a cut left under a file that was dropped', async () => {
    const id = await file();
    await set(id, 'deleted_at = now()');
    expect(await has(id)).toBe(true);
    await drop(id);
    expect(await has(id)).toBe(false);
  });

  it.each([
    ["another person's", `uploaded_by = '${newId()}'`],
    ['an attachment', `kind = 'attachment'`],
  ])('a deleted file that is %s keeps the bytes that are left', async (_name, columns) => {
    const id = await file();
    await set(id, `deleted_at = now(), ${columns}`);
    const before = await rowOf(id);
    await drop(id);
    expect(await rowOf(id)).toEqual(before);
    expect(await has(id)).toBe(true);
  });

  it('a file released before the marking statement keeps its bytes', async () => {
    const [gone, released] = [await file(), await file()];
    at('before file.keep.drop', () => release(released));
    await drop(released, gone);
    expect(await rowOf(released)).toMatchObject({ kind: 'attachment', deleted: false });
    expect(await has(released)).toBe(true);
    expect(await has(gone)).toBe(false);
  });

  it('files kept, and one of them released, between the two statements keep their bytes', async () => {
    const [gone, released, kept] = [await file(), newId(), newId()];
    // Unknown to the marking; kept, judged and released before the statement that follows it.
    at('after file.keep.drop', async () => {
      expect(await keep(released)).toEqual(ok);
      expect(await scan(released)).toBe('clean');
      await release(released);
      expect(await keep(kept)).toEqual(ok);
    });
    await drop(released, kept, gone);
    expect(await rowOf(kept)).toMatchObject({ status: 'scanning', deleted: false });
    expect(await has(kept)).toBe(true);
    expect(await rowOf(released)).toMatchObject({ kind: 'attachment', deleted: false });
    expect(await has(released)).toBe(true);
    expect(await has(gone)).toBe(false);
  });

  it('a release that commits while the marking waits for it keeps the bytes', async () => {
    const id = await file();
    await withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(RELEASE, [tenant.tenantId, id]);
      const [self] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      const dropping = drop(id);
      await untilBlocked(self?.pid as number);
      await c.query('commit');
      await dropping;
    });
    expect(await rowOf(id)).toMatchObject({ kind: 'attachment', deleted: false });
    expect(await has(id)).toBe(true);
  });

  it('throws the error of the store after the other files were tried; the next call finishes', async () => {
    const ids: string[] = [];
    for (let n = 0; n < 10; n++) ids.push(await file());
    const stuck = ids[0] as string;
    seam.failing.remove.add(stuck);
    await expect(drop(...ids)).rejects.toThrow('remove refused');
    expect(await Promise.all(ids.map(has))).toEqual(ids.map((id) => id === stuck));
    seam.failing.remove.clear();
    await drop(...ids);
    expect(await has(stuck)).toBe(false);
  });

  it(`${MAX_UPLOADING_PER_USER} dropped uploading files do not block files.uploadStart`, async () => {
    const name = `kept${newId().replaceAll('-', '').slice(-10)}`;
    const email = `${name}@example.test`;
    const seeded = await seedTenant({ subdomain: name, plan: 'standard', users: [email] });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1, '{"files.attachments": true}'::jsonb)
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features || excluded.features`,
        [seeded.tenantId],
      ),
    );
    const app = testApp();
    const session = await signInAs(email, seeded.host);
    const start = () =>
      app.as(session, seeded.host).call('files.uploadStart', {
        name: 'by-hand.txt',
        size: TEXT.byteLength,
        contentType: 'text/plain',
        sha256: sha256Hex(TEXT),
      });
    const actor = actorOf(seeded.users[email] as string);
    const there = getTenantDb(seeded.tenantId);
    const ids = Array.from({ length: MAX_UPLOADING_PER_USER }, () => newId());
    for (const fileId of ids) {
      seam.failing.write.add(fileId);
      await expect(
        keepBytes(there, actor, { fileId, name: 'note.txt', bytes: TEXT }),
      ).rejects.toThrow('write refused');
    }
    // Control: unfinished kept files count.
    const refused = await start();
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.data)).toContain('too_many');
    await dropKept(there, actor, ids);
    const started = await start();
    expect(started.status, JSON.stringify(started.data)).toBe(200);
  }, 60_000);
});
