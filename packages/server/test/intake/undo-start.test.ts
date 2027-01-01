// `intake.undo.start` and `intake.undo.kept` (TIMPS2S05; docs/design/part-40-core.md 4.3 and 5.6;
// autobuild/SPEC.md Q40.161, Q40.164): when a load may be taken back and what each refusal leaves as
// it was, what a start does to the preview, that the sweep and a start agree on a ledger's age, and
// the pages of what was kept. Whose project it is, and what a reader may not see, are attack cases
// too (`../isolation/intake-cases/undo.ts`).
import { contract, eachProcedure, type ProcedureMeta } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { UNDO_JOB } from '../../src/intake/store.ts';
import { KEPT_PAGE } from '../../src/intake/undo.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { contextOf } from '../files/jobs-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { BULK_READER, reportEnv } from '../reports/support.ts';
import type { LoadedRun, LoadOf } from './loaded-run.ts';
import { addRun, call, logOf, okOf, type Reply, refusalOf, sql } from './support.ts';
import {
  create,
  endedLongAgo,
  endsOf,
  F,
  finish,
  ITEM,
  idsIn,
  item,
  items,
  load,
  OLD,
  publishWith,
  ROLES,
  role,
  runRow,
  save,
  slice,
  stopAt,
  type UndoWorkspace,
  undoIds,
  undoWorkspace,
  type Values,
  versionsOf,
} from './undo-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const START = 'intake.undo.start';
const KEPT = 'intake.undo.kept';
const DAY = 86_400_000;
const ACTOR = { userId: null, staffId: null, requestId: 'undo-start-test' };
let ws: UndoWorkspace;

beforeAll(async () => {
  reportEnv()();
  ws = await undoWorkspace();
  // The owner may look at a preview of the draft, and at one as other roles.
  await overrideFeatures(ws.tenantId, { builder: true, 'builder.role_preview': true });
  const publisher = role(newId(), 'publisher', {}, false);
  const grants = { 'config.publish': true };
  await publishWith(ws, { more: [{ ...publisher, body: { ...publisher.body, grants } } as never] });
  const roles = [ROLE_IDS.admin, BULK_READER, ROLES.all, publisher.id];
  await setUserRoles(ws.db, ACTOR, ws.ownerId, roles);
}, 120_000);
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  vi.unstubAllEnvs();
}, 30_000);

// ---------- calls and rows ----------

type Run = Pick<LoadedRun, 'projectId' | 'runId'>;
/** A call as the owner of the projects. */
const as = (path: string, input: object, headers: Record<string, string> = {}): Promise<Reply> =>
  call(ws, ws.members.admin.session, path, input, headers);
const start = ({ projectId, runId }: Run, headers?: Record<string, string>) =>
  as(START, { projectId, runId }, headers);
const started = async (run: Run): Promise<string> => okOf(await start(run)).runId;

const setRun = (runId: string, set: string) =>
  sql(ws, `update tenant.intake_runs set ${set} where tenant_id = $1::uuid and id = $2::uuid`, [
    runId,
  ]);
const setProject = (projectId: string, set: string) =>
  sql(ws, `update tenant.intake_projects set ${set} where tenant_id = $1::uuid and id = $2::uuid`, [
    projectId,
  ]);
/** Puts every row of a run's ledger into this state. */
const setLedger = (runId: string, state: string) =>
  sql(
    ws,
    `update tenant.intake_writes
        set state = $3, kept_reason = case when $3 = 'kept' then 'changed' end
      where tenant_id = $1::uuid and run_id = $2::uuid`,
    [runId, state],
  );
/** What a start may change: the preview, and the runs of the project. */
async function projectNow(projectId: string) {
  const [row] = await sql<{ preview: string | null; runs: string[] }>(
    ws,
    `select p.preview_run_id::text as preview,
            array(select r.id || ' ' || r.state from tenant.intake_runs r
                   where r.tenant_id = p.tenant_id and r.project_id = p.id order by 1) as runs
       from tenant.intake_projects p where p.tenant_id = $1::uuid and p.id = $2::uuid`,
    [projectId],
  );
  return row;
}
const previewOf = async (projectId: string) => (await projectNow(projectId))?.preview;
async function setPreview(projectId: string): Promise<string> {
  const id = newId();
  await setProject(projectId, `preview_run_id = '${id}'`);
  return id;
}

/** The start is refused like this, and nothing moved: no run, no event, and the preview stays. */
async function refused(run: Run, as: string, headers?: Record<string, string>): Promise<void> {
  const preview = await setPreview(run.projectId);
  const before = await projectNow(run.projectId);
  const log = await logOf(ws, run.projectId);
  expect(refusalOf(await start(run, headers))).toBe(as);
  expect(await projectNow(run.projectId)).toEqual({ ...before, preview });
  expect(await logOf(ws, run.projectId)).toEqual(log);
}
/** Slices of one row each, until the undo has taken back its first record. */
async function takeOne(run: LoadedRun, undoRun: string): Promise<void> {
  while (!(await endsOf(ws, run.runId)).includes('undone'))
    await slice(ws, undoRun, { sliceMs: 0 });
}
/** Lets the undo fail for good at its next commit. */
async function fail(undoRun: string): Promise<void> {
  await stopAt(1, () => slice(ws, undoRun, { sliceMs: 0 }, { lastAttempt: true }));
  expect(await runRow(ws, undoRun)).toMatchObject({ state: 'failed', error: 'internal' });
}
async function cancel(run: Run, undoRun: string): Promise<void> {
  okOf(await as('intake.runs.cancel', { projectId: run.projectId, runId: undoRun }));
  await finish(ws, undoRun);
  expect(await runRow(ws, undoRun)).toMatchObject({ state: 'cancelled' });
}
/** One more load of the same project. */
const another = (run: Run, more: Partial<LoadOf> = {}) =>
  items(ws, 1, { projectId: run.projectId, ...more });

// ---------- start ----------

describe('intake.undo.start', () => {
  it('makes the run, clears the preview and queues the job, in one commit', async () => {
    const run = await items(ws, 2, { setsOff: ['webhooks', 'ai'] });
    const { projectId, runId } = run;
    await setPreview(projectId);
    const undoRun = await started(run);
    expect(await previewOf(projectId)).toBeNull();
    const [row] = await sql(
      ws,
      `select kind, state, undoes_run_id::text as undoes, sets_off as "setsOff"
         from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
      [undoRun],
    );
    expect(row).toEqual({
      ...{ kind: 'undo', state: 'queued', undoes: runId },
      setsOff: ['webhooks', 'ai'],
    });
    expect(await logOf(ws, undoRun)).toEqual([
      {
        ...{ log: 'audit', name: 'intake.undo.start', object: `intake_project ${projectId}` },
        detail: { projectId, runId: undoRun, undoesRunId: runId },
      },
      ...[
        { name: 'intake.run.changed', detail: { projectId, runId: undoRun, state: 'queued' } },
        { name: `job.${UNDO_JOB}`, detail: { runId: undoRun } },
      ].map((event) => ({ log: 'event', object: null, ...event })),
    ]);
    await finish(ws, undoRun);
    expect(await versionsOf(ws, idsIn(run))).toEqual({});
  });

  it('of two starts at once one wins', async () => {
    const run = await items(ws, 1);
    const answers = await Promise.all([start(run), start(run)]);
    expect(answers.map(refusalOf).sort()).toEqual(['CONFLICT run_active', 'answered']);
    expect((await projectNow(run.projectId))?.runs).toHaveLength(2);
  });

  it('a closed project may be undone, one on its way out may not', async () => {
    const closed = await items(ws, 1);
    okOf(await as('intake.projects.update', { projectId: closed.projectId, state: 'closed' }));
    await finish(ws, await started(closed));
    expect(await versionsOf(ws, idsIn(closed))).toEqual({});
    const removing = await items(ws, 1);
    // Said before all that is said of the run.
    await addRun(ws, { projectId: removing.projectId, kind: 'collect' });
    await setProject(removing.projectId, `state = 'removing'`);
    await refused(removing, 'CONFLICT project_removing');
  });

  it('`runs.cancel` of an undo queues its job again', async () => {
    const run = await items(ws, 1);
    const undoRun = await started(run);
    const sent = async () =>
      (await logOf(ws, undoRun)).filter(({ name }) => name === 'job.intake.undo').length;
    expect(await sent()).toBe(1);
    await cancel(run, undoRun);
    expect(await sent()).toBe(2);
  });
});

describe('a start that is refused leaves everything as it was', () => {
  it('from a preview of a draft or as other roles', async () => {
    const run = await items(ws, 1);
    await refused(run, 'FORBIDDEN', { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly });
    await refused(run, 'FORBIDDEN', {
      ...{ [PREVIEW_HEADER]: PREVIEW_VALUES.live, [PREVIEW_ROLES_HEADER]: ROLES.all },
    });
    await started(run);
  });

  it("for a run of another project, an unknown one and somebody else's project", async () => {
    const [run, other] = [await items(ws, 1), await items(ws, 1)];
    await refused({ projectId: run.projectId, runId: other.runId }, 'NOT_FOUND');
    await refused({ projectId: run.projectId, runId: newId() }, 'NOT_FOUND');
    await refused({ projectId: run.projectId, runId: 'no id' }, 'NOT_FOUND');
    await refused(await items(ws, 1, { ownerId: ws.mover.userId }), 'NOT_FOUND');
    expect(refusalOf(await start({ projectId: newId(), runId: run.runId }))).toBe('NOT_FOUND');
  });

  it('while any run of the project is queued, running or paused, the load itself too', async () => {
    const run = await items(ws, 1);
    const collect = await addRun(ws, { projectId: run.projectId, kind: 'collect' });
    for (const state of ['queued', 'running', 'paused']) {
      await setRun(collect, `state = '${state}'`);
      await refused(run, 'CONFLICT run_active');
      // Said before what the run is: this one is no load.
      await refused({ ...run, runId: collect }, 'CONFLICT run_active');
    }
    await setRun(collect, `state = 'done', finished_at = now()`);
    await setRun(run.runId, `state = 'running', finished_at = null`);
    await refused(run, 'CONFLICT run_active');
    for (const state of ['failed', 'cancelled']) {
      const ended = await items(ws, 1);
      await setRun(ended.runId, `state = '${state}'`);
      await started(ended);
    }
  });

  it('for a run of another kind, also one with written rows', async () => {
    const run = await items(ws, 1);
    for (const kind of ['collect', 'preview', 'changes', 'people', 'files', 'undo']) {
      await setRun(run.runId, `kind = '${kind}'`);
      await refused(run, 'CONFLICT nothing_to_undo');
    }
  });

  it('for a load that is undone, its ledger swept or not', async () => {
    const run = await items(ws, 1);
    const undoRun = await started(run);
    await finish(ws, undoRun);
    await refused(run, 'CONFLICT already_undone');
    // It is said before the age, and before what stands in a newer load.
    for (const id of [run.runId, undoRun])
      await setRun(id, `finished_at = now() - interval '90 days'`);
    await another(run);
    await refused(run, 'CONFLICT already_undone');
  });

  it('for a load that wrote nothing: no row, or refused ones only', async () => {
    const run = await items(ws, 2);
    await setLedger(run.runId, 'refused');
    await refused(run, 'CONFLICT nothing_to_undo');
    await sql(
      ws,
      'delete from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid',
      [run.runId],
    );
    await refused(run, 'CONFLICT nothing_to_undo');
    await another(run);
    await refused(run, 'CONFLICT nothing_to_undo');
  });

  it.each(['open', 'handed'])('not for a load whose rows are still `%s`', async (state) => {
    const run = await items(ws, 1);
    await setLedger(run.runId, state);
    await started(run);
  });
});

describe('a load that is too old', () => {
  const age = (runId: string, days: number) =>
    setRun(runId, `finished_at = now() - ${days} * interval '1 day'`);
  /** An undo of `run` that broke off so many days ago. */
  const brokeOff = async (run: Run, days: number): Promise<string> => {
    const id = await addRun(ws, {
      ...{ projectId: run.projectId, kind: 'undo', undoesRunId: run.runId, state: 'failed' },
    });
    await age(id, days);
    return id;
  };

  it('is told by its age, whatever is left of its ledger', async () => {
    const run = await items(ws, 2, { finishedDaysAgo: 31 });
    await refused(run, 'CONFLICT too_old');
    // Said before what stands in a newer load.
    await another(run);
    await refused(run, 'CONFLICT too_old');
    // The sweep has come half-way, and then to the end.
    await sql(
      ws,
      `delete from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid and seq = 1`,
      [run.runId],
    );
    await refused(run, 'CONFLICT too_old');
    await sql(
      ws,
      'delete from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid',
      [run.runId],
    );
    await refused(run, 'CONFLICT too_old');
    await started(await items(ws, 1, { finishedDaysAgo: 29 }));
  });

  it('may still be undone within 30 days of an undo that broke off', async () => {
    const run = await items(ws, 1, { finishedDaysAgo: 40 });
    const undoRun = await brokeOff(run, 31);
    await refused(run, 'CONFLICT too_old');
    await age(undoRun, 29);
    // An undo of another load says nothing of this one.
    const other = await items(ws, 1, { finishedDaysAgo: 40 });
    await brokeOff({ ...run, projectId: other.projectId }, 1);
    await refused(other, 'CONFLICT too_old');
    await finish(ws, await started(run));
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
  });

  it('is so for the sweep and for a start alike; a sweep between a start and its job takes nothing', async () => {
    const run = await items(ws, 2, { finishedDaysAgo: 29 });
    const control = await items(ws, 2, { finishedDaysAgo: 29 });
    const undoRun = await started(run);
    const clock = () => Date.now() + 2 * DAY;
    await runIntakeSweep(contextOf('intake.sweep', ws.db, undefined), { clock });
    expect(await endsOf(ws, control.runId)).toEqual([]);
    expect(await endsOf(ws, run.runId)).toEqual(['written', 'written']);
    await finish(ws, undoRun);
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone']);
    expect(await versionsOf(ws, idsIn(run))).toEqual({});
  });
});

describe('a newer load of the project', () => {
  it.each([
    ['written', 'CONFLICT newer_run'],
    ['open', 'CONFLICT newer_run'],
    ['handed', 'CONFLICT newer_run'],
    ['refused', 'answered'],
    ['undone', 'answered'],
    ['kept', 'answered'],
  ])('whose row is `%s`: %s', async (state, answer) => {
    const older = await items(ws, 1);
    const newer = await another(older);
    await setLedger(newer.runId, state);
    if (answer === 'answered') await started(older);
    else await refused(older, answer);
  });

  it('is undone first, then the older one', async () => {
    const older = await items(ws, 1);
    const newer = await another(older);
    await refused(older, 'CONFLICT newer_run');
    // The older one is in nobody's way.
    await finish(ws, await started(newer));
    // Undone counts, whatever its ledger says.
    await setLedger(newer.runId, 'written');
    await finish(ws, await started(older));
    expect(await versionsOf(ws, [...idsIn(older), ...idsIn(newer)])).toEqual({});
  });

  it('is newer by its id when both were made at one moment', async () => {
    const [one, two] = [await items(ws, 1), await items(ws, 1)];
    await setRun(two.runId, `project_id = '${one.projectId}'`);
    for (const { runId } of [one, two]) await setRun(runId, `created_at = '2026-12-31T00:00:00Z'`);
    const [first, last] = one.runId < two.runId ? [one, two] : [two, one];
    const of = ({ runId }: LoadedRun): Run => ({ projectId: one.projectId, runId });
    await refused(of(first), 'CONFLICT newer_run');
    await started(of(last));
  });

  it('counts only as a load, and only in this project', async () => {
    const run = await items(ws, 1);
    await another(run, { kind: 'people' });
    await items(ws, 1);
    await started(run);
  });
});

describe('an undo that stopped', () => {
  it.each(['failed', 'cancelled'])(
    '%s after its first record: no preview counts any more, and a new start ends the load',
    async (how) => {
      const run = await items(ws, 3);
      await setPreview(run.projectId);
      const first = await started(run);
      expect(await previewOf(run.projectId)).toBeNull();
      await takeOne(run, first);
      if (how === 'failed') await fail(first);
      else await cancel(run, first);
      expect(await endsOf(ws, run.runId)).toEqual(['written', 'written', 'undone']);
      expect(await previewOf(run.projectId)).toBeNull();
      expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: null });

      await endedLongAgo(ws, first);
      const again = await started(run);
      await finish(ws, again);
      expect(await versionsOf(ws, idsIn(run))).toEqual({});
      expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: again });
    },
  );

  it('after its first commit, before any record', async () => {
    for (const stop of [fail, null]) {
      const run = await items(ws, 1);
      await setPreview(run.projectId);
      const undoRun = await started(run);
      await slice(ws, undoRun, { sliceMs: 0 });
      if (stop) await stop(undoRun);
      else await cancel(run, undoRun);
      expect(await endsOf(ws, run.runId)).toEqual(['written']);
      expect(await previewOf(run.projectId)).toBeNull();
    }
  });

  it('with every row at its end, before its own end, is started again and ends the load', async () => {
    const run = await items(ws, 2);
    await save(ws.colleague, idsIn(run)[0] as string);
    const first = await started(run);
    await stopAt(1, () => finish(ws, first), 'intake.run.end');
    await setRun(first, `state = 'failed', error_code = 'stalled', finished_at = now()`);
    await endedLongAgo(ws, first);
    expect(await endsOf(ws, run.runId)).toEqual(['kept changed', 'undone']);
    const again = await started(run);
    await finish(ws, again);
    expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: again });
    await refused(run, 'CONFLICT already_undone');
  });
});

// ---------- kept ----------

interface Page {
  kept: { typeId: string; recordId: string; reason: string }[];
  hidden: number;
  nextCursor: string | null;
}
const kept = async (run: Run, cursor?: string | null): Promise<Page> =>
  okOf(
    await as(KEPT, {
      ...{ projectId: run.projectId, runId: run.runId },
      ...(cursor ? { cursor } : {}),
    }),
  );
/** Makes kept rows of these: `seq`, the record and the reason. */
const keep = (
  runId: string,
  rows: readonly { seq: number; recordId: string; reason: string; typeId?: string }[],
) =>
  sql(
    ws,
    `insert into tenant.intake_writes
       (tenant_id, command_id, run_id, seq, object_no, row_no, type_id, record_id, source_object,
        source_key, state, action, written_version, kept_reason)
     select $1::uuid, gen_random_uuid(), $2::uuid, r.seq, 1, r.seq, r.type, r.record, 'Secret table',
            'secret-' || r.seq, 'kept', 'update', 1, r.reason
       from unnest($3::int[], $4::uuid[], $5::text[], $6::uuid[]) as r(seq, record, reason, type)`,
    [
      runId,
      rows.map((r) => r.seq),
      rows.map((r) => r.recordId),
      rows.map((r) => r.reason),
      rows.map((r) => r.typeId ?? ITEM),
    ],
  );
const named = (recordId: string, reason: string, typeId = ITEM) => ({ typeId, recordId, reason });

describe('intake.undo.kept', () => {
  it('names what an undo kept, for the load and for its undo, and nothing of a load nobody undid', async () => {
    const run = await items(ws, 3);
    const [changed, , used] = idsIn(run) as [string, string, string];
    const nothing = { kept: [], hidden: 0, nextCursor: null };
    expect(await kept(run)).toEqual(nothing);
    await save(ws.colleague, changed);
    await create(ws.colleague, { [F.clear]: used });
    const undoRun = await started(run);
    await finish(ws, undoRun);
    const all = {
      kept: [named(changed, 'changed'), named(used, 'in_use')],
      ...{ hidden: 0, nextCursor: null },
    };
    expect(await kept(run)).toEqual(all);
    expect(await kept({ ...run, runId: undoRun })).toEqual(all);
    const collect = await addRun(ws, { projectId: run.projectId, kind: 'collect', state: 'done' });
    expect(await kept({ ...run, runId: collect })).toEqual(nothing);
  });

  it('pages by the ledger: a hidden record keeps its place, and a page may name nobody', async () => {
    const run = await items(ws, 4);
    const [a, b, c, d] = idsIn(run) as [string, string, string, string];
    await setLedger(run.runId, 'undone');
    expect(KEPT_PAGE).toBe(100);
    const at = new Map([
      [1, a],
      [100, b],
      [201, c],
      [300, d],
    ]);
    // Row 1000 and on, out of the way of the load's own four.
    const rows = Array.from({ length: 300 }, (_, i) => ({
      ...{ seq: 1001 + i, reason: 'gone', recordId: newId() },
      ...(at.has(i + 1) && { recordId: at.get(i + 1) as string, reason: 'changed' }),
    }));
    await keep(run.runId, [...rows].reverse());
    const pages: Page[] = [await kept(run)];
    while (pages.at(-1)?.nextCursor) pages.push(await kept(run, pages.at(-1)?.nextCursor));
    expect(pages.map(({ kept, hidden }) => ({ kept, hidden }))).toEqual([
      { kept: [named(a, 'changed'), named(b, 'changed')], hidden: 98 },
      { kept: [], hidden: 100 },
      { kept: [named(c, 'changed'), named(d, 'changed')], hidden: 98 },
    ]);
    // A cursor tells of no record: the last one of a page may be hidden.
    const cursors = pages.map(
      ({ nextCursor }) => nextCursor && Buffer.from(nextCursor, 'base64url').toString(),
    );
    expect(cursors).toEqual(['1100', '1200', null]);
  });

  it('names a record once, with the reason of its first kept row, on the page of that row', async () => {
    const run = await items(ws, 2);
    const [id, other] = idsIn(run) as [string, string];
    // Its row 1 was taken back; kept rows of another run say nothing here.
    await setLedger(run.runId, 'undone');
    await setLedger((await another(run)).runId, 'kept');
    const elsewhere = await items(ws, 1);
    await keep(elsewhere.runId, [{ seq: 2, recordId: id, reason: 'forbidden' }]);
    await keep(run.runId, [
      { seq: 150, recordId: id, reason: 'in_use' },
      { seq: 10, recordId: id, reason: 'rights_changed' },
      { seq: 151, recordId: other, reason: 'cannot_restore' },
      ...Array.from({ length: 99 }, (_, i) => ({
        ...{ seq: 11 + i, recordId: newId(), reason: 'gone' },
      })),
    ]);
    const first = await kept(run);
    expect(first).toMatchObject({ kept: [named(id, 'rights_changed')], hidden: 99 });
    expect(await kept(run, first.nextCursor)).toEqual({
      ...{ kept: [named(other, 'cannot_restore')], hidden: 0, nextCursor: null },
    });
  });

  it('counts the records of a type that is gone, beside those it names', async () => {
    const run = await load(ws, [
      item({}, { typeId: OLD, values: { [F.oldName]: 'Old' } as Values }),
      item(),
    ]);
    const [old, id] = idsIn(run) as [string, string];
    await setLedger(run.runId, 'kept');
    const both = [named(old, 'changed', OLD), named(id, 'changed')];
    expect(await kept(run)).toEqual({ kept: both, hidden: 0, nextCursor: null });
    await publishWith(ws, { old: false });
    try {
      expect(await kept(run)).toEqual({ kept: [both[1]], hidden: 1, nextCursor: null });
    } finally {
      await publishWith(ws, {});
    }
  });

  it('refuses a cursor that is none', async () => {
    const run = await items(ws, 1);
    for (const text of ['', 'x', '-1', '1.5', '1; drop', '12345678901234567', `1.${newId()}`]) {
      const cursor = Buffer.from(text).toString('base64url');
      const answer = await as(KEPT, { projectId: run.projectId, runId: run.runId, cursor });
      expect(refusalOf(answer), text).toBe('VALIDATION cursor:invalid_cursor');
    }
  });
});

it('no procedure of the intake answers an id the undo writes with, nor one of the load', async () => {
  const run = await items(ws, 3);
  await save(ws.colleague, idsIn(run)[0] as string);
  const first = await started(run);
  await takeOne(run, first);
  const ids = await undoIds(ws, run.runId);
  expect(ids).toEqual(Array(3).fill(expect.any(String)));

  const said: [string, unknown][] = [];
  const answered = new Set<string>();
  const ask = async (path: string, runId: string): Promise<Reply['data']> => {
    const { status, data } = await as(path, { projectId: run.projectId, runId });
    said.push([path, data]);
    if (status === 200) answered.add(path);
    return data;
  };
  /** Every procedure that reads, those of later steps too: one that wants more than ids refuses. */
  const reads: string[] = [];
  eachProcedure(contract, (path, procedure) => {
    const { meta } = (procedure as unknown as { '~orpc': { meta: ProcedureMeta } })['~orpc'];
    const name = path.join('.');
    if (name.startsWith('intake.') && meta.effect === 'read') reads.push(name);
  });
  const readAll = async (...runIds: string[]) => {
    for (const path of reads) for (const runId of runIds) await ask(path, runId);
  };
  await readAll(run.runId, first);
  await ask('intake.runs.cancel', first);
  await finish(ws, first);
  await endedLongAgo(ws, first);
  const { runId: again } = await ask(START, run.runId);
  // Until the rows that are left have their new ids.
  while ((await runRow(ws, again)).cursor.phase !== 'undo') await slice(ws, again, { sliceMs: 0 });
  ids.push(...(await undoIds(ws, run.runId)));
  await readAll(again);
  await finish(ws, again);
  await readAll(run.runId, again);

  for (const path of [
    ...['intake.projects.get', 'intake.projects.list', 'intake.runs.get', 'intake.runs.cancel'],
    ...[START, KEPT],
  ])
    expect([...answered], path).toContain(path);
  const secret = [...ids.filter((id) => id !== null), ...run.rows.map((row) => row.commandId)];
  for (const [path, data] of said) {
    const text = JSON.stringify(data);
    for (const id of secret) expect(text, path).not.toContain(id);
    expect(text, path).not.toMatch(/undo_?command/i);
  }
});
