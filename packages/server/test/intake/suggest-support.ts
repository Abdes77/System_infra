// What the tests of `intake.plan.suggest` share: a workspace in which a circle of references can be
// made, projects with a saved plan, and the call.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import type { IntakePlan, PlanField, PlanObject, Transform } from '@erp/intake';
import type { SuggestInput } from '../../src/intake/suggest.ts';
import { crmWorkspace, objectOf, type Workspace } from '../procedures/support.ts';
import { call, okOf, type Reply, sql, stageTables, type Tables } from './support.ts';

const COMPANY = objectOf('record_type', 'company').id;
const CONTACT = objectOf('record_type', 'contact').id;

/** The CRM with one more field: a company has a main contact, as a contact has a company. */
export async function suggestWorkspace(): Promise<Workspace> {
  const mainContact = {
    id: newId(),
    kind: 'field',
    key: 'x_main_contact',
    rev: 1,
    body: {
      typeId: COMPANY,
      type: 'reference',
      targetTypeId: CONTACT,
      name: { en: 'Main contact', sv: 'Huvudkontakt' },
      order: 900,
    },
  } as ConfigObject;
  const ws = await crmWorkspace('standard', [mainContact]);
  await grantTenantFeature(ws.tenantId, 'intake.core');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
  return ws;
}

export const FIRM_NAMES = ['Acme Harbour', 'Bolt Works', 'Cog Mill'];
/** People of firms, and firms with their main contact. */
export const TABLES: Tables = {
  people: {
    Id: ['p1', 'p2', 'p3'],
    'First name': ['Ada', 'Bo', 'Cy'],
    'Last name': ['Ek', 'Lund', 'Berg'],
    Email: ['ada@example.com', 'bo@example.com', 'cy@example.com'],
    Company: FIRM_NAMES,
    Joined: ['01/02/2024', '03/04/2024', '05/06/2024'],
    'Shoe size': ['41.5', '42.5', '43.5'],
  },
  firms: {
    Id: ['f1', 'f2', 'f3'],
    Name: FIRM_NAMES,
    'Main contact': ['ada@example.com', 'bo@example.com', 'cy@example.com'],
  },
};

const TEXT: Transform = { kind: 'text' };
export const field = (
  to: string | PlanField['to'],
  column: string,
  transform: Transform = TEXT,
): PlanField => ({
  to: typeof to === 'string' ? { fieldKey: to } : to,
  from: { column },
  transform,
  onError: 'skip_value',
});
export const object = (
  source: string,
  target: string | PlanObject['target'],
  fields: PlanField[] = [],
  sourceId?: string,
): PlanObject => ({
  source,
  target: typeof target === 'string' ? { typeKey: target } : target,
  ...(sourceId !== undefined && { sourceId }),
  match: { by: 'link' },
  fields,
});
export const planOf = (...objects: PlanObject[]): IntakePlan => ({ version: 1, objects });

type Asked = SuggestInput extends infer I
  ? I extends unknown
    ? Omit<I, 'projectId'>
    : never
  : never;
/** The calls of one member of the workspace, the administrator if nobody else is named. */
export function caller(ws: () => Workspace, who: keyof Workspace['members'] = 'admin') {
  const as = (path: string, input: unknown): Promise<Reply> =>
    call(ws(), ws().members[who].session, `intake.${path}`, input);
  const save = async (projectId: string, expectedVersion: number, plan: IntakePlan) =>
    okOf(await as('plan.save', { projectId, expectedVersion, plan }));
  return {
    as,
    save,
    /** A project with these tables, and with `plan` saved as its version 1 when there is one. */
    project: async (tables: Tables = TABLES, plan?: IntakePlan): Promise<string> => {
      const { projectId } = okOf(await as('projects.create', { name: 'Old system' }));
      await stageTables(ws(), projectId, tables);
      if (plan) await save(projectId, 0, plan);
      return projectId;
    },
    asking: (projectId: string, input: Asked) => as('plan.suggest', { projectId, ...input }),
    suggest: async (projectId: string, input: Asked) =>
      okOf(await as('plan.suggest', { projectId, ...input })),
  };
}

/** Everything the project holds in the database but its rows, whatever a procedure says of it. */
export const projectRow = async (ws: { tenantId: string }, projectId: string) =>
  (
    await sql<{ row: Record<string, unknown> }>(
      ws,
      `select to_jsonb(p) as row from tenant.intake_projects p
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    )
  )[0]?.row;

/** Adds a table of `rows` rows by one statement; `cell`: SQL of a text, with the number of the row as `n`. */
export async function stageMany(
  ws: { tenantId: string },
  projectId: string,
  no: number,
  name: string,
  columns: readonly { name: string; cell: string }[],
  rows: number,
  profiles: readonly unknown[],
): Promise<void> {
  await sql(
    ws,
    `with staged as (
       insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
       select $1::uuid, $2::uuid, $3::int, n, to_jsonb(array[${columns.map(({ cell }) => cell).join(', ')}])
         from generate_series(1, $7::int) n
       returning octet_length(cells::text) as bytes)
     insert into tenant.intake_objects
       (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes,
        profiles, state)
     select $1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', $7::int, sum(bytes), $6::jsonb,
            'ready' from staged`,
    [
      projectId,
      no,
      name,
      JSON.stringify(columns.map((column) => column.name)),
      JSON.stringify(profiles),
      rows,
    ],
  );
}
