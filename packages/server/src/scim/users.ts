// The `Users` resource of the SCIM server (docs/design/part-12.md 2.21, 3.2 `tenant.directory_users`;
// RFC 7643 section 4.1, RFC 7644 section 3; step T12ES12a). A row is one person as the tenant's
// directory describes them; `user_id` is their account on the platform, found or made by the address
// and never changed from here, nor shown to the directory.
//
// The address is `userName`: it must be in a verified domain of the tenant, and it is the one address
// a row holds, so `emails` is answered from it. A given `emails` is checked for its shape only.
//
// A deleted row stays as a tombstone (`deleted_at`, inactive): it answers 404 from then on, and the
// address or the person of a tombstone is refused (409) when they are created again, so a restore or
// a repeated request never brings a deleted person back.
//
// Every write is a `commitChange` that names the token and no user. What a change does to the
// membership and the sessions is behind `UserHooks` (./provision.ts).
import {
  type Actor,
  commitChange,
  type Json,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { ClientAuth } from '../auth/index.ts';
import { plausibleAddress } from '../emails/index.ts';
import { isText } from '../sso/connections.ts';
import { domainOfAddress, isVerifiedAddress } from '../sso/domains.ts';
import { findOrCreatePerson } from '../sso/identity.ts';
import { invalidPath, invalidValue, notFound, ScimError, uniqueness } from './errors.ts';
import { parseFilter } from './filter.ts';
import type { Page } from './list.ts';
import {
  attributeOf,
  booleanOf,
  isObject,
  messageOf,
  type PatchChange,
  parsePatch,
  USER_SCHEMA,
} from './patch.ts';

/** What the directory says of a person. */
export interface UserFields {
  /** The address, in lower case. */
  userName: string;
  externalId: string | null;
  active: boolean;
  givenName: string | null;
  familyName: string | null;
  displayName: string | null;
}

/** A row that is not deleted. */
export interface DirectoryUser extends UserFields {
  id: string;
  /** The person's account; never part of an answer. */
  userId: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** One request of the directory. */
export interface ScimContext {
  db: TenantDb;
  /** The token it came with: every audit row names it. */
  tokenId: string;
  auth: ClientAuth | undefined;
  hooks: UserHooks;
}

/**
 * What a change of a user does beyond its row, all of it before the answer. A hook that throws fails
 * the request; the `before` ones then leave the row as it was, so the directory's next try is a whole
 * one.
 */
export interface UserHooks {
  /** Before an account is made for an active user whose address may have none. Throws 403. */
  beforePersonMade?(ctx: ScimContext, userName: string): Promise<void>;
  /**
   * Before the row says `active`: at a create, a reactivation, a deletion (`false`) and every request
   * that says `active: false`. The request has passed its checks. Throws 403 when the tenant is full.
   */
  beforeUserWritten?(ctx: ScimContext, user: { userId: string; active: boolean }): Promise<void>;
  onUserCreated(ctx: ScimContext, user: DirectoryUser): Promise<void>;
  /**
   * After `active` changed, and after every request that says `active: false`, whatever the row said
   * before: a repeated request finishes what a failure left.
   */
  onUserActiveChanged(ctx: ScimContext, user: DirectoryUser): Promise<void>;
  /**
   * After a request that wants an active user and found one: `active: true` for a user who is active,
   * or a create of one that exists (which is refused). It finishes what a failure left undone.
   */
  onUserKept?(ctx: ScimContext, user: DirectoryUser): Promise<void>;
  /** `user` is inactive; called again when a deleted user is deleted again. */
  onUserDeleted(ctx: ScimContext, user: DirectoryUser): Promise<void>;
}

/** `scim:<token id>`: the request id of a change and the `via` of its audit detail. */
export const viaOf = (tokenId: string): string => `scim:${tokenId}`;
/** The actor of every write of a directory: nobody, by its token. */
export const scimActor = (tokenId: string): Actor => ({
  userId: null,
  staffId: null,
  requestId: viaOf(tokenId),
});

// ---------- the rows ----------

type Row = {
  id: string;
  user_id: string;
  external_id: string | null;
  user_name: string;
  active: boolean;
  given_name: string | null;
  family_name: string | null;
  display_name: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
};

const COLUMNS = `id::text, user_id::text, external_id, user_name, active, given_name, family_name,
  display_name, version, created_at, updated_at`;

const viewOf = (r: Row): DirectoryUser => ({
  id: r.id,
  userId: r.user_id,
  externalId: r.external_id,
  userName: r.user_name,
  active: r.active,
  givenName: r.given_name,
  familyName: r.family_name,
  displayName: r.display_name,
  version: r.version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function readUser(
  tx: TenantReadTx,
  id: string,
  lock: '' | 'for update' = '',
): Promise<DirectoryUser> {
  const [row] = UUID.test(id)
    ? await tx.query<Row>(
        `select ${COLUMNS} from tenant.directory_users
          where tenant_id = $1::uuid and id = $2::uuid and deleted_at is null ${lock}`,
        [tx.tenantId, id],
      )
    : [];
  if (!row) throw notFound();
  return viewOf(row);
}

/** The user `id`; throws 404 when there is none or it was deleted. */
export const getUser = (db: TenantDb, id: string): Promise<DirectoryUser> =>
  db.read((tx) => readUser(tx, id));

/** The row with this id, address or person, deleted ones (inactive) included; null: none. */
export async function storedUser(
  db: TenantDb,
  by: 'id' | 'user_id' | 'user_name',
  value: string,
): Promise<DirectoryUser | null> {
  const type = by === 'user_name' ? 'text' : 'uuid';
  if (type === 'uuid' && !UUID.test(value)) return null;
  const [row] = await db.read((tx) =>
    tx.query<Row>(
      `select ${COLUMNS} from tenant.directory_users
        where tenant_id = $1::uuid and ${by} = $2::${type}`,
      [tx.tenantId, value],
    ),
  );
  return row ? viewOf(row) : null;
}

/** The filters of the list, with the condition on `$2`. */
const FILTERS = {
  userName: 'user_name = $2::text',
  externalId: 'external_id = $2::text',
} as const;

/** One page of the users that are not deleted, oldest first. */
export async function listUsers(
  db: TenantDb,
  filter: string | undefined,
  page: Page,
): Promise<{ total: number; users: DirectoryUser[] }> {
  let where = '$2::text is null';
  let value: string | null = null;
  if (filter !== undefined) {
    const wanted = parseFilter(filter, Object.keys(FILTERS));
    where = FILTERS[wanted.attribute as keyof typeof FILTERS];
    // `userName` is compared without regard to case (RFC 7643 section 4.1.1), `externalId` exactly.
    value = wanted.attribute === 'userName' ? wanted.value.toLowerCase() : wanted.value;
  }
  const from = `from tenant.directory_users
    where tenant_id = $1::uuid and deleted_at is null and ${where}`;
  return db.read(async (tx) => {
    const [counted] = await tx.query<{ n: number }>(`select count(*)::int as n ${from}`, [
      tx.tenantId,
      value,
    ]);
    const total = counted?.n ?? 0;
    if (page.count === 0 || page.startIndex > total) return { total, users: [] };
    const rows = await tx.query<Row>(
      `select ${COLUMNS} ${from} order by id limit $3::int offset $4::bigint`,
      [tx.tenantId, value, page.count, page.startIndex - 1],
    );
    return { total, users: rows.map(viewOf) };
  });
}

// ---------- the answer ----------

export const etagOf = (user: { version: number }): string => `W/"${user.version}"`;
export const locationOf = (base: string, id: string): string => `${base}/Users/${id}`;

/** The resource as the directory reads it; attributes without a value are left out. */
export function userResource(user: DirectoryUser, base: string) {
  const name = {
    ...(user.givenName === null ? {} : { givenName: user.givenName }),
    ...(user.familyName === null ? {} : { familyName: user.familyName }),
  };
  return {
    schemas: [USER_SCHEMA],
    id: user.id,
    ...(user.externalId === null ? {} : { externalId: user.externalId }),
    userName: user.userName,
    ...(Object.keys(name).length === 0 ? {} : { name }),
    ...(user.displayName === null ? {} : { displayName: user.displayName }),
    emails: [{ value: user.userName, type: 'work', primary: true }],
    active: user.active,
    meta: {
      resourceType: 'User',
      created: user.createdAt.toISOString(),
      lastModified: user.updatedAt.toISOString(),
      location: locationOf(base, user.id),
      version: etagOf(user),
    },
  };
}

// ---------- the request ----------

const TEXT_MAX = 256;

/** A text or null (absent, null, blank); throws `invalidValue`. */
export function textOf(name: string, value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalidValue(`${name} must be a text`);
  if (value.trim() === '') return null;
  if (!isText(value) || value.length > TEXT_MAX) {
    throw invalidValue(`${name} is longer than ${TEXT_MAX} characters or holds control characters`);
  }
  return value;
}

function userNameOf(value: unknown): string {
  // The domain is judged as it was sent: `toLowerCase` turns a look-alike into the real one
  // (`domainOfAddress`), which `isVerifiedAddress` would then accept.
  if (!plausibleAddress(value) || !isText(value) || domainOfAddress(value) === null) {
    throw invalidValue('userName must be the email address of the person');
  }
  return value.toLowerCase();
}

/** Checks the shape of a given `emails`: a list, one entry, or an address alone. */
function checkEmails(value: unknown): void {
  if (value === undefined || value === null) return;
  for (const item of Array.isArray(value) ? value : [value]) {
    const address = isObject(item) ? attributeOf(item, 'value') : item;
    if (address === undefined || address === null || address === '') continue;
    if (!plausibleAddress(address)) throw invalidValue('emails holds a value that is no address');
  }
}

/** The body of a create or a replace: an attribute left out has no value (`active`: undefined). */
function userOf(body: unknown): Omit<UserFields, 'active'> & { active: boolean | undefined } {
  const user = messageOf(body, USER_SCHEMA);
  const name = attributeOf(user, 'name') ?? {};
  if (!isObject(name)) throw invalidValue('name must be an object');
  const active = attributeOf(user, 'active');
  checkEmails(attributeOf(user, 'emails'));
  return {
    userName: userNameOf(attributeOf(user, 'userName')),
    externalId: textOf('externalId', attributeOf(user, 'externalId')),
    active: active === undefined || active === null ? undefined : booleanOf('active', active),
    givenName: textOf('name.givenName', attributeOf(name, 'givenName')),
    familyName: textOf('name.familyName', attributeOf(name, 'familyName')),
    displayName: textOf('displayName', attributeOf(user, 'displayName')),
  };
}

/** Attributes of a user (RFC 7643 sections 3.1 and 4.1) that are not kept: a change is ignored. */
const NOT_KEPT: ReadonlySet<string> = new Set(
  `schemas id meta nickName profileUrl title userType preferredLanguage locale timezone password
   phoneNumbers ims photos addresses groups entitlements roles x509Certificates`
    .toLowerCase()
    .split(/\s+/),
);
/** Parts of `name` that are not kept. */
const NAME_NOT_KEPT: ReadonlySet<string> = new Set([
  'formatted',
  'middlename',
  'honorificprefix',
  'honorificsuffix',
]);

function patchName(change: Partial<UserFields>, sub: string, value: unknown): void {
  if (sub === 'givenname') change.givenName = textOf('name.givenName', value);
  else if (sub === 'familyname') change.familyName = textOf('name.familyName', value);
  else if (!NAME_NOT_KEPT.has(sub)) throw invalidPath('name has no such part');
}

/** Adds one operation to `change`; a later one wins. Throws `invalidPath`, `invalidValue`. */
function patchOne(change: Partial<UserFields>, patch: PatchChange): void {
  const { op, attribute, sub, filter, value: given } = patch;
  if (patch.extension || NOT_KEPT.has(attribute)) return;
  const value = op === 'remove' ? null : given;
  if (attribute === 'emails') {
    if (sub === null || sub === 'value') checkEmails(value);
    return;
  }
  if (filter !== null) throw invalidPath(`${attribute} takes no filter`);
  if (attribute === 'name') {
    if (sub !== null) {
      patchName(change, sub, value);
      return;
    }
    if (value === null) {
      change.givenName = null;
      change.familyName = null;
      return;
    }
    if (!isObject(value)) throw invalidValue('name must be an object');
    for (const [key, part] of Object.entries(value)) patchName(change, key.toLowerCase(), part);
    return;
  }
  if (sub !== null) throw invalidPath(`${attribute} has no parts`);
  switch (attribute) {
    case 'active':
      change.active = booleanOf('active', value);
      return;
    case 'displayname':
      change.displayName = textOf('displayName', value);
      return;
    case 'externalid':
      change.externalId = textOf('externalId', value);
      return;
    case 'username':
      change.userName = userNameOf(value);
      return;
    default:
      // Refused, not ignored: a misspelt `active` must not look like a deactivation that worked.
      throw invalidPath('A user has no such attribute');
  }
}

/** What a `PatchOp` sets; attributes it does not name are absent. */
function patchedFields(body: unknown): Partial<UserFields> {
  const change: Partial<UserFields> = {};
  for (const patch of parsePatch(body)) patchOne(change, patch);
  return change;
}

/** Throws 412 unless `ifMatch` (the header, or undefined) names the version of the row. */
export function requireMatch(ifMatch: string | undefined, row: { version: number }): void {
  if (ifMatch === undefined || ifMatch.trim() === '*') return;
  const opaque = `"${row.version}"`;
  // Compared weakly: `W/"3"` and `"3"` are the same version.
  if (ifMatch.split(',').some((tag) => tag.trim().replace(/^W\//i, '') === opaque)) return;
  throw new ScimError(412, 'The resource was changed since that version');
}

// ---------- the writes ----------

const notVerified = () => invalidValue('userName is not in a verified domain of this workspace');
const taken = () =>
  uniqueness('userName belongs to another user of this workspace, or to one that was deleted');

/** One writer of addresses at a time per tenant: the table has no unique index on `user_name`. */
const lockNames = (tx: TenantWriteTx) =>
  tx.query(`select pg_advisory_xact_lock(hashtextextended('directory_users:' || $1::text, 0))`, [
    tx.tenantId,
  ]);

/** Whether another row, deleted ones included, has the address or the person. */
async function isTaken(
  tx: TenantReadTx,
  userName: string,
  userId: string | null,
  exceptId: string | null,
): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.directory_users
      where tenant_id = $1::uuid and (user_name = $2 or user_id = $3::uuid)
        and id is distinct from $4::uuid
      limit 1`,
    [tx.tenantId, userName, userId, exceptId],
  );
  return rows.length > 0;
}

/** One write of the row `id`, named in the audit log by the token and never by a person's data. */
function writeUser(
  ctx: ScimContext,
  what: 'create' | 'update' | 'delete',
  id: string,
  apply: (tx: TenantWriteTx) => Promise<DirectoryUser>,
  detail: () => { [key: string]: Json } = () => ({}),
): Promise<DirectoryUser> {
  const action = `scim.user.${what}`;
  return commitChange(ctx.db, {
    actor: scimActor(ctx.tokenId),
    action,
    object: { kind: 'directory_user', id },
    // The token was checked by the route.
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: (user) => ({
      id,
      userId: user.userId,
      active: user.active,
      ...detail(),
      via: viaOf(ctx.tokenId),
    }),
    events: (user) => [
      { topic: action, payload: { id, userId: user.userId, active: user.active } },
    ],
  });
}

/**
 * After a write that was refused although `beforeUserWritten` had run: a request beside this one
 * changed the person's row in between, so that row decides what the person has, not this request.
 */
async function followStored(ctx: ScimContext, userId: string, error: unknown): Promise<void> {
  if (!(error instanceof ScimError)) return;
  const stored = await storedUser(ctx.db, 'user_id', userId);
  if (stored) await ctx.hooks.onUserActiveChanged(ctx, stored);
}

/**
 * The refusal of a create whose address or person has a row. The row may be of this same create,
 * whose answer was lost or which failed after the row was written.
 */
async function refuseKnown(
  ctx: ScimContext,
  by: 'user_name' | 'user_id',
  value: string,
): Promise<never> {
  const stored = await storedUser(ctx.db, by, value);
  if (stored?.active) await ctx.hooks.onUserKept?.(ctx, stored);
  throw taken();
}

/** Creates a user from a request body. Throws 400, or 409 when the address or person is known. */
export async function createUser(ctx: ScimContext, body: unknown): Promise<DirectoryUser> {
  const { active = true, ...fields } = userOf(body);
  const { userName, givenName, familyName, displayName, externalId } = fields;
  if (!(await isVerifiedAddress(ctx.db, userName))) throw notVerified();
  // Asked before a person is made; the write asks again.
  if (await ctx.db.read((tx) => isTaken(tx, userName, null, null))) {
    return refuseKnown(ctx, 'user_name', userName);
  }
  const name = displayName ?? [givenName, familyName].filter((part) => part !== null).join(' ');
  if (active) await ctx.hooks.beforePersonMade?.(ctx, userName);
  const { userId } = await findOrCreatePerson({ email: userName, name }, ctx.auth);
  // The person may have a row under another address: refused before anything is done to them.
  if (await ctx.db.read((tx) => isTaken(tx, userName, userId, null))) {
    return refuseKnown(ctx, 'user_id', userId);
  }
  await ctx.hooks.beforeUserWritten?.(ctx, { userId, active });
  const id = newId();
  const write = writeUser(ctx, 'create', id, async (tx) => {
    await lockNames(tx);
    if (await isTaken(tx, userName, userId, null)) throw taken();
    const [row] = await tx.query<Row>(
      `insert into tenant.directory_users
         (tenant_id, id, user_id, external_id, user_name, active, given_name, family_name,
          display_name)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9)
       returning ${COLUMNS}`,
      [tx.tenantId, id, userId, externalId, userName, active, givenName, familyName, displayName],
    );
    return viewOf(row as Row);
  });
  const user = await write.catch(async (error: unknown) => {
    await followStored(ctx, userId, error);
    throw error;
  });
  await ctx.hooks.onUserCreated(ctx, user);
  return user;
}

/** Rolls a change back that found its row already as wanted: nothing is written. */
class Unchanged extends Error {
  constructor(readonly user: DirectoryUser) {
    super('unchanged');
  }
}

/** Throws 412, 400 or 409 when the change may not be made to the row as it is. */
async function requireAllowed(
  tx: TenantReadTx,
  found: DirectoryUser,
  { userName }: Partial<UserFields>,
  ifMatch: string | undefined,
  verified: boolean,
): Promise<void> {
  requireMatch(ifMatch, found);
  if (userName === undefined || userName === found.userName) return;
  if (!verified) throw notVerified();
  if (await isTaken(tx, userName, null, found.id)) throw taken();
}

/**
 * Writes what a request says of a user. A request that changes nothing writes nothing and leaves the
 * version (RFC 7644 section 3.5.2). A new `userName` follows the rules of a create; the person of the
 * row stays the same, and so does their account's address.
 */
async function changeUser(
  ctx: ScimContext,
  id: string,
  change: Partial<UserFields>,
  ifMatch: string | undefined,
): Promise<DirectoryUser> {
  const { userName } = change;
  const verified = userName !== undefined && (await isVerifiedAddress(ctx.db, userName));
  const { active } = change;
  /** The person, once the effects before the write have run. */
  let affected: string | undefined;
  if (active !== undefined) {
    const found = await ctx.db.read(async (tx) => {
      const row = await readUser(tx, id);
      await requireAllowed(tx, row, change, ifMatch, verified);
      return row;
    });
    if (!active || !found.active) {
      await ctx.hooks.beforeUserWritten?.(ctx, { userId: found.userId, active });
      affected = found.userId;
    }
  }
  let before: DirectoryUser | undefined;
  let changed: string[] = [];
  let user: DirectoryUser;
  try {
    user = await writeUser(
      ctx,
      'update',
      id.toLowerCase(),
      async (tx) => {
        if (userName !== undefined) await lockNames(tx);
        const found = await readUser(tx, id, 'for update');
        before = found;
        await requireAllowed(tx, found, change, ifMatch, verified);
        const wanted = { ...found, ...change };
        changed = Object.keys(change).filter(
          (key) => wanted[key as keyof UserFields] !== found[key as keyof UserFields],
        );
        if (changed.length === 0) throw new Unchanged(found);
        const [row] = await tx.query<Row>(
          `update tenant.directory_users
              set external_id = $3, user_name = $4, active = $5, given_name = $6, family_name = $7,
                  display_name = $8, version = version + 1, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid
            returning ${COLUMNS}`,
          [
            tx.tenantId,
            found.id,
            wanted.externalId,
            wanted.userName,
            wanted.active,
            wanted.givenName,
            wanted.familyName,
            wanted.displayName,
          ],
        );
        return viewOf(row as Row);
      },
      () => ({ changed }),
    );
  } catch (error) {
    if (!(error instanceof Unchanged)) {
      if (affected !== undefined) await followStored(ctx, affected, error);
      throw error;
    }
    user = error.user;
  }
  if (active === false || user.active !== before?.active) {
    await ctx.hooks.onUserActiveChanged(ctx, user);
  } else if (active === true) {
    await ctx.hooks.onUserKept?.(ctx, user);
  }
  return user;
}

/** `PUT`: an attribute left out loses its value; `active` left out keeps it. */
export async function replaceUser(
  ctx: ScimContext,
  id: string,
  body: unknown,
  ifMatch: string | undefined,
): Promise<DirectoryUser> {
  const { active, ...fields } = userOf(body);
  return changeUser(ctx, id, active === undefined ? fields : { ...fields, active }, ifMatch);
}

/** `PATCH`: only what the operations name. */
export async function patchUser(
  ctx: ScimContext,
  id: string,
  body: unknown,
  ifMatch: string | undefined,
): Promise<DirectoryUser> {
  return changeUser(ctx, id, patchedFields(body), ifMatch);
}

/**
 * `DELETE`: the row becomes a tombstone. When it already is one, what a deletion does is done again,
 * then 404 is thrown.
 */
export async function deleteUser(
  ctx: ScimContext,
  id: string,
  ifMatch: string | undefined,
): Promise<void> {
  const allowed = ctx.db.read(async (tx) => {
    const found = await readUser(tx, id);
    requireMatch(ifMatch, found);
    return found;
  });
  const { userId } = await allowed.catch(async (error: unknown) => {
    if (error instanceof ScimError && error.status === 404) {
      const deleted = await storedUser(ctx.db, 'id', id);
      if (deleted) await ctx.hooks.onUserDeleted(ctx, deleted);
    }
    throw error;
  });
  await ctx.hooks.beforeUserWritten?.(ctx, { userId, active: false });
  const write = writeUser(ctx, 'delete', id.toLowerCase(), async (tx) => {
    const found = await readUser(tx, id, 'for update');
    requireMatch(ifMatch, found);
    await tx.query(
      `update tenant.directory_users
          set active = false, deleted_at = now(), version = version + 1, updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, found.id],
    );
    // No group names a user who is gone, nor one who may be brought back.
    await tx.query(
      `delete from tenant.directory_group_members
        where tenant_id = $1::uuid and directory_user_id = $2::uuid`,
      [tx.tenantId, found.id],
    );
    return { ...found, active: false };
  });
  const user = await write.catch(async (error: unknown) => {
    await followStored(ctx, userId, error);
    throw error;
  });
  await ctx.hooks.onUserDeleted(ctx, user);
}
