// Type cases of the tax-provider contract (design part 15, R4). `pnpm typecheck` is what enforces
// them: Vitest does not typecheck, and the package's tsconfig includes only `src`, so these cases
// live here and not in a test file. Each function below is exported and never called; each
// `@ts-expect-error` line must stay an error, or typecheck fails with "Unused '@ts-expect-error'
// directive".
import type {
  TaxCalcAnswer,
  TaxCalcRequest,
  TaxProviderFailure,
  TaxTransactionAnswer,
} from './tax-provider.ts';

const entry = {
  level: 'state',
  country: 'US',
  region: 'CA',
  name: 'California',
  code: null,
  rate: '7.25',
  taxable: 10000,
  tax: 725,
  reason: null,
} as const;

/** An ok answer carries no failure `kind`. */
export function caseOkWithKind(): TaxCalcAnswer {
  return {
    ok: true,
    calculationId: 'taxcalc_1',
    expiresAt: '2026-12-20T00:00:00Z',
    totalTax: 725,
    lines: [],
    // @ts-expect-error an ok answer has no `kind`
    kind: 'rejected',
  };
}

/** A failure `kind` is one of the four. */
export function caseFailureKindOutside(): TaxProviderFailure {
  // @ts-expect-error 'timeout' is not a failure kind
  return { ok: false, kind: 'timeout', detail: 'x' };
}

/** A breakdown `level` is one of the five. */
export function caseLevelOutside(): TaxCalcAnswer {
  return {
    ok: true,
    calculationId: 'taxcalc_1',
    expiresAt: '2026-12-20T00:00:00Z',
    totalTax: 725,
    // @ts-expect-error 'province' is not a jurisdiction level
    lines: [{ reference: 'l1', tax: 725, breakdown: [{ ...entry, level: 'province' }] }],
  };
}

/** The provider is `stripe_tax` or `fake`. */
export function caseProviderOutside(): { provider: 'stripe_tax' | 'fake' } {
  // @ts-expect-error 'avalara' is not a tax provider
  return { provider: 'avalara' };
}

/** Amounts are integers in minor units, never text. */
export function caseAmountString(): TaxCalcRequest['lines'] {
  return [
    {
      reference: 'l1',
      // @ts-expect-error an amount is a number
      amount: '10000',
      quantity: '1',
      taxCode: 'txcd_99999999',
    },
  ];
}

/** A request line names its product tax code. */
export function caseLineWithoutTaxCode(): TaxCalcRequest['lines'] {
  // @ts-expect-error a line needs `taxCode`
  return [{ reference: 'l1', amount: 10000, quantity: '1' }];
}

/** A transaction answer carries the transaction id. */
export function caseTransactionWithoutId(): TaxTransactionAnswer {
  // @ts-expect-error an ok transaction answer needs `transactionId`
  return { ok: true };
}

/** The shapes that are accepted. */
export function caseAccepted(): [
  TaxCalcAnswer,
  TaxCalcAnswer,
  TaxTransactionAnswer,
  TaxTransactionAnswer,
] {
  return [
    {
      ok: true,
      calculationId: 'taxcalc_1',
      expiresAt: '2026-12-20T00:00:00Z',
      totalTax: 725,
      lines: [{ reference: 'l1', tax: 725, breakdown: [entry] }],
    },
    { ok: false, kind: 'unavailable', detail: 'the provider did not answer' },
    { ok: true, transactionId: 'tax_1' },
    { ok: false, kind: 'not_registered', detail: 'no registration for the state' },
  ];
}
