// Number patterns (docs/design/part-07.md 2.27, 4.7; records.md §3.1). An auto-number field may
// carry `autoNumber.pattern`, such as `INV-{YYYY}-{seq:5}`: literal characters `[A-Za-z0-9 /_.-]`
// and the tokens `{YYYY}`, `{YY}`, `{MM}`, `{seq}` or `{seq:<1 to 12>}`, exactly one `seq` (5
// digits by default), at most 60 characters. A field counted per legal entity may also use
// `{ENTITY}` (the entity's code), `{FY}` and `{FYY}` (the label of its fiscal year, four digits or
// the last two; docs/design/part-14.md 4.6); a fiscal token never stands with a calendar token.
// Pure: `model/schema.ts` loads it in the browser, so it imports nothing.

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
  | { kind: 'ENTITY' }
  | { kind: 'FY' }
  | { kind: 'FYY' }
  | { kind: 'seq'; digits: number };

/** A pattern as `parsePattern` gives it. */
export interface NumberPattern {
  parts: PatternPart[];
  /**
   * What the counter restarts by: `month` when the pattern has `{MM}`, `year` when it has `{YYYY}`
   * or `{YY}`, `fiscal` when it has `{FY}` or `{FYY}`, otherwise `none`.
   */
  period: 'month' | 'year' | 'fiscal' | 'none';
}

/** The legal entity a number is taken for: what the tokens `{ENTITY}`, `{FY}` and `{FYY}` print. */
export interface PatternEntity {
  /** The entity's code at the time the number is taken. */
  code: string;
  /** The label of the entity's fiscal year of the day; only a pattern with a fiscal token reads it. */
  fiscalLabel?: number;
}

const LITERAL = /^[A-Za-z0-9 /_.-]+/;
const TOKEN = /^\{(YYYY|YY|MM|ENTITY|FYY|FY|seq(?::([1-9]|1[0-2]))?)\}/;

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
    if (name.startsWith('seq')) {
      seqs++;
      parts.push({
        kind: 'seq',
        digits: token[2] === undefined ? PATTERN_DIGITS_DEFAULT : Number(token[2]),
      });
    } else {
      parts.push({ kind: name as Exclude<PatternPart['kind'], 'text' | 'seq'> });
    }
    rest = rest.slice(token[0].length);
  }
  if (seqs !== 1) return null;
  const has = (kind: PatternPart['kind']) => parts.some((p) => p.kind === kind);
  const calendar = has('MM') ? 'month' : has('YYYY') || has('YY') ? 'year' : 'none';
  if (!has('FY') && !has('FYY')) return { parts, period: calendar };
  return calendar === 'none' ? { parts, period: 'fiscal' } : null;
}

/**
 * Whether a number of `pattern` can only be taken for a legal entity: it has `{ENTITY}`, `{FY}` or
 * `{FYY}`. Such a pattern needs `perFieldId` to be a `required` `legalEntity` field.
 */
export const patternNeedsEntity = (pattern: NumberPattern): boolean =>
  pattern.parts.some((p) => p.kind === 'ENTITY' || p.kind === 'FY' || p.kind === 'FYY');

/** The fiscal year label as four digits. */
function fiscalText(entity: PatternEntity | undefined): string {
  if (entity?.fiscalLabel === undefined) throw new Error('a fiscal pattern needs a fiscal year');
  return String(entity.fiscalLabel).padStart(4, '0');
}

/**
 * The period part of a counter scope for `day` (`YYYY-MM-DD`): `YYYY-MM` for a monthly pattern,
 * `YYYY` for a yearly one, `FY<label>` of `entity` for a fiscal one, otherwise empty.
 */
export function patternPeriod(pattern: NumberPattern, day: string, entity?: PatternEntity): string {
  if (pattern.period === 'fiscal') return `FY${fiscalText(entity)}`;
  if (pattern.period === 'month') return day.slice(0, 7);
  if (pattern.period === 'year') return day.slice(0, 4);
  return '';
}

/**
 * The number of `pattern` for `day` (`YYYY-MM-DD`) and the counter value `n`; `entity` is what a
 * pattern that needs one prints (`patternNeedsEntity`).
 */
export function formatPattern(
  pattern: NumberPattern,
  day: string,
  n: number,
  entity?: PatternEntity,
): string {
  const partOf = (p: PatternPart): string => {
    if (p.kind === 'text') return p.text;
    if (p.kind === 'YYYY') return day.slice(0, 4);
    if (p.kind === 'YY') return day.slice(2, 4);
    if (p.kind === 'MM') return day.slice(5, 7);
    if (p.kind === 'FY') return fiscalText(entity);
    if (p.kind === 'FYY') return fiscalText(entity).slice(-2);
    if (p.kind === 'ENTITY') {
      if (entity === undefined) throw new Error('the pattern needs a legal entity');
      return entity.code;
    }
    return String(n).padStart(p.digits, '0');
  };
  return pattern.parts.map(partOf).join('');
}
