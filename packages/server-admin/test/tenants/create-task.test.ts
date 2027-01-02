// `tenants.create` through its staff task `tenants.provision` (T12HS09a): the request makes the signup and
// a runner makes the workspace, in a database that only `erp_ops` reaches too. What is asked again, what
// dies halfway, and what never comes to an end: one workspace or none, and no signup that keeps a name.
//
// The two databases of `tasks.ts`: `main` is that of `eu`, `b`, in state B, that of `na`.
import { join } from 'node:path';
import { withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { provision } from '@erp/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { procedures } from '../../src/procedures/index.ts';
import { passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { queueTask } from '../../src/staff-tasks/store.ts';
import { lines, makeTasks, type Tasks, WORLD_MS } from '../staff-tasks/tasks.ts';

/** Whether the next first version of a configuration fails, as when its process dies right before. */
const versions = vi.hoisted(() => ({ fails: false }));
vi.mock('@erp/config/server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/config/server')>();
  return {
    ...real,
    commitVersion: async (...args: Parameters<typeof real.commitVersion>) => {
      if (versions.fails) {
        versions.fails = false;
        throw new Error('killed');
      }
      return real.commitVersion(...args);
    },
  };
});

const CASE_MS = 60_000;
const KIND = 'tenants.provision';
let t: Tasks;
let owner = '';
let call: ReturnType<Tasks['app']>;
const unique = (prefix: string): string => `${prefix}${newId().replaceAll('-', '').slice(-12)}`;

beforeAll(async () => {
  t = await makeTasks('B');
  // `b` is the one database of North America.
  await t.sql(`delete from platform.databases where id = 'b'`);
  await t.sql(
    `insert into platform.databases (id, region, kind, host, state) values ('b', 'na', 'shared', 'local', 'active')`,
  );
  await t.sql(`update platform.regions set open = true where id = 'na'`);
  await t.sql(
    `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
  );
  t.world.prepare();
  await withConn('admin', 'platform', (conn) =>
    seedTemplate(
      conn,
      { userId: null, staffId: null, requestId: 'create-task-tests' },
      join(templatesDir, 'crm'),
    ),
  );
  owner = await t.staff();
  call = t.app({ router: procedures });
}, WORLD_MS);

beforeEach(async () => {
  lines();
  await t.clear();
  versions.fails = false;
  for (const name of [
    ...['APP_REGION', 'HOSTING_API_TOKEN'],
    ...['HOSTING_PROJECT_ID', 'HOSTING_PROJECT_ID_NA'],
  ]) {
    vi.stubEnv(name, undefined);
  }
  startPassesBy(passHere);
  await t.sql(`update platform.databases set accepts_new = true where id = 'b'`);
  t.be(true);
});

afterAll(async () => {
  startPassesBy(passHere);
  await t?.drop();
}, WORLD_MS);

interface Asked extends Record<string, unknown> {
  name: string;
  subdomain: string;
  ownerEmail: string;
  planKey: string;
  region?: string;
}
const wish = (region?: string): Asked => {
  const subdomain = unique('c');
  return {
    ...{ name: `Company ${subdomain}`, subdomain, ownerEmail: `${subdomain}@example.test` },
    planKey: 'standard',
    ...(region ? { region } : {}),
  };
};
const create = (asked: Asked, headers: Record<string, string> = {}) =>
  call(owner, 'tenants.create', asked as never, headers);
const signups = (subdomain: string) =>
  t.sql(
    `select id::text as id, status, region, tenant_id::text as "tenantId" from platform.signups
      where subdomain = $1`,
    [subdomain],
  );
const tenantsOf = (subdomain: string) =>
  t.sql(
    `select id::text as id, region, database_id as database from platform.tenants where subdomain = $1`,
    [subdomain],
  );
const users = (email: string) => t.sql('select id from auth."user" where email = $1', [email]);
const members = (tenantId: string) =>
  t.sql(`select role from auth.member where organization_id = $1::uuid`, [tenantId]);
const actions = async (tenantId: string, database: 'main' | 'b') =>
  (await t.log(tenantId, database)).map((r) => String(r.action));
const errorOf = async (id: string) => (await t.row(id))?.error;
const conflict = (reason: string) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason } },
});

/** A request whose task nobody runs yet: the task, its signup, and the answer the request will get. */
async function waiting(asked: Asked) {
  startPassesBy(() => {});
  const before = new Set(await t.taskIds());
  const answer = create(asked);
  const task = await vi.waitFor(async () => {
    const made = (await t.taskIds()).find((id) => !before.has(id));
    if (made === undefined) throw new Error('no task yet');
    return made;
  }, 7_000);
  const [signup] = await signups(asked.subdomain);
  return { task, signupId: String(signup?.id), answer };
}
/** The process of the runner died: the task runs, and its lease is over. */
const died = (task: string) =>
  t.sql(
    `update platform.staff_tenant_tasks
        set state = 'running', started_at = now(), lease_owner = gen_random_uuid(),
            lease_until = now() - interval '1 second'
      where id = $1::uuid`,
    [task],
  );

describe('the workspace', () => {
  it(
    'of a region whose database only erp_ops reaches is made there, and nothing stays of the request',
    async () => {
      const asked = wish('na');
      const made = await create(asked);
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      const tenantId = String(made.data.id);
      expect(made.data).toEqual({
        ...{ id: tenantId, name: asked.name, subdomain: asked.subdomain },
        ...{ status: 'active', planKey: 'standard' },
      });
      expect(await tenantsOf(asked.subdomain)).toEqual([
        { id: tenantId, region: 'na', database: 'b' },
      ]);
      expect(await signups(asked.subdomain)).toMatchObject([{ status: 'provisioned', tenantId }]);
      expect(await members(tenantId)).toHaveLength(1);
      // The staff API made it, and no staff member touched a tenant's data: only what provisioning writes.
      const log = await actions(tenantId, 'b');
      expect(log).toEqual(expect.arrayContaining(['organization.create', 'config.provision']));
      expect(log.filter((action) => action.startsWith('staff_access.'))).toEqual([]);
      // `erp_admin` has no rights in `b`.
      const reached = await t.world.owner(
        'b',
        `select has_table_privilege('erp_admin', 'tenant.audit_log', 'select') as admin,
                has_table_privilege('erp_ops', 'tenant.audit_log', 'select') as ops`,
      );
      expect(reached).toEqual([{ admin: false, ops: true }]);
      // A worker elsewhere could have taken it: nobody else runs here.
      const [task = ''] = await t.taskIds();
      expect(await t.audits(`task:${task}`)).toMatchObject([
        { action: 'staff_task.queued', detail: { kind: KIND, tenantId: null } },
        { action: 'staff_task.ended', detail: { state: 'done' } },
      ]);
    },
    CASE_MS,
  );

  it(
    'of an answer that got lost is the same when the call is repeated, and no other call gets it',
    async () => {
      const asked = wish();
      const first = await create(asked);
      expect(first.status, JSON.stringify(first.data)).toBe(200);
      const [task = ''] = await t.taskIds();
      const header = { 'x-staff-task': task };
      expect(await create(asked, header)).toMatchObject({ status: 200, data: first.data });
      // Written otherwise, it is the same wish.
      const spoken = { ...asked, subdomain: ` ${asked.subdomain.toUpperCase()} `, region: 'EU' };
      expect(await create(spoken, header)).toMatchObject({ status: 200, data: first.data });
      for (const other of [
        { region: 'na' },
        { name: 'Another' },
        { ownerEmail: 'x@example.test' },
      ]) {
        expect(await create({ ...asked, ...other }, header)).toMatchObject({ status: 404 });
      }
      expect(await t.taskIds()).toEqual([task]);
      expect(await tenantsOf(asked.subdomain)).toHaveLength(1);
      // Without the header it is a new wish, and the name is gone.
      expect(await create(asked)).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: 'subdomain', code: 'subdomain_taken' }] } },
      });
    },
    CASE_MS,
  );

  it(
    'whose maker dies halfway is taken up again: one workspace, one owner',
    async () => {
      const asked = wish('na');
      const { task, signupId, answer } = await waiting(asked);
      versions.fails = true;
      await expect(withTickReach(() => provision(signupId))).rejects.toThrow('killed');
      const [half] = await tenantsOf(asked.subdomain);
      expect(half).toMatchObject({ database: 'b' });
      expect(await actions(String(half?.id), 'b')).not.toContain('config.provision');
      await died(task);
      expect((await t.pass()).tasks).toEqual({ done: 1 });
      const made = await answer;
      expect(made, JSON.stringify(made.data)).toMatchObject({
        status: 200,
        data: { id: half?.id },
      });
      expect(await tenantsOf(asked.subdomain)).toHaveLength(1);
      expect(await members(String(half?.id))).toEqual([{ role: 'owner' }]);
      const log = await actions(String(half?.id), 'b');
      for (const once of ['organization.create', 'config.provision']) {
        expect(log.filter((action) => action === once)).toHaveLength(1);
      }
    },
    CASE_MS,
  );
});

describe('the row of the task', () => {
  it(
    'compares the whole wish, region too, and keeps the id of the signup alone',
    async () => {
      const asked = wish();
      const hashes: unknown[] = [];
      for (const region of ['eu', 'na']) {
        const { task, signupId, answer } = await waiting({ ...asked, region });
        const [row] = await t.sql(
          `select input_hash, input::text as input, r::text as text
             from platform.staff_tenant_tasks r where id = $1::uuid`,
          [task],
        );
        expect(row?.input).toBe(JSON.stringify({ signupId }));
        for (const word of [asked.subdomain, asked.name]) expect(row?.text).not.toContain(word);
        hashes.push(row?.input_hash);
        await t.age(task, 11);
        await t.pass();
        expect(await answer).toMatchObject(conflict('task_expired'));
      }
      expect(new Set(hashes).size).toBe(2);
    },
    CASE_MS,
  );
});

describe('without a workspace the name is free again', () => {
  const again = async (asked: Asked) => {
    startPassesBy(passHere);
    const made = await create(asked);
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    expect(await signups(asked.subdomain)).toHaveLength(1);
  };

  it(
    'a task nobody ran in its time: the next request for the name ends it, though no pass came',
    async () => {
      const asked = wish();
      const { task, answer } = await waiting(asked);
      // While it may still be run the name is taken.
      expect(await create(asked)).toMatchObject({ status: 422 });
      await t.age(task, 11);
      await again(asked);
      expect(await answer).toMatchObject(conflict('task_expired'));
      expect(await t.row(task)).toMatchObject({ state: 'expired', input: null });
    },
    CASE_MS,
  );

  it(
    'a runner that died for good before there was a tenant',
    async () => {
      const asked = wish();
      const { task, answer } = await waiting(asked);
      await died(task);
      await t.age(task, 11);
      expect((await t.pass()).tasks).toEqual({ interrupted: 1 });
      expect(await signups(asked.subdomain)).toEqual([]);
      expect(await answer).toMatchObject(conflict('task_interrupted'));
      await again(asked);
    },
    CASE_MS,
  );

  it(
    'the last database of the region closed in between, and the request has gone',
    async () => {
      const asked = wish('na');
      const { task, answer } = await waiting(asked);
      await t.sql(`update platform.databases set accepts_new = false where id = 'b'`);
      expect((await t.pass()).tasks).toEqual({ failed: 1 });
      expect(await errorOf(task)).toEqual({ type: 'internal' });
      expect(await signups(asked.subdomain)).toEqual([]);
      expect(await tenantsOf(asked.subdomain)).toEqual([]);
      expect(await answer).toMatchObject({ status: 500 });
      await again({ ...asked, region: 'eu' });
    },
    CASE_MS,
  );

  it(
    'a runner that may not use the hosting project of the region ends it before there is a tenant',
    async () => {
      const asked = wish('na');
      const { task, answer } = await waiting(asked);
      // The request was a host that may; the worker that takes the task has the token and no project.
      vi.stubEnv('HOSTING_API_TOKEN', 'a-token');
      expect((await t.pass()).tasks).toEqual({ failed: 1 });
      expect(await errorOf(task)).toEqual({ type: 'internal' });
      expect(await tenantsOf(asked.subdomain)).toEqual([]);
      expect(await signups(asked.subdomain)).toEqual([]);
      expect(await answer).toMatchObject({ status: 500 });
      // A workspace of `eu` needs no project, and here it may be made.
      await again({ ...asked, region: 'eu' });
      vi.stubEnv('HOSTING_API_TOKEN', undefined);
      await again(wish('na'));
    },
    CASE_MS,
  );

  it(
    'the staff member was sent away while it waited',
    async () => {
      const asked = wish();
      const { task, answer } = await waiting(asked);
      await t.sql('update staff."user" set banned = true where id = $1::uuid', [owner]);
      try {
        expect((await t.pass()).tasks).toEqual({ failed: 1 });
      } finally {
        await t.sql('update staff."user" set banned = false where id = $1::uuid', [owner]);
      }
      expect(await errorOf(task)).toMatchObject({ code: 'FORBIDDEN' });
      expect(await signups(asked.subdomain)).toEqual([]);
      expect((await answer).status).toBe(403);
      await again(asked);
    },
    CASE_MS,
  );

  it(
    'no host reaches the database: refused before a user or a signup is made',
    async () => {
      const asked = wish('na');
      t.be(false);
      expect(await create(asked)).toMatchObject(conflict('background_off'));
      expect(await t.taskIds()).toEqual([]);
      expect(await signups(asked.subdomain)).toEqual([]);
      expect(await users(asked.ownerEmail)).toEqual([]);
      // `main` is reached: a workspace of its region is made.
      await again({ ...asked, region: 'eu' });
    },
    CASE_MS,
  );
});

describe('a signup the request did not make', () => {
  const plantSignup = async (status: string, tenantId: string | null = null) => {
    const signupId = newId();
    const subdomain = unique('s');
    await t.sql(
      `insert into platform.signups (id, email, company_name, subdomain, plan_key, seats, status, tenant_id)
       values ($1::uuid, $2, 'Customer', $2, 'standard', 1, $3, $4::uuid)`,
      [signupId, subdomain, status, tenantId],
    );
    return { signupId, subdomain };
  };
  const queued = (signupId: string) =>
    queueTask(
      { kind: KIND, tenantId: null, staffId: owner, input: JSON.stringify({ signupId }) },
      `req-${newId()}`,
    );

  it('that a customer only started is refused, and stays as it is', async () => {
    for (const status of ['started', 'trial']) {
      const { signupId, subdomain } = await plantSignup(status);
      const task = await queued(signupId);
      expect((await t.pass()).tasks).toEqual({ failed: 1 });
      expect(await errorOf(task)).toMatchObject({ code: 'NOT_FOUND' });
      expect(await signups(subdomain)).toMatchObject([{ status, tenantId: null }]);
    }
  });

  it('that names the workspace of somebody else is not found, and that one stays as it was', async () => {
    const other = await t.tenant('b');
    t.be(true);
    const before = await t.log(other, 'b');
    const { signupId } = await plantSignup('provisioned', other);
    const task = await queued(signupId);
    expect((await t.pass()).tasks).toEqual({ failed: 1 });
    expect(await errorOf(task)).toMatchObject({ code: 'NOT_FOUND' });
    expect(await t.log(other, 'b')).toEqual(before);
    expect(await members(other)).toEqual([]);
  });

  it('that a customer paid for is never taken away: no row without its audit row, and no paid page', async () => {
    const forged = await plantSignup('paid');
    const paid = await plantSignup('paid');
    await t.sql('insert into platform.signup_checkouts (signup_id, version) values ($1::uuid, 1)', [
      paid.signupId,
    ]);
    const tasks = [await queued(forged.signupId), await queued(paid.signupId)];
    await t.sql(
      `update platform.staff_tenant_tasks set audit_id = gen_random_uuid() where id = $1::uuid`,
      [tasks[0]],
    );
    for (const task of tasks) await t.age(String(task), 11);
    expect((await t.pass()).tasks).toEqual({ expired: 2 });
    for (const { subdomain } of [forged, paid]) {
      expect(await signups(subdomain)).toMatchObject([{ status: 'paid' }]);
    }
  });
});
