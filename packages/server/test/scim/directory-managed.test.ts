// T12ES13: while the tenant's map names a kind, `members.setRoles`, `org.membershipSet` and
// `org.groupMembersSet` refuse a change of that kind by hand for a member the directory manages
// (`directory_managed`; docs/design/part-12.md 2.22, 4.3; SPEC Q12.62). Other members and kinds that
// are not mapped work as before, and `members.list` shows who is managed.
import { closeConnections, withConn } from '@erp/db/testing';
import { setGroupMembers, setMembership, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { rows, sql } from '../sso/support.ts';
import {
  accessOf,
  actor,
  clientOf,
  type Directory,
  directoryWorkspace,
  type Entry,
  type GroupBody,
  issuesOf,
  type Person,
  roleEntry,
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

const { sales, viewer } = ROLE_IDS;
const app = testApp();
const { ask, person, group, active, call, setMap, patchGroup } = clientOf(app);
let a: Directory;
let anna: Person;
/** A member an administrator added. */
let byHand: string;
/** The directory's group anna is in. */
let g: GroupBody;
let north: string;
let south: string;
let team: string;
let crew: string;

beforeAll(async () => {
  a = await directoryWorkspace();
  anna = await person(a);
  byHand = a.members.limited.userId;
  g = await group(a, [anna]);
  [north, south] = [await unit(a, 'N1'), await unit(a, 'S1')];
  [team, crew] = [await userGroup(a), await userGroup(a)];
}, 180_000);

beforeEach(async () => {
  await rows(a, 'delete from tenant.directory_group_map where tenant_id = $1::uuid');
  for (const userId of [anna.userId, byHand]) {
    await setUserRoles(a.db, actor, userId, [viewer]);
    await setMembership(a.db, actor, userId, [{ orgUnitId: south }], { groupIds: [crew] });
  }
});

const setRoles = (userId: string, roleIds = [sales]) =>
  call(a, 'members.setRoles', { userId, roleIds });
const setUnits = (userId: string, groupIds?: string[]) =>
  call(a, 'org.membershipSet', {
    userId,
    units: [{ orgUnitId: north, isPrimary: true }],
    ...(groupIds === undefined ? {} : { groupIds }),
  });
const setGroup = (groupId: string, userIds: string[]) =>
  call<{ userIds: string[] }>(a, 'org.groupMembersSet', { groupId, userIds });
const REFUSED = [422, ['userId:directory_managed']];
const REFUSED_LIST = [422, ['userIds:directory_managed']];
const answerOf = (r: { status: number; data: unknown }) => [r.status, issuesOf(r)];
const auditCount = async () =>
  (
    await rows<{ n: number }>(
      a,
      'select count(*)::int as n from tenant.audit_log where tenant_id = $1::uuid',
    )
  )[0]?.n;

describe('a mapped kind is refused for a member the directory manages', () => {
  it('members.setRoles', async () => {
    await setMap(a, roleEntry(g.id, viewer));
    const before = await auditCount();
    expect(answerOf(await setRoles(anna.userId))).toEqual(REFUSED);
    expect(answerOf(await setRoles(anna.userId, []))).toEqual(REFUSED);
    expect((await accessOf(a, anna.userId)).roles).toEqual([viewer]);
    expect(await auditCount()).toBe(before);
    // Units and groups are not mapped, and nobody else is concerned.
    expect((await setUnits(anna.userId, [team])).status).toBe(200);
    expect((await setRoles(byHand)).status).toBe(200);
    expect((await accessOf(a, byHand)).roles).toEqual([sales]);
  });

  it('org.membershipSet, of units', async () => {
    await setMap(a, unitEntry(g.id, south));
    const before = await auditCount();
    expect(answerOf(await setUnits(anna.userId))).toEqual(REFUSED);
    expect(answerOf(await setUnits(anna.userId, [team]))).toEqual(REFUSED);
    expect(await accessOf(a, anna.userId)).toEqual({
      roles: [viewer],
      units: [south],
      groups: [crew],
    });
    expect(await auditCount()).toBe(before);
    expect((await setRoles(anna.userId)).status).toBe(200);
    expect((await setGroup(team, [anna.userId])).status).toBe(200);
    expect((await setUnits(byHand, [team])).status).toBe(200);
    expect((await accessOf(a, byHand)).units).toEqual([north]);
  });

  it('org.membershipSet with groups, and org.groupMembersSet, of user groups', async () => {
    await setMap(a, userGroupEntry(g.id, team));
    expect((await accessOf(a, anna.userId)).groups).toEqual([team]);
    const before = await auditCount();
    expect(answerOf(await setUnits(anna.userId, [team, crew]))).toEqual(REFUSED);
    // Put in another group, taken out of their own, by a new list and by an empty one.
    expect(answerOf(await setGroup(crew, [byHand, anna.userId]))).toEqual(REFUSED_LIST);
    expect(answerOf(await setGroup(team, [byHand]))).toEqual(REFUSED_LIST);
    expect(answerOf(await setGroup(team, []))).toEqual(REFUSED_LIST);
    expect((await accessOf(a, anna.userId)).groups).toEqual([team]);
    expect(await auditCount()).toBe(before);
    // Without groups the units are set.
    expect((await setUnits(anna.userId)).status).toBe(200);
    expect(await accessOf(a, anna.userId)).toMatchObject({ units: [north], groups: [team] });
    // Beside her, others come and go.
    const both = await setGroup(team, [byHand, anna.userId]);
    expect([both.status, both.data.userIds]).toEqual([200, [byHand, anna.userId].sort()]);
    expect((await setGroup(team, [anna.userId])).status).toBe(200);
    expect((await setGroup(crew, [])).status).toBe(200);
    expect((await accessOf(a, byHand)).groups).toEqual([]);
  });

  it('nothing is refused without a map, nor for a person the directory deactivated', async () => {
    const all = async (who: string) => [
      (await setRoles(who)).status,
      (await setUnits(who, [crew])).status,
      (await setGroup(team, [who])).status,
      (await setGroup(team, [])).status,
    ];
    expect(await all(anna.userId)).toEqual([200, 200, 200, 200]);
    await setMap(a, roleEntry(g.id, viewer), unitEntry(g.id, south), userGroupEntry(g.id, team));
    const out = await person(a);
    await active(a, out, false);
    // An administrator adds them again: a member the directory does not manage.
    await sql(
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       values (gen_random_uuid(), $1::uuid, $2::uuid, 'member', now())`,
      [a.tenantId, out.userId],
    );
    // `team` holds anna by the map, so the lists name her too.
    expect((await setRoles(out.userId)).status).toBe(200);
    expect((await setUnits(out.userId, [crew])).status).toBe(200);
    expect((await setGroup(team, [anna.userId, out.userId])).status).toBe(200);
    expect((await setGroup(team, [anna.userId])).status).toBe(200);
  });
});

/**
 * Runs `request` up to its write, which waits for rows of `table` this holds; saves the map meanwhile,
 * past the check the request has already made; then lets the write go on.
 */
async function mappedMeanwhile<T>(
  table: 'user_roles' | 'user_org_units' | 'user_group_members',
  entry: Entry,
  request: () => Promise<T>,
): Promise<T> {
  let answer: Promise<T> | undefined;
  await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
    await c.query(`select 1 from tenant.${table} where tenant_id = $1::uuid for update`, [
      a.tenantId,
    ]);
    const [{ pid } = {}] = (await c.query('select pg_backend_pid() as pid')) as { pid?: number }[];
    answer = request();
    const waiting = () =>
      withConn('admin', 'tenant', (other) =>
        // Not an index built concurrently by another file, which waits for every open one.
        other.query(
          `select 1 from pg_locks
            where not granted and locktype <> 'virtualxid' and $1::int = any(pg_blocking_pids(pid))`,
          [pid],
        ),
      );
    await expect.poll(async () => (await waiting()).length, { timeout: 4000 }).toBe(1);
    await rows(
      a,
      `insert into tenant.directory_group_map (tenant_id, group_id, target_kind, target_id)
       values ($1::uuid, $2::uuid, $3, $4::uuid)`,
      [entry.groupId, entry.targetKind, entry.targetId],
    );
    await c.query('commit');
  });
  return answer as Promise<T>;
}

describe('a map saved between the check and the write of a change by hand', () => {
  it.each([
    [
      'members.setRoles',
      'user_roles' as const,
      () => roleEntry(g.id, viewer),
      () => setRoles(anna.userId),
      REFUSED,
    ],
    [
      'org.membershipSet',
      'user_org_units' as const,
      () => unitEntry(g.id, south),
      () => setUnits(anna.userId),
      REFUSED,
    ],
    [
      'org.groupMembersSet',
      'user_group_members' as const,
      () => userGroupEntry(g.id, crew),
      () => setGroup(crew, [byHand]),
      REFUSED_LIST,
    ],
  ])('%s: what the directory says is put back, and the change refused', async (...given) => {
    const [, table, entry, request, refused] = given;
    // As the recomputation of that map found her: with exactly what it gives, so it wrote nothing.
    expect(await accessOf(a, anna.userId)).toEqual({
      roles: [viewer],
      units: [south],
      groups: [crew],
    });
    expect(answerOf(await mappedMeanwhile(table, entry(), request))).toEqual(refused);
    expect(await accessOf(a, anna.userId)).toEqual({
      roles: [viewer],
      units: [south],
      groups: [crew],
    });
  });
});

describe('a change by hand beside one of the directory', () => {
  it('never outlasts what the directory says', async () => {
    const entries = [roleEntry(g.id, viewer), unitEntry(g.id, south), userGroupEntry(g.id, team)];
    for (let round = 0; round < 5; round += 1) {
      await rows(a, 'delete from tenant.directory_group_map where tenant_id = $1::uuid');
      const answers = await Promise.all([
        setMap(a, ...entries),
        setRoles(anna.userId),
        setUnits(anna.userId, [crew]),
        setGroup(team, [byHand]),
      ]);
      for (const r of answers.slice(1)) expect([200, 422]).toContain(r?.status);
      expect(await accessOf(a, anna.userId), `round ${round}`).toEqual({
        roles: [viewer],
        units: [south],
        groups: [team],
      });
    }
  });

  it('a list that would undo what a recomputation wrote meanwhile is put right', async () => {
    await setMap(a, userGroupEntry(g.id, team));
    for (let round = 0; round < 4; round += 1) {
      const bo = await person(a);
      await Promise.all([
        patchGroup(a, g.id, { op: 'add', path: 'members', value: [{ value: bo.id }] }),
        setGroup(team, [anna.userId]),
        setGroup(team, [anna.userId, byHand]),
      ]);
      expect((await accessOf(a, bo.userId)).groups, `round ${round}`).toEqual([team]);
      await ask(a, 'DELETE', `/Users/${bo.id}`, 204);
    }
    // The list itself still replaces those the directory does not manage.
    await setGroupMembers(a.db, actor, team, [anna.userId]);
  });
});

describe('members.list', () => {
  it('shows who the directory manages, mapped or not', async () => {
    const flags = async () => {
      const { data } = await call<{ members: { userId: string; directoryManaged?: boolean }[] }>(
        a,
        'members.list',
      );
      return new Map(data.members.map((m) => [m.userId, m.directoryManaged]));
    };
    const shown = await flags();
    expect(shown.get(anna.userId)).toBe(true);
    expect(shown.get(byHand)).toBe(false);
    expect(shown.get(a.members.admin.userId)).toBe(false);
  });
});
