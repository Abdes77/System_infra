// Who may hand out what, over every door (permissions.md §2.14 to §2.16). A lesser admin, who manages
// members and holds nothing else, hands out and takes away no role that opens something by its id
// alone (a data source, a workflow with a button, an approval), and makes nobody's roles open more by
// moving them, or those above or beside them, to other units and groups. `DOORS` holds every
// procedure of the contract that could: one that is new fails the first test until it is judged here.

import { contract, eachProcedure, type ProcedureMeta } from '@erp/api-contract';
import { type ConfigObject, dataSourceKept } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import {
  createRoleCache,
  getMembership,
  getUserRoleIds,
  listOrgUnits,
  saveGroup,
  saveOrgUnit,
  setGroupMembers,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { saveDirectoryMap } from '../../src/scim/mapping.ts';
import { createScimToken, revokeScimToken } from '../../src/scim/tokens.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { roleObject, sourceObject } from '../datasources/workspace.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  clientOf,
  type Directory,
  type Entry,
  issuesOf,
  roleEntry,
  unitEntry,
  userGroupEntry,
} from '../scim/support.ts';
import { rows, verifyDomain } from '../sso/support.ts';
import { COMPANY, crmWorkspace, DEAL, type Member, objectOf, ROLE_IDS } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: null, staffId: null, requestId: 'delegation-doors' };
/** Manages members, and nothing else. */
const LESSER = newId();
/** A role with an empty body, named by something of the configuration. */
const OPENS = {
  'a data source': newId(),
  'a workflow with a button': newId(),
  'an approval': newId(),
  'an approval, when its time is up': newId(),
};
/** Named by a page, a menu entry, a block, a view and a notification: opens nothing. */
const DRAWN = newId();
/** Reads deals by a rule that names the variable. */
const BY = {
  'user.orgUnits': newId(),
  'user.orgUnitsBelow': newId(),
  'user.primaryOrgUnit': newId(),
  'user.groups': newId(),
  'user.colleagues': newId(),
};
type Variable = keyof typeof BY;
const VARIABLES = Object.keys(BY) as Variable[];
/** Reads companies of one's colleagues, and deals by their company: a link leads where one reads. */
const COMPANIES = newId();
const LINKS = newId();
const TO_COMPANY = objectOf('field', 'company', DEAL).id;
/** Reads every deal, and manages members: covers what the roles of `BY` give anybody. */
const READS_ALL = newId();
/** Manages members, writes workflows and publishes them. */
const PUBLISHER = newId();

/** The first step of a workflow; an id is of one workflow. */
const FIRST = newId();
const text = (en: string) => ({ en });
const ruled = (id: string, rules: object, grants = {}): ConfigObject =>
  ({ ...roleObject(id, grants), body: { name: text('Role'), grants, rules } }) as ConfigObject;
const workflow = (body: object): ConfigObject => {
  const id = newId();
  return {
    id,
    kind: 'workflow',
    key: `x_flow_${id.slice(-12)}`,
    rev: 1,
    body: { name: text('Flow'), enabled: true, runAs: { kind: 'trigger' }, steps: [], ...body },
  } as ConfigObject;
};
const objects: ConfigObject[] = [
  ruled(LESSER, {}, { manageMembers: true }),
  ruled(READS_ALL, { [DEAL]: { read: { allow: true } } }, { manageMembers: true }),
  ruled(
    PUBLISHER,
    {},
    { manageMembers: true, 'config.edit.workflows': true, 'config.publish': true },
  ),
  ...[...Object.values(OPENS), DRAWN].map((id) => ruled(id, {})),
  ruled(LINKS, { [DEAL]: { read: { allow: true, via: [{ field: TO_COMPANY }] } } }),
  ruled(COMPANIES, {
    [COMPANY]: {
      read: {
        allow: true,
        when: {
          v: 1,
          root: { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
        },
      },
    },
  }),
  ...VARIABLES.map((name) => {
    const right = { var: name };
    const left = { field: 'ownerId' };
    const root =
      name === 'user.primaryOrgUnit'
        ? { op: 'eq', left, right }
        : { op: 'in', left, right: [right] };
    return ruled(BY[name], { [DEAL]: { read: { allow: true, when: { v: 1, root } } } });
  }),
  sourceObject(newId(), { roles: [OPENS['a data source']] }),
  workflow({
    trigger: { kind: 'button', roles: [OPENS['a workflow with a button']] },
    start: FIRST,
    steps: [{ id: FIRST, type: 'notify', to: { roles: [DRAWN] }, title: text('Started') }],
  }),
  workflow({
    trigger: { kind: 'button' },
    start: FIRST,
    steps: [
      {
        id: FIRST,
        type: 'approval',
        approvers: { roles: [OPENS['an approval']] },
        mode: 'any',
        title: text('Approve'),
        dueHours: 1,
        escalateTo: { roles: [OPENS['an approval, when its time is up']] },
      },
    ],
  }),
];

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const { group: directoryGroup, call } = clientOf(app);
let w: Directory;
/** The lesser admin, and the member they act on. */
let lesser: Member;
let friend: Member;
const as = <T = { id: string }>(who: Member, path: string, input?: unknown) =>
  call<T>(w, path, input, who.session);
const give = (who: Member, ...roleIds: string[]) => setUserRoles(w.db, actor, who.userId, roleIds);
const map = (...entries: Entry[]) =>
  saveDirectoryMap(
    w.db,
    actor,
    entries,
    () => {},
    () => {},
  );
let north: string;
let team: string;
let inDirectory: string;

beforeAll(async () => {
  const plan = ['core', 'signin.scim', 'signin.sso', 'org.units', 'workflows.core'];
  const seeded = await crmWorkspace(await seedPlan(plan), objects);
  const domain = `${unique('d')}.example`;
  await verifyDomain(seeded, domain);
  w = { ...seeded, domain, token: await createScimToken(seeded.db, actor, 'directory') };
  lesser = w.mover;
  friend = w.members.sales;
  inDirectory = (await directoryGroup(w)).id;
  // Nobody but those of the cases holds a role: a token of the directory feed asks for all of them.
  for (const m of Object.values(w.members)) await give(m);
}, 180_000);

const newUnit = async (parentId: string | null = null) =>
  (await saveOrgUnit(w.db, actor, { parentId, kind: 'team', name: text('Unit') })).id;
const newGroup = async () =>
  (await saveGroup(w.db, actor, { key: `g_${newId().slice(-12)}`, name: text('Group') })).id;

beforeEach(async () => {
  await map();
  await give(lesser, LESSER);
  await give(friend);
  await give(w.members.viewer);
  for (const m of [lesser, friend, w.members.viewer]) {
    await setMembership(w.db, actor, m.userId, [], { groupIds: [] });
  }
  [north, team] = [await newUnit(), await newGroup()];
});

// ---------- every door ----------

const { certificate } = samlTestCredentials();
const connection = (defaultRoleIds: string[]) => ({
  protocol: 'saml',
  name: 'Company ID',
  status: 'active',
  saml: {
    entityId: 'https://idp.example/entity',
    ssoUrl: 'https://idp.example/sso',
    certificates: [certificate],
  },
  defaultRoleIds,
});

/** One way to hand a role out or take it away: what it needs before, the call and what it leaves. */
interface RoleWay {
  ready?: (roleId: string) => Promise<unknown>;
  call: (roleId: string) => Promise<{ status: number; data: unknown }>;
  after: () => Promise<unknown>;
}
const rolesOfFriend = () => getUserRoleIds(w.db, friend.userId);
const tokens = () =>
  rows(w, `select id from tenant.scim_tokens where tenant_id = $1::uuid and revoked_at is null`);
const mapStored = () =>
  rows(w, 'select group_id, target_id from tenant.directory_group_map where tenant_id = $1::uuid');
const setRoles = (userId: string, roleIds: string[]) =>
  as(lesser, 'members.setRoles', { userId, roleIds });
const setMap = (...entries: Entry[]) => as(lesser, 'signin.directoryMapSet', { entries });

const ROLE_WAYS: Record<string, RoleWay> = {
  'members.setRoles, to somebody': {
    call: (id) => setRoles(friend.userId, [id]),
    after: rolesOfFriend,
  },
  'members.setRoles, to oneself': {
    call: (id) => setRoles(lesser.userId, [LESSER, id]),
    after: () => getUserRoleIds(w.db, lesser.userId),
  },
  'members.setRoles, taken away': {
    ready: (id) => give(friend, id),
    call: () => setRoles(friend.userId, []),
    after: rolesOfFriend,
  },
  'members.remove': {
    ready: (id) => give(friend, id),
    call: () => as(lesser, 'members.remove', { userId: friend.userId }),
    after: rolesOfFriend,
  },
  'members.invite': {
    call: (id) =>
      as(lesser, 'members.invite', { email: `${unique('new')}@example.test`, roleIds: [id] }),
    after: async () =>
      (await as<{ invitations: unknown[] }>(lesser, 'members.list')).data.invitations,
  },
  'signin.ssoSave': {
    call: (id) => as(lesser, 'signin.ssoSave', connection([id])),
    after: () =>
      rows(w, 'select id from tenant.sso_connections where tenant_id = $1::uuid order by id'),
  },
  'signin.directoryMapSet, given': {
    call: (id) => setMap(roleEntry(inDirectory, id)),
    after: mapStored,
  },
  'signin.directoryMapSet, taken away': {
    ready: (id) => map(roleEntry(inDirectory, id)),
    call: () => setMap(),
    after: mapStored,
  },
  'signin.scimTokenCreate, of what the map gives': {
    ready: (id) => map(roleEntry(inDirectory, id)),
    call: () => as(lesser, 'signin.scimTokenCreate', { name: 'mine' }),
    after: tokens,
  },
  'signin.scimTokenCreate, of what somebody holds': {
    ready: (id) => give(friend, id),
    call: () => as(lesser, 'signin.scimTokenCreate', { name: 'mine' }),
    after: tokens,
  },
};

/** One way to move a member: who moves by it and what of theirs changes. */
interface MoveWay {
  path: string;
  /** The variables that stand for something else for `friend` afterwards. */
  moves: readonly Variable[];
  ready?: () => Promise<unknown>;
  call: (who: Member) => Promise<{ status: number; data: unknown }>;
}
const COLLEAGUES: Variable = 'user.colleagues';
const UNITS: readonly Variable[] = ['user.orgUnits', 'user.orgUnitsBelow', COLLEAGUES];
const placed = (userId: string, ...units: object[]) =>
  setMembership(w.db, actor, userId, units as { orgUnitId: string }[]);
const setUnits = (who: Member, userId: string, units: object[], groupIds?: string[]) =>
  as(who, 'org.membershipSet', { userId, units, ...(groupIds ? { groupIds } : {}) });
const setGroup = (who: Member, ...userIds: string[]) =>
  as(who, 'org.groupMembersSet', { groupId: team, userIds });
let child: { id: string; version: number };
const below = async (parentId: string | null) => {
  child = await saveOrgUnit(w.db, actor, { parentId, kind: 'team', name: text('Child') });
};
const moveChild = (who: Member, parentId: string | null) =>
  as(who, 'org.unitSave', {
    id: child.id,
    version: child.version,
    parentId,
    kind: 'team',
    name: text('Child'),
  });

const MOVE_WAYS: Record<string, MoveWay> = {
  'org.membershipSet, into a unit': {
    path: 'userId',
    moves: UNITS,
    call: (who) => setUnits(who, friend.userId, [{ orgUnitId: north }]),
  },
  'org.membershipSet, into a primary unit': {
    path: 'userId',
    moves: [...UNITS, 'user.primaryOrgUnit'],
    call: (who) => setUnits(who, friend.userId, [{ orgUnitId: north, isPrimary: true }]),
  },
  'org.membershipSet, out of a unit': {
    path: 'userId',
    moves: UNITS,
    ready: () => placed(friend.userId, { orgUnitId: north }),
    call: (who) => setUnits(who, friend.userId, []),
  },
  'org.membershipSet, the units below as well': {
    path: 'userId',
    moves: ['user.orgUnitsBelow', COLLEAGUES],
    ready: () => placed(friend.userId, { orgUnitId: north, includeBelow: false }),
    call: (who) => setUnits(who, friend.userId, [{ orgUnitId: north }]),
  },
  'org.membershipSet, another primary unit': {
    path: 'userId',
    moves: ['user.primaryOrgUnit'],
    ready: () => placed(friend.userId, { orgUnitId: north }),
    call: (who) => setUnits(who, friend.userId, [{ orgUnitId: north, isPrimary: true }]),
  },
  'org.membershipSet, into a group': {
    path: 'userId',
    moves: ['user.groups', COLLEAGUES],
    call: (who) => setUnits(who, friend.userId, [], [team]),
  },
  'org.membershipSet, somebody else into the unit': {
    path: 'userId',
    moves: [COLLEAGUES],
    ready: () => placed(friend.userId, { orgUnitId: north }),
    call: (who) => setUnits(who, w.members.viewer.userId, [{ orgUnitId: north }]),
  },
  'org.membershipSet, somebody else into a unit below': {
    path: 'userId',
    moves: [COLLEAGUES],
    ready: async () => {
      await placed(friend.userId, { orgUnitId: north });
      await below(north);
    },
    call: (who) => setUnits(who, w.members.viewer.userId, [{ orgUnitId: child.id }]),
  },
  'org.membershipSet, somebody else into the group': {
    path: 'userId',
    moves: [COLLEAGUES],
    ready: () => setGroupMembers(w.db, actor, team, [friend.userId]),
    call: (who) => setUnits(who, w.members.viewer.userId, [], [team]),
  },
  'org.groupMembersSet, in': {
    path: 'userIds',
    moves: ['user.groups', COLLEAGUES],
    call: (who) => setGroup(who, friend.userId),
  },
  'org.groupMembersSet, out': {
    path: 'userIds',
    moves: ['user.groups', COLLEAGUES],
    ready: () => setGroupMembers(w.db, actor, team, [friend.userId]),
    call: (who) => setGroup(who),
  },
  'org.groupMembersSet, somebody else beside them': {
    path: 'userIds',
    moves: [COLLEAGUES],
    ready: () => setGroupMembers(w.db, actor, team, [friend.userId]),
    call: (who) => setGroup(who, friend.userId, w.members.viewer.userId),
  },
  'org.unitSave, a unit under theirs': {
    path: 'parentId',
    moves: ['user.orgUnitsBelow', COLLEAGUES],
    ready: async () => {
      await placed(friend.userId, { orgUnitId: north });
      await below(null);
    },
    call: (who) => moveChild(who, north),
  },
  'org.unitSave, a unit out from under theirs': {
    path: 'parentId',
    moves: ['user.orgUnitsBelow', COLLEAGUES],
    ready: async () => {
      await placed(friend.userId, { orgUnitId: north });
      await below(north);
    },
    call: (who) => moveChild(who, null),
  },
  'org.unitSave, the code of a unit the directory gives': {
    path: 'parentId',
    moves: [...UNITS, 'user.primaryOrgUnit'],
    ready: async () => {
      await below(null);
      await map(unitEntry(inDirectory, child.id));
    },
    call: (who) =>
      as(who, 'org.unitSave', {
        id: child.id,
        version: child.version,
        parentId: null,
        kind: 'team',
        name: text('Child'),
        code: `A${child.id.slice(-12)}`,
      }),
  },
  'org.unitSave, a unit the directory gives in use again': {
    path: 'parentId',
    moves: [...UNITS, 'user.primaryOrgUnit'],
    ready: async () => {
      await below(null);
      await map(unitEntry(inDirectory, child.id));
      const { id, version } = child;
      const input = { id, version, parentId: null, kind: 'team', name: text('Child') };
      child = await saveOrgUnit(w.db, actor, { ...input, archived: true });
    },
    call: (who) =>
      as(who, 'org.unitSave', {
        id: child.id,
        version: child.version,
        parentId: null,
        kind: 'team',
        name: text('Child'),
        archived: false,
      }),
  },
  'org.groupSave, a group the directory gives, archived': {
    path: 'archived',
    moves: ['user.groups', COLLEAGUES],
    ready: () => map(userGroupEntry(inDirectory, team)),
    call: (who) =>
      as(who, 'org.groupSave', {
        id: team,
        key: `g_${team.slice(-12)}`,
        name: text('Group'),
        version: 1,
        archived: true,
      }),
  },
  'signin.directoryMapSet, a unit': {
    path: 'entries',
    moves: [...UNITS, 'user.primaryOrgUnit'],
    call: (who) => as(who, 'signin.directoryMapSet', { entries: [unitEntry(inDirectory, north)] }),
  },
  'signin.directoryMapSet, a unit no more': {
    path: 'entries',
    moves: [...UNITS, 'user.primaryOrgUnit'],
    ready: () => map(unitEntry(inDirectory, north)),
    call: (who) => as(who, 'signin.directoryMapSet', { entries: [] }),
  },
  'signin.directoryMapSet, a group': {
    path: 'entries',
    moves: ['user.groups', COLLEAGUES],
    call: (who) =>
      as(who, 'signin.directoryMapSet', { entries: [userGroupEntry(inDirectory, team)] }),
  },
};

/** What the doors that are not in the two tables give, and who is asked. */
const RUN_AS =
  'acts as a role on records alone, and is judged when it is made (`run_as_exceeds`): role-writers, api-keys';
const PORTAL =
  'portal roles only, judged by `covers` with `linked`: portal-users-roles and portal-links';
const NOTHING = 'gives nobody a role, a unit or a group';
const DOORS: Record<string, string> = {
  'members.invite': 'ROLE_WAYS',
  'members.remove': 'ROLE_WAYS',
  'members.setRoles': 'ROLE_WAYS',
  'signin.directoryMapSet': 'ROLE_WAYS and MOVE_WAYS',
  'signin.scimTokenCreate': 'ROLE_WAYS',
  'signin.ssoSave': 'ROLE_WAYS',
  'org.groupMembersSet': 'MOVE_WAYS',
  'org.groupSave': 'MOVE_WAYS',
  'org.membershipSet': 'MOVE_WAYS',
  'org.unitSave': 'MOVE_WAYS',
  'apiKeys.create': RUN_AS,
  'webhooks.create': RUN_AS,
  'webhooks.update': RUN_AS,
  'webhooks.resume': RUN_AS,
  'webhooks.redeliver': RUN_AS,
  'portalLinks.create': PORTAL,
  'portalUsers.invite': PORTAL,
  'portalUsers.update': PORTAL,
  'builder.draftApply': 'a draft gives nothing; publishing it is judged: publish-delegation',
  'offline.settingsSet': 'who may work offline, on what they read anyway; needs `customize`',
  'ai.ask': 'the role of a message in a conversation, not of a person',
  'apiKeys.rename': NOTHING,
  'apiKeys.revoke': NOTHING,
  'members.revokeInvitation': NOTHING,
  'personal.admin.reset': NOTHING,
  'portalSettings.set': NOTHING,
  'portalUsers.disable': NOTHING,
  'portalUsers.enable': NOTHING,
  'portalUsers.remove': NOTHING,
  'portalUsers.resendInvitation': NOTHING,
  'portalUsers.resetSignIn': NOTHING,
  'portalUsers.sessionsEnd': NOTHING,
  'signin.domainAdd': NOTHING,
  'signin.domainCheck': NOTHING,
  'signin.domainRemove': NOTHING,
  'signin.networkSet': NOTHING,
  'signin.policyLoosen': NOTHING,
  'signin.policySet': NOTHING,
  'signin.scimTokenRevoke': NOTHING,
  'signin.sessionsEnd': NOTHING,
  'signin.ssoRemove': NOTHING,
  'webhooks.remove': NOTHING,
  'webhooks.rotateSecret': NOTHING,
  'webhooks.test': NOTHING,
};

/** The names of every member of an input, at any depth. */
function membersOf(schema: unknown): Set<string> {
  const out = new Set<string>();
  const walk = (x: unknown): void => {
    if (typeof x !== 'object' || x === null) return;
    const { properties } = x as { properties?: object };
    for (const name of Object.keys(properties ?? {})) out.add(name);
    for (const part of Object.values(x)) walk(part);
  };
  if (schema !== undefined) {
    walk(z.toJSONSchema(schema as z.ZodType, { io: 'input', unrepresentable: 'any' }));
  }
  return out;
}

describe('every door', () => {
  it('is judged here: each procedure that manages members, or is told a role, a unit or a group', () => {
    const found: string[] = [];
    eachProcedure(contract, (path, procedure) => {
      const { meta, inputSchema } = (
        procedure as unknown as { '~orpc': { meta: ProcedureMeta; inputSchema?: unknown } }
      )['~orpc'];
      if (meta.effect === 'read') return;
      const manages = [meta.grant ?? []].flat().includes('manageMembers');
      const told = [...membersOf(inputSchema)].some((name) =>
        /role|group(Id|s)|orgUnit|unit(s|Ids?)$|userIds/i.test(name),
      );
      if (manages || told) found.push(path.join('.'));
    });
    expect(found.sort()).toEqual(Object.keys(DOORS).sort());
    for (const [ways, table] of Object.entries({ ROLE_WAYS, MOVE_WAYS })) {
      const inTable = new Set(Object.keys(table).map((name) => name.split(',')[0]));
      const named = Object.keys(DOORS).filter((name) => DOORS[name]?.includes(ways));
      expect([...inTable].sort(), ways).toEqual(named.sort());
    }
  });
});

// ---------- a role that opens something by its id ----------

describe.each(Object.keys(ROLE_WAYS))('%s', (name) => {
  const way = ROLE_WAYS[name] as RoleWay;

  it.each(Object.entries(OPENS))('a role that opens %s needs it oneself', async (_what, id) => {
    await way.ready?.(id);
    const before = await way.after();
    const refused = await way.call(id);
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(issuesOf(refused)).toEqual([`roleIds.${id}:exceeds_own_rights`]);
    expect(await way.after()).toEqual(before);
  });

  it('a role that is only drawn for is handed out and taken away freely', async () => {
    await way.ready?.(DRAWN);
    const done = await way.call(DRAWN);
    expect(done.status, JSON.stringify(done.data)).toBe(200);
    if (name === 'members.remove') await backAsMember();
    await endTokens();
  });

  it('whoever has a role that opens the same hands it out', async () => {
    const id = OPENS['a data source'];
    await give(lesser, LESSER, id);
    await way.ready?.(id);
    const done = await way.call(id);
    expect(done.status, JSON.stringify(done.data)).toBe(200);
    if (name === 'members.remove') await backAsMember();
    await endTokens();
  });
});

/** Two tokens at most: those the cases made go. */
async function endTokens(): Promise<void> {
  for (const { id } of await tokens()) {
    if (id !== w.token.id) await revokeScimToken(w.db, actor, String(id));
  }
}
/** The friend is a member again, signed in anew. */
async function backAsMember(): Promise<void> {
  const { addOrganizationMember } = await import('../../src/auth/index.ts');
  await addOrganizationMember(w.tenantId, friend.userId);
  friend = { ...friend, session: await signInAs(friend.email, w.host) };
}

describe('what a role opens', () => {
  const APPROVES = OPENS['an approval'];
  const LATER = OPENS['an approval, when its time is up'];

  it('an approver hands out what is asked later, not the other way round', async () => {
    await give(lesser, LESSER, APPROVES);
    expect((await setRoles(friend.userId, [LATER])).status).toBe(200);
    await give(friend);
    await give(lesser, LESSER, LATER);
    expect(issuesOf(await setRoles(friend.userId, [APPROVES]))).toEqual([
      `roleIds.${APPROVES}:exceeds_own_rights`,
    ]);
  });

  it('who could publish the workflow as their own hands its roles out; a data source needs a role', async () => {
    await give(lesser, PUBLISHER);
    for (const id of [OPENS['a workflow with a button'], APPROVES, LATER]) {
      expect((await setRoles(friend.userId, [id])).status).toBe(200);
      await give(friend);
    }
    expect(issuesOf(await setRoles(friend.userId, [OPENS['a data source']]))).toEqual([
      `roleIds.${OPENS['a data source']}:exceeds_own_rights`,
    ]);
  });

  it('the invitation of somebody who lost the role since is not accepted', async () => {
    const id = OPENS['a data source'];
    await give(lesser, LESSER, id);
    const email = `${unique('later')}@example.test`;
    const made = await as(lesser, 'members.invite', { email, roleIds: [id] });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    // By a write that cancels nothing, so that the acceptance is what is asked.
    await give(lesser, LESSER);
    const session = await signInAs(email, w.host);
    const res = await app.fetch(
      new Request(`https://${w.host}/api/auth/organization/accept-invitation`, {
        method: 'POST',
        headers: {
          origin: `https://${w.host}`,
          'content-type': 'application/json',
          cookie: session.cookie,
        },
        body: JSON.stringify({ invitationId: made.data.id }),
      }),
    );
    expect(res.status).toBe(400);
    const people = await as<{ members: { email: string }[] }>(lesser, 'members.list');
    expect(people.data.members.map((m) => m.email)).not.toContain(email);
  });

  it('is what the data source is given by', () => {
    const roles = [OPENS['a data source']];
    expect(dataSourceKept({ roles }, roles, ['datasources.core'])).toBe(true);
    expect(dataSourceKept({ roles }, [LESSER], ['datasources.core'])).toBe(false);
  });
});

// ---------- units and groups ----------

describe.each(Object.keys(MOVE_WAYS))('%s', (name) => {
  const way = MOVE_WAYS[name] as MoveWay;
  const state = async () => [
    await getMembership(w.db, friend.userId),
    await getMembership(w.db, w.members.viewer.userId),
    (await listOrgUnits(w.db)).map((u) => [u.id, u.parentId]),
    await mapStored(),
  ];

  it.each(VARIABLES)('by a rule over %s', async (variable) => {
    const moves = way.moves.includes(variable);
    await give(friend, BY[variable]);
    await way.ready?.();
    const before = await state();
    const res = await way.call(lesser);
    expect(res.status, JSON.stringify(res.data)).toBe(moves ? 422 : 200);
    if (!moves) return;
    expect(issuesOf(res)).toEqual([`${way.path}:exceeds_own_rights`]);
    expect(await state()).toEqual(before);
    // The same rule of one's own stands for one's own units: it does not count.
    await give(lesser, LESSER, BY[variable]);
    expect((await way.call(lesser)).status).toBe(422);
    // Who holds the right on every record may.
    await give(lesser, READS_ALL);
    const done = await way.call(lesser);
    expect(done.status, JSON.stringify(done.data)).toBe(200);
  });
});

// The same role, or the same rule, is another one for somebody who is elsewhere: so the order of a
// move and a role makes no difference.
describe('a role over units, groups or colleagues', () => {
  const FROM = 'user.orgUnits';
  const exceeds = (id: string) => [`roleIds.${id}:exceeds_own_rights`];
  const PLACES: [string, Variable, object[], object[], boolean][] = [
    ['the same unit', FROM, [{}], [{}], true],
    ['no unit', FROM, [{}], [], true],
    ['another unit', FROM, [], [{}], false],
    ['the same unit and those below', 'user.orgUnitsBelow', [{}], [{}], true],
    [
      'those below, the giver without',
      'user.orgUnitsBelow',
      [{ includeBelow: false }],
      [{}],
      false,
    ],
    [
      'the same primary unit',
      'user.primaryOrgUnit',
      [{ isPrimary: true }],
      [{ isPrimary: true }],
      true,
    ],
    ['a primary unit, the giver none', 'user.primaryOrgUnit', [{}], [{ isPrimary: true }], false],
    ['colleagues of the same unit', COLLEAGUES, [{}], [{}], true],
    ['colleagues of a unit below', COLLEAGUES, [{}], [{ below: true }], true],
    ['colleagues of a unit above', COLLEAGUES, [{ below: true }], [{}], false],
  ];
  it.each(PLACES)('to somebody in %s', async (_place, variable, mine, theirs, given) => {
    await below(north);
    const viewer = w.members.viewer;
    // Somebody else is there, so that the unit has colleagues to see.
    await placed(viewer.userId, { orgUnitId: north });
    const at = (units: object[]) =>
      units.map(({ below: under, ...unit }: { below?: true }) => ({
        orgUnitId: under ? child.id : north,
        ...unit,
      }));
    await placed(lesser.userId, ...at(mine));
    await placed(friend.userId, ...at(theirs));
    await give(lesser, LESSER, BY[variable]);
    const res = await setRoles(friend.userId, [BY[variable]]);
    expect(res.status, JSON.stringify(res.data)).toBe(given ? 200 : 422);
    if (!given) expect(issuesOf(res)).toEqual(exceeds(BY[variable]));
    // Taking it away is judged the same.
    await give(friend, BY[variable]);
    expect((await setRoles(friend.userId, [])).status).toBe(given ? 200 : 422);
    // Who holds the right on every record gives it anywhere.
    await give(friend);
    await give(lesser, READS_ALL);
    expect((await setRoles(friend.userId, [BY[variable]])).status).toBe(200);
  });

  it('a link beside one is judged with it, by hand and in the map', async () => {
    await give(lesser, LESSER, COMPANIES, LINKS);
    await give(friend, COMPANIES);
    await setGroupMembers(w.db, actor, team, [friend.userId, w.members.viewer.userId]);
    expect(issuesOf(await setRoles(friend.userId, [COMPANIES, LINKS]))).toEqual(exceeds(LINKS));
    const companies = roleEntry(inDirectory, COMPANIES);
    const links = roleEntry(inDirectory, LINKS);
    await map(companies);
    expect(issuesOf(await setMap(companies, links))).toEqual(exceeds(LINKS));
    expect(await mapStored()).toHaveLength(1);
    await map(companies, links);
    expect(issuesOf(await setMap(companies))).toEqual(exceeds(LINKS));
  });

  it('taking the role, moving its holder and giving it back is refused at the last step', async () => {
    const id = BY[COLLEAGUES];
    const boss = w.members.viewer.userId;
    await give(lesser, LESSER, id);
    await give(friend, id);
    expect((await setGroup(lesser, friend.userId, boss)).status).toBe(422);
    expect((await setRoles(friend.userId, [])).status).toBe(200);
    expect((await setGroup(lesser, friend.userId, boss)).status).toBe(200);
    expect(issuesOf(await setRoles(friend.userId, [id]))).toEqual(exceeds(id));
  });

  it('while the directory gives units nobody knows where: only who holds the right on every record', async () => {
    const id = BY[FROM];
    await give(lesser, LESSER, id);
    const invite = () =>
      as(lesser, 'members.invite', { email: `${unique('unit')}@example.test`, roleIds: [id] });
    expect((await invite()).status).toBe(200);
    await map(unitEntry(inDirectory, north));
    expect(issuesOf(await setRoles(friend.userId, [id]))).toEqual(exceeds(id));
    expect(issuesOf(await invite())).toEqual(exceeds(id));
    expect(issuesOf(await as(lesser, 'signin.ssoSave', connection([id])))).toEqual(exceeds(id));
    await map();
    expect((await setRoles(friend.userId, [id])).status).toBe(200);
  });
});

describe('moving a member', () => {
  it('is free while no role of theirs names a unit or a group', async () => {
    await give(friend, ROLE_IDS.viewer);
    expect((await setUnits(lesser, friend.userId, [{ orgUnitId: north }], [team])).status).toBe(
      200,
    );
  });

  it('is refused to oneself as well', async () => {
    await give(lesser, LESSER, BY['user.orgUnits']);
    const res = await setUnits(lesser, lesser.userId, [{ orgUnitId: north }]);
    expect(issuesOf(res)).toEqual(['userId:exceeds_own_rights']);
  });

  it('that changes nothing is no move', async () => {
    await give(friend, ...Object.values(BY));
    await placed(friend.userId, { orgUnitId: north });
    expect((await setUnits(lesser, friend.userId, [{ orgUnitId: north }], [])).status).toBe(200);
    await below(north);
    expect((await moveChild(lesser, north)).status).toBe(200);
  });

  it('a token of the directory feed is none for a lesser admin while the map gives units', async () => {
    // They hold the very role: `covers` is satisfied, their units are not everybody's.
    await give(lesser, LESSER, BY['user.orgUnits']);
    await map(unitEntry(inDirectory, north));
    const refused = await as(lesser, 'signin.scimTokenCreate', { name: 'mine' });
    expect(issuesOf(refused)).toEqual([`roleIds.${BY['user.orgUnits']}:exceeds_own_rights`]);
    // Its holder takes roles from people anywhere, so the same rule of one's own never counts.
    await map();
    await give(lesser, LESSER);
    expect((await as(lesser, 'signin.scimTokenCreate', { name: 'mine' })).status).toBe(200);
    await endTokens();
  });
});
