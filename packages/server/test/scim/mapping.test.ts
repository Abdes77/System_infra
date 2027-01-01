// T12ES13: what the groups of the directory give their members (docs/design/part-12.md 2.22; SPEC
// Q12.62): `signin.directoryGroups`, `directoryMapGet`, `directoryMapSet` and the recomputation of
// `src/scim/mapping.ts` after each change of the directory and of the map. Workspace `a` has the
// directory; `small` another one, whose members may have two roles and two units.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import {
  getMembership,
  listGroups,
  listOrgUnits,
  saveOrgUnit,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { isMember } from '../../src/auth/index.ts';
import { recomputeMembers } from '../../src/scim/mapping.ts';
import { revokeScimToken } from '../../src/scim/tokens.ts';
import { saveSsoConnection } from '../../src/sso/connections.ts';
import { ensureMembership } from '../../src/sso/membership.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { crmWorkspace, LIMITED_ROLE, ROLE_IDS } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { rows, sql } from '../sso/support.ts';
import {
  accessOf,
  actor,
  clientOf,
  type Directory,
  directoryWorkspace,
  type Entry,
  GROUP,
  issuesOf,
  type Person,
  roleEntry,
  USER,
  unit,
  unitEntry,
  userGroup,
  userGroupEntry,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const { sales, viewer, admin } = ROLE_IDS;
const NOTHING = { roles: [], units: [], groups: [] };
const app = testApp();
const { ask, person, group, patchGroup, active, call, setMap } = clientOf(app);
let a: Directory;
let small: Directory;

beforeAll(async () => {
  [a, small] = await Promise.all([directoryWorkspace(['signin.sso']), directoryWorkspace()]);
  await sql(
    `insert into platform.tenant_overrides (tenant_id, limits)
     values ($1::uuid, '{"roles.perUser": 2, "org.unitsPerUser": 2}'::jsonb)`,
    [small.tenantId],
  );
}, 180_000);

beforeEach(async () => {
  await rows(a, 'delete from tenant.directory_group_map where tenant_id = $1::uuid');
});

const add = (w: Directory, groupId: string, ...people: Person[]) =>
  patchGroup(w, groupId, {
    op: 'add',
    path: 'members',
    value: people.map((p) => ({ value: p.id })),
  });
const remove = (w: Directory, groupId: string, who: Person) =>
  patchGroup(w, groupId, { op: 'remove', path: `members[value eq "${who.id}"]` });
/** Every role the person was ever given, also for a moment. */
const rolesEverGiven = async (w: Directory, userId: string) =>
  (
    await rows<{ role: string }>(
      w,
      `select distinct jsonb_array_elements_text(detail -> 'after') as role from tenant.audit_log
        where tenant_id = $1::uuid and action = 'roles.assign' and object_id = $2`,
      [userId],
    )
  ).map((r) => r.role);
const auditCount = async (w: Directory) =>
  (
    await rows<{ n: number }>(
      w,
      `select count(*)::int as n from tenant.audit_log
        where tenant_id = $1::uuid and action in ('roles.assign', 'org_membership.set')`,
    )
  )[0]?.n;

describe('the members of a mapped group', () => {
  it('get its role, unit and user group, and lose exactly these when they leave', async () => {
    const [north, team] = [await unit(a), await userGroup(a)];
    const g = await group(a);
    const other = await group(a);
    await setMap(
      a,
      roleEntry(g.id, sales),
      unitEntry(g.id, north),
      userGroupEntry(g.id, team),
      roleEntry(other.id, viewer),
      roleEntry(other.id, sales),
    );
    const anna = await person(a);
    expect(await accessOf(a, anna.userId)).toEqual(NOTHING);
    await add(a, g.id, anna);
    expect(await accessOf(a, anna.userId)).toEqual({
      roles: [sales],
      units: [north],
      groups: [team],
    });
    expect((await getMembership(a.db, anna.userId)).units).toEqual([
      { orgUnitId: north, isPrimary: true, includeBelow: true },
    ]);
    const audit = await rows<{ action: string; actor_user_id: null; request_id: string }>(
      a,
      `select action, actor_user_id, request_id from tenant.audit_log
        where tenant_id = $1::uuid and object_id = $2 order by at, id`,
      [anna.userId],
    );
    const by = { actor_user_id: null, request_id: `scim:${a.token.id}` };
    expect(audit).toEqual([
      { action: 'roles.assign', ...by },
      { action: 'org_membership.set', ...by },
    ]);

    // Also in a second group that gives the same role: leaving one keeps what the other gives.
    await add(a, other.id, anna);
    expect((await accessOf(a, anna.userId)).roles).toEqual([sales, viewer].sort());
    await remove(a, g.id, anna);
    expect(await accessOf(a, anna.userId)).toEqual({
      ...NOTHING,
      roles: [sales, viewer].sort(),
    });
    await remove(a, other.id, anna);
    expect(await accessOf(a, anna.userId)).toEqual(NOTHING);
  });

  it('follow each way the directory writes a list, and the deletion of the group', async () => {
    const [anna, bo] = [await person(a), await person(a)];
    const g = await group(a, [anna]);
    await setMap(a, roleEntry(g.id, sales));
    const rolesOf = async () => [
      (await accessOf(a, anna.userId)).roles,
      (await accessOf(a, bo.userId)).roles,
    ];
    expect(await rolesOf()).toEqual([[sales], []]);
    const members = [{ value: bo.id }];
    await patchGroup(a, g.id, { op: 'replace', path: 'members', value: members });
    expect(await rolesOf()).toEqual([[], [sales]]);
    const whole = { schemas: [GROUP], displayName: 'x' };
    await ask(a, 'PUT', `/Groups/${g.id}`, 200, { ...whole, members: [{ value: anna.id }] });
    expect(await rolesOf()).toEqual([[sales], []]);
    await ask(a, 'DELETE', `/Groups/${g.id}`, 204);
    expect(await rolesOf()).toEqual([[], []]);
    // The kind is still the directory's to decide: only the administrator changes the map.
    const { data } = await call<{ entries: Entry[] }>(a, 'signin.directoryMapGet');
    expect(data.entries).toEqual([roleEntry(g.id, sales)]);
  });

  it('have the unit with the first code as their primary one', async () => {
    const [none, second, first] = [await unit(a), await unit(a, 'B2'), await unit(a, 'B1')];
    const anna = await person(a);
    const g = await group(a, [anna]);
    await setMap(a, ...[none, second, first].map((id) => unitEntry(g.id, id)));
    const { units } = await getMembership(a.db, anna.userId);
    expect(units.filter((u) => u.isPrimary).map((u) => u.orgUnitId)).toEqual([first]);
    expect(units.map((u) => u.orgUnitId).sort()).toEqual([none, second, first].sort());
  });

  it('lose all when deactivated, and have it again when reactivated', async () => {
    const [north, team] = [await unit(a), await userGroup(a)];
    const anna = await person(a);
    const g = await group(a, [anna]);
    await setMap(a, roleEntry(g.id, sales), unitEntry(g.id, north), userGroupEntry(g.id, team));
    const all = { roles: [sales], units: [north], groups: [team] };
    expect(await accessOf(a, anna.userId)).toEqual(all);
    await active(a, anna, false);
    expect(await accessOf(a, anna.userId)).toEqual(NOTHING);
    // Nothing the map or the group does reaches someone who is out.
    await setMap(a, roleEntry(g.id, viewer), unitEntry(g.id, north), userGroupEntry(g.id, team));
    await setMap(a, roleEntry(g.id, sales), unitEntry(g.id, north), userGroupEntry(g.id, team));
    expect(await accessOf(a, anna.userId)).toEqual(NOTHING);
    await active(a, anna, true);
    expect(await accessOf(a, anna.userId)).toEqual(all);
  });
});

describe('what the directory does not decide', () => {
  it('a kind that is not mapped stays as it is', async () => {
    const [north, south, team] = [await unit(a), await unit(a), await userGroup(a)];
    const anna = await person(a);
    await setUserRoles(a.db, actor, anna.userId, [viewer]);
    const byHand = [{ orgUnitId: north, isPrimary: false, includeBelow: false }];
    await setMembership(a.db, actor, anna.userId, byHand);
    const g = await group(a);
    // User groups only: roles and units, with every setting of theirs, are the administrator's.
    await setMap(a, userGroupEntry(g.id, team));
    await add(a, g.id, anna);
    expect(await getMembership(a.db, anna.userId)).toEqual({ units: byHand, groupIds: [team] });
    expect((await accessOf(a, anna.userId)).roles).toEqual([viewer]);
    // Units only.
    await setMap(a, unitEntry(g.id, south));
    expect(await accessOf(a, anna.userId)).toEqual({
      roles: [viewer],
      units: [south],
      groups: [team],
    });
    await remove(a, g.id, anna);
    expect(await accessOf(a, anna.userId)).toEqual({ ...NOTHING, roles: [viewer], groups: [team] });
  });

  it('a member an administrator added is never touched', async () => {
    const [north, team] = [await unit(a), await userGroup(a)];
    const { userId } = a.members.viewer;
    await setMembership(a.db, actor, userId, [{ orgUnitId: north }], { groupIds: [team] });
    const before = await accessOf(a, userId);
    expect(before).toEqual({ roles: [viewer], units: [north], groups: [team] });
    const anna = await person(a);
    const g = await group(a, [anna]);
    await setMap(a, roleEntry(g.id, sales), unitEntry(g.id, north), userGroupEntry(g.id, team));
    await remove(a, g.id, anna);
    await setMap(a, roleEntry(g.id, viewer), userGroupEntry(g.id, await userGroup(a)));
    await recomputeMembers(a.db, actor, 'all');
    await recomputeMembers(a.db, actor, { by: 'user_id', ids: [userId] });
    expect(await accessOf(a, userId)).toEqual(before);
    expect((await accessOf(a, a.members.admin.userId)).roles).toEqual([admin]);
  });

  it('someone an administrator removed gets nothing, until they are a member again', async () => {
    const anna = await person(a);
    const g = await group(a);
    await setMap(a, roleEntry(g.id, sales));
    expect((await call(a, 'members.remove', { userId: anna.userId })).status).toBe(200);
    await add(a, g.id, anna);
    expect(await accessOf(a, anna.userId)).toEqual(NOTHING);
    expect(await isMember(a.tenantId, anna.userId)).toBe(false);

    // Their invitation names a role; the directory, not the invitation, decides roles.
    const invited = await call<{ id: string }>(a, 'members.invite', {
      email: anna.userName,
      roleIds: [admin],
    });
    expect(invited.status).toBe(200);
    const session = await signInAs(anna.userName, a.host, app);
    const accepted = await app.fetch(
      new Request(`https://${a.host}/api/auth/organization/accept-invitation`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: session.cookie,
          origin: `https://${a.host}`,
        },
        body: JSON.stringify({ invitationId: invited.data.id }),
      }),
    );
    expect(accepted.status, await accepted.clone().text()).toBe(200);
    expect(await isMember(a.tenantId, anna.userId)).toBe(true);
    expect((await accessOf(a, anna.userId)).roles).toEqual([sales]);
    expect(await rolesEverGiven(a, anna.userId)).toEqual([sales]);
  });
});

describe('a person who was a member before the directory made them', () => {
  it('has what the directory says from then on, of the mapped kinds only', async () => {
    const g = await group(a);
    await setMap(a, roleEntry(g.id, sales));
    const w = a.mover;
    const north = await unit(a);
    await setMembership(a.db, actor, w.userId, [{ orgUnitId: north }]);
    const domain = w.email.split('@')[1];
    await rows(
      a,
      `insert into tenant.sso_domains (tenant_id, domain, token, verified_at)
       values ($1::uuid, $2, 'token', now())`,
      [domain],
    );
    expect((await accessOf(a, w.userId)).roles).toEqual([viewer]);
    const made = await person(a, w.email);
    expect(made.userId).toBe(w.userId);
    expect(await accessOf(a, w.userId)).toEqual({ ...NOTHING, units: [north] });
  });
});

describe('a change of the map', () => {
  it('is recomputed for everyone the directory manages', async () => {
    const [anna, bo] = [await person(a), await person(a)];
    const [one, two] = [await group(a, [anna]), await group(a, [anna, bo])];
    const roles = async () => [
      (await accessOf(a, anna.userId)).roles,
      (await accessOf(a, bo.userId)).roles,
    ];
    await setMap(a, roleEntry(one.id, sales), roleEntry(two.id, viewer));
    expect(await roles()).toEqual([[sales, viewer].sort(), [viewer]]);
    await setMap(a, roleEntry(one.id, sales));
    expect(await roles()).toEqual([[sales], []]);
    // A kind the map does not name any more is left as it is.
    await setMap(a);
    expect(await roles()).toEqual([[sales], []]);
  });

  it('is stored, audited with the difference and answered; the same map writes nothing', async () => {
    const north = await unit(a);
    const g = await group(a, [], 'Every kind');
    const entries = [unitEntry(g.id, north), roleEntry(g.id, sales)];
    await setMap(a, entries[0] as Entry);
    const twice = [...entries, { ...(entries[1] as Entry), groupId: g.id.toUpperCase() }];
    const set = await call<{ entries: Entry[] }>(a, 'signin.directoryMapSet', { entries: twice });
    expect(set.data).toEqual({ entries });
    expect((await call(a, 'signin.directoryMapGet')).data).toEqual({ entries });
    const auditOf = () =>
      rows<{ detail: object; actor: string }>(
        a,
        `select detail, actor_user_id::text as actor from tenant.audit_log
          where tenant_id = $1::uuid and action = 'directory.map_set' order by at, id`,
      );
    const audit = await auditOf();
    expect(audit.at(-1)).toEqual({
      detail: { added: [entries[1]], removed: [] },
      actor: a.members.admin.userId,
    });
    await setMap(a, ...entries);
    expect(await auditOf()).toHaveLength(audit.length);

    const { data } = await call<{ groups: { id: string }[] }>(a, 'signin.directoryGroups');
    expect(data.groups.find((x) => x.id === g.id)).toEqual({
      id: g.id,
      displayName: 'Every kind',
      externalId: null,
      members: 0,
    });
  });

  it('is refused whole for a group or target the workspace does not have', async () => {
    const [north, gone, team] = [await unit(a), await unit(a), await userGroup(a)];
    const [{ version = 0 } = {}] = (await listOrgUnits(a.db)).filter((u) => u.id === gone);
    const archived = { parentId: null, kind: 'branch', name: { en: 'x' }, archived: true };
    await saveOrgUnit(a.db, actor, { ...archived, id: gone, version });
    const g = await group(a);
    const theirs = await group(small);
    const valid = roleEntry(g.id, sales);
    await setMap(a, valid);
    const cases: [Entry, string][] = [
      [roleEntry(theirs.id, sales), 'entries.1.groupId:unknown_group'],
      [roleEntry('x', sales), 'entries.1.groupId:unknown_group'],
      [roleEntry(g.id, newId()), 'entries.1.targetId:unknown_target'],
      [roleEntry(g.id, north), 'entries.1.targetId:unknown_target'],
      [unitEntry(g.id, await unit(small)), 'entries.1.targetId:unknown_target'],
      [unitEntry(g.id, gone), 'entries.1.targetId:unknown_target'],
      [unitEntry(g.id, team), 'entries.1.targetId:unknown_target'],
      [userGroupEntry(g.id, await userGroup(small)), 'entries.1.targetId:unknown_target'],
      [userGroupEntry(g.id, 'x'), 'entries.1.targetId:unknown_target'],
    ];
    for (const [entry, issue] of cases) {
      const r = await call(a, 'signin.directoryMapSet', { entries: [valid, entry] });
      expect([r.status, issuesOf(r)], issue).toEqual([422, [issue]]);
    }
    const many = Array.from({ length: 501 }, () => valid);
    const r = await call(a, 'signin.directoryMapSet', { entries: many });
    expect([r.status, issuesOf(r)]).toEqual([422, ['entries:too_many']]);
    expect((await call(a, 'signin.directoryMapGet')).data).toEqual({ entries: [valid] });
  });

  it('needs manageMembers, the feature, and for the write a fresh sign-in', async () => {
    const none = await crmWorkspace(await seedPlan(['core']));
    const old = await signInAs(a.members.admin.email, a.host);
    const token = decodeURIComponent(/session_token=([^;]+)/.exec(old.cookie)?.[1] ?? '');
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth.session set authenticated_at = now() - interval '2 hours',
                                 created_at = now() - interval '2 hours' where token = $1`,
        [token.split('.')[0]],
      ),
    );
    for (const [path, input] of [
      ['signin.directoryGroups', undefined],
      ['signin.directoryMapGet', undefined],
      ['signin.directoryMapSet', { entries: [] }],
    ] as const) {
      expect((await call(a, path, input, a.members.viewer.session)).status, path).toBe(403);
      const off = await app.as(none.members.admin.session, none.host).call(path, input);
      expect(off.status, path).toBe(404);
      const stale = await call(a, path, input, old);
      if (path !== 'signin.directoryMapSet') expect(stale.status).toBe(200);
      else expect([stale.status, stale.data.code]).toEqual([403, 'SIGNIN_REQUIRED']);
    }
  });
});

describe('limits and targets that are gone', () => {
  it('a member has at most what the limits allow, units by code', async () => {
    const units = [await unit(small, 'C3'), await unit(small, 'C1'), await unit(small, 'C2')];
    const anna = await person(small);
    const [one, two] = [await group(small, [anna]), await group(small, [anna])];
    // The roles of one group are checked as those of one member are.
    const three = [sales, viewer, LIMITED_ROLE];
    const over = await call(small, 'signin.directoryMapSet', {
      entries: three.map((id) => roleEntry(one.id, id)),
    });
    expect([over.status, issuesOf(over)]).toEqual([422, ['roleIds:out_of_range']]);
    await setMap(
      small,
      roleEntry(one.id, sales),
      roleEntry(one.id, viewer),
      roleEntry(two.id, LIMITED_ROLE),
      ...units.map((id) => unitEntry(two.id, id)),
    );
    expect(await accessOf(small, anna.userId)).toEqual({
      roles: [...three].sort().slice(0, 2),
      units: [units[1], units[2]],
      groups: [],
    });
  });

  it('an archived unit is not given any more, and kept by those who have it', async () => {
    const [anna, bo] = [await person(a), await person(a)];
    const north = await unit(a);
    const g = await group(a, [anna]);
    await setMap(a, unitEntry(g.id, north));
    const [{ version = 0 } = {}] = (await listOrgUnits(a.db)).filter((u) => u.id === north);
    const archived = { parentId: null, kind: 'branch', name: { en: 'x' }, archived: true };
    await saveOrgUnit(a.db, actor, { ...archived, id: north, version });
    await add(a, g.id, bo);
    expect((await accessOf(a, anna.userId)).units).toEqual([north]);
    expect((await accessOf(a, bo.userId)).units).toEqual([]);
  });

  it('a role the configuration no longer defines is not given', async () => {
    const anna = await person(a);
    const g = await group(a, [anna]);
    await setMap(a, roleEntry(g.id, sales));
    await rows(
      a,
      `insert into tenant.directory_group_map (tenant_id, group_id, target_kind, target_id)
       values ($1::uuid, $2::uuid, 'role', $3::uuid)`,
      [g.id, newId()],
    );
    await recomputeMembers(a.db, actor, 'all');
    expect((await accessOf(a, anna.userId)).roles).toEqual([sales]);
  });
});

describe('doing it again', () => {
  /** What a failure after the write of the directory's rows leaves: access that does not follow. */
  const spoil = (who: Person) => setUserRoles(a.db, actor, who.userId, [admin]);

  it('finishes what a failure left, whichever request it was', async () => {
    const [anna, bo] = [await person(a), await person(a)];
    const g = await group(a, [anna]);
    await setMap(a, roleEntry(g.id, sales));
    const names = { schemas: [GROUP], displayName: g.displayName };
    const requests: [string, () => Promise<unknown>][] = [
      ['an addition', () => add(a, g.id, anna)],
      ['a removal', () => remove(a, g.id, bo)],
      [
        'a whole list',
        () => ask(a, 'PUT', `/Groups/${g.id}`, 200, { ...names, members: [{ value: anna.id }] }),
      ],
      ['the same map', () => setMap(a, roleEntry(g.id, sales))],
    ];
    for (const [name, request] of requests) {
      await spoil(anna);
      await spoil(bo);
      await request();
      expect((await accessOf(a, anna.userId)).roles, name).toEqual([sales]);
      expect((await accessOf(a, bo.userId)).roles, name).toEqual([]);
    }
    for (const [name, request] of [
      ['active: true', () => active(a, anna, true)],
      [
        'the create',
        () => ask(a, 'POST', '/Users', 409, { schemas: [USER], userName: anna.userName }),
      ],
    ] as const) {
      await spoil(anna);
      await request();
      expect((await accessOf(a, anna.userId)).roles, name).toEqual([sales]);
    }
    await ask(a, 'DELETE', `/Groups/${g.id}`, 204);
    await spoil(anna);
    await ask(a, 'DELETE', `/Groups/${g.id}`, 404);
    expect((await accessOf(a, anna.userId)).roles).toEqual([]);
  });

  it('writes nothing for who has it already', async () => {
    const anna = await person(a);
    const g = await group(a, [anna]);
    await setMap(a, roleEntry(g.id, sales), unitEntry(g.id, await unit(a)));
    const before = await auditCount(a);
    await recomputeMembers(a.db, actor, 'all');
    await setMap(
      a,
      ...(await call<{ entries: Entry[] }>(a, 'signin.directoryMapGet')).data.entries,
    );
    expect(await auditCount(a)).toBe(before);
  });

  it('ends as the directory says when changes come at once', async () => {
    const people = [await person(a), await person(a), await person(a)];
    const [north, team] = [await unit(a), await userGroup(a)];
    const g = await group(a, people);
    const map = [roleEntry(g.id, sales), unitEntry(g.id, north), userGroupEntry(g.id, team)];
    for (let round = 0; round < 4; round += 1) {
      const [first, second, third] = people as [Person, Person, Person];
      await Promise.all([
        setMap(a, ...(round % 2 === 0 ? [] : [roleEntry(g.id, viewer)]), ...map),
        remove(a, g.id, first),
        active(a, second, round % 2 !== 0),
        patchGroup(a, g.id, { op: 'add', path: 'members', value: [{ value: third.id }] }),
      ]);
      const roles = round % 2 === 0 ? [sales] : [sales, viewer].sort();
      const all = { roles, units: [north], groups: [team] };
      expect(await accessOf(a, first.userId), `round ${round}`).toEqual(NOTHING);
      expect(await accessOf(a, second.userId)).toEqual(round % 2 === 0 ? NOTHING : all);
      expect(await accessOf(a, third.userId)).toEqual(all);
      await add(a, g.id, first);
    }
    expect(
      (await listGroups(a.db, { withMembers: true })).find((x) => x.id === team)?.memberIds,
    ).toHaveLength(3);
  });

  /**
   * Recomputes everyone while another transaction holds `lock`; once the recomputation waits for it,
   * runs `meanwhile` and lets it go on.
   */
  async function recomputedBeside(
    lock: string,
    params: unknown[],
    meanwhile: () => Promise<unknown>,
  ): Promise<void> {
    let done: Promise<void> | undefined;
    await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      await c.query(lock, params);
      const [{ pid } = {}] = (await c.query('select pg_backend_pid() as pid')) as {
        pid?: number;
      }[];
      done = recomputeMembers(a.db, actor, 'all');
      const waiting = () =>
        withConn('admin', 'tenant', (other) =>
          other.query('select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))', [
            pid,
          ]),
        );
      await expect.poll(async () => (await waiting()).length, { timeout: 4000 }).toBeGreaterThan(0);
      await meanwhile();
      await c.query('commit');
    });
    await done;
  }
  const clearMap = () =>
    rows(a, 'delete from tenant.directory_group_map where tenant_id = $1::uuid');

  it('a kind taken out of the map while the people are read is not taken from them', async () => {
    const [north, team] = [await unit(a), await userGroup(a)];
    const anna = await person(a);
    const g = await group(a, [anna]);
    await setMap(a, roleEntry(g.id, sales), unitEntry(g.id, north), userGroupEntry(g.id, team));
    const all = { roles: [sales], units: [north], groups: [team] };
    // Each table is read after the map: whichever the map goes away before, she keeps what she has.
    for (const table of ['directory_group_members', 'user_roles', 'org_units', 'user_groups']) {
      await setMap(a, roleEntry(g.id, sales), unitEntry(g.id, north), userGroupEntry(g.id, team));
      await recomputedBeside(`lock table tenant.${table} in access exclusive mode`, [], clearMap);
      expect(await accessOf(a, anna.userId), table).toEqual(all);
    }
  });

  it('what is changed by hand while others are written stays, of a kind not mapped', async () => {
    const [north, team] = [await unit(a), await userGroup(a)];
    const people = [await person(a), await person(a)];
    const g = await group(a, people);
    const last = people.map((p) => p.userId).sort()[1] as string;
    const lock = `select 1 from tenant.user_groups
      where tenant_id = $1::uuid and id = $2::uuid for update`;
    const map = (kind: string, target: string) =>
      rows(
        a,
        `insert into tenant.directory_group_map (tenant_id, group_id, target_kind, target_id)
         values ($1::uuid, $2::uuid, $3, $4::uuid)`,
        [g.id, kind, target],
      );
    // The first one's write waits for the user group; the last one was read together with them.
    await map('user_group', team);
    await recomputedBeside(lock, [a.tenantId, team], () =>
      rows(
        a,
        `insert into tenant.user_org_units (tenant_id, user_id, org_unit_id, is_primary, include_below)
         values ($1::uuid, $2::uuid, $3::uuid, true, false)`,
        [last, north],
      ),
    );
    expect(await getMembership(a.db, last)).toEqual({
      units: [{ orgUnitId: north, isPrimary: true, includeBelow: false }],
      groupIds: [team],
    });

    // The map goes away and an administrator gives a role: neither kind is the directory's any more.
    const crew = await userGroup(a);
    await clearMap();
    await map('user_group', crew);
    await map('role', sales);
    await recomputedBeside(lock, [a.tenantId, crew], async () => {
      await clearMap();
      await setUserRoles(a.db, actor, last, [viewer]);
    });
    expect(await accessOf(a, last)).toEqual({ roles: [viewer], units: [north], groups: [team] });
  });

  it('someone the directory manages who joins by single sign-on has what it says', async () => {
    const anna = await person(small);
    const g = await group(small, [anna]);
    await setMap(small, roleEntry(g.id, sales));
    expect((await call(small, 'members.remove', { userId: anna.userId })).status).toBe(200);
    // Only while no token is active does a sign-on add members.
    await revokeScimToken(small.db, actor, small.token.id);
    const connection = await saveSsoConnection(
      small.db,
      actor,
      {
        protocol: 'saml',
        name: 'Acme SAML',
        status: 'active',
        saml: {
          entityId: `urn:${unique('idp')}`,
          ssoUrl: 'https://idp.test/saml',
          certificates: [samlTestCredentials().certificate],
        },
        jit: true,
        defaultRoleIds: [admin],
      },
      (roleIds) => [...roleIds],
    );
    expect(await ensureMembership(small.tenantId, anna.userId, connection)).toEqual({
      added: true,
    });
    expect((await accessOf(small, anna.userId)).roles).toEqual([sales]);
    expect(await rolesEverGiven(small, anna.userId)).toEqual([sales]);
  });
});
