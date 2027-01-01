// What a visit of a website led to (track TWS1, docs/design/part-45.md 4; autobuild/SPEC.md "Where
// the track starts"): the one way to write `tenant.site_outcomes`. Everything runs in the caller's
// change, whose audit row and events are the caller's; the events of an outcome hold its id alone,
// and an error names the field, never its value: a stranger caused the row, and neither can be
// erased later.
import { type TenantWriteTx, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { cutLanding, type VisitorTrace, visitorNow } from './visitor.ts';

export interface SiteOutcome {
  siteId: string;
  versionId: string;
  pageKey: string;
  sectionId: string;
  via: 'form' | 'booking' | 'shop' | 'chat';
  /** The id of the entry, booking, order or chat. */
  sourceId: string;
  kind: 'lead' | 'booking' | 'sale';
  at: string;
  /** Null for a sale: `recordId` is then the id of the order. */
  typeId: string | null;
  recordId: string;
  visitorId: string | null;
  amount: { minor: number; currency: string } | null;
  landingUrl: string | null;
  consent: 'granted' | 'denied' | 'unknown';
}

/** What `changeSiteOutcome` can change; what is not named stays. */
export interface SiteOutcomeChange {
  lead?: { typeId: string; recordId: string };
  takenBack?: boolean;
  /** In the currency the outcome has. */
  amountMinor?: number;
  visitorId?: null;
  landingUrl?: null;
  consent?: 'denied';
  customer?: { at: string; minor: number | null; currency: string | null } | null;
}

/**
 * A call that makes no sense: `no_outcome` (this tenant has none of that id), `no_currency` (an
 * amount for an outcome without a currency), `invalid` (a value of a wrong form).
 */
export class SiteOutcomeError extends Error {
  readonly code: 'no_outcome' | 'no_currency' | 'invalid';
  constructor(code: 'no_outcome' | 'no_currency' | 'invalid', message: string) {
    super(message);
    this.name = 'SiteOutcomeError';
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURRENCY = /^[A-Z]{3}$/;
const VIAS: readonly unknown[] = ['form', 'booking', 'shop', 'chat'];
const KINDS: readonly unknown[] = ['lead', 'booking', 'sale'];
const CONSENTS: readonly unknown[] = ['granted', 'denied', 'unknown'];

/** Refuses with the field's name only. */
function must(holds: boolean, field: string): asserts holds {
  if (!holds) throw new SiteOutcomeError('invalid', `site outcome: ${field} is not valid`);
}

function uuid(value: unknown, field: string): string {
  must(typeof value === 'string' && UUID.test(value), field);
  return value.toLowerCase();
}

function time(value: unknown, field: string): string {
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  must(!Number.isNaN(ms), field);
  return new Date(ms).toISOString();
}

function minor(value: unknown, field: string): number {
  must(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0, field);
  return value;
}

function currency(value: unknown, field: string): string {
  must(typeof value === 'string' && CURRENCY.test(value), field);
  return value;
}

/** The key of a page or a section, as long as the table takes. */
function key(value: unknown, field: string): string {
  must(typeof value === 'string' && value !== '' && value.length <= 100, field);
  return value;
}

const INSERT = `insert into tenant.site_outcomes
    (tenant_id, id, site_id, version_id, page_key, section_id, via, source_id, kind, at,
     type_id, record_id, lead_type_id, lead_record_id, amount_minor, currency,
     visitor_id, landing, consent)
  values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8::uuid, $9, $10::timestamptz,
     $11::uuid, $12::uuid, $13::uuid, $14::uuid, $15::bigint, $16, $17::uuid, $18, $19)
  on conflict (tenant_id, via, source_id) do nothing
  returning id::text as id`;
const BY_SOURCE = `select id::text as id from tenant.site_outcomes
  where tenant_id = $1::uuid and via = $2 and source_id = $3::uuid`;

/**
 * Records what a visit led to, in the caller's change: one row for each (`via`, `sourceId`), with
 * what `visitorNow` lets stand of visitor, landing and consent. The same source again (also at the
 * same moment) gives the first row's id with `repeated: true`; nothing is written over and no event
 * is added. Events: `site.outcome.recorded { id }`, and for a lead, whose lead is the record
 * itself, `site.outcome.lead { id }`.
 */
export async function recordSiteOutcome(
  tx: TenantWriteTx,
  o: SiteOutcome,
): Promise<{ id: string; repeated: boolean }> {
  const siteId = uuid(o.siteId, 'siteId');
  const versionId = uuid(o.versionId, 'versionId');
  const sourceId = uuid(o.sourceId, 'sourceId');
  const recordId = uuid(o.recordId, 'recordId');
  const pageKey = key(o.pageKey, 'pageKey');
  const sectionId = key(o.sectionId, 'sectionId');
  must(VIAS.includes(o.via), 'via');
  must(KINDS.includes(o.kind), 'kind');
  must(CONSENTS.includes(o.consent), 'consent');
  // An order is no record; everything else is one.
  must((o.typeId === null) === (o.kind === 'sale'), 'typeId');
  const typeId = o.typeId === null ? null : uuid(o.typeId, 'typeId');
  const at = time(o.at, 'at');
  const amount = o.amount && {
    minor: minor(o.amount.minor, 'amount.minor'),
    currency: currency(o.amount.currency, 'amount.currency'),
  };
  const trace: VisitorTrace = await visitorNow(tx, siteId, {
    visitorId: o.visitorId === null ? null : uuid(o.visitorId, 'visitorId'),
    landingUrl: o.landingUrl,
    consent: o.consent,
  });
  const lead = o.kind === 'lead';
  const [made] = await tx.query<{ id: string }>(INSERT, [
    tx.tenantId,
    newId(),
    siteId,
    versionId,
    pageKey,
    sectionId,
    o.via,
    sourceId,
    o.kind,
    at,
    typeId,
    recordId,
    lead ? typeId : null,
    lead ? recordId : null,
    amount ? String(amount.minor) : null,
    amount?.currency ?? null,
    trace.visitorId,
    trace.landingUrl,
    trace.consent,
  ]);
  if (!made) {
    // The insert waited for the other change to end, so its row is seen by this statement.
    const [first] = await tx.query<{ id: string }>(BY_SOURCE, [tx.tenantId, o.via, sourceId]);
    if (!first) throw new Error('site outcome: the first row of this source is gone');
    return { id: first.id, repeated: true };
  }
  const payload = { id: made.id };
  await writeEvent(tx, { topic: 'site.outcome.recorded', payload });
  if (lead) await writeEvent(tx, { topic: 'site.outcome.lead', payload });
  return { id: made.id, repeated: false };
}

/** The columns `changeSiteOutcome` may change, as text or null. */
type Changeable = {
  lead_type_id: string | null;
  lead_record_id: string | null;
  state: string;
  amount_minor: string | null;
  visitor_id: string | null;
  landing: string | null;
  consent: string;
  customer_at: string | null;
  customer_minor: string | null;
  customer_currency: string | null;
};
const LOCKED = `select currency, lead_type_id::text as lead_type_id,
    lead_record_id::text as lead_record_id, state, amount_minor::text as amount_minor,
    visitor_id::text as visitor_id, landing, consent, customer_at,
    customer_minor::text as customer_minor, customer_currency
  from tenant.site_outcomes where tenant_id = $1::uuid and id = $2::uuid for update`;
const CHANGE = `update tenant.site_outcomes
  set lead_type_id = $3::uuid, lead_record_id = $4::uuid, state = $5, amount_minor = $6::bigint,
    visitor_id = $7::uuid, landing = $8, consent = $9, customer_at = $10::timestamptz,
    customer_minor = $11::bigint, customer_currency = $12
  where tenant_id = $1::uuid and id = $2::uuid`;

/** What the change asks for, checked, as columns; what is not named is not there. */
function askedColumns(change: SiteOutcomeChange): Partial<Changeable> {
  const { lead, takenBack, amountMinor, visitorId, landingUrl, consent, customer } = change;
  const asked: Partial<Changeable> = {};
  if (lead !== undefined) {
    asked.lead_type_id = uuid(lead?.typeId, 'lead.typeId');
    asked.lead_record_id = uuid(lead?.recordId, 'lead.recordId');
  }
  if (takenBack !== undefined) {
    must(typeof takenBack === 'boolean', 'takenBack');
    asked.state = takenBack ? 'taken_back' : 'counted';
  }
  if (amountMinor !== undefined) asked.amount_minor = String(minor(amountMinor, 'amountMinor'));
  if (visitorId !== undefined) {
    must(visitorId === null, 'visitorId');
    asked.visitor_id = null;
  }
  if (landingUrl !== undefined) {
    must(landingUrl === null, 'landingUrl');
    asked.landing = null;
  }
  if (consent !== undefined) {
    must(consent === 'denied', 'consent');
    asked.consent = 'denied';
  }
  if (customer === null) {
    asked.customer_at = null;
    asked.customer_minor = null;
    asked.customer_currency = null;
  } else if (customer !== undefined) {
    must((customer.minor === null) === (customer.currency === null), 'customer.currency');
    asked.customer_at = time(customer.at, 'customer.at');
    asked.customer_minor =
      customer.minor === null ? null : String(minor(customer.minor, 'customer.minor'));
    asked.customer_currency =
      customer.currency === null ? null : currency(customer.currency, 'customer.currency');
  }
  return asked;
}

/**
 * Changes only what is named, under a lock on the row, in the caller's change. Events:
 * `site.outcome.lead { id }` when a lead is set where there was none, and
 * `site.outcome.changed { id }`; a change that alters nothing writes nothing.
 */
export async function changeSiteOutcome(
  tx: TenantWriteTx,
  id: string,
  change: SiteOutcomeChange,
): Promise<void> {
  const outcomeId = uuid(id, 'id');
  const asked = askedColumns(change);
  const [row] = await tx.query<
    Omit<Changeable, 'customer_at'> & { customer_at: Date | string | null; currency: string | null }
  >(LOCKED, [tx.tenantId, outcomeId]);
  if (!row) throw new SiteOutcomeError('no_outcome', 'site outcome: there is none of this id');
  if (asked.amount_minor !== undefined && row.currency === null) {
    throw new SiteOutcomeError('no_currency', 'site outcome: an amount without a currency');
  }
  const { currency: _kept, ...columns } = row;
  const was: Changeable = {
    ...columns,
    customer_at: row.customer_at === null ? null : new Date(row.customer_at).toISOString(),
  };
  const next: Changeable = { ...was, ...asked };
  if (JSON.stringify(next) === JSON.stringify(was)) return;
  await tx.query(CHANGE, [
    tx.tenantId,
    outcomeId,
    next.lead_type_id,
    next.lead_record_id,
    next.state,
    next.amount_minor,
    next.visitor_id,
    next.landing,
    next.consent,
    next.customer_at,
    next.customer_minor,
    next.customer_currency,
  ]);
  const payload = { id: outcomeId };
  if (was.lead_record_id === null && next.lead_record_id !== null) {
    await writeEvent(tx, { topic: 'site.outcome.lead', payload });
  }
  await writeEvent(tx, { topic: 'site.outcome.changed', payload });
}

/**
 * The leads of a visitor's outcomes at one site, each once. The rows are locked in the order of their
 * ids, so that no lead is set between this and `clearOutcomeVisitor` in the same change.
 */
export async function outcomeLeadsOf(
  tx: TenantWriteTx,
  who: { siteId: string; visitorId: string },
): Promise<{ typeId: string; recordId: string }[]> {
  const rows = await tx.query<{ typeId: string | null; recordId: string | null }>(
    `select lead_type_id::text as "typeId", lead_record_id::text as "recordId"
       from tenant.site_outcomes
      where tenant_id = $1::uuid and site_id = $2::uuid and visitor_id = $3::uuid
      order by id for update`,
    [tx.tenantId, uuid(who.siteId, 'siteId'), uuid(who.visitorId, 'visitorId')],
  );
  const leads = new Map<string, { typeId: string; recordId: string }>();
  for (const { typeId, recordId } of rows) {
    if (typeId && recordId) leads.set(`${typeId}/${recordId}`, { typeId, recordId });
  }
  return [...leads.values()];
}

/**
 * The outcomes' line of `onConsentBack`: every outcome of this visitor of this site is `denied`,
 * its landing address cut; with `all` landing and visitor are emptied. The rows are locked in the
 * order of their ids, as `lockOfRecord` does.
 */
export async function clearOutcomeVisitor(
  tx: TenantWriteTx,
  who: { siteId: string; visitorId: string; all: boolean },
): Promise<void> {
  const of = [tx.tenantId, uuid(who.siteId, 'siteId'), uuid(who.visitorId, 'visitorId')];
  const mine = 'o.tenant_id = $1::uuid and o.site_id = $2::uuid and o.visitor_id = $3::uuid';
  const rows = await tx.query<{ id: string; landing: string | null }>(
    `select o.id::text as id, o.landing from tenant.site_outcomes o
      where ${mine} order by o.id for update`,
    of,
  );
  if (rows.length === 0) return;
  if (who.all) {
    await tx.query(
      `update tenant.site_outcomes o set consent = 'denied', landing = null, visitor_id = null
        where ${mine}`,
      of,
    );
    return;
  }
  const cut = rows.map(({ id, landing }) => ({ id, landing: cutLanding(landing) }));
  await tx.query(
    `update tenant.site_outcomes o set consent = 'denied', landing = c.landing
       from jsonb_to_recordset($4::jsonb) as c(id uuid, landing text)
      where ${mine} and o.id = c.id`,
    [...of, JSON.stringify(cut)],
  );
}

/** The outcomes whose record or whose lead is `$2`, `$3`, and both pairs without that record. */
const OF_RECORD = `tenant_id = $1::uuid and ((type_id = $2::uuid and record_id = $3::uuid)
  or (lead_type_id = $2::uuid and lead_record_id = $3::uuid))`;
const without = (type: string, record: string): string =>
  `${type} = case when ${type} = $2::uuid and ${record} = $3::uuid then null else ${type} end,
   ${record} = case when ${type} = $2::uuid and ${record} = $3::uuid then null else ${record} end`;
const FORGET = `${without('type_id', 'record_id')}, ${without('lead_type_id', 'lead_record_id')}`;

/**
 * Locks the outcomes that name the record, in the order of their ids. An update locks its rows in
 * the order it meets them: a withdrawal, an erasure and a deleted record that touch the same
 * outcomes at the same moment would each hold a row the other waits for, and one of them would fail.
 */
const lockOfRecord = (tx: TenantWriteTx, params: readonly unknown[]) =>
  tx.query(`select 1 from tenant.site_outcomes where ${OF_RECORD} order by id for update`, params);

/** The visitors of the outcomes that name the record, as their own or as their lead. Locks nothing. */
export async function visitorsOfRecord(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `select distinct visitor_id::text as id from tenant.site_outcomes
      where ${OF_RECORD} and visitor_id is not null`,
    [tx.tenantId, uuid(typeId, 'typeId'), uuid(recordId, 'recordId')],
  );
  return rows.map((row) => row.id);
}

/**
 * Locks the outcomes of the record and every other one of these visitors, in the order of their ids.
 * The caller holds the visitors.
 */
export async function lockOutcomesOf(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
  visitorIds: readonly string[],
): Promise<void> {
  await tx.query(
    `select 1 from tenant.site_outcomes
      where (${OF_RECORD}) or (tenant_id = $1::uuid and visitor_id = any($4::uuid[]))
      order by id for update`,
    [tx.tenantId, uuid(typeId, 'typeId'), uuid(recordId, 'recordId'), visitorIds],
  );
}

/**
 * The outcomes' line of `eraseSitePerson`: where the record or the lead is this person, that pair,
 * the visitor and the landing address are emptied and the consent is `denied`. A booking or an
 * order the lead made keeps its own pair: it is another record. Kind, time and sums stay.
 */
export async function eraseOutcomePerson(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
): Promise<void> {
  const params = [tx.tenantId, uuid(typeId, 'typeId'), uuid(recordId, 'recordId')];
  await lockOfRecord(tx, params);
  await tx.query(
    `update tenant.site_outcomes
        set ${FORGET}, visitor_id = null, landing = null, consent = 'denied'
      where ${OF_RECORD}`,
    params,
  );
}

/** Whether an outcome of the tenant names the record, as its own or as its lead. */
export async function hasOutcomeOf(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  typeId: string,
  recordId: string,
): Promise<boolean> {
  const rows = await tx.query(`select 1 from tenant.site_outcomes where ${OF_RECORD} limit 1`, [
    tx.tenantId,
    typeId,
    recordId,
  ]);
  return rows.length > 0;
}

/** Takes a deleted record out of the outcomes; how many named it. Everything else stays. */
export async function forgetOutcomeRecord(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
): Promise<number> {
  const params = [tx.tenantId, uuid(typeId, 'typeId'), uuid(recordId, 'recordId')];
  await lockOfRecord(tx, params);
  const rows = await tx.query(
    `update tenant.site_outcomes set ${FORGET} where ${OF_RECORD} returning id`,
    params,
  );
  return rows.length;
}
