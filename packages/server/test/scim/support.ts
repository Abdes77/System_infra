// Helpers of the tests of directory groups (groups, mapping, directory-managed): a workspace on the
// CRM template whose directory feed is on, requests as its directory sends them, and what a person
// has in it.
import { newId } from '@erp/db/id';
import { getMembership, getUserRoleIds, saveGroup, saveOrgUnit } from '@erp/permissions/server';
import { expect } from 'vitest';
import { createScimToken } from '../../src/scim/tokens.ts';
import type { TestApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { userOf, verifyDomain } from '../sso/support.ts';

export const USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
export const GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group';
export const PATCH_OP = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
export const actor = { userId: null, staffId: null, requestId: 'scim-groups-test' };

export interface Directory extends Workspace {
  domain: string;
  token: { id: string; token: string };
}
/** A person the directory made: its id of them and the platform's. */
export interface Person {
  id: string;
  userId: string;
  userName: string;
}
export interface GroupBody {
  schemas: string[];
  id: string;
  externalId?: string;
  displayName: string;
  members?: { value: string; $ref: string; display: string; type: string }[];
  meta: { location: string; version: string };
}
export type Entry = { groupId: string; targetKind: string; targetId: string };
export type Refusal = { code?: string; data?: { issues?: { path: string; code: string }[] } };

/** A workspace with the directory feed and org units; `extra` features beside them. */
export async function directoryWorkspace(extra: string[] = []): Promise<Directory> {
  const w = await crmWorkspace(await seedPlan(['core', 'signin.scim', 'org.units', ...extra]));
  const domain = `${unique('d')}.example`;
  await verifyDomain(w, domain);
  return { ...w, domain, token: await createScimToken(w.db, actor, 'directory') };
}

export const patchOf = (...Operations: unknown[]) => ({ schemas: [PATCH_OP], Operations });
export const issuesOf = (r: { data: unknown }) =>
  ((r.data as Refusal).data?.issues ?? []).map((i) => `${i.path}:${i.code}`);

/** The directory and the administrator of a workspace, through `app`. */
export function clientOf(app: TestApp) {
  const send = (w: Directory, method: string, path: string, body?: unknown, headers = {}) =>
    app.fetch(
      new Request(`https://${w.host}/api/scim/v2${path}`, {
        method,
        headers: {
          authorization: `Bearer ${w.token.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/scim+json' }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  /** Sends and expects `status`; the body, or null when it has none. */
  const ask = async <T = GroupBody>(
    w: Directory,
    method: string,
    path: string,
    status: number,
    body?: unknown,
    headers = {},
  ): Promise<T> => {
    const res = await send(w, method, path, body, headers);
    const text = await res.text();
    expect(res.status, `${method} ${path}: ${text}`).toBe(status);
    return (text === '' ? null : JSON.parse(text)) as T;
  };
  const person = async (w: Directory, userName = `${unique('u')}@${w.domain}`): Promise<Person> => {
    const made = await ask(w, 'POST', '/Users', 201, { schemas: [USER], userName, active: true });
    return { id: made.id, userId: (await userOf(userName))?.id as string, userName };
  };
  const group = (w: Directory, members: Person[] = [], displayName = unique('Group')) =>
    ask(w, 'POST', '/Groups', 201, {
      schemas: [GROUP],
      displayName,
      members: members.map((m) => ({ value: m.id })),
    });
  const patchGroup = (w: Directory, id: string, ...operations: unknown[]) =>
    ask(w, 'PATCH', `/Groups/${id}`, 200, patchOf(...operations));
  const active = (w: Directory, who: Person, value: boolean) =>
    ask(w, 'PATCH', `/Users/${who.id}`, 200, patchOf({ op: 'replace', path: 'active', value }));
  const call = <T = Refusal>(
    w: Directory,
    path: string,
    input?: unknown,
    session = w.members.admin.session,
  ) => answer<T>(app.as(session, w.host).call(path, input));
  /** Replaces the map and expects success. */
  const setMap = async (w: Directory, ...entries: Entry[]) => {
    const r = await call(w, 'signin.directoryMapSet', { entries });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
  };
  return { send, ask, person, group, patchGroup, active, call, setMap };
}

export const roleEntry = (groupId: string, targetId: string): Entry => ({
  groupId,
  targetKind: 'role',
  targetId,
});
export const unitEntry = (groupId: string, targetId: string): Entry => ({
  groupId,
  targetKind: 'org_unit',
  targetId,
});
export const userGroupEntry = (groupId: string, targetId: string): Entry => ({
  groupId,
  targetKind: 'user_group',
  targetId,
});

export const unit = async (w: Directory, code: string | null = null) =>
  (await saveOrgUnit(w.db, actor, { parentId: null, kind: 'branch', code, name: { en: 'Unit' } }))
    .id;
export const userGroup = async (w: Directory) =>
  (await saveGroup(w.db, actor, { key: `g_${newId().slice(-12)}`, name: { en: 'Group' } })).id;

/** The roles, units (the primary one first) and user groups of a person. */
export async function accessOf(w: Directory, userId: string) {
  const { units, groupIds } = await getMembership(w.db, userId);
  const primaryFirst = [...units].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  return {
    roles: await getUserRoleIds(w.db, userId),
    units: primaryFirst.map((u) => u.orgUnitId),
    groups: groupIds,
  };
}
