// What a platform must be told about the customer (Q41.1215), put together from what we were told
// already. Each member comes from the first source that has a usable value: saved by the tenant or by
// staff (`tenant.ads_advertisers`), the default legal entity, the Stripe customer, and for the
// website the first custom domain that works, then the first address the crawl reads. Nothing is
// inferred from another member: a value that cannot be used is not known. An address is one place: a
// source that names another place than what is known already adds no part of it (`samePlace`).
import {
  type Actor,
  commitChange,
  platformApi,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { parseUrl } from '@erp/egress';
import { isTimeZone } from '@erp/money';
import { defaultEntity, type LegalEntity } from '@erp/records/entities';
import { isSupportedCountry } from 'libphonenumber-js';
import Stripe from 'stripe';
import { customerOfTenant } from '../../billing/store.ts';
import { stripeClient } from '../../billing/stripe.ts';
import type { BillingDeps } from '../../billing/types.ts';
import { advertisingReader, readKnowledge } from '../../knowledge/index.ts';
import { instant } from './look-times.ts';
import { DETAIL_MEMBERS, type DetailMember, REQUIRED_MEMBERS } from './members.ts';
import { type RequestRow, readRequests } from './request.ts';
import { MANAGED_PLATFORMS, type ManagedPlatform } from './rules.ts';
import type { ManagedSettings } from './settings.ts';
import { type AdsTaskCode, endAdsTask, putAdsTask, tenantTasks } from './tasks.ts';
import { tradeOf } from './trades.ts';

export { DETAIL_MEMBERS, type DetailMember } from './members.ts';

/** `knowledge` is also the source of a website that comes from a custom domain. */
export type DetailSource = 'tenant' | 'staff' | 'entity' | 'stripe' | 'knowledge';
export type Detail =
  | { readonly value: string; readonly source: DetailSource }
  | { readonly value: null; readonly source: null };

export interface Details {
  readonly members: Readonly<Record<DetailMember, Detail>>;
  /** Of the saved row; 0 while nothing is saved. */
  readonly version: number;
  /** The held trade that staff allowed (`tradeState`). */
  readonly tradeAllowed: string | null;
}

/** `stripe` as in billing/checkout.ts; `platform` and `db` for the domains and the customer's id. */
export type DetailsDeps = Pick<BillingDeps, 'stripe' | 'platform' | 'db'>;

/** The event, and the action of the audit row. */
export const DETAILS_CHANGED = 'advertising.details.changed';

// ---------- what a value must be ----------

/** One line of text; the lengths are the table's, counted as `char_length` counts. */
const line = (max: number) => (value: string) => {
  const text = value.replace(/\s+/g, ' ').trim();
  return text !== '' && [...text].length <= max && !/[\p{Cc}\p{Cs}]/u.test(text) ? text : null;
};
const phoneLine = line(40);

/** `Region/City`. `Etc/UTC` and the old names (`US/Pacific`) are of that form but name no city. */
const ZONE =
  /^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)(\/[A-Z][A-Za-z_-]*)+$/;

function zone(value: string): string | null {
  if (!ZONE.test(value) || !isTimeZone(value)) return null;
  // `Intl` also takes `Europe/BERLIN`, a platform does not.
  const known = new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  return known !== value && known.toLowerCase() === value.toLowerCase() ? null : value;
}

function website(value: string): string | null {
  const text = value.trim();
  if (!/^https?:\/\/[^\s\\\p{Cc}\p{Cs}]+$/iu.test(text) || [...text].length > 2048) return null;
  const url = parseUrl(text);
  if (url === null) return null;
  const { hostname, username, password } = url;
  // A name with a dot: no `localhost`, no number of a machine, no password in an address.
  return /\.[a-z][a-z0-9-]*\.?$/.test(hostname) && username === '' && password === '' ? text : null;
}

/** Per member the value as it is kept and sent; null: it cannot be used. */
const usable: Readonly<Record<DetailMember, (value: string) => string | null>> = {
  legal_name: line(200),
  // The list of countries of the phone library: real ones only, so neither `UK` nor `EU`.
  country: (value) => (isSupportedCountry(value) ? value : null),
  street: line(200),
  city: line(120),
  region: line(120),
  postal_code: line(20),
  phone: (value) => {
    const text = phoneLine(value);
    return text !== null && /^\+?[0-9 ()./-]+$/.test(text) && text.replace(/\D/g, '').length >= 5
      ? text
      : null;
  },
  website_url: website,
  time_zone: zone,
  trade: (value) => (tradeOf(value) === null ? null : value),
};

// ---------- the sources ----------

type Members = Record<DetailMember, Detail>;
type Found = Partial<Record<DetailMember, string | null | undefined>>;

const ADDRESS = ['country', 'street', 'city', 'region', 'postal_code'] as const;
const isAddress = (member: DetailMember) => (ADDRESS as readonly string[]).includes(member);

/** The letters and digits alone, so that a comma or a capital makes no other place. */
const bare = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/**
 * May this source complete the address that is known so far? Not when a part of its own differs. A
 * part that it lacks is fine when a person saved it, for that is how a gap is closed; beside a part
 * that came from another source by itself, nothing shows that both mean the same place.
 */
const samePlace = (members: Members, found: Found): boolean =>
  ADDRESS.every((member) => {
    const { value, source } = members[member];
    if (value === null) return true;
    const own = usable[member](found[member] ?? '');
    return own === null ? source === 'tenant' || source === 'staff' : bare(own) === bare(value);
  });

type SavedRow = Record<DetailMember, string | null> & {
  sources: Record<string, string>;
  trade_allowed: string | null;
  version: number;
};

async function savedRow(
  tx: TenantReadTx | TenantWriteTx,
  lock: '' | 'for update' = '',
): Promise<SavedRow | undefined> {
  const [row] = await tx.query<SavedRow>(
    `select ${DETAIL_MEMBERS.join(', ')}, sources, trade_allowed, version
       from tenant.ads_advertisers where tenant_id = $1::uuid ${lock}`,
    [tx.tenantId],
  );
  return row;
}

/** Both lines of a street; a second line alone is no street. */
const streetOf = (line1?: string | null, line2?: string | null): string | null =>
  line1?.trim() ? [line1, line2].filter((part) => part?.trim()).join(', ') : null;

const ofEntity = ({ legalName, country, address, timeZone }: LegalEntity): Found => ({
  legal_name: legalName,
  country,
  street: streetOf(address.line1, address.line2),
  city: address.city,
  region: address.region,
  postal_code: address.postalCode,
  time_zone: timeZone,
});

const STRIPE_MEMBERS: readonly DetailMember[] = ['legal_name', ...ADDRESS];
/** One request and no second try: a job that asks has 20 seconds in all. */
const STRIPE_ONCE = { maxNetworkRetries: 0, timeout: 5000 };

/** The Stripe customer's name and address; nothing when it has none or Stripe does not answer. */
async function ofStripe(tenantId: string, deps: DetailsDeps): Promise<Found> {
  const id = await customerOfTenant(tenantId, deps.db);
  if (id === null) return {};
  try {
    const found = await (deps.stripe ?? stripeClient()).customers.retrieve(id, {}, STRIPE_ONCE);
    if (found.deleted) return {};
    return {
      legal_name: found.name,
      country: found.address?.country,
      street: streetOf(found.address?.line1, found.address?.line2),
      city: found.address?.city,
      region: found.address?.state,
      postal_code: found.address?.postal_code,
    };
  } catch (error) {
    // The class only: Stripe's message can hold what was asked.
    const kind = error instanceof Stripe.errors.StripeError ? error.type : 'unknown';
    console.warn('ads.details_stripe_unread', { tenantId, error: kind });
    return {};
  }
}

/**
 * The first custom domain that works, else the first address the crawl reads, as far as advertising
 * may have it (`readKnowledge`): without `knowledge.core`, or with `ai.sends` off, it is not known.
 */
async function websiteOf(db: TenantDb, deps: DetailsDeps): Promise<string | undefined> {
  const domains = await (deps.platform ?? platformApi()).domain_list(db.tenantId);
  const domain = domains.find((d) => d.status === 'active');
  if (domain) return `https://${domain.hostname}`;
  return (await readKnowledge(db, advertisingReader, { website: true })).website?.url;
}

/**
 * What is known, each member with its source. Stripe is asked once, and only when a member that it
 * can have is missing; its answer is stored nowhere. Reads in short transactions of its own: never
 * call it with one open.
 */
export async function readDetails(db: TenantDb, deps: DetailsDeps = {}): Promise<Details> {
  const members = Object.fromEntries(
    DETAIL_MEMBERS.map((member) => [member, { value: null, source: null }]),
  ) as Members;
  const fill = (source: DetailSource, found: Found) => {
    const fits = samePlace(members, found);
    for (const member of DETAIL_MEMBERS) {
      if (isAddress(member) && !fits) continue;
      const value = members[member].value === null ? usable[member](found[member] ?? '') : null;
      if (value !== null) members[member] = { value, source };
    }
  };

  const saved = await db.read((tx) => savedRow(tx));
  for (const member of DETAIL_MEMBERS) {
    const value = saved?.[member] ?? null;
    const source = saved?.sources[member] === 'staff' ? 'staff' : 'tenant';
    if (value !== null) members[member] = { value, source };
  }
  const entity = await defaultEntity(db);
  if (entity !== null) fill('entity', ofEntity(entity));
  if (STRIPE_MEMBERS.some((member) => isMissing(members, member))) {
    fill('stripe', await ofStripe(db.tenantId, deps));
  }
  if (members.website_url.value === null) {
    fill('knowledge', { website_url: await websiteOf(db, deps) });
  }
  return { members, version: saved?.version ?? 0, tradeAllowed: saved?.trade_allowed ?? null };
}

/** The part later tracks read, so that a tenant that told us once is not asked again. */
export async function advertiserDetails(
  db: TenantDb,
  deps: DetailsDeps = {},
): Promise<Omit<Details['members'], 'legal_name' | 'phone'>> {
  const { legal_name, phone, ...rest } = (await readDetails(db, deps)).members;
  return rest;
}

// ---------- what is missing, and what is sent ----------

function isMissing(members: Details['members'], member: DetailMember): boolean {
  if (!REQUIRED_MEMBERS.includes(member)) return false;
  if (member === 'region' || member === 'postal_code') {
    const country = members.country.value;
    if (country !== 'US' && country !== 'CA') return false;
  }
  const { value } = members[member];
  return value === null || usable[member](value) === null;
}

/** The members without which `platform` makes no account; none: the data is complete. */
export function missingFor({ members }: Details, platform: ManagedPlatform): DetailMember[] {
  const plainHttp = /^http:/i.test(members.website_url.value ?? '');
  return DETAIL_MEMBERS.filter(
    (member) =>
      isMissing(members, member) ||
      (member === 'website_url' && plainHttp && platform !== 'tiktok'),
  );
}

type RequestState = Pick<RequestRow, 'state'>;
/** An account is wanted there, or is there already. */
const isWanted = ({ state }: RequestState): boolean => state !== 'refused' && state !== 'left';
/** An account exists, so that no change of the data reaches it by itself. */
export const hasAccount = ({ state }: RequestState): boolean =>
  state === 'made' || state === 'open' || state === 'leaving';

/**
 * What is missing for the platforms that are wanted, each member once. While none is wanted, what
 * any platform would ask for, so that the data can be complete before the first request.
 */
export function missingNow(
  details: Details,
  requests: readonly Pick<RequestRow, 'state' | 'platform'>[],
): DetailMember[] {
  const wanted = requests.filter(isWanted).map(({ platform }) => platform);
  const missing = new Set(
    (wanted.length > 0 ? wanted : MANAGED_PLATFORMS).flatMap((p) => missingFor(details, p)),
  );
  return DETAIL_MEMBERS.filter((member) => missing.has(member));
}

export interface SentAdvertiser {
  legalName: string;
  websiteUrl: string;
  /** Our key of trades.json: the caller puts the platform's own value in its place. */
  trade: string;
  phone: string | null;
  street: string;
  city: string;
  region: string;
  postalCode: string;
  /** The country of this address. */
  country: string;
  /** The address is ours, not the customer's. */
  ours?: true;
}

/**
 * What goes to the platform: the customer's own data, and at Microsoft our address in place of
 * theirs; null there while staff have not set it. Throws when `missingFor` names a member.
 */
export function sentAdvertiser(
  details: Details,
  platform: ManagedPlatform,
  ourAddress: ManagedSettings['ourAddress'],
): SentAdvertiser | null {
  const missing = missingFor(details, platform);
  if (missing.length > 0) throw new TypeError(`missing for ${platform}: ${missing.join(', ')}`);
  const text = (member: DetailMember) => details.members[member].value ?? '';
  const who = {
    legalName: text('legal_name'),
    websiteUrl: text('website_url'),
    trade: text('trade'),
    phone: details.members.phone.value,
  };
  if (platform === 'microsoft') return ourAddress && { ...who, ...ourAddress, ours: true };
  return {
    ...who,
    street: text('street'),
    city: text('city'),
    region: text('region'),
    postalCode: text('postal_code'),
    country: text('country'),
  };
}

// ---------- saving ----------

export interface SaveDetailsInput {
  /** Only the named members change; null: the next source counts again. */
  values: Partial<Record<DetailMember, string | null>>;
  source: 'tenant' | 'staff';
  now: string;
}

/** Ends a change that changes nothing, so that no audit row and no event says otherwise. */
class NothingToSave extends Error {}

/** The values as they are kept. A refusal names members and holds no value. */
function checked(values: SaveDetailsInput['values']): [DetailMember, string | null][] {
  const known: readonly string[] = DETAIL_MEMBERS;
  if (Object.keys(values).some((key) => !known.includes(key))) {
    throw new ValidationError([{ path: 'values', code: 'unknown_member' }]);
  }
  const given = DETAIL_MEMBERS.filter((member) => values[member] !== undefined).map((member) => {
    const value: unknown = values[member];
    const kept = typeof value === 'string' ? usable[member](value) : null;
    return { member, kept, ok: value === null || kept !== null };
  });
  const refused = given.filter(({ ok }) => !ok);
  if (refused.length > 0) {
    throw new ValidationError(refused.map(({ member }) => ({ path: member, code: 'invalid' })));
  }
  return given.map(({ member, kept }) => [member, kept]);
}

/**
 * Saves members, each alone, and answers which changed and the row's version. The audit row and the
 * event hold the members' names only. The caller has checked who may do it.
 */
export async function saveDetails(
  db: TenantDb,
  actor: Actor,
  { values, source, now }: SaveDetailsInput,
): Promise<{ version: number; changed: DetailMember[] }> {
  const given = checked(values);
  const confirmedAt = instant(now);
  let version = 0;
  try {
    return await commitChange(db, {
      actor,
      action: DETAILS_CHANGED,
      object: { kind: 'advertiser', id: db.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const created = await tx.query(
          `insert into tenant.ads_advertisers (tenant_id) values ($1::uuid)
           on conflict (tenant_id) do nothing returning 1`,
          [tx.tenantId],
        );
        const row = (await savedRow(tx, 'for update')) as SavedRow;
        const changes = given.filter(([member, value]) => row[member] !== value);
        version = created.length > 0 ? 0 : row.version;
        if (changes.length === 0) throw new NothingToSave();
        const sources = { ...row.sources };
        for (const [member, value] of changes) {
          row[member] = value;
          if (value === null) delete sources[member];
          else sources[member] = source;
        }
        version += 1;
        await tx.query(
          `update tenant.ads_advertisers
              set ${DETAIL_MEMBERS.map((member, i) => `${member} = $${i + 6}`).join(', ')},
                  sources = $2::text::jsonb, confirmed_by = $3::uuid, confirmed_at = $4::timestamptz,
                  version = $5, updated_at = now()
            where tenant_id = $1::uuid`,
          [
            tx.tenantId,
            JSON.stringify(sources),
            actor.staffId ?? actor.userId,
            confirmedAt,
            version,
            ...DETAIL_MEMBERS.map((member) => row[member]),
          ],
        );
        return { version, changed: changes.map(([member]) => member) };
      },
      audit: ({ changed }) => ({ members: changed, source }),
      events: ({ changed }) => [{ topic: DETAILS_CHANGED, payload: { members: changed } }],
    });
  } catch (error) {
    if (error instanceof NothingToSave) return { version, changed: [] };
    throw error;
  }
}

// ---------- what follows from a change ----------

/** Where a member stands in what was sent (`SentAdvertiser`). The zone is not in it. */
const SENT_AS: Readonly<Partial<Record<DetailMember, keyof SentAdvertiser>>> = {
  legal_name: 'legalName',
  website_url: 'websiteUrl',
  trade: 'trade',
  phone: 'phone',
  street: 'street',
  city: 'city',
  region: 'region',
  postal_code: 'postalCode',
  country: 'country',
};

/**
 * What staff compare at the platform: what changed now, and what is no longer as it was sent, because
 * the names of an open task are replaced and those of an earlier change would be lost.
 */
function notAsSent(
  { members }: Details,
  sent: RequestRow['advertiser'],
  changed: readonly DetailMember[],
): DetailMember[] {
  return DETAIL_MEMBERS.filter((member) => {
    if (changed.includes(member)) return true;
    const key = SENT_AS[member];
    if (key === undefined || !sent || !Object.hasOwn(sent, key)) return false;
    const was = String(sent[key] ?? '');
    // Our own address, and a platform's word for a trade, tell nothing about the customer's data.
    if (isAddress(member) && sent.ours === true) return false;
    if (member === 'trade' && tradeOf(was) === null) return false;
    return was !== (members[member].value ?? '');
  });
}

/**
 * Puts, changes or ends the tasks that follow from the data: call it after every change of it, by
 * whomever, and with no transaction open. `changed` are the members that somebody saved now; empty
 * when only another source may have changed. Staff are told of every account that exists; the tenant
 * is asked once for everything that is missing for the platforms it wants.
 *
 * When the process ends after the data was saved and before this, nobody is told, and the same save
 * again changes nothing. The event `DETAILS_CHANGED` is written with the data: the job that takes it
 * (Q41.1221, "saved details") calls this with the names in it.
 *
 * Two at the same moment may leave the older answer in the tenant's task. The next call corrects it,
 * and what a tenant is shown is read anew (`missingNow`).
 */
export async function followDetails(
  db: TenantDb,
  { changed, now }: { changed: readonly DetailMember[]; now: string },
  deps: DetailsDeps = {},
): Promise<{ missing: DetailMember[]; laterOnly: boolean }> {
  const requests = await readRequests(db);
  const details = await readDetails(db, deps);
  const { tenantId } = db;
  const accounts = requests.filter(hasAccount);
  if (changed.length > 0) {
    for (const { platform, accountId, advertiser } of accounts) {
      const params = { accountId, changed: notAsSent(details, advertiser, changed) };
      await putAdsTask({ tenantId, platform, code: 'details_changed', params, now });
    }
  }
  const missing = missingNow(details, requests);
  const task = { tenantId, platform: null, code: 'advertiser_data' as AdsTaskCode, now };
  if (missing.length === 0 || !requests.some(isWanted)) {
    await endAdsTask({ ...task, how: null });
  } else {
    const open = (await tenantTasks(tenantId)).find(
      ({ code, platform }) => code === task.code && platform === null,
    );
    // The same question again is no news.
    if (JSON.stringify(open?.params.missing) !== JSON.stringify(missing)) {
      await putAdsTask({ ...task, params: { missing } });
    }
  }
  return { missing, laterOnly: accounts.length > 0 };
}
