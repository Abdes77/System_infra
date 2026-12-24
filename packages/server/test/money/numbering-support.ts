// A light workspace for the counters of numbered fields (step T14NS02), used by numbering.test.ts
// and numbering-hardening.test.ts, by isolation/part-14-numbering.test.ts (K1) and by permissions/test/matrix/part-14-numbering.test.ts
// (K2): a tenant without a template, with one bill type, one customer type and the members a case
// asks for. The ids are fixed per run of a file, so two workspaces of a file share their
// configuration ids as two tenants on one template do. Entities and counter rows are written past
// the API, as the migrator in the tenant.
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { seedTenant, signInAs, type TestApp, type TestSession } from '../../src/testing.ts';
import { answer } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

export const BILL = newId();
export const CUSTOMER = newId();
/** The fields of a bill besides its numbers. `company` is a required `legalEntity` field. */
export const F = {
  title: newId(),
  date: newId(),
  company: newId(),
  payer: newId(),
  kind: newId(),
  customer: newId(),
  customerName: newId(),
};
export const OPTIONS = { sale: newId(), rent: newId() };

/** How a bill is numbered; `per` and `date` name fields of `F`. */
export interface Numbering {
  prefix?: string;
  digits?: number;
  pattern?: string;
  per?: 'company' | 'payer' | 'kind' | 'customer';
  date?: boolean;
}
export const autoNumberOf = ({ per, date, ...rest }: Numbering) => ({
  ...rest,
  ...(per ? { perFieldId: F[per] } : {}),
  ...(date ? { dateFieldId: F.date } : {}),
});

const name = (en: string) => ({ en });
const fieldOn = (typeId: string, id: string, key: string, body: object): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: name(key), order: 10, type: 'text', ...body },
  }) as ConfigObject;
const typeWith = (id: string, key: string, labelFieldId: string): ConfigObject =>
  ({
    id,
    kind: 'record_type',
    key,
    rev: 1,
    body: { name: name(key), pluralName: name(key), storage: 'json', labelFieldId },
  }) as ConfigObject;

/** The body of a numbered field, as the first version and a later draft operation hold it. */
export const numberBody = (key: string, numbering: Numbering) => ({
  typeId: BILL,
  type: 'text' as const,
  name: name(key),
  order: 50,
  autoNumber: autoNumberOf(numbering),
});

const all = { allow: true };
export const may = { read: all, create: all, update: all, delete: all };

export interface RoleSpec {
  /** Whether the role holds the grant `customize`. */
  customize: boolean;
  /** Whether it also holds `manageMembers`, the grant of the audit log. */
  manageMembers?: boolean;
  rules: Record<string, object>;
}
export interface WorkspaceSpec {
  /** The numbered fields of a bill by key, with the id each has. */
  numbers: Record<string, { id: string; numbering: Numbering }>;
  /** Members besides the admin, each with a role of its own. */
  roles?: Record<string, RoleSpec>;
  /** Makes `payer` a required company too, as a pattern with `{FY}` counted per it needs. */
  payerRequired?: boolean;
  /** Further options of `kind`, by id. */
  kinds?: string[];
  /** Feature keys on for the tenant; default the one of the counters. */
  features?: string[];
}
export interface Member {
  userId: string;
  session: TestSession;
}
export interface NumberWorkspace {
  tenantId: string;
  host: string;
  db: TenantDb;
  admin: Member;
  members: Record<string, Member>;
}

export const seedActor = { userId: null, staffId: null, requestId: 'test.money.numbering' };

export async function numberWorkspace(spec: WorkspaceSpec): Promise<NumberWorkspace> {
  const roles: Record<string, RoleSpec> = {
    admin: { customize: true, rules: { [BILL]: may, [CUSTOMER]: may } },
    ...spec.roles,
  };
  const ids = Object.fromEntries(Object.keys(roles).map((key) => [key, newId()]));
  const emails = Object.fromEntries(
    Object.keys(roles).map((key) => [key, `${unique(key)}@example.test`]),
  );
  const tenant = await seedTenant({
    subdomain: unique('num'),
    plan: 'standard',
    users: Object.values(emails),
  });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [
        typeWith(BILL, 'x_bill', F.title),
        typeWith(CUSTOMER, 'x_customer', F.customerName),
        fieldOn(CUSTOMER, F.customerName, 'x_name', {}),
        fieldOn(BILL, F.title, 'x_title', {}),
        fieldOn(BILL, F.date, 'x_date', { type: 'date' }),
        fieldOn(BILL, F.company, 'x_company', { type: 'legalEntity', required: true }),
        fieldOn(BILL, F.payer, 'x_payer', {
          type: 'legalEntity',
          ...(spec.payerRequired ? { required: true } : {}),
        }),
        fieldOn(BILL, F.kind, 'x_kind', {
          type: 'choice',
          options: [
            { id: OPTIONS.sale, label: name('Sale') },
            { id: OPTIONS.rent, label: name('Rent') },
            ...(spec.kinds ?? []).map((id) => ({ id, label: name(id) })),
          ],
        }),
        fieldOn(BILL, F.customer, 'x_customer', { type: 'reference', targetTypeId: CUSTOMER }),
        ...Object.entries(spec.numbers).map(([key, { id, numbering }]) =>
          fieldOn(BILL, id, key, numberBody(key, numbering)),
        ),
        ...Object.entries(roles).map(
          ([key, role]) =>
            ({
              id: ids[key],
              kind: 'role',
              key: `x_${key}`,
              rev: 1,
              body: {
                name: name(key),
                grants: {
                  ...(role.customize ? { customize: true } : {}),
                  ...(role.manageMembers ? { manageMembers: true } : {}),
                },
                rules: role.rules,
              },
            }) as ConfigObject,
        ),
      ],
    },
  });
  for (const key of spec.features ?? ['money.numbering']) {
    await grantTenantFeature(tenant.tenantId, key);
  }
  const members: Record<string, Member> = {};
  for (const [key, email] of Object.entries(emails)) {
    const userId = tenant.users[email] as string;
    await setUserRoles(db, seedActor, userId, [ids[key] as string]);
    members[key] = { userId, session: await signInAs(email, tenant.host) };
  }
  return {
    tenantId: tenant.tenantId,
    host: tenant.host,
    db,
    admin: members.admin as Member,
    members,
  };
}

/** Statements on the tenant's own rows, as the migrator. */
export function inTenant<R extends Record<string, unknown>>(
  ws: { tenantId: string },
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<R>(text, params);
    await c.query('commit');
    return rows;
  });
}

export interface EntityInit {
  month?: number;
  zone?: string;
  archived?: boolean;
  /** Whether it is the tenant's default entity; a tenant has one at most. */
  isDefault?: boolean;
}
export async function addEntity(
  ws: { tenantId: string },
  code: string,
  init: EntityInit = {},
): Promise<string> {
  const id = newId();
  await inTenant(
    ws,
    `insert into tenant.legal_entities
       (tenant_id, id, code, name, base_currency, fiscal_year_start_month, time_zone, archived_at,
        is_default)
     values ($1::uuid, $2::uuid, $3, $3, 'EUR', $4::int, $5, case when $6::boolean then now() end,
             $7::boolean)`,
    [
      ws.tenantId,
      id,
      code,
      init.month ?? 1,
      init.zone ?? 'UTC',
      init.archived === true,
      init.isDefault === true,
    ],
  );
  return id;
}

/** Writes counter rows of a field with a pattern. */
export async function addScopes(
  ws: { tenantId: string },
  fieldId: string,
  next: Record<string, number>,
): Promise<void> {
  await inTenant(
    ws,
    `insert into tenant.record_counter_scopes (tenant_id, field_id, scope, type_id, next_value)
     select $1::uuid, $2::uuid, e.key, $3::uuid, e.value::bigint
       from jsonb_each_text($4::text::jsonb) e`,
    [ws.tenantId, fieldId, BILL, JSON.stringify(next)],
  );
}

/** The counters of a field as stored: scope to next value (a field without a pattern: `''`). */
export async function storedCounters(
  ws: { tenantId: string },
  fieldId: string,
): Promise<Record<string, number>> {
  const rows = await inTenant<{ scope: string; n: string }>(
    ws,
    `select scope, next_value::text as n from tenant.record_counter_scopes where field_id = $1::uuid
     union all
     select '', next_value::text from tenant.record_counters where field_id = $1::uuid`,
    [fieldId],
  );
  return Object.fromEntries(rows.map((r) => [r.scope, Number(r.n)]));
}

export interface CounterJson {
  typeId: string;
  fieldId: string;
  scope: string;
  nextValue: number;
  sample: string;
}
export interface CountersJson {
  counters: CounterJson[];
  more: boolean;
}
export interface RefusalJson {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}

/** Calls as members of workspaces, through `app`. */
export function callsOf(app: TestApp) {
  const call = <T = unknown>(ws: NumberWorkspace, m: Member, path: string, input?: unknown) =>
    answer<T>(app.as(m.session, ws.host).call(path, input));
  const ok = async <T>(ws: NumberWorkspace, m: Member, path: string, input?: unknown) => {
    const res = await call<T>(ws, m, path, input);
    if (res.status !== 200) {
      throw new Error(`${path} answered ${res.status} ${JSON.stringify(res.data)}`);
    }
    return res.data;
  };
  return {
    call,
    ok,
    list: (ws: NumberWorkspace, input?: unknown, m: Member = ws.admin) =>
      ok<CountersJson>(ws, m, 'money.numbering.list', input),
    raise: (ws: NumberWorkspace, input: unknown, m: Member = ws.admin) =>
      call<RefusalJson>(ws, m, 'money.numbering.setNext', input),
    /** Creates a bill as the admin and answers the text of its number `fieldId`. */
    bill: async (ws: NumberWorkspace, values: Record<string, unknown>, fieldId: string) =>
      (
        await ok<{ values: Record<string, unknown> }>(ws, ws.admin, 'records.create', {
          typeId: BILL,
          values: { [F.title]: 'Bill', ...values },
        })
      ).values[fieldId],
    customer: async (ws: NumberWorkspace, text: string) =>
      (
        await ok<{ id: string }>(ws, ws.admin, 'records.create', {
          typeId: CUSTOMER,
          values: { [F.customerName]: text },
        })
      ).id,
  };
}
