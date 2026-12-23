// The Zod forms of part 18's six ledger reports (docs/design/part-18.md 4.4): inputs and outputs of
// `ledger.reports.*`. Ids are plain strings. This package may not import the ledger or money package
// (`.dependency-cruiser.cjs`), so the forms are written out; amounts are safe integers in minor
// units (negative allowed). Rules that need data (`invalid_range`, `range_too_long`) are the server's.
import { z } from 'zod';

/** A real calendar day, bounded so that no later step computes a year outside 0001 to 9999. */
const day = z.iso.date().refine((d) => d >= '1900-01-01' && d <= '2999-12-31', 'day out of range');
/** `.int()` accepts safe integers only. */
const amount = z.number().int();
const languageMap = z.record(z.string(), z.string());
/** An account's name, as `LedgerAccount` of `@erp/ledger` has it (`sums.ts`). */
const accountName = z.union([z.string(), languageMap]);
/** Repeats `AccountKind` of `@erp/ledger` (`types.ts`, listed in `accounts.ts`). */
const accountKind = z.enum(['asset', 'liability', 'equity', 'income', 'expense']);
/** Repeats the keys of `incomeStatement`'s subtotals in `@erp/ledger` (`sums.ts`). */
const subtotalKey = z.enum([
  'gross_profit',
  'operating_result',
  'result_after_financial',
  'result_before_tax',
  'result',
]);
/** Which of the two report engines answered. */
const engine = z.enum(['balances', 'records']);
const cursor = z.string().max(1000);
const limit = (max: number, byDefault: number) =>
  z.number().int().min(1).max(max).default(byDefault);
const range = { legalEntityId: z.string(), from: day, to: day };

// --- periods -----------------------------------------------------------------------------------

export const ledgerReportPeriodsInputSchema = z.strictObject({ legalEntityId: z.string() });
export const ledgerReportPeriodsSchema = z.object({
  years: z.array(
    z.object({
      label: z.number().int(),
      start: z.string(),
      end: z.string(),
      months: z.array(z.object({ start: z.string(), end: z.string(), locked: z.boolean() })),
    }),
  ),
});

// --- trial balance -----------------------------------------------------------------------------

export const ledgerReportTrialBalanceInputSchema = z.strictObject({
  ...range,
  includeZero: z.boolean().optional(),
});
/**
 * Opening rule (the account statement follows it too): accounts of `bs.*` lines open with everything
 * before `from`; accounts of `pl.*` lines open with the sums from the first day of the fiscal year
 * that holds `from`, because there are no closing entries (design D8). `resultEarlier` is the result
 * of the fiscal years before that one, credit positive as in the balance sheet, so for a full reader
 * `totals.opening` minus `resultEarlier` is 0. `closing` is always `opening` plus the range's
 * movements, also when the range crosses the start of a fiscal year: a `pl.*` account is not set
 * back inside a range.
 */
export const ledgerReportTrialBalanceSchema = z.object({
  currency: z.string(),
  engine,
  rows: z.array(
    z.object({
      accountId: z.string(),
      number: z.string(),
      name: accountName,
      kind: accountKind,
      reportLine: z.string(),
      opening: amount,
      debit: amount,
      credit: amount,
      closing: amount,
    }),
  ),
  totals: z.object({ opening: amount, debit: amount, credit: amount, closing: amount }),
  resultEarlier: amount,
});

// --- balance sheet and income statement --------------------------------------------------------

export const ledgerReportBalanceSheetInputSchema = z.strictObject({
  legalEntityId: z.string(),
  at: day,
  compareAt: day.optional(),
});

/** One report line with its accounts; `compare` is absent when no comparison was asked. */
export const ledgerReportSectionSchema = z.object({
  line: z.string(),
  label: languageMap,
  amount,
  compare: amount.optional(),
  accounts: z.array(
    z.object({
      accountId: z.string(),
      number: z.string(),
      name: accountName,
      amount,
      compare: amount.optional(),
    }),
  ),
});

const balanceSheetTotals = z.object({
  assets: amount,
  equityAndLiabilities: amount,
  difference: amount,
});
export const ledgerReportBalanceSheetSchema = z.object({
  currency: z.string(),
  engine,
  assets: z.array(ledgerReportSectionSchema),
  equityAndLiabilities: z.array(ledgerReportSectionSchema),
  resultOfYear: amount,
  resultEarlier: amount,
  totals: balanceSheetTotals,
  compare: z
    .object({ resultOfYear: amount, resultEarlier: amount, totals: balanceSheetTotals })
    .optional(),
});

export const ledgerReportIncomeStatementInputSchema = z
  .strictObject({
    ...range,
    compareFrom: day.optional(),
    compareTo: day.optional(),
    costCenterId: z.string().optional(),
    projectId: z.string().optional(),
  })
  .refine((v) => (v.compareFrom === undefined) === (v.compareTo === undefined), {
    message: 'compareFrom and compareTo come together',
    path: ['compareTo'],
  });
export const ledgerReportIncomeStatementSchema = z.object({
  currency: z.string(),
  engine,
  layout: z.enum(['by_nature', 'by_function']),
  sections: z.array(ledgerReportSectionSchema),
  subtotals: z.array(z.object({ key: subtotalKey, amount, compare: amount.optional() })),
});

// --- account statement and journal -------------------------------------------------------------

export const ledgerReportAccountStatementInputSchema = z.strictObject({
  ...range,
  accountId: z.string(),
  cursor: cursor.optional(),
  limit: limit(500, 200),
});
/**
 * `opening` follows the opening rule of the trial balance. `null`: the field is hidden from the
 * caller, or the entry it comes from is one the caller cannot read.
 */
export const ledgerReportAccountStatementSchema = z.object({
  currency: z.string(),
  opening: amount,
  lines: z.array(
    z.object({
      lineId: z.string(),
      entryId: z.string(),
      number: z.string().nullable(),
      date: z.string(),
      description: z.string().nullable(),
      debit: amount,
      credit: amount,
      running: amount,
    }),
  ),
  closing: amount,
  nextCursor: z.string().nullable(),
});

export const ledgerReportJournalInputSchema = z.strictObject({
  ...range,
  cursor: cursor.optional(),
  limit: limit(200, 50),
});
/**
 * `null`: the field is hidden from the caller, or the account is one the caller cannot read. The
 * entry's `kind` is a plain string: it is a choice field that later parts add options to.
 */
export const ledgerReportJournalSchema = z.object({
  entries: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      date: z.string(),
      kind: z.string().nullable(),
      description: z.string().nullable(),
      total: amount.nullable(),
      lines: z.array(
        z.object({
          account: z.string(),
          number: z.string().nullable(),
          name: accountName.nullable(),
          debit: amount,
          credit: amount,
        }),
      ),
    }),
  ),
  nextCursor: z.string().nullable(),
});

export type LedgerReportPeriods = z.infer<typeof ledgerReportPeriodsSchema>;
export type LedgerReportTrialBalance = z.infer<typeof ledgerReportTrialBalanceSchema>;
export type LedgerReportBalanceSheet = z.infer<typeof ledgerReportBalanceSheetSchema>;
export type LedgerReportIncomeStatement = z.infer<typeof ledgerReportIncomeStatementSchema>;
export type LedgerReportAccountStatement = z.infer<typeof ledgerReportAccountStatementSchema>;
export type LedgerReportJournal = z.infer<typeof ledgerReportJournalSchema>;
