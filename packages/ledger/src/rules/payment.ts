// The payment rule (design part 18, section 4.1 "Payment rule" and D18): a recorded or refunded
// customer payment, in base-currency minor units the server computed, becomes the lines of its
// journal entry; the exchange difference between the bank amount (at the payment day's rate) and
// the receivable cleared (at the invoice's rate) goes to `fx_gain` or `fx_loss`. `settlementLine`
// empties the cents rounding leaves on a receivable after several part-payments.
import { type EntryLine, mergeLines, reverseLines } from '../entry.ts';
import type { AccountMap, RuleResult } from './types.ts';

/** A recorded or refunded payment; amounts are positive base-currency minor units. */
export interface PaymentPostingInput {
  method: 'bank' | 'card' | 'cash' | 'other';
  bankBase: number;
  clearedBase: number;
  customerId: string | null;
  /** A refund swaps every side. */
  refund: boolean;
}

const METHOD_ROLES: Record<PaymentPostingInput['method'], string> = {
  bank: 'bank',
  card: 'card',
  cash: 'cash',
  other: 'other_payment',
};

function assertAmount(value: number, path: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(
      `paymentEntry: ${path} is not a safe integer of at least 0 (${String(value)})`,
    );
  }
}

function missing(role: string): RuleResult {
  return { ok: false, issue: { code: 'account_missing', role } };
}

/** The partner of a receivable line: the key only when there is a customer. */
function partner(customerId: string | null): { partnerId?: string } {
  return customerId === null ? {} : { partnerId: customerId };
}

/** The lines of the journal entry of a recorded or refunded payment, or why there are none. */
export function paymentEntry(input: PaymentPostingInput, map: AccountMap): RuleResult {
  assertAmount(input.bankBase, 'bankBase');
  assertAmount(input.clearedBase, 'clearedBase');
  if (input.bankBase === 0 && input.clearedBase === 0) {
    throw new RangeError('paymentEntry: bankBase and clearedBase are both 0');
  }

  if (!Object.hasOwn(METHOD_ROLES, input.method)) {
    throw new RangeError('paymentEntry: method is not one of bank, card, cash, other');
  }
  const methodRole = METHOD_ROLES[input.method];
  const methodAccount = map.role(methodRole);
  if (methodAccount === null) return missing(methodRole);
  const receivables = map.role('receivables');
  if (receivables === null) return missing('receivables');

  const difference = input.bankBase - input.clearedBase;
  let fxAccount: string | null = null;
  if (difference !== 0) {
    const fxRole = difference > 0 ? 'fx_gain' : 'fx_loss';
    fxAccount = map.role(fxRole);
    if (fxAccount === null) return missing(fxRole);
  }

  const lines: EntryLine[] = [
    { accountId: methodAccount, debit: input.bankBase, credit: 0 },
    {
      accountId: receivables,
      debit: 0,
      credit: input.clearedBase,
      ...partner(input.customerId),
    },
  ];
  if (fxAccount !== null) {
    lines.push(
      difference > 0
        ? { accountId: fxAccount, debit: 0, credit: difference }
        : { accountId: fxAccount, debit: -difference, credit: 0 },
    );
  }
  return { ok: true, lines: mergeLines(input.refund ? reverseLines(lines) : lines) };
}

/**
 * The closing lines that bring what is left on an invoice's receivable (base currency, debit
 * positive: the customer still owes it) to zero, against `fx_loss` (left above 0) or `fx_gain`
 * (left below 0). The receivable line carries `customerId` as its partner when not null.
 */
export function settlementLine(
  receivableLeft: number,
  map: AccountMap,
  customerId: string | null = null,
): RuleResult {
  if (!Number.isSafeInteger(receivableLeft)) {
    throw new RangeError(
      `settlementLine: receivableLeft is not a safe integer (${String(receivableLeft)})`,
    );
  }
  if (receivableLeft === 0) return { ok: true, lines: [] };

  const receivables = map.role('receivables');
  if (receivables === null) return missing('receivables');
  const fxRole = receivableLeft > 0 ? 'fx_loss' : 'fx_gain';
  const fxAccount = map.role(fxRole);
  if (fxAccount === null) return missing(fxRole);

  const amount = Math.abs(receivableLeft);
  if (receivableLeft > 0) {
    return {
      ok: true,
      lines: [
        { accountId: receivables, debit: 0, credit: amount, ...partner(customerId) },
        { accountId: fxAccount, debit: amount, credit: 0 },
      ],
    };
  }
  return {
    ok: true,
    lines: [
      { accountId: receivables, debit: amount, credit: 0, ...partner(customerId) },
      { accountId: fxAccount, debit: 0, credit: amount },
    ],
  };
}
