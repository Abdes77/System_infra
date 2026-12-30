// Cases 1 and 16 of docs/design/part-40-core.md section 6 over every `intake.*` procedure of the
// tenant contract, with the inputs of its entry in packages/server/test/isolation-inputs. A
// procedure added later gets its tests by standing in the contract; one without an entry fails.
//
// What an entry must keep to: its `input` takes every id of the intake from the ids it is given
// (so that they can be replaced by unknown ones), and its `prepare` can run again after the
// project was put back as the world seeded it.
import { expect, it } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../../src/context.ts';
import type { ProcedureEntry, TenantIds } from '../../isolation-inputs/types.ts';
import type { Answer } from '../api.ts';
import { entryOf, tenantProcedures } from '../registry.ts';
import { changed, refresh } from '../world.ts';
import {
  type At,
  addProject,
  call,
  colleagues,
  expectAsUnknown,
  type IntakeWorld,
  resetIntake,
  rowsOf,
  TEST_MS,
  unknownIntake,
} from './support.ts';

const intake = tenantProcedures.filter((p) => p.path.startsWith('intake.'));
/** The procedures that take no id of a project: nothing of another member can be named to them. */
const WITHOUT_ID = ['projects.create', 'projects.list', 'sources.create', 'sources.list'].map(
  (name) => `intake.${name}`,
);

const entry = (path: string): ProcedureEntry => {
  const found = entryOf(path);
  if (!found) throw new Error(`no isolation input for ${path}`);
  return found;
};

/** A in the state in which the owner's call of `path` is valid. */
async function ready(s: IntakeWorld, path: string): Promise<TenantIds> {
  const { ids } = s.w.a;
  await resetIntake(s);
  await refresh(s.w.a);
  await entry(path).prepare?.((p, input) => call(s, s.owner, p, input), ids);
  await refresh(s.w.a);
  return ids;
}

/** The control: the owner's own valid call, and then A ready for that call again. */
async function validFirst(s: IntakeWorld, path: string): Promise<TenantIds> {
  const ids = await ready(s, path);
  const answer = await call(s, s.owner, path, entry(path).input(ids));
  expect(entry(path).valid ?? [200], JSON.stringify(answer.data)).toContain(answer.status);
  return ready(s, path);
}

const forbidden = (answer: Answer, what: string) =>
  expect(answer, `${what}: ${JSON.stringify(answer.data)}`).toMatchObject({
    status: 403,
    data: { code: 'FORBIDDEN' },
  });

export function cases(at: At): void {
  it('TIMPS1 case 1: the contract has procedures of the intake that name a project, each with an entry', () => {
    expect(intake.filter((p) => !WITHOUT_ID.includes(p.path)).length).toBeGreaterThan(0);
    expect(intake.filter((p) => !entryOf(p.path)).map((p) => p.path)).toEqual([]);
  });

  it('TIMPS1 case 16: the contract has procedures of the intake that change something', () => {
    expect(intake.filter((p) => p.meta.effect !== 'read').length).toBeGreaterThan(0);
  });

  for (const { path, meta } of intake) {
    if (!entryOf(path)) continue; // named by the first test

    if (!WITHOUT_ID.includes(path)) {
      it(
        `TIMPS1 case 1: ${path} answers a colleague with the owner's ids as for unknown ones`,
        async () => {
          const s = at();
          const ids = await validFirst(s, path);
          const { input } = entry(path);
          const own = JSON.stringify(input(ids));
          const unknown = unknownIntake(ids);
          expect(own, 'the input names the project').toContain(ids.intakeProjectId);
          for (const key of Object.keys(s.seeded) as (keyof typeof s.seeded)[]) {
            const id = ids[key];
            expect(JSON.stringify(input(unknown)), 'the unknown input').not.toContain(id);
          }
          const before = await rowsOf(s.w.a);
          for (const [who, session] of colleagues(s)) {
            if (meta.grant !== undefined && session === s.plain) {
              // The request path asks for the grant before any project is looked for.
              forbidden(await call(s, session, path, input(unknown)), who);
              forbidden(await call(s, session, path, input(ids)), who);
              continue;
            }
            await expectAsUnknown(s, session, path, input(ids), input(unknown), who);
          }
          expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);

          // A project of their own opens nothing that stands in the owner's. (Not asked for the
          // table: their own project holds one of the same name, which is theirs to read.)
          const others = [ids.intakeRunId, ids.intakeSourceId, ids.intakeFileId];
          if (!others.some((id) => own.includes(id))) return;
          const { projectId } = await addProject(ids, s.admin.userId);
          const mine = await rowsOf(s.w.a);
          await expectAsUnknown(
            s,
            s.admin,
            path,
            input({ ...ids, intakeProjectId: projectId }),
            input({ ...unknown, intakeProjectId: projectId }),
            'an administrator with a project of their own',
          );
          expect(changed(mine, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
        },
        TEST_MS,
      );
    }

    // One that says nothing counts as a change, as in the request path.
    if (meta.effect !== 'read') {
      it(
        `TIMPS1 case 16: ${path} is forbidden from a preview, and changes nothing`,
        async () => {
          const s = at();
          const ids = await validFirst(s, path);
          expect(ids.draftRev, 'A has an open draft').toBeGreaterThan(0);
          const previews: [string, Record<string, string>][] = [
            ['a read-only preview of the draft', { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly }],
            [
              'a preview as other roles',
              { [PREVIEW_HEADER]: PREVIEW_VALUES.live, [PREVIEW_ROLES_HEADER]: ids.roleId },
            ],
            [
              'a read-only preview as other roles',
              { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly, [PREVIEW_ROLES_HEADER]: ids.roleId },
            ],
          ];
          const before = await rowsOf(s.w.a);
          for (const [what, headers] of previews) {
            forbidden(await call(s, s.owner, path, entry(path).input(ids), headers), what);
          }
          expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
        },
        TEST_MS,
      );
    } else {
      // A preview may call what only reads: so what says it reads must write nothing.
      it(
        `TIMPS1 case 16: ${path} only reads, as it says`,
        async () => {
          const s = at();
          const ids = await ready(s, path);
          const before = await rowsOf(s.w.a);
          const answer = await call(s, s.owner, path, entry(path).input(ids));
          expect(entry(path).valid ?? [200], JSON.stringify(answer.data)).toContain(answer.status);
          expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
        },
        TEST_MS,
      );
    }
  }
}
