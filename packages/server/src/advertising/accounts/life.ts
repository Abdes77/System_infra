// The life of an account (Q41.1123). `setAccountStatus` is the only code that changes `status`, along
// `ACCOUNT_LIFE`; `closed` is final. The two functions that take a transaction leave the audit row and
// the event to the caller's `commitChange` (`accountAudit`, `accountEvent`); the notification of the
// tenant hangs on that event (TADSS27).
import {
  type Actor,
  type JsonObject,
  type OutboxEvent,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { adsNow } from '../core/clock.ts';
import { lockSettings } from '../core/settings.ts';
import type { WireErrorClass } from '../wire.ts';
import { AccountInUse, type NamedAs, type RouteInput, routeText, withRoute } from './routes.ts';
import {
  ACCOUNT_COLUMNS,
  type AccountStatus,
  type AdsAccountRow,
  commitUnless,
  lockAccount,
  NoChange,
  readAccount,
  toAccount,
} from './rows.ts';

/** Every allowed move, by the status it starts from. */
export const ACCOUNT_LIFE: Readonly<Record<AccountStatus, readonly AccountStatus[]>> = {
  requested: ['active', 'closed'],
  active: ['lost_access', 'closed'],
  lost_access: ['active', 'closed'],
  closed: [],
};

/** Who decided: a person of the tenant, one of our staff, or an answer of the platform. */
export type AccountDecider = 'tenant' | 'staff' | 'platform';

/** A move that `ACCOUNT_LIFE` does not have. */
export class AccountLifeError extends Error {
  constructor(
    readonly from: AccountStatus,
    readonly to: AccountStatus,
  ) {
    super(`an account cannot go from ${from} to ${to}`);
    this.name = 'AccountLifeError';
  }
}

export interface AccountMove {
  before: AdsAccountRow;
  after: AdsAccountRow;
  by: AccountDecider;
}

/** The event of a new status, once in the commit that writes it: TADA and TADSS27 listen. */
export const accountEvent = ({
  id,
  status,
  needs,
}: Pick<AdsAccountRow, 'id' | 'status' | 'needs'>): OutboxEvent => ({
  topic: 'advertising.account.changed',
  payload: { accountId: id, status, needs },
});

/** The audit detail of a move. */
export const accountAudit = ({ before, after, by }: AccountMove): JsonObject => ({
  accountId: after.id,
  from: before.status,
  to: after.status,
  needs: after.needs,
  by,
});

/** An account that runs has an id at the platform: without one two rows of it could stand side by side. */
export function needsExternalId(status: AccountStatus, externalId: string | null): void {
  if (status === 'active' && externalId === null) {
    throw new ValidationError([{ path: 'externalId', code: 'required' }]);
  }
}

const updated = (rows: Record<string, unknown>[]): AdsAccountRow => {
  const [row] = rows;
  if (row === undefined) throw new Error('the locked row of ads_accounts is gone');
  return toAccount(row);
};

/**
 * Moves an account to a new status in the caller's transaction, also one of the staff app. Null, and
 * nothing written, when it has that status already: another was first. `AccountLifeError` for a move
 * that does not exist, `not_found` for an id that is not this tenant's, `required` for `active`
 * without an id at the platform. `needs` says what somebody must do; without it no need stands on.
 *
 * The caller holds the tenant's lock (`lockSettings`). Before `active` out of `lost_access` it holds
 * the account's routes too (`withRoute`), which may have been given up meanwhile.
 */
export async function setAccountStatus(
  tx: TenantWriteTx,
  input: {
    accountId: string;
    to: AccountStatus;
    needs?: string | null;
    by: AccountDecider;
    now: string;
  },
): Promise<AccountMove | null> {
  const { accountId, to, needs = null, by, now } = input;
  const before = await lockAccount(tx, accountId);
  if (before.status === to) return null;
  if (!ACCOUNT_LIFE[before.status].includes(to)) throw new AccountLifeError(before.status, to);
  needsExternalId(to, before.externalId);
  // Our own sign-in reaches a managed account, so its needs are for staff.
  const who = before.origin === 'managed' ? 'staff' : 'tenant';
  const rows = await tx.query(
    `update tenant.ads_accounts
        set status = $3::text, closed_at = case when $3::text = 'closed' then $4::timestamptz end,
            needs = $5::text, needs_who = $6::text, needs_from = null,
            access_error_at = case when $3::text = 'lost_access' then access_error_at end,
            updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid
      returning ${ACCOUNT_COLUMNS}`,
    [tx.tenantId, before.id, to, now, needs, needs === null ? null : who],
  );
  return { before, after: updated(rows), by };
}

/**
 * Writes what the platform says of a managed account, in the caller's transaction; a value left out
 * stays. Refused for a connected account and a closed one. The route of a new identity is claimed
 * before (`withRoute`, kind `page`), around the commit this runs in.
 *
 * The caller holds the tenant's lock (`lockSettings`).
 */
export async function setManagedFacts(
  tx: TenantWriteTx,
  input: {
    accountId: string;
    identityId?: string | null;
    usable?: boolean;
    payable?: boolean | null;
    openedAt?: string | null;
    now: string;
  },
): Promise<{ before: AdsAccountRow; after: AdsAccountRow }> {
  const before = await lockAccount(tx, input.accountId);
  const refuse = (path: string, code: string) => new ValidationError([{ path, code }]);
  if (before.origin !== 'managed') throw refuse('accountId', 'not_managed');
  if (before.status === 'closed') throw refuse('accountId', 'account_closed');
  const { identityId = before.identityId, openedAt = before.openedAt } = input;
  const { usable = before.usable, payable = before.payable } = input;
  const rows = await tx.query(
    `update tenant.ads_accounts
        set identity_id = $3::text, usable = $4::boolean, payable = $5::boolean,
            opened_at = $6::timestamptz, updated_at = $7::timestamptz
      where tenant_id = $1::uuid and id = $2::uuid
      returning ${ACCOUNT_COLUMNS}`,
    [tx.tenantId, before.id, identityId, usable, payable, openedAt, input.now],
  );
  return { before, after: updated(rows) };
}

/** Two refusals within this time are a lost access; one alone can be the platform's passing fault. */
const TWICE_WITHIN_MS = 10 * 60 * 1000;

/** The change of `noteAccessError` and `noteAccessWorked`; `apply` gets the locked account. */
const noteAccess = (
  db: TenantDb,
  actor: Actor,
  accountId: string,
  what: 'error' | 'worked',
  apply: (tx: TenantWriteTx, account: AdsAccountRow) => Promise<AccountMove | null>,
): Promise<AccountMove | null> =>
  commitUnless<AccountMove | null>(db, {
    actor,
    action: `advertising.account.access_${what}`,
    object: { kind: 'advertising.account', id: accountId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockSettings(tx);
      return apply(tx, await lockAccount(tx, accountId));
    },
    audit: (move) => (move === null ? { accountId } : accountAudit(move)),
    events: (move) => [
      move === null
        ? { topic: 'advertising.access.changed', payload: { accountId } }
        : accountEvent(move.after),
    ],
  });

const writeAccessError = (tx: TenantWriteTx, accountId: string, at: string | null) =>
  tx.query(
    `update tenant.ads_accounts set access_error_at = $3::timestamptz, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, accountId, at],
  );

/**
 * Counts an error of a request to an active account's platform: the second `auth` or `permission`
 * within 10 minutes, or `sign_in_again` at once, takes the account to `lost_access` with the need
 * `sign_in`. Answers that move, else null. Other classes, and an account in another status, change
 * nothing. An error whose binding says `not_the_account` is not given here.
 */
export async function noteAccessError(
  db: TenantDb,
  actor: Actor,
  input: { accountId: string; class: WireErrorClass | 'sign_in_again'; now: string },
): Promise<AccountMove | null> {
  const { accountId, class: kind, now } = input;
  if (kind !== 'auth' && kind !== 'permission' && kind !== 'sign_in_again') return null;
  return noteAccess(db, actor, accountId, 'error', async (tx, account) => {
    if (account.status !== 'active') throw new NoChange(null);
    const first = account.accessErrorAt;
    // Requests side by side may end in another order than they began.
    const apart = first === null ? null : Math.abs(Date.parse(now) - Date.parse(first));
    if (kind === 'sign_in_again' || (apart !== null && apart <= TWICE_WITHIN_MS)) {
      const lost = { accountId, to: 'lost_access', needs: 'sign_in', by: 'platform', now } as const;
      return setAccountStatus(tx, lost);
    }
    await writeAccessError(tx, accountId, now);
    return null;
  });
}

/**
 * An answer of the account's platform that worked: the error before it no longer counts, and an
 * account in `lost_access` is active again. Its routes may have been given up meanwhile, so those that
 * nobody holds are claimed first; with another tenant holding one it stays in `lost_access`. Answers
 * the move, else null; without anything to clear it only reads.
 */
export async function noteAccessWorked(
  db: TenantDb,
  actor: Actor,
  { accountId, now, namedAs }: { accountId: string; now: string; namedAs: NamedAs | undefined },
): Promise<AccountMove | null> {
  const seen = await readAccount(db, accountId);
  if (seen === null) throw new ValidationError([{ path: 'accountId', code: 'not_found' }]);
  const lost = seen.status === 'lost_access';
  if (!lost && seen.accessErrorAt === null) return null;
  const commit = (hasRoutes: boolean) =>
    noteAccess(db, actor, accountId, 'worked', async (tx, account) => {
      if (account.status === 'lost_access' && hasRoutes) {
        return setAccountStatus(tx, { accountId, to: 'active', by: 'platform', now });
      }
      if (account.status !== 'active' || account.accessErrorAt === null) throw new NoChange(null);
      await writeAccessError(tx, accountId, null);
      return null;
    });
  const { platform, origin, externalId, identityId } = seen;
  if (!lost || externalId === null) return commit(false);
  const wanted: RouteInput[] = [{ platform, kind: 'account', externalId, accountId }];
  // Not the Page of a managed account: without its route it gave the Page up.
  if (origin === 'connected' && identityId !== null) {
    wanted.push({ platform, kind: 'page', externalId: identityId, accountId, namedAs });
  }
  let work = () => commit(true);
  for (const route of wanted) {
    const text = routeText(route.kind, { ...route, namedAs });
    const holder = await platformApi().ads_route_find(platform, route.kind, text, adsNow());
    if (holder !== null && holder.tenantId !== db.tenantId) return null;
    const next = work;
    if (holder === null) work = () => withRoute(db, route, next);
  }
  try {
    return await work();
  } catch (error) {
    if (error instanceof AccountInUse) return null;
    throw error;
  }
}
