// Writing how a record's person arrived, `tenant.record_origins` (autobuild/SPEC.md Q41.1603, Q41.1605,
// Q41.1606). For every source and without any advertising. This is the lower layer: it takes finished
// columns. A caller outside this folder waits for the function above it, which reads the landing
// address and finds the ad (step TADIS05c).
//
// The tenant is the transaction's. The record is never opened: the caller has just made it, and a row
// of a record that does not exist is read by nobody (`read.ts`). Errors name a member and never its
// value: click ids and addresses belong to a person.
import { type TenantReadTx, type TenantWriteTx, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { isTimeZone } from '@erp/money';
import { countDay, countLead } from './count.ts';
import { originSource } from './sources.ts';

export type OriginConsent = 'granted' | 'denied' | 'unknown';

export interface OriginRowInput {
  typeId: string;
  recordId: string;
  /** A key of `sources.json`. */
  source: string;
  /** The caller's own id of this arrival, 1 to 200 characters. Again: writes nothing. */
  sourceKey: string;
  /** When the person sent the form, wrote or booked: ISO text in UTC, as every time here. */
  at: string;
  /** When the landing address was first opened; null: not known, never a guess. */
  landedAt: string | null;
  /** Null when no advertisement brought the person. */
  platform: string | null;
  /** Our ids of the account, campaign, ad group and ad; null: not known. */
  accountId: string | null;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  /** The platform's own ids of the same. */
  externalIds: Readonly<Record<string, string>>;
  platformLeadId: string | null;
  clickIds: Readonly<Record<string, string>>;
  /** Without the prefix: `source`, `medium`, `campaign`, `term`, `content`. */
  utm: Readonly<Record<string, string>>;
  /** What `landingText` and `referrerHost` (`address.ts`) answered. */
  landing: string | null;
  referrerHost: string | null;
  /** ISO 3166-1 alpha-2 of the person. */
  country: string | null;
  consent: OriginConsent;
  /** The time zone of the account, for the day the lead is counted on; null: UTC. */
  timeZone: string | null;
}

/** What names an advertisement and no person; it stays when consent is denied. */
const UTM_WITHOUT_CONSENT = ['source', 'medium', 'campaign'];
const CONSENTS: readonly string[] = ['granted', 'denied', 'unknown'] satisfies OriginConsent[];
/** As the check of the table: a platform it refuses is refused here, before any statement. */
const PLATFORMS: readonly string[] = [
  'google',
  'meta',
  'microsoft',
  'tiktok',
  'linkedin',
  'amazon',
];
const JSON_MAX_BYTES = 65_536;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

// ---------- the checks: a database error could repeat a value, so none is left to it ----------

function need(ok: boolean, message: string): asserts ok {
  if (!ok) throw new TypeError(message);
}

const orNull = <T>(value: T | null, check: (value: T) => T): T | null =>
  value === null ? null : check(value);

const uuid = (member: string) => (value: string) => {
  need(isUuid(value), `${member} is no id`);
  return value.toLowerCase();
};

/** Text the database stores as it is: no NUL, and no half of a character. */
const storable = (value: unknown): value is string =>
  typeof value === 'string' && !/[\0\p{Surrogate}]/u.test(value);

/** Text of 1 to `max` characters, counted as the database counts them. */
const text = (member: string, max: number) => (value: string) => {
  need(
    storable(value) && value !== '' && [...value].length <= max,
    `${member} is no text of 1 to ${max} characters`,
  );
  return value;
};

/** `text`, without the signs that begin a query or a fragment. */
const address = (member: string, max: number, not: RegExp) => (value: string) => {
  need(!not.test(text(member, max)(value)), `${member} holds more than may be kept`);
  return value;
};

/** From 1900 to 2999: the database has no year 0, and a day has four digits of year in every zone. */
const INSTANT = /^(19|2\d)\d\d-\d\d-\d\dT([01]\d|2[0-3]):\d\d(:\d\d(\.\d+)?)?Z$/;
const instant = (member: string) => (value: string) => {
  const date = new Date(INSTANT.test(value) ? value : Number.NaN);
  const iso = Number.isNaN(date.getTime()) ? '' : date.toISOString();
  // `Date` reads 31 February as a day of March.
  need(iso !== '' && iso.slice(0, 10) === value.slice(0, 10), `${member} is no instant in UTC`);
  return iso;
};

/** A flat object of texts as JSON, small enough for its column. */
function texts(member: string, value: Readonly<Record<string, string>>): string {
  const entries = Object.entries(value);
  need(
    entries.every(([key, item]) => storable(key) && storable(item)),
    `${member} is no object of texts`,
  );
  const json = JSON.stringify(Object.fromEntries(entries));
  // The database writes a blank after each `:` and `,`.
  need(Buffer.byteLength(json) + 2 * entries.length <= JSON_MAX_BYTES, `${member} is too large`);
  return json;
}

const only = (value: Readonly<Record<string, string>>, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key)));

/** The input as it is stored; what a denied consent forbids is gone. */
function checked(row: OriginRowInput) {
  const { platform, country, consent, timeZone } = row;
  need(CONSENTS.includes(consent), 'consent is not granted, denied or unknown');
  need(platform === null || PLATFORMS.includes(platform), 'platform is not known');
  need(country === null || /^[A-Z]{2}$/.test(country), 'country is no code of two letters');
  need(timeZone === null || isTimeZone(timeZone), 'timeZone is no time zone');
  const all = {
    typeId: uuid('typeId')(row.typeId),
    recordId: uuid('recordId')(row.recordId),
    source: originSource(row.source).key,
    sourceKey: text('sourceKey', 200)(row.sourceKey),
    at: instant('at')(row.at),
    landedAt: orNull(row.landedAt, instant('landedAt')),
    platform,
    accountId: orNull(row.accountId, uuid('accountId')),
    campaignId: orNull(row.campaignId, uuid('campaignId')),
    adGroupId: orNull(row.adGroupId, uuid('adGroupId')),
    adId: orNull(row.adId, uuid('adId')),
    externalIds: texts('externalIds', row.externalIds),
    platformLeadId: orNull(row.platformLeadId, text('platformLeadId', 200)),
    clickIds: texts('clickIds', row.clickIds),
    utm: texts('utm', row.utm),
    landing: orNull(row.landing, address('landing', 500, /[?#]/)),
    referrerHost: orNull(row.referrerHost, address('referrerHost', 255, /[?#/@\s]/)),
    country,
    consent,
  };
  if (consent !== 'denied') return all;
  return {
    ...all,
    clickIds: '{}',
    utm: JSON.stringify(only(row.utm, UTM_WITHOUT_CONSENT)),
    landing: null,
    referrerHost: null,
  };
}

// ---------- writing ----------

/**
 * One writer per record until the transaction ends: whoever waits sees what the one before wrote.
 * The ids are in lower case. A transaction that also locks a lead's receipt locks that first.
 */
export async function lockRecord(
  tx: TenantReadTx,
  typeId: string,
  recordId: string,
): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(
       hashtextextended('tenant.record_origins:' || $1 || ':' || $2 || ':' || $3, 0))`,
    [tx.tenantId.toLowerCase(), typeId, recordId],
  );
}

/** Says that the consent of a record's person is to be read again: the two ids and nothing else. */
async function sendConsentChanged(tx: TenantWriteTx, typeId: string, recordId: string) {
  await writeEvent(tx, { topic: 'origin.consent.changed', payload: { typeId, recordId } });
}

/**
 * Writes one arrival, and counts its lead when it is the record's first row of a known platform. A
 * repeat (same record, source and source key) writes, counts and sends nothing. A new row with
 * consent `denied` sends the event `origin.consent.changed`. A malformed member is a `TypeError`
 * before any statement.
 */
export async function writeOrigin(
  tx: TenantWriteTx,
  row: OriginRowInput,
): Promise<{ id: string; first: boolean; repeated: boolean }> {
  const o = checked(row);
  await lockRecord(tx, o.typeId, o.recordId);
  const before = await tx.query<{
    id: string;
    is_first: boolean;
    repeated: boolean;
    same_platform: boolean | null;
  }>(
    `select id::text as id, is_first, source = $4 and source_key = $5 as repeated,
            platform = $6 as same_platform
       from tenant.record_origins
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
    [tx.tenantId, o.typeId, o.recordId, o.source, o.sourceKey, o.platform],
  );
  const same = before.find((r) => r.repeated);
  if (same) return { id: same.id, first: same.is_first, repeated: true };

  const id = newId();
  const first = !before.some((r) => r.is_first);
  const { platform } = o;
  const counted =
    platform !== null && !before.some((r) => r.same_platform)
      ? { ...o, platform, day: countDay(o.at, row.timeZone) }
      : null;
  await tx.query(
    `insert into tenant.record_origins
       (tenant_id, id, type_id, record_id, source, source_key, is_first, at, landed_at, platform,
        account_id, campaign_id, ad_group_id, ad_id, external_ids, platform_lead_id, click_ids, utm,
        landing, referrer_host, country, consent, counted_day)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8::timestamptz, $9::timestamptz,
       $10, $11::uuid, $12::uuid, $13::uuid, $14::uuid, $15::jsonb, $16, $17::jsonb, $18::jsonb,
       $19, $20, $21, $22, $23::date)`,
    [
      tx.tenantId,
      id,
      o.typeId,
      o.recordId,
      o.source,
      o.sourceKey,
      first,
      o.at,
      o.landedAt,
      platform,
      o.accountId,
      o.campaignId,
      o.adGroupId,
      o.adId,
      o.externalIds,
      o.platformLeadId,
      o.clickIds,
      o.utm,
      o.landing,
      o.referrerHost,
      o.country,
      o.consent,
      counted?.day ?? null,
    ],
  );
  if (counted) await countLead(tx, counted);
  if (o.consent === 'denied') await sendConsentChanged(tx, o.typeId, o.recordId);
  return { id, first, repeated: false };
}

/**
 * A person took consent back, or gave it later: sets it on all rows of the record and answers their
 * number. `denied` empties click ids, landing and referrer and leaves of `utm` what names the
 * advertisement; a later `granted` brings nothing back. Always sends `origin.consent.changed`.
 */
export async function setOriginConsent(
  tx: TenantWriteTx,
  input: { typeId: string; recordId: string; consent: OriginConsent },
): Promise<number> {
  const typeId = uuid('typeId')(input.typeId);
  const recordId = uuid('recordId')(input.recordId);
  need(CONSENTS.includes(input.consent), 'consent is not granted, denied or unknown');
  await lockRecord(tx, typeId, recordId);
  const emptied = `, click_ids = '{}', landing = null, referrer_host = null,
       utm = (select coalesce(jsonb_object_agg(u.key, u.value), '{}') from jsonb_each(utm) u
               where u.key in (select jsonb_array_elements_text($5::jsonb)))`;
  const denied = input.consent === 'denied';
  const rows = await tx.query(
    `update tenant.record_origins set consent = $4, updated_at = now()${denied ? emptied : ''}
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
      returning 1`,
    [
      tx.tenantId,
      typeId,
      recordId,
      input.consent,
      ...(denied ? [JSON.stringify(UTM_WITHOUT_CONSENT)] : []),
    ],
  );
  await sendConsentChanged(tx, typeId, recordId);
  return rows.length;
}
