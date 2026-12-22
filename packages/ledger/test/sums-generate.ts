// Generated ledgers for the report arithmetic (track T18R's KPI KP1): repeatable for one seed.
// Each ledger has one or two accounts on every report line (a kind the line allows), a fiscal year
// starting on the 1st of any month between 2019 and 2030, a report day `at` inside that fiscal
// year, and 10 to 60 balanced entries of 2 to 6 lines dated over the three calendar years around
// the fiscal year's start (the year before, its year and the year after), so entries fall before
// the fiscal year, inside it up to `at`, and after `at`.
import { type EntryLine, type LedgerAccount, REPORT_LINES } from '../src/index.ts';
import { int, pick, random } from './helpers/random.ts';

export type GeneratedLedger = {
  accounts: LedgerAccount[];
  fiscalYearStart: string;
  at: string;
  entries: { date: string; lines: EntryLine[] }[];
};

export const LEDGER_SEED = 180_606;

const DAY_MS = 86_400_000;

/** Days since 1970-01-01 of a `YYYY-MM-DD` day (UTC). */
export function dayNumber(day: string): number {
  return (
    Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) /
    DAY_MS
  );
}

/** The `YYYY-MM-DD` day of a day number (UTC). */
export function dayText(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** The last day of the fiscal year starting on `start` (twelve months, minus one day). */
export function fiscalYearEnd(start: string): string {
  const year = Number(start.slice(0, 4));
  const month = Number(start.slice(5, 7));
  return dayText(Date.UTC(year + 1, month - 1, 1) / DAY_MS - 1);
}

function shuffle<T>(next: () => number, list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = int(next, 0, i);
    const t = list[i] as T;
    list[i] = list[j] as T;
    list[j] = t;
  }
  return list;
}

function accountsOf(next: () => number): LedgerAccount[] {
  const accounts: LedgerAccount[] = [];
  REPORT_LINES.forEach((line, i) => {
    const count = int(next, 1, 2);
    for (let j = 0; j < count; j++) {
      // Unique by construction; some numbers get a suffix so plain string order matters.
      const base = String(1000 + i * 100 + j * 10 + int(next, 0, 9));
      const number = next() < 0.2 ? `${base}.${int(next, 1, 9)}` : base;
      accounts.push({
        id: `acc-${number}`,
        number,
        name:
          next() < 0.5 ? `Account ${number}` : { en: `Account ${number}`, sv: `Konto ${number}` },
        kind: pick(next, line.kinds),
        reportLine: line.key,
      });
    }
  });
  return shuffle(next, accounts);
}

/** `total` split into `parts` amounts of at least 1 each. */
function split(next: () => number, total: number, parts: number): number[] {
  const weights = Array.from({ length: parts }, () => int(next, 1, 100));
  const sum = weights.reduce((a, b) => a + b, 0);
  const rest = total - parts;
  const out = weights.map((w) => 1 + Math.floor((rest * w) / sum));
  const used = out.reduce((a, b) => a + b, 0);
  out[parts - 1] = (out[parts - 1] as number) + total - used;
  return out;
}

function entryLines(next: () => number, accounts: readonly LedgerAccount[]): EntryLine[] {
  const count = int(next, 2, 6);
  const debits = int(next, 1, count - 1);
  const debitAmounts = Array.from({ length: debits }, () =>
    next() < 0.05 ? int(next, 1_000_000_000, 9_000_000_000) : int(next, 5, 2_000_000),
  );
  const total = debitAmounts.reduce((a, b) => a + b, 0);
  const lines: EntryLine[] = [
    ...debitAmounts.map((debit) => ({ accountId: pick(next, accounts).id, debit, credit: 0 })),
    ...split(next, total, count - debits).map((credit) => ({
      accountId: pick(next, accounts).id,
      debit: 0,
      credit,
    })),
  ];
  return shuffle(next, lines);
}

function ledgerOf(next: () => number): GeneratedLedger {
  const accounts = accountsOf(next);
  const year = int(next, 2019, 2030);
  const month = int(next, 1, 12);
  const fiscalYearStart = `${year}-${String(month).padStart(2, '0')}-01`;
  const startDay = dayNumber(fiscalYearStart);
  const endDay = dayNumber(fiscalYearEnd(fiscalYearStart));
  const at = dayText(int(next, startDay, endDay));
  const first = dayNumber(`${year - 1}-01-01`);
  const last = dayNumber(`${year + 1}-12-31`);
  const count = int(next, 10, 60);
  const entries = Array.from({ length: count }, () => ({
    date: dayText(int(next, first, last)),
    lines: entryLines(next, accounts),
  }));
  entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { accounts, fiscalYearStart, at, entries };
}

/** `count` ledgers; the same seed always gives the same ledgers, and a longer run starts alike. */
export function generateLedgers(seed: number, count: number): GeneratedLedger[] {
  const next = random(seed);
  return Array.from({ length: count }, () => ledgerOf(next));
}
