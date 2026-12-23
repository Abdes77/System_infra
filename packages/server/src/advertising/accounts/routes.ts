// Which tenant holds an account or a Page of a platform (`platform.ads_routes`), kept in step with the
// tenant's own rows although the two stand in two databases (Q41.1121 to Q41.1123). A route is claimed
// before the row is written and given back after it is closed, each time under a claim id that the
// caller already knew. So what is left when a process ends in between is a route of the same tenant:
// harmless to it, and cleared by `tidyRoutes`. An open account never stands without its route.
//
// Which row keeps a route is said in one place, `keeperOf`:
// - `account`: an account that is not closed, or a managed one also when it is closed, because it
//   hangs under our own manager account and nobody else may ever connect it;
// - `page` (the Page, organisation or TikTok identity): an account that is not closed.
// The kinds `form`, `hook` and `target` belong to other tracks; nothing here touches them.
import {
  type AdsRoute,
  type AdsRouteKind,
  type AdsRoutePut,
  platformApi,
  type TenantDb,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { scrubError } from '../../adapters/scrub.ts';
import { adsNow } from '../core/clock.ts';
import { lockSettings } from '../core/settings.ts';
import type { AdsPlatform } from '../wire.ts';
import {
  type AdsAccountRow,
  accountsIn,
  commitUnless,
  isAccountId,
  NoChange,
  readAccounts,
} from './rows.ts';

/** Another tenant holds the account or the Page. It says no more than that, and not who. */
export class AccountInUse extends Error {
  readonly code = 'CONFLICT';
  readonly reason = 'account_in_use';
  constructor() {
    super('account_in_use: the account or page is in use');
    this.name = 'AccountInUse';
  }
}

/**
 * How a request of the platform writes a stored identity: `namedAs` of its binding. Who hands in
 * undefined says that every id is written as it is.
 */
export type NamedAs = (platform: AdsPlatform, id: string) => readonly string[];
type Names = { namedAs: NamedAs | undefined };

type KeptKind = Extract<AdsRouteKind, 'account' | 'page'>;
const isKept = (kind: AdsRouteKind): kind is KeptKind => kind === 'account' || kind === 'page';

/**
 * The text a route is held under, so that two spellings of one thing collide: an identity as `namedAs`
 * gives it, several texts joined by `~`, and no difference of case. Who looks a route up asks with it.
 */
export function routeText(
  kind: KeptKind,
  { platform, externalId, namedAs }: { platform: AdsPlatform; externalId: string } & Names,
): string {
  const names = kind === 'page' && namedAs ? namedAs(platform, externalId) : [externalId];
  return names.join('~').toLowerCase();
}

/** The one spelling of an account id: a person may copy `123-456-7890` or `act_123` from a screen. */
const ACCOUNT_ID = /^[1-9]\d{0,29}$/;
const PRINTABLE = /^[\x21-\x7e]{1,200}$/;

/** Refuses an id that another spelling of could get past the holder of the route. */
export function checkAccountId(platform: AdsPlatform, externalId: string): void {
  const form = platform === 'amazon' ? PRINTABLE : ACCOUNT_ID;
  if (!form.test(externalId)) {
    throw new ValidationError([{ path: 'externalId', code: 'invalid_value' }]);
  }
}

/** What `releaseRoutes` may let go: a route under the claim it had when `routeClaims` read it. */
export type RouteClaim = Pick<AdsRoute, 'claimId' | 'externalId'> & {
  platform: AdsPlatform;
  kind: KeptKind;
};
type HeldRoute = RouteClaim & Pick<AdsRoute, 'accountId' | 'claimedAt' | 'keptClosed'>;

/** The tenant's routes of the two kinds, never one that was given back. */
async function heldRoutes(db: TenantDb): Promise<HeldRoute[]> {
  const held = await platformApi().ads_routes_of(db.tenantId);
  return held.filter((route) => isKept(route.kind)) as HeldRoute[];
}

/** Claims a route for an account under a new claim id. */
async function put(
  db: TenantDb,
  { platform, kind, externalId }: Omit<RouteClaim, 'claimId'>,
  accountId: string,
  now: string,
): Promise<{ claimId: string; was: AdsRoutePut }> {
  const claimId = newId();
  const was = await platformApi().ads_route_put(
    platform,
    kind,
    externalId,
    db.tenantId,
    accountId,
    claimId,
    now,
  );
  return { claimId, was };
}

/** Lets go, or with `keep` marks as kept for good, only what is still held under this claim. */
const release = (db: TenantDb, claim: RouteClaim, now: string, how: { keep?: boolean } = {}) =>
  platformApi().ads_route_remove(
    claim.platform,
    claim.kind,
    claim.externalId,
    db.tenantId,
    claim.claimId,
    now,
    how,
  );

/** The text an account's row keeps a route of this kind under, or null. */
function textOf(account: AdsAccountRow, kind: KeptKind, { namedAs }: Names): string | null {
  const externalId = kind === 'account' ? account.externalId : account.identityId;
  if (externalId === null) return null;
  return routeText(kind, { platform: account.platform, externalId, namedAs });
}

/**
 * The account for which the tenant keeps this route, or null: then it is given back. Of several, the
 * one the route names, else the newest. A closed one is a managed one and no other account is open.
 */
function keeperOf(
  accounts: readonly AdsAccountRow[],
  route: Omit<RouteClaim, 'claimId'> & { accountId: string },
  names: Names,
): AdsAccountRow | null {
  const same = accounts.filter(
    (a) => a.platform === route.platform && textOf(a, route.kind, names) === route.externalId,
  );
  const open = same.filter((a) => a.status !== 'closed');
  const closed = route.kind === 'account' ? same.filter((a) => a.origin === 'managed') : [];
  const keepers = open.length > 0 ? open : closed;
  return keepers.find((a) => a.id === route.accountId) ?? keepers.at(-1) ?? null;
}

/**
 * Claims a route that a row keeps and nobody holds. Of two accounts of the tenant that want one route,
 * the first can have been closed, and its route given back, before the second wrote its row. Within the
 * 2 minutes nobody else can have it yet; one that another tenant holds is left to `tidyRoutes`.
 */
async function holdAgain(
  db: TenantDb,
  route: Omit<RouteClaim, 'claimId'>,
  names: Names,
): Promise<void> {
  const { platform, kind, externalId } = route;
  if ((await platformApi().ads_route_find(platform, kind, externalId, adsNow())) !== null) return;
  const accounts = await readAccounts(db, { closed: true });
  const keeper = keeperOf(accounts, { ...route, accountId: '' }, names);
  if (keeper !== null) await put(db, route, keeper.id, adsNow());
}

/**
 * Gives a route back that no row keeps, and looks once more: a row can have been committed since the
 * rows were read. Who commits one after that look finds the route gone itself (`withRoute`).
 */
async function letGo(db: TenantDb, claim: RouteClaim, names: Names, now: string): Promise<void> {
  if (await release(db, claim, now)) await holdAgain(db, claim, names);
}

/** Makes a route that is held name its keeper, and marks it as kept when that is a closed account. */
async function putRight(
  db: TenantDb,
  route: HeldRoute,
  keeper: AdsAccountRow,
  now: string,
): Promise<void> {
  const closed = keeper.status === 'closed';
  let claim: RouteClaim = route;
  let { keptClosed } = route;
  if (route.accountId !== keeper.id || (keptClosed && !closed)) {
    const { claimId, was } = await put(db, route, keeper.id, now);
    claim = { ...route, claimId };
    // It was let go since it was read, and that was meant.
    if (was === 'new') await release(db, claim, now);
    if (was !== 'held') return;
    keptClosed = false;
  }
  if (closed && !keptClosed) await release(db, claim, now, { keep: true });
}

/**
 * The tenant's accounts once every change of them that is under way has ended. A commit whose
 * connection broke may still be at work in the database: it holds the tenant's lock, and this waits
 * for it. Nothing is written.
 */
const settledAccounts = (db: TenantDb): Promise<AdsAccountRow[]> =>
  commitUnless<AdsAccountRow[]>(db, {
    actor: { userId: null, staffId: null, requestId: 'advertising.routes' },
    action: 'advertising.route.read',
    object: { kind: 'advertising.settings', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockSettings(tx);
      throw new NoChange(await accountsIn(tx));
    },
    audit: () => ({}),
    events: () => [],
  });

/**
 * Test seam: called with the account's id once the route is claimed (`claimed`), once the commit has
 * succeeded (`committed`), before the look at the route after it (`looking`) and, after a throw, before
 * the rows are read (`reading`).
 */
export const routeSeam: {
  at:
    | ((point: 'claimed' | 'committed' | 'looking' | 'reading', accountId: string) => unknown)
    | null;
} = { at: null };

export type RouteInput = {
  platform: AdsPlatform;
  /** The account's id at the platform; for a `page` the identity as it is stored. */
  externalId: string;
  accountId: string;
} & ({ kind: 'account' } | ({ kind: 'page' } & Names));

/**
 * Claims a route for an account of the tenant and runs `commit`, which writes the row that keeps it,
 * in one `commitChange` that takes the tenant's lock first. `AccountInUse` when another tenant holds
 * the route or gave it back less than 2 minutes ago; then `commit` never runs.
 *
 * When `commit` throws, the error passes through, and the row may stand all the same: its answer can
 * have been lost. So the route is given back only when it was new, the rows could be read and none of
 * them keeps it, and only under the claim of this call.
 *
 * After the commit it looks whether the tenant still holds the route, and claims it again if not: an
 * earlier account that had it can have been closed meanwhile (`holdAgain`).
 */
export async function withRoute<T>(
  db: TenantDb,
  input: RouteInput,
  commit: () => Promise<T>,
): Promise<T> {
  const { platform, kind, externalId, accountId } = input;
  const names: Names = { namedAs: input.kind === 'page' ? input.namedAs : undefined };
  if (!isAccountId(accountId)) {
    throw new ValidationError([{ path: 'accountId', code: 'invalid_value' }]);
  }
  if (kind === 'account') checkAccountId(platform, externalId);
  const route = {
    platform,
    kind,
    externalId: routeText(kind, { platform, externalId, ...names }),
    accountId,
  };
  if (/[^\x21-\x7e]/.test(route.externalId)) {
    throw new ValidationError([{ path: 'externalId', code: 'invalid_value' }]);
  }
  const { claimId, was } = await put(db, route, accountId, adsNow());
  if (was === 'taken') throw new AccountInUse();
  let result: T;
  try {
    await routeSeam.at?.('claimed', accountId);
    result = await commit();
    await routeSeam.at?.('committed', accountId);
  } catch (error) {
    try {
      await routeSeam.at?.('reading', accountId);
      const keeper = keeperOf(await settledAccounts(db), route, names);
      if (was === 'new') {
        if (keeper === null) await letGo(db, { ...route, claimId }, names, adsNow());
      } else if (keeper !== null) {
        // Not ours any more after a later claim of this tenant, which then says whose it is.
        const mine = (await heldRoutes(db)).find((held) => held.claimId === claimId);
        if (mine) await putRight(db, mine, keeper, adsNow());
      }
      if (keeper !== null) await holdAgain(db, route, names);
    } catch (cleanup) {
      // The route stays: too long is harmless, too short is not. `tidyRoutes` decides later.
      console.error(`advertising: route_cleanup_failed ${scrubError(cleanup)}`);
    }
    throw error;
  }
  try {
    await routeSeam.at?.('looking', accountId);
    await holdAgain(db, route, names);
  } catch (check) {
    // The row stands, so the answer is that of the commit. `tidyRoutes` looks again.
    console.error(`advertising: route_check_failed ${scrubError(check)}`);
  }
  return result;
}

/** The claims of an account's routes, read before the commit that closes it, for `releaseRoutes`. */
export async function routeClaims(db: TenantDb, accountId: string): Promise<RouteClaim[]> {
  return (await heldRoutes(db))
    .filter((route) => route.accountId === accountId)
    .map(({ platform, kind, externalId, claimId }) => ({ platform, kind, externalId, claimId }));
}

/**
 * Gives back the routes of an account that was closed, after that commit and only under the `claims`
 * read before it (`routeClaims`): whoever claimed one in between holds it under another id and keeps
 * it. One that another account of the tenant keeps is not given back (`keeperOf`).
 */
export async function releaseRoutes(
  db: TenantDb,
  {
    accountId,
    claims,
    now,
    namedAs,
  }: { accountId: string; claims: readonly RouteClaim[]; now: string } & Names,
): Promise<void> {
  const accounts = await readAccounts(db, { closed: true });
  const end = async (claim: RouteClaim): Promise<void> => {
    const keeper = keeperOf(accounts, { ...claim, accountId }, { namedAs });
    if (keeper === null) await letGo(db, claim, { namedAs }, now);
    else if (keeper.status === 'closed') await release(db, claim, now, { keep: true });
    else if (keeper.id !== accountId) {
      const held = (await heldRoutes(db)).find((route) => route.claimId === claim.claimId);
      if (held) await putRight(db, held, keeper, now);
    }
  };
  for (const claim of claims) if (claim.kind !== 'page') await end(claim);
  // Last, because who holds the Page gets its leads: what must still be read of them goes before this.
  for (const claim of claims) if (claim.kind === 'page') await end(claim);
}

const HOUR_MS = 60 * 60 * 1000;
/** `ads_routes_clear` deletes at most this many a call. */
const CLEARED_A_CALL = 1000;

/**
 * Brings routes and rows of the tenant back in step, once a day, and answers the open accounts whose
 * route another tenant holds: only a person can judge that. A route claimed in the last hour is left
 * alone, because its row may still be on the way.
 */
export async function tidyRoutes(
  db: TenantDb,
  { now, namedAs }: { now: string } & Names,
): Promise<{ lost: string[] }> {
  // The routes before the rows: a route read here whose account is closed since is released next time,
  // while a row read first could be closed, and its route given back, before the routes are read.
  const held = await heldRoutes(db);
  const accounts = await readAccounts(db, { closed: true });
  for (const route of held) {
    if (Date.parse(route.claimedAt) >= Date.parse(now) - HOUR_MS) continue;
    const keeper = keeperOf(accounts, route, { namedAs });
    if (keeper === null) await letGo(db, route, { namedAs }, now);
    else await putRight(db, route, keeper, now);
  }

  const lost = new Set<string>();
  const claimBack = async (account: AdsAccountRow, kind: KeptKind): Promise<void> => {
    const { id, platform } = account;
    const externalId = textOf(account, kind, { namedAs });
    if (externalId === null) return;
    const same = (route: HeldRoute) =>
      route.platform === platform && route.kind === kind && route.externalId === externalId;
    if (held.some(same)) return;
    const { was } = await put(db, { platform, kind, externalId }, id, now);
    if (was === 'taken') lost.add(id);
  };
  for (const account of accounts) {
    // Staff may have given up the routes of an account in `lost_access`.
    if (account.status === 'closed' || account.status === 'lost_access') continue;
    await claimBack(account, 'account');
    // A managed account without the route of its Page gave the Page up: only TADM claims it anew.
    if (account.origin === 'connected') await claimBack(account, 'page');
  }

  while ((await platformApi().ads_routes_clear(db.tenantId, now)) === CLEARED_A_CALL);
  return { lost: [...lost] };
}
