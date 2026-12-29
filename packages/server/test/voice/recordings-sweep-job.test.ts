// `voice.recordings.sweep` as a job (TAS3S05, Q46.77), apart from `recordings-sweep.test.ts` because it
// changes the process's list of jobs: its schedule, and one run through the queue without the feature.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { enqueueJob, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registeredSchedules } from '../../../jobs/src/registry.ts';
import { registerServerJobs } from '../../src/index.ts';
import { VOICE_RECORDINGS_SWEEP_JOB } from '../../src/jobs/voice-recordings-sweep.ts';
import { changeOf } from '../notifications/plain.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { freshTenant } from '../settings-module/rows.ts';
import { GONE, seedRecording, WHOLE, whatIsLeft } from './recordings-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const user = newId();
let a: string;
let b: string;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-voice-sweep-job-')));
  a = (await freshTenant()).tenantId;
  b = (await freshTenant()).tenantId;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeJobsHarness();
  resetJobs();
}, 30_000);

const PAST = { ageHours: 31 * 24 };

describe('as a job', () => {
  it('is daily, on queue bulk, with feature core', () => {
    expect(jobByName(VOICE_RECORDINGS_SWEEP_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
    const schedule = registeredSchedules().find((s) => s.name === VOICE_RECORDINGS_SWEEP_JOB);
    expect(schedule).toMatchObject({ everySeconds: 86_400 });
  });

  it('runs with assistant.voice off, for its own tenant only, whatever its payload names', async () => {
    await overrideFeatures(a, { core: true, 'assistant.voice': false });
    const [mine, theirs] = [await seedRecording(a, user, PAST), await seedRecording(b, user, PAST)];
    // The job reads no payload: one that names another tenant and its recording changes nothing.
    const payload = { tenantId: b, tenant_id: b, id: theirs.id };
    await commitChange(
      getTenantDb(a),
      changeOf((tx) => enqueueJob(tx, VOICE_RECORDINGS_SWEEP_JOB, payload)),
    );
    const ran = await runJobsUntilIdle({ tenantIds: [a] });
    expect(
      ran.filter((r) => r.job === VOICE_RECORDINGS_SWEEP_JOB).map((r) => [r.tenantId, r.outcome]),
    ).toEqual([[a, 'done']]);
    expect(await whatIsLeft(a, mine)).toEqual(GONE);
    expect(await whatIsLeft(b, theirs)).toEqual(WHOLE);
  });
});
