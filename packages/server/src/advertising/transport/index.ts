// The advertising transport (docs/design/part-41.md 14.3; autobuild/SPEC.md Q41.415, Q41.416): the
// one way a request that a platform's wire built leaves for that platform. `sendWire` runs every
// check in the order of the contract and answers what happened; nothing is sent when a check
// fails, and what may have arrived is never called unsent.
//
// Never call `sendWire` inside a database transaction. It waits for a slot, may refresh a token and
// waits for the platform, together longer than a minute: a transaction would hold its locks and its
// connection that long, the stored token and the alarm would not be part of it, and a rollback
// would forget a request that the platform has carried out.
import { type Actor, platformApi, type TenantDb } from '@erp/db';
import { checkAccount } from './accounts.ts';
import { closedFor, notSent, sendConnected } from './connected.ts';
import type { BuiltAdsPlatform } from './platforms.ts';
import { addressParts, bodyText, checkRequest, memberName, queryMembers } from './request.ts';
import type { AdsPlatform, WireRequest, WireResponse } from './wire-types.ts';

export { registerPlatformStop } from './connected.ts';
export { noteRate } from './pacing.ts';
export { platformAvailable } from './platforms.ts';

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
  /** 'safety' skips the tenant's share, never the platform's limit. */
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
export async function sendWire(input: SendInput): Promise<SendAnswer> {
  const { db, account } = input;
  const row = await account.load(db, account.id);
  if (row === null || row.id !== account.id) return notSent('no_account');
  const answer = await sendForRow(input, row);
  if (answer.kind === 'not_sent' && answer.reason === 'wrong_account')
    await noteWrongAccount(db.tenantId, row.id, row.platform);
  return answer;
}

async function sendForRow(input: SendInput, row: AccountRef): Promise<SendAnswer> {
  const { db, actor, hosts, request, cost, priority } = input;
  const closed = await closedFor(db.tenantId, row.platform, row.origin);
  if (closed !== null) return closed;
  // `closedFor` lets only a platform that is built pass.
  const platform = row.platform as BuiltAdsPlatform;

  try {
    checkRequest(platform, hosts, request);
    if (!(await isOwn(input, row, platform))) return notSent('wrong_account');
    if (platform === 'meta') refusePageToken(request);
  } catch (error) {
    // A repeated header or a method override can hide another account: staff must hear of it too.
    await noteWrongAccount(db.tenantId, row.id, platform);
    throw error;
  }

  const { connectionId } = row;
  if ((row.origin === 'managed') !== (connectionId === null)) return notSent('wrong_account');
  // An account under our manager: its credential is not a connection's.
  if (connectionId === null) return notSent('not_available');
  return sendConnected({
    db,
    actor,
    platform,
    connectionId,
    paceKey: row.externalId,
    hosts,
    request,
    cost,
    priority,
  });
}

/**
 * Q41.417: the caller's `accountOf` and `owned`, each asked once, and then our own look at the
 * request. One that throws, or answers anything but what its type says, is a no; what it threw may
 * hold anything and is dropped.
 */
async function isOwn(
  input: SendInput,
  row: AccountRef,
  platform: BuiltAdsPlatform,
): Promise<boolean> {
  const { db, request, objects } = input;
  let accountOf: string | null;
  let given: { ids: string[]; owned: boolean } | undefined;
  try {
    accountOf = input.accountOf(request);
    if (accountOf !== null && typeof accountOf !== 'string') return false;
    if (objects !== undefined) {
      const ids = [...objects.ids];
      given = { ids, owned: (await objects.owned(db, row.id, ids)) === true };
    }
  } catch {
    return false;
  }
  return checkAccount({
    platform,
    request,
    row,
    accountOf,
    ...(given === undefined ? {} : { objects: given }),
  }).ok;
}

/**
 * Meta's two fields that hold the token of a Page (its Page reference names both), and its lists of
 * Pages: `/<user>/accounts` brings the tokens without being asked ("Access Tokens", the sample
 * without `fields`). Of the other lists its pages say neither yes nor no, so they count as well.
 */
const PAGE_TOKEN = /(?:access|page)_?token|(?<![a-z_])(?:accounts|[a-z_]*pages)(?![a-z_])/i;

/**
 * The answer is cleaned of the values of this call only, so the token of a Page would reach the
 * caller: no request may ask for one. (`sendWireAsPage` reads it by itself.)
 */
function refusePageToken(request: WireRequest): void {
  // `checkRequest` has read the address, and the body as a JSON object. Only the path and `fields`
  // are looked at: a search holds words that people write.
  const at = addressParts(request.url);
  const body = JSON.parse(bodyText(request.body) || '{}') as object;
  const asked = [
    ...queryMembers(at?.query ?? null),
    ...Object.entries(body).map(([name, value]) => [name, JSON.stringify(value)] as const),
  ].flatMap(([name, value]) => (memberName(name) === 'fields' ? [value] : []));
  if ([at?.path ?? '', ...asked].some((text) => PAGE_TOKEN.test(decoded(text))))
    throw new TypeError('advertising request: the token of a Page');
}

/** A text of an address as Meta reads it; one that cannot be read stays as it is. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '));
  } catch {
    return text;
  }
}

/** The alarm of Q41.409 and one line with our own ids. A failing note changes no answer. */
async function noteWrongAccount(
  tenantId: string,
  accountId: string,
  platform: AdsPlatform,
): Promise<void> {
  console.error('ads.wrong_account', { tenantId, accountId, platform });
  try {
    await platformApi().ads_alarm_note(platform, tenantId, 'wrong_account');
  } catch {
    // The line above stands in the log; the request was not sent either way.
  }
}
