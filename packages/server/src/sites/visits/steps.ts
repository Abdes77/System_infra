// What became of somebody after the website: signed up, used it first, paid, renewed, ended (track
// TWS3, step TWS3S10; autobuild/SPEC.md Q45.315). `recordSiteStep` is the one way to write
// `tenant.site_steps`.
//
// The rows lie in the company whose website it was: the owner's own, tenant one, beside the visit the
// person came from. Never in the company that signed up, which is a stranger's and is only named, by
// `subjectId`. Nobody calls it yet. TWS15B is to: a job in tenant one for each signup, and one for the
// platform's events of first use, payment, renewal and cancelling, never inside the signup or the
// payment itself. TWS13 shows them.
//
// An error names the field, never its value; the event holds the id alone.
import { type TenantWriteTx, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { type ClearVisitor, visitorNow } from '../visitor.ts';
import { markVisit } from './outcome.ts';

export type SiteStepKind = 'signup' | 'first_use' | 'payment' | 'renewal' | 'cancelled';

export interface SiteStep {
  kind: SiteStepKind;
  /** What happened, by its own id: once for each kind. */
  sourceId: string;
  /** Who signed up: an id the caller keeps, and gives again with every later step. */
  subjectId: string;
  at: string;
  /** For a payment and a renewal only. */
  amount: { minor: number; currency: string } | null;
  /** For a signup only: the website of this company it came by; null or nothing for none. */
  siteId?: string | null;
  /** For a signup only: who signed up, as that website knows the person. */
  visitorId?: string | null;
}

export type SiteStepResult =
  | { state: 'recorded' | 'repeated'; id: string }
  | { state: 'signup_missing'; id: null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURRENCY = /^[A-Z]{3}$/;
const KINDS: readonly unknown[] = ['signup', 'first_use', 'payment', 'renewal', 'cancelled'];
const WITH_AMOUNT: readonly unknown[] = ['payment', 'renewal'];

/** Refuses with the field's name only. */
function must(holds: boolean, field: string, why = 'is not valid'): asserts holds {
  if (!holds) throw new TypeError(`site step: ${field} ${why}`);
}

function uuid(value: unknown, field: string): string {
  must(typeof value === 'string' && UUID.test(value), field);
  return value.toLowerCase();
}

function time(value: unknown): string {
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  must(!Number.isNaN(ms), 'at');
  const text = new Date(ms).toISOString();
  // A year of more than four digits is written with a sign, which PostgreSQL refuses by its value.
  must(/^\d/.test(text) && !text.startsWith('0000'), 'at');
  return text;
}

function amountOf(step: SiteStep): { minor: string; currency: string } | null {
  const { amount } = step;
  if (amount === null) return null;
  must(typeof amount === 'object', 'amount');
  must(WITH_AMOUNT.includes(step.kind), 'amount', 'is for a payment and a renewal only');
  const { minor, currency } = amount;
  must(Number.isSafeInteger(minor) && minor >= 0, 'amount.minor');
  must(typeof currency === 'string' && CURRENCY.test(currency), 'amount.currency');
  return { minor: String(minor), currency };
}

/** Where somebody came from, as it is known now; all null for somebody who came by no website. */
type Origin = {
  site_id: string | null;
  visitor_id: string | null;
  visit_id: string | null;
  version_id: string | null;
};
const NOWHERE: Origin = { site_id: null, visitor_id: null, visit_id: null, version_id: null };

// One signup of a subject at a time: the table has no key that would keep a second one out.
const LOCK_SUBJECT = `select pg_advisory_xact_lock(
  hashtextextended('sites.steps:' || $1::text || ':' || $2::text, 0))`;
const SIGNUP = `select id::text as id, site_id::text as site_id, visitor_id::text as visitor_id,
    visit_id::text as visit_id, version_id::text as version_id
  from tenant.site_steps
 where tenant_id = $1::uuid and subject_id = $2::uuid and kind = 'signup'`;
const VISIT = `select id::text as visit_id, version_id::text as version_id from tenant.site_visits
 where tenant_id = $1::uuid and site_id = $2::uuid and visitor_id = $3::uuid
   and started_at <= $4::timestamptz
 order by started_at desc, id desc limit 1`;
const INSERT = `insert into tenant.site_steps
    (tenant_id, id, kind, source_id, subject_id, site_id, visitor_id, visit_id, version_id, at,
     amount_minor, currency)
  values ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8::uuid, $9::uuid,
     $10::timestamptz, $11::bigint, $12)
  on conflict (tenant_id, kind, source_id) do nothing
  returning id::text as id`;
const BY_SOURCE = `select id::text as id from tenant.site_steps
  where tenant_id = $1::uuid and kind = $2 and source_id = $3::uuid`;

/** The visitor, locked until the change ends; null when he or she is gone or of another site. */
async function stillThere(
  tx: TenantWriteTx,
  siteId: string,
  visitorId: string,
): Promise<string | null> {
  const trace = { visitorId, landingUrl: null, consent: 'unknown' } as const;
  return (await visitorNow(tx, siteId, trace)).visitorId;
}

/** Where a signup came from: the site it names, and there the visitor's newest visit until then. */
async function originOf(
  tx: TenantWriteTx,
  siteId: string | null,
  visitorId: string | null,
  at: string,
): Promise<Origin> {
  // A visitor is one of a site: without the site nobody can say whose it is.
  if (siteId === null) return NOWHERE;
  const [site] = await tx.query(
    'select 1 from tenant.sites where tenant_id = $1::uuid and id = $2::uuid',
    [tx.tenantId, siteId],
  );
  must(site !== undefined, 'siteId', 'is no website of this tenant');
  const visitor = visitorId === null ? null : await stillThere(tx, siteId, visitorId);
  const [visit] =
    visitor === null
      ? []
      : await tx.query<{ visit_id: string; version_id: string }>(VISIT, [
          tx.tenantId,
          siteId,
          visitor,
          at,
        ]);
  return { ...NOWHERE, site_id: siteId, visitor_id: visitor, ...visit };
}

/** What the subject's signup says of its origin, as it holds now; null without a signup. */
async function originOfSignup(tx: TenantWriteTx, subjectId: string): Promise<Origin | null> {
  const signup = async () => {
    const [row] = await tx.query<Origin & { id: string }>(SIGNUP, [tx.tenantId, subjectId]);
    return row;
  };
  // Read first without a lock, for the visitor is locked before any step; then read again.
  const before = await signup();
  if (!before) return null;
  const visitor =
    before.site_id === null || before.visitor_id === null
      ? null
      : await stillThere(tx, before.site_id, before.visitor_id);
  const now = await signup();
  if (!now) return null;
  return visitor !== null && now.visitor_id === visitor
    ? now
    : { ...now, visitor_id: null, visit_id: null };
}

/**
 * Records a step in the caller's change, whose audit row is the caller's: one row for each (`kind`,
 * `sourceId`) and one signup for each `subjectId`; the same again gives the first row's id with
 * `repeated`. Event: `site.step.recorded { id }`. A change records one step, for the visitor is
 * locked before anything else.
 *
 * **`signup_missing` means: try again later.** The signup of this subject is not recorded yet and
 * nothing was written. The steps are told of in any order, and a caller that ends there loses a
 * payment without anybody noticing: its job must fail or come again until the signup is there. So
 * every signup has to be recorded, also one that came by no website (`siteId` null).
 *
 * A visit is made of its page views within about a minute (`sites.visits`): a signup recorded sooner
 * finds the visit before it, or none, and its later steps copy that.
 *
 * A member of a wrong form is a `TypeError`, and so is a site that is not one of this company's.
 */
export async function recordSiteStep(tx: TenantWriteTx, step: SiteStep): Promise<SiteStepResult> {
  const { kind } = step;
  must(KINDS.includes(kind), 'kind');
  const sourceId = uuid(step.sourceId, 'sourceId');
  const subjectId = uuid(step.subjectId, 'subjectId');
  const at = time(step.at);
  const amount = amountOf(step);
  const given = (field: 'siteId' | 'visitorId'): string | null => {
    const value = step[field] ?? null;
    if (value === null) return null;
    must(kind === 'signup', field, 'is for a signup only');
    return uuid(value, field);
  };
  const [siteId, visitorId] = [given('siteId'), given('visitorId')];

  let origin: Origin | null;
  if (kind === 'signup') {
    origin = await originOf(tx, siteId, visitorId, at);
    await tx.query(LOCK_SUBJECT, [tx.tenantId, subjectId]);
    const [first] = await tx.query<{ id: string }>(SIGNUP, [tx.tenantId, subjectId]);
    if (first) return { state: 'repeated', id: first.id };
  } else {
    origin = await originOfSignup(tx, subjectId);
    if (origin === null) return { state: 'signup_missing', id: null };
  }

  const [made] = await tx.query<{ id: string }>(INSERT, [
    tx.tenantId,
    newId(),
    kind,
    sourceId,
    subjectId,
    origin.site_id,
    origin.visitor_id,
    origin.visit_id,
    origin.version_id,
    at,
    amount?.minor ?? null,
    amount?.currency ?? null,
  ]);
  if (!made) {
    // The insert waited for the other change to end, so its row is seen by this statement.
    const [first] = await tx.query<{ id: string }>(BY_SOURCE, [tx.tenantId, kind, sourceId]);
    if (!first) throw new Error('site step: the first row of this source is gone');
    return { state: 'repeated', id: first.id };
  }
  await writeEvent(tx, { topic: 'site.step.recorded', payload: { id: made.id } });
  if (origin.visit_id !== null) await markVisit(tx, origin.visit_id, { at, kind });
  return { state: 'recorded', id: made.id };
}

/**
 * The steps' line of `onConsentBack`: visitor and visit are emptied when everything was taken back;
 * advertising alone leaves nothing here to clear. Who signed up, what, when and how much stay, with
 * site and version: they are the company's own business and name no visitor.
 */
export const clearStepVisitor: ClearVisitor = async (tx, { siteId, visitorId, all }) => {
  if (!all) return;
  await tx.query(
    `update tenant.site_steps set visitor_id = null, visit_id = null
      where tenant_id = $1::uuid and site_id = $2::uuid and visitor_id = $3::uuid`,
    [tx.tenantId, siteId, visitorId],
  );
};
