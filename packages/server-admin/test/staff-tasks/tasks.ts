// What the tests of the staff tasks share (T12HS07a): the two scratch databases of
// `packages/db/test/ops-role/world.ts` (`main` with the platform, always in state A; `b` in the state a
// case needs), the test kinds, staff members, a staff API whose two procedures ask for them, and what
// a case reads afterwards.
import { AUDIT_LOG_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { os } from '@orpc/server';
import { vi } from 'vitest';
import { forgetReach } from '../../../db/src/reach.ts';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { makeWorld, type World } from '../../../db/test/ops-role/world.ts';
import type { AdminDeps } from '../../src/app.ts';
import { forgetLooks } from '../../src/ops/look.ts';
import type { AdminContext } from '../../src/procedures/base.ts';
import { runStaffTask } from '../../src/staff-tasks/request.ts';
import {
  runStaffTasks,
  type StaffTasksOptions,
  type StaffTasksSummary,
} from '../../src/staff-tasks/runner.ts';
import { passesEnded } from '../../src/staff-tasks/start.ts';
import { queueTask } from '../../src/staff-tasks/store.ts';
import { ADMIN_TEST_HOST, adminTestApp, createStaffUser } from '../../src/testing.ts';
import { act, registerTestKinds, runs, type TestInput } from './fixtures/kinds.ts';

export { WORLD_MS } from '../../../db/test/ops-role/world.ts';

/** The procedures of the test's app: they pass the gate under a path of the contract. */
export const READ = 'overrides.get';
export const WRITE = 'tenants.close';
const asks = (kind: string) =>
  os.$context<AdminContext>().handler(({ input, context }) => {
    const { tenantId } = input as TestInput;
    return runStaffTask(context, kind, tenantId, input);
  });

const ROUTER = {
  overrides: { get: asks('test.read') },
  tenants: { close: asks('test.write') },
} as unknown as NonNullable<AdminDeps['router']>;

export interface Answer {
  status: number;
  data: Record<string, unknown> & { code?: string; data?: Record<string, unknown> };
  headers: Headers;
}
export interface Told {
  error: unknown;
  requestId: string;
}

export async function makeTasks(stateOfB: 'A' | 'B') {
  const world: World = await makeWorld(stateOfB);
  registerTestKinds();
  const sql = (text: string, params: unknown[] = []) => world.owner('main', text, params);
  const row = async (id: string) =>
    (
      await sql(
        `select state, input::text as input, result::text as result, error, lease_owner, audit_id::text,
                started_at, finished_at from platform.staff_tenant_tasks where id = $1::uuid`,
        [id],
      )
    )[0];
  const t = {
    world,
    sql,
    row,
    /** The process as a host of the staff side that begins; see `World.host`. */
    be(reaches: Parameters<World['host']>[0]): void {
      world.host(reaches);
      forgetLooks();
      resetRegistryCaches();
      for (const id of ['main', 'b']) forgetReach(id);
    },
    async tenant(database: 'main' | 'b' = 'b'): Promise<string> {
      world.prepare();
      return (await createTestTenant({ database })).tenantId;
    },
    async staff(roleKey = 'owner'): Promise<string> {
      world.host(true);
      return (await createStaffUser(roleKey)).staffId;
    },
    /** A task as a request makes it, without its pass. */
    queue: (kind: 'read' | 'write', staffId: string, input: TestInput, tenantId = input.tenantId) =>
      queueTask(
        { kind: `test.${kind}`, tenantId, staffId, input: JSON.stringify(input) },
        `req-${newId()}`,
      ),
    /** One pass; the failures it reported are in `told`. */
    async pass(
      options: Partial<StaffTasksOptions> = {},
      told: Told[] = [],
    ): Promise<StaffTasksSummary> {
      return runStaffTasks({
        budgetMs: 20_000,
        report: (error, { requestId }) => void told.push({ error, requestId }),
        ...options,
      });
    },
    /** Moves the times of a task into the past. */
    age: (id: string, minutes: number) =>
      sql(
        `update platform.staff_tenant_tasks
            set created_at = created_at - make_interval(mins => $2),
                lease_until = lease_until - make_interval(mins => $2),
                finished_at = finished_at - make_interval(mins => $2)
          where id = $1::uuid`,
        [id, minutes],
      ),
    /** The actions in the tenant's own log, the oldest first, with who and what they say. */
    async log(tenantId: string, database: 'main' | 'b' = 'b') {
      return world.owner(
        database,
        `select l.action, l.actor_staff_id::text as staff, l.detail from ${AUDIT_LOG_SOURCE} l
          where l.tenant_id = $1::uuid order by l.id`,
        [tenantId],
        tenantId,
      );
    },
    /** The rows of `platform.staff_audit` about a target. */
    audits: (target: string) =>
      sql(
        `select action, staff_id::text as staff, detail from platform.staff_audit
          where target = $1 order by at, id`,
        [target],
      ),
    async taskIds(): Promise<string[]> {
      const rows = await sql(
        'select id::text as id from platform.staff_tenant_tasks order by created_at, id',
      );
      return rows.map((r) => String(r.id));
    },
    /** A staff API; every request comes from `staffId`. */
    app(deps: Omit<AdminDeps, 'getStaffSession'> = {}) {
      const call = async (
        staffId: string,
        procedure: string,
        input: TestInput,
        headers: Record<string, string> = {},
      ): Promise<Answer> => {
        const app = adminTestApp({
          session: { staffId, roleKey: 'owner', secondFactor: true, signedInAt: new Date() },
          router: ROUTER,
          ...deps,
        });
        const res = await app.fetch(
          new Request(`https://${ADMIN_TEST_HOST}/api/rpc/${procedure.replaceAll('.', '/')}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...headers },
            body: JSON.stringify({ json: input }),
          }),
        );
        const { json } = (await res.json()) as { json: Answer['data'] };
        return { status: res.status, data: json, headers: res.headers };
      };
      return call;
    },
    /** Nothing of the case before: no task, no evidence, nothing in the kinds' place. */
    async clear(): Promise<void> {
      await passesEnded();
      runs.length = 0;
      for (const key of Object.keys(act)) delete act[key as keyof typeof act];
      await sql('delete from platform.staff_tenant_tasks');
      await sql('delete from platform.staff_reach_use');
      forgetLooks();
    },
    async drop(): Promise<void> {
      await passesEnded();
      vi.restoreAllMocks();
      await world.drop();
    },
  };
  return t;
}
export type Tasks = Awaited<ReturnType<typeof makeTasks>>;

/** A promise and what settles it. */
export function gate(): { open: () => void; passed: Promise<void> } {
  let open = () => {};
  const passed = new Promise<void>((done) => {
    open = done;
  });
  return { open, passed };
}

/** Catches every console line of the process; the text so far. */
export function lines(): () => string {
  const said: string[] = [];
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => {
      said.push(args.map(String).join(' '));
    });
  }
  return () => said.join('\n');
}
