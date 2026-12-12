// The restore sources (docs/design/part-38.md §2.3; TRST1S03): the fake source over captures
// taken at t1 < t2 (one pg_dump; the second capture a template copy of the first with its own
// name and moment): `open` between them copies the first, at or after t2 the second, before t1
// it refuses; `reopen` gives the same overrides; `close` drops; `sweep` removes only its own
// tag's old ones; `none` refuses; `RESTORE_SOURCE` selects. Everything made is dropped in
// `afterAll`; the run copies a case opened are dropped after it (`afterEach`), also when it
// failed or timed out, so the next case never sees them. A case that copies a database has its
// own timeout, sized for copies under the load of `pnpm verify` (TRST1S10b).
import { closeSnapshot, snapshotPlatformDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  copyFakeCapture,
  createFakeCapture,
  fakeSnapshotDatabases,
  finishFakeCapture,
  listFakeCaptures,
  listFakeRunCopies,
} from '@erp/db/snapshot-fake';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { captureFakeSnapshot } from '../../../../tools/tenant-restore/capture.ts';
import { fakeSource } from '../../src/restore/fake.ts';
import {
  PLATFORM_DATABASE,
  type RestoreSource,
  RestoreSourceError,
  restoreSource,
} from '../../src/restore/source.ts';
import { dropRunCopies } from './support.ts';

const TAG = 'admin-restore-source-test';
const OTHER_TAG = 'admin-restore-source-other';
const HOOK_MS = 120_000;
/** A case that opens one run (two `create database ... template` copies, maybe a reopen). */
const COPY_CASE_MS = 60_000;
/** The case that opens, reopens and closes four runs: sixteen copies. */
const MANY_COPIES_CASE_MS = 120_000;
const FUTURE = () => new Date(Date.now() + 86_400_000);

const t1 = new Date(Date.now() - 120_000);
const t2 = new Date(Date.now() - 60_000);
let first: string[] = [];
let second: string[] = [];
let otherCapture = '';
const fake = fakeSource({ tag: TAG });
const other = fakeSource({ tag: OTHER_TAG });

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'accepted';
  } catch (error) {
    return error instanceof RestoreSourceError ? error.code : `other: ${String(error)}`;
  }
}

/** The capture each database id's copy came from, by the run copies of the tag. */
async function capturesOfRun(database: string): Promise<string | undefined> {
  return (await listFakeRunCopies({ tag: TAG })).find((r) => r.name === database)?.from;
}

beforeAll(async () => {
  await fake.sweep(FUTURE());
  await other.sweep(FUTURE());
  first = await captureFakeSnapshot({ tag: TAG, takenAt: t1 });
  second = [];
  for (const from of first) second.push(await copyFakeCapture({ tag: TAG, from, takenAt: t2 }));
  // Another tag's capture, older than the first (a name is unique, a tag is not in it): no
  // sweep of this tag may touch it.
  otherCapture = await createFakeCapture({
    tag: OTHER_TAG,
    dbTag: 'p',
    takenAt: new Date(t1.getTime() - 1),
  });
  await finishFakeCapture(otherCapture, { tag: OTHER_TAG });
}, HOOK_MS);

// Only the run copies of this file's tag: its captures stay for the later cases, and no other
// tag is touched.
afterEach(async () => {
  await dropRunCopies(TAG);
}, HOOK_MS);

afterAll(async () => {
  await fake.sweep(FUTURE());
  await other.sweep(FUTURE());
}, HOOK_MS);

describe('fakeSource', () => {
  it('names its kind and its window: the oldest capture', async () => {
    expect(fake.kind).toBe('fake');
    expect((await fake.window())?.getTime()).toBe(t1.getTime());
    expect(await fakeSource({ tag: 'admin-restore-source-none' }).window()).toBeNull();
  });

  it(
    'opens the latest capture at or before the moment, and closes it',
    async () => {
      const dbTags = fakeSnapshotDatabases().map((d) => d.dbTag);
      const cases = [
        { at: new Date(t1.getTime()), want: first },
        { at: new Date(t1.getTime() + 30_000), want: first },
        { at: new Date(t2.getTime()), want: second },
        { at: new Date(), want: second },
      ];
      for (const { at, want } of cases) {
        const runId = newId();
        const { ref, overrides } = await fake.open({ runId, at, databaseIds: ['main'] });
        expect(ref.kind).toBe('fake');
        expect(ref.runId).toBe(runId);
        expect(Object.keys(overrides).sort()).toEqual(['main', PLATFORM_DATABASE].sort());
        // The ref holds database names and ids only.
        expect(JSON.stringify(ref)).not.toMatch(/postgres(ql)?:\/\/|_local\b/);
        const hex = runId.replaceAll('-', '').slice(-12);
        for (const [id, override] of Object.entries(overrides)) {
          expect(Object.keys(override)).toEqual(['database']);
          const database = override.database as string;
          expect(database).toMatch(new RegExp(`^erp_rstrun_${hex}_(p|t_[a-z0-9_]+)$`));
          const from = await capturesOfRun(database);
          expect(want, `${id} at ${at.toISOString()}`).toContain(from);
          expect(dbTags).toContain(database.slice(`erp_rstrun_${hex}_`.length));
        }
        // The platform copy reads through the snapshot reads of @erp/db.
        const [row] = await snapshotPlatformDb(overrides[PLATFORM_DATABASE] ?? {}).query<{
          name: string;
        }>('select current_database()::text as name');
        expect(row?.name).toBe(overrides[PLATFORM_DATABASE]?.database);

        expect(await fake.reopen(ref)).toEqual(overrides);
        await fake.close(ref);
        const left = (await listFakeRunCopies({ tag: TAG })).map((r) => r.name);
        for (const override of Object.values(overrides)) {
          expect(left).not.toContain(override.database);
        }
        // Closing twice is fine; reopen after close makes the copy again from the same capture.
        await fake.close(ref);
        expect(await fake.reopen(ref)).toEqual(overrides);
        await fake.close(ref);
      }
    },
    MANY_COPIES_CASE_MS,
  );

  it('refuses a moment before the first capture and an unknown database', async () => {
    const before = new Date(t1.getTime() - 1);
    expect(await codeOf(fake.open({ runId: newId(), at: before, databaseIds: ['main'] }))).toBe(
      'source_unavailable',
    );
    expect(
      await codeOf(fake.open({ runId: newId(), at: new Date(), databaseIds: ['nosuchdb'] })),
    ).toBe('source_unavailable');
    expect(
      await codeOf(fake.open({ runId: 'not-a-uuid', at: new Date(), databaseIds: ['main'] })),
    ).toBe('source_failed');
    expect(await listFakeRunCopies({ tag: TAG })).toEqual([]);
  });

  it(
    "refuses another tag's ref",
    async () => {
      const { ref, overrides } = await fake.open({
        runId: newId(),
        at: new Date(),
        databaseIds: ['main'],
      });
      expect(await codeOf(other.close(ref))).toBe('source_failed');
      expect(await codeOf(other.reopen(ref))).toBe('source_failed');
      expect(await fake.reopen(ref)).toEqual(overrides);
      await fake.close(ref);
    },
    COPY_CASE_MS,
  );

  it(
    'refuses a ref of its tag that names a database other than its run copy',
    async () => {
      const { ref, overrides } = await fake.open({
        runId: newId(),
        at: new Date(),
        databaseIds: ['main'],
      });
      const platformCopy = overrides[PLATFORM_DATABASE]?.database as string;
      const live = fakeSnapshotDatabases().find((d) => d.dbTag === 'p')?.source as string;
      const otherRun = platformCopy.replace(
        /^erp_rstrun_[0-9a-f]{12}_/,
        'erp_rstrun_0123456789ab_',
      );
      const forged = [
        // A live database: reopen would answer it as the snapshot, close would try to drop it.
        { ...ref, databases: { ...ref.databases, [PLATFORM_DATABASE]: { database: live } } },
        // Another run's copy of the same tag.
        { ...ref, databases: { ...ref.databases, [PLATFORM_DATABASE]: { database: otherRun } } },
        // A host id the fake source never gives.
        {
          ...ref,
          databases: {
            ...ref.databases,
            [PLATFORM_DATABASE]: { database: platformCopy, hostId: 'h' },
          },
        },
        { ...ref, runId: 'not-a-uuid' },
        { ...ref, ids: { ...ref.ids, 'capture:p': 'erp_test' } },
      ];
      for (const bad of forged) {
        expect(await codeOf(fake.reopen(bad))).toBe('source_failed');
        expect(await codeOf(fake.close(bad))).toBe('source_failed');
      }
      // Nothing was dropped: the run's copies are still there.
      const left = (await listFakeRunCopies({ tag: TAG })).map((r) => r.name);
      for (const o of Object.values(overrides)) expect(left).toContain(o.database);
      await fake.close(ref);
    },
    COPY_CASE_MS,
  );

  it('is refused in production and against a server that is not local', async () => {
    const prod = fakeSource({ tag: TAG, env: { ...process.env, APP_ENV: 'production' } });
    expect(await codeOf(prod.window())).toBe('source_unavailable');
    expect(await codeOf(prod.open({ runId: newId(), at: new Date(), databaseIds: [] }))).toBe(
      'source_unavailable',
    );
    expect(await codeOf(prod.sweep(FUTURE()))).toBe('source_unavailable');
    const remoteEnv: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(process.env)) {
      remoteEnv[k] = v?.startsWith('postgres://')
        ? v.replace('@localhost:', '@db.example.com:')
        : v;
    }
    expect(await codeOf(fakeSource({ tag: TAG, env: remoteEnv }).window())).toBe(
      'source_unavailable',
    );
  });

  it(
    "sweeps only its own tag's old captures and copies",
    async () => {
      const run = await fake.open({ runId: newId(), at: new Date(), databaseIds: ['main'] });
      // Older than t2: the first captures only; the second ones and the fresh copy stay.
      expect(await fake.sweep(t2)).toBe(first.length);
      const names = (await listFakeCaptures({ tag: TAG })).map((c) => c.name);
      expect(names.sort()).toEqual([...second].sort());
      expect((await listFakeRunCopies({ tag: TAG })).length).toBeGreaterThan(0);
      expect((await listFakeCaptures({ tag: OTHER_TAG })).map((c) => c.name)).toEqual([
        otherCapture,
      ]);
      // Everything of the tag: the second captures and the run's copies.
      const copies = new Set(Object.values(run.overrides).map((o) => o.database)).size;
      expect(await fake.sweep(FUTURE())).toBe(second.length + copies);
      expect(await listFakeCaptures({ tag: TAG })).toEqual([]);
      expect(await listFakeRunCopies({ tag: TAG })).toEqual([]);
      expect((await listFakeCaptures({ tag: OTHER_TAG })).map((c) => c.name)).toEqual([
        otherCapture,
      ]);
      for (const o of Object.values(run.overrides)) await closeSnapshot(o);
      // A ref whose copies were swept closes without error.
      await fake.close(run.ref);
    },
    COPY_CASE_MS,
  );
});

describe('restoreSource', () => {
  const refusesAll = async (source: RestoreSource): Promise<void> => {
    const ref = { kind: source.kind, runId: newId(), databases: {}, ids: {} };
    for (const call of [
      source.window(),
      source.open({ runId: newId(), at: new Date(), databaseIds: ['main'] }),
      source.reopen(ref),
      source.close(ref),
      source.sweep(new Date()),
    ]) {
      expect(await codeOf(call)).toBe('source_unavailable');
    }
  };

  it('is none by default, and none refuses every call', async () => {
    for (const env of [{}, { RESTORE_SOURCE: '' }, { RESTORE_SOURCE: 'none' }]) {
      const source = restoreSource(env);
      expect(source.kind).toBe('none');
      await refusesAll(source);
    }
  });

  it('selects by RESTORE_SOURCE', async () => {
    const fakeOne = restoreSource({ ...process.env, RESTORE_SOURCE: 'fake' });
    expect(fakeOne.kind).toBe('fake');
    expect(await codeOf(fakeOne.window())).toBe('accepted');
    const neon = restoreSource({ ...process.env, RESTORE_SOURCE: 'neon' });
    expect(neon.kind).toBe('neon');
    await refusesAll(neon);
    await refusesAll(restoreSource({ RESTORE_SOURCE: 'nightly' }));
  });
});
