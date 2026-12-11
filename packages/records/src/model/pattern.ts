// Number patterns (docs/design/part-07.md 2.27, 4.7; records.md §3.1). An auto-number field may
// carry `autoNumber.pattern`, such as `INV-{YYYY}-{seq:5}`: literal characters `[A-Za-z0-9 /_.-]`
// and the tokens `{YYYY}`, `{YY}`, `{MM}`, `{seq}` or `{seq:<1 to 12>}`, exactly one `seq` (5
// digits by default), at most 60 characters. Pure: `model/schema.ts` loads it in the browser, so it
// imports no database package.

/** The longest pattern. */
export const PATTERN_MAX = 60;
/** The digits of `{seq}` without a width. */
export const PATTERN_DIGITS_DEFAULT = 5;

/** One part of a parsed pattern, in its order. */
export type PatternPart =
  | { kind: 'text'; text: string }
  | { kind: 'YYYY' }
  | { kind: 'YY' }
  | { kind: 'MM' }
  | { kind: 'seq'; digits: number };

/** A pattern as `parsePattern` gives it. */
export interface NumberPattern {
  parts: PatternPart[];
  /**
   * What the counter restarts by: `month` when the pattern has `{MM}`, `year` when it has `{YYYY}`
   * or `{YY}`, otherwise `none`.
   */
  period: 'month' | 'year' | 'none';
}

const LITERAL = /^[A-Za-z0-9 /_.-]+/;
const TOKEN = /^\{(YYYY|YY|MM|seq(?::([1-9]|1[0-2]))?)\}/;

/** `text` as a number pattern, or null when it is no pattern (anything outside the rule above). */
export function parsePattern(text: unknown): NumberPattern | null {
  if (typeof text !== 'string' || text.length === 0 || text.length > PATTERN_MAX) return null;
  const parts: PatternPart[] = [];
  let seqs = 0;
  let rest = text;
  while (rest.length > 0) {
    const literal = LITERAL.exec(rest);
    if (literal) {
      parts.push({ kind: 'text', text: literal[0] });
      rest = rest.slice(literal[0].length);
      continue;
    }
    const token = TOKEN.exec(rest);
    if (!token) return null;
    const name = token[1] as string;
    if (name === 'YYYY' || name === 'YY' || name === 'MM') {
      parts.push({ kind: name });
    } else {
      seqs++;
      parts.push({
        kind: 'seq',
        digits: token[2] === undefined ? PATTERN_DIGITS_DEFAULT : Number(token[2]),
      });
    }
    rest = rest.slice(token[0].length);
  }
  if (seqs !== 1) return null;
  const has = (kind: PatternPart['kind']) => parts.some((p) => p.kind === kind);
  const period = has('MM') ? 'month' : has('YYYY') || has('YY') ? 'year' : 'none';
  return { parts, period };
}

/**
 * The period part of a counter scope for `day` (`YYYY-MM-DD`): `YYYY-MM` for a monthly pattern,
 * `YYYY` for a yearly one, otherwise empty.
 */
export function patternPeriod(pattern: NumberPattern, day: string): string {
  if (pattern.period === 'month') return day.slice(0, 7);
  if (pattern.period === 'year') return day.slice(0, 4);
  return '';
}

/** The number of `pattern` for `day` (`YYYY-MM-DD`) and the counter value `n`. */
export function formatPattern(pattern: NumberPattern, day: string, n: number): string {
  const partOf = (p: PatternPart): string => {
    if (p.kind === 'text') return p.text;
    if (p.kind === 'YYYY') return day.slice(0, 4);
    if (p.kind === 'YY') return day.slice(2, 4);
    if (p.kind === 'MM') return day.slice(5, 7);
    return String(n).padStart(p.digits, '0');
  };
  return pattern.parts.map(partOf).join('');
}
