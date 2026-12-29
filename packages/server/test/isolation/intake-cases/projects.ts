// Case 1 of docs/design/part-40-core.md section 6 (decision C17) at the projects and their runs: a
// project is there for the person who made it and for nobody else, an administrator and the owner
// of the workspace included. What they are told is what an unknown id is told, and nothing moves.
import { newId } from '@erp/db/id';
import { expect, it } from 'vitest';
import { changed } from '../world.ts';
import {
  type At,
  addProject,
  call,
  colleagues,
  expectAsUnknown,
  okOf,
  projectRow,
  resetIntake,
  rowsOf,
  runRow,
  TEST_MS,
} from './support.ts';

export function cases(at: At): void {
  it(
    'TIMPS1 case 1: projects.get shows a project to its maker, not to an administrator, a member or the owner of the workspace',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const mine = okOf(
        await call(s, s.owner, 'intake.projects.get', { projectId: ids.intakeProjectId }),
        "the owner's own project",
      );
      expect(JSON.stringify(mine)).toContain(`${ids.subdomain} project`);
      // The other way round: what a member without any right made, the owner cannot see either.
      const theirs = await addProject(ids, s.plain.userId);
      okOf(
        await call(s, s.plain, 'intake.projects.get', { projectId: theirs.projectId }),
        "the member's own project",
      );
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        await expectAsUnknown(
          s,
          session,
          'intake.projects.get',
          { projectId: ids.intakeProjectId },
          { projectId: newId() },
          who,
        );
      }
      for (const [path, input] of [
        ['intake.projects.get', {}],
        ['intake.projects.update', { name: 'Taken over' }],
        ['intake.projects.remove', {}],
        ['intake.runs.get', { runId: theirs.runId }],
        ['intake.runs.cancel', { runId: theirs.runId }],
      ] as const) {
        await expectAsUnknown(
          s,
          s.owner,
          path,
          { ...input, projectId: theirs.projectId },
          { ...input, projectId: newId() },
          `the owner of the workspace at ${path}`,
        );
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    "TIMPS1 case 1: projects.list names nobody else's project",
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const listed = async (who: typeof s.owner) =>
        okOf<{ projects: { id: string }[] }>(
          await call(s, who, 'intake.projects.list', {}),
          'projects.list',
        ).projects.map((p) => p.id);
      expect(await listed(s.owner)).toEqual([ids.intakeProjectId]);
      expect(await listed(s.admin)).toEqual([]);
      const theirs = await addProject(ids, s.plain.userId);
      expect(await listed(s.plain)).toEqual([theirs.projectId]);
      expect(await listed(s.admin)).toEqual([]);
      expect(await listed(s.owner)).toEqual([ids.intakeProjectId]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 1: projects.update by a colleague renames, sets and closes nothing',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const projectId = ids.intakeProjectId;
      const name = `${ids.subdomain} renamed`;
      okOf(await call(s, s.owner, 'intake.projects.update', { projectId, name }), 'the owner');
      expect(await projectRow(ids.tenantId, projectId)).toMatchObject({ name, state: 'open' });
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        for (const change of [
          { name: 'Taken over' },
          { state: 'closed' },
          { options: { setsOff: ['workflows'] } },
        ]) {
          await expectAsUnknown(
            s,
            session,
            'intake.projects.update',
            { projectId, ...change },
            { projectId: newId(), ...change },
            `${who}: ${JSON.stringify(change)}`,
          );
        }
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 1: projects.remove by a colleague removes nothing',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const second = await addProject(ids, ids.ownerId);
      okOf(
        await call(s, s.owner, 'intake.projects.remove', { projectId: second.projectId }),
        'the owner',
      );
      expect((await projectRow(ids.tenantId, second.projectId))?.state).toBe('removing');
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        // The project that is there, and the one on its way out.
        for (const projectId of [ids.intakeProjectId, second.projectId]) {
          await expectAsUnknown(
            s,
            session,
            'intake.projects.remove',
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
    'TIMPS1 case 1: runs.get answers a run only to the maker of its project, and only with that project',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const own = { projectId: ids.intakeProjectId, runId: ids.intakeRunId };
      const run = okOf(await call(s, s.owner, 'intake.runs.get', own), 'the owner');
      expect(run).toMatchObject({ id: ids.intakeRunId, kind: 'collect', state: 'done' });
      const second = await addProject(ids, ids.ownerId);
      const theirs = await addProject(ids, s.admin.userId);
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        await expectAsUnknown(
          s,
          session,
          'intake.runs.get',
          own,
          { projectId: newId(), runId: newId() },
          who,
        );
      }
      // The right project with a run of another one: the owner's other project, a colleague's, and
      // a colleague who names the owner's run beside a project of their own.
      for (const [who, projectId, runId] of [
        [s.owner, ids.intakeProjectId, second.runId],
        [s.owner, ids.intakeProjectId, theirs.runId],
        [s.admin, theirs.projectId, ids.intakeRunId],
      ] as const) {
        await expectAsUnknown(
          s,
          who,
          'intake.runs.get',
          { projectId, runId },
          { projectId, runId: newId() },
        );
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 1: runs.cancel stops a run only for the maker of its project, and only with that project',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const cancelled = await addProject(ids, ids.ownerId, { run: 'queued' });
      const { projectId, runId } = cancelled;
      const answer = okOf(
        await call(s, s.owner, 'intake.runs.cancel', { projectId, runId }),
        'the owner',
      );
      expect(answer).toMatchObject({ id: runId });
      const row = await runRow(ids.tenantId, runId);
      expect(row?.cancel_requested === true || row?.state === 'cancelled').toBe(true);

      // Active runs, which a cancel would stop.
      const waiting = await addProject(ids, ids.ownerId, { run: 'queued' });
      const running = await addProject(ids, ids.ownerId, { run: 'running' });
      const paused = await addProject(ids, ids.ownerId, { run: 'paused' });
      const theirs = await addProject(ids, s.admin.userId, { run: 'queued' });
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        for (const p of [waiting, running, paused]) {
          await expectAsUnknown(
            s,
            session,
            'intake.runs.cancel',
            { projectId: p.projectId, runId: p.runId },
            { projectId: newId(), runId: newId() },
            who,
          );
        }
      }
      for (const [who, project, run] of [
        [s.owner, waiting.projectId, running.runId],
        [s.owner, waiting.projectId, theirs.runId],
        [s.admin, theirs.projectId, waiting.runId],
      ] as const) {
        await expectAsUnknown(
          s,
          who,
          'intake.runs.cancel',
          { projectId: project, runId: run },
          { projectId: project, runId: newId() },
        );
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    "TIMPS1 case 1: a closed project is still nobody else's",
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const { projectId, runId } = await addProject(ids, ids.ownerId, { project: 'closed' });
      const mine = okOf(
        await call(s, s.owner, 'intake.projects.get', { projectId }),
        "the owner's closed project",
      );
      expect(JSON.stringify(mine)).toContain('"closed"');
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        for (const [path, input] of [
          ['intake.projects.get', {}],
          ['intake.projects.update', { name: 'Taken over' }],
          ['intake.projects.remove', {}],
          ['intake.runs.get', { runId }],
          ['intake.runs.cancel', { runId }],
        ] as const) {
          await expectAsUnknown(
            s,
            session,
            path,
            { ...input, projectId },
            { ...input, projectId: newId() },
            `${who} at ${path}`,
          );
        }
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );
}
