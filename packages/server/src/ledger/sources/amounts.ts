// The decisions of automatic posting that need no database (design part 18, sections 4.1, 4.3, D18
// and L4): the account map, the amounts of a payment, what a source does to the receivable and the
// closing lines. The sources read, call these and write. Amounts are whole minor units; a value
// that is not a safe integer throws `RangeError`; no input is changed.
import { type AccountMap, type EntryLine, type RuleIssue, settlementLine } from '@erp/ledger';
import { convertAmount } from '@erp/money';

/** The accounts of one tax code of the entity's pack (`tenant.ledger_tax_accounts`). */
export interface TaxAccountRow {
  taxCode: string;
  outputAccountId: string | null;
  inputAccountId: string | null;
  reverseOutputAccountId: string | null;
  reverseInputAccountId: string | null;
  salesAccountId: string | null;
}

export interface PostingAccounts extends AccountMap {
  salesAccount(taxCode: string): string | null;
}

/** The code whose row holds the accounts of every `OSS_<CC>_<ABBR>` code without its own. */
const OSS_FAMILY = 'OSS';

const TAX_COLUMNS = {
  output: 'outputAccountId',
  input: 'inputAccountId',
  reverseOutput: 'reverseOutputAccountId',
  reverseInput: 'reverseInputAccountId',
} as const;

/** The account map of the settings' roles (`null` when unmapped) and the pack's tax accounts. */
export function accountsFrom(
  roles: Readonly<Record<string, string | null>>,
  tax: readonly TaxAccountRow[],
): PostingAccounts {
  const rows = new Map(tax.map((row) => [row.taxCode, { ...row }]));
  const own = { ...roles };
  const column = (code: string, name: Exclude<keyof TaxAccountRow, 'taxCode'>): string | null =>
    rows.get(code)?.[name] ??
    (code.startsWith(`${OSS_FAMILY}_`) ? (rows.get(OSS_FAMILY)?.[name] ?? null) : null);
  return {
    role: (key) => (Object.hasOwn(own, key) ? (own[key] ?? null) : null),
    taxAccount: (taxCode, side) => column(taxCode, TAX_COLUMNS[side]),
    salesAccount: (taxCode) => column(taxCode, 'salesAccountId'),
  };
}

/** `value`, with `-0` as `0`. */
function integer(value: number, name: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} is not a safe integer (${String(value)})`);
  }
  return value === 0 ? 0 : value;
}

/**
 * The base-currency amounts of a payment, both positive: what reached the bank (at the payment
 * day's rate) and what it clears on the receivable (at the invoice's rate). A negative `amount` is
 * a refund. In the base currency both are the amount and no rate is needed.
 */
export function paymentAmounts(p: {
  amount: number;
  currency: string;
  base: string;
  dayRate: string | null;
  invoiceRate: string | null;
}):
  | { ok: true; bankBase: number; clearedBase: number; refund: boolean }
  | { ok: false; issue: 'no_rate' } {
  const amount = integer(p.amount, 'amount');
  const refund = amount < 0;
  const paid = Math.abs(amount);
  if (p.currency === p.base) return { ok: true, bankBase: paid, clearedBase: paid, refund };
  if (p.dayRate === null || p.invoiceRate === null) return { ok: false, issue: 'no_rate' };
  return {
    ok: true,
    bankBase: convertAmount(paid, p.currency, p.base, p.dayRate),
    clearedBase: convertAmount(paid, p.currency, p.base, p.invoiceRate),
    refund,
  };
}

/** What a source does to the invoice's receivable in base currency, debit positive. */
export function receivableEffect(
  s:
    | { kind: 'invoice' | 'credit_note'; totalBase: number }
    | { kind: 'payment'; clearedBase: number; refund: boolean },
): number {
  if (s.kind === 'payment') {
    const cleared = integer(s.clearedBase, 'clearedBase');
    return integer(s.refund ? cleared : -cleared, 'clearedBase');
  }
  const total = integer(s.totalBase, 'totalBase');
  return integer(s.kind === 'invoice' ? total : -total, 'totalBase');
}

/** One source of a document and what its posting row says (`missing`: it has none). */
export interface DocumentSource {
  source: string;
  sourceId: string;
  voided: boolean;
  state: 'posted' | 'failed' | 'skipped' | 'missing';
  issue: string;
  receivableBase: number;
}

/** Posted, or rounded to nothing: the source will add no more to the receivable. */
function isDone(s: DocumentSource): boolean {
  return s.state === 'posted' || (s.state === 'skipped' && s.issue === 'zero_total');
}

/**
 * Whether every other source is accounted for. A voided payment and its void (same `sourceId`)
 * are judged together: open only while the payment is posted and the void is not. `own` is being
 * posted now, so it counts as posted.
 */
function allAccounted(own: DocumentSource, others: readonly DocumentSource[]): boolean {
  const all: DocumentSource[] = [{ ...own, state: 'posted' }, ...others];
  const voided = new Set(
    all
      .filter((s) => s.source === 'payment_void' || (s.source === 'payment' && s.voided))
      .map((s) => s.sourceId),
  );
  const posted = (source: string, sourceId: string) =>
    all.some((s) => s.source === source && s.sourceId === sourceId && s.state === 'posted');
  for (const sourceId of voided) {
    if (posted('payment', sourceId) && !posted('payment_void', sourceId)) return false;
  }
  return others.every(
    (s) =>
      ((s.source === 'payment' || s.source === 'payment_void') && voided.has(s.sourceId)) ||
      isDone(s),
  );
}

/**
 * The closing lines of D18, for the posting of `own`: when the document's open amount is 0 and
 * every other source is accounted for, the lines that empty what is left on its receivable; else
 * none. Whoever posts last settles. `receivableBase` is the own effect plus that of the lines, so
 * the rows of a settled document sum to 0.
 */
export function settlement(
  d: {
    openAmount: number;
    own: DocumentSource;
    others: readonly DocumentSource[];
    customerId: string | null;
  },
  map: AccountMap,
): { ok: true; lines: EntryLine[]; receivableBase: number } | { ok: false; issue: RuleIssue } {
  const openAmount = integer(d.openAmount, 'openAmount');
  const own = integer(d.own.receivableBase, 'own.receivableBase');
  let left = own;
  d.others.forEach((s, i) => {
    const effect = integer(s.receivableBase, `others.${i}.receivableBase`);
    if (s.state === 'posted') left = integer(left + effect, 'the amount left');
  });
  if (openAmount !== 0 || left === 0 || !allAccounted(d.own, d.others)) {
    return { ok: true, lines: [], receivableBase: own };
  }
  const closing = settlementLine(left, map, d.customerId);
  if (!closing.ok) return closing;
  return {
    ok: true,
    lines: closing.lines,
    receivableBase: integer(own - left, 'receivableBase'),
  };
}

/** A rule's refusal as the `issue` and `detail` columns of a posting row hold it. */
export function issueOf(issue: RuleIssue): {
  issue: string;
  detail: Record<string, string | number>;
} {
  if (issue.code === 'source_unbalanced') {
    return { issue: issue.code, detail: { difference: issue.difference } };
  }
  const detail: Record<string, string | number> = {};
  if (issue.role !== undefined) detail.role = issue.role;
  if (issue.taxCode !== undefined) detail.taxCode = issue.taxCode;
  return { issue: issue.code, detail };
}
