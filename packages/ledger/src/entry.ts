// Checks and transforms the lines of a journal entry. Amounts are whole minor units of one currency.

/** One line of a journal entry (amounts are whole minor units of one currency). */
export type EntryLine = {
  accountId: string;
  debit: number;
  credit: number;
  description?: string;
  costCenterId?: string | null;
  projectId?: string | null;
  partnerId?: string | null;
  vatNumber?: string | null;
  taxCode?: string | null;
  amountCurrency?: { amount: number; currency: string };
};

/** A refusal of an entry: where (`lines`, `lines.<i>`, `lines.<i>.debit`) and why. */
export type EntryIssue = {
  path: string;
  code:
    | 'no_lines'
    | 'too_many_lines'
    | 'line_empty'
    | 'line_both_sides'
    | 'line_negative'
    | 'out_of_range'
    | 'unbalanced';
};

/** The sums of an entry; `difference` is debit minus credit. */
export type EntryTotals = { debit: number; credit: number; difference: number };

const DEFAULT_MAX_LINES = 1000;

/** `value` when it is a number, else `NaN`: an amount that is not a number is never coerced. */
const num = (value: unknown): number => (typeof value === 'number' ? value : Number.NaN);

/** Checks the lines of an entry the way the database trigger does, in a fixed issue order. */
export function checkEntry(
  lines: readonly EntryLine[],
  opts?: { maxLines?: number },
): EntryIssue[] {
  const maxLines = opts?.maxLines ?? DEFAULT_MAX_LINES;
  if (lines.length === 0) return [{ path: 'lines', code: 'no_lines' }];
  if (lines.length > maxLines) return [{ path: 'lines', code: 'too_many_lines' }];

  const issues: EntryIssue[] = [];
  lines.forEach((line, i) => {
    let sideIssue = false;
    for (const side of ['debit', 'credit'] as const) {
      const value = line[side];
      if (!Number.isSafeInteger(value)) {
        issues.push({ path: `lines.${i}.${side}`, code: 'out_of_range' });
        sideIssue = true;
      } else if (value < 0) {
        issues.push({ path: `lines.${i}.${side}`, code: 'line_negative' });
        sideIssue = true;
      }
    }
    if (sideIssue) return;
    if (line.debit > 0 && line.credit > 0) {
      issues.push({ path: `lines.${i}`, code: 'line_both_sides' });
    } else if (line.debit === 0 && line.credit === 0) {
      issues.push({ path: `lines.${i}`, code: 'line_empty' });
    }
  });
  if (issues.length > 0) return issues;

  const totals = entryTotals(lines);
  if (!Number.isSafeInteger(totals.debit) || !Number.isSafeInteger(totals.credit)) {
    return [{ path: 'lines', code: 'out_of_range' }];
  }
  if (totals.debit !== totals.credit) return [{ path: 'lines', code: 'unbalanced' }];
  return [];
}

/**
 * The total debit, the total credit and their difference (debit minus credit). An amount that is
 * not a number makes the totals `NaN`, never a string.
 */
export function entryTotals(lines: readonly EntryLine[]): EntryTotals {
  let debit = 0;
  let credit = 0;
  for (const line of lines) {
    debit += num(line.debit);
    credit += num(line.credit);
  }
  return { debit, credit, difference: debit - credit };
}

/** New lines with debit and credit swapped, everything else kept; the input is not changed. */
export function reverseLines(lines: readonly EntryLine[]): EntryLine[] {
  return lines.map((line) => ({ ...line, debit: line.credit, credit: line.debit }));
}

/**
 * One line per account, dimensions, partner, VAT number and tax code (absent and `null` are the
 * same), in the order each key first appears, netted to one side; zero nets are dropped. An
 * amount that is not a number makes its group's sides `NaN`, so `checkEntry` refuses the result.
 */
export function mergeLines(lines: readonly EntryLine[]): EntryLine[] {
  const groups = new Map<string, { first: EntryLine; count: number; net: number }>();
  for (const line of lines) {
    const key = JSON.stringify([
      line.accountId,
      line.costCenterId ?? null,
      line.projectId ?? null,
      line.partnerId ?? null,
      line.vatNumber ?? null,
      line.taxCode ?? null,
    ]);
    const group = groups.get(key);
    const net = num(line.debit) - num(line.credit);
    if (group) {
      group.count += 1;
      group.net += net;
    } else {
      groups.set(key, { first: line, count: 1, net });
    }
  }
  const merged: EntryLine[] = [];
  for (const { first, count, net } of groups.values()) {
    if (net === 0) continue;
    const line: EntryLine = { ...first, debit: Math.max(net, 0), credit: Math.max(-net, 0) };
    if (count > 1) delete line.amountCurrency;
    merged.push(line);
  }
  return merged;
}
