// The invoice rule (design part 18, section 4.1 "Invoice rule"): a posted invoice or credit note,
// in base-currency minor units the server computed, becomes the lines of its journal entry. It
// books by account roles and tax codes, never by account numbers (D11).
import { type EntryLine, entryTotals, mergeLines, reverseLines } from '../entry.ts';
import type { AccountMap, RuleResult } from './types.ts';

/** A posted invoice or credit note in base-currency minor units (part 15, D14 balances it). */
export interface InvoicePostingInput {
  kind: 'invoice' | 'credit_note';
  customerId: string | null;
  buyerVatNumber: string | null;
  totalBase: number;
  lines: {
    netBase: number;
    taxCode: string;
    category: string;
    supply: 'goods' | 'services';
    revenueAccountId: string | null;
  }[];
  taxRows: { taxCode: string; category: string; taxableBase: number; taxBase: number }[];
}

type Party = { partnerId?: string; vatNumber?: string };

function assertSafe(value: number, path: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`invoiceEntry: ${path} is not a safe integer (${String(value)})`);
  }
}

/** The role a category books its revenue on before the general role of its supply. */
function specificRole(category: string): string | null {
  switch (category) {
    case 'K':
      return 'sales_goods_eu';
    case 'AE':
      return 'sales_services_eu';
    case 'G':
    case 'O':
      return 'sales_export';
    case 'E':
    case 'Z':
      return 'sales_exempt';
    default:
      return null;
  }
}

/** A line with `amount` on `side`; a negative amount goes to the other side as its absolute value. */
function sided(accountId: string, side: 'debit' | 'credit', amount: number): EntryLine {
  const onSide = Math.max(amount, 0);
  const onOther = Math.max(-amount, 0);
  return side === 'debit'
    ? { accountId, debit: onSide, credit: onOther }
    : { accountId, debit: onOther, credit: onSide };
}

/** The lines of the journal entry of a posted invoice or credit note, or why there are none. */
export function invoiceEntry(input: InvoicePostingInput, map: AccountMap): RuleResult {
  assertSafe(input.totalBase, 'totalBase');
  input.lines.forEach((line, i) => {
    assertSafe(line.netBase, `lines.${i}.netBase`);
  });
  input.taxRows.forEach((row, i) => {
    assertSafe(row.taxableBase, `taxRows.${i}.taxableBase`);
    assertSafe(row.taxBase, `taxRows.${i}.taxBase`);
  });

  const party: Party = {};
  if (input.customerId != null) party.partnerId = input.customerId;
  if (input.buyerVatNumber != null) party.vatNumber = input.buyerVatNumber;

  const receivables = map.role('receivables');
  if (receivables === null) {
    return { ok: false, issue: { code: 'account_missing', role: 'receivables' } };
  }
  const lines: EntryLine[] = [{ ...sided(receivables, 'debit', input.totalBase), ...party }];

  for (const line of input.lines) {
    let accountId = line.revenueAccountId;
    if (accountId === null) {
      const specific = specificRole(line.category);
      const general = line.supply === 'goods' ? 'sales_goods' : 'sales_services';
      accountId = (specific === null ? null : map.role(specific)) ?? map.role(general);
      if (accountId === null) {
        return { ok: false, issue: { code: 'account_missing', role: general } };
      }
    }
    lines.push({ ...sided(accountId, 'credit', line.netBase), ...party, taxCode: line.taxCode });
  }

  for (const row of input.taxRows) {
    if (row.taxBase === 0) continue;
    const accountId = map.taxAccount(row.taxCode, 'output') ?? map.role('output_vat');
    if (accountId === null) {
      return { ok: false, issue: { code: 'account_missing', taxCode: row.taxCode } };
    }
    lines.push({ ...sided(accountId, 'credit', row.taxBase), ...party, taxCode: row.taxCode });
  }

  const merged = mergeLines(input.kind === 'credit_note' ? reverseLines(lines) : lines);
  const { difference } = entryTotals(merged);
  if (difference !== 0) return { ok: false, issue: { code: 'source_unbalanced', difference } };
  return { ok: true, lines: merged };
}
