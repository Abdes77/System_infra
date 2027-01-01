// Cases 7, 13 and 16 of docs/design/part-40-core.md section 6 at the preview of an import, written
// before its code (TIMPSS02; the inputs are those of autobuild/steps/_common.md, "The procedures,
// exactly"). They see it from outside: procedures by path, jobs and rows.
//
// The second half of this file is what the cases of `load.ts` and `report.ts` and the matrix of the
// same track (packages/permissions/test/matrix/part-40-load.test.ts) share: a workspace of its own
// (`openDesk`), because the cases take rights and members away.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { OWN_RECORDS } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, expect } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../../src/context.ts';
import { registerServerJobs } from '../../../src/index.ts';
import { seedTenant, signInAs, type TestSession } from '../../../src/testing.ts';
import { bytesOf, sha256Hex } from '../../files/support.ts';
import { type Answer, callAs } from '../api.ts';
import { PLAN } from '../world.ts';
import { register } from './register.ts';
import { type At, type IntakeWorld, okOf, sqlOf } from './support.ts';

/** An answer of `intake.preview.get`, as far as a case reads it. */
interface Example {
  object: string;
  rowNo: number;
  outcome: string;
  reason: string | null;
  issues: { field: string; column?: string; code: string }[];
  values: unknown;
  clears: string[];
}

export function cases(at: At): void {
  useJobs();
  /** The answer of `preview.get`, whole, and the examples of a table by the number of their row. */
  const seen = async (d: Desk, projectId: string, filter: object = {}) => {
    const answer = await d.call('me', 'intake.preview.get', { projectId, ...filter });
    const data = okOf<{ examples: Example[] }>(answer, 'intake.preview.get');
    const of = (object: string, rowNo: number): Example => {
      const example = data.examples.find((e) => e.object === object && e.rowNo === rowNo);
      if (!example) throw new Error(`preview.get: no example of row ${rowNo} of ${object}`);
      return example;
    };
    return { text: JSON.stringify(data), examples: data.examples, of };
  };
  /** An example without the number of its row, the one thing in which two equal ones may differ. */
  const apart = ({ rowNo: _, ...example }: Example) => example;

  register('preview', [
    [
      7,
      'a link to a record the person cannot read any more is told as one to a deleted record, and so is a reference',
      async () => {
        const d = await openDesk(at);
        const firm = (name: string, by: Who) => d.create(by, 'firm', { x_name: name });
        // Rows 1 to 3 of the file, and two firms only an earlier file held: people still name them.
        const [closed, gone, kept, closedBefore, goneBefore] = [
          await firm('Stored closed', 'boss'),
          await firm('Stored gone', 'boss'),
          await firm('Stored kept', 'me'),
          await firm('Stored closed before', 'boss'),
          await firm('Stored gone before', 'boss'),
        ];
        const project = await d.project('me', {
          // The two rows are the same but for their id.
          firms: [
            ['1', 'Same firm', ''],
            ['2', 'Same firm', ''],
            ['3', 'Kept firm', ''],
          ],
          people: [
            // By a field that only loses the value, then by one that skips the row.
            ['1', 'Same person', '', '', '4', ''],
            ['2', 'Same person', '', '', '5', ''],
            ['3', 'Same payer', '', '', '', '4'],
            ['4', 'Same payer', '', '', '', '5'],
            ['5', 'Kept person', '', '', '3', '3'],
          ],
        });
        const linked = [closed, gone, kept, closedBefore, goneBefore];
        for (const [i, id] of linked.entries())
          await d.link(project, 'firms', `${i + 1}`, 'firm', id);

        // The control: while everything is there and readable, every link leads to its record.
        await d.previewed('me', project);
        const before = await seen(d, project.projectId);
        for (const rowNo of [1, 2, 3]) {
          expect(before.of('firms', rowNo), 'before').toMatchObject({ outcome: 'update' });
        }
        for (const rowNo of [1, 2, 3, 4, 5]) {
          expect(before.of('people', rowNo), 'before').toMatchObject({
            outcome: 'create',
            issues: [],
          });
        }

        await d.remove('boss', 'firm', gone);
        await d.remove('boss', 'firm', goneBefore);
        await d.publish('me', { firm: { ...ALL, read: OWN } });
        await d.previewed('me', project);
        const { text, of } = await seen(d, project.projectId);
        const lost = { outcome: 'skip', reason: 'record_gone' };
        expect(of('firms', 1), 'unreadable').toMatchObject(lost);
        expect(of('firms', 2), 'deleted').toMatchObject(lost);
        expect(apart(of('firms', 1))).toEqual(apart(of('firms', 2)));
        expect(of('firms', 3), 'still readable').toMatchObject({ outcome: 'update' });

        const codes = (rowNo: number) => of('people', rowNo).issues.map(({ code }) => code);
        expect(of('people', 1)).toMatchObject({ outcome: 'create' });
        expect(codes(1), 'a reference to the unreadable').toEqual(['reference_gone']);
        expect(apart(of('people', 1))).toEqual(apart(of('people', 2)));
        const refused = { outcome: 'skip', reason: 'reference_gone' };
        expect(of('people', 3), 'a row that needs the unreadable').toMatchObject(refused);
        expect(apart(of('people', 3))).toEqual(apart(of('people', 4)));
        expect(of('people', 5), 'a readable reference').toMatchObject({
          outcome: 'create',
          issues: [],
        });

        for (const id of [closed, gone, closedBefore, goneBefore]) expect(text).not.toContain(id);
        expect(text, 'what stands in a record').not.toContain('Stored');
        const { examples } = await seen(d, project.projectId, { reason: 'record_gone' });
        expect(examples.map(({ object, rowNo }) => `${object} ${rowNo}`).sort()).toEqual([
          'firms 1',
          'firms 2',
        ]);
      },
      LONG_MS,
    ],
    [
      13,
      '`preview.get` shows no field and no record that was hidden after the run',
      async () => {
        const d = await openDesk(at);
        const person = (name: string, by: Who) =>
          d.create(by, 'person', { x_name: name, x_note: 'Stored note' });
        const closed = await person('Stored closed', 'boss');
        const gone = await person('Stored gone', 'boss');
        const kept = await person('Stored kept', 'me');
        // Two firms only an earlier file held, which people of this one name.
        const closedFirm = await d.create('boss', 'firm', { x_name: 'Stored closed firm' });
        const goneFirm = await d.create('boss', 'firm', { x_name: 'Stored gone firm' });
        const project = await d.project('me', {
          firms: [['1', 'A firm', '']],
          people: [
            ['1', 'New person', 'cell-of-note', '98765.43', '', ''],
            ['2', 'Same person', 'same', '', '', ''],
            ['3', 'Same person', 'same', '', '', ''],
            // An empty cell of an update clears the field: `clears` names it.
            ['4', 'Kept person', '', '', '', ''],
            ['5', 'Of the closed', '', '', '4', ''],
            ['6', 'Of the gone', '', '', '5', ''],
          ],
        });
        await d.link(project, 'firms', '4', 'firm', closedFirm);
        await d.link(project, 'firms', '5', 'firm', goneFirm);
        await d.link(project, 'people', '2', 'person', closed);
        await d.link(project, 'people', '3', 'person', gone);
        await d.link(project, 'people', '4', 'person', kept);
        await d.previewed('me', project);

        // The control: the run saw all of it, and the answer tells it.
        const before = await seen(d, project.projectId);
        for (const told of ['x_note', 'x_salary', 'cell-of-note', '9876543']) {
          expect(before.text, 'before').toContain(told);
        }
        expect(before.of('people', 4).clears).toContain('x_note');
        for (const rowNo of [2, 3, 4]) {
          expect(before.of('people', rowNo), 'before').toMatchObject({ outcome: 'update' });
        }
        for (const rowNo of [5, 6]) {
          expect(before.of('people', rowNo), 'before').toMatchObject({
            outcome: 'create',
            issues: [],
          });
        }

        await d.remove('boss', 'person', gone);
        await d.remove('boss', 'firm', goneFirm);
        await d.publish('me', {
          firm: { ...ALL, read: OWN },
          person: { ...ALL, read: OWN, fields: { x_note: 'hidden', x_salary: 'hidden' } },
        });
        const { text, of } = await seen(d, project.projectId);
        for (const hidden of ['x_note', 'x_salary', 'cell-of-note', '9876543', '98765.43']) {
          expect(text, 'a hidden field').not.toContain(hidden);
        }
        for (const id of [closed, gone, closedFirm, goneFirm]) {
          expect(text, 'a hidden record').not.toContain(id);
        }
        expect(text, 'what stands in a record').not.toContain('Stored');
        expect(of('people', 2), 'unreadable since').toMatchObject({ reason: 'record_gone' });
        expect(of('people', 3), 'deleted since').toMatchObject({ reason: 'record_gone' });
        expect(apart(of('people', 2))).toEqual(apart(of('people', 3)));
        const codes = (rowNo: number) => of('people', rowNo).issues.map(({ code }) => code);
        expect(codes(5), 'a reference to the unreadable, as to the deleted').toEqual(codes(6));
        // What the person may still see is still there.
        expect(JSON.stringify(of('people', 1).values)).toContain('New person');
        expect(JSON.stringify(of('people', 4).values)).toContain('Kept person');
      },
      LONG_MS,
    ],
    [
      16,
      '`preview.start` is forbidden from a preview of the configuration and from one as other roles, and starts no run',
      async () => {
        const d = await openDesk(at);
        const project = await d.project('me', { firms: [['1', 'A firm', '']], people: [] });
        await d.previewed('me', project);
        await expectForbidden(d, 'intake.preview.start', {
          projectId: project.projectId,
          planVersion: project.planVersion,
        });
      },
      LONG_MS,
    ],
  ]);
}

// ---------- shared with `load.ts` and `report.ts` ----------

/** A case makes a workspace, reads files and waits for several runs. */
export const LONG_MS = 120_000;

const actor = { userId: null, staffId: null, requestId: 'k1-intake-timps' };
const yes = { allow: true };
export const ALL = { read: yes, create: yes, update: yes, delete: yes };
/** Only the records the person made. */
export const OWN = { allow: true, when: OWN_RECORDS };

/** `me` imports, `other` is a second member who may import, `boss` may do everything. */
export type Who = 'me' | 'other' | 'boss';
type TypeName = 'firm' | 'person';
/** The rule of a role for one type; its fields by their keys. */
export type Rule = Record<string, unknown> & { fields?: Record<string, 'hidden' | 'readonly'> };
type Rules = Partial<Record<TypeName, Rule>>;

const FIELDS: Record<TypeName, Record<string, object>> = {
  firm: { x_name: { type: 'text' }, x_code: { type: 'text', unique: true } },
  person: {
    x_name: { type: 'text' },
    x_note: { type: 'text' },
    x_salary: { type: 'money' },
    x_firm: { type: 'reference', to: 'firm' },
    x_payer: { type: 'reference', to: 'firm' },
  },
};
/** The columns of the two tables; the first is the source's own id. */
export const COLUMNS: Record<string, string[]> = {
  firms: ['Id', 'Name', 'Code'],
  people: ['Id', 'Name', 'Note', 'Pay', 'Firm', 'Payer'],
};
export type Tables = Record<string, string[][]>;

const text = { kind: 'text' };
/** A field of a plan. */
export const planned = (
  fieldKey: string,
  column: string,
  transform: object = text,
  onError = 'skip_value',
) => ({ to: { fieldKey }, from: { column }, transform, onError });
const byId = { kind: 'reference', object: 'firms', by: 'sourceId' };
const PLANNED: Record<string, { typeKey: string; fields: object[] }> = {
  firms: { typeKey: 'x_firm', fields: [planned('x_name', 'Name'), planned('x_code', 'Code')] },
  people: {
    typeKey: 'x_person',
    fields: [
      planned('x_name', 'Name'),
      planned('x_note', 'Note'),
      planned('x_salary', 'Pay', { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } }),
      planned('x_firm', 'Firm', byId),
      planned('x_payer', 'Payer', byId, 'skip_row'),
    ],
  },
};

/** The ids of the two types and their fields; two workspaces of one test may share them. */
export interface TypeIds {
  types: Record<TypeName, string>;
  fields: Record<TypeName, Record<string, string>>;
}
const typeIds = (): TypeIds => {
  const fieldsOf = (type: TypeName) =>
    Object.fromEntries(Object.keys(FIELDS[type]).map((key) => [key, newId()]));
  return {
    types: { firm: newId(), person: newId() },
    fields: { firm: fieldsOf('firm'), person: fieldsOf('person') },
  };
};

export interface Project {
  projectId: string;
  planVersion: number;
}
/** A record as the boss sees it, its values by the keys of their fields. */
export interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
export interface Run {
  id: string;
  kind: string;
  state: string;
  error: string | null;
  importId: string | null;
}

export interface Desk {
  tenantId: string;
  host: string;
  db: TenantDb;
  ids: TypeIds;
  users: Record<Who, string>;
  sessions: Record<Who, TestSession>;
  call: (
    who: Who,
    path: string,
    input: object,
    headers?: Record<string, string>,
  ) => Promise<Answer>;
  /** Gives the role of a person these rules from now on; a type that is left out keeps every right. */
  publish: (who: 'me' | 'other', rules: Rules) => Promise<void>;
  /** A record made through `records.create`; its id. */
  create: (who: Who, type: TypeName, values: Record<string, unknown>) => Promise<string>;
  remove: (who: Who, type: TypeName, id: string) => Promise<void>;
  /** Every record of a type, by name. */
  records: (type: TypeName) => Promise<Row[]>;
  /** A project whose files are read and whose plan is saved. */
  project: (who: Who, tables: Tables) => Promise<Project>;
  /** Reads the files of a project (again). */
  collect: (who: Who, projectId: string) => Promise<void>;
  /** The link an earlier import left for a row. */
  link: (p: Project, object: string, id: string, type: TypeName, recordId: string) => Promise<void>;
  /** The owner's valid preview, run to its end; its id. */
  previewed: (who: Who, p: Project) => Promise<string>;
  /** The owner's valid start of a load of what was previewed; its id. */
  startLoad: (who: Who, p: Project, previewRunId: string, confirm?: object) => Promise<string>;
  runJobs: () => Promise<void>;
  /** Runs the jobs one pass after another until `reached`; fails when they end before it. */
  until: (what: string, reached: () => Promise<boolean>) => Promise<void>;
  sql: <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;
  run: (runId: string) => Promise<Run>;
  /** The runs of the workspace, oldest first. */
  runs: () => Promise<Run[]>;
}

/** The jobs of the server for the tests of a file of cases. */
export function useJobs(): void {
  beforeAll(() => {
    resetJobs();
    registerServerJobs();
  });
  afterAll(async () => {
    await closeJobsHarness();
    resetJobs();
  }, 30_000);
}

/** Where the persons stand: one type has the typed table, which keeps what has no column in `extra`. */
export type Storage = 'json' | 'table';
const IN_TABLE = { storage: 'table', table: 'rt_sample' };
const PERSON_COLUMNS: Record<string, string> = { x_name: 'c_text', x_salary: 'c_money' };

function documentOf(
  ids: TypeIds,
  roles: Record<Who, string>,
  rules: Record<Who, Rules>,
  storage: Storage,
): ConfigDoc {
  const en = (name: string) => ({ en: name });
  const names = Object.keys(FIELDS) as TypeName[];
  const inTable = (type: TypeName) => storage === 'table' && type === 'person';
  const ruleOf = (type: TypeName, { fields = {}, ...rule }: Rule) => ({
    ...rule,
    fields: Object.fromEntries(
      Object.entries(fields).map(([key, mark]) => [ids.fields[type][key], mark]),
    ),
  });
  const objects = [
    ...names.map((name) => ({
      id: ids.types[name],
      kind: 'record_type',
      key: `x_${name}`,
      rev: 1,
      body: {
        name: en(name),
        pluralName: en(`${name}s`),
        ...(inTable(name) ? IN_TABLE : { storage: 'json' }),
      },
    })),
    ...names.flatMap((name) =>
      Object.entries(FIELDS[name]).map(
        ([key, { to, ...body }]: [string, { to?: TypeName }], i) => ({
          id: ids.fields[name][key],
          kind: 'field',
          key,
          rev: 1,
          body: {
            typeId: ids.types[name],
            name: en(`Label of ${key}`),
            order: 10 * (i + 1),
            ...body,
            ...(to && { targetTypeId: ids.types[to] }),
            ...(inTable(name) && key in PERSON_COLUMNS && { column: PERSON_COLUMNS[key] }),
          },
        }),
      ),
    ),
    ...(Object.keys(roles) as Who[]).map((who) => ({
      id: roles[who],
      kind: 'role',
      key: `x_${who}`,
      rev: 1,
      body: {
        name: en(who),
        // Who may publish may preview the configuration, also as other roles (case 16).
        grants: { 'config.publish': true },
        rules: Object.fromEntries(
          names.map((name) => [ids.types[name], ruleOf(name, rules[who][name] ?? ALL)]),
        ),
      },
    })),
  ];
  return { schemaVersion: 1, objects } as unknown as ConfigDoc;
}

const csvOf = (rows: readonly string[][]): Uint8Array =>
  bytesOf(
    rows.map((row) => `${row.map((c) => `"${c.replaceAll('"', '""')}"`).join(',')}\n`).join(''),
  );

/** A workspace of its own with the three people, each with a role of their own that may do all. */
export async function openDesk(
  at: () => Pick<IntakeWorld, 'app'>,
  ids: TypeIds = typeIds(),
  storage: Storage = 'json',
): Promise<Desk> {
  const { app } = at();
  const subdomain = `k1t${newId().replaceAll('-', '').slice(-10)}`;
  const mail = (who: Who) => `${who}.${subdomain}@example.test`;
  const people: Who[] = ['boss', 'me', 'other'];
  const { tenantId, host, users } = await seedTenant({
    subdomain,
    plan: PLAN,
    users: people.map(mail),
  });
  const db = getTenantDb(tenantId);
  const roles: Record<Who, string> = { boss: newId(), me: newId(), other: newId() };
  const rules: Record<Who, Rules> = { boss: {}, me: {}, other: {} };
  let { version } = await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: documentOf(ids, roles, rules, storage),
  });
  const sessions = {} as Record<Who, TestSession>;
  const userIds = {} as Record<Who, string>;
  for (const who of people) {
    userIds[who] = users[mail(who)] as string;
    await setUserRoles(db, actor, userIds[who], [roles[who]]);
    sessions[who] = await signInAs(mail(who), host);
  }

  const call: Desk['call'] = (who, path, input, headers) =>
    callAs(app, { host, cookie: sessions[who].cookie, ...(headers && { headers }) }, path, input);
  const ok = async <T>(who: Who, path: string, input: object): Promise<T> =>
    okOf<T>(await call(who, path, input), path);
  const sql: Desk['sql'] = async <T>(query: string, params: unknown[] = []) =>
    (await sqlOf(tenantId, query, params)) as T[];
  const idle = () => runJobsUntilIdle({ tenantIds: [tenantId], maxPasses: 1_000 });
  const runs = (id: string | null) =>
    sql<Run>(
      `select id::text as id, kind, state, error_code as error, batch_import_id::text as "importId"
         from tenant.intake_runs
        where tenant_id = $1::uuid and ($2::uuid is null or id = $2::uuid)
        order by created_at, id`,
      [tenantId, id],
    );
  const run: Desk['run'] = async (runId) => {
    const [found] = await runs(runId);
    if (!found) throw new Error(`no run ${runId}`);
    return found;
  };
  /** The run of a valid call, once its jobs are done. */
  const ended = async (runId: string): Promise<string> => {
    await idle();
    expect(await run(runId)).toMatchObject({ state: 'done', error: null });
    return runId;
  };
  const send = async (who: Who, projectId: string, name: string, bytes: Uint8Array) => {
    const { sourceId, upload } = await ok<{
      sourceId: string;
      upload: { url: string; method: string; headers: Record<string, string> };
    }>(who, 'intake.files.start', {
      projectId,
      name,
      size: bytes.byteLength,
      sha256: sha256Hex(bytes),
    });
    const put = await app.fetch(
      new Request(new URL(upload.url, `https://${host}`), {
        method: upload.method,
        headers: upload.headers,
        body: bytes as BodyInit,
      }),
    );
    expect(put.status, 'the upload').toBe(200);
    await ok(who, 'intake.files.complete', { projectId, sourceId });
  };
  const collect: Desk['collect'] = async (who, projectId) => {
    const { runId } = await ok<{ runId: string }>(who, 'intake.collect.start', { projectId });
    await ended(runId);
  };
  const fieldsOf = (type: TypeName, values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([key, v]) => [ids.fields[type][key], v]));

  return {
    tenantId,
    host,
    db,
    ids,
    users: userIds,
    sessions,
    call,
    sql,
    run,
    runs: () => runs(null),
    collect,
    publish: async (who, given) => {
      rules[who] = given;
      ({ version } = await commitVersion(db, actor, {
        source: 'upgrade',
        expectedVersion: version,
        pins: [],
        doc: documentOf(ids, roles, rules, storage),
      }));
    },
    create: async (who, type, values) => {
      const input = { typeId: ids.types[type], values: fieldsOf(type, values) };
      return (await ok<{ id: string }>(who, 'records.create', input)).id;
    },
    remove: async (who, type, id) => {
      const typeId = ids.types[type];
      const row = await ok<{ version: number }>(who, 'records.get', { typeId, id });
      await ok(who, 'records.remove', { typeId, id, expectedVersion: row.version });
    },
    records: async (type) => {
      const { rows } = await ok<{ rows: Row[] }>('boss', 'records.list', {
        typeId: ids.types[type],
        limit: 100,
      });
      const keyOf = new Map(Object.entries(ids.fields[type]).map(([key, id]) => [id, key]));
      return rows
        .map(({ id, version: v, values }) => ({
          id,
          version: v,
          values: Object.fromEntries(
            Object.entries(values)
              .filter(([, value]) => value !== null && value !== undefined)
              .map(([field, value]) => [keyOf.get(field) ?? field, value]),
          ),
        }))
        .sort((a, b) => String(a.values.x_name).localeCompare(String(b.values.x_name)));
    },
    project: async (who, tables) => {
      const { projectId } = await ok<{ projectId: string }>(who, 'intake.projects.create', {
        name: `Import of ${who}`,
      });
      for (const [name, rows] of Object.entries(tables)) {
        await send(who, projectId, `${name}.csv`, csvOf([COLUMNS[name] as string[], ...rows]));
      }
      await collect(who, projectId);
      const objects = Object.keys(tables).map((source) => {
        const { typeKey, fields } = PLANNED[source] as (typeof PLANNED)[string];
        return { source, target: { typeKey }, sourceId: 'Id', match: { by: 'link' }, fields };
      });
      const { planVersion } = await ok<{ planVersion: number }>(who, 'intake.plan.save', {
        projectId,
        expectedVersion: 0,
        plan: { version: 1, objects },
      });
      return { projectId, planVersion };
    },
    link: async ({ projectId }, object, id, type, recordId) => {
      // At the version the record has: nobody changed it since the import.
      const { version: now } = await ok<{ version: number }>('boss', 'records.get', {
        typeId: ids.types[type],
        id: recordId,
      });
      await sql(
        `insert into tenant.intake_links
           (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version, run_id)
         values ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6::uuid, $7::int, $8::uuid)`,
        [tenantId, projectId, object, `i:${id}`, ids.types[type], recordId, now, newId()],
      );
    },
    previewed: async (who, { projectId, planVersion }) => {
      const input = { projectId, planVersion };
      return ended((await ok<{ runId: string }>(who, 'intake.preview.start', input)).runId);
    },
    startLoad: async (who, { projectId }, previewRunId, confirm = {}) => {
      const input = { projectId, previewRunId, confirm: { ...NOTHING, ...confirm } };
      return (await ok<{ runId: string }>(who, 'intake.load.start', input)).runId;
    },
    runJobs: async () => {
      await idle();
    },
    until: async (what, reached) => {
      for (let pass = 0; pass < 500; pass += 1) {
        if (await reached()) return;
        try {
          await runJobsUntilIdle({ tenantIds: [tenantId], maxPasses: 1 });
        } catch (error) {
          // The harness says so after every pass in which something ran.
          if (error instanceof Error && error.message.includes('still busy')) continue;
          throw error;
        }
        break;
      }
      expect(await reached(), `the jobs ended before: ${what}`).toBe(true);
    },
  };
}

/** What a load is told when there is nothing to agree to. */
export const NOTHING = { updates: [], leaveOut: false, unusedColumns: [], unusedTables: [] };

/**
 * Case 16: `path` with an input that is valid now is `FORBIDDEN` from every read-only preview (and in
 * the sessions of `more`, by what they are), and neither a run nor a project moves.
 */
export async function expectForbidden(
  d: Desk,
  path: string,
  input: object,
  more: Record<string, () => Promise<Answer>> = {},
): Promise<void> {
  const [role] = await d.sql<{ id: string }>(
    'select role_id::text as id from tenant.user_roles where tenant_id = $1::uuid and user_id = $2::uuid',
    [d.tenantId, d.users.other],
  );
  const { readOnly, live } = PREVIEW_VALUES;
  const as = (headers: Record<string, string>) => () => d.call('me', path, input, headers);
  const asked: Record<string, () => Promise<Answer>> = {
    'a preview of the configuration': as({ [PREVIEW_HEADER]: readOnly }),
    'a preview as other roles': as({
      [PREVIEW_HEADER]: live,
      [PREVIEW_ROLES_HEADER]: String(role?.id),
    }),
    'a read-only preview as other roles': as({
      [PREVIEW_HEADER]: readOnly,
      [PREVIEW_ROLES_HEADER]: String(role?.id),
    }),
    ...more,
  };
  const state = async () => [
    await d.sql(
      'select to_jsonb(r) as row from tenant.intake_runs r where tenant_id = $1::uuid order by id',
      [d.tenantId],
    ),
    await d.sql(
      'select to_jsonb(p) as row from tenant.intake_projects p where tenant_id = $1::uuid order by id',
      [d.tenantId],
    ),
  ];
  const before = await state();
  for (const [what, ask] of Object.entries(asked)) {
    const answer = await ask();
    expect(answer, `${what}: ${JSON.stringify(answer.data)}`).toMatchObject({
      status: 403,
      data: { code: 'FORBIDDEN' },
    });
  }
  await d.runJobs();
  expect(await state(), 'a run or the project moved').toEqual(before);
}

/** Takes the events a workspace waits for out of the queue: nothing goes on by itself. */
export const holdJobs = (d: Desk) =>
  withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [d.tenantId]),
  );
