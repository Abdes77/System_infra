// The job `voice.recordings.sweep` (TAS3S05, Q46.77): what it takes and what it leaves, run twice and
// twice at once, sounds that cannot be removed, its slice, both directions of a tenant restore, other
// tenants and other kinds of files, and that it runs without the feature. Runs go through
// `voiceRecordingsSweepRun` with the context a runner gives, and once through the queue.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { enqueueJob, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registeredSchedules } from '../../../jobs/src/registry.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  RECORDINGS_SWEEP_SLICE,
  STRANDED_FILES,
  VOICE_RECORDINGS_SWEEP_JOB,
} from '../../src/jobs/voice-recordings-sweep.ts';
import { changeOf } from '../notifications/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { asMigrator, freshTenant } from '../settings-module/fixtures.ts';
import {
  auditOf,
  GONE,
  type Recording,
  type Seed,
  seedRecording,
  sweep,
  WHOLE,
  whatIsLeft,
} from './recordings-support.ts';
import { seam } from './store-seam.ts';

vi.mock('../../src/adapters/object-store.ts', async (original) =>
  (await import('./store-seam.ts')).storeModule(await original()),
);

const DAY = 24;
const objects = mkdtempSync(join(tmpdir(), 'erp-voice-sweep-'));
const user = newId();
let a: string;
let b: string;

const seed = (s: Seed = {}, tenantId = a) => seedRecording(tenantId, user, s);
const left = (r: Recording, tenantId = a) => whatIsLeft(tenantId, r);
const removed = () => seam.removed.map((ref) => ref.fileId);

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
});
beforeEach(async () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', objects);
  seam.reset();
  // Each case has tenants of its own, so a slice holds its rows only.
  [a, b] = await Promise.all([freshTenant(), freshTenant()]).then((t) => [
    t[0].tenantId,
    t[1].tenantId,
  ]);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
}, 30_000);

describe('what is taken', () => {
  it('31 days goes and 29 stays; another tenant and other kinds of files are untouched', async () => {
    const old = await seed({ ageHours: 31 * DAY });
    const young = await seed({ ageHours: 29 * DAY });
    const theirs = await seed({ ageHours: 31 * DAY }, b);
    const theirFile = await seed({ ageHours: 31 * DAY, row: false }, b);
    const others = [
      await seed({ ageHours: 31 * DAY, row: false, kind: 'attachment' }),
      await seed({ ageHours: 2, row: false, kind: 'print_output', status: 'uploading' }),
    ];
    expect(await sweep(a)).toBeUndefined();
    expect(await left(old)).toEqual(GONE);
    expect(await left(young)).toEqual(WHOLE);
    expect(removed()).toEqual([old.fileId]);
    expect(await left(theirs, b)).toEqual(WHOLE);
    expect(await left(theirFile, b)).toEqual({ ...WHOLE, row: false });
    expect(await left(others[0] as Recording)).toEqual({ ...WHOLE, row: false });
    expect(await left(others[1] as Recording)).toMatchObject({ file: 'uploading', sound: true });
    // Counts only: no id of a recording or a person.
    expect(await auditOf(a)).toEqual([
      {
        action: VOICE_RECORDINGS_SWEEP_JOB,
        objectId: a,
        userId: null,
        detail: { recordings: 1, files: 1 },
      },
    ]);
  });

  it('a storing that stopped: after an hour, whole or not', async () => {
    const young = await seed({ status: 'uploading', ageHours: 0.9 });
    const old = await seed({ status: 'uploading', ageHours: 1.1 });
    const noSound = await seed({ status: 'uploading', ageHours: 2, sound: false });
    await sweep(a);
    expect(await left(young)).toEqual({ ...WHOLE, file: 'uploading' });
    expect(await left(old)).toEqual(GONE);
    expect(await left(noSound)).toEqual(GONE);
  });

  it('a restore, a recording without its file row: at once, the sound too', async () => {
    const r = await seed({ fileRow: false });
    await sweep(a);
    expect(await left(r)).toEqual({ row: false, file: null, sound: false });
    // A file row that is marked deleted leads to nothing either.
    const marked = await seed();
    await asMigrator(a, 'update tenant.file_objects set deleted_at = now() where id = $1::uuid', [
      marked.fileId,
    ]);
    await sweep(a);
    expect(await left(marked)).toEqual(GONE);
  });

  it('a restore, a file row without its recording: after an hour, up to 90 days back', async () => {
    const back = await seed({ row: false, sound: false, ageHours: 60 * DAY });
    const withSound = await seed({ row: false, ageHours: 1.1 });
    const young = await seed({ row: false, ageHours: 0.9 });
    const tooOld = await seed({ row: false, ageHours: 91 * DAY });
    let atRemoval: unknown;
    seam.onRemove = async (ref, real) => {
      if (ref.fileId === withSound.fileId) atRemoval = await left(withSound);
      await real();
    };
    await sweep(a);
    expect(atRemoval).toEqual({ ...WHOLE, row: false });
    expect(await left(back)).toEqual(GONE);
    expect(await left(withSound)).toEqual(GONE);
    expect(await left(young)).toEqual({ ...WHOLE, row: false });
    expect(await left(tooOld)).toEqual({ ...WHOLE, row: false });
    // It counts in `storage.bytes` no more: what is not deleted is what was left.
    const [sum] = await asMigrator<{ n: number }>(
      a,
      `select count(*)::int as n from tenant.file_objects
        where tenant_id = $1::uuid and deleted_at is null`,
      [a],
    );
    expect(sum?.n).toBe(2);
  });

  it('the read of the files is a range of file_objects_sweep_idx', async () => {
    const plan = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a]);
        await c.query(
          `insert into tenant.file_objects
             (tenant_id, id, kind, name, content_type, size, status, created_at)
           select $1::uuid, gen_random_uuid(),
                  case when n % 20 = 0 then 'voice_recording' else 'attachment' end, 'f',
                  'audio/wav', 1, case when n % 50 = 0 then 'uploading' else 'clean' end,
                  now() - n * interval '3 hours'
             from generate_series(1, 5000) n`,
          [a],
        );
        await c.query('analyze tenant.file_objects');
        await c.query('analyze tenant.voice_recordings');
        // On so small a table only the choice of index is looked at.
        await c.query('set local enable_seqscan = off');
        await c.query('set local enable_bitmapscan = off');
        const text = STRANDED_FILES.replaceAll('$1', `'${a}'`)
          .replaceAll('$2', `'${new Date().toISOString()}'`)
          .replaceAll('$3', '200');
        const rows = await c.query<Record<string, string>>(`explain (costs off) ${text}`);
        return rows.map((r) => r['QUERY PLAN']).join('\n');
      } finally {
        await c.query('rollback');
      }
    });
    expect(plan).toContain('file_objects_sweep_idx');
    // The statuses and both ends of the time are in the range, not filtered afterwards.
    const range = plan.split('\n').find((l) => l.includes('Index Cond') && l.includes('status'));
    expect(range, plan).toMatch(/uploading.*clean/);
    expect(range?.match(/created_at [<>]/g)).toHaveLength(2);
  });
});

describe('run again', () => {
  const several = () =>
    Promise.all([
      seed({ ageHours: 31 * DAY }),
      seed({ status: 'uploading', ageHours: 2 }),
      seed({ fileRow: false }),
      seed({ row: false, ageHours: 2 }),
    ]);

  it('twice: the second finds nothing and writes nothing', async () => {
    const all = await several();
    const kept = await seed();
    await sweep(a);
    const audit = await auditOf(a);
    expect(audit[0]?.detail).toEqual({ recordings: 3, files: 3 });
    seam.removed = [];
    expect(await sweep(a)).toBeUndefined();
    expect(removed()).toEqual([]);
    expect(await auditOf(a)).toEqual(audit);
    for (const r of all) expect(await left(r)).toMatchObject({ row: false, sound: false });
    expect(await left(kept)).toEqual(WHOLE);
  });

  it('twice at once: each row goes once', async () => {
    const all = await several();
    const kept = await seed();
    let arrived = 0;
    let both = () => {};
    const met = new Promise<void>((resolve) => {
      both = resolve;
    });
    seam.onRemove = async (_ref, real) => {
      arrived += 1;
      // Both runs have read all four before a sound goes.
      if (arrived === 8) both();
      await met;
      await real();
    };
    await Promise.all([sweep(a), sweep(a)]);
    const counts = (await auditOf(a)).map((r) => r.detail as Record<string, number>);
    for (const [key, n] of [
      ['recordings', 3],
      ['files', 3],
    ] as const) {
      expect(counts.reduce((sum, c) => sum + (c[key] ?? 0), 0)).toBe(n);
    }
    for (const r of all) expect(await left(r)).toMatchObject({ row: false, sound: false });
    expect(await left(kept)).toEqual(WHOLE);
  });

  it('a sound that cannot be removed keeps its rows, and the next run tries again', async () => {
    const [bad, good] = [await seed({ ageHours: 32 * DAY }), await seed({ ageHours: 31 * DAY })];
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    seam.onRemove = (ref, real) =>
      ref.fileId === bad.fileId ? Promise.reject(new Error('no')) : real();
    expect(await sweep(a)).toBeUndefined();
    expect(await left(bad)).toEqual(WHOLE);
    expect(await left(good)).toEqual(GONE);
    expect(logged.mock.calls).toEqual([[JSON.stringify({ msg: 'voice.sweep_left', count: 1 })]]);
    seam.onRemove = null;
    await sweep(a);
    expect(await left(bad)).toEqual(GONE);
  });

  it('a removal that never ends does not hold back the others', async () => {
    const [bad, good] = [await seed({ ageHours: 32 * DAY }), await seed({ ageHours: 31 * DAY })];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    seam.onRemove = (ref, real) =>
      ref.fileId === bad.fileId ? new Promise<void>(() => {}) : real();
    await sweep(a, { workMs: 500 });
    expect(await left(bad)).toEqual(WHOLE);
    expect(await left(good)).toEqual(GONE);
  });

  it('without an object store nothing changes', async () => {
    const r = await seed({ ageHours: 31 * DAY });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    seam.configured = false;
    expect(await sweep(a)).toBeUndefined();
    seam.configured = true;
    expect(await left(r)).toEqual(WHOLE);
  });

  it('a run that is cut off asks the store for nothing more and changes no row', async () => {
    const all = [];
    for (let i = 0; i < 12; i++) all.push(await seed({ ageHours: 31 * DAY }));
    const cut = new AbortController();
    seam.onRemove = async (_ref, real) => {
      cut.abort(new Error('cut off'));
      await real();
    };
    await expect(sweep(a, { signal: cut.signal })).rejects.toThrow('cut off');
    // Eight at a time: the ones under way, and no other.
    expect(removed().length).toBeLessThanOrEqual(8);
    for (const r of all) expect(await left(r)).toMatchObject({ row: true, file: 'clean' });
    seam.onRemove = null;
    await sweep(a);
    for (const r of all) expect(await left(r)).toEqual(GONE);
  });
});

describe('the slice', () => {
  /** `n` recordings past their day, without a sound: a missing one is no error. */
  const many = (n: number) =>
    asMigrator(
      a,
      `with r as (
         insert into tenant.voice_recordings
           (tenant_id, id, user_id, file_id, seconds, language, created_at, expires_at)
         select $1::uuid, gen_random_uuid(), $2::uuid, gen_random_uuid(), 1, 'en',
                now() - interval '31 days', now() - interval '1 day'
           from generate_series(1, $3::int) returning file_id)
       insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status, created_at)
       select $1::uuid, file_id, 'voice_recording', 'f.wav', 'audio/wav', 1, 'clean',
              now() - interval '31 days' from r`,
      [a, user, n],
    );
  const count = async () =>
    (
      await asMigrator<{ n: number }>(
        a,
        `select (select count(*) from tenant.voice_recordings where tenant_id = $1::uuid)::int
              + (select count(*) from tenant.file_objects
                  where tenant_id = $1::uuid and deleted_at is null)::int as n`,
        [a],
      )
    )[0]?.n;

  it('201 take two runs', async () => {
    expect(RECORDINGS_SWEEP_SLICE).toBe(200);
    await many(201);
    expect(await sweep(a)).toEqual({ again: { afterSeconds: 1 } });
    expect(await count()).toBe(2);
    expect(await sweep(a)).toBeUndefined();
    expect(await count()).toBe(0);
    expect((await auditOf(a)).map((r) => r.detail)).toEqual([
      { recordings: 200, files: 200 },
      { recordings: 1, files: 1 },
    ]);
  });

  it('is 200 of all kinds together', async () => {
    await many(199);
    await seed({ status: 'uploading', ageHours: 2 });
    await seed({ row: false, ageHours: 2 });
    expect(await sweep(a)).toEqual({ again: { afterSeconds: 1 } });
    expect(removed()).toHaveLength(200);
    expect(await sweep(a)).toBeUndefined();
    expect(await count()).toBe(0);
  });

  it('a full slice of which nothing can be removed waits for the next day', async () => {
    await many(200);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    seam.onRemove = () => Promise.reject(new Error('no'));
    expect(await sweep(a)).toBeUndefined();
    expect(await count()).toBe(400);
  });
});

describe('as a job', () => {
  it('is daily, on queue bulk, with feature core', () => {
    expect(jobByName(VOICE_RECORDINGS_SWEEP_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
    const schedule = registeredSchedules().find((s) => s.name === VOICE_RECORDINGS_SWEEP_JOB);
    expect(schedule).toMatchObject({ everySeconds: 86_400 });
  });

  it('runs with assistant.voice off, for its own tenant only', async () => {
    await overrideFeatures(a, { core: true, 'assistant.voice': false });
    const [mine, theirs] = [
      await seed({ ageHours: 31 * DAY }),
      await seed({ ageHours: 31 * DAY }, b),
    ];
    await commitChange(
      getTenantDb(a),
      changeOf((tx) => enqueueJob(tx, VOICE_RECORDINGS_SWEEP_JOB, {})),
    );
    const ran = await runJobsUntilIdle({ tenantIds: [a] });
    expect(
      ran.filter((r) => r.job === VOICE_RECORDINGS_SWEEP_JOB).map((r) => [r.tenantId, r.outcome]),
    ).toEqual([[a, 'done']]);
    expect(await left(mine)).toEqual(GONE);
    expect(await left(theirs, b)).toEqual(WHOLE);
  });
});
