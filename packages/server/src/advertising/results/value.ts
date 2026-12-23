/** The value a result names (Q41.1712): of a `won` one, in the account's currency. Never throws. */
import { convertAmount, isCurrency, type Rate } from '@erp/money';
import type { FieldValue } from '@erp/records';
import type { ResultKind } from './wire-shape.ts';

export interface MoneyValue {
  valueMinor: number;
  currency: string;
}

/** A whole amount of 0 or more in a known currency; anything else is no value. */
export function isMoneyValue(value: MoneyValue | null | undefined): value is MoneyValue {
  return (
    value !== null &&
    value !== undefined &&
    Number.isSafeInteger(value.valueMinor) &&
    value.valueMinor >= 0 &&
    typeof value.currency === 'string' &&
    isCurrency(value.currency)
  );
}

/** The value of a money field as a record holds it, also one below zero; null for no money. */
export function amountOf(value: FieldValue | null | undefined): MoneyValue | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return { valueMinor: value.amount, currency: value.currency };
}

export function resultValue(input: {
  kind: ResultKind;
  amount: MoneyValue | null;
  accountCurrency: string;
  /** From the amount's currency to the account's, of the day of the sale. */
  rate: Rate | null;
}): MoneyValue | null {
  const { kind, amount, accountCurrency, rate } = input;
  if (kind !== 'won' || !isMoneyValue(amount)) return null;
  if (typeof accountCurrency !== 'string' || !isCurrency(accountCurrency)) return null;
  if (amount.currency === accountCurrency) {
    return { valueMinor: amount.valueMinor, currency: accountCurrency };
  }
  if (rate === null || rate === undefined) return null;
  try {
    const valueMinor = convertAmount(amount.valueMinor, amount.currency, accountCurrency, rate);
    return { valueMinor, currency: accountCurrency };
  } catch {
    // No rate that can be read, or a result that is no safe integer.
    return null;
  }
}
