// Members, invitations and seats of a tenant, and the tenants of a user, through the sign-in
// library's server API (docs/ARCHITECTURE.md section 11). Handlers use these functions and never
// the `auth` tables. A function that acts for a person takes the request's `headers` (their
// session cookie): the library checks the session and the organization (id = tenant id).
import { authDb, platformApi, type SqlRunner } from '@erp/db';
import { APIError } from 'better-auth/api';
import type { InvitationState } from './changes.ts';
import { createAuth } from './index.ts';
import { instanceOf, invitationRoles, roleIdsOf } from './instance.ts';
import { recordAuthCall } from './keys.ts';
import { withInvitationRule } from './seats.ts';
import type { ClientAuth } from './types.ts';

export interface MemberRow {
  /** The library's member id (not the user id). */
  memberId: string;
  userId: string;
  name: string;
  email: string;
  joinedAt: Date;
}
export interface InvitationRow {
  id: string;
  email: string;
  /** The tenant role ids the invitation carries. */
  roleIds: string[];
  createdAt: Date;
  expiresAt: Date;
}
export interface UserTenant {
  tenantId: string;
  name: string;
  /** The hostname stored with the organization by provisioning; null when none was stored. */
  host: string | null;
}

/** Why the library refused a member or invitation change. */
export type MemberRefusal = 'invalid' | 'forbidden' | 'not_found';

/** The library refused the change; `code` is its error code in lower case. */
export class MemberError extends Error {
  constructor(
    readonly reason: MemberRefusal,
    readonly code: string,
    readonly field: string,
  ) {
    super(`${reason}: ${code}`);
    this.name = 'MemberError';
  }
}

/** What a workspace may still invite: its seats (null: no limit) and its invitations of a day. */
export interface InvitationRoom {
  /** Reads the number of users in force in the transaction that holds the lock of the seats (./seats.ts). */
  seats(tx: SqlRunner): Promise<number | null>;
  perDay: number;
}

/** `inviteMember` made nothing: no free seat (`used` of `limit`), or the day's number is reached. */
export class NoInvitationRoom extends Error {
  constructor(
    readonly reason: 'seats' | 'day',
    readonly used: number,
    readonly limit: number,
  ) {
    super(`no room for an invitation: ${reason}`);
    this.name = 'NoInvitationRoom';
  }
}

const FIELD_OF: Record<string, string> = {
  INVALID_EMAIL: 'email',
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION: 'email',
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: 'email',
};

/** The library's refusal as a `MemberError`; anything else is rethrown. */
function refusal(error: unknown): never {
  if (error instanceof APIError) {
    const status = Number(error.statusCode);
    const body = error.body as { code?: string; message?: string } | undefined;
    const code = (body?.code ?? body?.message ?? 'refused').toString();
    const field = FIELD_OF[code] ?? 'userId';
    if (status === 403) throw new MemberError('forbidden', code.toLowerCase(), field);
    if (status === 404) throw new MemberError('not_found', code.toLowerCase(), field);
    if (status >= 400 && status < 500) throw new MemberError('invalid', code.toLowerCase(), field);
  }
  throw error;
}

type Api = Record<string, (input?: unknown) => Promise<unknown>>;
const apiOf = (auth?: ClientAuth): Api => (auth ?? createAuth()).api as unknown as Api;

const PAGE = 100;

interface LibraryMember {
  id: string;
  userId: string;
  createdAt: Date | string;
  user?: { name?: string | null; email?: string | null };
}
interface LibraryInvitation {
  id: string;
  email: string;
  role?: string | null;
  status: string;
  inviterId?: string | null;
  createdAt: Date | string;
  expiresAt: Date | string;
}

const asDate = (d: Date | string): Date => (d instanceof Date ? d : new Date(d));

const memberRow = (m: LibraryMember): MemberRow => ({
  memberId: m.id,
  userId: m.userId,
  name: m.user?.name ?? '',
  email: m.user?.email ?? '',
  joinedAt: asDate(m.createdAt),
});

const invitationRow = (i: LibraryInvitation): InvitationRow => ({
  id: i.id,
  email: i.email,
  roleIds: roleIdsOf(i.role),
  createdAt: asDate(i.createdAt),
  expiresAt: asDate(i.expiresAt),
});

const isOpen = (i: LibraryInvitation): boolean =>
  i.status === 'pending' && asDate(i.expiresAt).getTime() > Date.now();

/** Every member of the tenant, oldest first, as the signed-in member's session may see them. */
export async function listMembers(
  headers: Headers,
  tenantId: string,
  auth?: ClientAuth,
): Promise<MemberRow[]> {
  const list = apiOf(auth).listMembers;
  if (!list) throw new Error('the sign-in instance has no listMembers endpoint');
  const rows: MemberRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const found = (await list({
      headers,
      query: {
        organizationId: tenantId,
        limit: PAGE,
        offset,
        sortBy: 'createdAt',
        sortDirection: 'asc',
      },
    }).catch(refusal)) as { members?: LibraryMember[] };
    const page = found.members ?? [];
    rows.push(...page.map(memberRow));
    if (page.length < PAGE) return rows;
  }
}

/**
 * Every member of the tenant, oldest first, read from the library's own store. Server code that
 * acts for staff and has no member session (the staff API's tenant detail); a member's own request
 * uses `listMembers`.
 */
export async function listTenantMembers(tenantId: string, auth?: ClientAuth): Promise<MemberRow[]> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  // The adapter's `findMany` returns at most 100 rows unless given a limit: the list is read in
  // pages, keyed on the member id (unique, so a member who joins meanwhile moves no one out of the
  // walk), and sorted by joining time afterwards. A cut list would make members look removed.
  type Member = { id: string; userId: string; createdAt: Date | string };
  const members: Member[] = [];
  for (let after: string | null = null; ; ) {
    const where: { field: string; value: string; operator?: 'gt' }[] = [
      { field: 'organizationId', value: tenantId },
    ];
    if (after !== null) where.push({ field: 'id', value: after, operator: 'gt' });
    const page: Member[] = await adapter.findMany<Member>({
      model: 'member',
      where,
      limit: PAGE,
      sortBy: { field: 'id', direction: 'asc' },
    });
    members.push(...page);
    if (page.length < PAGE) break;
    after = page[page.length - 1]?.id ?? null;
  }
  if (members.length === 0) return [];
  members.sort((a, b) => asDate(a.createdAt).getTime() - asDate(b.createdAt).getTime());
  const byId = new Map<string, { id: string; name?: string | null; email?: string | null }>();
  const userIds = members.map((m) => m.userId);
  for (let i = 0; i < userIds.length; i += PAGE) {
    const ids = userIds.slice(i, i + PAGE);
    const users = await adapter.findMany<{
      id: string;
      name?: string | null;
      email?: string | null;
    }>({ model: 'user', where: [{ field: 'id', value: ids, operator: 'in' }], limit: ids.length });
    for (const u of users) byId.set(u.id, u);
  }
  return members.map((m) => memberRow({ ...m, user: byId.get(m.userId) ?? undefined }));
}

/**
 * The names of these users as the library's store has them (the name, else the email address),
 * for the ids that exist. The caller passes only user ids it read from its own tenant's rows.
 */
export async function userNames(
  userIds: readonly string[],
  auth?: ClientAuth,
): Promise<Map<string, string>> {
  const wanted = [...new Set(userIds)];
  if (wanted.length === 0) return new Map();
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const users = await adapter.findMany<{ id: string; name?: string | null; email?: string | null }>(
    { model: 'user', where: [{ field: 'id', value: wanted, operator: 'in' }] },
  );
  return new Map(users.map((u) => [u.id, u.name?.trim() || u.email || '']));
}

/** The member of the tenant with this user id, or null (also for a user of another tenant). */
export async function findMember(
  headers: Headers,
  tenantId: string,
  userId: string,
  auth?: ClientAuth,
): Promise<MemberRow | null> {
  const list = apiOf(auth).listMembers;
  if (!list) throw new Error('the sign-in instance has no listMembers endpoint');
  const found = (await list({
    headers,
    query: {
      organizationId: tenantId,
      limit: 1,
      filterField: 'userId',
      filterOperator: 'eq',
      filterValue: userId,
    },
  }).catch(refusal)) as { members?: LibraryMember[] };
  const first = found.members?.[0];
  // The library compares ids as the database does, which reads another spelling of an id (upper
  // case) as the same id. A user id is the text the product gave out: any other spelling names
  // nobody, so a caller never acts on a member under an id the tenant's own tables do not hold.
  return first && first.userId === userId ? memberRow(first) : null;
}

/**
 * Every pending invitation of the tenant, read from the library's own store in one read sized by
 * a count (as `listTenantMembers`). For a member only after the library allowed them to list them;
 * server code without a caller shows them to nobody (`invitationsOf`, `openInvitationsBy`).
 */
async function pendingInvitations(
  tenantId: string,
  auth?: ClientAuth,
): Promise<LibraryInvitation[]> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const where = [
    { field: 'organizationId', value: tenantId },
    { field: 'status', value: 'pending' },
  ];
  const total = await adapter.count({ model: 'invitation', where });
  if (total === 0) return [];
  return adapter.findMany<LibraryInvitation>({ model: 'invitation', where, limit: total + PAGE });
}

/**
 * The open invitations this user made in the tenant, whoever asks. Server code; it needs no session.
 */
export async function openInvitationsBy(
  tenantId: string,
  inviterId: string,
  auth?: ClientAuth,
): Promise<InvitationRow[]> {
  const pending = await pendingInvitations(tenantId, auth);
  return pending.filter((i) => i.inviterId === inviterId && isOpen(i)).map(invitationRow);
}

/**
 * Moves an invitation from one state to another in the library's own store; false when it was not
 * in the state `from`. Writes no audit row: the caller does (./changes.ts).
 */
export async function moveInvitation(
  invitationId: string,
  from: InvitationState,
  to: InvitationState,
  auth?: ClientAuth,
): Promise<boolean> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const moved = await adapter.incrementOne({
    model: 'invitation',
    where: [
      { field: 'id', value: invitationId },
      { field: 'status', value: from },
    ],
    increment: {},
    set: { status: to },
  });
  return moved !== null;
}

/** The open (pending and not expired) invitations of the tenant, newest first. */
export async function listInvitations(
  headers: Headers,
  tenantId: string,
  auth?: ClientAuth,
): Promise<InvitationRow[]> {
  const list = apiOf(auth).listInvitations;
  if (!list) throw new Error('the sign-in instance has no listInvitations endpoint');
  // The library checks the session and the membership, then answers.
  let found = (await list({ headers, query: { organizationId: tenantId } }).catch(
    refusal,
  )) as LibraryInvitation[];
  // Its answer stops at 100 invitations of any status, oldest first (its `findMany` has no limit
  // of its own), and a workspace keeps every invitation it ever made: from the 101st on, an open
  // invitation was never listed and so could not be revoked. A full answer of the library is
  // therefore read again, whole, from the library's store.
  if (found.length >= PAGE) found = await pendingInvitations(tenantId, auth);
  return found
    .filter(isOpen)
    .map(invitationRow)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * The seats in use in a tenant: its members plus its open invitations. Server code; it asks the
 * library's own store, so it needs no session.
 */
export async function countSeats(tenantId: string, auth?: ClientAuth): Promise<number> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const members = await adapter.count({
    model: 'member',
    where: [{ field: 'organizationId', value: tenantId }],
  });
  const open = await adapter.count({
    model: 'invitation',
    where: [
      { field: 'organizationId', value: tenantId },
      { field: 'status', value: 'pending' },
      { field: 'expiresAt', value: new Date(), operator: 'gt' },
    ],
  });
  return members + open;
}

/** Whether the user is a member of the tenant. Server code; it needs no session. */
export async function isMember(
  tenantId: string,
  userId: string,
  auth?: ClientAuth,
): Promise<boolean> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const n = await adapter.count({
    model: 'member',
    where: [
      { field: 'organizationId', value: tenantId },
      { field: 'userId', value: userId },
    ],
  });
  return n > 0;
}

/**
 * The member of the tenant with this user id, read now from the library's own store (no cache),
 * or null: also for a user of another tenant, and for another spelling of the id. Server code
 * that acts for a member without their session (a notification's recipient); it needs none.
 */
export async function tenantMember(
  tenantId: string,
  userId: string,
  auth?: ClientAuth,
): Promise<MemberRow | null> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const member = await adapter.findOne<{ id: string; userId: string; createdAt: Date | string }>({
    model: 'member',
    where: [
      { field: 'organizationId', value: tenantId },
      { field: 'userId', value: userId },
    ],
  });
  // As `findMember`: only the id as the product gave it out names the member.
  if (!member || member.userId !== userId) return null;
  const user = await adapter.findOne<{ id: string; name?: string | null; email?: string | null }>({
    model: 'user',
    where: [{ field: 'id', value: userId }],
  });
  return memberRow({ ...member, user: user ?? undefined });
}

/**
 * The member of the tenant with this address (in any case, blanks around it ignored), read now
 * like `tenantMember`, or null: for a user of another tenant only, for an invited person who has
 * not accepted and for an unknown address. Server code; it needs no session. Only the job that
 * sends a share calls it, to tell a member's address from an outside one: its answer says who is
 * a member, so no request may reach it.
 */
export async function tenantMemberByEmail(
  tenantId: string,
  email: string,
  auth?: ClientAuth,
): Promise<MemberRow | null> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const user = await adapter.findOne<{ id: string }>({
    model: 'user',
    where: [{ field: 'email', value: email.trim().toLowerCase() }],
  });
  return user ? tenantMember(tenantId, user.id, auth) : null;
}

/**
 * The invitations a tenant created in the last 24 hours, whatever their status (F-11): revoking
 * one does not give its place back.
 */
export async function invitationsInLastDay(tenantId: string): Promise<number> {
  recordAuthCall('invitation', 'invitationsInLastDay', 'organization_id');
  const rows = await authDb().query<{ n: number }>(
    'select platform_api.auth_invitation_count_recent($1::uuid) as n',
    [tenantId],
  );
  return Number(rows[0]?.n ?? 0);
}

/**
 * Invites an address to the tenant with the given tenant roles, as the signed-in member. The
 * request mails nothing: the job `auth.invitation.email` mails the invitation from the event
 * `invitation.create`. `room` is asked in the step that writes the invitation (./seats.ts), so
 * invitations made at one moment do not pass it together: `NoInvitationRoom` when it is full.
 * Without `room` nothing is counted.
 */
export async function inviteMember(
  headers: Headers,
  tenantId: string,
  email: string,
  roleIds: readonly string[],
  auth?: ClientAuth,
  room?: InvitationRoom,
): Promise<InvitationRow> {
  const create = apiOf(auth).createInvitation;
  if (!create) throw new Error('the sign-in instance has no createInvitation endpoint');
  const invite = () =>
    invitationRoles.run({ roleIds }, () =>
      create({ headers, body: { email, role: 'member', organizationId: tenantId } }),
    );
  const checked = (of: InvitationRoom) =>
    withInvitationRule(
      {
        tenantId,
        async check(counts, tx) {
          const seats = await of.seats(tx);
          if (seats !== null) {
            const used = (await counts.members()) + (await counts.open());
            if (used + 1 > seats) throw new NoInvitationRoom('seats', used, seats);
          }
          const today = await counts.recent();
          if (today >= of.perDay) throw new NoInvitationRoom('day', today, of.perDay);
        },
      },
      invite,
    );
  const made = (await (room ? checked(room) : invite()).catch(refusal)) as LibraryInvitation;
  return invitationRow({ ...made, role: roleIds.join(',') });
}

/** Cancels an open invitation of the tenant; false when the tenant has no such invitation. */
export async function revokeInvitation(
  headers: Headers,
  tenantId: string,
  invitationId: string,
  auth?: ClientAuth,
): Promise<boolean> {
  const open = await listInvitations(headers, tenantId, auth);
  if (!open.some((i) => i.id === invitationId)) return false;
  const cancel = apiOf(auth).cancelInvitation;
  if (!cancel) throw new Error('the sign-in instance has no cancelInvitation endpoint');
  await cancel({ headers, body: { invitationId } }).catch(refusal);
  return true;
}

/** Removes a user from the tenant; false when the user is not one of its members. */
export async function removeMember(
  headers: Headers,
  tenantId: string,
  userId: string,
  auth?: ClientAuth,
): Promise<boolean> {
  const member = await findMember(headers, tenantId, userId, auth);
  if (!member) return false;
  const remove = apiOf(auth).removeMember;
  if (!remove) throw new Error('the sign-in instance has no removeMember endpoint');
  await remove({
    headers,
    body: { memberIdOrEmail: member.memberId, organizationId: tenantId },
  }).catch(refusal);
  return true;
}

/**
 * Removes a user from the tenant for a caller without a session (the tenant's directory), through
 * the library's store (`auth_member_delete`); the member id, or null when the user is no member.
 * None of the library's hooks and checks run: the caller records `member.remove` and ends the
 * sessions, and the only owner is removed too.
 */
export async function removeOrganizationMember(
  tenantId: string,
  userId: string,
  auth?: ClientAuth,
): Promise<string | null> {
  const member = await tenantMember(tenantId, userId, auth);
  if (!member) return null;
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  await adapter.delete({ model: 'member', where: [{ field: 'id', value: member.memberId }] });
  return member.memberId;
}

/** An invitation as the audit log names it. */
export interface InvitationRef {
  id: string;
  email: string;
}

/**
 * The pending invitations of the tenant to the user's address, or none when none of them is open. An
 * open one lets a person who is no member sign in and join. Server code; it needs no session.
 */
export async function invitationsOf(
  tenantId: string,
  userId: string,
  auth?: ClientAuth,
): Promise<InvitationRef[]> {
  const { internalAdapter } = await instanceOf(auth ?? createAuth()).$context;
  const email = (await internalAdapter.findUserById(userId))?.email?.trim().toLowerCase() ?? '';
  // Asked first: most people have none, and the list below is all of the tenant's.
  if (email === '' || !(await platformApi().signin_invitation_open(tenantId, email))) return [];
  return (await pendingInvitations(tenantId, auth))
    .filter((invitation) => invitation.email.toLowerCase() === email)
    .map(({ id, email: address }) => ({ id, email: address }));
}

/**
 * Cancels those of `invitations` that are still pending, as the library's own cancellation does, and
 * returns them; the caller records `invitation.cancel`.
 */
export async function cancelInvitations(
  invitations: readonly InvitationRef[],
  auth?: ClientAuth,
): Promise<InvitationRef[]> {
  const cancelled: InvitationRef[] = [];
  for (const invitation of invitations) {
    if (await moveInvitation(invitation.id, 'pending', 'canceled', auth))
      cancelled.push(invitation);
  }
  return cancelled;
}

/** The address of an invitation of the tenant that was cancelled, or null for any other. */
export async function cancelledInvitation(
  tenantId: string,
  id: string,
  auth?: ClientAuth,
): Promise<InvitationRef | null> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const found = await adapter.findOne<LibraryInvitation & { organizationId: string }>({
    model: 'invitation',
    where: [{ field: 'id', value: id }],
  });
  if (found?.organizationId !== tenantId || found.status !== 'canceled') return null;
  return { id: found.id, email: found.email };
}

/** The tenants the signed-in user is a member of, with the hostname stored by provisioning. */
export async function userTenants(headers: Headers, auth?: ClientAuth): Promise<UserTenant[]> {
  const list = apiOf(auth).listOrganizations;
  if (!list) throw new Error('the sign-in instance has no listOrganizations endpoint');
  const found = (await list({ headers })) as {
    id: string;
    name: string;
    metadata?: unknown;
  }[];
  return found.map((o) => ({ tenantId: o.id, name: o.name, host: hostOfMetadata(o.metadata) }));
}

/** The hostname provisioning stored in an organization's `metadata`, or null. */
export function hostOfMetadata(metadata: unknown): string | null {
  let value = metadata;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const host = (value as { host?: unknown } | null)?.host;
  return typeof host === 'string' && host !== '' ? host : null;
}
