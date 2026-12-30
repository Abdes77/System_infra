// The provider's answer as the invoice's line results and tax rows (T15US02; SPEC Q15.132).
// Pure. The tax is always the provider's figure, never recomputed; an answer that does not fit
// the plan or does not add up is refused whole, never patched.
import { roundHalfAway } from '@erp/money';
import {
  normalizeTaxRate,
  type TaxBreakdownEntry,
  type TaxCalcLine,
} from '../../adapters/tax-provider.ts';
import type { UsTaxIssue, UsTaxLine, UsTaxPlan } from './plan.ts';

export type UsTaxCode = 'US_ST' | 'US_EX' | 'US_NT';
export type UsTaxCategory = 'S' | 'E' | 'O';

/** One stored tax row: of one line, so that a credit note knows each line's tax. */
export interface UsTaxRow {
  /** unique in the document */
  key: string;
  lineId: string;
  taxCode: UsTaxCode;
  category: UsTaxCategory;
  /** a percent with at most 4 decimals */
  rate: string;
  taxable: number;
  tax: number;
  level: TaxBreakdownEntry['level'] | null;
  region: string | null;
  name: string | null;
  code: string | null;
  reason: string | null;
}

export interface UsTaxLineResult {
  lineId: string;
  taxCode: UsTaxCode;
  category: UsTaxCategory;
  rate: string;
  tax: number;
  reason: string;
}

export type UsTaxResult =
  | { ok: true; lines: UsTaxLineResult[]; rows: UsTaxRow[]; taxTotal: number }
  | { ok: false; issues: UsTaxIssue[] };

/** A rate as an integer of millionths of a percent, or null when it is no percent text. */
function millionths(text: string): bigint | null {
  const rate = normalizeTaxRate(text);
  if (rate === null) return null;
  const [whole = '0', fraction = ''] = rate.split('.');
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
}

/** 100 per cent in millionths. */
const MAX_RATE = 100_000_000n;

/** Millionths of a percent as a percent text with at most 4 decimals, half up (`numeric(7,4)`). */
function storedRate(scaled: bigint): string {
  const units = roundHalfAway(scaled, 100n);
  const fraction = String(units % 10_000n)
    .padStart(4, '0')
    .replace(/0+$/, '');
  return fraction === '' ? String(units / 10_000n) : `${units / 10_000n}.${fraction}`;
}

const isAmount = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;

type Entry = Omit<TaxBreakdownEntry, 'name'> & { name: string | null; scaled: bigint };

/** The most a text field holds, and what none does: a line break, a control character. */
const TEXT_MAX = 500;
const UNSTORABLE = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u;

/** Marks that turn the direction of the text around them: in a name they reorder a line of the page. */
const DIRECTION = /\p{Bidi_Control}/gu;

/**
 * The texts of an entry as a field stores them: without marks of direction and without white space at
 * the ends, an empty one as null. The key of a row is made of them and read back from the stored row, so both must be the same.
 * Null when one cannot be stored as it is.
 */
function textsOf({
  region,
  name,
  code,
  reason,
}: TaxBreakdownEntry): Pick<Entry, 'region' | 'name' | 'code' | 'reason'> | null {
  const stored = (text: string | null) => text?.replace(DIRECTION, '').trim() || null;
  const texts = {
    region: stored(region),
    name: stored(name),
    code: stored(code),
    reason: stored(reason),
  };
  const fit = Object.values(texts).every(
    (text) => text === null || (text.length <= TEXT_MAX && !UNSTORABLE.test(text)),
  );
  return fit ? texts : null;
}

/** The entries of a line with their rates read, or null when the line does not add up. */
function readEntries(line: TaxCalcLine): Entry[] | null {
  if (!isAmount(line.tax)) return null;
  const entries: Entry[] = [];
  let sum = 0;
  for (const entry of line.breakdown) {
    const scaled = millionths(entry.rate);
    if (scaled === null || !isAmount(entry.tax) || !isAmount(entry.taxable)) return null;
    const texts = textsOf(entry);
    if (texts === null) return null;
    // Tax without a taxed amount or a rate belongs to no row.
    if (entry.tax > 0 && (entry.taxable === 0 || scaled === 0n)) return null;
    // A rate is at most 100, so a tax above what it was taken of is no tax: refused, never charged.
    if (entry.tax > entry.taxable) return null;
    sum += entry.tax;
    entries.push({ ...entry, ...texts, scaled });
  }
  // All rates of a line together too: beyond this no column holds them, and none exists.
  if (entries.reduce((all, { scaled }) => all + scaled, 0n) > MAX_RATE) return null;
  return sum === line.tax ? entries : null;
}

/** The answer's lines by line id, or null when the answer is not the plan's or does not add up. */
function readAnswer(
  plan: UsTaxPlan,
  answer: { totalTax: number; lines: readonly TaxCalcLine[] },
): Map<string, { tax: number; entries: Entry[] }> | null {
  const asked = new Set(plan.provider.map((line) => line.lineId));
  const out = new Map<string, { tax: number; entries: Entry[] }>();
  let total = 0;
  for (const line of answer.lines) {
    const entries = readEntries(line);
    if (!entries || !asked.has(line.reference) || out.has(line.reference)) return null;
    out.set(line.reference, { tax: line.tax, entries });
    total += line.tax;
  }
  return out.size === asked.size && total === answer.totalTax ? out : null;
}

export function applyAnswer(
  plan: UsTaxPlan,
  lines: readonly Pick<UsTaxLine, 'id' | 'net'>[],
  answer: { totalTax: number; lines: readonly TaxCalcLine[] },
): UsTaxResult {
  const answered = readAnswer(plan, answer);
  if (!answered) {
    return { ok: false, issues: [{ lineId: null, field: 'lines', code: 'answer_mismatch' }] };
  }
  const none = new Map(plan.none.map((line) => [line.lineId, line.reason]));
  const results: UsTaxLineResult[] = [];
  const rows: UsTaxRow[] = [];
  const keys = new Set<string>();

  function addRow(
    lineId: string,
    at: Entry | undefined,
    row: Pick<UsTaxRow, 'taxCode' | 'category' | 'rate' | 'taxable' | 'tax' | 'reason'>,
  ): void {
    const stem = at
      ? `${lineId}:${at.level}:${at.region ?? ''}:${at.code ?? at.name ?? ''}`
      : lineId;
    let key = stem;
    for (let n = 2; keys.has(key); n++) key = `${stem}:${n}`;
    keys.add(key);
    rows.push({
      key,
      lineId,
      ...row,
      level: at?.level ?? null,
      region: at?.region ?? null,
      name: at?.name ?? null,
      code: at?.code ?? null,
    });
  }

  for (const line of lines) {
    const noTax = none.get(line.id);
    if (noTax !== undefined) {
      const head = { taxCode: 'US_NT', category: 'O', rate: '0' } as const;
      results.push({ lineId: line.id, ...head, tax: 0, reason: noTax });
      addRow(line.id, undefined, { ...head, taxable: line.net, tax: 0, reason: noTax });
      continue;
    }
    const got = answered.get(line.id);
    // A line of the invoice the plan does not know: the caller planned other lines.
    if (!got) throw new TypeError('applyAnswer: a line is not part of the plan');
    const taxed = got.entries.filter((e) => e.taxable > 0 && e.scaled > 0n);
    if (taxed.length > 0) {
      const head = { taxCode: 'US_ST', category: 'S' } as const;
      const rate = storedRate(taxed.reduce((sum, e) => sum + e.scaled, 0n));
      results.push({ lineId: line.id, ...head, rate, tax: got.tax, reason: 'us_destination' });
      for (const e of taxed) {
        addRow(line.id, e, {
          ...head,
          rate: storedRate(e.scaled),
          taxable: e.taxable,
          tax: e.tax,
          reason: e.reason,
        });
      }
      continue;
    }
    // Nothing taxed: one row, at the state the provider answered for.
    const at = got.entries.find((e) => e.level === 'state') ?? got.entries[0];
    const head = { taxCode: 'US_EX', category: 'E', rate: '0' } as const;
    const reason = at?.reason ?? null;
    results.push({ lineId: line.id, ...head, tax: 0, reason: reason ?? 'us_destination' });
    addRow(line.id, at, { ...head, taxable: line.net, tax: 0, reason });
  }

  // A planned line the caller left out (or gave twice): the lines would not add up to the total.
  if (results.length !== plan.provider.length + plan.none.length) {
    throw new TypeError('applyAnswer: the lines are not those of the plan');
  }
  return { ok: true, lines: results, rows, taxTotal: answer.totalTax };
}
