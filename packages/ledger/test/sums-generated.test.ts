// @vitest-environment node
// Track T18R's KPI KP1 at arithmetic level: 1,000 generated ledgers, each summed here by date, give
// a balance sheet difference of 0, an income statement result equal to the balance sheet's result
// of the year, and a trial balance whose debits equal its credits; on 1,000 random ranges the full
// months and the edge days of `splitRange` hold exactly the lines of the range.
import { describe, expect, it } from 'vitest';
import {
  balanceSheet,
  checkEntry,
  incomeStatement,
  kindFitsReportLine,
  REPORT_LINES,
  type SumRow,
  splitRange,
  trialBalance,
} from '../src/index.ts';
import { int, random } from './helpers/random.ts';
import {
  dayNumber,
  dayText,
  fiscalYearEnd,
  type GeneratedLedger,
  generateLedgers,
  LEDGER_SEED,
} from './sums-generate.ts';

const LEDGERS = generateLedgers(LEDGER_SEED, 1000);

function ledgerAt(i: number): GeneratedLedger {
  return LEDGERS[i] as GeneratedLedger;
}

/** The sums per account of the lines of `ledger` whose entry date passes `keep`. */
function sumsOf(ledger: GeneratedLedger, keep: (date: string) => boolean): SumRow[] {
  const byAccount = new Map<string, SumRow>();
  for (const entry of ledger.entries) {
    if (!keep(entry.date)) continue;
    for (const line of entry.lines) {
      const found = byAccount.get(line.accountId);
      if (found === undefined) byAccount.set(line.accountId, { ...line });
      else {
        found.debit += line.debit;
        found.credit += line.credit;
      }
    }
  }
  return [...byAccount.values()].map(({ accountId, debit, credit }) => ({
    accountId,
    debit,
    credit,
  }));
}

type Summed = { upTo: SumRow[]; year: SumRow[]; earlier: SumRow[] };

const SUMMED: Summed[] = LEDGERS.map((ledger) => ({
  upTo: sumsOf(ledger, (d) => d <= ledger.at),
  year: sumsOf(ledger, (d) => d >= ledger.fiscalYearStart && d <= ledger.at),
  earlier: sumsOf(ledger, (d) => d < ledger.fiscalYearStart),
}));

function summedAt(i: number): Summed {
  return SUMMED[i] as Summed;
}

/** The first 20 indices below `count` where `holds` is false or throws. */
function failing(count: number, holds: (i: number) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < count && out.length < 20; i++) {
    let ok = false;
    try {
      ok = holds(i);
    } catch {
      ok = false;
    }
    if (!ok) out.push(i);
  }
  return out;
}

// 1,000 random ranges in all, each over the lines of one ledger: half short (up to 100 days),
// half long (up to three years), all inside the ledger's three calendar years.
const RANGES = (() => {
  const next = random(LEDGER_SEED + 1);
  return Array.from({ length: 1000 }, (_, k) => {
    const ledger = k % LEDGERS.length;
    const year = Number(ledgerAt(ledger).fiscalYearStart.slice(0, 4));
    const first = dayNumber(`${year - 1}-01-01`);
    const last = dayNumber(`${year + 1}-12-31`);
    const from = int(next, first, last);
    const length = next() < 0.5 ? int(next, 0, 100) : int(next, 0, last - first);
    return { ledger, from: dayText(from), to: dayText(Math.min(last, from + length)) };
  });
})();

/** `entry:line` keys of the lines of ledger `i` dated from `from` to `to`, sorted. */
function linesIn(i: number, keep: (date: string) => boolean): string[] {
  const out: string[] = [];
  ledgerAt(i).entries.forEach((entry, e) => {
    if (!keep(entry.date)) return;
    for (let l = 0; l < entry.lines.length; l++) out.push(`${e}:${l}`);
  });
  return out.sort();
}

describe('report arithmetic over 1,000 generated ledgers', () => {
  it('generates the same ledgers for one seed, as the step asks', { timeout: 30_000 }, () => {
    expect(LEDGERS).toHaveLength(1000);
    expect(generateLedgers(LEDGER_SEED, 50)).toEqual(LEDGERS.slice(0, 50));
    const after = LEDGERS.filter((l) => l.entries.some((e) => e.date > l.at)).length;
    expect(after).toBeGreaterThanOrEqual(334);
    expect(new Set(LEDGERS.map((l) => l.fiscalYearStart.slice(5, 7))).size).toBe(12);
    expect(
      failing(LEDGERS.length, (i) => {
        const { accounts, fiscalYearStart, at, entries } = ledgerAt(i);
        const year = Number(fiscalYearStart.slice(0, 4));
        const ids = new Set(accounts.map((a) => a.id));
        return (
          /^\d{4}-\d{2}-01$/.test(fiscalYearStart) &&
          fiscalYearStart <= at &&
          at <= fiscalYearEnd(fiscalYearStart) &&
          ids.size === accounts.length &&
          new Set(accounts.map((a) => a.number)).size === accounts.length &&
          accounts.every((a) => kindFitsReportLine(a.kind, a.reportLine)) &&
          REPORT_LINES.every((line) => accounts.some((a) => a.reportLine === line.key)) &&
          entries.length >= 10 &&
          entries.length <= 60 &&
          entries.every(
            (e) =>
              e.lines.length >= 2 &&
              e.lines.length <= 6 &&
              checkEntry(e.lines).length === 0 &&
              e.lines.every((l) => ids.has(l.accountId)) &&
              e.date >= `${year - 1}-01-01` &&
              e.date <= `${year + 1}-12-31`,
          )
        );
      }),
    ).toEqual([]);
  });

  it('gives every balance sheet a difference of 0', { timeout: 30_000 }, () => {
    expect(
      failing(LEDGERS.length, (i) => {
        const { upTo, year, earlier } = summedAt(i);
        return balanceSheet(ledgerAt(i).accounts, upTo, year, earlier).totals.difference === 0;
      }),
    ).toEqual([]);
  });

  it("gives an income statement result equal to the sheet's result of the year", {
    timeout: 30_000,
  }, () => {
    expect(
      failing(LEDGERS.length, (i) => {
        const { accounts } = ledgerAt(i);
        const { upTo, year, earlier } = summedAt(i);
        const sheet = balanceSheet(accounts, upTo, year, earlier);
        const result = (sums: SumRow[]) =>
          incomeStatement(accounts, sums).subtotals.find((s) => s.key === 'result')?.amount;
        return result(year) === sheet.resultOfYear && result(earlier) === sheet.resultEarlier;
      }),
    ).toEqual([]);
  });

  it('gives trial balances whose debits equal their credits', { timeout: 30_000 }, () => {
    expect(
      failing(LEDGERS.length, (i) => {
        const { accounts } = ledgerAt(i);
        const { year, earlier } = summedAt(i);
        const { rows, totals } = trialBalance(accounts, earlier, year);
        const all = trialBalance(accounts, earlier, year, { includeZero: true });
        return (
          totals.debit === totals.credit &&
          totals.opening === 0 &&
          totals.closing === 0 &&
          rows.every((r) => r.closing === r.opening + r.debit - r.credit) &&
          all.rows.length === accounts.length &&
          all.totals.debit === totals.debit
        );
      }),
    ).toEqual([]);
  });

  it('splits 1,000 random ranges into months and edges holding exactly their lines', {
    timeout: 30_000,
  }, () => {
    expect(RANGES).toHaveLength(1000);
    expect(RANGES.filter((r) => splitRange(r.from, r.to).months === null).length).toBeGreaterThan(
      50,
    );
    expect(
      RANGES.filter((r) => splitRange(r.from, r.to).edges.length === 2).length,
    ).toBeGreaterThan(50);
    expect(
      failing(RANGES.length, (k) => {
        const { ledger, from, to } = RANGES[k] as (typeof RANGES)[number];
        const { months, edges } = splitRange(from, to);
        const inMonths = (d: string) =>
          months !== null &&
          `${d.slice(0, 7)}-01` >= months.first &&
          `${d.slice(0, 7)}-01` <= months.last;
        const parts = [
          ...linesIn(ledger, inMonths),
          ...edges.flatMap((e) => linesIn(ledger, (d) => d >= e.from && d <= e.to)),
        ].sort();
        const expected = linesIn(ledger, (d) => d >= from && d <= to);
        // The days too: months and edges cover the range once, edges in date order.
        let days = edges.reduce((n, e) => n + dayNumber(e.to) - dayNumber(e.from) + 1, 0);
        if (months !== null) {
          // The 1st of the month after the last full month (31 days on from a 1st is in it).
          const after = `${dayText(dayNumber(months.last) + 31).slice(0, 7)}-01`;
          days += dayNumber(after) - dayNumber(months.first);
        }
        const ordered = edges.every(
          (e, n) => e.from <= e.to && (n === 0 || (edges[n - 1] as typeof e).to < e.from),
        );
        const outside = edges.every(
          (e) => !inMonths(e.from) && !inMonths(e.to) && e.from >= from && e.to <= to,
        );
        return (
          JSON.stringify(parts) === JSON.stringify(expected) &&
          days === dayNumber(to) - dayNumber(from) + 1 &&
          ordered &&
          outside &&
          edges.length <= 2
        );
      }),
    ).toEqual([]);
  });
});
