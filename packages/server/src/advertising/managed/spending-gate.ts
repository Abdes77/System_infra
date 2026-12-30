// The gate before managed spending (Q41.1273; TADM contract section 6, point 37): no money may go into
// a managed account, and nothing at one may be raised, while nobody compares the platforms' invoices with
// our books. It is shut until the comparison is registered in this process, and nothing else opens it:
// no setting, no environment variable, no row. In this version nothing registers one; the last step of
// track TADM2 does.
//
// It is asked by each deposit in and by each change that raises at a managed account; never by what
// lowers, pauses, removes, reads, brings money back or leaves.
//
// Whether one is registered is state of this module, so another process, or a second copy of the module,
// is shut until it registers its own.

export type SpendingRefusal = 'no_invoice_comparison';
type ComparisonName = 'platform-invoices' | 'stand-in';

let registered: ComparisonName | null = null;

const inTest = (): boolean => (process.env.APP_ENV ?? '').trim().toLowerCase() === 'test';

/**
 * Says that this process compares the platforms' invoices: `platform-invoices`, with the real ledger.
 * `stand-in` is for tests and simulated runs, under `APP_ENV=test` only. Once per process: a second
 * call throws, so that no other place can take the name.
 */
export function registerInvoiceComparison(name: ComparisonName): void {
  if (name !== 'platform-invoices' && !(name === 'stand-in' && inTest())) {
    throw new TypeError('registerInvoiceComparison: not a comparison of the platforms’ invoices');
  }
  if (registered !== null) {
    throw new Error('registerInvoiceComparison: one is registered in this process already');
  }
  registered = name;
}

/**
 * Why no money may go into managed accounts; null: it may. Ask it each time and keep no answer. A
 * stand-in does not outlive `APP_ENV=test`.
 */
export const managedSpendingRefusal = (): SpendingRefusal | null =>
  registered === 'platform-invoices' || (registered === 'stand-in' && inTest())
    ? null
    : 'no_invoice_comparison';

/** Tests only: nothing is registered any more. */
export function resetInvoiceComparisonForTests(): void {
  if (!inTest()) throw new Error('resetInvoiceComparisonForTests: only with APP_ENV=test');
  registered = null;
}
