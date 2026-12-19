// T12C end to end through the API (step T12CS13; design part 12, 2.6 to 2.11): a tenant admin
// publishes record types with a unit field and a reference, roles with a scope variable and a
// link rule, builds a unit tree and memberships, assigns roles (one member more than 20), and the
// members read and write through `records.*`, `me.get` and `config.resolved`, the way a browser
// would. Everything goes through `testApp` and the procedures; the only direct writes are the change
// of an account's owner, for which no procedure exists (records.md: the owner is the creator), and
// the admin's own role on the new types, which the delegation rule (T12DS05, design 2.13) lets
// nobody hand out who does not hold it already. For the same rule (T12DS06) the roles on the new
// types are published through the staff path (`tenantConfig.publish`), after the admin's own
// publish of them is refused.
// The attribute cache runs on a clock the test moves (`AppDeps.attributes`, T12CS07).
import { publish } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createAttributeCache, createRoleCache, setUserRoles } from '@erp/permissions/server';
import { recordTablesOf } from '@erp/records/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { publishCheck } from '../../src/procedures/builder.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Member, ROLE_IDS, type Workspace } from './support.ts';

interface Row {
  id: string;
  typeId: string;
  ownerId: string | null;
  version: number;
  values: Record<string, unknown>;
}
interface Failure {
  code: string;
}
interface Me {
  roles: { id: string }[];
  configVersion: number;
  permissionsVersion: number;
}
interface DraftView {
  baseVersion: number;
  rev: number;
}
interface Resolved {
  version: number;
  config: {
    recordTypes: { id: string; access: Record<string, Record<string, unknown>> }[];
  };
}

// The configuration the admin publishes. The tenant sits on the CRM template, so its own keys
// carry the tenant prefix `x_` (configuration.md §6.5); the CRM's own `deal` stays as it is.
const ACCOUNT = newId();
const ACCOUNT_NAME = newId();
const DEAL = newId();
const DEAL_NAME = newId();
const BRANCH = newId();
const ACCOUNT_REF = newId();
const ROLE_UNITS = newId();
const ROLE_OWN_ACCOUNTS = newId();
const ROLE_VIA = newId();
const ROLE_ACCOUNT_MAKER = newId();
const ROLE_ALL = newId();
/** Roles without rules, so one member holds more than 20 (design 2.11). */
const FILLERS = Array.from({ length: 20 }, () => newId());

const expr = (root: Record<string, unknown>) => ({ v: 1, root });
const inMyUnits = expr({
  op: 'in',
  left: { field: BRANCH },
  right: [{ var: 'user.orgUnitsBelow' }],
});
const ownRecords = expr({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });
const all = { read: { allow: true }, create: { allow: true }, update: { allow: true } };

const role = (id: string, key: string, name: string, rules: Record<string, unknown>) => ({
  id,
  kind: 'role',
  key,
  body: { name: { en: name }, grants: {}, rules },
});
const field = (id: string, key: string, body: Record<string, unknown>) => ({
  id,
  kind: 'field',
  key,
  body,
});
const recordType = (id: string, key: string, name: string, labelFieldId: string) => ({
  id,
  kind: 'record_type',
  key,
  body: { name: { en: name }, pluralName: { en: `${name}s` }, storage: 'json', labelFieldId },
});

const objects = [
  recordType(ACCOUNT, 'x_account', 'Account', ACCOUNT_NAME),
  field(ACCOUNT_NAME, 'x_name', { typeId: ACCOUNT, type: 'text', name: { en: 'Name' }, order: 10 }),
  recordType(DEAL, 'x_deal', 'Deal', DEAL_NAME),
  field(DEAL_NAME, 'x_name', { typeId: DEAL, type: 'text', name: { en: 'Name' }, order: 10 }),
  field(BRANCH, 'x_branch', {
    typeId: DEAL,
    type: 'orgUnit',
    name: { en: 'Branch' },
    order: 20,
    orgUnitDefault: 'creator',
  }),
  field(ACCOUNT_REF, 'x_account', {
    typeId: DEAL,
    type: 'reference',
    name: { en: 'Account' },
    order: 30,
    targetTypeId: ACCOUNT,
  }),
  role(ROLE_UNITS, 'x_my_units', 'My units and below', {
    [DEAL]: {
      read: { allow: true, when: inMyUnits },
      create: { allow: true, when: inMyUnits },
      update: { allow: true, when: inMyUnits },
    },
  }),
  role(ROLE_OWN_ACCOUNTS, 'x_own_accounts', 'Own accounts', {
    [ACCOUNT]: { read: { allow: true, when: ownRecords } },
  }),
  role(ROLE_VIA, 'x_deals_of_accounts', 'Deals of accounts I can see', {
    [DEAL]: { read: { allow: true, via: [{ field: ACCOUNT_REF }] } },
  }),
  role(ROLE_ACCOUNT_MAKER, 'x_account_maker', 'Account maker', {
    [ACCOUNT]: { create: { allow: true } },
  }),
  role(ROLE_ALL, 'x_everything', 'Everything', { [ACCOUNT]: all, [DEAL]: all }),
  ...FILLERS.map((id, i) => role(id, `x_filler_${i}`, `Filler ${i}`, {})),
];

let ws: Workspace;
/** The clock of the attribute cache; roles are read again on every request. */
let now = 1_000_000;
const attributes = createAttributeCache({ now: () => now });
const app = testApp({ attributes, roles: createRoleCache({ ttlMs: 0 }) });
const tag = unique('scope');

const send = <T>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
async function ok<T>(m: Member, path: string, input?: unknown): Promise<T> {
  const res = await send<T>(m, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}

const admin = () => ws.members.admin;
/** Manager of branch one. */
const north = () => ws.members.sales;
/** Manager of branch two. */
const south = () => ws.members.limited;
/** Manager of the region above both branches. */
const region = () => ws.members.viewer;
/** Holds the link role, own accounts and 21 more roles. */
const linked = () => ws.mover;

const units = { region: '', north: '', south: '' };

const createDeal = (m: Member, name: string, values: Record<string, unknown> = {}) =>
  ok<Row>(m, 'records.create', {
    typeId: DEAL,
    values: { [DEAL_NAME]: `${tag} ${name}`, ...values },
  });
const createAccount = (m: Member, name: string) =>
  ok<Row>(m, 'records.create', { typeId: ACCOUNT, values: { [ACCOUNT_NAME]: `${tag} ${name}` } });
/** The names (without the tag) of the rows of `typeId` the member lists, sorted. */
async function listed(m: Member, typeId = DEAL): Promise<string[]> {
  const nameField = typeId === DEAL ? DEAL_NAME : ACCOUNT_NAME;
  const { rows } = await ok<{ rows: Row[] }>(m, 'records.list', { typeId, limit: 200 });
  return rows
    .map((r) => String(r.values[nameField] ?? ''))
    .filter((n) => n.startsWith(`${tag} `))
    .map((n) => n.slice(tag.length + 1))
    .sort();
}

/** One statement as the table owner, inside the tenant (no procedure changes an owner). */
const inTenant = (sql: string, params: unknown[]) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows;
  });

beforeAll(async () => {
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { builder: true, 'org.units': true, 'access.rules': true });
}, 120_000);

describe('from a published configuration to a scoped list, through the API', () => {
  it('1. the admin publishes the types, the unit field, the reference and the roles', async () => {
    const { draft } = await ok<{ draft: DraftView }>(admin(), 'builder.draftGet');
    const applied = await ok<DraftView>(admin(), 'builder.draftApply', {
      expectedRev: draft.rev,
      ops: objects.map((object) => ({ op: 'add', object })),
    });
    const target = { baseVersion: applied.baseVersion, expectedRev: applied.rev };
    // The admin's template role reads none of the new types: publishing roles on them exceeds
    // their own rights (T12DS06, design 2.13) and is refused at each such role.
    const refused = await send<{ data?: { issues?: unknown } }>(admin(), 'builder.publish', target);
    expect([refused.status, refused.data.data?.issues]).toEqual([
      422,
      [ROLE_UNITS, ROLE_OWN_ACCOUNTS, ROLE_VIA, ROLE_ACCOUNT_MAKER, ROLE_ALL]
        .sort()
        .map((id) => ({ path: `objects.${id}`, code: 'exceeds_own_rights' })),
    ]);
    // The staff API publishes the same draft: staff are not checked (design 2.13).
    const staff = { userId: null, staffId: newId(), requestId: 'access-scopes-staff' };
    const published = await publish(ws.db, staff, target, publishCheck(staff, {}, ws.db));
    // The admin's own role reads no type of the tenant's own yet; the configuration has them.
    const resolved = await ok<Resolved>(admin(), 'config.resolved');
    expect(resolved.version).toBe(published.version);
    expect(resolved.config.recordTypes.map((t) => t.id)).not.toContain(DEAL);
  });

  it('2. the admin builds a unit tree, memberships and a group, and assigns roles', async () => {
    const save = (parentId: string | null, kind: string, label: string) =>
      ok<{ id: string; parentId: string | null }>(admin(), 'org.unitSave', {
        parentId,
        kind,
        name: { en: `${tag} ${label}` },
      });
    units.region = (await save(null, 'other', 'Region')).id;
    units.north = (await save(units.region, 'branch', 'North')).id;
    units.south = (await save(units.region, 'branch', 'South')).id;
    const { units: tree } = await ok<{ units: { id: string; parentId: string | null }[] }>(
      admin(),
      'org.unitsList',
    );
    expect(tree.filter((u) => u.parentId === units.region).map((u) => u.id)).toEqual(
      expect.arrayContaining([units.north, units.south]),
    );

    for (const [m, unitId] of [
      [north(), units.north],
      [south(), units.south],
      [region(), units.region],
    ] as const) {
      await ok(admin(), 'org.membershipSet', {
        userId: m.userId,
        units: [{ orgUnitId: unitId, isPrimary: true }],
      });
    }
    const managers = await ok<{ id: string }>(admin(), 'org.groupSave', {
      key: 'branch_managers',
      name: { en: 'Branch managers' },
    });
    await ok(admin(), 'org.groupMembersSet', {
      groupId: managers.id,
      userIds: [north().userId, south().userId],
    });
    expect(
      await ok<{ units: { orgUnitId: string }[]; groupIds: string[] }>(
        admin(),
        'org.membershipGet',
        { userId: north().userId },
      ),
    ).toMatchObject({ units: [{ orgUnitId: units.north }], groupIds: [managers.id] });

    const setRoles = (m: Member, roleIds: string[]) =>
      ok<{ roleIds: string[] }>(admin(), 'members.setRoles', { userId: m.userId, roleIds });
    // The admin's template role reads none of the new types: handing themselves a role on them
    // exceeds their own rights (T12DS05) and is refused; the workspace gives it to them instead.
    const wider = await send<{ data?: { issues?: unknown } }>(admin(), 'members.setRoles', {
      userId: admin().userId,
      roleIds: [ROLE_IDS.admin, ROLE_ALL],
    });
    expect([wider.status, wider.data.data?.issues]).toEqual([
      422,
      [{ path: `roleIds.${ROLE_ALL}`, code: 'exceeds_own_rights' }],
    ]);
    await setUserRoles(
      ws.db,
      { userId: null, staffId: null, requestId: 'access-scopes' },
      admin().userId,
      [ROLE_IDS.admin, ROLE_ALL],
    );
    for (const m of [north(), south(), region()]) await setRoles(m, [ROLE_UNITS]);
    const many = [ROLE_OWN_ACCOUNTS, ROLE_VIA, ROLE_ACCOUNT_MAKER, ...FILLERS];
    expect(many.length).toBeGreaterThan(20);
    expect((await setRoles(linked(), many)).roleIds).toEqual([...many].sort());
    const me = await ok<Me>(linked(), 'me.get');
    expect(me.roles.map((r) => r.id).sort()).toEqual([...many].sort());
    const { config } = await ok<Resolved>(admin(), 'config.resolved');
    expect(config.recordTypes.map((t) => t.id)).toEqual(expect.arrayContaining([ACCOUNT, DEAL]));
  });

  let northDeal: Row;
  let southDeal: Row;

  it('3. a branch sees and writes its own branch, the region both, nobody the sibling', async () => {
    northDeal = await createDeal(north(), 'north deal');
    expect(northDeal.values[BRANCH]).toBe(units.north);
    southDeal = await createDeal(south(), 'south deal');
    expect(southDeal.values[BRANCH]).toBe(units.south);
    // A deal of no branch (the admin has no unit) is in nobody's scope.
    expect((await createDeal(admin(), 'no branch')).values[BRANCH] ?? null).toBeNull();

    expect(await listed(north())).toEqual(['north deal']);
    expect(await listed(south())).toEqual(['south deal']);
    expect(await listed(region())).toEqual(['north deal', 'south deal']);
    // Totals and labels read through the same scope.
    const countsBy = async (m: Member) =>
      Object.fromEntries(
        (
          await ok<{ groups: { key: unknown; values: unknown[] }[] }>(m, 'records.totals', {
            typeId: DEAL,
            groupBy: { field: BRANCH },
            measures: [{ fn: 'count' }],
          })
        ).groups.map((g) => [String(g.key), g.values[0]]),
      );
    expect(await countsBy(north())).toEqual({ [units.north]: 1 });
    expect(await countsBy(region())).toEqual({ [units.north]: 1, [units.south]: 1 });
    const labels = await ok<Record<string, string>>(north(), 'records.labels', {
      typeId: DEAL,
      ids: [northDeal.id, southDeal.id],
    });
    expect(Object.keys(labels)).toEqual([northDeal.id]);

    // A sibling's deal is answered exactly as a deal that does not exist (permissions.md §3.2:
    // `get` gives null for both), so its existence does not leak.
    const sibling = await send(north(), 'records.get', { typeId: DEAL, id: southDeal.id });
    const missing = await send(north(), 'records.get', { typeId: DEAL, id: newId() });
    expect(sibling).toEqual({ status: 200, data: null });
    expect(sibling).toEqual(missing);
    expect(
      (await ok<Row>(region(), 'records.get', { typeId: DEAL, id: southDeal.id })).values[BRANCH],
    ).toBe(units.south);

    // Creating straight into the sibling branch, and moving a deal there, are refused.
    const into = await send<Failure>(north(), 'records.create', {
      typeId: DEAL,
      values: { [DEAL_NAME]: `${tag} smuggled`, [BRANCH]: units.south },
    });
    expect([into.status, into.data.code]).toEqual([403, 'FORBIDDEN']);
    const moved = await send<Failure>(north(), 'records.update', {
      typeId: DEAL,
      id: northDeal.id,
      expectedVersion: northDeal.version,
      values: { [BRANCH]: units.south },
    });
    expect([moved.status, moved.data.code]).toEqual([403, 'FORBIDDEN']);
    expect(await listed(south())).toEqual(['south deal']);
    // An update that stays in the branch passes.
    const renamed = await ok<Row>(north(), 'records.update', {
      typeId: DEAL,
      id: northDeal.id,
      expectedVersion: northDeal.version,
      values: { [DEAL_NAME]: `${tag} north deal` },
    });
    expect(renamed.values[BRANCH]).toBe(units.north);
    northDeal = renamed;
  });

  it('4. the link role shows exactly the deals of the accounts the member owns, from record data', async () => {
    const mine = await createAccount(linked(), 'mine one');
    const second = await createAccount(linked(), 'mine two');
    expect(mine.ownerId).toBe(linked().userId);
    const theirs = await createAccount(admin(), 'theirs');
    const viaMine = await createDeal(admin(), 'via mine', { [ACCOUNT_REF]: mine.id });
    await createDeal(admin(), 'via second', { [ACCOUNT_REF]: second.id });
    await createDeal(admin(), 'via theirs', { [ACCOUNT_REF]: theirs.id });

    expect(await listed(linked(), ACCOUNT)).toEqual(['mine one', 'mine two']);
    expect(await listed(linked())).toEqual(['via mine', 'via second']);
    expect(
      (await ok<Row>(linked(), 'records.get', { typeId: DEAL, id: viaMine.id })).values[
        ACCOUNT_REF
      ],
    ).toBe(mine.id);
    // The branch roles do not reach these deals, the link role does not reach the branch deals.
    expect(await listed(north())).toEqual(['north deal']);
    const branchDeal = await send(linked(), 'records.get', { typeId: DEAL, id: northDeal.id });
    expect(branchDeal).toEqual({ status: 200, data: null });

    // The account changes owner: its deals are gone for the member on the next request.
    // The record table of the tenant's own storage layout (design part-02 2.15).
    const { records } = await recordTablesOf(getTenantDb(ws.tenantId));
    await inTenant(`update ${records} set owner_id = $2::uuid where id = $1::uuid`, [
      mine.id,
      admin().userId,
    ]);
    expect(await listed(linked(), ACCOUNT)).toEqual(['mine two']);
    expect(await listed(linked())).toEqual(['via second']);
    expect(await send(linked(), 'records.get', { typeId: DEAL, id: viaMine.id })).toEqual({
      status: 200,
      data: null,
    });
    // The admin still sees every deal.
    expect(await listed(admin())).toEqual([
      'no branch',
      'north deal',
      'south deal',
      'via mine',
      'via second',
      'via theirs',
    ]);
  });

  it('5. a change of membership reaches records.list and permissionsVersion after 30 s', async () => {
    const before = await ok<Me>(north(), 'me.get');
    expect(await listed(north())).toEqual(['north deal']);
    await ok(admin(), 'org.membershipSet', {
      userId: north().userId,
      units: [{ orgUnitId: units.south, isPrimary: true }],
    });
    // Within the 30 s the cached attributes still answer.
    now += 29_999;
    expect(await listed(north())).toEqual(['north deal']);
    expect((await ok<Me>(north(), 'me.get')).permissionsVersion).toBe(before.permissionsVersion);
    now += 1;
    expect(await listed(north())).toEqual(['south deal']);
    const after = await ok<Me>(north(), 'me.get');
    expect(after.roles.map((r) => r.id)).toEqual(before.roles.map((r) => r.id));
    expect(after.configVersion).toBe(before.configVersion);
    expect(after.permissionsVersion).not.toBe(before.permissionsVersion);
    // A new deal now lands in the new primary unit.
    expect((await createDeal(north(), 'moved deal')).values[BRANCH]).toBe(units.south);
  });

  it('6. config.resolved says opaque for the scoped actions, and names no unit', async () => {
    const accessOf = async (m: Member, typeId: string) => {
      const resolved = await ok<Resolved>(m, 'config.resolved');
      const type = resolved.config.recordTypes.find((t) => t.id === typeId);
      if (!type) throw new Error(`the member does not see type ${typeId}`);
      return { access: type.access, text: JSON.stringify(resolved) };
    };
    const branch = await accessOf(south(), DEAL);
    for (const action of ['read', 'create', 'update'])
      expect(branch.access[action], action).toEqual({ allow: true, opaque: true });
    expect(branch.access.delete).toEqual({ allow: false });
    for (const id of Object.values(units)) expect(branch.text).not.toContain(id);

    const link = await accessOf(linked(), DEAL);
    expect(link.access.read).toEqual({ allow: true, opaque: true });
    expect(link.access.create).toEqual({ allow: false });
    // The own-accounts rule names no role variable but `user.id`: the browser may test it.
    const accounts = await accessOf(linked(), ACCOUNT);
    expect(accounts.access.read).toMatchObject({ allow: true });
    expect(accounts.access.create).toEqual({ allow: true });
  });
});
