// An export begun under another rule than this release's (`EXPORT_RULE`) starts over (TS10BS28c, finding
// TS10B-F6). A worker that stood still while another one finished the operation takes no finished file.
// The holder of the operation replaces whatever the other rule left under the key: a finished file, also
// when the worker stops on either side of its removal or the other rule's worker finishes it late, or an
// unfinished one with its upload. Its own finished file it takes as it is.
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createExportRunner, exportKeyOf, liveSource } from '../../src/lifecycle/export.ts';
import { EXPORT_RULE } from '../../src/lifecycle/export-columns.ts';
import {
  type ClaimedOperation,
  createOperation,
  LifecycleError,
} from '../../src/lifecycle/operations.ts';
import { createS3OpsStore, type OpsStore, opsStore } from '../../src/lifecycle/ops-store.ts';
import { tarEntry } from '../../src/lifecycle/tar.ts';
import { openWriter } from '../../src/lifecycle/writer.ts';
import { newTenant, operationRow, quietly, stubStores } from '../lifecycle/delete-support.ts';
import { exportedFile, readArchive, runExport } from '../lifecycle/export-support.ts';
import { type FakeS3, fakeS3, MiB, noise } from '../lifecycle/support.ts';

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
const START = new Date('2026-12-30T09:00:00.000Z');
/** The entry that only the file of the other rule has. */
const OLD_ENTRY = 'tenant/of_the_other_rule/00001.jsonl';

let tenant: { tenantId: string; subdomain: string };

beforeAll(async () => {
  stubStores();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  tenant = await newTenant('xru', 'active');
}, CASE_MS);

const localStore = (): OpsStore => {
  const store = opsStore();
  if (!store) throw new Error('no ops store');
  return store;
};

/** A cursor of the other rule in `phase`, with what `writer` has written so far. */
const cursorOfRule = (
  rule: number | null,
  phase: string,
  key: string,
  writer: unknown = null,
): Record<string, unknown> => ({
  ...{ phase, ...(rule === null ? {} : { rule }), key, subdomain: tenant.subdomain },
  ...{ exportedAt: START.toISOString(), snapshot: 'live', source: { kind: 'live' }, writer },
  ...{ tables: ['api_keys'], table: 0, after: null, entry: 1 },
  ...{ files: { part: 'files', after: null }, counts: {}, entries: {} },
  // A member of the other release that this one does not know.
  ofTheOtherRule: true,
});

/**
 * An export of the other rule that stopped in `phase`; its file is finished only in `finish`, and not
 * there either when `late`: then its worker still has to do so (`finishLate`).
 */
async function begunByOther(store: OpsStore, phase: 'tables' | 'finish', late = false) {
  const operation = await createOperation(tenant.tenantId, 'export', { notBefore: START });
  const key = exportKeyOf(operation);
  const writer = await openWriter(store, key);
  // Enough for a part of its own: on S3 an upload stays open until somebody ends it.
  await writer.append(tarEntry(OLD_ENTRY, noise(6 * MiB), 0));
  const cursor = cursorOfRule(EXPORT_RULE + 1, phase, key, await writer.checkpoint());
  if (phase === 'finish' && !late) await writer.finish();
  await withConn('migrator', 'platform', (c) =>
    c.query('update platform.tenant_operations set cursor = $2::jsonb where id = $1::uuid', [
      operation.id,
      JSON.stringify(cursor),
    ]),
  );
  return { id: operation.id, key, cursor, finishLate: () => writer.finish() };
}

/** The file of the operation is a whole one of this rule, and nothing unfinished is left. */
async function expectReplaced(id: string, key: string, store: OpsStore, s3: FakeS3 | null) {
  const bytes = await exportedFile(id, store);
  const archive = readArchive(bytes);
  expect(archive.names).not.toContain(OLD_ENTRY);
  expect(archive.names.at(-1)).toBe('manifest.json');
  expect(archive.manifest.tenantId).toBe(tenant.tenantId);
  expect((await operationRow(id))?.result).toMatchObject({
    ...{ key, rule: EXPORT_RULE, bytes: bytes.length },
  });
  expect(await store.stat(`${key}.pending`)).toBeNull();
  if (s3) expect(s3.uploads.size).toBe(0);
}

describe('an export begun under another rule', () => {
  it(
    'an export begun under another rule starts over and never takes a finished file',
    async () => {
      const store = localStore();
      const operation = await createOperation(tenant.tenantId, 'export', { notBefore: START });
      const runner = createExportRunner({ source: liveSource, objects: () => null });
      expect((await runExport(operation.id, { runner, start: START })).state).toBe('done');
      const finished = await exportedFile(operation.id, store);
      const row = await operationRow(operation.id);

      // A worker of this release that claimed the operation of another one and stood still, until a
      // second worker had taken it over and finished it. Its checkpoint is refused.
      for (const rule of [null, EXPORT_RULE + 1]) {
        for (const phase of ['tables', 'files', 'platform', 'manifest', 'finish']) {
          const at = `rule ${rule}, phase ${phase}`;
          const late = {
            ...{ id: operation.id, tenantId: tenant.tenantId, kind: 'export', progress: {} },
            cursor: cursorOfRule(rule, phase, exportKeyOf(operation)),
          } as unknown as ClaimedOperation;
          const refused = async () => {
            throw new LifecycleError('lease_lost');
          };
          const run = runner.run(late, {
            ...{ now: new Date(), deadline: new Date(Date.now() + 60_000), left: () => 60_000 },
            ...{ databaseNow: async () => new Date(), checkpoint: refused, checkpointOn: refused },
          });
          await expect(run, at).rejects.toMatchObject({ code: 'lease_lost' });
          const left = await store.read(exportKeyOf(operation));
          expect(left, `the finished file, ${at}`).not.toBeNull();
          expect(finished.equals(Buffer.from(left as Uint8Array)), at).toBe(true);
          expect(await store.stat(`${exportKeyOf(operation)}.pending`), at).toBeNull();
        }
      }
      expect(await operationRow(operation.id)).toEqual(row);
    },
    CASE_MS,
  );

  describe.each(['local', 's3'] as const)('on the %s store', (kind) => {
    const make = (): { store: OpsStore; s3: FakeS3 | null } => {
      if (kind === 'local') return { store: localStore(), s3: null };
      const s3 = fakeS3();
      return { store: createS3OpsStore({ bucket: 'ops-test', client: s3 }), s3 };
    };

    it.each(['before', 'after'] as const)(
      'replaces its finished file, also when the worker stops right %s the removal',
      async (side) => {
        const { store, s3 } = make();
        const { id, key, cursor } = await begunByOther(store, 'finish');
        let stopped = false;
        const stopping: OpsStore = {
          ...store,
          async remove(name) {
            if (stopped || name !== key) return store.remove(name);
            stopped = true;
            if (side === 'after') await store.remove(name);
            throw new Error('test stop at the removal');
          },
        };
        const runner = createExportRunner({
          ...{ source: liveSource, objects: () => null, store: () => stopping },
        });
        await quietly(() => runExport(id, { runner, start: START, maxRuns: 1 }));
        expect(stopped).toBe(true);
        expect((await store.stat(key)) === null).toBe(side === 'after');
        // The position says still that the file is another rule's, so the next slice removes it.
        expect((await operationRow(id))?.cursor).toEqual(cursor);
        const start = new Date(START.getTime() + 61_000);
        expect((await runExport(id, { runner, start })).state).toBe('done');
        await expectReplaced(id, key, store, s3);
      },
      CASE_MS,
    );

    it(
      'never hands out a file that its late worker finished after the start over',
      async () => {
        const { store, s3 } = make();
        const { id, key, finishLate } = await begunByOther(store, 'finish', true);
        expect(await store.stat(key)).toBeNull();
        let old = 0;
        const source: typeof liveSource = {
          ...liveSource,
          // The other worker wakes while this one opens its source (a branch takes minutes).
          async open(...args) {
            if (old === 0) old = (await finishLate()).bytes;
            return liveSource.open(...args);
          },
        };
        const runner = createExportRunner({ source, objects: () => null, store: () => store });
        expect((await runExport(id, { runner, start: START })).state).toBe('done');
        expect(old).toBeGreaterThan(0);
        await expectReplaced(id, key, store, s3);
      },
      CASE_MS,
    );

    it(
      'takes its own finished file when it stopped before the end of the operation',
      async () => {
        const { store, s3 } = make();
        const { id } = await createOperation(tenant.tenantId, 'export', { notBefore: START });
        const key = exportKeyOf({ id, tenantId: tenant.tenantId });
        let finished: Uint8Array | null = null;
        const source: typeof liveSource = {
          ...liveSource,
          // Asked right after the file was finished.
          async close(...args) {
            if (finished) return liveSource.close(...args);
            finished = await store.read(key);
            throw new Error('test stop after the finish');
          },
        };
        const runner = createExportRunner({ source, objects: () => null, store: () => store });
        const ran = await quietly(() => runExport(id, { runner, start: START }));
        expect(ran).toEqual({ state: 'done', runs: 2 });
        // Finished once: a second time its unfinished file would be missing.
        expect(finished).not.toBeNull();
        expect(await store.read(key)).toEqual(finished);
        await expectReplaced(id, key, store, s3);
      },
      CASE_MS,
    );

    it(
      'begins its unfinished file anew',
      async () => {
        const { store, s3 } = make();
        const { id, key } = await begunByOther(store, 'tables');
        expect(await store.stat(key)).toBeNull();
        if (s3) expect(s3.uploads.size).toBe(1);
        const runner = createExportRunner({
          ...{ source: liveSource, objects: () => null, store: () => store },
        });
        expect((await runExport(id, { runner, start: START })).state).toBe('done');
        await expectReplaced(id, key, store, s3);
      },
      CASE_MS,
    );
  });
});
