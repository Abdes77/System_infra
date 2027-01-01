// The replay hook `preparation.erasures` (step TPREP1S10; docs/design/part-50.md 4, "After a restore"
// point 1; autobuild/SPEC.md Q50.124): a checklist that was erased stays erased after a tenant restore,
// with its reports and files. One capture (tag `admin-restore-preparation`) and two real runs of one
// workspace, in a process without `TENANT_SECRETS_KEYS`, as the staff side is; another workspace, whose
// rows name the same ids, is never touched.
//
// The moments are written by the test: the capture is dated back, so what is erased now was erased
// after the point, and `at` of the core puts an erasure before it.
import { fileURLToPath } from 'node:url';
import { OUTBOX_SOURCE, writeAuditEntry } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { defineJob, onEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CHECKLIST_ERASED,
  CHECKLIST_REMOVE,
  eraseChecklistsCore,
  removeChecklistRows,
} from '../../../server/src/checklists/erase.ts';
import type { Subject } from '../../../server/src/checklists/index.ts';
import {
  auditAbout,
  FULL,
  filesAfterSweep,
  fullOne,
  leftOf,
  NOTHING,
  SECRET,
  subjectsIn,
} from '../../../server/test/checklists/gone-support.ts';
import {
  type SaveOffice,
  saveOffice,
  trailText,
} from '../../../server/test/checklists/save-support.ts';
import { hangOn, inChange, stored } from '../../../server/test/checklists/support.ts';
import { useLocalStore } from '../../../server/test/files/support.ts';
import {
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  ERASED_AGAIN,
  PREPARATION_ERASURES,
  preparationErasures,
  removePreparationErasures,
} from '../../src/restore/preparation-erasures.ts';
import { registerRestoreReplay } from '../../src/restore/replay.ts';
import { backdateTenant, type RestoreStaff, restoreKit, restoreStaffOwner } from './support.ts';
import { appliedEntries } from './swap-support.ts';

const kit = restoreKit('admin-restore-preparation');
const HOOK_MS = 180_000;
const RUN_CASE_MS = 120_000;
const REASON = 'person_asked';

let staff: RestoreStaff;
let office: SaveOffice;
let other: SaveOffice;
let at: Date;

type Full = Awaited<ReturnType<typeof fullOne>>;
/** What the workspace has at the restore point, named for what becomes of it afterwards. */
let erased: Full;
let inTheMinute: Full;
let longBefore: Full;
let aged: Full;
/** A checklist started on a record after another one on it had been erased. */
let later = '';
let goneBefore = '';
/** One of the other workspace. */
let theirs: Full;

const left = (id: string) => leftOf(office.tenantId, id);
const secondsBefore = (seconds: number) => new Date(at.getTime() - seconds * 1000);
/** Erases it by the core, as a module does; `when` in place of now. */
const erase = (id: string, when?: Date) =>
  inChange(office.callers.owner, ({ tx, actor }) =>
    eraseChecklistsCore(tx, { id }, { by: actor, reason: REASON, at: when }),
  );
/** The rows that name the id, as finely as the database keeps their time. */
const erasureRows = (tenantId: string, id: string) =>
  stored<{ kind: string; at: string; by: string | null }>(
    tenantId,
    `select e.kind, e.at::text as at, e.by::text as by from tenant.preparation_erasures e
      where e.tenant_id = $1::uuid and e.key = $2::text order by e.at`,
    [id],
  );

let ahead = 0;
async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let n = 0; n < 20; n++) {
    // Each call is a new worker, after the lease of the last one.
    ahead += 61_000;
    const offset = ahead;
    const res = await advanceRun(runId, {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    });
    if (res.done || res.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}
async function dryRun(): Promise<RestoreRun> {
  const { runId } = await requestRun(
    { tenantId: office.tenantId, at: at.toISOString(), reason: 'preparation restore test' },
    staff.actor(),
    { source: kit.source },
  );
  return runToEnd(runId);
}
async function restore(): Promise<RestoreRun> {
  const preview = await dryRun();
  expect([preview.state, preview.errorCode]).toEqual(['done', null]);
  const { runId } = await requestRun(
    {
      previewRunId: preview.id,
      confirmSubdomain: office.host.split('.')[0] as string,
      confirmAccessChanges: true,
    },
    staff.actor(),
    { source: kit.source },
  );
  const run = await runToEnd(runId);
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}

beforeAll(async () => {
  await kit.cleanUp();
  useLocalStore();
  vi.stubEnv('TENANT_SECRETS_KEYS', '');
  staff = await restoreStaffOwner();
  office = await saveOffice();
  other = await saveOffice();
  await backdateTenant(office.tenantId);
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);

  erased = await fullOne(office, 'locked');
  inTheMinute = await fullOne(office, 'draft');
  longBefore = await fullOne(office, 'draft');
  aged = await fullOne(office, 'locked');
  theirs = await fullOne(other, 'locked');
  goneBefore = await office.begin();
  const [subject] = (await subjectsIn(office.tenantId, goneBefore)) as [Subject];
  await erase(goneBefore, secondsBefore(30));
  later = await office.begin();
  await hangOn(office.tenantId, later, subject);
  await kit.capture(takenAt);

  await erase(erased.id);
  // The snapshot still has both: the change of the first was under way at the point, and the second
  // stands for everything older, which the hook must leave as the snapshot has it.
  await erase(inTheMinute.id, secondsBefore(59));
  await erase(longBefore.id, secondsBefore(61));
  // As the job does it 30 days after the last record went: nobody was forgotten.
  await inChange(office.callers.owner, async ({ tx, actor }) => {
    const [removed] = await removeChecklistRows(tx, [aged.id]);
    await writeAuditEntry(tx, {
      ...{ actor, action: CHECKLIST_REMOVE, object: { kind: 'checklist', id: aged.id } },
      detail: { checklistId: aged.id, why: 'subject_gone', version: removed?.version ?? 0 },
    });
  });
  // An erasure of one workspace names nothing of another.
  for (const [tenantId, id] of [
    [office.tenantId, theirs.id],
    [other.tenantId, aged.id],
  ]) {
    await stored(
      tenantId as string,
      `insert into tenant.preparation_erasures (tenant_id, kind, key)
       values ($1::uuid, 'checklist', $2::text)`,
      [id],
    );
  }
  for (const { id } of [erased, inTheMinute, longBefore, aged]) {
    expect(await left(id)).toEqual(NOTHING);
  }
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
  vi.unstubAllEnvs();
  await closeConnections();
}, HOOK_MS);

describe('a restore to before an erasure', () => {
  let run: RestoreRun;
  let rowsBefore: Awaited<ReturnType<typeof erasureRows>>;

  it(
    'is refused without the hook, and nothing is changed',
    async () => {
      removePreparationErasures();
      try {
        const refused = await dryRun();
        expect([refused.state, refused.errorCode]).toEqual([
          'failed',
          `replay_missing:${PREPARATION_ERASURES}`,
        ]);
      } finally {
        registerRestoreReplay(preparationErasures);
      }
      expect(await left(aged.id)).toEqual(NOTHING);
    },
    RUN_CASE_MS,
  );

  it(
    'leaves erased what was erased since, and brings back what went for its age',
    async () => {
      rowsBefore = await erasureRows(office.tenantId, erased.id);
      expect(rowsBefore).toHaveLength(1);
      run = await restore();

      expect(await left(erased.id)).toEqual(NOTHING);
      expect(await left(inTheMinute.id)).toEqual(NOTHING);
      expect(await left(longBefore.id)).toEqual(FULL);
      expect(await left(aged.id)).toEqual(FULL);
      // Erased before the point, and what was started on its record afterwards.
      expect(await left(goneBefore)).toEqual(NOTHING);
      expect(await left(later)).toMatchObject({ checklists: 1, subjects: 2 });
      expect(await leftOf(other.tenantId, theirs.id)).toEqual(FULL);
    },
    RUN_CASE_MS,
  );

  it('writes the audit row again, with the version the restore gave, and keeps the erasure', async () => {
    const { tenantId } = office;
    const [first, again, ...more] = await auditAbout(tenantId, erased.id, CHECKLIST_REMOVE);
    expect(more).toEqual([]);
    expect(first).toMatchObject({ why: 'erased', reason: REASON, version: 3 });
    expect(again).toMatchObject({ why: 'erased', reason: ERASED_AGAIN, answers: 1, photos: 1 });
    // A later restore must know this number too: no device may hold a greater one.
    const [detail] = (await appliedEntries(tenantId, run.id)) as [Record<string, unknown>];
    const given = detail.versions as Record<string, number>;
    expect(again?.version).toBe(
      Math.max(Number(given.checklists), Number(given.checklist_answers)),
    );
    expect(await erasureRows(tenantId, erased.id)).toEqual(rowsBefore);
    expect(detail.replays).toContain(PREPARATION_ERASURES);
    expect(await trailText(tenantId)).not.toContain(SECRET);
  });

  it('names the restore point in its entry and its event, and not in the report', async () => {
    const [detail] = (await appliedEntries(office.tenantId, run.id)) as [Record<string, unknown>];
    expect(detail.at).toBe(at.toISOString());
    const events = await stored<{ at: string }>(
      office.tenantId,
      `select o.payload ->> 'at' as at from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = 'tenant.restore.applied'
          and o.payload ->> 'runId' = $2::text`,
      [run.id],
    );
    expect(events).toEqual([{ at: at.toISOString() }]);
    expect(run.report).not.toHaveProperty('at');
  });

  it(
    'delivers `checklist.erased` for what the hook erased',
    async () => {
      const delivered: string[] = [];
      const job = defineJob({
        name: 'preparation_test.erased',
        queue: 'interactive',
        feature: 'core',
        handler: async ({ event }) => {
          delivered.push(String((event?.payload as { id?: unknown } | undefined)?.id));
        },
      });
      onEvent(CHECKLIST_ERASED, job);
      await runJobsUntilIdle({ tenantIds: [office.tenantId] });
      // The events of the first erasures were set aside with every other after the point, so each of
      // these is the one the hook raised, once.
      expect(delivered.toSorted()).toEqual([erased.id, inTheMinute.id].toSorted());
    },
    RUN_CASE_MS,
  );

  it('lets go of the files that came back with it, and of no other', async () => {
    expect(await filesAfterSweep(office, [...erased.files, ...inTheMinute.files])).toEqual([]);
    expect(await filesAfterSweep(office, aged.files)).toEqual(aged.files);
  });

  it(
    'a second restore to the same point finds the erasure again',
    async () => {
      const { tenantId } = office;
      await restore();
      expect(await left(erased.id)).toEqual(NOTHING);
      expect(await left(inTheMinute.id)).toEqual(NOTHING);
      expect(await left(aged.id)).toEqual(FULL);
      expect(await erasureRows(tenantId, erased.id)).toEqual(rowsBefore);
      const reasons = await auditAbout(tenantId, erased.id, CHECKLIST_REMOVE);
      expect(reasons.map(({ reason }) => reason)).toEqual([REASON, ERASED_AGAIN, ERASED_AGAIN]);
    },
    RUN_CASE_MS,
  );
});

it('the hook bundles without sign-in, Stripe, the whole server or a key of a tenant', async () => {
  const entry = '../../src/restore/preparation-erasures.ts';
  const result = await build({
    entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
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
  expect(inputs.some((f) => f.endsWith('/server/src/checklists/erase.ts'))).toBe(true);
  const unwanted = [
    /better-auth/,
    /node_modules\/stripe\//,
    /packages\/server(-admin)?\/src\/(auth|billing|procedures|privacy)\//,
    /packages\/server\/src\/index\.ts$/,
    /\/secret-box\.ts$/,
  ];
  expect(inputs.filter((f) => unwanted.some((pattern) => pattern.test(f)))).toEqual([]);
  // `parseKeyRing` of `@erp/db` takes the name of its variable from the caller.
  const code = result.outputFiles.map(({ text }) => text).join('\n');
  expect(code).not.toContain('TENANT_SECRETS_KEYS');
}, 60_000);
