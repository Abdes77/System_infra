// Our manager's credential (autobuild/SPEC.md Q41.420; docs/design/part-41.md A16), for the accounts
// under our manager and for the calls of the manager account itself. One credential reaches the
// account of every tenant, so what is asked for decides alone: a tenant's request has passed the
// account check of `index.ts`, and `sendManager` takes only the fixed table of `accounts.ts`.
//
// The credential is the one of the platform's row in `platform.ads_managers` (`managers.ts`) and of
// nowhere else. It is read last, when every check has passed, and only used while the row still names
// the manager account the request was checked for.
import { platformApi } from '@erp/db';
import { asksForPageToken, checkAccount, named } from './accounts.ts';
import {
  appSecretOf,
  closedFor,
  LATER_MS,
  type NotSent,
  noteWrongAccount,
  notSent,
  sendThrough,
  type Token,
  type TokenSource,
} from './connected.ts';
import { fakeManager, managerOf } from './fake.ts';
import type { AccountRef, SendAnswer } from './index.ts';
import { managerAccess, managerContext, managerKeys, noteManagerVerified } from './managers.ts';
import type { BuiltAdsPlatform } from './platforms.ts';
import { checkRequest, copyOf } from './request.ts';
import type { AdsPlatform, WireRequest, WireResponse } from './wire-types.ts';

/** The wait when staff replaced our manager account between the check and the credential. */
const CHANGED_MS = 1_000;

/**
 * The platforms at which a row's `parentExternalId` is our manager. Microsoft's is the account's own
 * customer, which `SignupCustomer` makes below ours; LinkedIn has no manager account.
 */
const PARENT_IS_OURS: ReadonlySet<BuiltAdsPlatform> = new Set(['google', 'meta', 'tiktok']);

/**
 * The id of our manager account, for the checks; its credential is not opened. Null when there is
 * no row, or when this process holds no key for one, as on the staff side.
 */
async function managerId(platform: BuiltAdsPlatform): Promise<string | null> {
  if (fakeManager(platform) !== null) return (await managerOf(platform))?.externalId ?? null;
  if ((await managerKeys(managerContext())) === null) return null;
  return (await platformApi().ads_manager_get(platform))?.externalId ?? null;
}

/**
 * The source for a tenant's account under our manager. `wrong_account`: the account hangs below
 * another manager, or it is our manager itself, whose answers name every tenant's account.
 */
export async function managedSource(
  platform: BuiltAdsPlatform,
  row: Pick<AccountRef, 'externalId' | 'parentExternalId'>,
): Promise<TokenSource | NotSent> {
  const id = await managerId(platform);
  if (id === null) return notSent('not_available');
  const { externalId, parentExternalId: parent } = row;
  if (externalId === id) return notSent('wrong_account');
  if (PARENT_IS_OURS.has(platform) && parent !== null && parent !== id)
    return notSent('wrong_account');
  return managerSource(platform, id);
}

/** The credential of our manager account `id`. */
function managerSource(platform: BuiltAdsPlatform, id: string): TokenSource {
  let endless = false;
  const ask = async (not?: string): Promise<Token | NotSent> => {
    const madeFrom = new Set<string>();
    const access = await managerAccess(platform, {
      madeFrom,
      ...(not === undefined ? {} : { not }),
    });
    if (!access.ok) {
      const { reason, retryAfterMs } = access;
      if (reason === 'paced') return notSent('paced', retryAfterMs ?? LATER_MS);
      return notSent(reason === 'no_manager' ? 'not_available' : reason);
    }
    // Staff put in the credential of another manager account: what was checked holds no longer.
    if (access.externalId !== id) return notSent('paced', CHANGED_MS);
    endless = access.expiresAt === null;
    const secret = appSecretOf(platform);
    if (secret !== '') madeFrom.add(secret);
    return { value: access.accessToken, madeFrom: [...madeFrom] };
  };
  return {
    first: () => ask(),
    async after(refused) {
      // A token without an end cannot be made anew: unless staff replaced it, the `401` is the answer.
      const without = endless;
      const next = await ask(refused);
      if ('kind' in next) return without && next.reason === 'sign_in_again' ? null : next;
      return next.value === refused ? null : next;
    },
    async answered(response, token) {
      if (!provesCredential(platform, response)) return;
      try {
        // For this token only: staff may have put in another one since the request left.
        await noteManagerVerified(platform, { used: token });
      } catch {
        // The platform has answered; the next accepted request notes it.
        console.error('ads.manager_note_failed', { platform });
      }
    },
  };
}

/**
 * Whether the platform took the credential: Meta and TikTok issue no token that would show it. Meta
 * says so with the status; TikTok answers 200 to a dead token too and says it in `code`.
 */
function provesCredential(platform: BuiltAdsPlatform, { status, body }: WireResponse): boolean {
  if (status < 200 || status > 299) return false;
  if (platform !== 'tiktok') return platform === 'meta';
  try {
    const answer = JSON.parse(Buffer.from(body).toString('utf8')) as { code?: unknown } | null;
    return answer?.code === 0;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// The calls of the manager account itself
// ---------------------------------------------------------------------------------------------

export interface ManagerInput {
  platform: AdsPlatform;
  /**
   * Whose features are asked and whose share is taken; the alarm names it too. Null: a job of ours
   * for no tenant, which may make the calls marked `noTenant` in the table and no others.
   */
  tenantId: string | null;
  hosts: readonly string[];
  request: WireRequest;
  accountOf(request: WireRequest): string | null;
  /** The one id the request names beside our manager, and the check that it is this tenant's. */
  target?: { id: string; owned(id: string): Promise<boolean> };
}

/**
 * Operations of `AdsWire.manager`, called by TADM only (`advertising/managed/`). A request beside the
 * fixed table, or one that names an id that is neither our manager's nor `target`'s, is
 * `wrong_account` with an alarm for the tenant; without one the caller puts the task. Not inside a
 * transaction, as `sendWire`.
 */
export async function sendManager(input: ManagerInput): Promise<SendAnswer> {
  const { platform, tenantId } = input;
  const answer = await sendForManager({ ...input, request: copyOf(input.request) });
  if (answer.kind === 'not_sent' && answer.reason === 'wrong_account')
    await noteWrongAccount(tenantId, null, platform);
  return answer;
}

async function sendForManager(input: ManagerInput): Promise<SendAnswer> {
  const { tenantId, hosts, request } = input;
  // Null, and nothing that only looks like it, is a job of ours: no features, the marked rows alone.
  const closed = await closedFor(tenantId, input.platform, 'managed', tenantId === null);
  if (closed !== null) return closed;
  // `closedFor` lets only a platform that is built pass.
  const platform = input.platform as BuiltAdsPlatform;

  try {
    checkRequest(platform, hosts, request);
    if (platform === 'meta' && managerAsksForPageToken(request))
      throw new TypeError('advertising request: the token of a Page');
  } catch (error) {
    await noteWrongAccount(tenantId, null, platform);
    throw error;
  }

  const id = await managerId(platform);
  if (id === null) return notSent('not_available');
  if (!(await isManagerCall(input, platform, id))) return notSent('wrong_account');
  return sendThrough(
    { tenantId, platform, paceKey: id, hosts, request },
    managerSource(platform, id),
  );
}

/** The table of `accounts.ts`, and what it leaves to its caller: `accountOf` and the target. */
async function isManagerCall(
  input: ManagerInput,
  platform: BuiltAdsPlatform,
  manager: string,
): Promise<boolean> {
  const { request, target } = input;
  const noTenant = input.tenantId === null;
  try {
    const accountOf = input.accountOf(copyOf(request));
    if (accountOf !== null && typeof accountOf !== 'string') return false;
    const check = { door: 'manager', platform, request, manager, accountOf, noTenant } as const;
    const answer = checkAccount(check);
    if (!answer.ok) return false;
    const { open, needsTarget, settled } = answer;

    // A row with a form of its own says there what `accountOf` answers and where our manager stands.
    if (settled !== true) {
      // LinkedIn knows no manager account, and closing one names it. Microsoft's search by name and
      // its sign-up may leave it open; everybody else's calls name our manager.
      const closing = open.find(({ role }) => role === 'account')?.id ?? null;
      const expected = platform === 'linkedin' ? closing : manager;
      if (accountOf !== expected && !(platform === 'microsoft' && accountOf === null)) return false;
      const ids = mayNameNobody(platform, request) ? null : named(platform, request).ids;
      if (ids !== null && !ids.some(({ id }) => id === manager)) return false;
    }

    if (target === undefined) return open.length === 0 && !needsTarget;
    // A target the request does not name is a mistake too: the answer would be about somebody else.
    const { id } = target;
    if (open.length === 0 || open.some((one) => one.id !== id)) return false;
    return (await target.owned(id)) === true;
  } catch {
    // What `accountOf` or `owned` threw may hold anything and is dropped.
    return false;
  }
}

/** LinkedIn's calls, and Microsoft's search by name. A customer signed up below nobody is not ours. */
const mayNameNobody = (platform: BuiltAdsPlatform, request: WireRequest): boolean =>
  platform === 'linkedin' || (platform === 'microsoft' && /\/Accounts\/Search$/.test(request.url));

/** The Pages of our business by their ids, and the requests that wait: neither brings a token. */
const PLAIN_PAGES =
  /(?<![a-z_])(?:client_pages(?:\.limit\(\d+\))?\{id\}|pending_client_pages(?:\.limit\(\d+\))?(?:\{id\})?(?!\{))/g;

/**
 * `asksForPageToken` for our manager's calls, which need two lists of Pages: the address at which a
 * Page is asked for, and the two fields of `identityState` in exactly the form its wire writes.
 */
function managerAsksForPageToken(request: WireRequest): boolean {
  const [path = '', query = ''] = request.url.split(/\?(.*)/s);
  const members = query.split('&').map((member) => {
    if (!member.startsWith('fields=')) return member;
    const fields = decodeOrKeep(member.slice('fields='.length)).replace(PLAIN_PAGES, 'id');
    return `fields=${encodeURIComponent(fields)}`;
  });
  const asking =
    request.method === 'POST' ? /^https:\/\/[^/]+(\/.+\/client_pages)$/.exec(path)?.[1] : undefined;
  const url = query === '' ? path : `${path}?${members.join('&')}`;
  return asksForPageToken({ ...request, url }, asking);
}

function decodeOrKeep(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
