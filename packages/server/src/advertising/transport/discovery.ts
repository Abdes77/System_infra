// A tenant's own connection before an account row exists (autobuild/SPEC.md Q41.419): which accounts
// and identities a sign-in can see. The lines are those of `sendWire` without a row. There is
// nothing to compare an id with, so the request may only read: "only read" is decided by method and
// exact path, in `accounts.ts` (its door `discovery`). The platform shows the token what its owner
// may see.
//
// Never call `sendDiscovery` inside a database transaction, for the reasons at the top of `index.ts`.
import { type Actor, platformApi, type TenantDb } from '@erp/db';
import { readConnection, readOAuthStatus } from '../../connectors/index.ts';
import { centersAsked, checkAccount } from './accounts.ts';
import { closedFor, connectionSource, sendThrough } from './connected.ts';
import { fakeManager } from './fake.ts';
import type { SendAnswer } from './index.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './platforms.ts';
import { checkRequest, copyOf } from './request.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

/**
 * TikTok: our own Business Center, for `checkAccount`; it is read only for a request that asks for the
 * identities of a center. From our manager's row in whatever state, because the center stays ours
 * while its credential is refused. Null: there is no row, so none of ours that could be meant. A
 * read that fails throws, and nothing is sent.
 */
export async function ourCenterFor(
  platform: BuiltAdsPlatform,
  request: WireRequest,
): Promise<{ ourCenter?: string | null }> {
  if (centersAsked(platform, request).length === 0) return {};
  const row = await platformApi().ads_manager_get(platform);
  return { ourCenter: (row ?? fakeManager(platform))?.externalId ?? null };
}

/**
 * Before an account row exists: discovery with a tenant's own connection. Reads only: any other
 * request is a `TypeError` with a fixed text, and nothing is sent. A connection of another platform
 * is `wrong_account`. In pacing the connection stands for the account, as `connection:<id>`.
 */
export async function sendDiscovery(input: {
  db: TenantDb;
  actor: Actor;
  connectionId: string;
  platform: AdsPlatform;
  hosts: readonly string[];
  request: WireRequest;
}): Promise<SendAnswer> {
  const { db, actor, connectionId, hosts } = input;
  const request = copyOf(input.request);
  const closed = await closedFor(db.tenantId, input.platform, 'connected');
  if (closed !== null) return closed;
  // `closedFor` lets only a platform that is built pass.
  const platform = input.platform as BuiltAdsPlatform;

  checkRequest(platform, hosts, request);
  const ours = await ourCenterFor(platform, request);
  const may = checkAccount({ door: 'discovery', platform, request, ...ours });
  if (!may.ok) throw new TypeError(`advertising request: not for discovery (${may.reason})`);

  return sendThrough(
    {
      tenantId: db.tenantId,
      platform,
      paceKey: `connection:${connectionId.toLowerCase()}`,
      hosts,
      request,
    },
    connectionSource({ db, actor, platform, connectionId }),
  );
}

/**
 * TikTok only: the account ids the tenant's sign-in named; empty for another platform. In the order
 * of the sign-in; empty as well for a connection that this tenant does not have or that is not
 * signed in now.
 */
export async function signedInAccounts(input: {
  db: TenantDb;
  connectionId: string;
}): Promise<string[]> {
  const { db, connectionId } = input;
  const row = await readConnection(db, connectionId);
  if (row === null || row.connector !== ADS_PLATFORMS.tiktok.connector) return [];
  const status = await readOAuthStatus(db, connectionId);
  if (status === null || !status.connected) return [];
  return status.scopes.flatMap((scope) => /^advertiser:([0-9]+)$/.exec(scope)?.[1] ?? []);
}
