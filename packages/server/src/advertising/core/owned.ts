// Whose object (Q41.1108, corrected by Q41.1519 point 1): whether every id of a platform that a request
// would name belongs to this tenant and this account, answered from our own rows alone.
//
// Each id needs one source: a text of this tenant and account that is equal to it. That is a row of
// `ads_objects` of any status, the account's identity, a row of `ads_assets` that still holds its id, the
// report under way, a route of kind `page` or `form`, or an id that this same change got back from the
// platform (`recorded`). No id is taken apart to be looked up, and `sameId` is no source: `12~9~S` does
// not pass because `12~3~S` is stored. A wrong yes here spends another customer's money.
//
// The rows of an account outlive its closing, its routes do not: another tenant may hold the platform's
// account or the Page since. So after the closing a connected account is vouched for by live routes
// alone, and the identity of any account by its live route.
//
// `noteAsset` and `noteConversion` are the two ways to make an id known by hand. Both write only below
// an account of the tenant of the transaction.
import { createHash } from 'node:crypto';
import {
  type JsonObject,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { canonicalJson } from '@erp/workflow/canonical';
import { routeText } from '../accounts/routes.ts';
import { isAccountId, lockAccount } from '../accounts/rows.ts';
import type { AdsPlatform } from '../wire.ts';
import { adsNow } from './clock.ts';

const MAX_IDS = 200;
const MAX_ID_LENGTH = 500;

/** How a request of the platform writes a stored id (`12~3~S`: `12`, `3`): that of its binding. */
export type IdNames = (id: string) => readonly string[];
const asItIs: IdNames = (id) => [id];

/** What PostgreSQL cannot hold: a NUL, and a lone surrogate, which would be looked up as U+FFFD. */
const UNSTORABLE = /[\0\p{Cs}]/gu;

/** A text that can be the id of anything. */
const isId = (id: unknown): id is string =>
  typeof id === 'string' && id !== '' && id.length <= MAX_ID_LENGTH && id.search(UNSTORABLE) === -1;

/** Where the first id stands that is refused before anything is looked up, or -1. */
function refusedAt(ids: readonly string[]): number {
  const at = ids.findIndex((id) => !isId(id));
  return at === -1 && ids.length > MAX_IDS ? MAX_IDS : at;
}

/** Whether the text stands somewhere in the id with no digit directly before or after it. */
function standsWhole(text: string, id: string): boolean {
  if (text === '') return false;
  const digitAt = (index: number) => /\d/.test(id.charAt(index));
  for (let at = id.indexOf(text); at !== -1; at = id.indexOf(text, at + 1)) {
    if (!digitAt(at - 1) && !digitAt(at + text.length)) return true;
  }
  return false;
}

export interface SourceInput {
  accountId: string;
  /** What the request would name, as our rows write it. */
  ids: readonly string[];
  /** What this same change got back from a create or a read of this account, and nothing else: it is
   *  believed as it stands. */
  recorded: readonly string[];
  /** Left out: every id is written as it is. */
  namedAs?: IdNames | undefined;
}

/** For whom `sourcesOf` found the names it answered, by that very list: `makeOwned` believes no other. */
const foundFor = new WeakMap<
  readonly string[],
  { tenantId: string; accountId: string; names: ReadonlySet<string> }
>();

/**
 * Finds a source for every id. `names` is what the door is told: how the platform writes the sources,
 * built only when every id has one. Else the first id without a source, or one whose names do not
 * stand in it, and nothing may be sent.
 */
export async function sourcesOf(
  db: TenantDb,
  { accountId, ids, recorded, namedAs = asItIs }: SourceInput,
): Promise<{ ok: true; names: string[] } | { ok: false; id: string }> {
  const found = (known: ReadonlySet<string>) => {
    const names = [...known];
    foundFor.set(names, { tenantId: db.tenantId, accountId, names: known });
    return { ok: true, names } as const;
  };
  const [first] = ids;
  if (first === undefined) return found(new Set());
  const refused = refusedAt(ids);
  if (refused !== -1) return { ok: false, id: ids[refused] as string };
  const wanted = [...new Set(ids)];
  const stored = isAccountId(accountId) ? await storedTexts(db, accountId, wanted) : null;
  // Not an account of this tenant: then `recorded` says nothing either.
  if (stored === null) return { ok: false, id: first };
  const known = new Set([...stored.texts, ...recorded]);
  // One after the other, so that the first id nobody knows ends it.
  for (const id of wanted) {
    if (known.has(id)) continue;
    if (!(await isRouteOf(db, { ...stored, accountId, namedAs }, id))) return { ok: false, id };
  }
  // Every id is equal to its source from here on, so what is named is what was found.
  const names = new Set<string>();
  for (const source of wanted) {
    const texts = namedAs(source);
    if (texts.length === 0 || !texts.every((text) => standsWhole(text, source))) {
      return { ok: false, id: source };
    }
    for (const text of texts) names.add(text);
  }
  return found(names);
}

/** Those of the texts that rows of this account hold; null when the tenant has no such account. */
async function storedTexts(
  db: TenantDb,
  accountId: string,
  ids: readonly string[],
): Promise<{ platform: AdsPlatform; identity: string | null; texts: string[] } | null> {
  return db.read(async (tx) => {
    const [account] = await tx.query<{
      platform: AdsPlatform;
      identity: string | null;
      origin: string;
      closed: boolean;
    }>(
      `select platform, identity_id as identity, origin, status = 'closed' as closed
         from tenant.ads_accounts
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, accountId],
    );
    if (account === undefined) return null;
    const { platform, identity, origin, closed } = account;
    // A closed managed account stays ours for good, and its last figures are still read.
    if (closed && origin !== 'managed') return { platform, identity, texts: [] };
    const texts = identity === null || closed ? [] : [identity];
    const statements = [
      `select external_id as id from tenant.ads_objects
        where tenant_id = $1::uuid and account_id = $2::uuid and external_id = any($3::text[])`,
      // A video of ours that is still being processed is ours; what was forgotten is not.
      `select platform_id as id from tenant.ads_assets
        where tenant_id = $1::uuid and account_id = $2::uuid and platform_id = any($3::text[])
          and state in ('ready', 'running')`,
      `select report_id as id from tenant.ads_reads
        where tenant_id = $1::uuid and account_id = $2::uuid and report_id = any($3::text[])`,
    ];
    for (const statement of statements) {
      const rows = await tx.query<{ id: string }>(statement, [tx.tenantId, accountId, ids]);
      texts.push(...rows.map((row) => row.id));
    }
    return { platform, identity, texts };
  });
}

/**
 * Whether the tenant holds a route of kind `page` or `form` under exactly this text for exactly this
 * account. Only the account's own identity, which gets here once the account is closed, is asked for
 * under the spelling its route was claimed with.
 */
async function isRouteOf(
  db: TenantDb,
  account: { platform: AdsPlatform; identity: string | null; accountId: string; namedAs: IdNames },
  id: string,
): Promise<boolean> {
  const { platform, identity, accountId, namedAs } = account;
  const page =
    id === identity
      ? routeText('page', { platform, externalId: id, namedAs: (_platform, text) => namedAs(text) })
      : id;
  for (const [kind, text] of [
    ['page', page],
    ['form', id],
  ] as const) {
    const route = await platformApi().ads_route_find(platform, kind, text, adsNow());
    if (route?.tenantId === db.tenantId && route.accountId === accountId) return true;
  }
  return false;
}

/** Whether a request writes this id in parts, or otherwise than it is stored. */
export function isComposed(id: string, namedAs: IdNames = asItIs): boolean {
  const names = namedAs(id);
  return names.length !== 1 || names[0] !== id;
}

/**
 * The question the door asks, for the one request whose `names` `sourcesOf` found: true only when every
 * id is one of them. `names` is that very list, not a copy or one put together by hand, and the answer
 * is no for any other tenant or account than it was found for. Never kept for a second request: what
 * was found may have been given up since. An empty list is true: whether a request may name nothing,
 * the door decides.
 */
export function makeOwned(
  names: readonly string[],
): (db: TenantDb, accountId: string, ids: readonly string[]) => Promise<boolean> {
  const found = foundFor.get(names);
  return async (db, accountId, ids) => {
    if (ids.length === 0) return true;
    if (found?.tenantId !== db.tenantId || found.accountId !== accountId) return false;
    return refusedAt(ids) === -1 && ids.every((id) => found.names.has(id));
  };
}

export type AssetKind = 'place' | 'target' | 'image' | 'video' | 'dataset' | 'lead';

/** The key of what was looked for or uploaded: the same for the same description in any order. */
export const assetKey = (kind: AssetKind, description: unknown): string =>
  `${kind}:${createHash('sha256').update(canonicalJson(description)).digest('hex')}`;

/** A label is only shown, so one of a platform is cut and cleaned and never fails the write. */
const shortLabel = (label: string): string =>
  [...label.replace(UNSTORABLE, '')].slice(0, 500).join('');

/**
 * Writes what was found or uploaded at an account; the same key again replaces it, id and state
 * together. `not_found` when the account is not this tenant's. The database refuses `ready` without an
 * id and `none` with one: a row that holds an id vouches for it.
 */
export async function noteAsset(
  tx: TenantWriteTx,
  input: {
    accountId: string;
    kind: AssetKind;
    /** `assetKey`, or a key of another part: `results:<…>`. */
    key: string;
    platformId: string | null;
    label: string;
    state: 'ready' | 'running' | 'none';
    now: string;
  },
): Promise<void> {
  const { accountId, kind, key, platformId, label, state, now } = input;
  // Without a lock on the account: the caller may hold a change already, and accounts come before those.
  const rows = isAccountId(accountId)
    ? await tx.query(
        `insert into tenant.ads_assets (tenant_id, account_id, kind, asset_key, platform_id, label,
                                        state, found_at, updated_at)
         select a.tenant_id, a.id, $3::text, $4::text, $5::text, $6::text, $7::text,
                $8::timestamptz, $8::timestamptz
           from tenant.ads_accounts a where a.tenant_id = $1::uuid and a.id = $2::uuid
         on conflict (tenant_id, account_id, kind, asset_key) do update
            set platform_id = excluded.platform_id, label = excluded.label, state = excluded.state,
                found_at = excluded.found_at, updated_at = excluded.updated_at
         returning asset_key`,
        [tx.tenantId, accountId, kind, key, platformId, shortLabel(label), state, now],
      )
    : [];
  if (rows.length === 0) throw new ValidationError([{ path: 'accountId', code: 'not_found' }]);
}

const MAX_EXTERNAL_ID_LENGTH = 200;
const MAX_CONVERSION_BYTES = 2048;

const isPlainObject = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

/**
 * Writes a result target of ours at an account (a conversion action), for TADC, and answers our id of
 * its row. The same id again is the same row: `removed` keeps it, `ready` brings it back. The label
 * stands in the row's data as `name`, as with every object. Reads of the structure never touch it.
 *
 * Locks the account, so the caller holds the tenant's lock (`lockSettings`) and no change or object.
 */
export async function noteConversion(
  tx: TenantWriteTx,
  input: {
    accountId: string;
    externalId: string;
    label: string;
    state: 'ready' | 'removed';
    data: JsonObject;
    now: string;
  },
): Promise<string> {
  const { accountId, externalId, label, state, data, now } = input;
  const refuse = (path: string, code: string) => new ValidationError([{ path, code }]);
  if (!isId(externalId)) throw refuse('externalId', 'invalid_value');
  if (externalId.length > MAX_EXTERNAL_ID_LENGTH) throw refuse('externalId', 'too_long');
  if (state !== 'ready' && state !== 'removed') throw refuse('state', 'invalid_value');
  if (!isPlainObject(data)) throw refuse('data', 'invalid_value');
  if (Buffer.byteLength(JSON.stringify(data)) > MAX_CONVERSION_BYTES) {
    throw refuse('data', 'too_large');
  }
  const account = await lockAccount(tx, accountId);
  if (account.status === 'closed') throw refuse('accountId', 'account_closed');
  const [row] = await tx.query<{ id: string }>(
    `insert into tenant.ads_objects (tenant_id, id, account_id, kind, external_id, ours, status, data,
                                     first_seen_at, updated_at)
     values ($1::uuid, $2::uuid, $3::uuid, 'conversion', $4::text, true, $5::text, $6::jsonb,
             $7::timestamptz, $7::timestamptz)
     on conflict (tenant_id, account_id, kind, external_id) do update
        set status = excluded.status, data = excluded.data, updated_at = excluded.updated_at
     returning id`,
    [
      tx.tenantId,
      newId(),
      account.id,
      externalId,
      state,
      JSON.stringify({ ...data, name: shortLabel(label) }),
      now,
    ],
  );
  if (row === undefined) throw new Error('noteConversion: the row was not written');
  return row.id;
}
