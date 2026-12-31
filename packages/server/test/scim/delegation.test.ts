// The delegation rule of track T12D (docs/design/part-12.md 2.13) where track T12E decides which roles
// others get: the default roles of a sign-on connection, the map of the directory's groups and a token
// of the directory feed (second merge of main into T12E). A lesser admin, who manages members and holds
// little else, hands out nothing through them that `members.setRoles` would refuse, and takes nothing
// away from somebody greater, by a token of their own either. And what `members.*` promises since T12D holds for the people of a
// directory and of single sign-on: a refused removal changes nothing, and what an unfinished removal
// left behind is not given back.
import type { ConfigObject } from '@erp/config';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import {
  getMembership,
  getUserRoleIds,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import {
  addOrganizationMember,
  findOrCreateUser,
  invitedHere,
  isMember,
} from '../../src/auth/index.ts';
import { recomputeMembers, removeAccess, saveDirectoryMap } from '../../src/scim/mapping.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { saveSsoConnection } from '../../src/sso/connections.ts';
import { ensureMembership } from '../../src/sso/membership.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, LIMITED_ROLE, ROLE_IDS } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { rows, sql, verifyDomain } from '../sso/support.ts';
import {
  actor,
  clientOf,
  type Directory,
  type Entry,
  issuesOf,
  roleEntry,
  USER,
  unit,
  unitEntry,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const { admin: ADMIN, sales: SALES, viewer: VIEWER } = ROLE_IDS;
const LESSER = '0190f300-0000-7000-8000-00000000e501';
const READER = '0190f300-0000-7000-8000-00000000e502';
const role = (id: string, key: string, manageMembers: boolean) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: key },
      grants: manageMembers ? { manageMembers: true } : {},
      rules: { [DEAL]: { read: { allow: true } } },
    },
  }) as ConfigObject;

const app = testApp();
const { person, group, call, ask } = clientOf(app);
let w: Directory;
/** The lesser admin's own calls: the member `mover` holds `LESSER`. */
const lesser = (path: string, input?: unknown) => call(w, path, input, w.mover.session);
const exceeds = (id: string) => [`roleIds.${id}:exceeds_own_rights`];
/** What the lesser admin does not cover of the roles the members of the template hold. */
const HELD_ABOVE = [ADMIN, SALES, VIEWER, LIMITED_ROLE].sort().flatMap(exceeds);
const mapOf = async () =>
  (await call<{ entries: Entry[] }>(w, 'signin.directoryMapGet')).data.entries;
const map = (...entries: Entry[]) =>
  saveDirectoryMap(
    w.db,
    actor,
    entries,
    () => {},
    () => {},
  );
const { certificate } = samlTestCredentials();
const saml = (over: object = {}) => ({
  protocol: 'saml' as const,
  name: 'Company ID',
  status: 'active' as const,
  saml: {
    entityId: 'https://idp.example/entity',
    ssoUrl: 'https://idp.example/sso',
    certificates: [certificate],
  },
  ...over,
});

beforeAll(async () => {
  const seeded = await crmWorkspace(
    await seedPlan(['core', 'signin.scim', 'signin.sso', 'org.units', 'audit.log']),
    [role(LESSER, 'x_lesser', true), role(READER, 'x_reader', false)],
  );
  const domain = `${unique('d')}.example`;
  await verifyDomain(seeded, domain);
  w = { ...seeded, domain, token: await createScimToken(seeded.db, actor, 'directory') };
  await setUserRoles(w.db, actor, w.mover.userId, [LESSER]);
}, 180_000);

describe('the default roles of a connection', () => {
  it('a lesser admin saves none they do not cover, nor an active connection that has one', async () => {
    const refused = await lesser('signin.ssoSave', saml({ defaultRoleIds: [ADMIN] }));
    expect(refused.status).toBe(422);
    expect(issuesOf(refused)).toEqual(exceeds(ADMIN));
    expect((await lesser('signin.ssoSave', saml({ defaultRoleIds: [READER] }))).status).toBe(200);

    // One an admin made: whoever changes its identity provider decides who comes in with its roles.
    const made = await call<{ id: string; version: number }>(
      w,
      'signin.ssoSave',
      saml({ defaultRoleIds: [ADMIN] }),
    );
    expect(made.status).toBe(200);
    const { id, version } = made.data;
    const change = saml({ id, version, name: 'Mine' });
    expect(issuesOf(await lesser('signin.ssoSave', change))).toEqual(exceeds(ADMIN));
    // Switching it off gives nobody anything.
    const off = await lesser('signin.ssoSave', { ...change, status: 'disabled' });
    expect(off.status, JSON.stringify(off.data)).toBe(200);
  });
});

describe("the map of the directory's groups", () => {
  it('a lesser admin neither gives nor takes a role they do not cover, moved ones included', async () => {
    const [one, two] = [await group(w), await group(w)];
    const set = (...entries: Entry[]) => lesser('signin.directoryMapSet', { entries });
    await map(roleEntry(one.id, READER));
    expect(issuesOf(await set(roleEntry(one.id, READER), roleEntry(one.id, ADMIN)))).toEqual(
      exceeds(ADMIN),
    );
    expect(await mapOf()).toEqual([roleEntry(one.id, READER)]);

    await map(roleEntry(one.id, ADMIN));
    for (const entries of [[], [roleEntry(two.id, ADMIN)], [roleEntry(one.id, READER)]]) {
      expect(issuesOf(await set(...entries)), JSON.stringify(entries)).toEqual(exceeds(ADMIN));
    }
    expect(await mapOf()).toEqual([roleEntry(one.id, ADMIN)]);
    // What they cover they may add beside it, and an admin may do all of it.
    expect((await set(roleEntry(one.id, ADMIN), roleEntry(two.id, READER))).status).toBe(200);
    expect((await call(w, 'signin.directoryMapSet', { entries: [] })).status).toBe(200);
  });

  it('the first role of the map takes what anybody holds: a lesser admin strips nobody greater', async () => {
    await map();
    const boss = await person(w);
    await setUserRoles(w.db, actor, boss.userId, [ADMIN]);
    const g = await group(w);
    const entries = [roleEntry(g.id, READER)];
    // Every role that is held and not covered, those of the members the directory does not manage too.
    expect(issuesOf(await lesser('signin.directoryMapSet', { entries }))).toEqual(HELD_ABOVE);
    expect(await getUserRoleIds(w.db, boss.userId)).toEqual([ADMIN]);
    // Another kind takes no role.
    const north = await unit(w);
    const units = [unitEntry(g.id, north)];
    expect((await lesser('signin.directoryMapSet', { entries: units })).status).toBe(200);
    // With nobody greater among the managed members it stays refused: the directory may name the
    // others later (review T12Erepairs; before it this was allowed, which was the defect).
    await setUserRoles(w.db, actor, boss.userId, [READER]);
    expect(issuesOf(await lesser('signin.directoryMapSet', { entries }))).toEqual(HELD_ABOVE);
    expect(await getUserRoleIds(w.db, boss.userId)).toEqual([READER]);
    expect(await mapOf()).toEqual(units);
    await map();
  });

  it('a lesser admin saves the first role where nobody holds more than they cover, and the managed members hold what the map gives', async () => {
    const seeded = await crmWorkspace(await seedPlan(['core', 'signin.scim']), [
      role(LESSER, 'x_lesser', true),
      role(READER, 'x_reader', false),
    ]);
    const domain = `${unique('d')}.example`;
    await verifyDomain(seeded, domain);
    const b = { ...seeded, domain, token: await createScimToken(seeded.db, actor, 'directory') };
    const set = (entries: Entry[]) =>
      call(b, 'signin.directoryMapSet', { entries }, b.mover.session);
    await setUserRoles(b.db, actor, b.mover.userId, [LESSER]);
    const held = Object.values(b.members);
    for (const { userId } of held.slice(1)) await setUserRoles(b.db, actor, userId, [READER]);
    const who = await person(b);
    await setUserRoles(b.db, actor, who.userId, [READER]);
    const entries = [roleEntry((await group(b)).id, READER)];
    // One member, whom the directory does not manage, still holds a role of the template.
    expect((await set(entries)).status).toBe(422);
    expect(await getUserRoleIds(b.db, who.userId)).toEqual([READER]);
    await setUserRoles(b.db, actor, held[0]?.userId as string, []);
    const saved = await set(entries);
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    expect(await getUserRoleIds(b.db, who.userId)).toEqual([]);
  });

  it('the first role of the map decides for whoever the directory names later: a lesser admin saves none while anybody holds more', async () => {
    await map();
    // A greater admin the directory does not manage yet.
    const userName = `${unique('boss')}@${w.domain}`;
    const boss = await findOrCreateUser(userName);
    await addOrganizationMember(w.tenantId, boss);
    await setUserRoles(w.db, actor, boss, [ADMIN]);
    expect(issuesOf(await lesser('members.setRoles', { userId: boss, roleIds: [] }))).toEqual(
      exceeds(ADMIN),
    );
    const g = await group(w);
    const refused = await lesser('signin.directoryMapSet', { entries: [roleEntry(g.id, READER)] });
    expect.soft(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect.soft(issuesOf(refused)).toContain(exceeds(ADMIN)[0]);
    expect.soft(await mapOf()).toEqual([]);
    // What the refusal keeps from happening: the directory names the person, as its next run does
    // for everybody of the company, and from then on they hold what the map gives.
    await ask(w, 'POST', '/Users', 201, { schemas: [USER], userName, active: true });
    expect(await getUserRoleIds(w.db, boss)).toEqual([ADMIN]);
    await map();
  });
});

describe('a token of the directory feed', () => {
  const tokens = async () =>
    (await call<{ tokens: object[] }>(w, 'signin.scimTokens')).data.tokens.length;

  it('its holder says who is in the groups, so a lesser admin makes none while the map gives more than theirs', async () => {
    const g = await group(w);
    const before = await tokens();
    await map(roleEntry(g.id, ADMIN), roleEntry(g.id, VIEWER));
    const refused = await lesser('signin.scimTokenCreate', { name: 'mine' });
    expect(issuesOf(refused)).toContain(exceeds(ADMIN)[0]);
    expect(await tokens()).toBe(before);
    await map();
  });

  it('its holder can take what anybody holds, so a lesser admin makes none while somebody holds more than theirs', async () => {
    // What `members.remove` refuses the lesser admin, a token of their own would do: it deactivates
    // the person, or names them as a user of the directory while the map decides roles.
    const boss = await findOrCreateUser(`${unique('boss')}@${w.domain}`);
    await addOrganizationMember(w.tenantId, boss);
    await setUserRoles(w.db, actor, boss, [ADMIN]);
    expect(issuesOf(await lesser('members.remove', { userId: boss }))).toEqual(exceeds(ADMIN));
    const g = await group(w);
    const before = await tokens();
    // The map gives nothing, then only what they cover: refused all the same.
    for (const entries of [[], [roleEntry(g.id, READER)]]) {
      await map(...entries);
      const refused = await lesser('signin.scimTokenCreate', { name: 'mine' });
      expect(refused.status, JSON.stringify(entries)).toBe(422);
      expect(issuesOf(refused), JSON.stringify(entries)).toContain(exceeds(ADMIN)[0]);
    }
    expect(await tokens()).toBe(before);
    expect(await getUserRoleIds(w.db, boss)).toEqual([ADMIN]);
    expect(await isMember(w.tenantId, boss)).toBe(true);
    // Whoever covers every role that is held may.
    const made = await call<{ id: string }>(w, 'signin.scimTokenCreate', { name: 'theirs' });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    expect((await call(w, 'signin.scimTokenRevoke', { id: made.data.id })).status).toBe(200);
    await map();
  });

  it('a lesser admin makes one where nobody holds more than they cover', async () => {
    const b = await crmWorkspace(await seedPlan(['core', 'signin.scim']), [
      role(LESSER, 'x_lesser', true),
      role(READER, 'x_reader', false),
    ]);
    const create = () =>
      answer<{ id: string; token: string }>(
        app.as(b.mover.session, b.host).call('signin.scimTokenCreate', { name: 'mine' }),
      );
    await setUserRoles(b.db, actor, b.mover.userId, [LESSER]);
    const held = Object.values(b.members);
    for (const { userId } of held.slice(1)) await setUserRoles(b.db, actor, userId, [READER]);
    // One member still holds a role of the template.
    expect((await create()).status).toBe(422);
    await setUserRoles(b.db, actor, held[0]?.userId as string, []);
    const made = await create();
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    expect(made.data.token).toMatch(/^[\w-]{64}$/);
  });
});

describe('what members.* promises since T12D', () => {
  const invite = (email: string) =>
    sql(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values (gen_random_uuid(), $1::uuid, $2, 'member', 'pending', now() + interval '1 day', $3::uuid)`,
      [w.tenantId, email, w.members.admin.userId],
    );

  it("a refused removal changes nothing: the person's open invitation stays", async () => {
    const boss = await person(w);
    await invite(boss.userName);
    await setUserRoles(w.db, actor, boss.userId, [ADMIN]);
    expect(issuesOf(await lesser('members.remove', { userId: boss.userId }))).toEqual(
      exceeds(ADMIN),
    );
    expect(await getUserRoleIds(w.db, boss.userId)).toEqual([ADMIN]);
    expect(await invitedHere(w.tenantId, boss.userId)).toBe(true);
    expect((await call(w, 'members.remove', { userId: boss.userId })).status).toBe(200);
    expect(await invitedHere(w.tenantId, boss.userId)).toBe(false);
  });

  it('single sign-on gives nobody the units a removal cut short left behind', async () => {
    // A workspace without the feed: the connection adds people itself.
    const b = await crmWorkspace(await seedPlan(['core', 'signin.sso', 'org.units']));
    const userId = await findOrCreateUser(`${unique('left')}@example.test`);
    const north = await unit({ ...w, db: b.db });
    await setMembership(b.db, actor, userId, [{ orgUnitId: north }]);
    await setUserRoles(b.db, actor, userId, [ADMIN]);
    const c = await saveSsoConnection(b.db, actor, saml({ defaultRoleIds: [VIEWER] }), (ids) => [
      ...ids,
    ]);
    expect(await ensureMembership(b.tenantId, userId, c)).toEqual({ added: true });
    expect(await getUserRoleIds(b.db, userId)).toEqual([VIEWER]);
    expect((await getMembership(b.db, userId)).units).toEqual([]);
  });

  it('removeAccess takes nothing from a member, and everything from somebody who is none', async () => {
    const who = await person(w);
    const north = await unit(w);
    await setUserRoles(w.db, actor, who.userId, [READER]);
    await setMembership(w.db, actor, who.userId, [{ orgUnitId: north }]);
    const has = async () => [
      await getUserRoleIds(w.db, who.userId),
      (await getMembership(w.db, who.userId)).units.length,
    ];
    await removeAccess(w.tenantId, who.userId, actor);
    expect(await has()).toEqual([[READER], 1]);
    await sql('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      w.tenantId,
      who.userId,
    ]);
    await removeAccess(w.tenantId, who.userId, actor);
    expect(await has()).toEqual([[], 0]);
  });

  it('a recomputation writes no role to somebody removed by hand, and leaves their row in the directory', async () => {
    await grantTenantFeature(w.tenantId, 'signin.scim');
    const who = await person(w);
    const g = await group(w, [who]);
    await sql('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      w.tenantId,
      who.userId,
    ]);
    await map(roleEntry(g.id, READER));
    await recomputeMembers(w.db, actor, { by: 'user_id', ids: [who.userId] });
    expect(await getUserRoleIds(w.db, who.userId)).toEqual([]);
    expect(await isMember(w.tenantId, who.userId)).toBe(false);
    const written = await rows(
      w,
      `select 1 from tenant.audit_log
        where tenant_id = $1::uuid and action = 'roles.assign' and object_id = $2`,
      [who.userId],
    );
    expect(written).toEqual([]);
    expect((await ask<{ active: boolean }>(w, 'GET', `/Users/${who.id}`, 200)).active).toBe(true);
    await map();
  });
});

describe('the rows of this track in the audit log', () => {
  it('count no records, so a reader who may read none sees them as written (rule T12GS06b)', async () => {
    const who = await person(w);
    const g = await group(w, [who]);
    await ask(w, 'DELETE', `/Groups/${g.id}`, 204);
    const made = await call<{ id: string }>(w, 'signin.ssoSave', saml());
    expect((await call(w, 'signin.ssoRemove', { id: made.data.id })).status).toBe(200);
    // The numbers a row of this track may hold: links and codes of people, never records.
    const NUMBERS = ['identitiesRemoved', 'linkCodesRemoved', 'version'];
    const stored = await rows<{ id: string; action: string; detail: object }>(
      w,
      `select id::text as id, action, detail from tenant.audit_log
        where tenant_id = $1::uuid and action ~ '^(sso|scim|directory)[.]'
       union all
       select id::text, action, detail from tenant.audit_log_v2
        where tenant_id = $1::uuid and action ~ '^(sso|scim|directory)[.]'`,
    );
    const seen = new Set(stored.map((r) => r.action));
    for (const action of [
      'directory.map_set',
      'scim.group.create',
      'scim.group.delete',
      'scim.token.create',
      'scim.user.create',
      'sso.connection.save',
      'sso.connection.remove',
    ]) {
      expect(seen, action).toContain(action);
    }
    const numbersIn = (value: unknown, name = ''): string[] =>
      typeof value === 'number'
        ? [name]
        : value !== null && typeof value === 'object'
          ? Object.entries(value).flatMap(([key, v]) =>
              numbersIn(v, Array.isArray(value) ? name : key),
            )
          : [];
    for (const { action, detail } of stored) {
      expect(detail, action).not.toHaveProperty('typeId');
      expect(
        numbersIn(detail).filter((name) => !NUMBERS.includes(name)),
        action,
      ).toEqual([]);
    }

    // `x_lesser` reads deals alone. What `audit.list` cuts for such a reader, it cuts from no row here.
    const read = new Map<string, unknown>();
    let cursor: string | null = null;
    do {
      const page: {
        status: number;
        data: { items: { id: string; detail: unknown }[]; nextCursor: string | null };
      } = await call(
        w,
        'audit.list',
        { limit: 100, ...(cursor ? { cursor } : {}) },
        w.mover.session,
      );
      expect(page.status, JSON.stringify(page.data)).toBe(200);
      for (const item of page.data.items) read.set(item.id, item.detail);
      cursor = page.data.nextCursor;
    } while (cursor);
    for (const { id, action, detail } of stored) expect(read.get(id), action).toEqual(detail);
  });
});
