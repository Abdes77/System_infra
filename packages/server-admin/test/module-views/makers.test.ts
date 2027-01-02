// The makers of the staff's views (autobuild/SPEC.md Q60.26) on views of this file. A view of one
// customer stands beside that customer's log as it is in the database: the same rows, what is refused
// before the customer is opened, and the row each request leaves in the customer's own log. Then what
// the makers take from the member of the staff who asks, and what they refuse when the server starts.
// In a database of this file.
import { staffViewProcedure } from '@erp/api-contract-admin';
import { AUDIT_VIEW, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { defineView } from '@erp/module-registry';
import { f } from '@erp/settings-registry';
import { implement } from '@orpc/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { SCRATCH_TIMEOUT_MS } from '../../../db/test/dated/scratch.ts';
import type { Input } from '../../../server/test/module-views/support.ts';
import {
  codeSql,
  customerDb,
  customerSqlView,
  sql,
  staffListView,
  staffOneView,
  staffSqlView,
  viewRouter,
} from '../../src/module-views/index.ts';
import type { AdminContext } from '../../src/procedures/base.ts';
import { implemented } from '../../src/procedures/index.ts';
import { staffApp } from '../../src/testing.ts';
import { type Colleague, colleague, onPlatform, ownDatabase } from './support.ts';

const start = ownDatabase('erp_staffmakers_');

const base = { module: 'demo', labelKey: 'demo:views.any', title: 'text' } as const;
const any = 'demo:columns.any';
const text = { type: 'text', labelKey: any } as const;
const ofCustomer = { tenantId: { field: f.text(), labelKey: 'demo:params.any' } } as const;

/** The log of one customer. */
const customerLog = defineView({
  ...base,
  name: 'log',
  kind: 'rows',
  title: 'action',
  columns: {
    at: { type: 'dateTime', labelKey: any, sort: true },
    action: { ...text, filter: true },
    objectId: text,
  },
  params: ofCustomer,
  defaultSort: { column: 'at', dir: 'desc' },
});
/** What one customer's log says of itself, with its database opened twice. */
const customerFigure = defineView({
  ...base,
  name: 'figure',
  kind: 'one',
  title: 'rows',
  columns: { rows: { type: 'number', labelKey: any } },
  params: ofCustomer,
});
const customerList = defineView({
  ...base,
  name: 'list',
  kind: 'rows',
  columns: { text },
  params: ofCustomer,
});
/** The members of the staff, with a column that only one role sees. */
const staffPeople = defineView({
  ...base,
  name: 'people',
  kind: 'rows',
  title: 'role',
  columns: {
    role: { ...text, sort: true },
    person: { type: 'user', labelKey: any, filter: true },
  },
});
const writing = defineView({
  ...base,
  name: 'writing',
  kind: 'rows',
  columns: { key: text, text },
});

const like = { access: 'audit_read', role: 'admin' } as const;
const logColumns = {
  at: { sql: sql`a.at`, notNull: true },
  action: { sql: sql`a.action` },
  objectId: { sql: sql`a.object_id` },
} as const;

const read = <const S extends Parameters<typeof staffViewProcedure>[1]>(spec: S) =>
  staffViewProcedure('tenants.read', spec);
const contract = {
  log: read(customerLog),
  figure: read(customerFigure),
  list: read(customerList),
  people: read(staffPeople),
  writing: read(writing),
};
const impl = implement(contract).$context<AdminContext>();
const handlers = {
  log: impl.log.handler(
    customerSqlView(customerLog, like, {
      from: codeSql(AUDIT_VIEW.from),
      id: sql`a.id`,
      columns: logColumns,
    }),
  ),
  figure: impl.figure.handler(
    staffOneView(customerFigure, async (ctx, { tenantId }) => {
      await customerDb(ctx, tenantId, like);
      const db = await customerDb(ctx, tenantId, like);
      const [row] = await db.read((tx) =>
        tx.query<{ n: number }>(
          `select count(*)::int as n from tenant.audit_log_v2
            where tenant_id = $1::uuid and action = 'plan.changed'`,
          [tx.tenantId],
        ),
      );
      return { id: tenantId, values: { rows: row?.n } };
    }),
  ),
  list: impl.list.handler(
    staffListView(
      customerList,
      async (ctx, { tenantId }) => {
        const db = await customerDb(ctx, tenantId, like);
        return [{ id: db.tenantId, values: { text: ctx.staff.roleKey } }];
      },
      { order: ({ id }) => [{ value: id, dir: 'asc' }] },
    ),
  ),
  people: impl.people.handler(
    staffSqlView(staffPeople, {
      from: codeSql('staff."user" u'),
      id: sql`u.id`,
      columns: { role: { sql: sql`u.role_key` }, person: { sql: sql`u.id` } },
      hidden: ({ permissions }) => (permissions.includes('staff.manage') ? [] : ['person']),
    }),
  ),
  writing: impl.writing.handler(
    staffSqlView(writing, {
      from: sql`platform.plans p`,
      id: sql`p.key`,
      idType: 'text',
      columns: { key: { sql: sql`p.key` } },
      finish: async (tx) => {
        await tx.query(`update platform.plans set name = 'written'`);
        return new Map();
      },
    }),
  ),
};

/**
 * The staff API with a view of this file behind the name of a real one: the session, the gate and
 * the log of the staff are those of every request.
 */
const NAME = 'views.tenants.all';
const appOf = (handler: unknown) =>
  staffApp({
    router: {
      ...implemented,
      views: viewRouter({ tenants: { all: handler } } as never),
    } as never,
    reportError: () => {},
  });

let a: string;
let b: string;
let owner: Colleague;

/** Plants rows in the log of a customer; three share one time. */
async function plant(tenantId: string, name: string): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    for (let i = 0; i < 9; i++) {
      await c.query(
        `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id)
         values ($1::uuid, $2::uuid, now() - $3::int * interval '1 minute', 'plan.changed', 'thing', $4)`,
        [tenantId, newId(), Math.floor(i / 3), `${name}${i}`],
      );
    }
    await c.query('commit');
  });
}

/** The rows staff left in the log of a customer, oldest first. */
async function accessRows(tenantId: string) {
  return getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query(
      `select a.action, a.actor_user_id, a.actor_staff_id::text as staff, a.object_kind,
              a.object_id, a.detail
         from ${AUDIT_VIEW.from}
        where a.tenant_id = $1::uuid and a.action like 'staff_access.%' order by a.at, a.id`,
      [tenantId],
    ),
  );
}
const staffRows = () => onPlatform('select action from platform.staff_audit');

beforeAll(async () => {
  await start();
  a = (await createTestTenant()).tenantId;
  b = (await createTestTenant()).tenantId;
  await plant(a, 'a');
  await plant(b, 'b');
  owner = await colleague(staffApp(), 'owner');
}, SCRATCH_TIMEOUT_MS);

const ask = (handler: unknown, input: Input, who = owner) => {
  const app = appOf(handler);
  return app.call(NAME, input, who.cookie);
};
interface Page {
  rows: { id: string; values: Record<string, unknown> }[];
  nextCursor: string | null;
  hidden: string[];
}
const pageOf = async (handler: unknown, input: Input, who = owner): Promise<Page> => {
  const { status, data } = await ask(handler, input, who);
  expect(status, JSON.stringify(data)).toBe(200);
  return data as Page;
};
const refusalOf = async (handler: unknown, input: Input) => {
  const { status, data } = await ask(handler, input);
  return { status, issues: (data as { data?: { issues?: unknown } }).data?.issues };
};

describe('a view of one customer beside that customer’s log', () => {
  const changed = { op: 'eq', left: { field: 'action' }, right: { value: 'plan.changed' } };
  /** The rows of the log as they stand in the customer's database, newest first. */
  const logged = (tenantId: string) =>
    getTenantDb(tenantId, 'admin').read((tx) =>
      tx.query<{ id: string; at: Date | string; action: string; object_id: string }>(
        `select a.id::text as id, a.at, a.action, a.object_id from ${AUDIT_VIEW.from}
          where a.tenant_id = $1::uuid and a.action = 'plan.changed' order by a.at desc, a.id desc`,
        [tenantId],
      ),
    );

  it('gives the rows of that customer, page by page', async () => {
    for (const tenantId of [a, b]) {
      const rows: Page['rows'] = [];
      let pages = 0;
      let cursor: string | null = null;
      do {
        const page: Page = await pageOf(handlers.log, {
          ...{ params: { tenantId }, filter: { v: 1, root: changed }, limit: 2 },
          ...(cursor === null ? {} : { cursor }),
        });
        rows.push(...page.rows);
        pages += 1;
        cursor = page.nextCursor;
      } while (cursor !== null && pages < 10);
      expect([pages, rows.length]).toEqual([5, 9]);
      expect(rows.map(({ id, values }) => ({ id, values }))).toEqual(
        (await logged(tenantId)).map((row) => ({
          id: row.id,
          values: {
            at: new Date(row.at).toISOString(),
            action: row.action,
            objectId: row.object_id,
          },
        })),
      );
    }
  });

  it('leaves one row for a request in the customer’s log, and no other', async () => {
    const before = [await accessRows(a), await accessRows(b), await staffRows()];
    for (const handler of [handlers.log, handlers.figure, handlers.list]) {
      expect((await ask(handler, { params: { tenantId: a } })).status).toBe(200);
    }
    const rows = (await accessRows(a)).slice(before[0]?.length);
    const row = {
      action: 'staff_access.audit_read',
      actor_user_id: null,
      staff: owner.staffId,
      object_kind: 'tenant',
      object_id: a,
      detail: { procedure: NAME, staffName: 'owner' },
    };
    expect(rows).toEqual([row, row, row]);
    expect(await accessRows(b)).toEqual(before[1]);
    expect(await staffRows()).toEqual(before[2]);
  });

  it('refuses before the customer is opened: then there is no row', async () => {
    const before = await accessRows(a);
    const invalid = (path: string, code: string) => ({ status: 422, issues: [{ path, code }] });
    for (const handler of [handlers.log, handlers.figure, handlers.list]) {
      for (const tenantId of ['x', `${a}'`, `${a} `.repeat(2)]) {
        expect(await refusalOf(handler, { params: { tenantId } })).toEqual(
          invalid('params.tenantId', 'invalid_id'),
        );
      }
      expect(await refusalOf(handler, {})).toEqual(invalid('params', 'invalid_type'));
      const unknown = await ask(handler, { params: { tenantId: newId() } });
      expect(unknown).toMatchObject({ status: 404, data: { code: 'NOT_FOUND', defined: true } });
    }
    const params = { tenantId: a };
    expect(await refusalOf(handlers.log, { params, cursor: 'x' })).toEqual(
      invalid('cursor', 'invalid_cursor'),
    );
    expect(
      await refusalOf(handlers.log, { params, sort: [{ column: 'action', dir: 'asc' }] }),
    ).toEqual(invalid('sort', 'unknown_column'));
    const other = await colleague(staffApp(), 'all-but-tenants');
    expect((await ask(handlers.log, { params }, other)).status).toBe(403);
    expect((await appOf(handlers.log).call(NAME, { params }, '')).status).toBe(401);
    expect(await accessRows(a)).toEqual(before);
  });

  it('takes no cursor of another customer’s question', async () => {
    const first = await pageOf(handlers.log, { params: { tenantId: a }, limit: 1 });
    expect(first.nextCursor).not.toBeNull();
    expect(
      await refusalOf(handlers.log, {
        params: { tenantId: b },
        limit: 1,
        cursor: first.nextCursor,
      }),
    ).toEqual({ status: 422, issues: [{ path: 'cursor', code: 'invalid_cursor' }] });
  });

  it('names the customer in the statement itself', async () => {
    // In this database the customer's connection reaches a table of the platform, which has no
    // row-level security: only the statement keeps the rows of the others out.
    const open = impl.list.handler(
      customerSqlView(customerList, like, {
        from: sql`platform.tenant_domains d`,
        id: sql`d.tenant_id`,
        columns: { text: { sql: sql`d.hostname` } },
      }),
    );
    for (const tenantId of [a, b]) {
      const { rows } = await pageOf(open, { params: { tenantId } });
      expect(rows.map(({ id }) => id)).toEqual([tenantId]);
    }
  });

  it('keeps to the customer where its own condition says less', async () => {
    const wide = impl.log.handler(
      customerSqlView(customerLog, like, {
        from: codeSql(AUDIT_VIEW.from),
        id: sql`a.id`,
        columns: logColumns,
        where: () => sql`false or true`,
      }),
    );
    const input = { params: { tenantId: a }, filter: { v: 1, root: changed }, limit: 100 };
    const ids = (await pageOf(wide, input)).rows.map(({ values }) => values.objectId);
    expect(ids.sort()).toEqual(Array.from({ length: 9 }, (_, i) => `a${i}`));
  });
});

describe('what a maker takes from who asks', () => {
  it('the caller’s own id in a filter, and what a role may not see', async () => {
    const root = { op: 'eq', left: { field: 'person' }, right: { var: 'user.id' } };
    const mine = await pageOf(handlers.people, { filter: { v: 1, root } });
    expect(mine).toEqual({
      rows: [{ id: owner.staffId, values: { role: 'owner', person: owner.staffId } }],
      nextCursor: null,
      hidden: [],
    });
    const other = await colleague(staffApp(), 'tenants-only');
    const seen = await pageOf(handlers.people, {}, other);
    expect(seen.hidden).toEqual(['person']);
    for (const { values } of seen.rows) expect(Object.keys(values)).toEqual(['role']);
    // A second page over the platform's table, and every row of it: nothing names a customer.
    const [all] = await onPlatform('select count(*)::int as n from staff."user"');
    const sort = [{ column: 'role', dir: 'asc' }];
    let rows = 0;
    let cursor: string | null = null;
    do {
      const page: Page = await pageOf(handlers.people, {
        sort,
        limit: 1,
        ...(cursor && { cursor }),
      });
      rows += page.rows.length;
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect({ n: rows }).toEqual(all);
  });

  it('cannot write on the platform’s connection', async () => {
    expect((await ask(handlers.writing, {})).status).toBe(500);
    expect(await onPlatform(`select key from platform.plans where name = 'written'`)).toEqual([]);
  });

  it('no SQL: a text of the request put into `codeSql` is a fault, in both makers', async () => {
    const columns = { text: { sql: sql`d.hostname` } };
    const [from, id] = [sql`platform.tenant_domains d`, sql`d.tenant_id`];
    const where = (_: unknown, { tenantId }: { tenantId: string }) =>
      codeSql(`d.tenant_id = '${tenantId}'`);
    for (const view of [
      staffSqlView(customerList, { from, id, columns, where }),
      customerSqlView(customerList, like, { from, id, columns, where }),
    ]) {
      // As SQL it would be a right statement: nothing but `codeSql` says no.
      expect((await ask(impl.list.handler(view), { params: { tenantId: a } })).status).toBe(500);
    }
  });

  it('is asked by a member of the staff or not at all', async () => {
    const handler = staffListView(customerList, async () => [], {
      order: ({ id }) => [{ value: id, dir: 'asc' }],
    });
    const call = { input: { params: { tenantId: a } }, context: {} as AdminContext, errors: {} };
    await expect(handler(call)).rejects.toThrow('without a member of the staff');
  });
});

describe('a fault in the code of a view ends the start of the server', () => {
  it('a view of one customer without the param that names it', () => {
    const none = defineView({
      ...base,
      name: 'none',
      kind: 'rows',
      title: 'action',
      columns: customerLog.columns,
    });
    const maybe = defineView({
      ...base,
      name: 'maybe',
      kind: 'rows',
      title: 'action',
      columns: customerLog.columns,
      params: { tenantId: { field: f.nullable(f.text(), any), labelKey: any } },
    });
    const options = { from: sql`t`, id: sql`t.id`, columns: logColumns };
    for (const spec of [none, maybe]) {
      expect(() => customerSqlView(spec as never, like, options as never)).toThrow(
        /needs the param tenantId/,
      );
    }
  });

  it('a name in can that is no operation of the staff', () => {
    expect(() =>
      staffListView(customerList, async () => [], {
        order: ({ id }) => [{ value: id, dir: 'asc' }],
        // An operation of the tenant's API would be none either.
        can: { 'members.remove': () => true },
      }),
    ).toThrow('"members.remove" in can is no operation of demo');
  });
});
