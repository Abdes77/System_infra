// Where each read of leads is, and the storing of one page (Q41.1615, Q41.1621, Q41.1623). A read
// can take many runs and each run can be killed or doubled, so whatever a run writes holds only
// while the row of `ads_lead_reads` still has the lease and the cursor that run works with;
// otherwise nothing is written and the answer is `stale`.
//
// `storePage` decides nothing about whose lead it is: it stores what its caller accepted, and only
// the caller has looked at the route, the proof and the form.
import { randomInt } from 'node:crypto';
import {
  type Actor,
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import type { Skipped } from './narrow.ts';
import { type LeadField, type LeadReceiptState, sealLead, storableCode } from './receipts.ts';
import { leadRule, submissionKey } from './rules.ts';
import { instant, iso, isoColumn } from './time.ts';

/** One row of `ads_lead_reads`. */
export interface LeadReadKey {
  platform: string;
  /** The platform's id of the Page, or of the account. */
  scopeId: string;
  /** The platform's id of the form; '' where one read covers the scope. */
  formId: string;
}

/** The row as it is; times are ISO text in UTC. A read is under way while `askedAt` is not null. */
export interface LeadReadRow extends LeadReadKey {
  from: string | null;
  /** The end asked for; null: to `askedAt`. */
  to: string | null;
  /** The instant the read began. */
  askedAt: string | null;
  cursor: string | null;
  /** The hold the read began with. */
  holdSince: string | null;
  /** Until when a run has the read, to the microsecond: the text is that run's token. */
  lease: string | null;
  waitUntil: string | null;
  /** Where the next read begins: the instant the read before began, or its `heldBackAt`. */
  lastCompleteAt: string | null;
  lastFullAt: string | null;
  deepAt: string | null;
  heldBackAt: string | null;
  /** The places that could not be read (`narrow.ts`). */
  skipped: Skipped[];
  /** The state of going round a bad lead; null: none. */
  narrow: JsonObject | null;
  failures: number;
  lastError: string | null;
}

/** A read this run has taken. Every step that moves the row answers the read to go on with. */
export interface LeadRead extends LeadReadRow {
  from: string;
  askedAt: string;
  lease: string;
  /** It covers what the daily read does. */
  deep: boolean;
}

/** The row no longer has this run's lease and cursor: nothing was written. */
export interface Stale {
  stale: true;
}
export type Kept = { stale: false; read: LeadRead };

const LEASE = `interval '60 seconds'`;
const KEY = 'tenant_id = $1::uuid and platform = $2 and scope_id = $3 and form_id = $4';
const COLUMNS = `platform, scope_id as "scopeId", form_id as "formId", ${isoColumn('from_at')} as "from",
  ${isoColumn('to_at')} as "to", ${isoColumn('asked_at')} as "askedAt", cursor,
  ${isoColumn('hold_since')} as "holdSince", ${isoColumn('lease_until', 'US')} as "lease",
  ${isoColumn('wait_until')} as "waitUntil", ${isoColumn('last_complete_at')} as "lastCompleteAt",
  ${isoColumn('last_full_at')} as "lastFullAt", ${isoColumn('deep_at')} as "deepAt",
  ${isoColumn('held_back_at')} as "heldBackAt", skipped, narrow, failures, last_error as "lastError"`;

type Fields<T> = T & Record<string, unknown>;
const keyParams = (tenantId: string, k: LeadReadKey) => [tenantId, k.platform, k.scopeId, k.formId];

/**
 * The lease that `$now` gives, less than a millisecond short of 60 seconds. Each is later than the
 * one it follows. Where none is left (`rereadFromHold`), two runs that begin in one millisecond are
 * told apart by the microseconds `$salt`, alike once in 1,000, and by where they read from.
 */
const leaseFrom = (now: string, salt: string): string =>
  `greatest(${now}::timestamptz + ${LEASE} - ${salt}::int * interval '1 microsecond',
    lease_until + interval '1 microsecond')`;
const salt = (): number => randomInt(1_000);

/** Thrown inside a change that must write nothing at all, its audit row included. */
class NothingToWrite extends Error {}

/** The change's result, or `otherwise` when it found that there is nothing to write. */
async function orElse<T, E>(change: Promise<T>, otherwise: E): Promise<T | E> {
  try {
    return await change;
  } catch (e) {
    if (e instanceof NothingToWrite) return otherwise;
    throw e;
  }
}

/** The part every change here has in common: ids, codes and counts, never a value of a lead. */
const changeOf = (actor: Actor, key: LeadReadKey, step: 'taken' | 'renewed' | 'page') => ({
  actor,
  action: `advertising.leads_read.${step}`,
  object: { kind: 'ads_lead_read', id: `${key.platform}/${key.scopeId}/${key.formId}` },
  // A read belongs to a job of the tenant, not to a person: there is no right to ask for.
  authorize: async () => {},
  validate: async () => {},
});
const eventOf = (key: LeadReadKey, step: string, more: JsonObject = {}) => ({
  topic: `advertising.leads_read.${step}`,
  payload: { platform: key.platform, scopeId: key.scopeId, formId: key.formId, ...more },
});

/** The row of a read, for whoever works out what to ask next; null: it was never taken. */
export async function findRead(
  tx: TenantReadTx | TenantWriteTx,
  key: LeadReadKey,
): Promise<LeadReadRow | null> {
  const [row] = await tx.query<Fields<LeadReadRow>>(
    `select ${COLUMNS} from tenant.ads_lead_reads where ${KEY}`,
    keyParams(tx.tenantId, key),
  );
  return row ?? null;
}

/**
 * One statement on the row, only while it has the lease and the cursor of `read` and is still the
 * same read; null when it is not. `set` counts its own parameters from $9. The lease goes as text:
 * the driver cuts a time parameter to milliseconds.
 */
async function moveRow(
  tx: TenantWriteTx,
  read: LeadRead,
  set: string,
  params: readonly unknown[] = [],
): Promise<LeadReadRow | null> {
  const [row] = await tx.query<Fields<LeadReadRow>>(
    `update tenant.ads_lead_reads set ${set}, updated_at = now()
      where ${KEY} and lease_until = $5::text::timestamptz and cursor is not distinct from $6
        and asked_at = $7::timestamptz and from_at = $8::timestamptz
      returning ${COLUMNS}`,
    [...keyParams(tx.tenantId, read), read.lease, read.cursor, read.askedAt, read.from, ...params],
  );
  return row ?? null;
}

/** The code of an answer for `last_error`: one the column cannot hold must not cost the note. */
const codeOf = (code: string): string => storableCode(code) ?? 'other';

const kept = (row: LeadReadRow | null, deep: boolean): Kept | Stale =>
  row ? { stale: false, read: { ...row, deep } as LeadRead } : { stale: true };

export interface TakeReadInput extends LeadReadKey {
  /** Where a new read begins, worked out from `lastCompleteAt`. */
  from: string;
  /** Its end; null: to now. */
  to: string | null;
  /** The daily read that reaches further back. */
  deep: boolean;
  /** Since when the tenant holds the scope. */
  holdSince: string | null;
  /** `lastCompleteAt` of the row that `from` was worked out from; null also when it had no row. */
  lastCompleteAt: string | null;
  now: string;
}

const sameInstant = (a: string | null, b: string | null): boolean =>
  a === null || b === null ? a === b : Date.parse(a) === Date.parse(b);

/**
 * Takes the read for 60 seconds: goes on where a stopped one was, with everything it began with,
 * or begins a new one. Null: another run has it, or `lastCompleteAt` is not the row's any more. In
 * the second case `from` is too late, or too early, and the caller works it out again: a form that
 * was made readable in between (`rereadFromHold`) would else never be read from its hold.
 * `waitUntil` is not looked at: when to read is the caller's.
 *
 * Which forms are readable is looked up after this, never before: while no read is complete
 * `lastCompleteAt` is null before and after `rereadFromHold`, so an older list of forms would leave
 * the leads of the new form at the platform and nothing would notice. Looked up later, the list is
 * new, or `rereadFromHold` comes after it and the read is stale.
 */
export async function takeRead(
  db: TenantDb,
  actor: Actor,
  input: TakeReadInput,
): Promise<LeadRead | null> {
  const change = commitChange<LeadRead>(db, {
    ...changeOf(actor, input, 'taken'),
    apply: async (tx) => {
      const key = keyParams(tx.tenantId, input);
      await tx.query(
        `insert into tenant.ads_lead_reads (tenant_id, platform, scope_id, form_id)
         values ($1::uuid, $2, $3, $4) on conflict do nothing`,
        key,
      );
      const [row] = await tx.query<Fields<LeadReadRow & { free: boolean }>>(
        `select ${COLUMNS}, (lease_until is null or lease_until <= $5::timestamptz) as free
           from tenant.ads_lead_reads where ${KEY} for update`,
        [...key, input.now],
      );
      if (!row?.free) throw new NothingToWrite();
      const goesOn = row.askedAt !== null && row.from !== null;
      if (!goesOn && !sameInstant(row.lastCompleteAt, input.lastCompleteAt)) {
        throw new NothingToWrite();
      }
      // `narrow` belongs to the ranges of one read: a new one finds a bad lead again by itself.
      const begin = goesOn
        ? ''
        : `, from_at = $7::timestamptz, to_at = $8::timestamptz, asked_at = $5::timestamptz,
             hold_since = $9::timestamptz, cursor = null, held_back_at = null, narrow = null`;
      const [taken] = await tx.query<Fields<LeadReadRow>>(
        `update tenant.ads_lead_reads
            set lease_until = ${leaseFrom('$5', '$6')}, wait_until = null, updated_at = now()${begin}
          where ${KEY} returning ${COLUMNS}`,
        [...key, input.now, salt(), ...(goesOn ? [] : [input.from, input.to, input.holdSince])],
      );
      // The row does not say whether a stopped read was the daily one. It counts as such only when
      // it covers the daily read that is due now: it begins no later and ends no earlier (a skipped
      // place that is tried again begins early and ends at once). Else that one comes next.
      const covers =
        Date.parse(String(row.from)) <= Date.parse(input.from) &&
        (row.to === null || (input.to !== null && Date.parse(row.to) >= Date.parse(input.to)));
      const deep = input.deep && (!goesOn || covers);
      return { ...taken, deep } as LeadRead;
    },
    audit: (read) => ({ deep: read.deep }),
    events: () => [eventOf(input, 'taken')],
  });
  return orElse(change, null);
}

/** Another 60 seconds from `now`. `storePage` renews the lease too. */
export async function renewLease(
  db: TenantDb,
  actor: Actor,
  read: LeadRead,
  now: string,
): Promise<Kept | Stale> {
  const change = commitChange<Kept>(db, {
    ...changeOf(actor, read, 'renewed'),
    apply: async (tx) => {
      const set = `lease_until = ${leaseFrom('$9', '$10')}`;
      const renewed = kept(await moveRow(tx, read, set, [now, salt()]), read.deep);
      if (renewed.stale) throw new NothingToWrite();
      return renewed;
    },
    audit: () => ({}),
    events: () => [eventOf(read, 'renewed')],
  });
  return orElse<Kept, Stale>(change, { stale: true });
}

/**
 * The end of a read whose last page is stored (`cursor` null). The next one begins at the instant
 * this one began, or at the earliest lead it held back: never at the time of the newest lead, which
 * a platform can list late. A read with an end of its own proves nothing past that end, and nothing
 * at all when it began after the place up to which all is read (the hold, while that is null): a
 * skipped place that is tried again must not jump over an older lead that was held back, nor over
 * the time since the hold after `rereadFromHold`.
 */
export async function endRead(tx: TenantWriteTx, read: LeadRead): Promise<{ stale: boolean }> {
  if (read.cursor !== null) throw new TypeError('endRead: the read has pages left');
  const row = await moveRow(
    tx,
    read,
    `last_complete_at = case when to_at is null then least(held_back_at, asked_at)
       when from_at <= coalesce(last_complete_at, hold_since)
         then least(held_back_at, greatest(last_complete_at, least(asked_at, to_at)))
       else last_complete_at end,
     last_full_at = asked_at, deep_at = case when $9::boolean then asked_at else deep_at end,
     asked_at = null, lease_until = null, wait_until = null, failures = 0, last_error = null`,
    [read.deep],
  );
  return { stale: row === null };
}

/**
 * Keeps the state of going round a bad lead, or clears it (null), and the ranges skipped so far.
 * The cursor goes: it belongs to the range that was asked before.
 */
export async function saveNarrow(
  tx: TenantWriteTx,
  read: LeadRead,
  { narrow, skipped = null }: { narrow: JsonObject | null; skipped?: Skipped[] | null },
): Promise<Kept | Stale> {
  const set =
    'narrow = $9::jsonb, skipped = coalesce($10::jsonb, skipped), cursor = null, ' +
    `lease_until = lease_until + interval '1 microsecond'`;
  const texts = [narrow, skipped].map((v) => (v === null ? null : JSON.stringify(v)));
  return kept(await moveRow(tx, read, set, texts), read.deep);
}

/**
 * The read begins again with the same `from`, at `now`: an error at a platform that cannot go on at
 * a cursor, or a read older than 24 hours. What was held back stays noted.
 */
export async function restartRead(
  tx: TenantWriteTx,
  read: LeadRead,
  now: string,
): Promise<Kept | Stale> {
  const set = `cursor = null, asked_at = $9::timestamptz,
    lease_until = lease_until + interval '1 microsecond'`;
  return kept(await moveRow(tx, read, set, [now]), read.deep);
}

/**
 * The answer cannot be used (the scope is not ours any more, or has no proof now): the read is
 * over, and `last_complete_at` stays, so the next one covers the same time. `waitUntil`: not before.
 */
export async function dropAnswer(
  tx: TenantWriteTx,
  read: LeadRead,
  { waitUntil, code = null }: { waitUntil: string | null; code?: string | null },
): Promise<{ stale: boolean }> {
  const row = await moveRow(
    tx,
    read,
    `cursor = null, asked_at = null, lease_until = null, wait_until = $9::timestamptz,
     last_error = coalesce($10, last_error)`,
    [waitUntil, code === null ? null : codeOf(code)],
  );
  return { stale: row === null };
}

/**
 * This run stops, the read stays where it is. `counted` false for a request that was not sent.
 * `failures` goes back to 0 only at the end of a read: a read that fails on its second page each
 * time it begins again must wait longer each time.
 */
export async function noteFailure(
  tx: TenantWriteTx,
  read: LeadRead,
  { code, counted, waitUntil }: { code: string; counted: boolean; waitUntil: string | null },
): Promise<Stale | { stale: false; failures: number }> {
  const row = await moveRow(
    tx,
    read,
    `failures = failures + $9::int, last_error = $10, wait_until = $11::timestamptz,
     lease_until = null`,
    [counted ? 1 : 0, codeOf(code), waitUntil],
  );
  return row ? { stale: false, failures: row.failures } : { stale: true };
}

const FROM_HOLD =
  'last_complete_at = null, asked_at = null, cursor = null, lease_until = null, updated_at = now()';

/**
 * A form became readable: the next read that covers it begins at the hold. A read that is running
 * ends as `stale`, so it cannot write its own end over the new beginning. Call it in the
 * transaction that makes the form readable, after the form's row was written (`storePage` locks in
 * this order too). The row is made when it is missing: a first read that is just being taken waits
 * for this transaction, or this one for it.
 */
export async function rereadFromHold(tx: TenantWriteTx, form: LeadReadKey): Promise<void> {
  const rule = leadRule(form.platform);
  if (!rule) return;
  const covering = rule.readBy === 'account' ? '' : form.formId;
  await tx.query(
    `insert into tenant.ads_lead_reads (tenant_id, platform, scope_id, form_id)
     values ($1::uuid, $2, $3, $4)
     on conflict (tenant_id, platform, scope_id, form_id) do update set ${FROM_HOLD}`,
    keyParams(tx.tenantId, { ...form, formId: covering }),
  );
  if (covering === form.formId) return;
  // Around a bad lead an account is read form by form (Q41.1624), so the form can have its own row.
  await tx.query(
    `update tenant.ads_lead_reads set ${FROM_HOLD} where ${KEY}`,
    keyParams(tx.tenantId, form),
  );
}

// ---------- one page ----------

/** A lead as the platform's wire hands it over. */
export interface ReceivedLead {
  id: string;
  formId: string;
  at: string;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  fields: LeadField[];
  clickId: string | null;
  test: boolean;
}

export interface StorePageInput {
  read: LeadRead;
  /** Our id of the account that read it. */
  accountId: string;
  accepted: readonly ReceivedLead[];
  refused: readonly { lead: ReceivedLead; code: string }[];
  /** How many leads of a form (the platform's id) were left at the platform. */
  notTaken: readonly { formId: string; count: number }[];
  /** The earliest `at` of the leads held back on this page; null: none. */
  heldBackAt: string | null;
  nextCursor: string | null;
  now: string;
}

/** A receipt that is new: a lead that was there before is not among them. */
export interface StoredLead {
  receiptId: string;
  leadId: string;
  at: string;
  state: LeadReceiptState;
}
export type StoredPage = Kept & { stored: StoredLead[] };

/** The text when the database can hold it within `max` characters, else null. */
function storable(text: string | null, max: number): string | null {
  if (text === null || text.length > 2 * max || /[\p{Cc}\p{Cs}]/u.test(text)) return null;
  return text.length <= max || Array.from(text).length <= max ? text : null;
}

/** The row of one lead, sealed. What is only beside the lead is left out when it cannot be kept. */
function receiptRow(tenantId: string, input: StorePageInput, lead: ReceivedLead, code?: string) {
  const { platform, scopeId } = input.read;
  const id = newId();
  const leadId = storable(lead.id, 200);
  if (!leadId) throw new Error('lead_id_unreadable');
  const state: LeadReceiptState = code ? 'refused' : lead.test ? 'test' : 'new';
  return {
    id,
    platform,
    scope_id: scopeId,
    account_id: input.accountId,
    form_id: storable(lead.formId, 500) ?? '',
    external_lead_id: leadId,
    submission_key: submissionKey(platform, lead.at),
    platform_at: iso(instant(lead.at)),
    seen_at: input.now,
    external_ids: {
      campaignId: storable(lead.campaignId, 500),
      adGroupId: storable(lead.adGroupId, 500),
      adId: storable(lead.adId, 500),
    },
    click_id: storable(lead.clickId, 1_000),
    state,
    fields_box: state === 'new' ? sealLead(tenantId, id, lead.fields) : null,
    error_code: code ?? null,
  };
}

const INSERTED = `id, platform, scope_id, account_id, form_id, external_lead_id, submission_key,
  platform_at, seen_at, external_ids, click_id, state, fields_box, error_code`;
const INSERT_RECEIPTS = `insert into tenant.ads_lead_receipts (tenant_id, ${INSERTED}, updated_at)
  select $1::uuid, ${INSERTED}, seen_at
    from jsonb_to_recordset($2::jsonb) as r(id uuid, platform text, scope_id text, account_id uuid,
      form_id text, external_lead_id text, submission_key text, platform_at timestamptz,
      seen_at timestamptz, external_ids jsonb, click_id text, state text, fields_box jsonb,
      error_code text)
  on conflict (tenant_id, platform, scope_id, external_lead_id, submission_key) do nothing
  returning id`;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Stores one page in one transaction: a receipt and a job for each lead that is new, the counts of
 * the leads not taken, the earliest lead held back, and the cursor. Only while the row has the
 * lease and the cursor the page was asked with; else nothing at all and `stale`. Without a sealing
 * key it throws `SecretsUnavailableError` before anything is written.
 */
export async function storePage(
  db: TenantDb,
  actor: Actor,
  input: StorePageInput,
): Promise<StoredPage | Stale> {
  const { read } = input;
  const rows = [
    ...input.accepted.map((lead) => receiptRow(db.tenantId, input, lead)),
    ...input.refused.map(({ lead, code }) => receiptRow(db.tenantId, input, lead, code)),
  ];
  // Two transactions that write the same rows take them in the same order: forms, then the read,
  // then the receipts by their key. Else each could wait for the other.
  const forms = [...input.notTaken].sort((a, b) => byText(a.formId, b.formId));
  const ordered = [...rows].sort(
    (a, b) =>
      byText(a.external_lead_id, b.external_lead_id) || byText(a.submission_key, b.submission_key),
  );
  const change = commitChange<StoredPage>(db, {
    ...changeOf(actor, read, 'page'),
    apply: async (tx) => {
      for (const { formId, count } of forms) {
        await tx.query(
          `update tenant.ads_lead_forms
              set not_taken = least(not_taken::bigint + $5::bigint, 2147483647), updated_at = now()
            where tenant_id = $1::uuid and platform = $2 and scope_id = $3 and external_id = $4`,
          [tx.tenantId, read.platform, read.scopeId, formId, count],
        );
      }
      const row = await moveRow(
        tx,
        read,
        `cursor = $9, held_back_at = least(held_back_at, $10::timestamptz),
         lease_until = ${leaseFrom('$11', '$12')}`,
        [input.nextCursor, input.heldBackAt, input.now, salt()],
      );
      const moved = kept(row, read.deep);
      if (moved.stale) throw new NothingToWrite();
      const inserted = await tx.query<{ id: string }>(INSERT_RECEIPTS, [
        tx.tenantId,
        JSON.stringify(ordered),
      ]);
      const ids = new Set(inserted.map((r) => r.id));
      const stored = rows
        .filter((r) => ids.has(r.id))
        .map((r) => ({
          receiptId: r.id,
          leadId: r.external_lead_id,
          at: r.platform_at,
          state: r.state,
        }));
      return { ...moved, stored };
    },
    audit: ({ stored }) => countsOf(input, stored),
    events: ({ stored }) => [
      eventOf(read, 'page', countsOf(input, stored)),
      ...stored
        .filter((r) => r.state === 'new')
        .map(({ receiptId }) => jobEvent('advertising.lead', { receiptId })),
    ],
  });
  return orElse<StoredPage, Stale>(change, { stale: true });
}

/** What a page did, in numbers. */
function countsOf(input: StorePageInput, stored: readonly StoredLead[]): JsonObject {
  const count = (state: LeadReceiptState) => stored.filter((r) => r.state === state).length;
  return {
    new: count('new'),
    test: count('test'),
    refused: count('refused'),
    known: input.accepted.length + input.refused.length - stored.length,
    notTaken: input.notTaken.reduce((sum, f) => sum + f.count, 0),
  };
}
