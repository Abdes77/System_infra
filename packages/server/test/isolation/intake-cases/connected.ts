// Case 1 of docs/design/part-40-core.md section 6 at a project that reads a connection, and the case
// "a project of A with a connection of B" of docs/design/part-40-sources.md section 5 (TIMPVWS02;
// autobuild/SPEC.md Q40.344). The connection belongs to the workspace, the project to one person.
//
// The made-up vendor answers behind the gate while a test runs, as `prepare` of the isolation
// inputs sets it up; that it is asked nothing is seen by the records of calls, which `rowsOf` holds.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { expect, it } from 'vitest';
import { type TestSession, testApp } from '../../../src/testing.ts';
import { PIPEDRIVE_TOKEN } from '../../intake/sources/fakes/pipedrive.ts';
import type { ProcedureEntry } from '../../isolation-inputs/types.ts';
import { type Answer, callAs } from '../api.ts';
import { entryOf } from '../registry.ts';
import { changed } from '../world.ts';
import {
  type At,
  addProject,
  call,
  colleagues,
  expectAsUnknown,
  type IntakeWorld,
  okOf,
  resetIntake,
  rowsOf,
  sqlOf,
  TEST_MS,
} from './support.ts';

const GET = 'intake.sources.get';
const CREATE = 'intake.sources.create';
const OBJECTS = 'intake.sources.objects';
const CHOOSE = 'intake.sources.choose';
const START = 'intake.collect.start';
/** What takes a project, with the rest of a valid input. */
const BY_PROJECT = [
  [GET, {}],
  [OBJECTS, {}],
  [CHOOSE, { objects: ['persons'] }],
  [START, {}],
] as const;
/** Those that ask for the right to use connections before anything else. */
const NEEDS_RIGHT: readonly string[] = [OBJECTS, CHOOSE];

const entry = (path: string): ProcedureEntry => {
  const found = entryOf(path);
  if (!found) throw new Error(`no isolation input for ${path}`);
  return found;
};

/** A's project reads a connection; that connection's id. */
async function connect(s: IntakeWorld): Promise<string> {
  const { ids } = s.w.a;
  await resetIntake(s);
  await entry(GET).prepare?.((path, input) => call(s, s.owner, path, input), ids);
  const answer = await call(s, s.owner, GET, { projectId: ids.intakeProjectId });
  return okOf<{ connectionId: string }>(answer, "the owner's own project").connectionId;
}
/** The project `projectId` reads the connection too. */
const readsToo = (tenantId: string, projectId: string, connectionId: string) =>
  sqlOf(
    tenantId,
    `update tenant.intake_projects
        set source_kind = 'connector', connection_id = $2::uuid,
            source_config = '{"source":"pipedrive","params":{},"objects":[],"account":null}'
      where id = $1::uuid`,
    [projectId, connectionId],
  );
/** A Pipedrive connection of B, made by its owner; call it after `connect`, which opens the gate. */
async function connectionOfB(s: IntakeWorld): Promise<string> {
  const id = newId();
  const { b } = s.w;
  const answer = await callAs(
    s.app,
    { host: b.ids.host, cookie: b.owner.cookie },
    'connections.create',
    {
      id,
      key: `x_b_${id.replaceAll('-', '').slice(-12)}`,
      name: 'Import',
      connector: 'pipedrive',
      settings: {},
      secrets: { token: PIPEDRIVE_TOKEN },
    },
  );
  okOf(answer, "B's connection");
  return id;
}

/** The code and the reason or issues of a refusal. */
function refusal({ data }: Answer): string {
  const { code, data: why } = data as {
    code?: string;
    data?: { reason?: string; issues?: { path: string; code: string }[] };
  };
  const issues = why?.issues?.map((issue) => `${issue.path}:${issue.code}`);
  return [code, why?.reason, ...(issues ?? [])].filter(Boolean).join(' ');
}
const FORBIDDEN = 'FORBIDDEN';

export function cases(at: At): void {
  it(
    'TIMPVWS02 case 1: a connected project is there for its maker alone, not for an administrator who may use its connection',
    async () => {
      const s = at();
      await connect(s);
      const projectId = s.w.a.ids.intakeProjectId;
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        for (const [path, more] of BY_PROJECT) {
          const [own, unknown] = [
            { ...more, projectId },
            { ...more, projectId: newId() },
          ];
          if (session === s.plain && NEEDS_RIGHT.includes(path)) {
            for (const input of [own, unknown]) {
              expect(refusal(await call(s, session, path, input)), `${who} at ${path}`).toBe(
                FORBIDDEN,
              );
            }
          } else {
            await expectAsUnknown(s, session, path, own, unknown, `${who} at ${path}`);
          }
        }
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPVWS02 case 1: a connected project of another workspace is as unknown as none',
    async () => {
      const s = at();
      await connect(s);
      const { a, b } = s.w;
      const theirs = await addProject(b.ids, b.ids.ownerId);
      await readsToo(b.ids.tenantId, theirs.projectId, await connectionOfB(s));
      // The control: it is there for its own maker.
      const place = { host: b.ids.host, cookie: b.owner.cookie };
      okOf(await callAs(s.app, place, GET, { projectId: theirs.projectId }), "B's own project");
      const before = [await rowsOf(a), await rowsOf(b)] as const;
      for (const [path, more] of BY_PROJECT) {
        const [own, unknown] = [theirs.projectId, newId()].map((projectId) => ({
          ...more,
          projectId,
        }));
        await expectAsUnknown(s, s.owner, path, own, unknown, `A's owner at ${path}`);
      }
      expect(changed(before[0], await rowsOf(a)), 'what of A changed').toEqual([]);
      expect(changed(before[1], await rowsOf(b)), 'what of B changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPVWS02 case 1: a connection of another workspace makes no project, and a project that names one reads nothing',
    async () => {
      const s = at();
      const mine = await connect(s);
      const { a, b } = s.w;
      const theirs = await connectionOfB(s);
      const input = (connectionId: string) => ({ name: 'x', source: 'pipedrive', connectionId });
      okOf(await call(s, s.owner, CREATE, input(mine)), 'with a connection of A');
      const projectId = a.ids.intakeProjectId;
      await readsToo(a.ids.tenantId, projectId, theirs);
      const before = [await rowsOf(a), await rowsOf(b)] as const;
      for (const connectionId of [theirs, newId()]) {
        expect(refusal(await call(s, s.owner, CREATE, input(connectionId)))).toBe(
          'VALIDATION connectionId:connection_unusable',
        );
      }
      for (const [path, more] of [
        [OBJECTS, {}],
        [CHOOSE, { objects: ['persons'] }],
      ] as const) {
        const answer = await call(s, s.owner, path, { ...more, projectId });
        expect(refusal(answer), path).toBe('CONFLICT connection_off');
        expect(JSON.stringify(answer.data), path).not.toContain(b.ids.subdomain);
      }
      expect(changed(before[0], await rowsOf(a)), 'what of A changed').toEqual([]);
      expect(changed(before[1], await rowsOf(b)), 'what of B changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPVWS02 case 1: a person without the right sees their own project and neither makes, asks, chooses nor starts',
    async () => {
      const s = at();
      const connectionId = await connect(s);
      const { ids } = s.w.a;
      const { projectId } = await addProject(ids, s.plain.userId);
      await readsToo(ids.tenantId, projectId, connectionId);
      const before = await rowsOf(s.w.a);
      const refused = async (who: TestSession, path: string, input: object) =>
        refusal(await call(s, who, path, input));
      okOf(await call(s, s.plain, GET, { projectId }), 'their own project');
      const input = { name: 'x', source: 'pipedrive', connectionId };
      expect(await refused(s.plain, CREATE, input)).toBe(FORBIDDEN);
      for (const [path, more] of BY_PROJECT.slice(1)) {
        expect(await refused(s.plain, path, { ...more, projectId }), path).toBe(FORBIDDEN);
      }
      // The start says it of their own project only.
      for (const other of [ids.intakeProjectId, newId()]) {
        expect(await refused(s.plain, START, { projectId: other })).toBe('NOT_FOUND');
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPVWS02 case 1: with the key of the platform off its connection is not read',
    async () => {
      const s = at();
      const connectionId = await connect(s);
      const { ids } = s.w.a;
      const projectId = ids.intakeProjectId;
      const setKey = (features: string) =>
        withConn('migrator', 'platform', (c) =>
          c.query(
            `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
             on conflict (tenant_id) do update
               set features = (platform.tenant_overrides.features - 'intake.pipedrive') || $2::jsonb`,
            [ids.tenantId, features],
          ),
        );
      // An app of its own: the features of a workspace are kept for some seconds.
      const ask = (path: string, input: object) => {
        const app = testApp();
        return callAs(app, { host: ids.host, cookie: s.owner.cookie }, path, input);
      };
      const listed = async () =>
        okOf<{ sources: { key: string }[] }>(
          await ask('intake.sources.list', {}),
          'the list',
        ).sources.map((source) => source.key);
      expect(await listed()).toContain('pipedrive');
      const before = await rowsOf(s.w.a);
      await setKey('{"intake.pipedrive": false}');
      try {
        expect(await listed()).not.toContain('pipedrive');
        const input = { name: 'x', source: 'pipedrive', connectionId };
        expect(refusal(await ask(CREATE, input))).toBe(
          'VALIDATION connectionId:connection_unusable',
        );
        expect(refusal(await ask(OBJECTS, { projectId }))).toBe('CONFLICT connection_off');
        expect(refusal(await ask(CHOOSE, { projectId, objects: ['persons'] }))).toBe(
          'CONFLICT connection_off',
        );
        expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
      } finally {
        await setKey('{}');
      }
      expect(await listed()).toContain('pipedrive');
    },
    TEST_MS,
  );
}
