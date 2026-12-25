// The advertising transport (docs/design/part-41.md 14.3; autobuild/SPEC.md Q41.415, Q41.416): the
// one way a request that a platform's wire built leaves for that platform. `sendWire` runs every
// check in the order of the contract and answers what happened; nothing is sent when a check
// fails, and what may have arrived is never called unsent.
//
// An account under our manager goes out with our manager's credential, which reaches every tenant's
// account: there the account check of line 4 is all that keeps two tenants apart. So the `origin` of
// the row alone chooses the credential, and nothing a tenant wrote does; and such a request must also
// stay below its own account (`reach.ts`).
//
// `sendForSlot` is the same for an account under our manager that no tenant looks after any more: the
// row is made from our slot, no feature is asked, and before all else the request must be one that only
// looks, stops or caps (`own.ts`).
//
// Never call one of them inside a database transaction. It waits for a slot, may refresh a token and
// waits for the platform, together longer than a minute: a transaction would hold its locks and its
// connection that long, the stored token and the alarm would not be part of it, and a rollback
// would forget a request that the platform has carried out.
import type { Actor, TenantDb } from '@erp/db';
import { asksForPageToken, checkAccount } from './accounts.ts';
import {
  closedFor,
  connectionSource,
  noteWrongAccount,
  notSent,
  sendThrough,
} from './connected.ts';
import { ourCenterFor } from './discovery.ts';
import { managedSource } from './managed.ts';
import { mayOwn, SLOT_ACCOUNT_ID } from './own.ts';
import { paceKeyOf } from './pacing.ts';
import { isPageId, sendAsPage } from './page.ts';
import type { BuiltAdsPlatform } from './platforms.ts';
import { staysInAccount } from './reach.ts';
import { onlyReduces } from './reduces.ts';
import { checkRequest, copyOf } from './request.ts';
import type { AdsPlatform, WireRequest, WireResponse } from './wire-types.ts';

export { registerPlatformStop } from './connected.ts';
export { sendDiscovery, signedInAccounts } from './discovery.ts';
export { managerOf, platformAvailable, setFakeWire } from './fake.ts';
export { sendManager } from './managed.ts';
export { noteRate } from './pacing.ts';

/** Who an account is reached through. The row is TADS's `ads_accounts`; TADH takes it as a value. */
export interface AccountRef {
  id: string;
  platform: AdsPlatform;
  origin: 'managed' | 'connected';
  externalId: string;
  parentExternalId: string | null;
  connectionId: string | null;
}
export interface SendInput {
  /** Fixes the tenant. */
  db: TenantDb;
  actor: Actor;
  /** Reads the account of this tenant by our id; null when it is not the tenant's. */
  account: { id: string; load(db: TenantDb, id: string): Promise<AccountRef | null> };
  hosts: readonly string[];
  request: WireRequest;
  accountOf(request: WireRequest): string | null;
  /** When the request names no account: the platform ids it names, and the check that they are this account's. */
  objects?: {
    ids: readonly string[];
    owned(db: TenantDb, accountId: string, ids: readonly string[]): Promise<boolean>;
  };
  /** Requests this call costs in the platform's pacing; default 1. */
  cost?: number;
  /** 'safety' skips the tenant's share and may use the reserve, never more than the platform's limit. */
  priority?: 'normal' | 'safety';
}
export type SendAnswer =
  | { kind: 'answered'; response: WireResponse }
  /** Nothing was sent. */
  | {
      kind: 'not_sent';
      reason:
        | 'not_available'
        | 'feature_off'
        | 'no_account'
        | 'wrong_account'
        | 'sign_in_again'
        | 'paced'
        | 'platform_stopped';
      retryAfterMs: number | null;
    }
  /** It may have arrived. */
  | { kind: 'lost'; code: string };

/**
 * Sends a wire's request for one account of the tenant of `db`. Not inside a transaction (see the
 * top of this file). A request that no wire should have built is a `TypeError` with a fixed text.
 */
export function sendWire(input: SendInput): Promise<SendAnswer> {
  return sendForAccount(input);
}

/**
 * Meta only: the request is sent with the Page's own token (TADF's PAGE_TOKEN_OPERATIONS). The checks
 * are those of `sendWire`, and `pageId` must be one of `objects.ids`. The token is read for this one
 * request and kept nowhere; when it cannot be read, nothing of the request was sent.
 */
export function sendWireAsPage(input: SendInput & { pageId: string }): Promise<SendAnswer> {
  return sendForAccount(input, { pageId: input.pageId });
}

/**
 * An account's id at any platform. `*` is the key of a whole platform in pacing: a row with it would
 * let one tenant's `429` stop everybody.
 */
const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,100}$/;

async function sendForAccount(given: SendInput, as?: { pageId: string }): Promise<SendAnswer> {
  const input = { ...given, request: copyOf(given.request) };
  const { db, account } = input;
  const row = await account.load(db, account.id);
  if (row === null || row.id !== account.id) return notSent('no_account');
  if (as !== undefined && row.platform !== 'meta')
    throw new TypeError('advertising request: only Meta has Pages');
  const { actor, hosts, request, cost, priority, objects } = input;
  const asked: Asked = {
    tenant: { db, actor },
    hosts,
    request,
    accountOf: (copy) => input.accountOf(copy),
    objects: objects && { ids: objects.ids, owned: (ids) => objects.owned(db, row.id, ids) },
    cost,
    priority,
  };
  return noted(asked, row, await sendForRow(asked, row, as));
}

/** Everything `sendForSlot` is told; the request is judged by itself. */
export interface SlotSendInput {
  /** The account as `platform.ads_slots` has it, by our own id of the slot. */
  slot: Pick<AccountRef, 'id' | 'platform' | 'externalId' | 'parentExternalId'>;
  hosts: readonly string[];
  request: WireRequest;
  accountOf(request: WireRequest): string | null;
  /** As in `SendInput`: the platform ids the request names, and the check that they are this account's. */
  objects?: { ids: readonly string[]; owned(ids: readonly string[]): Promise<boolean> };
  priority?: 'normal' | 'safety';
}

/**
 * Sends a request for one account under our manager that no tenant looks after: its tenant is closed,
 * deleted or gone. For `advertising/managed/` only. The checks are those of `sendWire` for a managed
 * row; in place of the features the request must be a look, a stop or a cap (`mayOwn`). Anything else
 * is `wrong_account` with a log line, and the caller puts the task for staff: no tenant has an alarm.
 */
export async function sendForSlot(given: SlotSendInput): Promise<SendAnswer> {
  const { slot, hosts, objects, priority } = given;
  const row: AccountRef = {
    id: slot.id,
    platform: slot.platform,
    origin: 'managed',
    externalId: slot.externalId,
    parentExternalId: slot.parentExternalId,
    connectionId: null,
  };
  const asked: Asked = {
    tenant: null,
    hosts,
    request: copyOf(given.request),
    accountOf: (copy) => given.accountOf(copy),
    objects: objects && { ids: objects.ids, owned: (ids) => objects.owned(ids) },
    cost: undefined,
    priority,
  };
  const may = mayOwn(row.platform, asked.request) && SLOT_ACCOUNT_ID.test(row.externalId);
  return noted(asked, row, may ? await sendForRow(asked, row) : notSent('wrong_account'));
}

/** What the doors of an account hand on. */
interface Asked {
  /** Who asks, and may use a connection of his. Null: `sendForSlot`, with our manager's credential. */
  tenant: { db: TenantDb; actor: Actor } | null;
  hosts: readonly string[];
  request: WireRequest;
  accountOf(request: WireRequest): string | null;
  objects: { ids: readonly string[]; owned(ids: readonly string[]): Promise<boolean> } | undefined;
  cost: number | undefined;
  priority: 'normal' | 'safety' | undefined;
}

/** Whose share and alarm it is; null for `sendForSlot`. What skips the features is `tenant`. */
const tenantOf = ({ tenant }: Asked): string | null =>
  tenant === null ? null : tenant.db.tenantId;

/** The answer, after the alarm when it is `wrong_account`. */
async function noted(asked: Asked, row: AccountRef, answer: SendAnswer): Promise<SendAnswer> {
  if (answer.kind === 'not_sent' && answer.reason === 'wrong_account')
    await noteWrongAccount(tenantOf(asked), row.id, row.platform);
  return answer;
}

async function sendForRow(
  input: Asked,
  row: AccountRef,
  as?: { pageId: string },
): Promise<SendAnswer> {
  const { tenant, hosts, request, cost, priority } = input;
  const tenantId = tenantOf(input);
  // A pause or a removal leaves whatever the plan or the billing stage is; all else below holds for it.
  const reduces = onlyReduces(row.platform, request);
  // Our own jobs ask no features, and only `sendForSlot` makes a request one of them: never a tenant
  // id that is missing at a door of a tenant.
  const closed = await closedFor(tenantId, row.platform, row.origin, reduces || tenant === null);
  if (closed !== null) return closed;
  // `closedFor` lets only a platform that is built pass.
  const platform = row.platform as BuiltAdsPlatform;
  if (!ACCOUNT_ID.test(row.externalId)) return notSent('wrong_account');
  // Before the `try`: a database that does not answer is no wrong account.
  const ours = await ourCenterFor(platform, request);

  try {
    checkRequest(platform, hosts, request);
    if (!(await isOwn(input, row, platform, as, ours))) return notSent('wrong_account');
    // `sendWireAsPage` reads that token by itself.
    if (platform === 'meta' && asksForPageToken(request))
      throw new TypeError('advertising request: the token of a Page');
  } catch (error) {
    // A repeated header or a method override can hide another account: staff must hear of it too.
    await noteWrongAccount(tenantId, row.id, platform);
    throw error;
  }

  const { connectionId } = row;
  if ((row.origin === 'managed') !== (connectionId === null)) return notSent('wrong_account');
  if (row.origin === 'managed' && !staysInAccount(platform, request, input.objects !== undefined))
    return notSent('wrong_account');
  const source =
    connectionId === null || tenant === null
      ? await managedSource(platform, row)
      : connectionSource({ ...tenant, platform, connectionId, reduces });
  if ('kind' in source) return source;
  const paceKey = paceKeyOf(platform, row.externalId, request.url);
  const call = { tenantId, platform, paceKey, hosts, request, cost, priority };
  return as === undefined ? sendThrough(call, source) : sendAsPage(call, source, as.pageId);
}

/**
 * Q41.417: the caller's `accountOf` and `owned`, each asked once, and then our own look at the
 * request. Both get copies: what they do to them changes neither what is checked nor what is sent.
 * One that throws, or answers anything but what its type says, is a no; what it threw may hold
 * anything and is dropped. A Page whose token is wanted must be among the ids `owned` was asked for.
 */
async function isOwn(
  input: Asked,
  row: AccountRef,
  platform: BuiltAdsPlatform,
  as: { pageId: string } | undefined,
  ours: { ourCenter?: string | null },
): Promise<boolean> {
  const { request, objects } = input;
  let accountOf: string | null;
  let given: { ids: string[]; owned: boolean } | undefined;
  try {
    accountOf = input.accountOf(copyOf(request));
    if (accountOf !== null && typeof accountOf !== 'string') return false;
    if (objects !== undefined) {
      const ids = [...objects.ids];
      given = { ids, owned: (await objects.owned([...ids])) === true };
    }
  } catch {
    return false;
  }
  if (as !== undefined && !(isPageId(as.pageId) && given?.ids.includes(as.pageId))) return false;
  return checkAccount({
    platform,
    request,
    row,
    accountOf,
    ...ours,
    ...(given === undefined ? {} : { objects: given }),
  }).ok;
}
