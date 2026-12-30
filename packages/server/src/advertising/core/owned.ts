// Whose object (Q41.1108, corrected by Q41.1519 point 1): whether every id of a platform that a request
// would name belongs to this tenant and this account, answered from our own rows alone.
//
// Each id needs one source, and as the kind of thing it is used as: a text of this tenant and account that
// is equal to it. `SOURCES` says where each kind is looked for; the right id under another kind is no
// source, because two of our own ids in swapped places spend money too. An id that this same change got back
// from the platform (`recorded`) counts as what was asked for. The task of a lead file is known to its own
// keeper alone (`lead-task-port.ts`). No id is taken apart to be looked up, and `sameId` is no source:
// `12~9~S` does not pass because `12~3~S` is stored. A wrong yes here spends another customer's money.
//
// The rows of an account outlive its closing, its routes do not: another tenant may hold the platform's
// account or the Page since. So after the closing a connected account is vouched for by live routes
// alone, and the identity of any account by its live route.
//
// `noteAsset` and `noteConversion` are the two ways to make an id known by hand. Both write only below
// an account of the tenant of the transaction.
import { createHash } from 'node:crypto';
import type { AdsPlatform } from '@erp/ads';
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
import type { ObjectId, ObjectIdKind } from '../binding.ts';
import { adsNow } from './clock.ts';
import { holdsLeadTask } from './lead-task-port.ts';

const MAX_IDS = 200;
const MAX_ID_LENGTH = 500;

/** How a request of the platform writes a stored id (`12~3~S`: `12`, `3`): that of its binding. */
export type IdNames = (id: string) => readonly string[];
const asItIs: IdNames = (id) => [id];

type Source =
  /** `kind` of a row of `ads_objects`, of any status; a lead form also by its route. */
  | 'object'
  /** `kind` of a row of `ads_assets` that still holds its id. */
  | 'asset'
  /** The account's own, or its route of kind `page`. */
  | 'identity'
  /** The report under way in `ads_reads`. */
  | 'read'
  /** The port of the lead tasks, never `recorded`. */
  | 'task'
  /** No row of ours: what this same change got back and nothing else. */
  | 'recorded';

const SOURCES: Readonly<Record<ObjectIdKind, Source>> = {
  campaign: 'object',
  ad_group: 'object',
  ad: 'object',
  keyword: 'object',
  lead_form: 'object',
  conversion: 'object',
  identity: 'identity',
  place: 'asset',
  target: 'asset',
  image: 'asset',
  video: 'asset',
  dataset: 'asset',
  lead: 'asset',
  call_to_action: 'asset',
  report: 'read',
  task: 'task',
  billing_setup: 'recorded',
  account_budget: 'recorded',
  extension: 'recorded',
};

/** Kinds that only these platforms have: elsewhere such an id has no source. */
const ONLY_AT: Readonly<Partial<Record<ObjectIdKind, readonly AdsPlatform[]>>> = {
  task: ['tiktok'],
  billing_setup: ['google'],
  account_budget: ['google', 'microsoft'],
  extension: ['microsoft'],
};

/** One text for a kind and an id: no kind has a blank. */
const keyOf = ({ kind, id }: ObjectId): string => `${kind} ${id}`;

/** One of the kinds above, whatever a caller's types said: `a b` with the id `c` is no `a` with `b c`. */
const isKind = (kind: unknown): kind is ObjectIdKind =>
  typeof kind === 'string' && Object.hasOwn(SOURCES, kind);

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
  ids: readonly ObjectId[];
  /** What this same change got back from a create or a read of this account, as what was asked for, and
   *  nothing else: it is believed as it stands. A task here says nothing. */
  recorded: readonly ObjectId[];
  /** Left out: every id is written as it is. */
  namedAs?: IdNames | undefined;
}

/** For whom `sourcesOf` found the names it answered, by that very list: `makeOwned` believes no other. */
const foundFor = new WeakMap<
  readonly string[],
  { tenantId: string; accountId: string; names: ReadonlySet<string> }
>();

/**
 * Finds a source for every id, as its kind. `names` is what the door is told: how the platform writes the
 * sources, built only when every id has one. Else the first id without a source, or one whose names do not
 * stand in it, and nothing may be sent. A task is asked for after all the others.
 */
export async function sourcesOf(
  db: TenantDb,
  { accountId, ids, recorded, namedAs = asItIs }: SourceInput,
): Promise<{ ok: true; names: string[] } | { ok: false; id: ObjectId }> {
  const found = (known: ReadonlySet<string>) => {
    const names = [...known];
    foundFor.set(names, { tenantId: db.tenantId, accountId, names: known });
    return { ok: true, names } as const;
  };
  const [first] = ids;
  if (first === undefined) return found(new Set());
  const refused = refusedAt(ids.map((one) => one?.id));
  if (refused !== -1) return { ok: false, id: ids[refused] as ObjectId };
  const unkind = ids.find(({ kind }) => !isKind(kind));
  if (unkind !== undefined) return { ok: false, id: unkind };
  const wanted = [...new Map(ids.map((one) => [keyOf(one), one])).values()];
  const stored = isAccountId(accountId) ? await storedIds(db, accountId, wanted) : null;
  // Not an account of this tenant: then `recorded` says nothing either.
  if (stored === null) return { ok: false, id: first };
  const known = new Set([
    ...stored.keys,
    ...recorded.filter(({ kind }) => isKind(kind) && kind !== 'task').map(keyOf),
  ]);
  const account = { ...stored, accountId, namedAs };
  const [form, ...moreForms] = wanted.filter(({ kind }) => kind === 'lead_form');
  const isTask = ({ kind }: ObjectId) => kind === 'task';
  // One after the other, so that the first id nobody knows ends it.
  for (const one of [...wanted.filter((id) => !isTask(id)), ...wanted.filter(isTask)]) {
    const here = ONLY_AT[one.kind]?.includes(stored.platform) ?? true;
    if (here && (known.has(keyOf(one)) || (await isRouteOf(db, account, one)))) continue;
    // The form of a task has passed by now, so it is this account's.
    const isHeld =
      here &&
      isTask(one) &&
      form !== undefined &&
      moreForms.length === 0 &&
      (await holdsLeadTask(db, { accountId, formId: form.id, taskId: one.id }));
    if (!isHeld) return { ok: false, id: one };
  }
  // Every id is equal to its source from here on, so what is named is what was found.
  const names = new Set<string>();
  for (const source of wanted) {
    const texts = namedAs(source.id);
    if (texts.length === 0 || !texts.every((text) => standsWhole(text, source.id))) {
      return { ok: false, id: source };
    }
    for (const text of texts) names.add(text);
  }
  return found(names);
}

/** Those of the ids that rows of this account hold as their kind, as `keyOf` writes them; null when the
 *  tenant has no such account. */
async function storedIds(
  db: TenantDb,
  accountId: string,
  ids: readonly ObjectId[],
): Promise<{ platform: AdsPlatform; identity: string | null; keys: string[] } | null> {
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
    if (closed && origin !== 'managed') return { platform, identity, keys: [] };
    const keys =
      identity === null || closed ? [] : [keyOf({ kind: 'identity' as const, id: identity })];
    const statements: readonly [Source, string][] = [
      [
        'object',
        `select kind, external_id as id from tenant.ads_objects
          where tenant_id = $1::uuid and account_id = $2::uuid and external_id = any($3::text[])
            and kind = any($4::text[])`,
      ],
      // A video of ours that is still being processed is ours; what was forgotten is not.
      [
        'asset',
        `select kind, platform_id as id from tenant.ads_assets
          where tenant_id = $1::uuid and account_id = $2::uuid and platform_id = any($3::text[])
            and kind = any($4::text[]) and state in ('ready', 'running')`,
      ],
      [
        'read',
        `select 'report' as kind, report_id as id from tenant.ads_reads
          where tenant_id = $1::uuid and account_id = $2::uuid and report_id = any($3::text[])
            and 'report' = any($4::text[])`,
      ],
    ];
    for (const [source, statement] of statements) {
      const asked = ids.filter(({ kind }) => SOURCES[kind] === source);
      if (asked.length === 0) continue;
      const texts = asked.map(({ id }) => id);
      const kinds = [...new Set(asked.map(({ kind }) => kind))];
      // A text that is asked for as one kind may come back as another one too: only its key counts.
      const rows = await tx.query<{ kind: ObjectIdKind; id: string }>(statement, [
        tx.tenantId,
        accountId,
        texts,
        kinds,
      ]);
      keys.push(...rows.map(keyOf));
    }
    return { platform, identity, keys };
  });
}

/**
 * Whether the tenant holds a route under exactly this text for exactly this account: of kind `page` for an
 * identity, `form` for a lead form, none for any other kind. Only the account's own identity, which gets
 * here once the account is closed, is asked for under the spelling its route was claimed with.
 */
async function isRouteOf(
  db: TenantDb,
  account: { platform: AdsPlatform; identity: string | null; accountId: string; namedAs: IdNames },
  { kind, id }: ObjectId,
): Promise<boolean> {
  if (kind !== 'identity' && kind !== 'lead_form') return false;
  const { platform, identity, accountId, namedAs } = account;
  const isOwn = kind === 'identity' && id === identity;
  const text = isOwn
    ? routeText('page', { platform, externalId: id, namedAs: (_platform, one) => namedAs(one) })
    : id;
  const routeKind = kind === 'identity' ? 'page' : 'form';
  const route = await platformApi().ads_route_find(platform, routeKind, text, adsNow());
  return route?.tenantId === db.tenantId && route.accountId === accountId;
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

const MAX_LABEL_LENGTH = 500;

/** A label is only shown, so one of a platform is cut and cleaned and never fails the write. */
const shortLabel = (label: string): string =>
  [...label.replace(UNSTORABLE, '')].slice(0, MAX_LABEL_LENGTH).join('');

/** The label of a place is the platform's own answer, and a binding reads the country out of it: it is
 *  kept word for word, or the place is refused. */
function placeLabel(label: string): string {
  if (label.search(UNSTORABLE) !== -1 || [...label].length > MAX_LABEL_LENGTH) {
    throw new ValidationError([{ path: 'label', code: 'place_unclear' }]);
  }
  return label;
}

/**
 * Writes what was found or uploaded at an account; the same key again replaces it, id, label, country
 * and state together. `not_found` when the account is not this tenant's, `place_unclear` for a place
 * whose label cannot be kept word for word. The database refuses `ready` without an id and `none` with
 * one (a row that holds an id vouches for it), and a country that is not two capital letters.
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
    /** The platform's own word for a place, `US`; null or left out: it says none. */
    country?: string | null;
    state: 'ready' | 'running' | 'none';
    now: string;
  },
): Promise<void> {
  const { accountId, kind, key, platformId, country = null, state, now } = input;
  const label = kind === 'place' ? placeLabel(input.label) : shortLabel(input.label);
  // Without a lock on the account: the caller may hold a change already, and accounts come before those.
  const rows = isAccountId(accountId)
    ? await tx.query(
        `insert into tenant.ads_assets (tenant_id, account_id, kind, asset_key, platform_id, label,
                                        state, found_at, updated_at, country)
         select a.tenant_id, a.id, $3::text, $4::text, $5::text, $6::text, $7::text,
                $8::timestamptz, $8::timestamptz, $9::text
           from tenant.ads_accounts a where a.tenant_id = $1::uuid and a.id = $2::uuid
         on conflict (tenant_id, account_id, kind, asset_key) do update
            set platform_id = excluded.platform_id, label = excluded.label, state = excluded.state,
                found_at = excluded.found_at, updated_at = excluded.updated_at,
                country = excluded.country
         returning asset_key`,
        [tx.tenantId, accountId, kind, key, platformId, label, state, now, country],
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
