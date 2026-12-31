// A worker of an export that stood still while another one took the operation over (TS10BS28d, finding
// TS10B-F7). One of this release proves that it holds the operation before it touches the unfinished
// file, whatever it was about to do; that costs no checkpoint while its lease is young. One of a release
// with another rule (`EXPORT_RULE`) has a file of another name, so it cannot reach this one's at all; what
// it leaves goes after the end of the export or with its expiry. An export of before the rule was in the
// name, begun or finished, keeps its file.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import type { ObjectStore } from '@erp/server/adapters';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createExportExpiry,
  createExportRunner,
  EXPORT_LEASE_MS,
  type ExportRunnerOptions,
  type ExportSource,
  exportKeyOf,
  liveSource,
} from '../../src/lifecycle/export.ts';
import { EXPORT_RULE } from '../../src/lifecycle/export-columns.ts';
import { createOperation, type LifecycleRunner } from '../../src/lifecycle/operations.ts';
import {
  createS3OpsStore,
  exportKey,
  type OpsStore,
  opsStore,
} from '../../src/lifecycle/ops-store.ts';
import { tarEntry } from '../../src/lifecycle/tar.ts';
import { LIFECYCLE_LEASE_MS, runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { openWriter, type WriterCursor } from '../../src/lifecycle/writer.ts';
import { ADMIN_TEST_HOST, signInStaff, staffApp } from '../../src/testing.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  quietly,
  stubStores,
} from '../lifecycle/delete-support.ts';
import { exportedFile, readArchive, runExport } from '../lifecycle/export-support.ts';
import { type FakeS3, fakeS3, MiB, noise, sha256Hex } from '../lifecycle/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const CASE_MS = 60_000;
const DAY_MS = 86_400_000;
const LEASE_MS = LIFECYCLE_LEASE_MS;
const START = new Date('2026-12-31T09:00:00.000Z');
/** The entry that only a file of another rule has. */
const OLD_ENTRY = 'tenant/of_the_other_rule/00001.jsonl';
/** The methods of a store that change nothing in it. */
const READS = new Set(['stat', 'read', 'readRange']);
const app = staffApp();

let tenant: { tenantId: string; subdomain: string };

beforeAll(async () => {
  stubStores();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  tenant = await newTenant('xlw', 'active');
  // Enough for a part of an upload, so on S3 the file is one of several parts.
  await inTenant(tenant.tenantId, async (q) => {
    for (let i = 0; i < 12; i++) {
      await q(
        `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
         values ($1::uuid, $2::uuid, 'test', 'application/octet-stream', $3, $4)`,
        [tenant.tenantId, newId(), MiB / 2, noise(MiB / 2)],
      );
    }
  });
}, CASE_MS);

/** A case that failed half-way leaves no open export to the next one. */
afterEach(async () => {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_operations set state = 'cancelled', lease_until = null, finished_at = now()
        where tenant_id = $1::uuid and state in ('queued', 'running')`,
      [tenant.tenantId],
    ),
  );
});

const localStore = (): OpsStore => {
  const store = opsStore();
  if (!store) throw new Error('no ops store');
  return store;
};
const make = (kind: 'local' | 's3'): { store: OpsStore; s3: FakeS3 | null } => {
  if (kind === 'local') return { store: localStore(), s3: null };
  const s3 = fakeS3();
  return { store: createS3OpsStore({ bucket: 'ops-test', client: s3 }), s3 };
};

const runnerOf = (options: ExportRunnerOptions): LifecycleRunner =>
  createExportRunner({
    ...{ pageRows: 2, entryRows: 2, source: liveSource, objects: () => null },
    ...options,
  });

/** One slice of the tenant's open export by a worker of its own, `after` milliseconds from START. */
async function slice(
  runner: LifecycleRunner,
  after: number,
  options: { clock?: () => number; db?: SqlRunner } = {},
) {
  const { operation, errors } = await quietly(() =>
    runLifecycleTick({
      ...{ budgetMs: 3_600_000, now: new Date(START.getTime() + after) },
      clock: options.clock ?? (() => 0),
      seams: {
        ...{ tenantIds: [tenant.tenantId], runners: { export: runner }, perTick: [], hourly: {} },
        ...(options.db ? { db: options.db } : {}),
      },
    }),
  );
  return { outcome: operation?.outcome, errors };
}

/** The live tables; `afterPage` is called after each page that had rows, with their number so far. */
const watched = (afterPage: (page: number) => void | Promise<void>): ExportSource => {
  let pages = 0;
  return {
    ...liveSource,
    tenantDb(tenantId, state) {
      const db = liveSource.tenantDb(tenantId, state);
      return {
        async read(fn) {
          const out = await db.read(fn);
          if (((out as { rows?: unknown } | null)?.rows as number) > 0) {
            pages += 1;
            await afterPage(pages);
          }
          return out;
        },
      };
    },
  };
};

const writerOf = async (id: string): Promise<WriterCursor | null> =>
  ((await operationRow(id))?.cursor.writer as WriterCursor | undefined) ?? null;

/** Everything the store holds of the export: its file, the unfinished one and the parts of uploads. */
async function held(store: OpsStore, s3: FakeS3 | null, key: string) {
  const out: Record<string, string | null> = {};
  for (const name of [key, `${key}.pending`]) {
    const bytes = await store.read(name);
    out[name] = bytes && `${bytes.length} ${sha256Hex(bytes)}`;
  }
  for (const [id, upload] of s3?.uploads ?? []) {
    for (const [n, part] of upload.parts) out[`${id} part ${n}`] = part.etag;
  }
  return out;
}

/** The file of a `done` export is whole and the one its result tells of. */
async function expectWhole(id: string, store: OpsStore) {
  const bytes = await exportedFile(id, store);
  const archive = readArchive(bytes);
  expect(archive.names).not.toContain(OLD_ENTRY);
  expect(archive.names.at(-1)).toBe('manifest.json');
  expect(archive.manifest.tenantId).toBe(tenant.tenantId);
  expect((await operationRow(id))?.result).toMatchObject({
    ...{ rule: EXPORT_RULE, bytes: bytes.length, sha256: sha256Hex(bytes) },
  });
  return { bytes, archive };
}

/** The hourly expiry of the tenant, `days` after START. */
const expire = (store: OpsStore, days: number) =>
  createExportExpiry({ store: () => store })({
    ...{ now: new Date(START.getTime() + days * DAY_MS), left: () => 60_000 },
    ...{ databaseNow: async () => new Date(), cursorPrefix: 'late', tenantIds: [tenant.tenantId] },
  });

describe.each(['local', 's3'] as const)('a late worker of the same rule, %s store', (kind) => {
  it.each([
    'the start of its slice',
    'the open of the writer',
    'a later unit',
    'the finish',
  ] as const)(
    'a late worker of an export leaves the unfinished file of the next holder as it is: at %s',
    async (point) => {
      const { store, s3 } = make(kind);
      const { id } = await createOperation(tenant.tenantId, 'export', { notBefore: START });
      const key = exportKeyOf({ id, tenantId: tenant.tenantId });
      const stop = () => {
        throw new Error('test stop');
      };
      let from = 0;
      if (point === 'the start of its slice' || point === 'the open of the writer') {
        // An earlier slice left an unfinished file, which the late worker goes on with; at the start of
        // its slice with a unit that has rows, so nothing is kept before it writes.
        let pages = 0;
        const first = runnerOf({
          store: () => store,
          source: watched((page) => {
            pages = page;
          }),
          afterAppend: async () => {
            if (point === 'the start of its slice' && pages < 2) return;
            if (await writerOf(id)) stop();
          },
        });
        expect((await slice(first, from)).outcome).toBe('retry');
        from = LEASE_MS + 1_000;
      }

      // The next holder: it writes to the unfinished file and stops, still holding the operation.
      const next = async () => {
        const members = (await writerOf(id))?.members ?? 0;
        const finishing: OpsStore = {
          ...store,
          put: async (name, bytes) => (name === key ? stop() : store.put(name, bytes)),
          ...(store.kind === 's3'
            ? { completeMultipart: async () => stop() }
            : { promotePending: async () => stop() }),
        } as OpsStore;
        const runner =
          point === 'the finish'
            ? runnerOf({ store: () => finishing })
            : runnerOf({
                store: () => store,
                afterAppend: async () => {
                  if (((await writerOf(id))?.members ?? 0) >= members + 2) stop();
                },
              });
        expect((await slice(runner, from + LEASE_MS + 1_000)).outcome).toBe('retry');
        if (point !== 'the finish') {
          expect((await writerOf(id))?.members).toBeGreaterThanOrEqual(members + 2);
        }
      };

      // The late worker stands still for longer than its lease, once, right before it writes.
      let clock = 0;
      let left: Awaited<ReturnType<typeof held>> | null = null;
      const standStill = async () => {
        if (left) return;
        clock = LEASE_MS + 1_000;
        await next();
        left = await held(store, s3, key);
      };
      // What it still asks of the store that writes, cuts or removes.
      const touched: string[] = [];
      const noting = Object.fromEntries(
        Object.entries(store).map(([name, method]) => [
          name,
          typeof method !== 'function' || READS.has(name)
            ? method
            : (...args: unknown[]) => {
                if (left) touched.push(name);
                return (method as (...a: unknown[]) => unknown)(...args);
              },
        ]),
      ) as unknown as OpsStore;
      const late = runnerOf({
        store: () => {
          // Its lease ends while it still asks whether the tenant may be exported.
          if (point === 'the start of its slice') clock = LEASE_MS + 1_000;
          return {
            ...noting,
            async stat(name: string) {
              const there = await store.stat(name);
              if (point === 'the finish' && name === key) await standStill();
              return there;
            },
          };
        },
        source: watched(async (page) => {
          if (point !== 'a later unit' && point !== 'the finish' && page === 1) await standStill();
          if (point === 'a later unit' && page === 3) await standStill();
        }),
      });
      const ran = await slice(late, from, { clock: () => clock });
      expect(left).not.toBeNull();
      expect(left?.[`${key}.pending`], 'the next holder has an unfinished file').not.toBeNull();
      expect(await held(store, s3, key)).toEqual(left);
      expect(touched).toEqual([]);
      expect(ran).toEqual({ outcome: 'lease_lost', errors: { lease_lost: 1 } });

      // Whoever goes on after the next holder finds its file and ends the export.
      const last = runnerOf({ store: () => store });
      expect((await slice(last, from + 3 * LEASE_MS)).outcome).toBe('done');
      await expectWhole(id, store);
      expect(await store.stat(`${key}.pending`)).toBeNull();
      if (s3) expect(s3.uploads.size).toBe(0);
    },
    CASE_MS,
  );
});

describe('the checkpoints of an export', () => {
  const OBJECTS = 3;
  /** Large enough to reach the store at once, not at the end of its unit. */
  const object = new Uint8Array(noise(2 * MiB));
  let objects: ObjectStore;
  let onObject = () => {};
  /** Objects read by the export under way. */
  let reads = 0;

  beforeAll(async () => {
    await inTenant(tenant.tenantId, async (q) => {
      for (let i = 0; i < OBJECTS; i++) {
        await q(
          `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
           values ($1, $2, 'attachment', 'f.bin', 'application/octet-stream', 6, 'clean')`,
          [tenant.tenantId, newId()],
        );
      }
    });
    const read = async () => {
      onObject();
      return object;
    };
    objects = { read } as unknown as ObjectStore;
  });

  /** Runs an export to its end; each page and object takes `ms`. Counts what its slices write. */
  async function counted(ms: number, afterAppend?: ExportRunnerOptions['afterAppend']) {
    const { id } = await createOperation(tenant.tenantId, 'export', { notBefore: START });
    let clock = 0;
    let pages = 0;
    let last = '';
    // A renewal writes the position that is there already.
    const writes = { checkpoints: 0, renewals: 0 };
    reads = 0;
    onObject = () => {
      reads += 1;
      clock += ms;
    };
    const db = {
      query(text: string, params?: readonly unknown[]) {
        if (text.includes('checkpoint_at = $5')) {
          writes.checkpoints += 1;
          if (params?.[2] === last) writes.renewals += 1;
          last = String(params?.[2]);
        }
        return authDb('admin').query(text, params);
      },
    } as SqlRunner;
    const runner = runnerOf({
      ...{ pageRows: 1, entryRows: 3, objects: () => objects, store: localStore, afterAppend },
      source: watched(() => {
        clock += ms;
        pages += 1;
      }),
    });
    let outcome: string | undefined;
    for (let runs = 0; runs < 5 && outcome !== 'done'; runs++) {
      const from = clock;
      ({ outcome } = await slice(runner, from + runs * (LEASE_MS + 1_000), {
        clock: () => clock - from,
        db,
      }));
    }
    expect(outcome).toBe('done');
    return { ...writes, pages, ...(await expectWhole(id, localStore())) };
  }

  it(
    'holds as long as the tick, and writes none more for many pages while the lease is young',
    async () => {
      expect(EXPORT_LEASE_MS).toBe(LIFECYCLE_LEASE_MS);
      const young = await counted(0);
      expect(young.pages).toBeGreaterThan(10);
      expect(young.renewals).toBe(0);
      // Half the lease is over at every page and object: one more before the write of each entry and
      // of each object, never one for each page.
      const slow = await counted(LEASE_MS / 2);
      const entries = Object.entries(slow.archive.manifest.entries);
      const units = entries.filter(([name]) => name.startsWith('tenant.'));
      expect(slow.renewals).toBe(units.reduce((sum, [, n]) => sum + n, 0) + OBJECTS);
      expect(slow.checkpoints).toBe(young.checkpoints + slow.renewals);
      expect(slow.archive.names).toEqual(young.archive.names);
    },
    CASE_MS,
  );

  it(
    'keeps the last whole unit when it renews the lease inside one',
    async () => {
      let cut = false;
      const { archive, renewals } = await counted(LEASE_MS / 2, (phase) => {
        // The unit of the objects: they are appended, and the lease was renewed among them.
        if (cut || phase !== 'files' || reads < OBJECTS) return;
        cut = true;
        throw new Error('test stop inside the unit');
      });
      expect(cut).toBe(true);
      expect(archive.manifest.entries.file_objects).toBe(OBJECTS);
      expect(archive.names.filter((n) => n.startsWith('file_objects/'))).toHaveLength(OBJECTS);
      expect(renewals).toBeGreaterThan(OBJECTS);
    },
    CASE_MS,
  );
});

describe('the download of an export', () => {
  const call = async (name: string, input: unknown) => {
    const owner = await signInStaff('owner');
    return app.call(name, input, owner.cookie);
  };
  const gone = { status: 404, data: { code: 'NOT_FOUND', message: 'export_expired' } };

  it(
    'an export whose file is gone says so and can be made again',
    async () => {
      const store = localStore();
      const ids: string[] = [];
      for (let i = 0; i < 2; i++) {
        const started = await call('tenants.export', { tenantId: tenant.tenantId });
        expect(started.status, JSON.stringify(started.data)).toBe(200);
        const { operationId } = started.data as { operationId: string };
        if ((await operationRow(operationId))?.state !== 'done') {
          await runExport(operationId, { runner: createExportRunner(), start: new Date() });
        }
        ids.push(operationId);
        const link = await call('lifecycle.exportLink', { operationId });
        expect(link.status, JSON.stringify(link.data)).toBe(200);
        const { url } = link.data as { url: string };
        const got = await app.fetch(new Request(`https://${ADMIN_TEST_HOST}${url}`));
        expect(got.status).toBe(200);
        const body = Buffer.from(await got.arrayBuffer());
        expect(body.equals((await expectWhole(operationId, store)).bytes)).toBe(true);
        if (i > 0) continue;
        await store.remove(exportKeyOf({ id: operationId, tenantId: tenant.tenantId }));
        const refused = await call('lifecycle.exportLink', { operationId });
        expect(refused).toMatchObject(gone);
        expect(JSON.stringify(refused.data)).not.toContain('url');
      }
      expect(ids[0]).not.toBe(ids[1]);
      expect(await call('lifecycle.exportLink', { operationId: ids[0] })).toMatchObject(gone);
    },
    CASE_MS,
  );

  it(
    'an export finished under the old name is still downloaded and expires',
    async () => {
      const store = localStore();
      const { id } = await createOperation(tenant.tenantId, 'export', { notBefore: START });
      const operation = { id, tenantId: tenant.tenantId };
      const [key, oldKey] = [exportKeyOf(operation), exportKey(tenant.tenantId, id)];
      expect(key).toBe(oldKey.replace('.tar.gz', `.r${EXPORT_RULE}.tar.gz`));

      // Begun by a release of the same rule that did not have it in the name; this one goes on.
      const first = runnerOf({
        store: () => store,
        afterAppend: async () => {
          if (await writerOf(id)) throw new Error('test stop');
        },
      });
      expect((await slice(first, 0)).outcome).toBe('retry');
      await store.put(`${oldKey}.pending`, (await store.read(`${key}.pending`)) as Uint8Array);
      await store.remove(`${key}.pending`);
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_operations
              set cursor = jsonb_set(jsonb_set(cursor, '{key}', to_jsonb($2::text)),
                                     '{writer,key}', to_jsonb($2::text))
            where id = $1::uuid`,
          [id, oldKey],
        ),
      );
      const last = runnerOf({ store: () => store });
      expect((await slice(last, 2 * LEASE_MS)).outcome).toBe('done');
      const { bytes } = await expectWhole(id, store);
      const notedUnder = (name: string) =>
        withConn('migrator', 'platform', (c) =>
          c.query(
            `update platform.tenant_operations
                set result = jsonb_set(result, '{key}', to_jsonb($2::text)) where id = $1::uuid`,
            [id, name],
          ),
        );
      expect((await operationRow(id))?.result?.key).toBe(oldKey);
      expect(await store.stat(key)).toBeNull();
      expect(await store.stat(`${oldKey}.pending`)).toBeNull();

      const link = await call('lifecycle.exportLink', { operationId: id });
      expect(link.status, JSON.stringify(link.data)).toBe(200);
      const { url } = link.data as { url: string };
      const got = await app.fetch(new Request(`https://${ADMIN_TEST_HOST}${url}`));
      expect(Buffer.from(await got.arrayBuffer()).equals(bytes)).toBe(true);

      // The name of another rule is not one of this rule's file, though the result says so.
      const other = exportKey(tenant.tenantId, id, EXPORT_RULE + 1);
      await store.put(other, new Uint8Array([1]));
      await notedUnder(other);
      expect(await call('lifecycle.exportLink', { operationId: id })).toMatchObject(gone);
      await notedUnder(oldKey);

      await expire(store, 6);
      expect(await store.stat(oldKey)).toEqual({ size: bytes.length });
      await expire(store, 8);
      expect(await store.stat(oldKey)).toBeNull();
      expect(await store.stat(other)).toBeNull();
      expect((await operationRow(id))?.result).toHaveProperty('removedAt');
      expect(await call('lifecycle.exportLink', { operationId: id })).toMatchObject(gone);
    },
    CASE_MS,
  );
});

describe.each(['local', 's3'] as const)('a late worker of another rule, %s store', (kind) => {
  it.each([
    ['the old name', undefined],
    ['the name of its rule', EXPORT_RULE + 1],
  ] as const)(
    'a late worker of another rule never writes over a finished export: under %s',
    async (_name, rule) => {
      const { store, s3 } = make(kind);
      const { id } = await createOperation(tenant.tenantId, 'export', { notBefore: START });
      const key = exportKeyOf({ id, tenantId: tenant.tenantId });
      const other = exportKey(tenant.tenantId, id, rule);
      const writer = await openWriter(store, other);
      await writer.append(tarEntry(OLD_ENTRY, noise(6 * MiB), 0));
      const cursor = {
        ...{ phase: 'finish', rule: EXPORT_RULE + 1, key: other, subdomain: tenant.subdomain },
        ...{ exportedAt: START.toISOString(), snapshot: 'live', source: { kind: 'live' } },
        ...{ writer: await writer.checkpoint(), tables: ['api_keys'], table: 1, entry: 1 },
        ...{ files: { part: 'objects', after: null }, counts: {}, entries: {} },
      };
      await withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenant_operations set cursor = $2::jsonb where id = $1::uuid', [
          id,
          JSON.stringify(cursor),
        ]),
      );

      // It finishes its file while this release starts over; that file stays until the own one is whole.
      let taken: { own: number | undefined; other: number | undefined } | null = null;
      const seen: OpsStore = {
        ...store,
        async removeExport(tenantId, operationId, keep) {
          taken = { own: (await store.stat(key))?.size, other: (await store.stat(other))?.size };
          return store.removeExport(tenantId, operationId, keep);
        },
        async remove(name) {
          expect([`${key}.pending`]).toContain(name);
          return store.remove(name);
        },
      };
      let late = 0;
      const source: ExportSource = {
        ...liveSource,
        async open(...args) {
          late = (await writer.finish()).bytes;
          return liveSource.open(...args);
        },
      };
      expect((await slice(runnerOf({ store: () => seen, source }), 0)).outcome).toBe('done');
      const { bytes } = await expectWhole(id, store);
      const row = await operationRow(id);
      expect(row?.result?.key).toBe(key);
      expect(await store.stat(other)).toBeNull();

      // Another one wakes when the export is long finished: once it finishes, once it stops half-way.
      for (const finishes of [true, false]) {
        const again = await openWriter(store, other);
        await again.append(tarEntry(OLD_ENTRY, noise(6 * MiB), 0));
        await again.checkpoint();
        if (finishes) await again.finish();
        expect((await expectWhole(id, store)).bytes.equals(bytes)).toBe(true);
        expect(await operationRow(id)).toEqual(row);
      }
      expect(await store.stat(other)).not.toBeNull();
      await expire(store, 8);
      for (const name of [key, other, `${other}.pending`]) {
        expect(await store.stat(name), name).toBeNull();
      }
      if (s3) expect(s3.uploads.size).toBe(0);
      expect(taken).toEqual({ own: bytes.length, other: late });
    },
    CASE_MS,
  );

  it('the files of one export are removed by its ids, and nothing beside them', async () => {
    const { store, s3 } = make(kind);
    const [id, second, stranger] = [newId(), newId(), newId()];
    const own = [undefined, 1, 27].map((rule) => exportKey(tenant.tenantId, id, rule));
    const others = [exportKey(tenant.tenantId, second, 1), exportKey(stranger, id, 1)];
    const put = async () => {
      for (const name of [...own, ...others]) {
        await store.put(name, new Uint8Array([1]));
        await store.put(`${name}.pending`, new Uint8Array([2]));
      }
    };
    const names = async () => {
      const there: string[] = [];
      for (const name of [...own, ...others].flatMap((n) => [n, `${n}.pending`])) {
        if (await store.stat(name)) there.push(name);
      }
      return there;
    };
    const theirs = others.flatMap((n) => [n, `${n}.pending`]);
    await put();
    if (store.kind === 's3') {
      for (const name of [...own, ...others]) await store.createMultipart(name);
    }
    await store.removeExport(tenant.tenantId, id, own[1] as string);
    expect(await names()).toEqual([own[1], ...theirs]);
    if (s3) expect([...s3.uploads.values()].map((u) => u.key)).toEqual(others);
    await store.removeExport(tenant.tenantId, id, null);
    expect(await names()).toEqual(theirs);
    // An export that never had a file.
    await store.removeExport(newId(), id, null);
    for (const [a, b] of [
      ['..', id],
      [tenant.tenantId, ''],
      [tenant.tenantId, `${id}/..`],
      [tenant.tenantId.toUpperCase(), id],
    ] as const) {
      await expect((async () => store.removeExport(a, b, null))()).rejects.toBeInstanceOf(
        TypeError,
      );
    }
    for (const rule of [0, -1, 1.5, Number.NaN]) {
      expect(() => exportKey(tenant.tenantId, id, rule)).toThrow(TypeError);
    }
  });
});
