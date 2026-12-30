// The pure rules of posting (docs/design/part-18.md D7, D17, 4.2 "Server"): stored lines as
// `@erp/ledger` lines, the refusals of a posting, the system values copied onto each line and the
// header's totals. No database. Amounts are never rounded or coerced.
import {
  checkEntry,
  type EntryIssue,
  type EntryLine,
  entryTotals,
  type VatRole,
} from '@erp/ledger';
import type { FieldValue, Money, RecordRow, ValuesPatch } from '@erp/records';
import type { LedgerTypes } from './context.ts';

/** An account as posting reads it; `deleted` marks one a system read returns though removed. */
export type PostingAccount = RecordRow & { deleted?: boolean };

/** What posting knows of the entry's legal entity; `packId` is the pack applied to it. */
export interface PostingEntity {
  baseCurrency: string;
  archivedAt: string | null;
  packId: string | null;
}

export interface PostingIssue {
  path: string;
  code:
    | EntryIssue['code']
    | 'unknown_account'
    | 'inactive_account'
    | 'account_other_pack'
    | 'currency_mismatch'
    | 'archived_entity';
}

const SIDES = ['debit', 'credit'] as const;

/** A text value; an empty one is none. */
export const textOf = (value: FieldValue | undefined): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const isMoney = (value: FieldValue | undefined): value is Money =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A side without a value is 0; a value that is no money is `NaN`, so `checkEntry` refuses it. */
function amountOf(value: FieldValue | undefined): number {
  if (value === undefined) return 0;
  return isMoney(value) ? value.amount : Number.NaN;
}

/** The stored line rows as entry lines, in their order. */
export function entryLinesOf(types: LedgerTypes, rows: readonly RecordRow[]): EntryLine[] {
  const f = types.line.f;
  return rows.map(({ values }) => {
    const line: EntryLine = {
      accountId: textOf(values[f.account]) ?? '',
      debit: amountOf(values[f.debit]),
      credit: amountOf(values[f.credit]),
    };
    const description = textOf(values[f.description]);
    if (description !== undefined) line.description = description;
    const costCenterId = textOf(values[f.cost_center]);
    if (costCenterId !== undefined) line.costCenterId = costCenterId;
    const projectId = textOf(values[f.project]);
    if (projectId !== undefined) line.projectId = projectId;
    const partnerId = textOf(values[f.partner]);
    if (partnerId !== undefined) line.partnerId = partnerId;
    const vatNumber = textOf(values[f.vat_number]);
    if (vatNumber !== undefined) line.vatNumber = vatNumber;
    const taxCode = textOf(values[f.tax_code]);
    if (taxCode !== undefined) line.taxCode = taxCode;
    const foreign = f.amount_currency === undefined ? undefined : values[f.amount_currency];
    if (isMoney(foreign)) line.amountCurrency = foreign;
    return line;
  });
}

/**
 * Every reason the entry cannot be posted: `checkEntry`'s issues, then per line the account and
 * the currency, then the entity. The order is fixed.
 */
export function postingIssues(input: {
  types: LedgerTypes;
  lines: readonly RecordRow[];
  accounts: ReadonlyMap<string, PostingAccount>;
  entity: PostingEntity;
}): PostingIssue[] {
  const { types, lines, accounts, entity } = input;
  const issues: PostingIssue[] = [...checkEntry(entryLinesOf(types, lines))];
  const f = types.line.f;
  const a = types.account.f;
  lines.forEach(({ values }, i) => {
    const path = `lines.${i}.account`;
    const id = textOf(values[f.account]);
    const account = id === undefined ? undefined : accounts.get(id);
    if (!account || account.deleted) {
      issues.push({ path, code: 'unknown_account' });
    } else {
      if (account.values[a.active] !== true) issues.push({ path, code: 'inactive_account' });
      if (account.values[a.pack] !== entity.packId) {
        issues.push({ path, code: 'account_other_pack' });
      }
    }
    for (const side of SIDES) {
      const value = values[f[side]];
      if (isMoney(value) && value.currency !== entity.baseCurrency) {
        issues.push({ path: `lines.${i}.${side}`, code: 'currency_mismatch' });
      }
    }
  });
  if (entity.archivedAt !== null) {
    issues.push({ path: 'legal_entity', code: 'archived_entity' });
  }
  return issues;
}

/**
 * The VAT figure a line counts in (design D17): none without a tax code; the VAT accounts by their
 * report line, then income as a sales base and expense or asset as a purchase base.
 */
export function vatRoleOf(
  kind: string,
  reportLine: string,
  taxCode: string | null | undefined,
): VatRole | null {
  if (!taxCode) return null;
  if (reportLine === 'bs.vat.output') return 'sales_tax';
  if (reportLine === 'bs.vat.input') return 'purchase_tax';
  if (kind === 'income') return 'sales_base';
  if (kind === 'expense' || kind === 'asset') return 'purchase_base';
  return null;
}

/**
 * The system values each line gets at posting, by field id (design D7): the header's entity, day
 * and kind, the entry's number, `posted`, `balance` (debit minus credit) and `vat_role`. A value
 * of `null` clears the field. Call it only for lines that `postingIssues` accepts.
 */
export function lineCopies(input: {
  types: LedgerTypes;
  header: RecordRow;
  lines: readonly RecordRow[];
  accounts: ReadonlyMap<string, PostingAccount>;
  number: string;
  currency: string;
}): { id: string; values: ValuesPatch }[] {
  const { types, header, lines, accounts, number, currency } = input;
  const f = types.line.f;
  const h = types.entry.f;
  const a = types.account.f;
  const entryLines = entryLinesOf(types, lines);
  return lines.map((row, i) => {
    const line = entryLines[i] as EntryLine;
    const account = accounts.get(line.accountId);
    const vatRole = account
      ? vatRoleOf(
          textOf(account.values[a.kind]) ?? '',
          textOf(account.values[a.report_line]) ?? '',
          line.taxCode,
        )
      : null;
    return {
      id: row.id,
      values: {
        [f.legal_entity]: header.values[h.legal_entity] ?? null,
        [f.entry_date]: header.values[h.entry_date] ?? null,
        [f.entry_kind]: header.values[h.kind] ?? null,
        [f.entry_number]: number,
        [f.posted]: true,
        [f.balance]: { amount: line.debit - line.credit, currency },
        [f.vat_role]: vatRole,
      },
    };
  });
}

/** The header's currency and total (the debits, which equal the credits of a postable entry). */
export function headerTotals(
  lines: readonly EntryLine[],
  currency: string,
): { currency: string; total: Money } {
  return { currency, total: { amount: entryTotals(lines).debit, currency } };
}
