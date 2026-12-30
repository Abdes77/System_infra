// Recording a posted invoice at the tax provider, and reversing it for a credit note (T15US04c,
// Q15.135): from plain facts, at most one call of the adapter and what the job has to do next.
// No database, no clock of its own, no writing: the job (T15US10) reads the facts, stores the
// reference and waits.
//
// A repeat must ask for exactly the same as the first try, or the provider answers
// `reference_reused`: the reference is the document's own id, and the lines of a reversal depend on
// the credit note's parts alone, in the order of their ids.
import type { TaxProvider, TaxProviderFailure } from '../adapters/tax-provider.ts';
import type { UsTaxCode } from './us-tax/answer.ts';
import { reversalOf } from './us-tax/credit.ts';

export type TransactionFacts =
  | {
      kind: 'invoice';
      id: string;
      accountRef: string | null;
      calculationRef: string | null;
      transactionRef: string | null;
      /** The day it was posted, in its company's time zone; null when that is not known. */
      postedOn: string | null;
    }
  | {
      kind: 'credit_note';
      id: string;
      transactionRef: string | null;
      /** what this credit note takes, by the invoice's line id */
      parts: readonly { lineId: string; amount: number }[];
      invoice: {
        accountRef: string | null;
        calculationRef: string | null;
        transactionRef: string | null;
        /** `credited` is what the invoice's other posted credit notes took of the line */
        lines: readonly {
          lineId: string;
          taxCode: UsTaxCode;
          net: number;
          credited: number;
        }[];
      };
    };

export type TransactionOutcome =
  | { kind: 'done' }
  | { kind: 'store'; transactionRef: string }
  | { kind: 'again'; afterSeconds: number; reason: WaitReason }
  | { kind: 'fail'; code: string };

type WaitReason = 'unavailable' | 'invoice_not_recorded';

/** The code of a job that gave up waiting, by what it waited for. */
const GIVEN_UP: Record<WaitReason, string> = {
  unavailable: 'provider_unavailable',
  invoice_not_recorded: 'invoice_not_recorded',
};

const MIN_DELAY_SECONDS = 300;
const MAX_DELAY_SECONDS = 6 * 60 * 60;
/** Outbox rows are kept 14 days (`SWEEP_OUTBOX_DAYS`), so the job must end before that. */
const GIVE_UP_SECONDS = 10 * 24 * 60 * 60;

/**
 * How long to wait before the next try: the event's age, so the wait doubles, from 5 minutes up to
 * 6 hours. Null from an age of 10 days on: no further try.
 */
export function retryDelaySeconds(eventAt: Date, now: Date): number | null {
  const age = Math.max(0, Math.floor((now.getTime() - eventAt.getTime()) / 1000));
  if (age >= GIVE_UP_SECONDS) return null;
  return Math.min(Math.max(age, MIN_DELAY_SECONDS), MAX_DELAY_SECONDS);
}

const REJECTION_CODE = /^[a-z][a-z0-9_]{0,99}$/;

/**
 * The stable word of a rejection's detail: what stands before a `:` (the input checks and the fake)
 * or before ` (` (Stripe's error type and code). Nothing else of the detail leaves this module.
 */
function rejectionCode(detail: string): string {
  const word = detail.split(/:| \(/, 1)[0] ?? '';
  return REJECTION_CODE.test(word) ? word : 'provider_rejected';
}

type Times = { eventAt: Date; now: Date };

function again(reason: WaitReason, { eventAt, now }: Times): TransactionOutcome {
  const afterSeconds = retryDelaySeconds(eventAt, now);
  return afterSeconds === null
    ? { kind: 'fail', code: GIVEN_UP[reason] }
    : { kind: 'again', afterSeconds, reason };
}

function outcomeOf(
  answer: { ok: true; transactionId: string } | TaxProviderFailure,
  times: Times,
): TransactionOutcome {
  if (answer.ok) return { kind: 'store', transactionRef: answer.transactionId };
  if (answer.kind === 'unavailable') return again('unavailable', times);
  if (answer.kind === 'rejected') return { kind: 'fail', code: rejectionCode(answer.detail) };
  return { kind: 'fail', code: answer.kind };
}

/**
 * The next step of one document at the provider; the first case that applies decides. The call is
 * made however old the event is; only the next wait ends. An adapter that throws is a fault of the
 * program, and the error goes through.
 */
export async function followTransaction(
  provider: TaxProvider,
  facts: TransactionFacts,
  times: Times,
): Promise<TransactionOutcome> {
  if (facts.transactionRef) return { kind: 'done' };

  if (facts.kind === 'invoice') {
    const { id, accountRef, calculationRef, postedOn } = facts;
    if (!calculationRef) return { kind: 'done' };
    if (!accountRef) return { kind: 'fail', code: 'account_missing' };
    const answer = await provider.recordTransaction(accountRef, {
      calculationId: calculationRef,
      reference: id,
      ...(postedOn === null ? {} : { postedOn }),
    });
    return outcomeOf(answer, times);
  }

  const { id, parts, invoice } = facts;
  if (!invoice.calculationRef) return { kind: 'done' };
  // The provider was not asked about `US_NT` lines.
  const asked = invoice.lines.filter((l) => l.taxCode === 'US_ST' || l.taxCode === 'US_EX');
  // Lines of nothing are credited whole by every credit note: there is nothing to reverse, and a
  // second full reversal would be refused.
  if (asked.every((l) => l.net === 0)) return { kind: 'done' };
  const lines = reversalOf(parts, asked);
  if (lines?.length === 0) return { kind: 'done' };
  if (!invoice.transactionRef) return again('invoice_not_recorded', times);
  if (!invoice.accountRef) return { kind: 'fail', code: 'account_missing' };
  const answer = await provider.reverseTransaction(invoice.accountRef, {
    transactionId: invoice.transactionRef,
    reference: id,
    ...(lines === null
      ? {}
      : { lines: lines.sort((a, b) => (a.reference < b.reference ? -1 : 1)) }),
  });
  return outcomeOf(answer, times);
}
