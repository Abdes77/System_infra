// The checker of ad texts (Q41.306, design part 41, 14.7). Pure and deterministic; it throws for no
// string.
//
// The frame: `checkAdText` refuses a platform, kind or language it has no rules for, then runs two
// lists and sorts what they found. A new rule is a function added to one of the lists; nothing else
// changes.
// - LINE_CHECKS: `(line, context) => Found[]`, called once for each line of each field. The frame
//   adds the field and the index.
// - TEXT_CHECKS: `(context) => TextIssue[]`, called once, for rules over several lines or fields.
//   They name the field and the index themselves.
// A check gives its issues in any order, with UTF-16 offsets that do not split a surrogate pair.
import { offsetBeyond, textLength } from './count.ts';
import { hiddenCharacters } from './hidden.ts';
import { FIELD_ORDER, lengthRules } from './lengths.ts';
import type {
  AdsPlatform,
  AdText,
  Category,
  TextFacts,
  TextField,
  TextIssue,
  TextIssueCode,
  TextKind,
} from './types.ts';

type LengthRule = ReturnType<typeof lengthRules>[number];

/** The languages with word rules. A text in any other language is `not_supported`. */
export const CHECKED_LANGUAGES = Object.freeze(['en', 'es'] as const);
type CheckedLanguage = (typeof CHECKED_LANGUAGES)[number];

interface Context {
  platform: AdsPlatform;
  textKind: TextKind;
  language: CheckedLanguage;
  categories: readonly Category[];
  facts: TextFacts;
  /** The lines of every field as given; a `businessName` of `''` is no line. */
  lines: Readonly<Record<TextField, readonly string[]>>;
  /** The length rules of the platform and kind; the main rule of a field comes first. */
  lengths: readonly LengthRule[];
}
interface Line {
  field: TextField;
  index: number;
  text: string;
  /** The main length rule of the field; none when the platform has no such field. */
  length: LengthRule | undefined;
}
type Found = Omit<TextIssue, 'field' | 'index'>;
type LineCheck = (line: Line, context: Context) => Found[];
type TextCheck = (context: Context) => TextIssue[];

const FIELDS = Object.keys(FIELD_ORDER) as TextField[];

/** An error of the frame itself, with no rule behind it. */
function coreError(
  code: TextIssueCode,
  from: number,
  to: number,
  params: TextIssue['params'] = {},
): Found {
  return { code, severity: 'error', from, to, ruleId: `core.${code}`, params };
}

const isBlank = (text: string): boolean => text.trim() === '';

const tooLong: LineCheck = ({ text, length: rule }) => {
  if (rule === undefined) return [];
  const length = textLength(text, rule.count);
  const issue = (code: TextIssueCode, severity: Found['severity'], max: number): Found => ({
    code,
    severity,
    from: offsetBeyond(text, rule.count, max),
    to: text.length,
    ruleId: rule.id,
    params: { length, max },
  });
  if (length > rule.chars) return [issue('too_long', 'error', rule.chars)];
  if (rule.advisedChars !== null && length > rule.advisedChars) {
    return [issue('too_long_advised', 'warning', rule.advisedChars)];
  }
  return [];
};

const empty: LineCheck = ({ text }) => (isBlank(text) ? [coreError('empty', 0, text.length)] : []);

const fieldNotSupported: LineCheck = ({ text, length }) =>
  length === undefined ? [coreError('not_supported', 0, text.length)] : [];

const controlCharacter: LineCheck = ({ field, text }) =>
  hiddenCharacters(text)
    .filter(({ codePoint }) => !(field === 'primaryTexts' && codePoint === 0x0a))
    .map(({ from, to, codePoint }) =>
      coreError('control_character', from, to, {
        code: codePoint.toString(16).toUpperCase().padStart(4, '0'),
      }),
    );

/**
 * The number of lines of each field. A second length rule of a field asks for at least `min` lines
 * of at most `chars`; a blank line is not one of them.
 */
const lineCount: TextCheck = ({ lines, lengths }) =>
  lengths.flatMap((rule): TextIssue[] => {
    const { field, min, max, chars, id: ruleId } = rule;
    const all = lines[field];
    const issue = (code: TextIssueCode, index: number, params: TextIssue['params']): TextIssue => ({
      code,
      severity: 'error',
      field,
      index,
      from: 0,
      to: 0,
      ruleId,
      params,
    });
    if (lengths.find((other) => other.field === field) !== rule) {
      const count = all.filter(
        (text) => !isBlank(text) && textLength(text, rule.count) <= chars,
      ).length;
      return count < min ? [issue('too_few', 0, { count, min, chars })] : [];
    }
    const count = all.length;
    if (count < min) return [issue('too_few', 0, { count, min })];
    if (count > max) return [issue('too_many', max, { count, max })];
    return [];
  });

const LINE_CHECKS: readonly LineCheck[] = [tooLong, empty, fieldNotSupported, controlCharacter];
const TEXT_CHECKS: readonly TextCheck[] = [lineCount];

/** By UTF-16 code unit, the same on every machine. */
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const compareIssues = (a: TextIssue, b: TextIssue): number =>
  FIELD_ORDER[a.field] - FIELD_ORDER[b.field] ||
  a.index - b.index ||
  a.from - b.from ||
  compareText(a.code, b.code) ||
  compareText(a.ruleId, b.ruleId);

/** `en-US` is read as `en` and `ES-mx` as `es`: the first subtag, in any case. */
function checkedLanguage(language: string): CheckedLanguage | undefined {
  const first = language.split('-', 1)[0]?.toLowerCase();
  return CHECKED_LANGUAGES.find((checked) => checked === first);
}

/**
 * The issues of an ad text, ordered by field (the order of `AdText`), index, `from`, code and rule.
 * A text with an `error` is never sent.
 */
export function checkAdText(input: {
  platform: AdsPlatform;
  textKind: TextKind;
  language: string;
  categories: Category[];
  text: AdText;
  facts: TextFacts;
}): TextIssue[] {
  const { platform, textKind, categories, text, facts } = input;
  const notSupported = (params: TextIssue['params']): TextIssue[] => [
    { ...coreError('not_supported', 0, 0, params), field: 'businessName', index: 0 },
  ];
  const lengths = lengthRules(platform, textKind);
  if (lengths.length === 0) return notSupported({ platform, textKind });
  const language = checkedLanguage(input.language);
  if (language === undefined) return notSupported({ language: input.language });

  const { businessName, ...lists } = text;
  const lines = { ...lists, businessName: businessName === '' ? [] : [businessName] };
  const context: Context = { platform, textKind, language, categories, facts, lines, lengths };
  const issues = TEXT_CHECKS.flatMap((check) => check(context));
  for (const field of FIELDS) {
    const length = lengths.find((rule) => rule.field === field);
    for (const [index, line] of lines[field].entries()) {
      for (const check of LINE_CHECKS) {
        for (const found of check({ field, index, text: line, length }, context)) {
          issues.push({ ...found, field, index });
        }
      }
    }
  }
  return issues.sort(compareIssues);
}
