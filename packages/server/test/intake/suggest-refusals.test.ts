// What `intake.plan.suggest` refuses (TIMPSCS02; autobuild/SPEC.md Q40.729): each code, and which comes
// first where two things are wrong. That nothing hidden can be learned from it is
// `isolation/intake-cases/suggest.ts`.
import type { PlanObject } from '@erp/intake';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Workspace } from '../procedures/support.ts';
import {
  caller,
  field,
  object,
  planOf,
  projectRow,
  suggestWorkspace,
  TABLES,
} from './suggest-support.ts';
import { addRun, call, logOf, refusalOf, sql } from './support.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await suggestWorkspace();
}, 120_000);
const admin = caller(() => ws);
const limited = caller(() => ws, 'limited');

const PEOPLE = 'people';
const people = (...more: PlanObject['fields']) =>
  object(PEOPLE, 'contact', [field('last_name', 'Last name'), ...more], 'Id');
type Input = Record<string, unknown>;
const table = (more: Input = {}): Input => ({
  expectedVersion: 1,
  table: PEOPLE,
  typeKey: 'contact',
  ...more,
});
const column = (more: Input = {}): Input => ({
  expectedVersion: 1,
  table: PEOPLE,
  column: 'Email',
  to: { fieldKey: 'email' },
  ...more,
});
const refused = async (projectId: string, input: Input, who = admin): Promise<string> =>
  refusalOf(await who.as('plan.suggest', { projectId, ...input }));
const setState = (projectId: string, key: string, state: string) =>
  sql(
    ws,
    `update tenant.intake_objects set state = $4
      where tenant_id = $1::uuid and project_id = $2::uuid and object_key = $3`,
    [projectId, key, state],
  );

describe('what does not exist', () => {
  it('a project, a table: before all else that is wrong', async () => {
    const projectId = await admin.project(TABLES, planOf(people()));
    for (const form of [table, column]) {
      expect(await refused(projectId, form())).toBe('answered');
      const wrong = { expectedVersion: 9 };
      expect(await refused(ws.tenantId, form(wrong))).toBe('NOT_FOUND');
      expect(await refused('no id', form(wrong))).toBe('NOT_FOUND');
      for (const name of ['gone', '', 'people\u0000']) {
        expect(await refused(projectId, form({ ...wrong, table: name }))).toBe('NOT_FOUND');
      }
      // Somebody else's, also when it is known.
      const theirs = await call(ws, ws.members.sales.session, 'intake.plan.suggest', {
        projectId,
        ...form(wrong),
      });
      expect(refusalOf(theirs)).toBe('NOT_FOUND');
    }
  });
});

describe('when nothing can be changed', () => {
  it('another version, a run at work, a closed project: before the table and what is asked', async () => {
    const projectId = await admin.project(TABLES, planOf(people()));
    await setState(projectId, PEOPLE, 'stale');
    const wrong = [table({ typeKey: 'gone' }), column({ column: 'Gone' })];
    for (const input of wrong) {
      expect(await refused(projectId, { ...input, expectedVersion: 0 })).toBe('CONFLICT version');
    }
    const run = await addRun(ws, { projectId, kind: 'collect', state: 'running' });
    for (const input of wrong) {
      const both = { ...input, expectedVersion: 0 };
      expect(await refused(projectId, both)).toBe('CONFLICT run_active');
    }
    await sql(
      ws,
      `update tenant.intake_runs set state = 'done', finished_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [run],
    );
    for (const state of ['closed', 'removing']) {
      await sql(
        ws,
        `update tenant.intake_projects set state = $3
          where tenant_id = $1::uuid and id = $2::uuid`,
        [projectId, state],
      );
      for (const input of wrong) {
        expect(await refused(projectId, input)).toBe(`CONFLICT project_${state}`);
      }
    }
  });

  it('a table whose file was removed, then a plan without the table, then what is asked', async () => {
    const projectId = await admin.project(TABLES);
    const at = { expectedVersion: 0 };
    await setState(projectId, PEOPLE, 'stale');
    expect(await refused(projectId, table({ ...at, typeKey: 'gone' }))).toBe(
      'CONFLICT object_stale',
    );
    expect(await refused(projectId, column({ ...at, column: 'Gone' }))).toBe(
      'CONFLICT object_stale',
    );
    await setState(projectId, PEOPLE, 'ready');
    expect(await refused(projectId, column({ ...at, column: 'Gone' }))).toBe('CONFLICT no_plan');
    expect(await refused(projectId, table({ ...at, typeKey: 'gone' }))).toBe(
      'VALIDATION typeKey:unknown_type',
    );
    // A plan of another table is none for this one; a whole table needs no plan.
    await admin.save(projectId, 0, planOf(object('firms', 'company', [], 'Id')));
    expect(await refused(projectId, column({ column: 'Gone' }))).toBe('CONFLICT no_plan');
    expect(await refused(projectId, table())).toBe('answered');
  });
});

describe('what is asked', () => {
  it('a column, a type and a field nobody knows, and a time zone that is none', async () => {
    const projectId = await admin.project(TABLES, planOf(people()));
    for (const name of ['Gone', '', 'email', '__proto__']) {
      expect(await refused(projectId, column({ column: name }))).toBe(
        'VALIDATION column:unknown_column',
      );
    }
    for (const typeKey of ['gone', '', 'constructor']) {
      expect(await refused(projectId, table({ typeKey }))).toBe('VALIDATION typeKey:unknown_type');
    }
    // `amount` is a field of another type.
    for (const fieldKey of ['gone', 'amount', 'constructor', 'ownerId']) {
      expect(await refused(projectId, column({ to: { fieldKey } }))).toBe(
        'VALIDATION to.fieldKey:unknown_field',
      );
    }
    const to = { fieldKey: 'last_contacted' };
    expect(await refused(projectId, column({ to, answers: { zone: 'Mars/Base' } }))).toBe(
      'VALIDATION answers.zone:invalid',
    );
  });

  it('a field the person sees and cannot write, but a hidden one is as unknown as any', async () => {
    const quotes = object(PEOPLE, 'quote', [field('notes', 'Last name')]);
    const projectId = await admin.project(TABLES, planOf(quotes));
    for (const fieldKey of ['number', 'total']) {
      expect(await refused(projectId, column({ to: { fieldKey } }))).toBe(
        'VALIDATION to.fieldKey:field_not_writable',
      );
    }
    // This role sees deals without their amount, and no other type.
    const deals = object(PEOPLE, 'deal', [field('name', 'Last name')]);
    const own = await limited.project(TABLES, planOf(deals));
    const as = (input: Input) => refused(own, input, limited);
    expect(await as(column({ to: { fieldKey: 'description' } }))).toBe('answered');
    expect(await as(column({ to: { fieldKey: 'amount' } }))).toBe(
      'VALIDATION to.fieldKey:unknown_field',
    );
    expect(await as(table({ typeKey: 'contact' }))).toBe('VALIDATION typeKey:unknown_type');
  });

  it('a field of a type that is new itself: it has none yet', async () => {
    const target = { newType: { key: 'member', label: 'Member' } };
    const projectId = await admin.project(TABLES, planOf(object(PEOPLE, target)));
    expect(await refused(projectId, column())).toBe('VALIDATION to.fieldKey:unknown_field');
  });

  it('a table that stands in the plan as a type the person lost', async () => {
    const projectId = await admin.project(TABLES, planOf(people()));
    await sql(
      ws,
      `update tenant.intake_projects set plan = jsonb_set(plan, '{objects,0,target,typeKey}', '"gone"')
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    expect(await refused(projectId, column())).toBe('VALIDATION table:unknown_type');
    expect(await refused(projectId, table())).toBe('answered');
  });
});

describe('the form of the call', () => {
  it.each<[string, Input]>([
    ['a table and a column at once', table({ column: 'Email', to: { fieldKey: 'email' } })],
    ['a column without what it is for', { expectedVersion: 1, table: PEOPLE, column: 'Email' }],
    ['another target', column({ to: { system: 'createdAt' } })],
    ['two targets', column({ to: { fieldKey: 'email', system: 'ownerId' } })],
    [
      'a key that is none',
      column({ to: { newField: { key: 'No Key', type: 'text', label: 'A' } } }),
    ],
    ['a type that is none', column({ to: { newField: { key: 'a', type: 'json', label: 'A' } } })],
    ['an answer nobody asked for', column({ answers: { options: { a: 'b' } } })],
    ['another decimal sign', column({ answers: { decimal: ';' } })],
    ['a reference by nothing', column({ answers: { reference: { table: 'firms' } } })],
  ])('%s', async (_, input) => {
    const projectId = await shared();
    const reply = await admin.as('plan.suggest', { projectId, ...input });
    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(reply.status).toBeLessThan(500);
  });

  let made: Promise<string> | undefined;
  const shared = () => {
    made ??= admin.project(TABLES, planOf(people()));
    return made;
  };

  it('and no refusal writes anything, or repeats what stands in the file', async () => {
    const projectId = await shared();
    const before = [await projectRow(ws, projectId), await logOf(ws, projectId)];
    for (const input of [
      column({ column: 'Gone' }),
      column({ to: { fieldKey: 'gone' } }),
      table({ typeKey: 'gone' }),
      table({ expectedVersion: 7 }),
    ]) {
      const reply = await admin.as('plan.suggest', { projectId, ...input });
      expect(reply.status).not.toBe(200);
      expect(JSON.stringify(reply.data)).not.toMatch(/Shoe size|Lund|example\.com|Gone|gone/);
    }
    expect([await projectRow(ws, projectId), await logOf(ws, projectId)]).toEqual(before);
  });
});
