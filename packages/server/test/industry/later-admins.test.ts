// Who comes to manage members later gets the roles for admins of the company's modules with the role
// that does it, on each of the five roads on which roles are written, and never one the company changed
// so that the system may not give it (Q48.807; docs/design/part-48.md D5).
import { readdirSync, readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { createRoleCache, getUserRoleIds } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { founderRoles } from '../../src/provision.ts';
import { recomputeMembers } from '../../src/scim/mapping.ts';
import { ensureMembership } from '../../src/sso/membership.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { answer } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { countStatements } from '../support/statements.ts';
import {
  ALPHA_ADMIN,
  allow,
  alpha,
  BETA_ADMIN,
  base,
  beta,
  CUSTOMER,
  give,
  limit,
  objectOf,
  pins,
  plant,
  publishLayers,
  publishOwn,
  purgeWorkspaces,
  ROLES,
  rolesOf,
  seedActor,
  type Workspace,
  workspace,
} from './support.ts';

/** Runs once between the look of a role write and its lock. */
const hooks = vi.hoisted(() => ({ write: null as (() => Promise<unknown>) | null }));
vi.mock('@erp/permissions/server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/permissions/server')>();
  const setUserRoles: typeof real.setUserRoles = async (...args) => {
    const run = hooks.write;
    hooks.write = null;
    await run?.();
    return real.setUserRoles(...args);
  };
  return { ...real, setUserRoles };
});

vi.hoisted(() => vi.resetModules());
beforeAll(() => publishLayers());
afterEach(() => {
  hooks.write = null;
  vi.restoreAllMocks();
});
afterAll(async () => {
  await purgeWorkspaces();
  vi.resetModules();
});

const ADMINS = [ALPHA_ADMIN, BETA_ADMIN];
const sorted = (...ids: string[]) => ids.toSorted();
const withModules = () => workspace({ layers: [base, alpha, beta] });
type Who = Parameters<typeof rolesOf>[1];

/** The company gives the role of alpha a rule on its customers: the system may not give it any more. */
const change = (w: Workspace) => {
  const { body } = objectOf(alpha, 'alpha_admin');
  const rules = { ...body.rules, [CUSTOMER]: { read: allow } };
  return publishOwn(w, { op: 'update', id: ALPHA_ADMIN, body: { ...body, rules } });
};

// ---------- the roads ----------

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const rows = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const emailOf = async (userId: string) =>
  (await rows<{ email: string }>('select email from auth."user" where id = $1::uuid', [userId]))[0]
    ?.email as string;
const hostOf = async (w: Workspace) =>
  (
    await rows<{ host: string }>(
      'select hostname as host from platform.tenant_domains where tenant_id = $1::uuid limit 1',
      [w.tenantId],
    )
  )[0]?.host as string;

/** `members.*` in the name of `who`. */
async function signedIn(w: Workspace, who: Who) {
  const host = await hostOf(w);
  const session = await signInAs(await emailOf(w.users[who]), host);
  const call = async <T>(path: string, input: unknown): Promise<T> => {
    const { status, data } = await answer<T>(app.as(session, host).call(path, input));
    expect(status, JSON.stringify(data)).toBe(200);
    return data;
  };
  return {
    call,
    setRoles: async (userId: string, ...roleIds: string[]) =>
      (await call<{ roleIds: string[] }>('members.setRoles', { userId, roleIds })).roleIds,
  };
}
type Admin = Awaited<ReturnType<typeof signedIn>>;

/** Somebody new accepts an invitation of `admin` that names these roles; what they hold then. */
async function invited(w: Workspace, admin: Admin, ...roleIds: string[]): Promise<string[]> {
  const email = `${unique('guest')}@example.test`;
  const { id } = await admin.call<{ id: string }>('members.invite', { email, roleIds });
  const host = await hostOf(w);
  const session: TestSession = await signInAs(email, host);
  const accepted = await app.fetch(
    new Request(`https://${host}/api/auth/organization/accept-invitation`, {
      method: 'POST',
      headers: {
        ...{ origin: `https://${host}`, cookie: session.cookie },
        'content-type': 'application/json',
      },
      body: JSON.stringify({ invitationId: id }),
    }),
  );
  expect(accepted.status).toBe(200);
  return getUserRoleIds(w.db, session.userId);
}

/** Somebody new comes by a connection with these default roles; what they hold then. */
async function signedOn(w: Workspace, ...roleIds: string[]): Promise<string[]> {
  const connection = { id: newId(), version: 1, jit: true, defaultRoleIds: roleIds };
  const { id, version, jit } = connection;
  await plant(w, 'sso_connections', {
    ...{ id, version, jit, status: 'active', default_role_ids: roleIds },
  });
  const userId = await findOrCreateUser(`${unique('joins')}@example.test`);
  expect(await ensureMembership(w.tenantId, userId, connection)).toEqual({ added: true });
  return getUserRoleIds(w.db, userId);
}

/** A directory whose one group has these people and gives these roles. */
async function directory(w: Workspace, people: readonly Who[], ...roleIds: string[]) {
  await grantTenantFeature(w.tenantId, 'signin.scim');
  const groupId = newId();
  await plant(w, 'directory_groups', { id: groupId });
  const addPerson = async (who: Who) => {
    const id = newId();
    await plant(w, 'directory_users', { id, user_id: w.users[who], user_name: id });
    await plant(w, 'directory_group_members', { group_id: groupId, directory_user_id: id });
  };
  for (const who of people) await addPerson(who);
  const map = (roleId: string) =>
    plant(w, 'directory_group_map', { group_id: groupId, target_id: roleId });
  for (const roleId of roleIds) await map(roleId);
  return { addPerson, map, run: () => recomputeMembers(w.db, seedActor, 'all') };
}

describe('the directory', () => {
  it('later admin: the directory at the limit of roles, all are kept and the next person is computed', async () => {
    const w = await withModules();
    await limit(w, { 'roles.perUser': 2 });
    // The role that manages members is the last of those the map gives, behind those for admins.
    expect(sorted(...ADMINS, ROLES.builder, ROLES.office).at(-1)).toBe(ROLES.office);
    const d = await directory(w, ['mover', 'seller'], ROLES.builder, ROLES.office);
    await d.run();
    const all = sorted(...ADMINS, ROLES.builder, ROLES.office);
    expect([await rolesOf(w, 'mover'), await rolesOf(w, 'seller')]).toEqual([all, all]);
  });

  it('later admin: the directory, a role that was changed stays with who holds it', async () => {
    const w = await withModules();
    const d = await directory(w, ['mover'], ROLES.office);
    await d.run();
    await change(w);
    await d.map(ROLES.builder);
    await d.addPerson('seller');
    await d.run();
    expect(await rolesOf(w, 'mover')).toEqual(sorted(...ADMINS, ROLES.office, ROLES.builder));
    expect(await rolesOf(w, 'seller')).toEqual(sorted(BETA_ADMIN, ROLES.office, ROLES.builder));
  });

  it('later admin: the directory, first run, gets them', async () => {
    const w = await withModules();
    await (await directory(w, ['mover'], ROLES.office)).run();
    expect(await rolesOf(w, 'mover')).toEqual(sorted(...ADMINS, ROLES.office));
  });

  it('later admin: the directory, second run, keeps them and writes nothing', async () => {
    const w = await withModules();
    const d = await directory(w, ['mover'], ROLES.office);
    await d.run();
    const changes = () =>
      w.db.read((tx) =>
        tx.query(
          `select id from tenant.audit_log where tenant_id = $1::uuid and action = 'roles.assign'`,
          [tx.tenantId],
        ),
      );
    const before = await changes();
    await d.run();
    expect(await rolesOf(w, 'mover')).toEqual(sorted(...ADMINS, ROLES.office));
    expect(await changes()).toHaveLength(before.length);
  });

  it('later admin: the directory, the version that is published under the lock decides', async () => {
    const w = await withModules();
    const d = await directory(w, ['mover'], ROLES.office);
    hooks.write = () => change(w);
    await d.run();
    expect(hooks.write).toBeNull();
    expect(await rolesOf(w, 'mover')).toEqual(sorted(BETA_ADMIN, ROLES.office));
  });
});

describe('the other roads', () => {
  it('later admin: members gets them', async () => {
    const w = await withModules();
    await give(w, 'owner', ROLES.owner, ...ADMINS);
    const owner = await signedIn(w, 'owner');
    const all = sorted(...ADMINS, ROLES.office);
    expect(await owner.setRoles(w.users.mover, ROLES.office)).toEqual(all);
    expect(await rolesOf(w, 'mover')).toEqual(all);
  });

  it('later admin: members at the limit of roles, which does not count them', async () => {
    const w = await withModules();
    await limit(w, { 'roles.perUser': 1 });
    await give(w, 'owner', ROLES.owner, ...ADMINS);
    const owner = await signedIn(w, 'owner');
    const all = sorted(...ADMINS, ROLES.office);
    expect(await owner.setRoles(w.users.mover, ROLES.office)).toEqual(all);
    // As the form sends them back.
    expect(await owner.setRoles(w.users.mover, ...all)).toEqual(all);
  });

  it('later admin: members, the acting person loses a role between the look and the write', async () => {
    const w = await withModules();
    await give(w, 'owner', ROLES.owner, ...ADMINS);
    const owner = await signedIn(w, 'owner');
    hooks.write = () => give(w, 'owner', ROLES.owner, BETA_ADMIN);
    const given = await owner.setRoles(w.users.mover, ROLES.office);
    expect(given).toEqual(sorted(BETA_ADMIN, ROLES.office));
  });

  it('later admin: invitation gets them', async () => {
    const w = await withModules();
    await give(w, 'owner', ROLES.owner, ...ADMINS);
    const owner = await signedIn(w, 'owner');
    expect(await invited(w, owner, ROLES.office)).toEqual(sorted(...ADMINS, ROLES.office));
  });

  it('later admin: sign-on gets them', async () => {
    const w = await withModules();
    expect(await signedOn(w, ROLES.office)).toEqual(sorted(...ADMINS, ROLES.office));
  });

  it('later admin: sign-on, the version that is published under the lock decides', async () => {
    const w = await withModules();
    hooks.write = () => change(w);
    expect(await signedOn(w, ROLES.office)).toEqual(sorted(BETA_ADMIN, ROLES.office));
    expect(hooks.write).toBeNull();
  });

  it('later admin: provisioning gets them', async () => {
    const first = { doc: { schemaVersion: 2, objects: [] }, pins: pins(base, alpha, beta) };
    const roles = await founderRoles(newId(), [ROLES.seller], ROLES.owner, first);
    expect(roles).toEqual([ROLES.seller, ROLES.owner, ...ADMINS]);
    const alone = { ...first, pins: pins(base) };
    expect(await founderRoles(newId(), [], ROLES.owner, alone)).toEqual([ROLES.owner]);
  });
});

describe('who gets none', () => {
  it('later admin: a role without `manageMembers` brings none', async () => {
    const w = await withModules();
    await give(w, 'owner', ROLES.owner, ...ADMINS);
    const owner = await signedIn(w, 'owner');
    expect(await owner.setRoles(w.users.mover, ROLES.builder)).toEqual([ROLES.builder]);
    expect(await invited(w, owner, ROLES.seller)).toEqual([ROLES.seller]);
    expect(await signedOn(w, ROLES.builder)).toEqual([ROLES.builder]);
    await (await directory(w, ['seller'], ROLES.seller)).run();
    expect(await rolesOf(w, 'seller')).toEqual([ROLES.seller]);
  });

  it('later admin: one the acting person does not cover is left out, and the rest is given', async () => {
    const w = await withModules();
    await give(w, 'office', ROLES.office, BETA_ADMIN);
    const office = await signedIn(w, 'office');
    const some = sorted(BETA_ADMIN, ROLES.office);
    expect(await office.setRoles(w.users.mover, ROLES.office)).toEqual(some);
    expect(await invited(w, office, ROLES.office)).toEqual(some);
  });

  it('later admin: one that an admin took off by hand stays off', async () => {
    const w = await withModules();
    await give(w, 'owner', ROLES.owner, ...ADMINS);
    await give(w, 'office', ROLES.office, ...ADMINS);
    const office = await signedIn(w, 'office');
    const me = w.users.office;
    expect(await office.setRoles(me, ROLES.office, BETA_ADMIN)).toEqual(
      sorted(ROLES.office, BETA_ADMIN),
    );
    const owner = await signedIn(w, 'owner');
    const more = sorted(ROLES.office, BETA_ADMIN, ROLES.seller);
    expect(await owner.setRoles(me, ...more)).toEqual(more);
  });

  it('later admin: without a module nothing changes, and no road asks a statement more', async () => {
    const w = await workspace();
    const owner = await signedIn(w, 'owner');
    const d = await directory(w, ['seller']);
    const roads: [string, (roleId: string) => Promise<unknown>][] = [
      ['members', (roleId) => owner.setRoles(w.users.mover, roleId)],
      ['sign-on', (roleId) => signedOn(w, roleId)],
      [
        'the directory',
        async (roleId) => {
          await give(w, 'seller');
          await plant(w, 'directory_group_map', { group_id: newId(), target_id: roleId });
          await d.run();
          return [];
        },
      ],
    ];
    await d.map(ROLES.office);
    for (const [road, go] of roads) {
      const count = async (roleId: string) => {
        await give(w, 'mover');
        return countStatements(async () => {
          const held = await go(roleId);
          if (road !== 'the directory') expect(held, road).toEqual([roleId]);
        });
      };
      // The first time something may still be loaded.
      await count(ROLES.builder);
      expect(await count(ROLES.office), road).toBe(await count(ROLES.builder));
    }
    expect(await rolesOf(w, 'seller')).toEqual([ROLES.office]);
  });
});

describe('a role for admins that the company gave a rule on its customers', () => {
  /** A company that changed the role, and what its log says of it. */
  async function changedCompany() {
    const w = await withModules();
    await give(w, 'owner', ROLES.owner, ...ADMINS);
    await change(w);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reports = () =>
      log.mock.calls
        .map(([line]) => JSON.parse(String(line)))
        .filter((r) => r.tenantId === w.tenantId);
    return { w, reports };
  }
  const report = (w: Workspace) => ({
    ...{ msg: 'industry.admins_rule', tenantId: w.tenantId, version: 2, roleIds: [ALPHA_ADMIN] },
  });

  it('changed role: the directory does not give it, and says so once', async () => {
    const { w, reports } = await changedCompany();
    await (await directory(w, ['mover', 'seller'], ROLES.office)).run();
    const rest = sorted(BETA_ADMIN, ROLES.office);
    expect([await rolesOf(w, 'mover'), await rolesOf(w, 'seller')]).toEqual([rest, rest]);
    expect(reports()).toEqual([report(w)]);
  });

  it('changed role: sign-on does not give it', async () => {
    const { w, reports } = await changedCompany();
    expect(await signedOn(w, ROLES.office)).toEqual(sorted(BETA_ADMIN, ROLES.office));
    expect(reports()).toEqual([report(w)]);
  });

  it('changed role: an invitation does not give it, though the inviter covers it', async () => {
    const { w, reports } = await changedCompany();
    const owner = await signedIn(w, 'owner');
    expect(await invited(w, owner, ROLES.office)).toEqual(sorted(BETA_ADMIN, ROLES.office));
    expect(reports()).toEqual([report(w)]);
  });
});

describe('the callers of `setUserRoles`', () => {
  it('no other road: each caller is one of the five, the install with its job, or takes and gives back', () => {
    const packages = new URL('../../../', import.meta.url);
    const calls: Record<string, number> = {};
    for (const name of readdirSync(packages)) {
      const source = new URL(`${name}/src/`, packages);
      let files: string[];
      try {
        files = readdirSync(source, { recursive: true, encoding: 'utf8' });
      } catch {
        continue;
      }
      for (const file of files.filter((f) => /\.[cm]?tsx?$/.test(f))) {
        const text = readFileSync(new URL(file, source), 'utf8');
        const found = text.match(/(?<!function )\bsetUserRoles\(/g)?.length ?? 0;
        if (found > 0) calls[`${name}/${file}`] = found;
      }
    }
    expect(calls).toEqual({
      // The five: an invitation, the members, the founder, the directory, a first sign-on.
      'server/auth/instance.ts': 1,
      'server/procedures/members.ts': 2,
      'server/provision.ts': 1,
      'server/scim/mapping.ts': 1,
      'server/sso/membership.ts': 1,
      // Of members.ts one more: `giveBack`, what a refused removal took.
      // Takes the roles of somebody who left.
      'server/auth/left-roles.ts': 1,
      // The install and the job `industry.admins` (`addRolesTo`), and old assignments taken off.
      'server/industry/roles.ts': 2,
    });
  });
});
