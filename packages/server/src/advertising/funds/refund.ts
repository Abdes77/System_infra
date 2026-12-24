/**
 * What is left goes back to where it came from (track TADY, Q41.520, contract sections 11 and 17.6):
 * one credit note for each paid invoice, newest first.
 *
 * The ledger falls before Stripe is called, so money can never be spent and refunded. From then on a
 * row of `ads_refunds` says what has to be made, and `continueRefund` makes it, whoever calls and
 * however often: it looks at Stripe first and books only what Stripe says. What did not reach the
 * card is booked back by `syncInvoice` alone, and then waits for staff.
 *
 * A deletion pays back a few invoices at a time (`RefundSlice`), so that a call can end in between;
 * everybody else has all rows written at once.
 *
 * Lead finding books what it used before anything is planned, and again under the lock under which
 * the rows are written: money for letters already sent is never paid back.
 */
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { roundHalfAway } from '@erp/money';
import Stripe from 'stripe';
import { stripeClient } from '../../billing/stripe.ts';
import { fundsAlarm } from './alarm.ts';
import { DAY_MS } from './amounts.ts';
import {
  bookEntry,
  type FundingRow,
  ledgerOf,
  lockFunding,
  type Reader,
  readFunding,
  readMinor,
  saveFunding,
} from './book.ts';
import { changeFunds, type FundsDeps, inLanes, nowOf } from './deps.ts';
import { INVOICE_KIND, lineOf, mayPass } from './invoice.ts';
import { toMinor } from './ledger.ts';
import {
  findRefund,
  insertRefund,
  isReturned,
  type RefundCause,
  type RefundRow,
  type RefundVia,
  readRefundFacts,
  refundOf,
  refundsOf,
} from './refund-rows.ts';
import { hasFinderKey, hasShare, settleShare } from './share.ts';
import { type InvoiceFacts, readInvoiceFacts, syncInvoice } from './sync.ts';
import type { Parts } from './types.ts';

/** Lead finding settles within about a day of a stop: from here on staff are told that it did not. */
const SHARE_ALARM_DAYS = 2;
/** From here on it is taken for settled, as `spendOpen` waits no longer for spending either. */
const SHARE_WAIT_DAYS = 35;
/** A deletion does not try a refund again that Stripe refused so short a time ago. */
const REFUSED_MS = 60 * 60_000;
/** How often a refund is planned anew because the ledger changed while Stripe was asked. */
const ROUNDS = 5;

// ---- The plan ----

/** What a paid invoice still holds. */
export interface PaidRest extends Parts {
  chargeId: string;
  invoiceId: string;
  paidAt: string;
  /** The part of the rest that a credit note of ours took off the invoice although its card refund failed. */
  failed: Parts;
}

export interface PlannedRefund {
  chargeId: string;
  via: RefundVia;
  mediaMinor: number;
  feeMinor: number;
}

/** The part of an amount that goes with a part of the media; all of it with all of the media. */
function shareOf(minor: number, mediaMinor: number, wholeMedia: number): number {
  if (mediaMinor === wholeMedia) return minor;
  return toMinor(roundHalfAway(BigInt(minor) * BigInt(mediaMinor), BigInt(wholeMedia)));
}

/** What of the rest a credit note can still take off the invoice. */
const creditable = ({ failed, ...rest }: PaidRest): Parts => ({
  mediaMinor: rest.mediaMinor - failed.mediaMinor,
  feeMinor: rest.feeMinor - failed.feeMinor,
  taxMinor: rest.taxMinor - failed.taxMinor,
});

/**
 * The refunds of what is left, newest invoice first; never above a rest, nor together above what is
 * left, so money put in by staff stays.
 *
 * What is left of an invoice is first what failed before, for that money came back; only what lies
 * above it is for a credit note. With `retry` (staff only) the failed part goes out by a refund of
 * the payment; without it that part is left out, and no other invoice or credit note pays it. The
 * credit note stands before the refund, because Stripe takes such refunds off what can be credited.
 */
export function planRefunds(
  leftMinor: number,
  paid: readonly PaidRest[],
  retry: boolean,
): PlannedRefund[] {
  const key = ({ paidAt, chargeId }: PaidRest) => `${paidAt} ${chargeId}`;
  let left = Math.max(0, leftMinor);
  const take = (chargeId: string, via: RefundVia, of: Parts): PlannedRefund => {
    const mediaMinor = Math.min(left, of.mediaMinor);
    left -= mediaMinor;
    const feeMinor = mediaMinor === 0 ? 0 : shareOf(of.feeMinor, mediaMinor, of.mediaMinor);
    return { chargeId, via, mediaMinor, feeMinor };
  };
  return paid
    .toSorted((a, b) => (key(a) < key(b) ? 1 : -1))
    .flatMap((rest) => {
      const again = take(rest.chargeId, 'refund', rest.failed);
      const note = take(rest.chargeId, 'credit_note', creditable(rest));
      return retry ? [note, again] : [note];
    })
    .filter(({ mediaMinor }) => mediaMinor > 0);
}

// ---- What the ledger says ----

const sums = (rows: string) =>
  (['media', 'fee', 'tax'] as const)
    .map((part) => `coalesce(sum(${rows}.${part}_minor), 0) as "${part}"`)
    .join(', ');
// The key of received money is `paid:<invoice>`. When a second invoice made by hand paid the charge
// too, the first one booked counts, for that never changes: a refund is looked for where it was made.
const RESTS = `select f.charge_id as "chargeId",
    substr((array_agg(f.source_key order by f.created_at, f.id)
      filter (where f.kind = 'received'))[1], 6) as "invoiceId",
    coalesce(c.paid_at, c.created_at) as "paidAt", ${sums('f')}
  from tenant.ads_funds f
  join tenant.ads_charges c on c.tenant_id = f.tenant_id and c.id = f.charge_id
  where f.tenant_id = $1::uuid and f.kind in ('received', 'refunded', 'disputed')
  group by f.charge_id, coalesce(c.paid_at, c.created_at)
  having bool_or(f.kind = 'received')`;
// What failed refunds of credit notes brought back, less what later refunds of it took again. A
// refund that Stripe refused has no credit note: its money can be credited as before.
const FAILED = `select r.charge_id as "chargeId", ${sums('f')}
  from tenant.ads_refunds r
  join tenant.ads_funds f on f.tenant_id = r.tenant_id and (
    f.source_key = 'refund_failed:' || r.id
      and (r.via = 'refund' or r.stripe_credit_note_id is not null)
    or r.via = 'refund' and f.source_key = 'refund:' || r.id)
  where r.tenant_id = $1::uuid
  group by r.charge_id`;

const partsOf = (row: Record<string, unknown> | undefined): Parts => ({
  mediaMinor: readMinor(row?.media ?? '0'),
  feeMinor: readMinor(row?.fee ?? '0'),
  taxMinor: readMinor(row?.tax ?? '0'),
});

/** Every charge whose money came, also a void one, with what the ledger still has of it. */
async function paidRests(db: Reader): Promise<PaidRest[]> {
  const rests = await db.query(RESTS, [db.tenantId]);
  const failures = await db.query(FAILED, [db.tenantId]);
  return rests.map((row) => {
    const rest = partsOf(row);
    const failed = partsOf(failures.find(({ chargeId }) => chargeId === row.chargeId));
    // A loss from outside may have taken of the failed part too.
    const within = (part: keyof Parts) => Math.min(Math.max(0, failed[part]), rest[part]);
    return {
      chargeId: String(row.chargeId),
      invoiceId: String(row.invoiceId),
      paidAt: (row.paidAt as Date).toISOString(),
      ...rest,
      failed: {
        mediaMinor: within('mediaMinor'),
        feeMinor: within('feeMinor'),
        taxMinor: within('taxMinor'),
      },
    };
  });
}

/**
 * The media that could go back now: the lower of what is left and what the paid invoices still
 * hold, with what failed before. Money put in by staff is never paid out.
 */
export async function refundableMinor(db: TenantDb): Promise<number> {
  return db.read(async (tx) => {
    const { leftMinor } = await ledgerOf(tx);
    const rests = await paidRests(tx);
    return Math.min(
      leftMinor,
      rests.reduce((sum, { mediaMinor }) => sum + mediaMinor, 0),
    );
  });
}

/** What of the plan is taken up. */
interface Part {
  /** Staff only: also what failed before. */
  retry: boolean;
  /** At most so many refunds, and none of a charge whose refund was refused since then; null: all. */
  few: { most: number; refusedSince: Date } | null;
}

interface Look {
  /** The tenant has started again: its money is for advertising, and nothing goes back. */
  renew: boolean;
  currency: string | null;
  plan: PlannedRefund[];
  /** Whether that is all that could go back. */
  isAll: boolean;
  /** The rests of the planned charges, by charge. */
  rests: Record<string, PaidRest>;
}

/** Without what Stripe refused: else those would stand before the others in every call. */
async function fewOf(
  db: Reader,
  all: PlannedRefund[],
  { most, refusedSince }: NonNullable<Part['few']>,
): Promise<PlannedRefund[]> {
  const refused = await db.query<{ chargeId: string }>(
    `select charge_id as "chargeId" from tenant.ads_refunds
      where tenant_id = $1::uuid and state = 'failed' and created_at > $2::timestamptz
        and stripe_credit_note_id is null and stripe_refund_id is null`,
    [db.tenantId, refusedSince.toISOString()],
  );
  return all
    .filter(({ chargeId }) => !refused.some((one) => one.chargeId === chargeId))
    .slice(0, most);
}

/** What would be refunded as things stand; under the lock it is what is refunded. */
async function lookAt(db: Reader, { retry, few }: Part): Promise<Look> {
  if ((await readFunding(db))?.renew) {
    return { renew: true, currency: null, plan: [], isAll: true, rests: {} };
  }
  const { leftMinor, currency } = await ledgerOf(db);
  const paid = leftMinor > 0 ? await paidRests(db) : [];
  const all = planRefunds(leftMinor, paid, retry);
  const plan = few ? await fewOf(db, all, few) : all;
  const isPlanned = ({ chargeId }: PaidRest) => plan.some((one) => one.chargeId === chargeId);
  const rests = Object.fromEntries(paid.filter(isPlanned).map((rest) => [rest.chargeId, rest]));
  return { renew: false, currency, plan, isAll: plan.length === all.length, rests };
}

const restOf = ({ rests }: Look, { chargeId }: PlannedRefund): PaidRest => {
  const rest = rests[chargeId];
  if (!rest) throw new Error('advertising funds: a planned refund has no rest');
  return rest;
};

/** Whether the ledger, as far as a refund depends on it, is what it was. */
const isSame = (a: Look, b: Look): boolean =>
  JSON.stringify([a.plan, a.plan.map((one) => restOf(a, one))]) ===
  JSON.stringify([b.plan, b.plan.map((one) => restOf(b, one))]);

// ---- The share of lead finding ----

interface ShareAnswer {
  /** Lead finding is under way: nothing is planned. */
  isHeld: boolean;
  /** Staff must be told, after the commit, that it does not settle. */
  isAlarming: boolean;
}
const SETTLED: ShareAnswer = { isHeld: false, isAlarming: false };

/**
 * Has lead finding book what it used, under the lock. One that stays open holds the refund for 35
 * days after the stop; from two days on staff are told, once for each stop. The ledger keeps the
 * "once": a row of 0 with the moment of the stop, which changes no total.
 */
async function askShare(
  tx: TenantWriteTx,
  { stoppedAt, currency }: FundingRow,
  hasKey: boolean,
  now: Date,
): Promise<ShareAnswer> {
  if ((await settleShare(tx, hasKey)) === 'settled') return SETTLED;
  // A tenant that was never stopped is not refunded at all.
  if (stoppedAt === null) return { isHeld: true, isAlarming: false };
  const days = (now.getTime() - stoppedAt.getTime()) / DAY_MS;
  const inCurrency = (await ledgerOf(tx)).currency ?? currency;
  const marked =
    days >= SHARE_ALARM_DAYS && inCurrency !== null
      ? await bookEntry(tx, {
          sourceKey: `share_open:${stoppedAt.toISOString()}`,
          kind: 'shared',
          mediaMinor: 0,
          feeMinor: 0,
          taxMinor: 0,
          currency: inCurrency,
          accountId: null,
          day: null,
          chargeId: null,
          note: null,
        })
      : [];
  return { isHeld: days < SHARE_WAIT_DAYS, isAlarming: marked.length > 0 };
}

const shareAlarm = async ({ tenantId }: TenantDb, { isAlarming }: ShareAnswer): Promise<void> => {
  if (isAlarming) await fundsAlarm({ code: 'share_open', tenantId });
};

// ---- Stripe ----

/**
 * Stripe refused for good. No answer, no access, too many requests or one that is still under way
 * say nothing about the refund.
 */
const isRefused = (stripe: Stripe, error: unknown): error is Stripe.errors.StripeError =>
  error instanceof stripe.errors.StripeError &&
  error.statusCode !== undefined &&
  error.statusCode >= 400 &&
  error.statusCode < 500 &&
  !mayPass(stripe, error);

const codeOf = ({ code, rawType, type }: Stripe.errors.StripeError): string =>
  code ?? rawType ?? type;

/** Both lines with what goes back of each; Stripe adds their tax. A line with nothing is left out. */
const linesOf = (invoice: Stripe.Invoice, { mediaMinor, feeMinor }: Omit<Parts, 'taxMinor'>) =>
  (
    [
      ['advertising', mediaMinor],
      ['fee', feeMinor],
    ] as const
  )
    .filter(([, amount]) => amount > 0)
    .map(([part, amount]) => {
      const line = lineOf(invoice, part);
      if (!line) throw new Error(`advertising funds: the invoice has no line ${part}`);
      return { type: 'invoice_line_item' as const, invoice_line_item: line.id, amount };
    });

async function factsOf(stripe: Stripe, invoiceId: string): Promise<InvoiceFacts> {
  const facts = await readInvoiceFacts(stripe, invoiceId);
  if (!facts) throw new Error('advertising funds: a paid invoice is gone at Stripe');
  return facts;
}

/** A planned refund with its tax and where its money goes, or with the code of a refusal. */
interface Quote {
  planned: PlannedRefund;
  taxMinor: number;
  refundMinor: number;
  creditMinor: number;
  refusal: string | null;
}

/** What a credit note would give back. The card gets back at most what it paid, the balance the rest. */
async function quoteNote(stripe: Stripe, planned: PlannedRefund, rest: PaidRest): Promise<Quote> {
  const refused = (refusal: string): Quote => ({
    planned,
    taxMinor: 0,
    refundMinor: 0,
    creditMinor: 0,
    refusal,
  });
  const { invoiceId, failed } = rest;
  const { invoice, paidMinor, payments } = await factsOf(stripe, invoiceId);
  let note: Stripe.CreditNote;
  try {
    note = await stripe.creditNotes.preview({
      invoice: invoiceId,
      lines: linesOf(invoice, planned),
    });
  } catch (error) {
    if (!isRefused(stripe, error)) throw error;
    return refused(codeOf(error));
  }
  const taxMinor = note.total - planned.mediaMinor - planned.feeMinor;
  // More than the ledger has of it could not be booked.
  if (taxMinor < 0 || taxMinor > creditable(rest).taxMinor) return refused('tax_above_rest');
  const { refunds } = await readRefundFacts(stripe, invoiceId, payments);
  const goneMinor = refunds
    .filter((refund) => !isReturned(refund))
    .reduce((sum, { amount }) => sum + amount, 0);
  // What failed before is still to go to the card, by a refund of its own.
  const owedMinor = failed.mediaMinor + failed.feeMinor + failed.taxMinor;
  const refundMinor = Math.min(note.total, Math.max(0, paidMinor - goneMinor - owedMinor));
  return {
    planned,
    taxMinor,
    refundMinor,
    creditMinor: note.total - refundMinor,
    refusal: null,
  };
}

/** What failed goes to the card as it was, or the same share of each of its parts. */
function quoteRetry(planned: PlannedRefund, { failed }: PaidRest): Quote {
  const { mediaMinor, feeMinor } = planned;
  const taxMinor = shareOf(failed.taxMinor, mediaMinor, failed.mediaMinor);
  const refundMinor = mediaMinor + feeMinor + taxMinor;
  return { planned, taxMinor, refundMinor, creditMinor: 0, refusal: null };
}

/**
 * Makes the refund at Stripe unless it has it already: an answer may have been lost, also longer ago
 * than the 24 hours for which Stripe knows the key. Answers the code when Stripe refuses.
 */
async function send(
  { tenantId }: TenantDb,
  row: RefundRow,
  invoiceId: string,
  { stripe = stripeClient(), at }: FundsDeps,
): Promise<string | null> {
  const { invoice, payments } = await factsOf(stripe, invoiceId);
  if (findRefund(row, await readRefundFacts(stripe, invoiceId, payments))) return null;
  const metadata = { kind: INVOICE_KIND, tenantId, refundId: row.id };
  const key = { idempotencyKey: `ads:refund:${row.id}` };
  const { refundMinor, creditMinor } = row;
  try {
    if (row.via === 'credit_note') {
      await stripe.creditNotes.create(
        {
          invoice: invoiceId,
          lines: linesOf(invoice, row),
          ...(refundMinor > 0 && { refund_amount: refundMinor }),
          ...(creditMinor > 0 && { credit_amount: creditMinor }),
          metadata,
        },
        key,
      );
    } else {
      const [payment] = payments;
      if (!payment) return 'no_payment';
      await stripe.refunds.create({ ...payment, amount: refundMinor, metadata }, key);
    }
  } catch (error) {
    if (!isRefused(stripe, error)) throw error;
    return codeOf(error);
  }
  await at?.('credit_note');
  return null;
}

// ---- One refund ----

/**
 * Moves a refund on from what Stripe has of it: makes it when Stripe does not have it, and books what
 * became of it. Safe to call at any time and any number of times; one that is over stays as it is.
 * Throws when Stripe does not answer: the refund stays `sending`, and the next call goes on.
 */
export async function continueRefund(
  db: TenantDb,
  refundId: string,
  deps: FundsDeps = {},
): Promise<void> {
  const { row, ofCharge, invoiceId } = await db.read(async (tx) => {
    const row = await refundOf(tx, refundId);
    return {
      row,
      ofCharge: await refundsOf(tx, row.chargeId),
      invoiceId: (await paidRests(tx)).find((rest) => rest.chargeId === row.chargeId)?.invoiceId,
    };
  });
  if (row.state !== 'sending' && row.state !== 'waiting') return;
  if (!invoiceId) throw new Error('advertising funds: a refund of a charge that was not paid');
  if (row.via === 'refund') {
    // Stripe refuses a credit note once this refund is made, so one that is on its way goes first.
    for (const { id, via, state } of ofCharge) {
      if (via === 'credit_note' && state === 'sending') await continueRefund(db, id, deps);
    }
  }
  const refusal = row.state === 'sending' ? await send(db, row, invoiceId, deps) : null;
  await syncInvoice(invoiceId, deps, {
    sends: false,
    ...(refusal !== null && { refused: row.id, refusedCode: refusal }),
  });
}

// ---- Refunding ----

/** `refundMinor`: the media paid back. `isShareOpen`: lead finding is under way, nothing was planned. */
export interface RefundAnswer {
  refundMinor: number;
  isShareOpen: boolean;
}
const SHARE_OPEN: RefundAnswer = { refundMinor: 0, isShareOpen: true };

/** For a deletion: how many invoices are paid back at once, and whether more may be begun. */
export interface RefundSlice {
  lanes: number;
  goesOn(): boolean;
}

/** What the transaction that writes the rows did; `rows` is null when the ledger was another one. */
interface Written {
  share: ShareAnswer;
  rows: RefundRow[] | null;
}

interface Asked {
  cause: RefundCause;
  part: Part;
  hasKey: boolean;
  now: Date;
}

/** Reads what is planned after every invoice in it was synced, so that Stripe's truth is booked. */
async function syncedLook(db: TenantDb, part: Part, lanes: number, deps: FundsDeps): Promise<Look> {
  const synced = new Set<string>();
  for (;;) {
    const look = await db.read((tx) => lookAt(tx, part));
    const invoiceIds = new Set(look.plan.map((planned) => restOf(look, planned).invoiceId));
    // One lane looks again after each: what a sync booked may have changed the plan.
    const next = [...invoiceIds].filter((invoiceId) => !synced.has(invoiceId)).slice(0, lanes);
    if (next.length === 0) return look;
    await inLanes(next, lanes, (invoiceId) => syncInvoice(invoiceId, deps));
    for (const invoiceId of next) synced.add(invoiceId);
  }
}

/** Writes a quoted refund and takes its money off the ledger; one refused already takes nothing. */
async function writeRefund(
  tx: TenantWriteTx,
  { planned, refusal, ...amounts }: Quote,
  currency: string,
  { cause, now }: Asked,
): Promise<RefundRow> {
  const { chargeId, via, mediaMinor, feeMinor } = planned;
  const row: RefundRow = {
    id: newId(),
    chargeId,
    via,
    mediaMinor,
    feeMinor,
    ...amounts,
    currency,
    cause,
    state: refusal === null ? 'sending' : 'failed',
    stripeCreditNoteId: null,
    stripeRefundId: null,
    errorCode: refusal,
    syncedAt: null,
    createdAt: now,
  };
  await insertRefund(tx, row);
  if (refusal !== null) return row;
  await bookEntry(tx, {
    sourceKey: `refund:${row.id}`,
    kind: 'refunded',
    mediaMinor: -mediaMinor,
    feeMinor: -feeMinor,
    taxMinor: -amounts.taxMinor,
    currency,
    accountId: null,
    day: null,
    chargeId,
    note: null,
  });
  return row;
}

/**
 * Plans again under the lock and writes the rows, all or none. When the plan is not the one Stripe
 * was asked about, nothing is written and the caller asks again; what lead finding booked stays.
 */
async function writeRefunds(
  tx: TenantWriteTx,
  asked: Look,
  quotes: readonly Quote[],
  given: Asked,
): Promise<Written> {
  const { part, hasKey, now } = given;
  const funding = await lockFunding(tx);
  // Started again, or nothing left: then lead finding is not asked to close its month.
  if ((await lookAt(tx, part)).plan.length === 0) return { share: SETTLED, rows: null };
  const share = await askShare(tx, funding, hasKey, now);
  if (share.isHeld) return { share, rows: null };
  const look = await lookAt(tx, part);
  if (look.currency === null || !isSame(look, asked)) return { share, rows: null };
  const rows: RefundRow[] = [];
  for (const quote of quotes) rows.push(await writeRefund(tx, quote, look.currency, given));
  // Everything planned has its row: whatever becomes of it, no job plans it again.
  if (look.isAll) await saveFunding(tx, { refundAfter: null });
  return { share, rows };
}

/** The media that went back by these refunds, less what was booked back since. */
async function paidBack(db: TenantDb, rows: readonly RefundRow[]): Promise<number> {
  const [row] = await db.read((tx) =>
    tx.query(
      `select -coalesce(sum(media_minor), 0) as "media" from tenant.ads_funds
        where tenant_id = $1::uuid and source_key = any($2::text[])`,
      [tx.tenantId, rows.flatMap(({ id }) => [`refund:${id}`, `refund_failed:${id}`])],
    ),
  );
  return partsOf(row).mediaMinor;
}

/**
 * Pays back what is left, as far as paid invoices hold it. The caller has made sure that no spending
 * is still to come (`spendOpen`). When Stripe does not answer after the money was taken off the
 * ledger, this ends as usual: the next sync goes on with the refund.
 *
 * `slice` (a deletion): so many invoices at once, one batch after the other until its time is over;
 * the next call goes on. Whether all went back the caller reads from the ledger.
 */
export async function beginRefunds(
  db: TenantDb,
  actor: Actor,
  cause: RefundCause,
  deps: FundsDeps = {},
  slice: RefundSlice | null = null,
): Promise<RefundAnswer> {
  const stripe = deps.stripe ?? stripeClient();
  const lanes = slice?.lanes ?? 1;
  const refusedSince = new Date(nowOf(deps).getTime() - REFUSED_MS);
  const part: Part = {
    retry: cause === 'staff',
    few: slice && { most: lanes, refusedSince },
  };
  const asked = (): Asked => ({ cause, part, hasKey, now: nowOf(deps) });
  const hasKey = await hasFinderKey(db.tenantId, deps);
  /** Before a deletion lead finding must be over, also when nothing goes back. */
  const mayAsk = ({ renew, plan }: Look) => !renew && (plan.length > 0 || cause === 'deleted');

  const isShared = await db.read(
    async (tx) => mayAsk(await lookAt(tx, part)) && (await hasShare(tx, hasKey)),
  );
  if (isShared) {
    const share = await changeFunds(db, actor, {
      action: 'advertising.funds.share_settled',
      apply: async (tx) => {
        const funding = await lockFunding(tx);
        if (!mayAsk(await lookAt(tx, part))) return SETTLED;
        return askShare(tx, funding, hasKey, asked().now);
      },
      audit: ({ isHeld }) => ({ cause, isHeld }),
    });
    await shareAlarm(db, share);
    if (share.isHeld) return SHARE_OPEN;
  }

  let refundMinor = 0;
  let inVain = 0;
  while (inVain < ROUNDS) {
    if (slice && !slice.goesOn()) break;
    const look = await syncedLook(db, part, lanes, deps);
    if (look.plan.length === 0) return { refundMinor, isShareOpen: false };
    const quotes = await quotesOf(stripe, look, lanes);
    const { share, rows } = await changeFunds(db, actor, {
      action: 'advertising.funds.refund_booked',
      apply: (tx) => writeRefunds(tx, look, quotes, asked()),
      audit: ({ rows }) => ({
        cause,
        refunds: (rows ?? []).map(({ id, chargeId, via, state }) => ({ id, chargeId, via, state })),
      }),
      events: ({ rows }) =>
        rows?.some(({ state }) => state === 'sending')
          ? [{ topic: 'advertising.funds.lowered', payload: { cause: 'refund' } }]
          : [],
    });
    await shareAlarm(db, share);
    if (share.isHeld) return { refundMinor, isShareOpen: true };
    if (!rows) {
      inVain += 1;
      continue;
    }
    inVain = 0;
    refundMinor += await finish(db, look, rows, lanes, deps);
    if (!slice) return { refundMinor, isShareOpen: false };
  }
  // Another deletion at the same moment pays the same invoices back: the next call goes on.
  if (slice) return { refundMinor, isShareOpen: false };
  throw new Error('advertising funds: the ledger changed each time a refund was planned');
}

/** What Stripe would give back for each planned refund, in the order of the plan. */
async function quotesOf(stripe: Stripe, look: Look, lanes: number): Promise<Quote[]> {
  const quotes: Quote[] = [];
  await inLanes([...look.plan.entries()], lanes, async ([i, planned]) => {
    const rest = restOf(look, planned);
    quotes[i] =
      planned.via === 'refund' ? quoteRetry(planned, rest) : await quoteNote(stripe, planned, rest);
  });
  return quotes;
}

/** Raises what is refused already, has Stripe make the others, and answers what went back. */
async function finish(
  db: TenantDb,
  { rests }: Look,
  rows: readonly RefundRow[],
  lanes: number,
  deps: FundsDeps,
): Promise<number> {
  const { tenantId } = db;
  for (const { id: refundId, chargeId, state } of rows) {
    if (state !== 'failed') continue;
    const invoiceId = rests[chargeId]?.invoiceId;
    await fundsAlarm({ code: 'refund_failed', tenantId, chargeId, invoiceId, refundId });
  }
  await deps.at?.('refund_booked');
  const sending = rows.filter(({ state }) => state === 'sending');
  await inLanes(sending, lanes, async ({ id }) => {
    try {
      await continueRefund(db, id, deps);
    } catch (error) {
      // No answer: the refund stays `sending`, and its money is off the ledger.
      if (!(error instanceof Stripe.errors.StripeError)) throw error;
    }
  });
  return paidBack(db, rows);
}
