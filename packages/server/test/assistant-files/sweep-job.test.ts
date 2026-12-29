// The daily job `assistant.files.sweep` (TAS9S04): a row past its expiry goes; a younger one whose
// file a record holds, or whose bytes are gone, loses its lines and keeps its hash until then.
// Killed between two pages it is finished by the next run, a second run changes nothing, and
// another tenant's rows are never touched.
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { jobByName, registeredSchedules } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ObjectStore } from '../../src/adapters/object-store.ts';
import {
  ASSISTANT_FILES_SWEEP_JOB,
  type AssistantFilesSweepOptions,
  sweepAssistantFiles,
} from '../../src/jobs/assistant-files-sweep.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { contextOf, type FileSpec, fileRow, inTenant } from '../files/jobs-support.ts';
import { written } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const HASH = 'a'.repeat(64);
/** No bytes are stored in these tests. */
const noStore = {} as ObjectStore;

interface Row {
  lines: boolean;
  sha256: string | null;
}
const KEPT: Row = { lines: true, sha256: HASH };
const EMPTIED: Row = { lines: false, sha256: HASH };

/** Each rule: the file (null: no row of it), when the assistant's row ends, what is left of it. */
const CASES: Record<string, { file: FileSpec | null; expiresIn: string; after: Row | null }> = {
  free: { file: { status: 'clean' }, expiresIn: '20 hours', after: KEPT },
  held: { file: { status: 'clean', attached: true }, expiresIn: '20 hours', after: EMPTIED },
  letGo: { file: { status: 'clean', detachedAgo: '1 hour' }, expiresIn: '1 hour', after: EMPTIED },
  bytesGone: { file: { status: 'clean' }, expiresIn: '1 minute', after: EMPTIED },
  noFile: { file: null, expiresIn: '1 hour', after: EMPTIED },
  expired: { file: { status: 'clean', age: '25 hours' }, expiresIn: '-1 hour', after: null },
  expiredHeld: { file: { status: 'clean', attached: true }, expiresIn: '-1 day', after: null },
  expiredNoFile: { file: null, expiresIn: '-1 second', after: null },
};

type Ids = Record<string, string>;

async function seed(t: TestTenant): Promise<Ids> {
  const ids: Ids = {};
  for (const [name, c] of Object.entries(CASES)) {
    const id = c.file ? await fileRow(t, noStore, { ...c.file, bytes: null }) : newId();
    ids[name] = id;
    await inTenant(
      t,
      `insert into tenant.assistant_files
         (tenant_id, file_id, user_id, kind, state, sha256, pages, lines, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, 'text', 'ready', $4, 1, '[[1, "KTAS9-LINE"]]',
               now() + $5::interval)`,
      [t.tenantId, id, newId(), HASH, c.expiresIn],
    );
  }
  await inTenant(t, 'update tenant.file_objects set deleted_at = now() where id = $1::uuid', [
    ids.bytesGone,
  ]);
  return ids;
}

/** What is left of each case, by name. */
async function left(t: TestTenant, ids: Ids): Promise<Record<string, Row | null>> {
  const rows = await inTenant<Row & { id: string }>(
    t,
    `select file_id::text as id, lines is not null as lines, sha256 from tenant.assistant_files
      where tenant_id = $1::uuid`,
    [t.tenantId],
  );
  return Object.fromEntries(
    Object.entries(ids).map(([name, id]) => {
      const row = rows.find((r) => r.id === id);
      return [name, row ? { lines: row.lines, sha256: row.sha256 } : null];
    }),
  );
}
const EXPECTED = Object.fromEntries(Object.entries(CASES).map(([name, c]) => [name, c.after]));

const run = (t: TestTenant, options?: AssistantFilesSweepOptions, signal?: AbortSignal) =>
  sweepAssistantFiles(
    contextOf(
      ASSISTANT_FILES_SWEEP_JOB,
      getTenantDb(t.tenantId),
      undefined,
      signal ? { signal } : {},
    ),
    options,
  );

describe('assistant.files.sweep', () => {
  const tenants: TestTenant[] = [];
  const tenant = async (): Promise<TestTenant> => {
    const t = await createTestTenant();
    tenants.push(t);
    return t;
  };
  let t: TestTenant;
  let other: TestTenant;
  beforeAll(async () => {
    [t, other] = [await tenant(), await tenant()];
  }, 60_000);
  afterAll(async () => {
    for (const each of tenants) await purgeTenant(each.tenantId);
  });

  it('applies each rule, a second run changes nothing, another tenant is untouched; the hash of a held file stays until it expires', async () => {
    const ids = await seed(t);
    const elsewhere = await seed(other);
    const otherBefore = [await left(other, elsewhere), await written(other)];

    expect(await run(t)).toBeUndefined();
    expect(await left(t, ids)).toEqual(EXPECTED);
    const first = await written(t);
    const swept = (rule: string, names: string[]) => ({
      rule,
      fileIds: names.map((name) => ids[name]).sort(),
    });
    for (const [list, what] of [
      [first.audit, 'assistantFiles.sweep'],
      [first.events, 'assistantFiles.swept'],
    ] as const) {
      expect(list.map((w) => w.what)).toEqual([what, what]);
      const details = list.map((w) => w.detail as { rule: string; fileIds: string[] });
      expect(details.map((d) => ({ ...d, fileIds: [...d.fileIds].sort() }))).toEqual([
        swept('expired', ['expired', 'expiredHeld', 'expiredNoFile']),
        swept('unreachable', ['held', 'letGo', 'bytesGone', 'noFile']),
      ]);
    }

    expect(await run(t)).toBeUndefined();
    expect(await left(t, ids)).toEqual(EXPECTED);
    expect(await written(t)).toEqual(first);
    expect([await left(other, elsewhere), await written(other)]).toEqual(otherBefore);

    // A day later the row of the held file goes too; the free one, still young, stays.
    await inTenant(
      t,
      `update tenant.assistant_files set expires_at = now() - interval '1 second'
        where file_id = $1::uuid`,
      [ids.held],
    );
    expect(await run(t)).toBeUndefined();
    expect(await left(t, ids)).toEqual({ ...EXPECTED, held: null });
  });

  it('killed between two pages, the next run finishes the work', async () => {
    const own = await tenant();
    const ids = await seed(own);
    // The clock is asked at the start, before and after the first page, then before the second.
    let asked = 0;
    const clock = vi.fn(() => {
      asked += 1;
      if (asked === 4) throw new Error('killed');
      return 0;
    });
    await expect(run(own, { page: 2, clock })).rejects.toThrow('killed');
    expect(Object.values(await left(own, ids)).filter((row) => row === null)).toHaveLength(2);
    expect((await written(own)).events).toHaveLength(1);
    expect(await run(own, { page: 2 })).toBeUndefined();
    expect(await left(own, ids)).toEqual(EXPECTED);
  });

  it('ends with `again` when its time is up, each run one page further', async () => {
    const own = await tenant();
    const ids = await seed(own);
    const results: unknown[] = [];
    while (results.length < 20) {
      results.push(await run(own, { page: 1, sliceMs: 0 }));
      if (results.at(-1) === undefined) break;
    }
    // Seven rows change, one per run; the last run finds nothing.
    expect(results).toEqual([...Array(7).fill({ again: { afterSeconds: 0 } }), undefined]);
    expect(await left(own, ids)).toEqual(EXPECTED);
  });

  it('a run that is cut off writes nothing', async () => {
    const own = await tenant();
    await seed(own);
    await expect(run(own, {}, AbortSignal.abort())).rejects.toThrow('run cut off');
    expect(await written(own)).toEqual({ audit: [], events: [] });
  });

  it('is registered for every tenant once a day, whatever its features', () => {
    registerServerJobs();
    expect(jobByName(ASSISTANT_FILES_SWEEP_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
    const schedule = registeredSchedules().find((x) => x.name === ASSISTANT_FILES_SWEEP_JOB);
    expect(schedule).toMatchObject({ everySeconds: 86_400 });
  });
});
