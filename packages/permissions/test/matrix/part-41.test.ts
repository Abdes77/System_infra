// The permission matrix of part 41, advertising (Q41.1265, Q41.1284 point 8): the rows are written
// from the spec and not from the contract. Each track adds the rows of its own procedures.
//
// TADM: `advertising.details.get` wants the grant `config.edit.workflows`; `advertising.details.set`
// wants it too, and a place among the admins of the workspace. Neither has an API key, and with the
// feature `advertising.managed` off both answer like an unknown path. A refusal writes nothing.
import type { ConfigObject } from '@erp/config';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contract, contractToJson } from '../../../api-contract/src/index.ts';
import { putAdsTask } from '../../../server/src/advertising/managed/tasks.ts';
import { testApp } from '../../../server/src/testing.ts';
import { managedCase } from '../../../server/test/advertising/managed/attacks/cases.ts';
import { keyFor, v1 } from '../../../server/test/api-keys/support.ts';
import { overrideFeatures } from '../../../server/test/permissions/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  ROLE_IDS,
  type Workspace,
} from '../../../server/test/procedures/support.ts';

/**
 * `grant only`: the grant and no place among the admins, by itself or with `customize`.
 * `admin without the grant`: a place among them (`manageMembers`) and nothing else.
 */
const CALLERS = [
  'no grant',
  'grant only',
  'customize only',
  'admin without the grant',
  'admin',
  'other tenant',
] as const;
type Caller = (typeof CALLERS)[number];
interface Row {
  path: string;
  input?: unknown;
  /** The status for each caller; 200 is an answer. */
  want: Record<Caller, number>;
}
const HIJACK = { values: { legal_name: 'Hijack' } };
const ROWS: Row[] = [
  {
    path: 'advertising.details.get',
    want: {
      'no grant': 403,
      'grant only': 200,
      'customize only': 200,
      'admin without the grant': 403,
      admin: 200,
      'other tenant': 401,
    },
  },
  {
    path: 'advertising.details.set',
    input: HIJACK,
    want: {
      'no grant': 403,
      'grant only': 403,
      'customize only': 403,
      'admin without the grant': 403,
      admin: 200,
      'other tenant': 401,
    },
  },
];

const role = (n: number, key: string, grants: Record<string, true>): ConfigObject =>
  ({
    id: `0190f300-0000-7000-8000-00000004100${n}`,
    kind: 'role',
    key: `x_${key}`,
    rev: 1,
    body: { name: { en: key }, grants, rules: {} },
  }) as ConfigObject;
const WORKFLOWS = role(1, 'k2_workflows', { 'config.edit.workflows': true });
const CUSTOMIZE = role(2, 'k2_customize', { customize: true });
const MEMBERS = role(3, 'k2_members', { manageMembers: true });

const system = { userId: null, staffId: null, requestId: 'k2-part-41' };
const app = testApp();
let on: Workspace;
let other: Workspace;
/** The feature is off. */
let off: Workspace;

beforeAll(async () => {
  [on, other, off] = await Promise.all([
    crmWorkspace('standard', [WORKFLOWS, CUSTOMIZE, MEMBERS]),
    crmWorkspace(),
    crmWorkspace(),
  ]);
  for (const { tenantId } of [on, other]) {
    await overrideFeatures(tenantId, { 'advertising.managed': true, 'api.keys': true });
  }
  await overrideFeatures(off.tenantId, { 'advertising.managed': false, 'api.keys': true });
  await setUserRoles(on.db, system, on.members.limited.userId, [WORKFLOWS.id]);
  await setUserRoles(on.db, system, on.members.sales.userId, [CUSTOMIZE.id]);
  await setUserRoles(on.db, system, on.mover.userId, [MEMBERS.id]);
}, 180_000);
// The sweep of the test tenants does not reach the platform's tasks.
afterAll(async () => {
  const made = [on, other, off].map(({ tenantId }) => tenantId);
  await withConn('admin', 'platform', (c) =>
    c.query('delete from platform.ads_tasks where tenant_id = any($1::uuid[])', [made]),
  );
});

const memberOf = (caller: Caller): Member =>
  ({
    'no grant': on.members.viewer,
    'grant only': on.members.limited,
    'customize only': on.members.sales,
    'admin without the grant': on.mover,
    admin: on.members.admin,
    'other tenant': other.members.admin,
  })[caller];
const call = (at: Workspace, member: Member | null, path: string, input?: unknown) =>
  answer<Record<string, unknown>>(app.as(member?.session ?? null, at.host).call(path, input));

/** All that these procedures can write for a tenant. */
async function written(at: Workspace): Promise<unknown> {
  const rows = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [at.tenantId]);
    const found = await c.query(
      `select (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from tenant.ads_advertisers a) as data,
              (select count(*)::int from tenant.audit_log where action like 'advertising.%') as audit,
              (select count(*)::int from tenant.outbox where topic like 'advertising.%') as events`,
    );
    await c.query('commit');
    return found;
  });
  const tasks = await withConn('admin', 'platform', (c) =>
    c.query('select code, state, count from platform.ads_tasks where tenant_id = $1::uuid', [
      at.tenantId,
    ]),
  );
  return { rows, tasks };
}
const NOTHING = { rows: [{ data: [], audit: 0, events: 0 }], tasks: [] };

it('part 41 K2: every procedure of advertising.details has its rows', () => {
  const paths = contractToJson(contract).procedures.map(({ path }) => path);
  expect(ROWS.map(({ path }) => path).sort()).toEqual(
    paths.filter((path) => path.startsWith('advertising.details.')).sort(),
  );
});

// First, while nothing has been written; the admin's own `set` comes last.
describe('part 41 K2: attacks', () => {
  it(managedCase('M8-1').title, async () => {
    managedCase('M8-1');
    const callers = ['grant only', 'no grant', 'admin without the grant', 'other tenant'] as const;
    for (const caller of callers) {
      for (const { path, input, want } of ROWS) {
        const res = await call(on, memberOf(caller), path, input);
        expect(res.status, `${caller} ${path}`).toBe(want[caller]);
        if (want[caller] === 403) expect(res.data.code).toBe('FORBIDDEN');
        if (want[caller] !== 200) expect(JSON.stringify(res.data)).not.toContain('members');
      }
    }
    expect([await written(on), await written(other)]).toEqual([NOTHING, NOTHING]);
  });

  it(managedCase('M8-3').title, async () => {
    managedCase('M8-3');
    const { key } = await keyFor(on, ROLE_IDS.admin, { createdBy: on.members.admin.userId });
    // The key is a good one.
    const good = await v1(app, on.host, key, 'publicApi/self');
    expect(good.status, JSON.stringify(good.body)).toBe(200);
    for (const { path, input } of ROWS) {
      const res = await v1(app, on.host, key, path.replaceAll('.', '/'), input);
      const unknown = await v1(app, on.host, key, 'advertising/nothing', input);
      expect([res.status, unknown.status], path).toEqual([404, 404]);
      const rpc = await app.fetch(
        new Request(`https://${on.host}/api/rpc/${path.replaceAll('.', '/')}`, {
          method: 'POST',
          headers: {
            origin: `https://${on.host}`,
            'content-type': 'application/json',
            authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({ json: input }),
        }),
      );
      expect(rpc.status, path).toBeGreaterThanOrEqual(400);
      expect(await rpc.text(), path).not.toContain('members');
      const { admin } = off.members;
      const nowhere = await call(off, admin, 'advertising.nothing', input);
      const switchedOff = await call(off, admin, path, input);
      expect(switchedOff.status, path).toBe(404);
      expect(switchedOff.data.code, path).toBe('NOT_FOUND');
      expect(nowhere.status).toBe(404);
    }
    expect([await written(on), await written(off)]).toEqual([NOTHING, NOTHING]);
  });
});

describe('part 41 K2: who may call', () => {
  const cases = ROWS.flatMap((row) => CALLERS.map((caller) => ({ ...row, caller })));
  it.each(cases)('$path, $caller', async ({ path, input, want, caller }) => {
    const before = await written(on);
    const res = await call(on, memberOf(caller), path, input);
    expect(res.status, JSON.stringify(res.data)).toBe(want[caller]);
    if (want[caller] !== 200) expect(await written(on)).toEqual(before);
  });

  it('nobody signed in gets an answer', async () => {
    for (const { path, input } of ROWS)
      expect((await call(on, null, path, input)).status).toBe(401);
  });

  it('whoever may not change is told who may, by name alone, and sees the same needs', async () => {
    const name = (member: Member, to: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query('update auth."user" set name = $1 where id = $2::uuid', [to, member.userId]),
      );
    await name(on.members.admin, 'Ada Admin');
    await setUserRoles(on.db, system, on.mover.userId, [ROLE_IDS.viewer]);
    await putAdsTask({
      tenantId: on.tenantId,
      platform: 'google',
      code: 'verification',
      params: null,
      now: '2027-03-01T10:00:00.000Z',
    });
    const as = async (caller: Caller) =>
      (await call(on, memberOf(caller), 'advertising.details.get')).data;
    const admin = await as('admin');
    expect(admin).toMatchObject({ mayChange: true, admins: [] });
    const { admins, ...rest } = await as('grant only');
    expect(admins).toEqual(['Ada Admin']);
    expect(rest).toMatchObject({ needs: admin.needs, members: admin.members, mayChange: false });
    expect(admin.needs).toHaveLength(1);
    // A second admin is named as well, and is told that they may.
    await setUserRoles(on.db, system, on.mover.userId, [ROLE_IDS.admin]);
    await name(on.mover, 'Bo Boss');
    expect((await as('grant only')).admins).toEqual(['Ada Admin', 'Bo Boss']);
    // With roles read anew: a process keeps those a member had for 30 seconds (role-cache.test.ts).
    const second = await testApp({ roles: createRoleCache() })
      .as(on.mover.session, on.host)
      .call('advertising.details.set', { values: {} });
    expect(second.status).toBe(200);
    // One without a name: the email address stays with whoever holds `manageMembers`.
    await name(on.mover, ' ');
    const named = await as('grant only');
    expect(named.admins).toEqual(['Ada Admin', '']);
    expect(JSON.stringify(named)).not.toContain('@');
  });
});
