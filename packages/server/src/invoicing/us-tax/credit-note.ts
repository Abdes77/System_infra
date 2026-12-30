// The amounts of a credit note of a provider invoice (T15US04a). Pure. The document's tax comes
// from `creditLine`; every base amount has its own rest, so that the credits of an invoice never
// pass what it was posted with and end at 0 with the figure they are the base of.
import { convertAmount } from '@erp/money';
import {
  amountOf,
  documentRate,
  documentTotals,
  type ProviderDocument,
  type ProviderRow,
  sumOf,
} from './amounts.ts';
import type { UsTaxCategory, UsTaxCode } from './answer.ts';
import { creditLine } from './credit.ts';
import { keyOnLine, twinsInKeyOrder } from './keys.ts';

export interface PostedLine {
  lineId: string;
  net: number;
  netBase: number;
  tax: number;
  taxCode: UsTaxCode;
  category: UsTaxCategory;
  rate: string;
}

export interface CreditedLine {
  lineId: string;
  net: number;
  netBase: number;
  tax: number;
}

export interface CreditedRow {
  key: string;
  taxable: number;
  tax: number;
  taxableBase: number;
  taxBase: number;
}

export interface CreditPart {
  /** the credit note's own line */
  lineId: string;
  creditsLineId: string | null;
  net: number;
}

export type CreditNoteLine = PostedLine & { creditsLineId: string };

export interface CreditNoteInput {
  /** as posted */
  invoice: { lines: readonly PostedLine[]; rows: readonly ProviderRow[] };
  /** all posted credit notes of the invoice, by the invoice's line ids and row keys */
  credited: { lines: readonly CreditedLine[]; rows: readonly CreditedRow[] };
  parts: readonly CreditPart[];
  from: string;
  to: string;
  /** the invoice's */
  exchangeRate: string;
}

export interface CreditNoteIssue {
  lineId: string | null;
  code: 'credit_line_unknown' | 'credit_exceeds_line' | 'credit_not_positive' | 'credit_exceeds';
}

export type CreditNoteResult =
  | { ok: true; document: ProviderDocument<CreditNoteLine>; complete: boolean }
  | { ok: false; issues: CreditNoteIssue[] };

/** What has been credited of one line or row, each figure of the document beside its base. */
interface LineSoFar {
  net: number;
  netBase: number;
  tax: number;
}
type RowSoFar = Omit<CreditedRow, 'key'>;

const sameSign = (part: number, left: number) =>
  left < 0 ? part <= 0 && part >= left : part >= 0 && part <= left;

export function creditProviderInvoice({
  invoice,
  credited,
  parts,
  from,
  to,
  exchangeRate,
}: CreditNoteInput): CreditNoteResult {
  const rate = documentRate(from, to, exchangeRate);
  const posted = new Map(invoice.lines.map((l) => [l.lineId, l]));
  if (posted.size !== invoice.lines.length) {
    throw new RangeError('tax credit: a line of the invoice is given twice');
  }
  if (new Set(parts.map((p) => p.lineId)).size !== parts.length) {
    throw new RangeError('tax credit: a line of the credit note is given twice');
  }
  const lineSoFar = new Map<string, LineSoFar>(
    invoice.lines.map((l) => [l.lineId, { net: 0, netBase: 0, tax: 0 }]),
  );
  const rowSoFar = new Map<string, RowSoFar>();
  for (const row of invoice.rows) {
    if (!posted.has(row.lineId) || rowSoFar.has(row.key)) {
      throw new RangeError('tax credit: the rows are not those of the invoice');
    }
    rowSoFar.set(row.key, { taxable: 0, tax: 0, taxableBase: 0, taxBase: 0 });
  }

  function addLine(lineId: string, by: LineSoFar): void {
    const so = lineSoFar.get(lineId);
    if (!so) throw new RangeError('tax credit: a credited line is not of the invoice');
    so.net = sumOf([so.net, by.net]);
    so.netBase = sumOf([so.netBase, by.netBase]);
    so.tax = sumOf([so.tax, by.tax]);
  }
  function addRow(key: string, by: RowSoFar): void {
    const so = rowSoFar.get(key);
    if (!so) throw new RangeError('tax credit: a credited row is not of the invoice');
    so.taxable = sumOf([so.taxable, by.taxable]);
    so.tax = sumOf([so.tax, by.tax]);
    so.taxableBase = sumOf([so.taxableBase, by.taxableBase]);
    so.taxBase = sumOf([so.taxBase, by.taxBase]);
  }
  for (const line of credited.lines) addLine(line.lineId, line);
  for (const row of credited.rows) addRow(row.key, row);

  /**
   * The base of `now` out of a figure posted as `figure` with the base `base`: all that is left of
   * the base when all that is left of the figure is credited, else the converted amount, at most
   * what is left of the base.
   */
  function baseOf(now: number, figure: number, done: number, base: number, baseDone: number) {
    const left = sumOf([base, 0 - baseDone]);
    if (now === sumOf([figure, 0 - done])) return left;
    const converted = convertAmount(now, from, to, rate);
    const size = Math.min(Math.abs(converted), Math.abs(left));
    return amountOf(now < 0 ? 0 - size : size);
  }

  // The credit note's rows are written in this order, and their keys are read back from it.
  const invoiceRows = twinsInKeyOrder(invoice.rows);
  const lines: CreditNoteLine[] = [];
  const rows: ProviderRow[] = [];
  const issues: CreditNoteIssue[] = [];
  for (const part of parts) {
    const amount = amountOf(part.net);
    const line = part.creditsLineId === null ? undefined : posted.get(part.creditsLineId);
    const so = line && lineSoFar.get(line.lineId);
    if (!line || !so) {
      issues.push({ lineId: part.lineId, code: 'credit_line_unknown' });
      continue;
    }
    // Checked here: `creditLine` throws for the wrong sign.
    const refused = { lineId: part.lineId, code: 'credit_exceeds_line' as const };
    if (!sameSign(amount, sumOf([line.net, 0 - so.net]))) {
      issues.push(refused);
      continue;
    }
    const own = invoiceRows.filter((r) => r.lineId === line.lineId);
    const result = creditLine({
      net: line.net,
      tax: line.tax,
      rows: own.map((r) => ({ key: r.key, taxable: r.taxable, tax: r.tax })),
      credited: {
        net: so.net,
        tax: so.tax,
        rows: own.map((r) => {
          const done = rowSoFar.get(r.key) as RowSoFar;
          return { key: r.key, taxable: done.taxable, tax: done.tax };
        }),
      },
      amount,
    });
    if (!result.ok) {
      issues.push(refused);
      continue;
    }

    const netBase = baseOf(amount, line.net, so.net, line.netBase, so.netBase);
    lines.push({
      lineId: part.lineId,
      creditsLineId: line.lineId,
      net: amount,
      netBase,
      tax: result.tax,
      taxCode: line.taxCode,
      category: line.category,
      rate: line.rate,
    });
    for (const now of result.rows) {
      const row = own.find((r) => r.key === now.key) as ProviderRow;
      const done = rowSoFar.get(row.key) as RowSoFar;
      const taxableBase = baseOf(
        now.taxable,
        row.taxable,
        done.taxable,
        row.taxableBase,
        done.taxableBase,
      );
      const taxBase = baseOf(now.tax, row.tax, done.tax, row.taxBase, done.taxBase);
      rows.push({
        ...row,
        key: keyOnLine(row.key, line.lineId, part.lineId),
        lineId: part.lineId,
        taxable: now.taxable,
        tax: now.tax,
        taxableBase,
        taxBase,
      });
      addRow(row.key, { taxable: now.taxable, tax: now.tax, taxableBase, taxBase });
    }
    addLine(line.lineId, { net: amount, netBase, tax: result.tax });
  }
  if (issues.length > 0) return { ok: false, issues };

  const totals = documentTotals(lines, rows);
  const invoiceTotal = sumOf(invoice.lines.flatMap((l) => [l.net, l.tax]));
  if (totals.total < 0 || (totals.total === 0 && invoiceTotal !== 0)) {
    return { ok: false, issues: [{ lineId: null, code: 'credit_not_positive' }] };
  }
  // `lineSoFar` holds the posted credit notes and this one.
  const allCredits = sumOf([...lineSoFar.values()].flatMap((so) => [so.net, so.tax]));
  if (allCredits > invoiceTotal) {
    return { ok: false, issues: [{ lineId: null, code: 'credit_exceeds' }] };
  }
  return {
    ok: true,
    document: { lines, rows, totals },
    complete: invoice.lines.every((l) => lineSoFar.get(l.lineId)?.net === l.net),
  };
}
