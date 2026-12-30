// `portalUsers`: the people outside the workspace who sign in to its customer portal, invited and
// managed by a member holding `manageMembers` (docs/design/part-20.md 2.6, 2.17, 4.4, 4.6). The
// request path has checked the feature `portal` (else NOT_FOUND) and the grant (else FORBIDDEN)
// before a handler runs. The rows are `tenant.portal_users` of the request's tenant database.
//
// Every write is one `commitChange`. Its audit detail and its event payload never hold an address:
// the payload is exactly `{ portalUserId }`. A user who is disabled, removed or given another
// address loses every session and every sign-in code in that same transaction (removal through
// the foreign keys' `on delete cascade`). The linked record is read through the caller's own
// record store: a record they cannot `get` is `unknown_record`, and its label in a row is null
// where they cannot read it. The invitation is sent in the request, after the commit (design 4.6:
// no job, no outbox handler).
//
// A tenant has a ceiling of portal users (`portal.users`, whatever their status), judged by `invite`
// alone, the one procedure that adds one: at it `enforce` refuses with `QUOTA_EXCEEDED` and nothing
// is written or sent, `observe` counts `over.portal.users` and lets the invitation through.
//
// Portal roles (`roleIds`; design 2.10, 2.17, T20BS06a) are judged under the per-tenant lock of role
// assignments, by the published roles and the roles the member holds as they are then: they cover
// every role they add or remove, and every role kept when the address or the linked record changes,
// as somebody else then holds it, or for other records. The locks are taken in one order in both
// procedures: the roles, the tenant's portal users (their ceiling), the user's row.
import { PORTAL_USER_NAME_MAX } from '@erp/api-contract';
import { FAIR_USE, portalRolesPerUserLimit } from '@erp/config';
import {
  commitChange,
  ForbiddenError,
  OUTBOX_SOURCE,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { lockRoleAssignments } from '@erp/permissions/server';
import { NotFoundError } from '@erp/records';
import { brandingOf } from '../branding.ts';
import { type Delegation, memberRoleIdsIn, withDelegation } from '../delegation.ts';
import { plausibleAddress } from '../email/sender.ts';
import { ceilingRefusal, quotaExceededError } from '../limits/quota.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { sendPortalInvitation } from '../portal/emails.ts';
import { PORTAL_RESET_EVENT, PORTAL_RESETS_PER_HOUR } from '../portal/signin.ts';
import { readPortalSettings } from '../portal/state.ts';
import { likePattern } from '../sql-like.ts';
import { impl } from './base.ts';
import { tenantPortalUrl } from './portal-settings.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Issue = { path: string; code: string };
type RecordRef = { typeId: string; id: string };

/** `limit` of `portalUsers.list` when the caller gives none. */
export const PORTAL_USERS_PAGE = 50;
/** The most invitations one portal user gets in 24 hours, the first one included. */
export const PORTAL_INVITATIONS_PER_DAY = 5;
/** The event of every invitation, the first and each one sent again (counted for the limit). */
const INVITED_EVENT = 'portal.user.invited';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = {
  id: string;
  email: string;
  name: string;
  status: 'invited' | 'active' | 'disabled';
  record_type_id: string | null;
  record_id: string | null;
  role_ids: string[];
  invited_at: Date;
  activated_at: Date | null;
  last_signin_at: Date | null;
  version: number;
};

const COLUMNS = `id::text as id, email, name, status, record_type_id::text as record_type_id,
  record_id::text as record_id, to_jsonb(role_ids) as role_ids, invited_at, activated_at,
  last_signin_at, version`;

/** The page after the user `$1` (none: from the first), one row more than asked. */
const PAGE = `
  select ${COLUMNS}
    from tenant.portal_users u
   where ($1::uuid is null
          or u.email > (select c.email from tenant.portal_users c where c.id = $1::uuid))
     and ($2::text is null or u.email ilike $2 escape '\\' or u.name ilike $2 escape '\\')
     and ($3::text is null or u.status = $3)
   order by u.email
   limit $4`;

/** The tenant's portal users, whatever their status: what the ceiling `portal.users` counts. */
export async function countPortalUsers(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    'select count(*)::int as n from tenant.portal_users where tenant_id = $1::uuid',
    [tx.tenantId],
  );
  return row?.n ?? 0;
}

/**
 * Refuses the invitation at the tenant's ceiling. The tenant's lock is taken before the count and
 * held to the commit, so concurrent invitations each count what the one before them committed.
 */
async function underCeiling(t: TenantContext, tx: TenantWriteTx): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended('tenant.portal_users:' || $1, 0))`,
    [tx.tenantId],
  );
  const refused = await ceilingRefusal(
    { tenantId: t.tenant.id, limits: t.limits, usage: t.usage },
    FAIR_USE.portalUsers.key,
    await countPortalUsers(tx),
  );
  if (refused) throw quotaExceededError(refused);
}

/** The user's sign-in codes go. */
async function deleteCodes(tx: TenantWriteTx, portalUserId: string): Promise<void> {
  await tx.query(
    'delete from tenant.portal_codes where tenant_id = $1::uuid and portal_user_id = $2::uuid',
    [tx.tenantId, portalUserId],
  );
}

/** The user's sessions and sign-in codes go: a disabled or re-addressed user is out at once. */
async function endAccess(tx: TenantWriteTx, portalUserId: string): Promise<void> {
  await tx.query(
    'delete from tenant.portal_sessions where tenant_id = $1::uuid and portal_user_id = $2::uuid',
    [tx.tenantId, portalUserId],
  );
  await deleteCodes(tx, portalUserId);
}

/** No portal user of this tenant has the id. */
class Missing extends Error {}
/** The write found another version than the one the caller read. */
class StaleVersion extends Error {}
/** A check inside the transaction refused the input. */
class Refused extends Error {
  constructor(readonly issues: Issue[]) {
    super('refused');
  }
}

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

/** Runs a write and raises the contract error for what it refused; anything else is rethrown. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof Missing) throw raise.NOT_FOUND?.();
    if (error instanceof StaleVersion) throw raise.CONFLICT?.({ data: { reason: 'version' } });
    if (error instanceof Refused) throw raise.VALIDATION?.({ data: { issues: error.issues } });
    throw error;
  }
}

/** What a write of portal roles is judged by, as it is under the lock of role assignments. */
interface RoleRights {
  delegation: Delegation;
  /** The roles of the member of the request (in a support session the member it entered). */
  actorRoleIds: readonly string[];
}
/** Takes the lock and reads the rights in the write; null: the write judges no role. */
type RightsIn = (tx: TenantWriteTx) => Promise<RoleRights | null>;

/**
 * `mapped` for a write that may give or take portal roles. With `judges`, `run` calls `rightsIn`
 * first in its transaction, and runs again when another version was published meanwhile
 * (`withDelegation`); without, no lock is taken and no configuration read.
 */
function mappedWithRoles<T>(
  errors: unknown,
  context: Parameters<typeof tenantContext>[0],
  judges: boolean,
  run: (rightsIn: RightsIn) => Promise<T>,
): Promise<T> {
  return mapped(errors, () => {
    if (!judges) return run(async () => null);
    const t = tenantContext(context);
    return withDelegation(t.tenant.id, (delegation, stillPublished) =>
      run(async (tx) => {
        await lockRoleAssignments(tx);
        await stillPublished({ tx });
        return { delegation, actorRoleIds: await memberRoleIdsIn(tx, t.user.id) };
      }),
    );
  });
}

/**
 * The role ids to store, sorted and distinct, or `Refused`. `named`: the ids the caller gives,
 * none when they give none. `handedOver`: the user becomes somebody else or stands for another
 * record (or none), so each role kept is judged as if it were added, and a stored id that is no live
 * portal role goes: a later publish must not give it to somebody it was never given to.
 */
function judgedRoles(
  t: TenantContext,
  rights: RoleRights | null,
  change: { before: readonly string[]; named: readonly string[] | undefined; handedOver: boolean },
): string[] {
  const { before, named, handedOver } = change;
  if (named === undefined && !handedOver) return [...before];
  if (rights === null) throw new Error('portal roles are written without the lock');
  const { delegation, actorRoleIds } = rights;
  const isLive = (id: string) => delegation.portalRoles.has(id);
  const after = [...new Set(named ?? before.filter(isLive))].sort();
  if (named !== undefined) {
    const issues: Issue[] = after
      .filter((id) => !isLive(id))
      .map(() => ({ path: 'roleIds', code: 'not_portal_role' }));
    if (after.length > portalRolesPerUserLimit(t.limits)) {
      issues.push({ path: 'roleIds', code: 'out_of_range' });
    }
    if (issues.length > 0) throw new Refused(issues);
  }
  const held = handedOver ? before.filter((id) => !after.includes(id)) : before;
  const issues = delegation.uncovered(actorRoleIds, { before: held, after }, 'portal');
  if (issues.length > 0) throw new Refused(issues);
  return after;
}

/** The id as the table holds it, or `Missing` (an id that is no UUID names no portal user). */
function idOf(id: string): string {
  if (!UUID.test(id)) throw new Missing();
  return id.toLowerCase();
}

/** Whether the caller's own record store gives the record (design 2.17); `portalLinks` asks it too. */
export async function readable(t: TenantContext, ref: RecordRef): Promise<boolean> {
  try {
    return (await t.store.get(ref.typeId, ref.id)) !== null;
  } catch (error) {
    // An unknown type, or one the caller may not read at all.
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return false;
    throw error;
  }
}

/**
 * Checks what an invite or an update sets and answers the stored forms (the address trimmed and
 * lower cased, the name trimmed). `selfId`: the user being updated, whose own address is not taken.
 */
async function checked(
  t: TenantContext,
  input: { email?: string | undefined; name?: string | undefined; record?: RecordRef | null },
  selfId: string | null,
): Promise<{ email?: string; name?: string }> {
  const issues: Issue[] = [];
  const out: { email?: string; name?: string } = {};
  if (input.email !== undefined) {
    const email = input.email.trim().toLowerCase();
    if (!plausibleAddress(email)) {
      issues.push({ path: 'email', code: 'invalid_email' });
    } else {
      const [taken] = await t.db.read((tx) =>
        tx.query(
          `select 1 from tenant.portal_users
            where tenant_id = $1::uuid and email = $2 and ($3::uuid is null or id <> $3::uuid)`,
          [tx.tenantId, email, selfId],
        ),
      );
      if (taken) issues.push({ path: 'email', code: 'taken' });
      out.email = email;
    }
  }
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name === '') issues.push({ path: 'name', code: 'required' });
    else if (name.length > PORTAL_USER_NAME_MAX) issues.push({ path: 'name', code: 'too_long' });
    out.name = name;
  }
  if (input.record && !(await readable(t, input.record))) {
    issues.push({ path: 'record', code: 'unknown_record' });
  }
  if (issues.length > 0) throw new Refused(issues);
  return out;
}

/**
 * The labels of the rows' linked records the caller may read, keyed `<typeId>:<id>`; also of the
 * rows of `portalLinks`.
 */
export async function labelsOf(
  t: TenantContext,
  rows: readonly Pick<Row, 'record_type_id' | 'record_id'>[],
): Promise<Map<string, string>> {
  const byType = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.record_type_id === null || r.record_id === null) continue;
    const ids = byType.get(r.record_type_id) ?? new Set<string>();
    ids.add(r.record_id);
    byType.set(r.record_type_id, ids);
  }
  const out = new Map<string, string>();
  for (const [typeId, ids] of byType) {
    let found: Record<string, string>;
    try {
      found = await t.store.labels(typeId, [...ids]);
    } catch (error) {
      // A type the published configuration no longer has, or one the caller cannot read.
      if (error instanceof NotFoundError || error instanceof ForbiddenError) continue;
      throw error;
    }
    for (const [id, label] of Object.entries(found)) out.set(`${typeId}:${id}`, label);
  }
  return out;
}

const iso = (d: Date | null): string | null => (d === null ? null : new Date(d).toISOString());

function toRow(r: Row, labels: Map<string, string>) {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    status: r.status,
    record:
      r.record_type_id === null || r.record_id === null
        ? null
        : {
            typeId: r.record_type_id,
            id: r.record_id,
            label: labels.get(`${r.record_type_id}:${r.record_id}`) ?? null,
          },
    roleIds: r.role_ids,
    invitedAt: new Date(r.invited_at).toISOString(),
    activatedAt: iso(r.activated_at),
    lastSignInAt: iso(r.last_signin_at),
    version: r.version,
  };
}

const answerRow = async (t: TenantContext, r: Row) => toRow(r, await labelsOf(t, [r]));

/** The portal's name in the invitation: the title's English text, else the branding's name. */
async function portalNameOf(t: TenantContext): Promise<string> {
  const en = (await readPortalSettings(t.db))?.title?.en?.trim();
  if (en) return en;
  return (await brandingOf(t.tenant)).name;
}

/**
 * Sends the invitation to `email`: the link is the sign-in page of the tenant's own portal host
 * with the address in the fragment (design 2.6), the inviter is the calling member. Without a
 * portal domain there is no page to link to, and nothing is sent. Throws what the send threw.
 */
async function sendInvitation(t: TenantContext, portalUserId: string, email: string) {
  const signin = await tenantPortalUrl(t.tenant.id, '/signin');
  if (signin === '') {
    console.error('portal: no portal domain is configured; the invitation is not sent');
    return;
  }
  const portalName = await portalNameOf(t);
  await sendPortalInvitation({
    tenantId: t.tenant.id,
    to: email,
    inviterName: t.user.name.trim() || portalName,
    portalName,
    url: `${signin}#email=${encodeURIComponent(email)}`,
    portalUserId,
  });
}

/** The user's row locked for the write, or `Missing`. */
async function lockedRow(tx: TenantWriteTx, id: string): Promise<Row> {
  const [row] = await tx.query<Row>(
    `select ${COLUMNS} from tenant.portal_users
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, id],
  );
  if (!row) throw new Missing();
  return row;
}

/** One write of a status (disable, enable): the row after it. */
function setStatus(
  t: TenantContext,
  id: string,
  action: 'portal.user.disable' | 'portal.user.enable',
): Promise<Row> {
  const disabling = action === 'portal.user.disable';
  return commitChange(t.db, {
    actor: t.actor,
    action,
    object: { kind: 'portal_user', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<Row>(
        `update tenant.portal_users
            set status = case when $3::boolean then 'disabled'
                              when activated_at is not null then 'active'
                              else 'invited' end,
                version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${COLUMNS}`,
        [tx.tenantId, id, disabling],
      );
      if (!row) throw new Missing();
      if (disabling) await endAccess(tx, id);
      return row;
    },
    audit: (row) => ({ portalUserId: id, status: row.status, version: row.version }),
    events: () => [
      {
        topic: disabling ? 'portal.user.disabled' : 'portal.user.enabled',
        payload: { portalUserId: id },
      },
    ],
  });
}

export const portalUsers = {
  list: impl.portalUsers.list.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const cursor = input?.cursor ?? null;
    const limit = input?.limit ?? PORTAL_USERS_PAGE;
    const search = input?.search?.trim() ? likePattern(input.search.trim()) : null;
    const invalidCursor = () =>
      errors.VALIDATION({ data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } });
    if (cursor !== null && !UUID.test(cursor)) throw invalidCursor();
    const rows = await t.db.read(async (tx) => {
      if (cursor !== null) {
        const known = await tx.query(
          'select 1 from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
          [tx.tenantId, cursor],
        );
        if (known.length === 0) return null;
      }
      return tx.query<Row>(PAGE, [cursor, search, input?.status ?? null, limit + 1]);
    });
    if (rows === null) throw invalidCursor();
    const page = rows.slice(0, limit);
    const labels = await labelsOf(t, page);
    return {
      users: page.map((r) => toRow(r, labels)),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    };
  }),

  invite: impl.portalUsers.invite.handler(({ input, context, errors }) =>
    mappedWithRoles(errors, context, !!input.roleIds?.length, async (rightsIn) => {
      const t = tenantContext(context);
      const { email, name } = (await checked(t, input, null)) as { email: string; name: string };
      const record = input.record ? { typeId: input.record.typeId, id: input.record.id } : null;
      const id = newId();
      const row = await commitChange(t.db, {
        actor: t.actor,
        action: 'portal.user.invite',
        object: { kind: 'portal_user', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const roleIds = judgedRoles(t, await rightsIn(tx), {
            before: [],
            named: input.roleIds?.length ? input.roleIds : undefined,
            handedOver: false,
          });
          // After the roles: the lock order, and a refused role is told before a full tenant.
          await underCeiling(t, tx);
          try {
            const [made] = await tx.query<Row>(
              `insert into tenant.portal_users
                 (tenant_id, id, email, name, status, record_type_id, record_id, invited_by,
                  role_ids)
               values ($1::uuid, $2::uuid, $3, $4, 'invited', $5::uuid, $6::uuid, $7::uuid,
                       $8::uuid[])
               returning ${COLUMNS}`,
              [
                tx.tenantId,
                id,
                email,
                name,
                record?.typeId ?? null,
                record?.id ?? null,
                t.user.id,
                roleIds,
              ],
            );
            return made as Row;
          } catch (error) {
            // Another invitation took the address since the check.
            if (isUniqueViolation(error)) throw new Refused([{ path: 'email', code: 'taken' }]);
            throw error;
          }
        },
        audit: (made) => ({ portalUserId: id, record, roleIds: made.role_ids }),
        events: () => [{ topic: INVITED_EVENT, payload: { portalUserId: id } }],
      });
      try {
        await sendInvitation(t, id, email);
      } catch {
        // The user exists; `resendInvitation` sends it again. `sendPortalInvitation` logged why,
        // without the address.
      }
      return answerRow(t, row);
    }),
  ),

  update: impl.portalUsers.update.handler(({ input, context, errors }) => {
    const judges = [input.roleIds, input.email, input.record].some((x) => x !== undefined);
    return mappedWithRoles(errors, context, judges, async (rightsIn) => {
      const t = tenantContext(context);
      const id = idOf(input.id);
      const exists = await t.db.read((tx) =>
        tx.query('select 1 from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid', [
          tx.tenantId,
          id,
        ]),
      );
      if (exists.length === 0) throw new Missing();
      const next = await checked(t, input, id);
      const changed = [
        ...(input.name !== undefined ? ['name'] : []),
        ...(input.email !== undefined ? ['email'] : []),
        ...(input.record !== undefined ? ['record'] : []),
        ...(input.roleIds !== undefined ? ['roleIds'] : []),
      ];
      /** Dead role ids went, although the caller named no roles. */
      let dropped = false;
      const row = await commitChange(t.db, {
        actor: t.actor,
        action: 'portal.user.update',
        object: { kind: 'portal_user', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const rights = await rightsIn(tx);
          const before = await lockedRow(tx, id);
          if (before.version !== input.version) throw new StaleVersion();
          const record =
            input.record === undefined
              ? { typeId: before.record_type_id, id: before.record_id }
              : {
                  typeId: input.record?.typeId.toLowerCase() ?? null,
                  id: input.record?.id.toLowerCase() ?? null,
                };
          const roleIds = judgedRoles(t, rights, {
            before: before.role_ids,
            named: input.roleIds,
            handedOver:
              (next.email !== undefined && next.email !== before.email) ||
              record.typeId !== before.record_type_id ||
              record.id !== before.record_id,
          });
          dropped = input.roleIds === undefined && roleIds.length < before.role_ids.length;
          let after: Row | undefined;
          try {
            [after] = await tx.query<Row>(
              `update tenant.portal_users
                  set email = $3, name = $4, record_type_id = $5::uuid, record_id = $6::uuid,
                      role_ids = $7::uuid[],
                      version = version + 1, updated_at = now()
                where tenant_id = $1::uuid and id = $2::uuid
                returning ${COLUMNS}`,
              [
                tx.tenantId,
                id,
                next.email ?? before.email,
                next.name ?? before.name,
                record.typeId,
                record.id,
                roleIds,
              ],
            );
          } catch (error) {
            if (isUniqueViolation(error)) throw new Refused([{ path: 'email', code: 'taken' }]);
            throw error;
          }
          if (!after) throw new Missing();
          // A new address is another person: nothing issued to the old one stays usable.
          if (after.email !== before.email) await endAccess(tx, id);
          return after;
        },
        audit: (row) => ({
          portalUserId: id,
          changed: dropped ? [...changed, 'roleIds'] : changed,
          record:
            row.record_type_id === null ? null : { typeId: row.record_type_id, id: row.record_id },
          roleIds: row.role_ids,
          version: row.version,
        }),
        events: () => [{ topic: 'portal.user.updated', payload: { portalUserId: id } }],
      });
      return answerRow(t, row);
    });
  }),

  disable: impl.portalUsers.disable.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      return answerRow(t, await setStatus(t, idOf(input.id), 'portal.user.disable'));
    }),
  ),

  enable: impl.portalUsers.enable.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      return answerRow(t, await setStatus(t, idOf(input.id), 'portal.user.enable'));
    }),
  ),

  remove: impl.portalUsers.remove.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const id = idOf(input.id);
      await commitChange(t.db, {
        actor: t.actor,
        action: 'portal.user.remove',
        object: { kind: 'portal_user', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          // The user's codes and sessions go with the row (`on delete cascade`).
          const gone = await tx.query(
            `delete from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid
             returning id`,
            [tx.tenantId, id],
          );
          if (gone.length === 0) throw new Missing();
          return id;
        },
        audit: () => ({ portalUserId: id }),
        events: () => [{ topic: 'portal.user.removed', payload: { portalUserId: id } }],
      });
      return { removed: true as const };
    }),
  ),

  resendInvitation: impl.portalUsers.resendInvitation.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const id = idOf(input.id);
      const email = await commitChange(t.db, {
        actor: t.actor,
        action: 'portal.user.resend',
        object: { kind: 'portal_user', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          // The row lock makes two resends of one user wait for each other.
          const row = await lockedRow(tx, id);
          if (row.status !== 'invited') {
            throw new Refused([{ path: 'id', code: 'not_invited' }]);
          }
          // Every invitation (`invite` and each resend) writes one `portal.user.invited` event in
          // its own transaction, so a resend that committed before this lock was taken is
          // counted (`erp_client` cannot read the audit rows; the message row is written by the
          // send after the commit, so counting those let concurrent resends pass the limit;
          // T20AS15). Both outbox tables are counted (`OUTBOX_SOURCE`, T11A's dated log).
          const [counted] = await tx.query<{ n: number }>(
            `select count(*)::int as n from ${OUTBOX_SOURCE} o
              where o.tenant_id = $1::uuid and o.topic = $2 and o.payload ->> 'portalUserId' = $3
                and o.created_at > now() - interval '24 hours'`,
            [tx.tenantId, INVITED_EVENT, id],
          );
          if ((counted?.n ?? 0) >= PORTAL_INVITATIONS_PER_DAY) {
            throw new Refused([{ path: 'id', code: 'rate_limited' }]);
          }
          return row.email;
        },
        audit: () => ({ portalUserId: id }),
        events: () => [{ topic: INVITED_EVENT, payload: { portalUserId: id } }],
      });
      await sendInvitation(t, id, email);
      return { sent: true as const };
    }),
  ),

  resetSignIn: impl.portalUsers.resetSignIn.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const id = idOf(input.id);
      await commitChange(t.db, {
        actor: t.actor,
        action: PORTAL_RESET_EVENT,
        object: { kind: 'portal_user', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          // The row lock makes two resets of one user, and a reset and a start, wait for each other.
          await lockedRow(tx, id);
          const [counted] = await tx.query<{ n: number }>(
            `select count(*)::int as n from ${OUTBOX_SOURCE} o
              where o.tenant_id = $1::uuid and o.topic = $2 and o.payload ->> 'portalUserId' = $3
                and o.created_at > now() - interval '60 minutes'`,
            [tx.tenantId, PORTAL_RESET_EVENT, id],
          );
          if ((counted?.n ?? 0) >= PORTAL_RESETS_PER_HOUR) {
            throw new Refused([{ path: 'id', code: 'rate_limited' }]);
          }
          await deleteCodes(tx, id);
        },
        audit: () => ({ portalUserId: id }),
        events: () => [{ topic: PORTAL_RESET_EVENT, payload: { portalUserId: id } }],
      });
      return { reset: true as const };
    }),
  ),

  sessionsEnd: impl.portalUsers.sessionsEnd.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const id = idOf(input.id);
      const ended = await commitChange(t.db, {
        actor: t.actor,
        action: 'portal.user.sessions_end',
        object: { kind: 'portal_user', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await lockedRow(tx, id);
          const gone = await tx.query(
            `delete from tenant.portal_sessions
              where tenant_id = $1::uuid and portal_user_id = $2::uuid
              returning id`,
            [tx.tenantId, id],
          );
          return gone.length;
        },
        audit: (n) => ({ portalUserId: id, ended: n }),
        events: () => [{ topic: 'portal.session.ended', payload: { portalUserId: id } }],
      });
      return { ended };
    }),
  ),
};
