// Case 1 of docs/design/part-40-core.md section 6 at the reading of a source: only the maker of a
// project starts its collect, and the job `intake.collect` believes nothing its event says beyond
// the id of a run that is waiting in the event's own workspace. A forged event can be written by
// nobody through the API; the cases write it as a bug or a stolen worker would.

import type { Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { changed } from '../world.ts';
import {
  type At,
  addProject,
  call,
  colleagues,
  expectAsUnknown,
  forgetEvents,
  type IntakeWorld,
  okOf,
  resetIntake,
  rowsOf,
  runJobs,
  runRow,
  sendEvent,
  storeOf,
  TEST_MS,
} from './support.ts';

const JOB = 'intake.collect';
/** What the runner itself writes for every event, whatever the job does. */
const RUNNER = ['outbox', 'jobs_done'];

/** The control: the owner starts a collect of their own, and the job takes its run up. */
async function ownCollect(s: IntakeWorld): Promise<void> {
  await resetIntake(s);
  await forgetEvents(s);
  const { ids } = s.w.a;
  const { runId } = okOf<{ runId: string }>(
    await call(s, s.owner, 'intake.collect.start', { projectId: ids.intakeProjectId }),
    'intake.collect.start by the owner',
  );
  expect((await runRow(ids.tenantId, runId))?.state).toBe('queued');
  const ran = await runJobs(s);
  expect(ran.map((r) => r.job)).toContain(JOB);
  expect((await runRow(ids.tenantId, runId))?.state, 'the run was taken up').not.toBe('queued');
  await resetIntake(s);
  await forgetEvents(s);
}

/** A's events with `payloads` run the job once each: no row of A, B or C moves, no file is read. */
async function expectNothing(s: IntakeWorld, payloads: { [key: string]: Json }[]): Promise<void> {
  const tenants = [s.w.a, s.w.b, s.c] as const;
  for (const payload of payloads) await sendEvent(s.w.a.ids.tenantId, `job.${JOB}`, payload);
  const before = await Promise.all(tenants.map((t) => rowsOf(t, RUNNER)));
  // The noting works: a read made here is seen.
  s.storeAsked.length = 0;
  await storeOf().stat({ tenantId: s.w.a.ids.tenantId, fileId: s.seeded.intakeFileId });
  expect(s.storeAsked).toEqual([`${s.w.a.ids.tenantId}/${s.seeded.intakeFileId}`]);
  s.storeAsked.length = 0;
  const ran = (await runJobs(s)).filter((r) => r.job === JOB);
  expect(ran.map((r) => [r.tenantId, r.outcome])).toEqual(
    payloads.map(() => [s.w.a.ids.tenantId, 'done']),
  );
  expect(s.storeAsked, 'files asked of the store').toEqual([]);
  for (const [i, t] of tenants.entries()) {
    expect(
      changed(before[i] ?? {}, await rowsOf(t, RUNNER)),
      `what of ${'ABC'[i]} changed`,
    ).toEqual([]);
  }
}

export function cases(at: At): void {
  beforeAll(() => {
    resetJobs();
    registerServerJobs();
  });
  afterAll(async () => {
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [at().w.a.ids.tenantId]),
    );
    resetJobs();
  }, 30_000);

  it(
    "TIMPS1 case 1: collect.start by a colleague starts no run of the owner's project",
    async () => {
      const s = at();
      await ownCollect(s);
      const { ids } = s.w.a;
      const paused = await addProject(ids, ids.ownerId, { run: 'paused' });
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        // One that could start, and one whose paused run would go on.
        for (const projectId of [ids.intakeProjectId, paused.projectId]) {
          await expectAsUnknown(
            s,
            session,
            'intake.collect.start',
            { projectId },
            { projectId: newId() },
            who,
          );
        }
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 1: an event of A that names a waiting run of B or C reads and writes nothing',
    async () => {
      const s = at();
      await ownCollect(s);
      // Runs the job would take up in their own workspace.
      const b = await addProject(s.w.b.ids, s.w.b.ids.ownerId, { run: 'queued' });
      const c = await addProject(s.c, s.c.ownerId, { run: 'queued' });
      await expectNothing(s, [
        { runId: b.runId },
        { runId: c.runId },
        { runId: b.runId, tenantId: s.w.b.ids.tenantId, projectId: b.projectId },
        { runId: c.runId, tenantId: s.c.tenantId, userId: s.c.ownerId },
      ]);
      expect((await runRow(s.w.b.ids.tenantId, b.runId))?.state).toBe('queued');
      expect((await runRow(s.c.tenantId, c.runId))?.state).toBe('queued');
    },
    TEST_MS,
  );

  it(
    "TIMPS1 case 1: an event that names a colleague's finished run reads and writes nothing",
    async () => {
      const s = at();
      await ownCollect(s);
      const ended = [];
      for (const run of ['done', 'failed', 'cancelled']) {
        ended.push(await addProject(s.w.a.ids, s.admin.userId, { run }));
      }
      await expectNothing(
        s,
        ended.map(({ runId }) => ({ runId })),
      );
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 1: an event that names no run reads and writes nothing',
    async () => {
      const s = at();
      await ownCollect(s);
      await expectNothing(s, [
        {},
        { runId: null },
        { runId: newId() },
        { runId: 'no run' },
        { runId: s.w.a.ids.intakeProjectId },
        { projectId: s.w.a.ids.intakeProjectId },
      ]);
    },
    TEST_MS,
  );
}
