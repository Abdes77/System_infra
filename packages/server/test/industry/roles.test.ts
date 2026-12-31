// The roles of an install: who gets the roles for admins, what the acting person may give, and who may
// install at all (Q48.807; docs/design/part-48.md D5).

import type { RawLayer } from '@erp/config';
import { setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type InstallBy, installLayers, systemAdminRoles } from '../../src/industry/index.ts';
import { setInstallSeam } from '../../src/industry/install.ts';
import { publishedStackOf } from '../../src/industry/roles.ts';
import {
  ALPHA_ADMIN,
  ALPHA_CALLER,
  ALPHA_CLERK,
  ALPHA_UNIT,
  allow,
  alpha,
  at,
  BETA_ADMIN,
  BETA_PORTAL,
  base,
  beta,
  CUSTOMER,
  changed,
  changesOf,
  FORBIDDEN,
  give,
  input,
  leave,
  limit,
  objectOf,
  outcome,
  pack,
  pins,
  plant,
  publishLayers,
  publishOwn,
  purgeWorkspaces,
  ROLES,
  refusedWith,
  rolesOf,
  STAFF,
  versionsOf,
  type Workspace,
  workspace,
} from './support.ts';

// The seam and the role of the process are module state: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

/** A module of a key that needs the company's consent. */
const market: RawLayer = changed(alpha, 1, (copy) => {
  copy.templateId = newId();
  copy.key = 'market';
  copy.doc = { schemaVersion: 2, objects: [] };
  copy.manifest = { ...(alpha.manifest as object), roles: [], types: {}, when: {} } as never;
});

beforeAll(async () => {
  // A published version is never deleted, and there is one template of a key: an earlier run's is used.
  const [earlier] = await withConn('admin', 'platform', (c) =>
    c.query<{ id: string }>(`select id::text as id from platform.templates where key = 'market'`),
  );
  if (earlier) market.templateId = earlier.id;
  await publishLayers(market);
});
afterEach(() => {
  setInstallSeam(null);
  setDbRole('client');
});
afterAll(async () => {
  await purgeWorkspaces();
  vi.resetModules();
});

const sorted = (...ids: string[]) => ids.toSorted();
/** What `who` is given, among the sets `asked`. */
const ask = (w: Workspace, asked: Partial<Record<keyof Workspace['users'], string[]>>) =>
  Object.entries(asked).map(([who, roleIds]) => ({
    userId: w.users[who as keyof Workspace['users']],
    roleIds,
  }));
const byStaff = (over: Parameters<typeof input>[1] = {}): Parameters<typeof input>[1] => {
  setDbRole('admin');
  return { by: { staff: STAFF }, ...over };
};
/** The company gives the module's role for admins something more, in its own document. */
const widen = (w: Workspace, more: { grants?: object; rules?: object }) => {
  const { body } = objectOf(alpha, 'alpha_admin');
  return publishOwn(w, {
    ...{ op: 'update', id: ALPHA_ADMIN },
    body: {
      ...body,
      grants: { ...body.grants, ...more.grants },
      rules: { ...body.rules, ...more.rules },
    },
  });
};

describe.each([1, 2] as const)('storage %i', (storage) => {
  it('roles: nobody manages members, and the person who pays gets nothing', async () => {
    // The first person of a workspace is its owner in the sign-in store.
    const w = await workspace({ storage, people: ['builder', 'seller'] });
    const answer = await installLayers(input(w, { by: { user: w.users.builder } }));
    expect(answer).toMatchObject({ version: 2, given: [], refused: [] });
    expect(await rolesOf(w, 'builder')).toEqual([ROLES.builder]);
  });

  it('roles: a role for admins that was taken off stays off when another module comes', async () => {
    const w = await workspace({ storage });
    await installLayers(input(w));
    await give(w, 'owner', ROLES.owner);
    const answer = await installLayers(input(w, { add: pins(beta), expectedVersion: 2 }));
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, BETA_ADMIN));
    expect(await rolesOf(w, 'office')).toEqual(sorted(ROLES.office, ALPHA_ADMIN, BETA_ADMIN));
    expect(answer.given.map((g) => g.roleIds)).toEqual([[BETA_ADMIN], [BETA_ADMIN]]);
  });

  it('roles: it stays off too when the command stopped between version and roles', async () => {
    const w = await workspace({ storage });
    await installLayers(input(w));
    await give(w, 'owner', ROLES.owner);
    const command = input(w, { add: pins(beta), expectedVersion: 2 });
    at('written');
    await expect(installLayers(command)).rejects.toThrow('stopped');
    setInstallSeam(null);
    await installLayers(command);
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, BETA_ADMIN));
  });

  it('roles: everybody who manages members gets the roles for admins', async () => {
    const w = await workspace({ storage });
    const { given } = await installLayers(input(w));
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, ALPHA_ADMIN));
    expect(await rolesOf(w, 'office')).toEqual(sorted(ROLES.office, ALPHA_ADMIN));
    expect(new Set(given.map((g) => g.userId))).toEqual(new Set([w.users.owner, w.users.office]));
    expect(given.map((g) => g.roleIds)).toEqual([[ALPHA_ADMIN], [ALPHA_ADMIN]]);
  });

  it('roles: a member who does not manage members gets none', async () => {
    const w = await workspace({ storage });
    await installLayers(input(w));
    expect(await rolesOf(w, 'builder')).toEqual([ROLES.builder]);
    expect(await rolesOf(w, 'seller')).toEqual([ROLES.seller]);
    expect(await rolesOf(w, 'mover')).toEqual([]);
  });

  it('roles: the own set of the acting person, judged after the roles for admins', async () => {
    const w = await workspace({ storage });
    const by = { user: w.users.office };
    const answer = await installLayers(input(w, { by, roles: ask(w, { office: [ALPHA_CLERK] }) }));
    expect(answer.refused).toEqual([]);
    expect(await rolesOf(w, 'office')).toEqual(sorted(ROLES.office, ALPHA_ADMIN, ALPHA_CLERK));
    expect(answer.given).toContainEqual({
      userId: w.users.office,
      roleIds: sorted(ALPHA_ADMIN, ALPHA_CLERK),
    });
  });

  it('roles: a role the acting person does not cover refuses that set, by its name', async () => {
    const w = await workspace({ storage });
    const roles = ask(w, { mover: [ALPHA_CLERK, ALPHA_CALLER] });
    const answer = await installLayers(input(w, { by: { user: w.users.office }, roles }));
    expect(answer.refused).toEqual([
      { userId: w.users.mover, roleId: ALPHA_CALLER, code: 'exceeds_own_rights' },
    ]);
    expect(await rolesOf(w, 'mover')).toEqual([]);
    expect(await changesOf(w)).toMatchObject([{ state: 'done', answer }]);
  });

  it('roles: the next person still gets theirs', async () => {
    const w = await workspace({ storage });
    const roles = ask(w, { mover: [ALPHA_CALLER], seller: [ALPHA_CLERK] });
    const { refused } = await installLayers(input(w, { by: { user: w.users.office }, roles }));
    expect(refused.map((r) => r.userId)).toEqual([w.users.mover]);
    expect(await rolesOf(w, 'seller')).toEqual(sorted(ROLES.seller, ALPHA_CLERK));
  });

  it('roles: a role over a type of the base that the acting person does not see', async () => {
    const w = await workspace({ storage });
    const roles = ask(w, { mover: [ROLES.seller] });
    const { refused } = await installLayers(input(w, { by: { user: w.users.office }, roles }));
    expect(refused).toMatchObject([{ roleId: ROLES.seller, code: 'exceeds_own_rights' }]);
    expect(await rolesOf(w, 'mover')).toEqual([]);
    // Whoever sees the type gives it.
    const other = await workspace({ storage });
    await installLayers(input(other, { roles: ask(other, { mover: [ROLES.seller] }) }));
    expect(await rolesOf(other, 'mover')).toEqual([ROLES.seller]);
  });

  it('roles: an office manager from whom part of the customers is hidden', async () => {
    const w = await workspace({ storage, people: ['desk'] });
    const roles = ask(w, { mover: [ALPHA_CALLER], desk: [ROLES.seller] });
    const { refused } = await installLayers(input(w, { by: { user: w.users.desk }, roles }));
    expect(refused.map(({ roleId, code }) => [roleId, code])).toEqual([
      [ALPHA_CALLER, 'exceeds_own_rights'],
      [ROLES.seller, 'exceeds_own_rights'],
    ]);
    expect(await rolesOf(w, 'desk')).toEqual(sorted(ROLES.desk, ALPHA_ADMIN));
    expect(await rolesOf(w, 'mover')).toEqual([]);
  });

  it('roles: staff give without a judgment of what they hold, and signup gives none', async () => {
    const w = await workspace({ storage });
    const asked = ask(w, { mover: [ALPHA_CALLER] });
    const answer = await installLayers(input(w, byStaff({ roles: asked })));
    expect(answer.refused).toEqual([]);
    expect(await rolesOf(w, 'mover')).toEqual([ALPHA_CALLER]);
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, ALPHA_ADMIN));
    expect(await changesOf(w)).toMatchObject([{ by_user: null, by_staff: STAFF }]);
    setDbRole('client');
    const other = await workspace({ storage });
    const roles = ask(other, { mover: [ALPHA_CLERK] });
    const signup = await installLayers(input(other, { by: { system: 'signup' }, roles }));
    expect(signup.refused).toMatchObject([{ roleId: ALPHA_CLERK, code: 'exceeds_own_rights' }]);
    expect(await rolesOf(other, 'owner')).toEqual(sorted(ROLES.owner, ALPHA_ADMIN));
  });

  it('roles: a role of the portal is never given', async () => {
    const w = await workspace({ storage });
    const roles = ask(w, { mover: [BETA_PORTAL, ALPHA_CLERK] });
    const refused = [{ userId: w.users.mover, roleId: BETA_PORTAL, code: 'portal_role' }];
    const staff = byStaff({ add: pins(alpha, beta), roles });
    expect(await installLayers(input(w, staff))).toMatchObject({ refused });
    expect(await rolesOf(w, 'mover')).toEqual([]);
  });

  it('roles: a role of no layer', async () => {
    const w = await workspace({ storage });
    const unknown = newId();
    const roles = ask(w, { mover: [unknown, BETA_ADMIN] });
    const { refused } = await installLayers(input(w, { roles }));
    expect(refused.map((r) => [r.roleId, r.code])).toEqual(
      sorted(unknown, BETA_ADMIN).map((id) => [id, 'unknown_role']),
    );
    expect(await rolesOf(w, 'mover')).toEqual([]);
  });

  it('roles: a person who left gets none, an admin neither', async () => {
    const w = await workspace({ storage });
    await leave(w, 'office');
    at('written', 1, () => leave(w, 'mover'));
    const roles = ask(w, { mover: [ALPHA_CLERK] });
    const { given, refused } = await installLayers(input(w, { roles }));
    expect(refused).toEqual([{ userId: w.users.mover, roleId: ALPHA_CLERK, code: 'not_member' }]);
    expect(given).toEqual([{ userId: w.users.owner, roleIds: [ALPHA_ADMIN] }]);
    expect(await rolesOf(w, 'office')).toEqual([ROLES.office]);
  });

  it('roles: the limit of roles stops a set and not the roles for admins', async () => {
    const w = await workspace({ storage });
    await limit(w, { 'roles.perUser': 1 });
    const roles = ask(w, { mover: [ALPHA_CLERK, ALPHA_CALLER], builder: [ALPHA_CLERK] });
    const { refused } = await installLayers(input(w, { roles }));
    expect(refused.map((r) => r.code)).toEqual(['out_of_range', 'out_of_range', 'out_of_range']);
    expect(await rolesOf(w, 'mover')).toEqual([]);
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, ALPHA_ADMIN));
  });

  it('roles: whose roles the directory decides gets no set, and an admin theirs', async () => {
    const w = await workspace({ storage });
    await grantTenantFeature(w.tenantId, 'signin.scim');
    await plant(w, 'directory_group_map', { target_id: ROLES.seller });
    for (const who of ['mover', 'owner'] as const) {
      await plant(w, 'directory_users', {
        user_id: w.users[who],
        user_name: `${who}@example.test`,
      });
    }
    const { refused } = await installLayers(input(w, { roles: ask(w, { mover: [ALPHA_CLERK] }) }));
    expect(refused).toMatchObject([{ roleId: ALPHA_CLERK, code: 'directory_managed' }]);
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, ALPHA_ADMIN));
  });

  it.each([
    ['a rule on customers', { rules: { [CUSTOMER]: { read: allow } } }],
    ['a grant', { grants: { 'config.edit.pages': true } }],
  ])('admins rule: with %s of the company it is given to nobody, and named', async (_, more) => {
    const w = await workspace({ storage });
    at('written', 1, () => widen(w, more));
    const { given, refused } = await installLayers(input(w));
    expect(given).toEqual([]);
    expect(new Set(refused.map((r) => r.userId))).toEqual(new Set([w.users.owner, w.users.office]));
    expect(refused.map((r) => [r.roleId, r.code])).toEqual([
      [ALPHA_ADMIN, 'admins_rule'],
      [ALPHA_ADMIN, 'admins_rule'],
    ]);
    expect(await rolesOf(w, 'owner')).toEqual([ROLES.owner]);
    expect(systemAdminRoles(await publishedStackOf(w.tenantId))).toEqual({
      give: [],
      refused: [{ roleId: ALPHA_ADMIN, code: 'admins_rule' }],
    });
  });

  it('admins rule: a change that comes between two admins is named for the second alone', async () => {
    const w = await workspace({ storage });
    const more = { rules: { [CUSTOMER]: { read: allow } } };
    const once = async (command: ReturnType<typeof input>) => {
      const { given, refused } = await installLayers(command);
      const [first, ...others] = given;
      expect(others).toEqual([]);
      const second = [w.users.owner, w.users.office].find((id) => id !== first?.userId);
      expect(refused).toEqual([{ userId: second, roleId: ALPHA_ADMIN, code: 'admins_rule' }]);
    };
    // In one run: the roles were looked at before the first admin.
    at('person', 2, () => widen(w, more));
    const command = input(w);
    await once(command);
    await once(command);
  });

  it('admins rule: after a stop, whoever got the role is not named as refused', async () => {
    const w = await workspace({ storage });
    const command = input(w);
    at('person', 2);
    await expect(installLayers(command)).rejects.toThrow('stopped');
    setInstallSeam(null);
    await widen(w, { rules: { [CUSTOMER]: { read: allow } } });
    const { given, refused } = await installLayers(command);
    expect(given.map((g) => g.roleIds)).toEqual([[ALPHA_ADMIN]]);
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ roleId: ALPHA_ADMIN, code: 'admins_rule' });
    expect(refused[0]?.userId).not.toBe(given[0]?.userId);
  });

  it('admins rule: a sound one is given, one that was removed is not', async () => {
    const w = await workspace({ storage });
    // Another rule on the module's own type keeps to the rule.
    at('written', 1, () => widen(w, { rules: { [ALPHA_UNIT]: { read: allow } } }));
    expect((await installLayers(input(w))).refused).toEqual([]);
    expect(await rolesOf(w, 'office')).toEqual(sorted(ROLES.office, ALPHA_ADMIN));
    const own = { give: [ALPHA_ADMIN], refused: [] };
    expect(systemAdminRoles(await publishedStackOf(w.tenantId))).toEqual(own);
    await publishOwn(w, { op: 'remove', id: ALPHA_ADMIN });
    expect(systemAdminRoles(await publishedStackOf(w.tenantId))).toEqual({
      give: [],
      refused: [{ roleId: ALPHA_ADMIN, code: 'admins_rule' }],
    });
  });

  /** Refused at the door: no version and not even a row. */
  const shut = async (w: Workspace, over: Parameters<typeof input>[1], expected: unknown) => {
    expect(await outcome(installLayers(input(w, over)))).toEqual(expected);
    expect(await versionsOf(w)).toEqual([1]);
    expect(await changesOf(w)).toEqual([]);
  };

  it('guard: somebody who is no member, though they hold a role', async () => {
    const w = await workspace({ storage });
    await leave(w, 'owner');
    await shut(w, {}, FORBIDDEN);
    await shut(w, { by: { user: newId() } }, FORBIDDEN);
  });

  it('guard: a member who may not customize', async () => {
    const w = await workspace({ storage });
    await shut(w, { by: { user: w.users.seller } }, FORBIDDEN);
    await shut(w, { by: { user: w.users.mover } }, FORBIDDEN);
  });

  it('guard: customize alone installs, and gives no role to anybody', async () => {
    const w = await workspace({ storage });
    const by = { user: w.users.builder };
    await shut(w, { by, roles: ask(w, { builder: [ALPHA_CLERK] }) }, FORBIDDEN);
    expect((await installLayers(input(w, { by }))).version).toBe(2);
  });

  it('guard: manageMembers lost between version and roles', async () => {
    const w = await workspace({ storage });
    const roles = ask(w, { mover: [ALPHA_CLERK], seller: [ALPHA_CLERK] });
    const command = input(w, { roles });
    at('written', 1, () => give(w, 'owner', ROLES.builder));
    const answer = await installLayers(command);
    expect(answer.refused.map((r) => r.code)).toEqual(['forbidden', 'forbidden']);
    expect(answer.given).toEqual([{ userId: w.users.office, roleIds: [ALPHA_ADMIN] }]);
    expect(await rolesOf(w, 'mover')).toEqual([]);
    expect(await changesOf(w)).toMatchObject([{ state: 'done' }]);
    // The grants are asked again when the command is sent again.
    expect(await outcome(installLayers(command))).toEqual(FORBIDDEN);
  });

  it('guard: the right to install is asked again in the transaction of the version', async () => {
    const w = await workspace({ storage });
    const command = input(w);
    at('checked', 1, () => give(w, 'owner', ROLES.seller));
    expect(await outcome(installLayers(command))).toEqual(FORBIDDEN);
    expect(await versionsOf(w)).toEqual([1]);
    expect(await changesOf(w)).toMatchObject([{ state: 'undone', reason: 'forbidden' }]);
  });

  it("guard: another company's person", async () => {
    const [w, other] = await Promise.all([workspace({ storage }), workspace({ storage })]);
    await shut(w, { by: { user: other.users.owner } }, FORBIDDEN);
    expect(await versionsOf(other)).toEqual([1]);
  });

  it('guard: an API key and whatever else is no acting person', async () => {
    const w = await workspace({ storage });
    const user = w.users.owner;
    const others: unknown[] = [
      ...[{ apiKey: newId() }, { user, apiKey: newId() }, { user, staff: STAFF }, {}, null],
      ...[{ system: 'repair' }, { system: 'anything' }, { user: '' }, user],
    ];
    for (const by of others) await shut(w, { by: by as InstallBy }, FORBIDDEN);
  });

  it('guard: by staff outside the staff API', async () => {
    const w = await workspace({ storage });
    await shut(w, { by: { staff: STAFF } }, FORBIDDEN);
  });

  it('guard: a module that needs consent is refused for everybody', async () => {
    const w = await workspace({ storage });
    const add = pins(alpha, market);
    const refused = refusedWith('add[1] by_consent');
    await shut(w, { add }, refused);
    await shut(w, { add, by: { system: 'signup' } }, refused);
    await shut(w, byStaff({ add }), refused);
  });
});

it('roles: a pack brings the roles for admins of no module', async () => {
  const w = await workspace({ layers: [base, alpha] });
  const { given } = await installLayers(input(w, { add: pins(pack) }));
  expect(given).toEqual([]);
});
