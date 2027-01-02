// What the login of the staff API can do to the rows of the staff tasks past the API (T12HS07a): it can
// insert one and move one on, but not change who asked for what; and a row that its append-only audit
// row does not prove is refused before anything of a tenant is opened.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { staffAudit } from '../../src/audit.ts';
import { inputHash, taskTarget } from '../../src/staff-tasks/store.ts';
import { act, runs } from './fixtures/kinds.ts';
import { lines, makeTasks, type Tasks, type Told, WORLD_MS } from './tasks.ts';

let t: Tasks;
let owner = '';
let other = '';
let tenantId = '';
let foreign = '';

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  other = await t.staff('support');
  tenantId = await t.tenant();
  foreign = await t.tenant();
}, WORLD_MS);
beforeEach(async () => {
  lines();
  await t.clear();
  t.be(true);
});
afterAll(async () => {
  await t?.drop();
}, WORLD_MS);

const codeOf = async (statement: string, params: unknown[] = []): Promise<string> => {
  try {
    await authDb('admin').query(statement, params);
    return 'allowed';
  } catch (error) {
    return String((error as { code?: string }).code);
  }
};

describe('as erp_admin', () => {
  it('who asked for what cannot be changed, and no row deleted', async () => {
    const id = await t.queue('write', owner, { tenantId });
    for (const set of [
      `staff_id = '${other}'`,
      `kind = 'test.read'`,
      `tenant_id = '${foreign}'`,
      `input = '{}'`,
      `input_hash = 'x'`,
      `request_id = 'x'`,
      `audit_id = '${newId()}'`,
      `created_at = now()`,
      `id = '${newId()}'`,
    ]) {
      const statement = `update platform.staff_tenant_tasks set ${set} where id = $1::uuid`;
      expect(await codeOf(statement, [id]), set).toBe('42501');
    }
    expect(await codeOf('delete from platform.staff_tenant_tasks')).toBe('42501');
    expect(await codeOf('truncate platform.staff_tenant_tasks')).toBe('42501');
    expect(await codeOf(`update platform.staff_audit set staff_id = null`)).toBe('42501');
  });

  it('no other login holds anything on the table or its clean-up', async () => {
    const rows = await t.sql(
      `select r.rolname from pg_roles r
        where r.rolname like 'erp\\_%' and r.rolname not in ('erp_admin', 'erp_migrator')
          and not r.rolsuper
          and (has_any_column_privilege(r.rolname, 'platform.staff_tenant_tasks',
                                        'SELECT, INSERT, UPDATE, REFERENCES')
               or has_table_privilege(r.rolname, 'platform.staff_tenant_tasks', 'DELETE, TRUNCATE')
               or has_function_privilege(r.rolname, 'platform_api.staff_tasks_clean()', 'EXECUTE'))`,
    );
    expect(rows).toEqual([]);
  });

  it('a task that ended cannot be run again: its input is gone', async () => {
    const id = await t.queue('write', owner, { tenantId });
    await t.pass();
    expect(runs).toHaveLength(1);
    const back = `update platform.staff_tenant_tasks set state = 'queued', finished_at = null
                   where id = $1::uuid`;
    expect(await codeOf(back, [id])).toBe('allowed');
    expect((await t.pass()).tasks).toEqual({ failed: 1 });
    expect(runs).toHaveLength(1);
  });
});

/** A task and its audit row, written as `erp_admin`; `audited` changes what the audit row says. */
async function plant(
  audited: Partial<
    Record<'staffId' | 'kind' | 'tenantId' | 'input' | 'target' | 'action', string>
  > | null,
  task: { tenantId?: string; input?: string } = {},
): Promise<string> {
  const id = newId();
  const auditId = newId();
  const requestId = `req-${id}`;
  const about = task.tenantId ?? tenantId;
  const input = task.input ?? JSON.stringify({ tenantId: about });
  await authDb('admin').query(
    `insert into platform.staff_tenant_tasks
       (id, kind, tenant_id, staff_id, request_id, audit_id, input, input_hash)
     values ($1::uuid, 'test.write', $2::uuid, $3::uuid, $4, $5::uuid, $6::text::json, $7)`,
    [id, about, owner, requestId, auditId, input, inputHash(audited?.input ?? input)],
  );
  if (audited) {
    await staffAudit({
      id: auditId,
      staffId: audited.staffId ?? owner,
      procedure: audited.action ?? 'staff_task.queued',
      target: audited.target ?? taskTarget(id),
      input: null,
      requestId,
      detail: {
        kind: audited.kind ?? 'test.write',
        tenantId: audited.tenantId ?? about,
        inputHash: inputHash(audited.input ?? input),
      },
    });
  }
  return id;
}

describe('a planted task', () => {
  const nothingOpened = async (id: string, code: string) => {
    expect(await t.row(id)).toMatchObject({
      state: 'failed',
      input: null,
      error: { type: 'contract', code },
    });
    expect(runs).toEqual([]);
    for (const tenant of [tenantId, foreign]) {
      expect(await t.log(tenant)).toEqual(before.get(tenant));
    }
  };
  const before = new Map<string, unknown[]>();
  beforeEach(async () => {
    for (const tenant of [tenantId, foreign]) before.set(tenant, await t.log(tenant));
  });

  it('with a true audit row runs: the plant itself is right', async () => {
    const id = await plant({});
    expect((await t.pass()).tasks).toEqual({ done: 1 });
    expect(await t.row(id)).toMatchObject({ state: 'done' });
  });

  it.each([
    ['none', null],
    ['of another staff member', { staffId: newId() }],
    ['of another kind', { kind: 'test.read' }],
    ['of another tenant', { tenantId: newId() }],
    ['of another input', { input: '{"tenantId":"x"}' }],
    ['of another task', { target: 'task:x' }],
    ['of another action', { action: 'tenants.close' }],
  ] as const)('with an audit row %s is refused and reported', async (_, audited) => {
    const id = await plant(audited);
    const told: Told[] = [];
    expect((await t.pass({}, told)).tasks).toEqual({ failed: 1 });
    await nothingOpened(id, 'FORBIDDEN');
    expect(told.map((r) => String(r.error))).toEqual([
      'Error: staff task: test.write without its audit row, refused',
    ]);
    // The staff member it names has not asked: the row of its end names nobody.
    expect((await t.audits(`task:${id}`)).at(-1)).toMatchObject({
      action: 'staff_task.ended',
      staff: null,
    });
  });

  it('whose input is of another tenant is refused, also with a true audit row', async () => {
    const id = await plant({}, { input: JSON.stringify({ tenantId: foreign }) });
    expect((await t.pass()).tasks).toEqual({ failed: 1 });
    await nothingOpened(id, 'NOT_FOUND');
    // And so is one whose object is gone.
    act.tenantOf = () => null;
    const gone = await plant({});
    await t.pass();
    await nothingOpened(gone, 'NOT_FOUND');
  });
});
