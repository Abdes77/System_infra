// The seat limit, kept where a seat is taken. An invitation and a membership each take a seat, and a
// limit that is only counted before the row is written is passed by requests at one moment: each
// counts before the others write (the sign-in library's own `membershipLimit` is such a count). So
// the adapter of the client instance (./adapter-functions.ts) writes a row of `invitation` or
// `member` for which a rule is set in one short transaction: a lock on the tenant, the rule's count,
// the row. The second of two waits for the first and counts what it wrote.
//
// Who sets the rule: `inviteMember` (./members.ts) for the invitation it makes; for a membership the
// library's `membershipLimit` (./instance.ts), which every way in passes (an accepted invitation, a
// single sign-on, the directory), with what the caller asked for beside it (`withSeats`). The limit
// is read before the transaction: its holder must never wait for a second connection of the platform
// pool, which is small and may be full of requests waiting for this very lock.
//
// Provisioning makes the owner a member before the tenant has a limit: no rule, no lock.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SqlRunner } from '@erp/db';
import { APIError } from 'better-auth/api';
import { recordAuthCall } from './keys.ts';

/** What a rule may count, in the transaction that holds the lock. */
export interface SeatCounts {
  members(): Promise<number>;
  /** The open invitations. */
  open(): Promise<number>;
  /** Whether the address holds one of the open invitations. */
  openFor(email: string): Promise<boolean>;
  /** The invitations of the last 24 hours, whatever their status. */
  recent(): Promise<number>;
}

/** What must hold for the tenant's next row; throws to write none. */
export interface SeatRule {
  tenantId: string;
  check(counts: SeatCounts): Promise<void>;
  /** Whoever takes the seat: their open invitations are closed with it (`closeInvitations`). */
  joining?: { email: string; closed: ClosedInvitation[] };
}

export interface ClosedInvitation {
  id: string;
  email: string;
}

/** The seats a caller asks for beside the member limit: open invitations take one too. */
export interface SeatsAsked {
  /** Infinity: no limit. */
  limit: number;
  /**
   * The person's verified address, or null. While it holds an open invitation, the seat they take is
   * the one that holds. Asked where the seat is taken, for the invitation may be gone by then.
   */
  email: string | null;
}

interface Scope {
  invitation?: SeatRule;
  member?: SeatRule;
  asked?: SeatsAsked | undefined;
  closed?: ClosedInvitation[];
}

const scope = new AsyncLocalStorage<Scope>();

/** Runs `work`, whose invitation is written only when `rule` holds. */
export const withInvitationRule = <T>(rule: SeatRule, work: () => Promise<T>): Promise<T> =>
  scope.run({ invitation: rule }, work);

/**
 * Runs `work`, whose membership also needs a free seat as `asked` counts them. The invitations it
 * closes are added to `closed`.
 */
export const withSeats = <T>(
  asked: SeatsAsked | undefined,
  closed: ClosedInvitation[],
  work: () => Promise<T>,
): Promise<T> => scope.run({ asked, closed }, work);

/** The library's own refusal of a member over its limit. */
const full = () =>
  new APIError('FORBIDDEN', {
    code: 'ORGANIZATION_MEMBERSHIP_LIMIT_REACHED',
    message: 'Organization membership limit reached',
  });

/**
 * Sets the member limit the library was just told for the membership this call goes on to write.
 * A limit of infinity needs no count.
 */
export function limitMembers(tenantId: string, limit: number): void {
  const now = scope.getStore();
  // Every call of an instance runs in a scope (`inSeatScope`): without one the limit would be lost.
  if (!now) throw new Error('auth: a member limit outside a call of the sign-in instance');
  const asked = now.asked;
  if (limit === Number.POSITIVE_INFINITY && !asked) {
    delete now.member;
    return;
  }
  now.member = {
    tenantId,
    ...(asked?.email ? { joining: { email: asked.email, closed: now.closed ?? [] } } : {}),
    async check(counts) {
      const members = await counts.members();
      if (members >= limit) throw full();
      if (!asked) return;
      const used = members + (await counts.open());
      if (used < asked.limit) return;
      if (used > asked.limit || asked.email === null) throw full();
      if (!(await counts.openFor(asked.email))) throw full();
    },
  };
}

interface Instance {
  handler(request: Request): Promise<Response>;
  api: object;
}

/** `instance` with its handler and every endpoint run in a scope; a call inside another keeps it. */
export function inSeatScope<I extends Instance>(instance: I): I {
  const scoped = <T>(work: () => T): T => (scope.getStore() ? work() : scope.run({}, work));
  const api = Object.fromEntries(
    Object.entries(instance.api).map(([name, endpoint]) => [
      name,
      typeof endpoint !== 'function'
        ? endpoint
        : new Proxy(endpoint, {
            apply: (target, self, args) => scoped(() => Reflect.apply(target, self, args)),
          }),
    ]),
  );
  return { ...instance, api, handler: (request) => scoped(() => instance.handler(request)) };
}

/** The rule in force for a new row of `model` in the tenant, or null. */
export function seatRuleOf(model: string, tenantId: unknown): SeatRule | null {
  const now = scope.getStore();
  const rule = model === 'member' ? now?.member : model === 'invitation' ? now?.invitation : null;
  if (!rule) return null;
  // A rule of another tenant says nothing about this one: refuse rather than write unchecked.
  if (rule.tenantId !== tenantId) throw new Error(`auth: the seat rule is of another tenant`);
  return rule;
}

/**
 * Takes the lock of the tenant's seats for the rest of the transaction `tx`, then asks the rule.
 * Each count is a statement of its own after the lock, so (read committed) it sees what the holder
 * before it committed.
 */
export async function holdSeats(tx: SqlRunner, rule: SeatRule): Promise<void> {
  const { tenantId } = rule;
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('auth.seats:' || $1::text, 0))`, [
    tenantId,
  ]);
  const count = async (fn: string): Promise<number> => {
    const [row] = await tx.query<{ n: number }>(`select platform_api.${fn}($1::uuid) as n`, [
      tenantId,
    ]);
    return Number(row?.n ?? 0);
  };
  await rule.check({
    members: () => {
      recordAuthCall('member', 'count', 'organization_id');
      return count('auth_member_count');
    },
    open: () => {
      recordAuthCall('invitation', 'count', 'organization_id');
      return count('auth_invitation_count_open');
    },
    openFor: async (email) => {
      const [row] = await tx.query<{ open: boolean }>(
        'select platform_api.signin_invitation_open($1::uuid, $2::text) as open',
        [tenantId, email],
      );
      return row?.open === true;
    },
    recent: () => {
      recordAuthCall('invitation', 'invitationsInLastDay', 'organization_id');
      return count('auth_invitation_count_recent');
    },
  });
}

/**
 * Closes the open invitations of whoever just took a seat, in the transaction `tx` that wrote their
 * membership: each would hold a second seat for the same person until it runs out.
 */
export async function closeInvitations(tx: SqlRunner, rule: SeatRule): Promise<void> {
  const { tenantId, joining } = rule;
  if (!joining) return;
  const email = joining.email.toLowerCase();
  const open = async () => {
    const [row] = await tx.query<{ open: boolean }>(
      'select platform_api.signin_invitation_open($1::uuid, $2::text) as open',
      [tenantId, email],
    );
    return row?.open === true;
  };
  // Asked first: most people have none, and the list is all of the tenant's.
  if (!(await open())) return;
  const PAGE = 200;
  for (let offset = 0; ; offset += PAGE) {
    const rows = await tx.query<{ id: string; email: string; status: string }>(
      `select i->>'id' as id, i->>'email' as email, i->>'status' as status
         from platform_api.auth_invitation_list($1::uuid, $2::int, $3::int) as i`,
      [tenantId, PAGE, offset],
    );
    for (const row of rows) {
      if (row.status !== 'pending' || row.email.toLowerCase() !== email) continue;
      const [moved] = await tx.query<{ n: number }>(
        `select platform_api.auth_invitation_update($1::uuid, '{"status":"canceled"}'::jsonb,
                                                    'pending') as n`,
        [row.id],
      );
      if (Number(moved?.n ?? 0) > 0) joining.closed.push({ id: row.id, email: row.email });
    }
    if (rows.length < PAGE) return;
  }
}
