// The `Groups` resource of the SCIM server (docs/design/part-12.md 2.21, 3.2 `tenant.directory_groups`
// and `tenant.directory_group_members`; RFC 7643 section 4.2, RFC 7644 section 3; step T12ES13). A
// group is one of the tenant's directory; its members are users of ./users.ts, by their id there. It
// is no user group of the product: what it gives its members is the tenant's map (./mapping.ts).
//
// Every write is a `commitChange` that names the token and no user. After one that may move what
// members have, and before the answer, the members concerned are recomputed. When that fails the
// request fails although the group is written; the directory's next try, which then changes nothing in
// the group, recomputes everyone.
import {
  commitChange,
  type Json,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { invalidPath, invalidValue, notFound, ScimError, uniqueness } from './errors.ts';
import { parseFilter } from './filter.ts';
import type { Page } from './list.ts';
import { type Concerned, isMapped, recomputeMembers } from './mapping.ts';
import {
  attributeOf,
  GROUP_SCHEMA,
  isObject,
  messageOf,
  type PatchChange,
  parsePatch,
} from './patch.ts';
import {
  etagOf,
  requireMatch,
  type ScimContext,
  scimActor,
  textOf,
  UUID,
  locationOf as userLocationOf,
  viaOf,
} from './users.ts';

/** A group of the directory. */
export interface DirectoryGroup {
  id: string;
  externalId: string | null;
  displayName: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  /** By the id of the directory user; absent when the request asked to leave them out. */
  members?: { id: string; display: string }[];
}

// ---------- the rows ----------

type Row = {
  id: string;
  external_id: string | null;
  display_name: string;
  version: number;
  created_at: Date;
  updated_at: Date;
};
const COLUMNS = 'id::text, external_id, display_name, version, created_at, updated_at';

const viewOf = (r: Row): DirectoryGroup => ({
  id: r.id,
  externalId: r.external_id,
  displayName: r.display_name,
  version: r.version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

async function readGroup(
  tx: TenantReadTx,
  id: string,
  lock: '' | 'for update' = '',
): Promise<DirectoryGroup> {
  const [row] = UUID.test(id)
    ? await tx.query<Row>(
        `select ${COLUMNS} from tenant.directory_groups
          where tenant_id = $1::uuid and id = $2::uuid ${lock}`,
        [tx.tenantId, id],
      )
    : [];
  if (!row) throw notFound();
  return viewOf(row);
}

async function withMembers(
  tx: TenantReadTx,
  groups: readonly DirectoryGroup[],
): Promise<DirectoryGroup[]> {
  const rows = await tx.query<{ group_id: string; id: string; display: string }>(
    `select m.group_id::text as group_id, u.id::text as id,
            coalesce(u.display_name, u.user_name) as display
       from tenant.directory_group_members m
       join tenant.directory_users u
         on u.tenant_id = m.tenant_id and u.id = m.directory_user_id and u.deleted_at is null
      where m.tenant_id = $1::uuid and m.group_id = any($2::uuid[]) order by u.id`,
    [tx.tenantId, groups.map((g) => g.id)],
  );
  const byGroup = new Map(groups.map((g) => [g.id, [] as { id: string; display: string }[]]));
  for (const { group_id, id, display } of rows) byGroup.get(group_id)?.push({ id, display });
  return groups.map((g) => ({ ...g, members: byGroup.get(g.id) ?? [] }));
}

/** The group `id`, without its members when `bare`; throws 404 when there is none. */
export const getGroup = (db: TenantDb, id: string, bare = false): Promise<DirectoryGroup> =>
  db.read(async (tx) => {
    const group = await readGroup(tx, id);
    if (bare) return group;
    const [whole = group] = await withMembers(tx, [group]);
    return whole;
  });

/** One page of the groups, oldest first; `displayName` is compared without regard to case. */
export async function listGroups(
  db: TenantDb,
  filter: string | undefined,
  page: Page,
  bare = false,
): Promise<{ total: number; groups: DirectoryGroup[] }> {
  const name = filter === undefined ? null : parseFilter(filter, ['displayName']).value;
  const from = `from tenant.directory_groups
    where tenant_id = $1::uuid and ($2::text is null or lower(display_name) = lower($2::text))`;
  return db.read(async (tx) => {
    const [counted] = await tx.query<{ n: number }>(`select count(*)::int as n ${from}`, [
      tx.tenantId,
      name,
    ]);
    const total = counted?.n ?? 0;
    if (page.count === 0 || page.startIndex > total) return { total, groups: [] };
    const rows = await tx.query<Row>(
      `select ${COLUMNS} ${from} order by id limit $3::int offset $4::bigint`,
      [tx.tenantId, name, page.count, page.startIndex - 1],
    );
    const groups = rows.map(viewOf);
    return { total, groups: bare ? groups : await withMembers(tx, groups) };
  });
}

// ---------- the answer ----------

export const groupLocationOf = (base: string, id: string): string => `${base}/Groups/${id}`;

/** Whether a request asks to leave the members out (`excludedAttributes=members`, as Entra ID does). */
export const leavesMembersOut = (excludedAttributes: string | undefined): boolean =>
  (excludedAttributes ?? '').split(',').some((name) => name.trim().toLowerCase() === 'members');

/** The resource as the directory reads it. */
export function groupResource(group: DirectoryGroup, base: string) {
  return {
    schemas: [GROUP_SCHEMA],
    id: group.id,
    ...(group.externalId === null ? {} : { externalId: group.externalId }),
    displayName: group.displayName,
    ...(group.members === undefined
      ? {}
      : {
          members: group.members.map(({ id, display }) => ({
            value: id,
            $ref: userLocationOf(base, id),
            display,
            type: 'User',
          })),
        }),
    meta: {
      resourceType: 'Group',
      created: group.createdAt.toISOString(),
      lastModified: group.updatedAt.toISOString(),
      location: groupLocationOf(base, group.id),
      version: etagOf(group),
    },
  };
}

// ---------- the request ----------

/** One operation on the list of members; the ids are in lower case. */
interface MembersStep {
  op: 'add' | 'remove' | 'replace';
  ids: string[];
}

/** What a request sets; what it does not name is absent. */
interface GroupChange {
  displayName?: string;
  externalId?: string | null;
  members?: MembersStep[];
}

function displayNameOf(value: unknown): string {
  const name = textOf('displayName', value);
  if (name === null) throw invalidValue('displayName must be the name of the group');
  return name;
}

const noSuchUser = () => invalidValue('A member is not a user this directory made here');

/** The ids of a list of members, of one member, or of an id alone; null and absent: none. */
function memberIdsOf(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).map((item) => {
    const id = isObject(item) ? attributeOf(item, 'value') : item;
    if (typeof id !== 'string') throw invalidValue('A member must have a value, the id of a user');
    return id.toLowerCase();
  });
}

/** Ids a group is to have: throws `invalidValue` for one that can be no user's. */
function usersOf(value: unknown): string[] {
  const ids = memberIdsOf(value);
  if (!ids.every((id) => UUID.test(id))) throw noSuchUser();
  return ids;
}

/** The body of a create or a replace: an attribute left out has no value, `members` nobody. */
function groupOf(body: unknown): Required<GroupChange> & { members: [MembersStep] } {
  const group = messageOf(body, GROUP_SCHEMA);
  return {
    displayName: displayNameOf(attributeOf(group, 'displayName')),
    externalId: textOf('externalId', attributeOf(group, 'externalId')),
    members: [{ op: 'replace', ids: usersOf(attributeOf(group, 'members')) }],
  };
}

/** What an operation does to the members. */
function membersStepOf({ op, sub, filter, value }: PatchChange): MembersStep {
  if (sub !== null) throw invalidPath('A member is changed as a whole');
  if (filter !== null) {
    // Entra ID and Okta take one member out with `members[value eq "<id>"]`.
    if (op !== 'remove') throw invalidPath(`${op} takes no filter on members`);
    return { op, ids: [parseFilter(filter, ['value']).value.toLowerCase()] };
  }
  if (op !== 'remove') return { op, ids: usersOf(value) };
  // Without a value the attribute itself is removed (RFC 7644 section 3.5.2.2); with one, which is
  // how Entra ID also writes it, only the members it lists, so an empty list removes nobody.
  return value === undefined || value === null
    ? { op: 'replace', ids: [] }
    : { op, ids: memberIdsOf(value) };
}

/** Attributes every resource has that are the server's: Okta sends `id` with a new name. */
const NOT_KEPT: ReadonlySet<string> = new Set(['schemas', 'id', 'meta']);

/** What a `PatchOp` sets. */
function patchedFields(body: unknown): GroupChange {
  const change: GroupChange = {};
  for (const patch of parsePatch(body)) {
    const { op, attribute, sub, filter } = patch;
    if (patch.extension || NOT_KEPT.has(attribute)) continue;
    if (attribute === 'members') {
      // Added in place: a new list for each operation would copy all before it, and a body of 1 MB
      // holds some 30,000 of them, seconds on the thread every tenant shares.
      change.members ??= [];
      change.members.push(membersStepOf(patch));
      continue;
    }
    if (sub !== null || filter !== null) throw invalidPath(`${attribute} has no parts`);
    const value = op === 'remove' ? null : patch.value;
    if (attribute === 'displayname') change.displayName = displayNameOf(value);
    else if (attribute === 'externalid') change.externalId = textOf('externalId', value);
    else throw invalidPath('A group has no such attribute');
  }
  return change;
}

// ---------- the writes ----------

/** One writer of external ids at a time per tenant: the table has no unique index on them. */
async function requireFreeExternalId(
  tx: TenantWriteTx,
  externalId: string,
  groupId: string,
): Promise<void> {
  const taken = await tx.query(
    `select 1 from tenant.directory_groups
      where tenant_id = $1::uuid and external_id = $2 and id <> $3::uuid limit 1`,
    [tx.tenantId, externalId, groupId],
  );
  if (taken.length > 0) throw uniqueness('externalId belongs to another group of this workspace');
}
const lockExternalIds = (tx: TenantWriteTx) =>
  tx.query(`select pg_advisory_xact_lock(hashtextextended('directory_groups:' || $1::text, 0))`, [
    tx.tenantId,
  ]);

/** Puts users in the group; throws `invalidValue` for an id that is no user of this tenant. */
async function addMembers(tx: TenantWriteTx, groupId: string, ids: readonly string[]) {
  if (ids.length === 0) return;
  // The lock waits for a deletion beside this request, so nobody deleted is put in a group.
  const users = await tx.query(
    `select 1 from tenant.directory_users
      where tenant_id = $1::uuid and id = any($2::uuid[]) and deleted_at is null
      order by id for share`,
    [tx.tenantId, ids],
  );
  if (users.length < ids.length) throw noSuchUser();
  await tx.query(
    `insert into tenant.directory_group_members (tenant_id, group_id, directory_user_id)
     select $1::uuid, $2::uuid, u from unnest($3::uuid[]) as u on conflict do nothing`,
    [tx.tenantId, groupId, ids],
  );
}

/** Takes `ids`, or everyone, out of the group; answers who was in it. */
async function removeMembers(
  tx: TenantWriteTx,
  groupId: string,
  ids: readonly string[] | null,
): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `delete from tenant.directory_group_members
      where tenant_id = $1::uuid and group_id = $2::uuid
        and ($3::uuid[] is null or directory_user_id = any($3::uuid[]))
      returning directory_user_id::text as id`,
    [tx.tenantId, groupId, ids],
  );
  return rows.map((r) => r.id);
}

/** The members after the operations, in their order. */
function membersAfter(held: ReadonlySet<string>, steps: readonly MembersStep[]): Set<string> {
  let members = new Set(held);
  for (const { op, ids } of steps) {
    if (op === 'replace') members = new Set(ids);
    else for (const id of ids) op === 'add' ? members.add(id) : members.delete(id);
  }
  return members;
}

/** What a write did to the members, by the ids of directory users. */
interface Moved {
  added: string[];
  removed: string[];
}

/** One write of the group `id`, named in the audit log by the token. */
function writeGroup<T extends Moved>(
  ctx: ScimContext,
  what: 'create' | 'update' | 'delete',
  id: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  detail: (result: T) => { [key: string]: Json } = () => ({}),
): Promise<T> {
  const action = `scim.group.${what}`;
  return commitChange(ctx.db, {
    actor: scimActor(ctx.tokenId),
    action,
    object: { kind: 'directory_group', id },
    // The token was checked by the route.
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: (result) => ({
      id,
      ...detail(result),
      added: result.added,
      removed: result.removed,
      via: viaOf(ctx.tokenId),
    }),
    events: () => [{ topic: action, payload: { id } }],
  });
}

/** Recomputes what the members have, when the tenant's map gives the group's members something. */
async function recompute(ctx: ScimContext, groupId: string, who: Concerned): Promise<void> {
  // Asked after the write: a map saved since recomputes everyone itself, and sees the write.
  if (!(await isMapped(ctx.db, groupId))) return;
  await recomputeMembers(ctx.db, scimActor(ctx.tokenId), who, { auth: ctx.auth });
}

/** Creates a group from a request body. Throws 400, or 409 when the external id is known. */
export async function createGroup(
  ctx: ScimContext,
  body: unknown,
  bare = false,
): Promise<DirectoryGroup> {
  const { displayName, externalId, members } = groupOf(body);
  const ids = [...membersAfter(new Set(), members)];
  const id = newId();
  await writeGroup(ctx, 'create', id, async (tx) => {
    if (externalId !== null) {
      await lockExternalIds(tx);
      await requireFreeExternalId(tx, externalId, id);
    }
    await tx.query(
      `insert into tenant.directory_groups (tenant_id, id, external_id, display_name)
       values ($1::uuid, $2::uuid, $3, $4)`,
      [tx.tenantId, id, externalId, displayName],
    );
    await addMembers(tx, id, ids);
    return { added: ids, removed: [] };
  });
  // No map names a new group, so nobody has anything by it yet.
  return getGroup(ctx.db, id, bare);
}

/** Rolls a change back that found the group already as wanted: nothing is written. */
class Unchanged extends Error {}

/**
 * Writes what a request says of a group. A request that changes nothing writes nothing and leaves
 * the version (RFC 7644 section 3.5.2), as for users.
 */
async function changeGroup(
  ctx: ScimContext,
  id: string,
  change: GroupChange,
  ifMatch: string | undefined,
): Promise<void> {
  const { externalId, members } = change;
  const groupId = id.toLowerCase();
  let moved: Moved = { added: [], removed: [] };
  try {
    moved = await writeGroup(
      ctx,
      'update',
      groupId,
      async (tx) => {
        if (typeof externalId === 'string') await lockExternalIds(tx);
        const found = await readGroup(tx, id, 'for update');
        requireMatch(ifMatch, found);
        const wanted = { ...found, ...change };
        const changed = (['displayName', 'externalId'] as const).filter(
          (key) => wanted[key] !== found[key],
        );
        if (typeof externalId === 'string') await requireFreeExternalId(tx, externalId, found.id);
        const rows = await tx.query<{ id: string }>(
          `select directory_user_id::text as id from tenant.directory_group_members
            where tenant_id = $1::uuid and group_id = $2::uuid`,
          [tx.tenantId, found.id],
        );
        const held = new Set(rows.map((r) => r.id));
        const after = membersAfter(held, members ?? []);
        const added = [...after].filter((m) => !held.has(m));
        const removed = [...held].filter((m) => !after.has(m));
        if (changed.length + added.length + removed.length === 0) throw new Unchanged();
        await addMembers(tx, found.id, added);
        if (removed.length > 0) await removeMembers(tx, found.id, removed);
        await tx.query(
          `update tenant.directory_groups
              set external_id = $3, display_name = $4, version = version + 1, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, found.id, wanted.externalId, wanted.displayName],
        );
        return { added, removed, changed };
      },
      ({ changed }) => ({ changed }),
    );
  } catch (error) {
    if (!(error instanceof Unchanged)) throw error;
  }
  if (members === undefined) return;
  const ids = [...moved.added, ...moved.removed];
  // A whole list, or a request that moved nobody, may be the next try of one that failed after its
  // write: whom that one moved is not known any more.
  const all = ids.length === 0 || members.some((step) => step.op === 'replace');
  await recompute(ctx, groupId, all ? 'all' : { by: 'id', ids });
}

/** `PUT`: an attribute left out loses its value, `members` left out everyone. */
export async function replaceGroup(
  ctx: ScimContext,
  id: string,
  body: unknown,
  ifMatch: string | undefined,
  bare = false,
): Promise<DirectoryGroup> {
  await changeGroup(ctx, id, groupOf(body), ifMatch);
  return getGroup(ctx.db, id, bare);
}

/** `PATCH`: only what the operations name. */
export async function patchGroup(
  ctx: ScimContext,
  id: string,
  body: unknown,
  ifMatch: string | undefined,
  bare = false,
): Promise<DirectoryGroup> {
  await changeGroup(ctx, id, patchedFields(body), ifMatch);
  return getGroup(ctx.db, id, bare);
}

/**
 * `DELETE`: the group and its list of members; its members lose what it gave them. Its entries in the
 * tenant's map stay: which kinds the directory decides is the administrator's to change, and by them
 * a repeated deletion, answered 404, knows that members may still have what the group gave.
 */
export async function deleteGroup(
  ctx: ScimContext,
  id: string,
  ifMatch: string | undefined,
): Promise<void> {
  const groupId = id.toLowerCase();
  try {
    const { removed } = await writeGroup(ctx, 'delete', groupId, async (tx) => {
      const found = await readGroup(tx, id, 'for update');
      requireMatch(ifMatch, found);
      const members = await removeMembers(tx, found.id, null);
      await tx.query(
        'delete from tenant.directory_groups where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, found.id],
      );
      return { added: [], removed: members };
    });
    await recompute(ctx, groupId, { by: 'id', ids: removed });
  } catch (error) {
    if (error instanceof ScimError && error.status === 404 && UUID.test(id)) {
      await recompute(ctx, groupId, 'all');
    }
    throw error;
  }
}
