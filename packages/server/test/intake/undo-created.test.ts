// The job `intake.undo` over records a load created (TIMPS2S03; docs/design/part-40-core.md C19 and
// 5.6; autobuild/SPEC.md Q40.162, Q40.165): which records go and which stay and why, that a stop at
// any commit and a second run write nothing twice, and that nothing ends while an import may still
// write. Who may start it, and what a reader sees of it, are attack cases of `../isolation/`.
//
// Slices are cut by `sliceMs: 0` (a row a run); nothing here waits for the clock.
import { newId } from '@erp/db/id';
import { closeConnections, scratchQueue, withConn } from '@erp/db/testing';
import { dispatchOnce, enqueueJob, jobByName, runJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { applyDeleteRules, fillNumbers, WRITES_SINCE_MAX, writesSince } from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { publishedSchema } from '../../src/inbox/binding.ts';
import { cancelRun, UNDO_JOB } from '../../src/intake/store.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { registerIntakeUndoJob } from '../../src/jobs/intake-undo.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { reportEnv, requestReport } from '../reports/support.ts';
import type { LoadedRun } from './loaded-run.ts';
import { closeTriggerJob, handled, startedBy, useTriggerJob } from './mark-support.ts';
import { inChange, logOf, sql } from './support.ts';
import {
  create,
  deletedOf,
  during,
  endedLongAgo,
  endsOf,
  F,
  finish,
  forgetCommands,
  ITEM,
  idsIn,
  item,
  items,
  linkedIn,
  load,
  moveOwner,
  OLD,
  publishWith,
  ROLES,
  roleOfOwner,
  runRow,
  save,
  slice,
  startUndo,
  stopAt,
  type UndoWorkspace,
  undo,
  undoIdOf,
  undoIds,
  undoWhile,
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

/** Many loads in one test. */
const LONG = 60_000;
let ws: UndoWorkspace;
let stubEnv: () => void;

beforeAll(async () => {
  stubEnv = reportEnv();
  stubEnv();
  ws = await undoWorkspace();
}, 120_000);
afterAll(async () => {
  await closeTriggerJob([ws.tenantId]);
  await closeJobsHarness();
  resetJobs();
  vi.unstubAllEnvs();
}, 30_000);

const actor = { userId: null, staffId: null, requestId: 'undo-created-test' };
const DONE = { state: 'done', error: null } as const;
const none = { removed: 0, restored: 0, kept: {} };
/** Records with their versions, all as the load left them. */
const asLoaded = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, 1]));
const at = (ids: string[], n: number): string => ids.at(n) as string;
const setRun = (runId: string, set: string) =>
  sql(ws, `update tenant.intake_runs set ${set} where tenant_id = $1::uuid and id = $2::uuid`, [
    runId,
  ]);

describe('what goes and what stays', () => {
  it('is on bulk, of the feature intake.core', () => {
    resetJobs();
    registerServerJobs();
    expect(jobByName(UNDO_JOB)).toMatchObject({ queue: 'bulk', feature: 'intake.core' });
    resetJobs();
  });

  it('removes what the load created, newest first, references among the records too', async () => {
    const [company, other] = [newId(), newId()];
    const run = await load(ws, [
      item({}, { recordId: company }),
      item({}, { recordId: other }),
      item({ [F.block]: company, [F.list]: [company, other] }),
      item({ [F.cascade]: other, [F.clear]: company }),
    ]);
    const { projectId } = run;
    await sql(
      ws,
      `update tenant.intake_projects set preview_run_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, newId()],
    );
    const undoRun = await undo(ws, run);
    expect(await versionsOf(ws, idsIn(run))).toEqual({});
    expect(await deletedOf(ws, idsIn(run))).toEqual(idsIn(run).reverse());
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone', 'undone', 'undone']);
    expect(await runRow(ws, undoRun)).toMatchObject({ ...DONE, undo: { ...none, removed: 4 } });
    expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: undoRun });
    for (const id of idsIn(run)) expect(await linkedIn(ws, id)).toEqual([]);
    const [project] = await sql(
      ws,
      `select preview_run_id as preview from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    expect(project).toEqual({ preview: null });
  });

  it.each(['block', 'clear', 'cascade', 'list'] as const)(
    'a record another one points at with %s stays, and so does the one that points',
    async (key) => {
      const run = await items(ws, 2);
      const [used, free] = idsIn(run) as [string, string];
      const pointing = await create(ws.colleague, { [F[key]]: key === 'list' ? [used] : used });
      const undoRun = await undo(ws, run);
      expect(await versionsOf(ws, [used, free, pointing])).toEqual(asLoaded([used, pointing]));
      expect(await endsOf(ws, run.runId)).toEqual(['kept in_use', 'undone']);
      expect(await runRow(ws, undoRun)).toMatchObject({
        ...DONE,
        undo: { removed: 1, restored: 0, kept: { in_use: 1 } },
      });
      // What stays keeps its link, so that a later import knows it; no undo id stands for a write
      // that was not made.
      expect(await linkedIn(ws, used)).toEqual([run.projectId]);
      expect(await undoIds(ws, run.runId)).toEqual([null, expect.any(String)]);
      const [link] = await sql(
        ws,
        `select content_hash is not null as hash from tenant.intake_links
          where tenant_id = $1::uuid and record_id = $2::uuid`,
        [used],
      );
      expect(link).toEqual({ hash: true });
    },
  );

  it('a record a person changed stays, one they changed back too, and one the owner changed', async () => {
    const run = await items(ws, 4);
    const [changed, back, own, free] = idsIn(run) as [string, string, string, string];
    await save(ws.colleague, changed);
    const was = (await ws.store.get(ITEM, back))?.values[F.name];
    await save(ws.colleague, back);
    await save(ws.colleague, back, { [F.name]: was });
    await save(ws.store, own);
    await undo(ws, run);
    expect(await versionsOf(ws, idsIn(run))).toEqual({ [changed]: 2, [back]: 3, [own]: 2 });
    expect(await endsOf(ws, run.runId)).toEqual([
      'kept changed',
      'kept changed',
      'kept changed',
      'undone',
    ]);
    expect(await deletedOf(ws, idsIn(run))).toEqual([free]);
  });

  it("a link of the row that is another record's by now says nothing of this one", async () => {
    const run = await items(ws, 1);
    const [id] = idsIn(run) as [string];
    // Both records are at version 2: only the record the link names tells them apart.
    const version = await save(ws.colleague, id);
    await sql(
      ws,
      `update tenant.intake_links set record_id = $3::uuid, record_version = $4::int
        where tenant_id = $1::uuid and record_id = $2::uuid`,
      [id, newId(), version],
    );
    await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['kept changed']);
    expect(await versionsOf(ws, [id])).toEqual({ [id]: 2 });
  });

  it('more later writes than are asked for are a change, whatever the first of them are', async () => {
    const run = await items(ws, 1);
    const [id] = idsIn(run) as [string];
    // A thousand by the system, which do not count, and after them one of a person.
    const last = 1 + WRITES_SINCE_MAX + 1;
    await sql(
      ws,
      `insert into tenant.record_versions
         (tenant_id, type_id, record_id, version, action, cause, actor_user_id)
       select $1::uuid, $2::uuid, $3::uuid, v, 'update',
              case when v < $4::int then '{"kind":"number"}'::jsonb end,
              case when v = $4::int then $5::uuid end
         from generate_series(2, $4::int) v`,
      [ITEM, id, last, ws.mover.userId],
    );
    const { records } = await recordTablesOf(ws.db);
    await sql(
      ws,
      `update ${records} set version = $3::int where tenant_id = $1::uuid and id = $2::uuid`,
      [id, last],
    );
    await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['kept changed']);
    expect(await versionsOf(ws, [id])).toEqual({ [id]: last });
  });

  it('a value a delete rule cleared is a change', async () => {
    const pointedAt = await create(ws.colleague);
    const run = await load(ws, [item({ [F.clear]: pointedAt })]);
    await ws.colleague.remove(ITEM, pointedAt, { expectedVersion: 1 });
    const schema = await publishedSchema(ws.tenantId);
    await applyDeleteRules({ db: ws.db, schema }, { typeId: ITEM, recordId: pointedAt, limit: 10 });
    const [id] = idsIn(run) as [string];
    expect(await writesSince(ws.db, ITEM, id, 1)).toMatchObject([{ version: 2, cause: 'link' }]);
    await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['kept changed']);
  });

  it('a record that is gone, or that the owner may not read any more, is gone', async () => {
    const run = await items(ws, 2);
    const [deleted] = idsIn(run) as [string];
    await ws.colleague.remove(ITEM, deleted, { expectedVersion: 1 });
    await roleOfOwner(ws, ROLES.blind);
    try {
      await undo(ws, run);
    } finally {
      await roleOfOwner(ws, ROLES.all);
    }
    expect(await endsOf(ws, run.runId)).toEqual(['kept gone', 'kept gone']);
    expect(await deletedOf(ws, idsIn(run))).toEqual([deleted]);
  });

  it('without the right to delete everything is forbidden, whatever else is true of it', async () => {
    const run = await items(ws, 3);
    const [used, changed] = idsIn(run) as [string, string];
    await create(ws.colleague, { [F.block]: used });
    await save(ws.colleague, changed);
    // The rights of the moment: this process knew the owner's roles a moment ago.
    await roleOfOwner(ws, ROLES.keeper);
    try {
      const undoRun = await undo(ws, run);
      expect(await runRow(ws, undoRun)).toMatchObject({
        undo: { ...none, kept: { forbidden: 3 } },
      });
    } finally {
      await roleOfOwner(ws, ROLES.all);
    }
    expect(Object.keys(await versionsOf(ws, idsIn(run)))).toHaveLength(3);
  });

  it('a right that is lost between two slices counts from the next one', async () => {
    const run = await items(ws, 2);
    const undoRun = await startUndo(ws, run);
    try {
      await during(
        { action: 'record.delete', objectId: at(idsIn(run), -1) },
        () => roleOfOwner(ws, ROLES.keeper),
        () => finish(ws, undoRun, { sliceMs: 0 }),
      );
    } finally {
      await roleOfOwner(ws, ROLES.all);
    }
    expect(await endsOf(ws, run.runId)).toEqual(['kept forbidden', 'undone']);
  });

  it('the unit of the owner is that of the moment too', async () => {
    await roleOfOwner(ws, ROLES.placed);
    try {
      // From here on, if not before, this process has the owner's unit for 30 seconds: none, or an
      // earlier one. A right that came with the new unit tells which one the undo goes by.
      expect(
        await recipientAccess(ws.db, ws.tenantId, ws.ownerId, 'undo-created-test'),
      ).not.toBeNull();
      const [old, unit] = [await moveOwner(ws), await moveOwner(ws)];
      const run = await load(ws, [item({ [F.branch]: old }), item({ [F.branch]: unit })]);
      await undo(ws, run);
      expect(await endsOf(ws, run.runId)).toEqual(['kept forbidden', 'undone']);
    } finally {
      await roleOfOwner(ws, ROLES.all);
    }
  });

  it('a refusal of the store that is none of these keeps the record as cannot_restore', async () => {
    const run = await items(ws, 2);
    const [id] = idsIn(run) as [string];
    // The id was used for another record, which the store refuses as `key_reused`.
    await undoWhile(ws, run, async () => {
      const values = { [F.name]: 'Other' } as Values;
      await ws.store.create(ITEM, { values, commandId: await undoIdOf(ws, id) });
    });
    expect(await endsOf(ws, run.runId)).toEqual(['kept cannot_restore', 'undone']);
    expect(await versionsOf(ws, [id])).toEqual(asLoaded([id]));
  });

  it("the record's links go in this project and stay in another one", async () => {
    const run = await items(ws, 1);
    const [id] = idsIn(run) as [string];
    const other = await items(ws, 1);
    await sql(
      ws,
      `insert into tenant.intake_links
         (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version, run_id)
       select tenant_id, p, source_object, 'second', type_id, record_id, record_version, run_id
         from tenant.intake_links, unnest($3::uuid[]) p
        where tenant_id = $1::uuid and record_id = $2::uuid`,
      [id, [run.projectId, other.projectId]],
    );
    await undo(ws, run);
    expect(await linkedIn(ws, id)).toEqual([other.projectId]);
    expect(await linkedIn(ws, at(idsIn(other), 0))).toEqual([other.projectId]);
  });
});

describe('between the reading of a page and the turn of a row', () => {
  const cases: [string, (id: string) => Promise<unknown>, end: string, versions: number[]][] = [
    ['a person saves the record', (id) => save(ws.colleague, id), 'kept changed', [2]],
    ['a person points at it', (id) => create(ws.colleague, { [F.clear]: id }), 'kept in_use', [1]],
    [
      'a person deletes it',
      (id) => ws.colleague.remove(ITEM, id, { expectedVersion: 1 }),
      'kept gone',
      [],
    ],
    [
      // The delete of a slice that was cut off, and that this one could not see yet.
      "the undo's own delete lands",
      async (id) =>
        ws.store.remove(ITEM, id, { expectedVersion: 1, commandId: await undoIdOf(ws, id) }),
      'undone',
      [],
    ],
    [
      // The store refuses the id it knows from another write (`key_reused`).
      'the owner saves the record with the id of the undo',
      async (id) => save(ws.store, id, undefined, await undoIdOf(ws, id)),
      'kept cannot_restore',
      [2],
    ],
  ];
  it.each(cases)('%s', async (_, happens, end, versions) => {
    const run = await items(ws, 2);
    const [id] = idsIn(run) as [string];
    await undoWhile(ws, run, () => happens(id));
    expect(await endsOf(ws, run.runId)).toEqual([end, 'undone']);
    expect(Object.values(await versionsOf(ws, [id]))).toEqual(versions);
  });

  it('a save of the owner with the id of the undo, before its page is read, is a change', async () => {
    const run = await items(ws, 2);
    const [id] = idsIn(run) as [string];
    const undoRun = await startUndo(ws, run);
    await during(
      { action: 'intake.run.take_back' },
      async () => save(ws.store, id, undefined, await undoIdOf(ws, id)),
      () => finish(ws, undoRun, { sliceMs: 0 }),
    );
    expect(await endsOf(ws, run.runId)).toEqual(['kept changed', 'undone']);
  });
});

describe('what the intake itself wrote is no change', () => {
  /** A write of a load on a record of another one, under a source key of its own; settled. */
  const second = (run: LoadedRun, kind: 'load' | 'people') =>
    load(
      ws,
      [
        {
          ...item({ [F.name]: 'Written over' }),
          recordId: at(idsIn(run), 0),
          pass: kind === 'people' ? 3 : 1,
        },
      ],
      { projectId: run.projectId, kind },
    );

  it('two rows of the source became one record: the write that was taken back does not count', async () => {
    const run = await items(ws, 1);
    const [id] = idsIn(run) as [string];
    const later = await second(run, 'load');
    // As the undo of the later load leaves it: the old value again, under an undo id.
    const undoId = newId();
    await save(ws.store, id, { [F.name]: 'As before' }, undoId);
    await sql(
      ws,
      `update tenant.intake_writes set state = 'undone', undo_command_id = $3::uuid
        where tenant_id = $1::uuid and run_id = $2::uuid`,
      [later.runId, undoId],
    );
    expect(await versionsOf(ws, [id])).toEqual({ [id]: 3 });
    expect(await linkedIn(ws, id)).toEqual([run.projectId, run.projectId]);
    await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
    expect(await linkedIn(ws, id)).toEqual([]);
  });

  it('a later load that still stands counts, and so does a person beside one taken back', async () => {
    const run = await items(ws, 1);
    await second(run, 'load');
    await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['kept changed']);

    const next = await items(ws, 1);
    const later = await second(next, 'load');
    await save(ws.colleague, at(idsIn(next), 0));
    await sql(
      ws,
      `update tenant.intake_writes set state = 'undone'
        where tenant_id = $1::uuid and run_id = $2::uuid`,
      [later.runId],
    );
    await undo(ws, next);
    expect(await endsOf(ws, next.runId)).toEqual(['kept changed']);
  });

  it.each(['people', 'files'])(
    'what a run of kind %s added goes with the record; not that of another project',
    async (kind) => {
      const run = await items(ws, 1);
      await setRun((await second(run, 'people')).runId, `kind = '${kind}'`);
      // Its link is behind, as after a write in between: the ledger alone tells whose write it was.
      await sql(
        ws,
        `update tenant.intake_links set record_version = 1
        where tenant_id = $1::uuid and record_id = $2::uuid`,
        [at(idsIn(run), 0)],
      );
      await undo(ws, run);
      expect(await endsOf(ws, run.runId)).toEqual(['undone']);

      const next = await items(ws, 1);
      const other = await second({ ...next, projectId: run.projectId }, 'people');
      await setRun(other.runId, `kind = '${kind}'`);
      await undo(ws, next);
      expect(await endsOf(ws, next.runId)).toEqual(['kept changed']);
    },
  );

  it('a record that got its number after the load goes all the same', async () => {
    const run = await items(ws, 2);
    const changed = at(idsIn(run), 0);
    await publishWith(ws, { serial: true });
    const schema = await publishedSchema(ws.tenantId);
    await save(ws.colleague, changed);
    for (let more = true; more; )
      ({ more } = await fillNumbers({ db: ws.db, schema }, { fieldId: F.serial, limit: 100 }));
    const [, numbered] = idsIn(run) as [string, string];
    expect(await writesSince(ws.db, ITEM, numbered, 1)).toMatchObject([{ cause: 'number' }]);
    await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['kept changed', 'undone']);
  });
});

describe('a stop, and a second run', () => {
  /** A load whose records point at each other, one of them kept. */
  async function mixed(): Promise<{ run: LoadedRun; stays: string }> {
    const first = newId();
    const run = await load(ws, [
      item({}, { recordId: first }),
      item(),
      item({ [F.cascade]: first }),
    ]);
    const stays = at(idsIn(run), 1);
    await save(ws.colleague, stays);
    return { run, stays };
  }
  async function expectTakenBack(run: LoadedRun, stays: string, undoRun: string) {
    expect(await versionsOf(ws, idsIn(run))).toEqual({ [stays]: 2 });
    const [first, , third] = idsIn(run);
    expect(await deletedOf(ws, idsIn(run)), 'each once').toEqual([third, first]);
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'kept changed', 'undone']);
    expect(await runRow(ws, undoRun)).toMatchObject({
      ...DONE,
      undo: { removed: 2, restored: 0, kept: { changed: 1 } },
    });
    expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: undoRun });
    expect(await linkedIn(ws, first as string)).toEqual([]);
  }

  it.each([
    ['in one slice', undefined, false],
    ['a row a slice', 0, false],
    ['with the command log emptied after the stop', undefined, true],
    ['a row a slice, with the command log emptied', 0, true],
  ] as const)(
    'stopped at every commit, %s: nothing is written twice',
    async (_, sliceMs, forgets) => {
      const options = sliceMs === undefined ? {} : { sliceMs };
      let stops = 0;
      for (let n = 1; ; n++) {
        const { run, stays } = await mixed();
        const undoRun = await startUndo(ws, run);
        const { stopped } = await stopAt(n, () => finish(ws, undoRun, options));
        if (stopped) {
          stops += 1;
          if (forgets) await forgetCommands(ws);
          expect((await runRow(ws, undoRun)).state).toMatch(/^(queued|running)$/);
          await finish(ws, undoRun, options);
        }
        await expectTakenBack(run, stays, undoRun);
        if (!stopped) break;
      }
      // Take-up, settled, ids, two deletes, their record and the end at the least.
      expect(stops).toBeGreaterThanOrEqual(7);
    },
    LONG,
  );

  it('a failed undo is started again once its last write is surely over, with ids of its own', async () => {
    const { run, stays } = await mixed();
    const failed = await startUndo(ws, run);
    // The newest is deleted, and the attempt that was to record it is the last.
    const last = () => slice(ws, failed, {}, { lastAttempt: true });
    await stopAt(1, last, 'intake.run.take_back');
    expect(await runRow(ws, failed)).toMatchObject({ state: 'failed', error: 'internal' });
    expect(await endsOf(ws, run.runId)).toEqual(['written', 'written', 'written']);
    const before = await undoIds(ws, run.runId);
    const again = await startUndo(ws, run);
    const result = await slice(ws, again);
    expect(result?.again.afterSeconds).toBeGreaterThan(20);
    expect(result?.again.afterSeconds).toBeLessThanOrEqual(30);
    expect(await undoIds(ws, run.runId), 'nothing begins while it waits').toEqual(before);
    await endedLongAgo(ws, failed);
    await finish(ws, again);
    await expectTakenBack(run, stays, again);
  });

  it('after a restore an old id is not sent again, and the present version counts', async () => {
    const run = await items(ws, 1);
    const [id] = idsIn(run) as [string];
    const failed = await startUndo(ws, run);
    const last = () => slice(ws, failed, {}, { lastAttempt: true });
    await stopAt(1, last, 'intake.run.take_back');
    expect(await deletedOf(ws, [id])).toEqual([id]);
    // As a restore of the workspace leaves it: the record back at a higher version, no trace in its
    // history, and the command log not rewound.
    const { records } = await recordTablesOf(ws.db);
    await sql(
      ws,
      `update ${records} set deleted_at = null, version = 7 where tenant_id = $1::uuid and id = $2::uuid`,
      [id],
    );
    await sql(
      ws,
      `delete from tenant.record_versions
        where tenant_id = $1::uuid and record_id = $2::uuid and version > 1`,
      [id],
    );
    await endedLongAgo(ws, failed);
    await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
    expect(await versionsOf(ws, [id])).toEqual({});
    expect(await deletedOf(ws, [id])).toEqual([id]);
  });

  it('a cancelled undo is started again: what it did counts, what is left gets a new id', async () => {
    const run = await items(ws, 3);
    const cancelled = await startUndo(ws, run);
    // The slices of taking up, settling, ids and the first row.
    while (!(await endsOf(ws, run.runId)).includes('undone'))
      await slice(ws, cancelled, { sliceMs: 0 });
    const before = await undoIds(ws, run.runId);
    await cancelRun(ws.db, actor, ws.ownerId, run.projectId, cancelled);
    expect(await slice(ws, cancelled, { sliceMs: 0 })).toBeUndefined();
    expect(await runRow(ws, cancelled)).toMatchObject({
      state: 'cancelled',
      undo: { ...none, removed: 1 },
    });
    expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: null });
    expect(await endsOf(ws, run.runId)).toEqual(['written', 'written', 'undone']);

    await endedLongAgo(ws, cancelled);
    const again = await startUndo(ws, run);
    while ((await runRow(ws, again)).cursor.phase !== 'undo')
      await slice(ws, again, { sliceMs: 0 });
    // From the start it tells of the whole load, not of this run alone.
    expect(await runRow(ws, again)).toMatchObject({
      cursor: { done: 1, total: 3 },
      undo: { ...none, removed: 1 },
    });
    await finish(ws, again);
    expect(await runRow(ws, again)).toMatchObject({ ...DONE, undo: { ...none, removed: 3 } });
    const after = await undoIds(ws, run.runId);
    expect(after[2]).toBe(before[2]);
    for (const n of [0, 1]) expect(after[n]).not.toBe(before[n]);
    expect(await deletedOf(ws, idsIn(run))).toEqual(idsIn(run).reverse());
  });

  it('a cancel wins over the end, and leaves the load as one that is not undone', async () => {
    const run = await items(ws, 1);
    const undoRun = await startUndo(ws, run);
    await during(
      { action: 'record.delete' },
      () => cancelRun(ws.db, actor, ws.ownerId, run.projectId, undoRun),
      () => finish(ws, undoRun),
    );
    expect(await runRow(ws, undoRun)).toMatchObject({ state: 'cancelled', undo: { removed: 1 } });
    expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: null });
  });

  it('a run that ended meanwhile records nothing more', async () => {
    const run = await items(ws, 2);
    const undoRun = await startUndo(ws, run);
    await during(
      { action: 'record.delete' },
      () => setRun(undoRun, `state = 'failed', error_code = 'stalled', finished_at = now()`),
      () => finish(ws, undoRun),
    );
    expect(await endsOf(ws, run.runId)).toEqual(['written', 'written']);
    expect(await runRow(ws, undoRun)).toMatchObject({ state: 'failed', error: 'stalled' });
  });

  it('a slice that is cut off deletes nothing more, and records nothing', async () => {
    const run = await items(ws, 3);
    const undoRun = await startUndo(ws, run);
    const runner = new AbortController();
    await expect(
      during(
        { action: 'record.delete' },
        async () => runner.abort(),
        () => slice(ws, undoRun, {}, { signal: runner.signal }),
      ),
    ).rejects.toThrow('the slice was cut off');
    expect(await deletedOf(ws, idsIn(run))).toEqual([at(idsIn(run), -1)]);
    expect(await endsOf(ws, run.runId)).toEqual(['written', 'written', 'written']);
    await finish(ws, undoRun);
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone', 'undone']);
    expect(await deletedOf(ws, idsIn(run))).toEqual(idsIn(run).reverse());
  });

  it('an error after the last page: only the end is made again', async () => {
    const run = await items(ws, 2);
    const undoRun = await startUndo(ws, run);
    const { stopped } = await stopAt(1, () => finish(ws, undoRun), 'intake.run.end');
    expect(stopped).toBe(true);
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone']);
    expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: null });
    expect((await stopAt(99, () => finish(ws, undoRun))).commits).toBe(1);
    expect(await runRow(ws, undoRun)).toMatchObject({ ...DONE, undo: { ...none, removed: 2 } });
    expect(await runRow(ws, run.runId)).toMatchObject({ undoneBy: undoRun });
  });

  it('an error of the store that is no refusal fails the attempt, and the record is not kept', async () => {
    const run = await items(ws, 1);
    const undoRun = await startUndo(ws, run);
    await expect(
      during(
        { action: 'record.delete' },
        () => Promise.reject(new Error('the database is away')),
        () => finish(ws, undoRun),
      ),
    ).rejects.toThrow('the database is away');
    expect(await endsOf(ws, run.runId)).toEqual(['written']);
    await finish(ws, undoRun);
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
  });
});

describe('what a load left unsettled', () => {
  /** Gives the rows of `run` an import in this state, ended so many seconds ago. */
  async function importOf(run: LoadedRun, status: string, endedAgo: number | null) {
    await sql(
      ws,
      `insert into tenant.imports
         (tenant_id, id, type_id, mode, status, header, rows, created_by, finished_at)
       select distinct $1::uuid, import_id, $3::uuid, 'upsert', $4, '["id"]'::jsonb, 1, $5::uuid,
              now() - $6::int * interval '1 second'
         from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid
       on conflict (tenant_id, id) do update
          set status = excluded.status, finished_at = excluded.finished_at`,
      [run.runId, ITEM, status, ws.ownerId, endedAgo],
    );
  }
  const WAITS = { again: { afterSeconds: 30 } };

  it('waits for the import of a cancelled load, and takes back its last rows too', async () => {
    const run = await items(ws, 2, { unsettled: true });
    await setRun(run.runId, `state = 'cancelled'`);
    // A third row the import has not come to yet.
    const [recordId, commandId] = [newId(), newId()];
    await sql(
      ws,
      `insert into tenant.intake_writes
         (tenant_id, command_id, run_id, seq, import_id, line, object_no, row_no, type_id,
          record_id, source_object, source_key)
       select tenant_id, $3::uuid, run_id, 3, import_id, 3, object_no, 3, type_id, $4::uuid,
              source_object, 'last'
         from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid and seq = 1`,
      [run.runId, commandId, recordId],
    );
    await importOf(run, 'running', null);
    const undoRun = await startUndo(ws, run);
    const moved = async () =>
      (
        await sql<{ moved: string }>(
          ws,
          `select progress_at::text as moved from tenant.intake_runs
            where tenant_id = $1::uuid and id = $2::uuid`,
          [undoRun],
        )
      )[0]?.moved;
    expect(await slice(ws, undoRun)).toEqual(WAITS);
    const first = await moved();
    expect(await slice(ws, undoRun)).toEqual(WAITS);
    expect(await moved(), 'the sweep sees that it is at work').not.toBe(first);
    expect(await endsOf(ws, run.runId)).toEqual(['handed', 'handed', 'handed']);
    expect((await runRow(ws, undoRun)).cursor).toEqual({ phase: 'settle', done: 0, total: 3 });

    await ws.store.create(ITEM, {
      id: recordId,
      values: { [F.name]: 'Last' } as Values,
      commandId,
    });
    await importOf(run, 'cancelled', 0);
    expect(await slice(ws, undoRun)).toEqual(WAITS);
    await importOf(run, 'cancelled', 299);
    expect(await slice(ws, undoRun)).toEqual(WAITS);
    await importOf(run, 'cancelled', 301);
    await finish(ws, undoRun);
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone', 'undone']);
    expect(await versionsOf(ws, [...idsIn(run), recordId])).toEqual({});
  });

  it('an import that expired a minute ago may still write; one that is done does not', async () => {
    const run = await items(ws, 1, { unsettled: true });
    await importOf(run, 'failed', 60);
    const undoRun = await startUndo(ws, run);
    expect(await slice(ws, undoRun)).toEqual(WAITS);
    expect(await endsOf(ws, run.runId)).toEqual(['handed']);
    await importOf(run, 'done', 0);
    await finish(ws, undoRun);
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
  });

  it('settles no longer than a slice lasts', async () => {
    const run = await items(ws, 1);
    // One more than `settleRun` takes in a commit; none of them was ever written.
    await sql(
      ws,
      `insert into tenant.intake_writes
         (tenant_id, command_id, run_id, seq, object_no, row_no, type_id, record_id,
          source_object, source_key)
       select $1::uuid, gen_random_uuid(), $2::uuid, n + 1, 1, n + 1, $3::uuid,
              gen_random_uuid(), 'Secret table', n::text
         from generate_series(1, 1001) n`,
      [run.runId, ITEM],
    );
    const undoRun = await startUndo(ws, run);
    expect(await slice(ws, undoRun, { sliceMs: 0 })).toEqual({ again: { afterSeconds: 0 } });
    expect((await endsOf(ws, run.runId)).filter((end) => end === 'handed')).toHaveLength(1);
    expect((await runRow(ws, undoRun)).cursor).toEqual({ phase: 'settle', done: 0, total: 2 });
    await finish(ws, undoRun);
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, removed: 1 });
  });

  it('settles older runs of the project first, and each once', async () => {
    const old = await items(ws, 1, { unsettled: true, finishedDaysAgo: 3 });
    const more = { projectId: old.projectId, unsettled: true };
    // The same record again, by its key at the source: its link is right only in this order.
    const [{ object, key, typeId, recordId } = expect.fail()] = old.rows;
    const over = { object, key, typeId, recordId, values: { [F.name]: 'Over' } as Values };
    const between = await load(ws, [over], { ...more, finishedDaysAgo: 2 });
    const run = await items(ws, 1, more);
    await undo(ws, run);
    const settled = (await logOf(ws, old.projectId))
      .filter((l) => l.name === 'intake.run.settle')
      .map((l) => l.detail.runId);
    expect(settled).toEqual([old.runId, between.runId, run.runId]);
    expect(await endsOf(ws, old.runId)).toEqual(['written']);
    expect(await endsOf(ws, run.runId)).toEqual(['undone']);
    const [link] = await sql(
      ws,
      `select record_version as version from tenant.intake_links
        where tenant_id = $1::uuid and record_id = $2::uuid`,
      [recordId],
    );
    expect(link).toEqual({ version: 2 });
  });

  it('a row that turns up before the end sends the run back to the first phase', async () => {
    const run = await items(ws, 2);
    const undoRun = await startUndo(ws, run);
    await during(
      { action: 'intake.run.take_back' },
      () =>
        inChange(ws, async (tx) => {
          await tx.query(
            `insert into tenant.intake_writes
               (tenant_id, command_id, run_id, seq, object_no, row_no, type_id, record_id,
                source_object, source_key)
             values ($1::uuid, $2::uuid, $3::uuid, 9, 1, 9, $4::uuid, $5::uuid, 'Secret table', 'x')`,
            [tx.tenantId, newId(), run.runId, ITEM, newId()],
          );
        }),
      () => finish(ws, undoRun),
    );
    expect(await endsOf(ws, run.runId)).toEqual(['undone', 'undone', 'refused']);
    expect(await runRow(ws, undoRun)).toMatchObject({
      ...DONE,
      cursor: { done: 2, total: 2 },
      undo: { ...none, removed: 2 },
    });
  });
});

describe('the run', () => {
  it('without a load of the project behind it fails as nothing_to_undo', async () => {
    const run = await items(ws, 1);
    const other = await items(ws, 1);
    const people = await load(ws, [], { projectId: run.projectId, kind: 'people' });
    for (const runId of [undefined, other.runId, people.runId, newId()]) {
      const undoRun = await startUndo(ws, { projectId: run.projectId, ...(runId && { runId }) });
      expect(await slice(ws, undoRun)).toBeUndefined();
      expect(await runRow(ws, undoRun)).toMatchObject({
        state: 'failed',
        error: 'nothing_to_undo',
      });
    }
    expect(Object.keys(await versionsOf(ws, [...idsIn(run), ...idsIn(other)]))).toHaveLength(2);
  });

  it('over a load that also changed a record it did not make removes only what it made', async () => {
    const there = await create(ws.colleague);
    const run = await load(ws, [item({}, { recordId: there }), item()]);
    const undoRun = await undo(ws, run);
    // This load kept no plan; what happens with one is `undo-updated.test.ts`.
    expect(await runRow(ws, undoRun)).toMatchObject({
      ...DONE,
      undo: { ...none, removed: 1, kept: { rights_changed: 1 } },
    });
    expect(await versionsOf(ws, idsIn(run))).toEqual({ [there]: 2 });
  });

  it('counts records, not rows, and no record twice in a page', async () => {
    const run = await items(ws, 2);
    const [id] = idsIn(run) as [string];
    await sql(
      ws,
      `insert into tenant.intake_writes
         (tenant_id, command_id, run_id, seq, object_no, row_no, type_id, record_id, source_object,
          source_key, state, action, written_version)
       select tenant_id, $3::uuid, run_id, 3, 1, 3, type_id, record_id, source_object, 'twin',
              state, action, written_version
         from tenant.intake_writes where tenant_id = $1::uuid and record_id = $2::uuid`,
      [id, newId()],
    );
    const undoRun = await undo(ws, run);
    expect(await endsOf(ws, run.runId)).toEqual(['kept gone', 'undone', 'undone']);
    // `toEqual`: the pages told of one kept as well, the end does not.
    expect((await runRow(ws, undoRun)).undo).toEqual({ ...none, removed: 2 });
    const pages = (await logOf(ws, undoRun)).filter((l) => l.name === 'intake.run.take_back');
    expect(pages.map((l) => l.detail.removed)).toEqual([2, 0]);
  });

  it(
    'goes through more rows than a commit takes, in each phase',
    async () => {
      const run = await items(ws, 1);
      const rows = 1_201;
      // Records that are not there: each row is read and kept.
      await sql(
        ws,
        `insert into tenant.intake_writes
           (tenant_id, command_id, run_id, seq, object_no, row_no, type_id, record_id,
            source_object, source_key, state, action, written_version)
         select $1::uuid, gen_random_uuid(), $2::uuid, n + 1, 1, n + 1, $3::uuid,
                gen_random_uuid(), 'Secret table', n::text, 'written', 'create', 1
           from generate_series(1, $4::int) n`,
        [run.runId, ITEM, rows],
      );
      const undoRun = await undo(ws, run, { sliceMs: LONG });
      expect(await runRow(ws, undoRun)).toMatchObject({
        ...DONE,
        cursor: { done: rows + 1, total: rows + 1 },
        undo: { removed: 1, restored: 0, kept: { gone: rows } },
      });
      const log = (await logOf(ws, undoRun)).map((l) => l.name);
      expect(log.filter((name) => name === 'intake.run.give_ids')).toHaveLength(2);
      expect(log.filter((name) => name === 'intake.run.take_back')).toHaveLength(7);
    },
    LONG,
  );

  it('says how far it is in whole numbers, and names no value, table or key in its log', async () => {
    const run = await items(ws, 3);
    await save(ws.colleague, at(idsIn(run), 1));
    const undoRun = await startUndo(ws, run);
    const seen: unknown[] = [];
    for (;;) {
      const result = await slice(ws, undoRun, { sliceMs: 0 });
      const { cursor } = await runRow(ws, undoRun);
      seen.push([cursor.phase, cursor.done, cursor.total]);
      if (!result) break;
    }
    expect(seen).toEqual([
      ['ids', 0, 3],
      ['undo', 0, 3],
      ['undo', 1, 3],
      ['undo', 2, 3],
      ['undo', 3, 3],
      ['undo', 3, 3],
    ]);
    const log = await logOf(ws, undoRun);
    const audit = log.filter((l) => l.log === 'audit');
    expect(audit.map((l) => l.name)).toEqual([
      'intake.run.take_up',
      'intake.run.progress',
      'intake.run.give_ids',
      ...Array(3).fill('intake.run.take_back'),
      'intake.run.end',
    ]);
    expect(audit.at(-1)?.detail).toEqual({
      ...{ projectId: run.projectId, runId: undoRun, undoesRunId: run.runId, state: 'done' },
      ...{ removed: 2, restored: 0, kept: { changed: 1 } },
    });
    expect(log.filter((l) => l.log === 'event').map((l) => Object.keys(l.detail))).toEqual(
      audit.map(() => ['runId', 'state', 'projectId']),
    );
    expect(JSON.stringify(log)).not.toMatch(/secret/i);
  });
});

describe('beside the other jobs', () => {
  it(
    'sets off what the load was to set off, and nothing else',
    async () => {
      useTriggerJob();
      await handled([ws.tenantId], 500);
      const quiet = await items(ws, 1);
      const loud = await items(ws, 1, { setsOff: ['workflows'] });
      const byHand = await create(ws.colleague);
      await undo(ws, quiet);
      await undo(ws, loud);
      await ws.colleague.remove(ITEM, byHand, { expectedVersion: 1 });
      await handled([ws.tenantId], 500);
      const [silent, heard] = [at(idsIn(quiet), 0), at(idsIn(loud), 0)];
      const started = await startedBy(ws, [silent, heard, byHand]);
      const both = (id: string) => [`${id}:1`, `${id}:2`];
      expect(started.sort()).toEqual([...both(heard), ...both(byHand)].sort());
    },
    LONG,
  );

  it(
    'an export queued during the undo ends first',
    async () => {
      stubEnv();
      resetJobs();
      registerIntakeUndoJob({ sliceMs: 0 });
      registerServerJobs();
      const run = await items(ws, 3);
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
      );
      const scratch = await scratchQueue({ retryDelay: 0 });
      try {
        const { queue } = scratch;
        const dispatch = () => dispatchOnce(queue, { tenantIds: [ws.tenantId], workerIds: [] });
        const undoRun = await startUndo(ws, run);
        await inChange(ws, async (tx) => {
          await enqueueJob(tx, UNDO_JOB, { runId: undoRun });
        });
        const order: string[] = [];
        await during(
          { action: 'intake.run.take_back' },
          async () => {
            await requestReport(ws, ws.ownerId, { format: 'xlsx', queue: true });
            await dispatch();
          },
          async () => {
            for (;;) {
              await dispatch();
              const [job] = await queue.fetch('bulk');
              if (!job) break;
              const { job: name } = job.data as { job: string };
              const outcome = await runJob(job, { queue });
              if (name === UNDO_JOB || name.startsWith('reports.'))
                order.push(`${name} ${outcome}`);
            }
          },
        );
        const exported = order.indexOf('reports.export.xlsx done');
        expect(order.slice(exported - 1)).toEqual([
          `${UNDO_JOB} again`,
          'reports.export.xlsx done',
          `${UNDO_JOB} again`,
          `${UNDO_JOB} again`,
          `${UNDO_JOB} done`,
        ]);
        expect(await runRow(ws, undoRun)).toMatchObject(DONE);
      } finally {
        await scratch.drop();
        resetJobs();
      }
    },
    LONG,
  );
});

// Last: from here on the workspace has the type no more.
it('a record of a type that is archived since is gone, and the undo ends all the same', async () => {
  const row = item({}, { typeId: OLD, values: { [F.oldName]: 'Old' } as Values });
  const run = await load(ws, [row, item()]);
  await publishWith(ws, { old: false, serial: true });
  const undoRun = await undo(ws, run);
  expect(await endsOf(ws, run.runId)).toEqual(['kept gone', 'undone']);
  expect(await runRow(ws, undoRun)).toMatchObject({
    ...DONE,
    undo: { removed: 1, restored: 0, kept: { gone: 1 } },
  });
});
