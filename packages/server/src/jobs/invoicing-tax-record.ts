// The job `invoicing.tax_record` (design part 15, R5; Q15.135): each posted invoice whose tax a provider
// computed is recorded with the provider once, and each posted credit note of one reverses it. What to
// ask, what an answer means and how long to wait is `followTransaction`; here are its facts, and what
// is done with its outcome.
//
// WHAT STARTS IT. `invoicing.tax.posted`, which a posting writes in its own change, beside
// `invoicing.document.posted`, only when the provider was asked about a line of the document, or about
// the line one of a credit note takes back. So nothing is queued for any other document.
//
// ONE TRANSACTION PER DOCUMENT. The provider is asked with the document's own id as the reference, so
// the same request again (an event delivered twice, a worker that died before the answer was stored)
// gets the same transaction. The reference is stored only where there is none.
//
// WHERE IT GOES. To the account the invoice was posted with, which the invoice keeps, never to the one
// the company has now.
//
// NO ANSWER, or a credit note whose invoice is not recorded yet: the event comes again (`again`), up to
// 10 days after the posting. Never a throw for that: the queue ends a job after 5 attempts, in minutes.
// A partial reversal is several calls of the provider, each with its own time limit: together they can
// take longer than a run may. So no answer within `ASK_MS` is no answer; one that comes later is of the
// same transaction, which the next try gets again.
//
// WHAT CANNOT BE REPAIRED HERE fails with a code, and stands among the failed jobs where a person sees
// it: a refusal of the provider, 10 days without an answer, a document that lacks what the provider
// needs. The queue tries a failed job again, and each of the 5 attempts asks once more.
import {
  defineJob,
  type JobContext,
  type JobResult,
  jobByName,
  onEvent,
  RUN_LIMIT_MS,
} from '@erp/jobs';
import type { TaxProvider, TaxProviderFailure } from '../adapters/tax-provider.ts';
import { taxProviderAdapter } from '../adapters/tax-provider-choice.ts';
import {
  askedOfProvider,
  readTaxDocument,
  setTaxTransactionRef,
  type TaxDocument,
  type TaxJobContext,
} from '../invoicing/post.ts';
import { followTransaction, type TransactionFacts } from '../invoicing/tax-transaction.ts';
import type { UsTaxCode } from '../invoicing/us-tax/answer.ts';
import { defaultSchemaOf } from '../usage-sweep.ts';

export const INVOICING_TAX_RECORD_JOB = 'invoicing.tax_record';

/** How long the provider has to answer: less than a run, with time to store the answer. */
const ASK_MS = RUN_LIMIT_MS - 5_000;

export interface TaxRecordOptions {
  /** The clock the age of the posting is measured by. */
  now?: () => Date;
  /** Tests only: less than `ASK_MS`. */
  askMs?: number;
}

/** The end of an attempt a person has to look at: the code, and nothing of the document. */
class TaxRecordFailure extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'TaxRecordFailure';
    this.code = code;
  }
}

/** A posted document always holds this; without it nobody could say what the provider lacks. */
function held<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new TaxRecordFailure('document_incomplete');
  return value;
}

const US_CODES: Record<UsTaxCode, true> = { US_ST: true, US_EX: true, US_NT: true };
const usCode = (code: string | null): UsTaxCode | null =>
  code !== null && Object.hasOwn(US_CODES, code) ? (code as UsTaxCode) : null;

/** What `followTransaction` needs of a posted document; null when no provider was asked about it. */
function factsOf(document: TaxDocument): TransactionFacts | null {
  const { id, kind, transactionRef, invoice, lines } = document;
  const { calculationRef = null } = (kind === 'credit_note' ? invoice : document) ?? {};
  if (calculationRef === null) {
    // A tax of the provider without its calculation: its field, or the invoice, is gone since.
    if (lines.some(askedOfProvider)) throw new TaxRecordFailure('document_incomplete');
    return null;
  }
  if (kind !== 'credit_note') {
    // With the day it was posted: told late, it would count in the period of the telling.
    const { accountRef, postedOn } = document;
    return { kind: 'invoice', id, accountRef, calculationRef, transactionRef, postedOn };
  }
  const credited = held(invoice);
  return {
    kind: 'credit_note',
    id,
    transactionRef,
    parts: lines.map((line) => ({ lineId: held(line.creditsLineId), amount: held(line.net) })),
    invoice: {
      accountRef: credited.accountRef,
      calculationRef,
      transactionRef: credited.transactionRef,
      lines: credited.lines.map((line) => ({
        lineId: line.id,
        taxCode: held(usCode(line.taxCode)),
        net: held(line.net),
        credited: line.credited,
      })),
    },
  };
}

const LATE: TaxProviderFailure = { ok: false, kind: 'unavailable', detail: 'too_slow' };

/** `provider`, whose transactions are `unavailable` when they take longer than `ms`. */
function answeringWithin(provider: TaxProvider, ms: number): TaxProvider {
  const inTime = async <T>(answer: Promise<T>): Promise<T | TaxProviderFailure> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<TaxProviderFailure>((resolve) => {
      timer = setTimeout(() => resolve(LATE), ms);
    });
    try {
      return await Promise.race([answer, late]);
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    provider: provider.provider,
    calculate: (account, request) => provider.calculate(account, request),
    recordTransaction: (account, r) => inTime(provider.recordTransaction(account, r)),
    reverseTransaction: (account, r) => inTime(provider.reverseTransaction(account, r)),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One attempt of `invoicing.tax_record`: at most one transaction asked for, and its reference kept. */
export async function recordTax(
  { db, tenantId, event }: Pick<JobContext, 'db' | 'tenantId' | 'event'>,
  { now = () => new Date(), askMs = ASK_MS }: TaxRecordOptions = {},
): Promise<JobResult> {
  const { id } = (event?.payload ?? {}) as { id?: unknown };
  if (event === undefined || typeof id !== 'string' || !UUID.test(id)) return;
  const requestId = `${INVOICING_TAX_RECORD_JOB}:${event.id}`;
  const job: TaxJobContext = { db, actor: { userId: null, staffId: null, requestId } };
  const document = await readTaxDocument({ ...job, schema: await defaultSchemaOf(tenantId) }, id);
  // Gone, or a draft: a restore of the workspace went back to before its posting. Posted again, it is
  // another calculation under the same reference, which the provider refuses, and that is a failure.
  if (document === null || document.status === 'draft') return;
  const facts = factsOf(document);
  if (facts === null) return;
  const times = { eventAt: event.createdAt, now: now() };
  const provider = answeringWithin(taxProviderAdapter(), askMs);
  const outcome = await followTransaction(provider, facts, times);
  switch (outcome.kind) {
    case 'done':
      return;
    case 'store':
      // False: another run stored it meanwhile, and what is stored stands.
      await setTaxTransactionRef(job, id, outcome.transactionRef);
      return;
    case 'again':
      return { again: { afterSeconds: outcome.afterSeconds } };
    case 'fail':
      throw new TaxRecordFailure(outcome.code);
  }
}

/** Defines `invoicing.tax_record` on each posting the provider is told of, unless this process knows it already. */
export function registerInvoicingTaxRecordJob({ now }: TaxRecordOptions = {}): void {
  if (jobByName(INVOICING_TAX_RECORD_JOB)) return;
  const job = defineJob({
    name: INVOICING_TAX_RECORD_JOB,
    queue: 'automation',
    // Not `finance.tax_provider` nor `invoicing.core`: the runner counts the event of a job whose
    // feature is off as done, and a posting from before the switch-off would never reach the provider.
    feature: 'core',
    // It starts nothing and spends nothing: it tells the provider of what was posted already, and of
    // what a posted credit note takes back. The tax was charged, so the report is owed also by a
    // workspace that does not pay us, and by one that was closed right after the posting. `records`
    // would pass a closed one by and count the event as done; `waits` would use up the 10 days.
    account: 'settles',
    handler: (ctx) => recordTax(ctx, now === undefined ? {} : { now }),
  });
  onEvent('invoicing.tax.posted', job);
}
