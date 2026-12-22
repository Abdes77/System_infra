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
import { type Facts, factsOf, figuresIn } from './facts.ts';
import { hiddenCharacters } from './hidden.ts';
import { FIELD_ORDER, lengthRules } from './lengths.ts';
import { type FoldedLine, foldLine, placesInside, wordFinder } from './match.ts';
import styleRules from './rules/style.json' with { type: 'json' };
import wordsEn from './rules/words.en.json' with { type: 'json' };
import wordsEs from './rules/words.es.json' with { type: 'json' };
import { capitalWordsOf, lineKey, type StyleRule, styleExcess, styleInput } from './style.ts';
import type {
  AdsPlatform,
  AdText,
  Category,
  TextFacts,
  TextField,
  TextIssue,
  TextIssueCode,
  TextKind,
  TextRule,
} from './types.ts';

type WordsRule = Extract<TextRule, { kind: 'words' }>;
type LengthRule = ReturnType<typeof lengthRules>[number];

/** The languages with word rules. A text in any other language is `not_supported`. */
export const CHECKED_LANGUAGES = Object.freeze(['en', 'es'] as const);
type CheckedLanguage = (typeof CHECKED_LANGUAGES)[number];

interface Context {
  platform: AdsPlatform;
  textKind: TextKind;
  language: CheckedLanguage;
  categories: readonly Category[];
  facts: Facts;
  /** The lines of every field as given; a `businessName` of `''` is no line. */
  lines: Readonly<Record<TextField, readonly string[]>>;
  /** The length rules of the platform and kind; the main rule of a field comes first. */
  lengths: readonly LengthRule[];
  /** The words that may stand in capitals, as written. */
  capitalWords: ReadonlySet<string>;
}
interface Line {
  field: TextField;
  index: number;
  text: string;
  folded: FoldedLine;
  /** The main length rule of the field; none when the platform has no such field. */
  length: LengthRule | undefined;
}
type Found = Omit<TextIssue, 'field' | 'index'>;
type LineCheck = (line: Line, context: Context) => Found[];
type TextCheck = (context: Context) => TextIssue[];

const STYLE_RULES = styleRules as StyleRule[];
const WORD_RULES = ([wordsEn, wordsEs].flat() as WordsRule[]).map((rule) => ({
  rule,
  find: wordFinder(rule.words, rule.match),
}));
/** The id of a rule for `businessName` alone begins so: `TextRule` has no member for a field. */
const NAME_RULE = 'style.name.';
/**
 * The word rules that a `businessName` is checked for (Q41.309). Not the others: a legal name may
 * hold a claim ("Best Roofing") or say whom a business serves.
 */
const NAME_CODES: ReadonlySet<TextIssueCode> = new Set(['platform_name', 'shocking']);

const isFor = ({ platforms }: { platforms: AdsPlatform[] | 'all' }, platform: AdsPlatform) =>
  platforms === 'all' || platforms.includes(platform);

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

/** A name has rules of its own; the other fields have those of the platform. */
const style: LineCheck = ({ field, text, folded }, { platform, capitalWords }) => {
  const isName = field === 'businessName';
  const input = styleInput(text, folded, isName, capitalWords);
  return STYLE_RULES.filter(
    (rule) => isFor(rule, platform) && rule.id.startsWith(NAME_RULE) === isName,
  ).flatMap((rule) =>
    styleExcess(rule, input).map(
      ({ from, to, count }): Found => ({
        code: rule.check,
        severity: rule.severity,
        from,
        to,
        ruleId: rule.id,
        params: { count, max: rule.max },
      }),
    ),
  );
};

/**
 * Claims, forbidden content and figures. The other fields have every code; a name has `NAME_CODES`
 * and may hold a figure. A figure inside words that are refused anyway ("#1") is not named twice.
 */
const claims: LineCheck = (line, context) => {
  const { field, text, folded } = line;
  const { platform, language, categories, facts } = context;
  const isName = field === 'businessName';
  const isLifted = facts.lifted(folded);
  const words = WORD_RULES.filter(
    ({ rule }) =>
      (!isName || NAME_CODES.has(rule.code)) &&
      // `political` below refuses the whole text of that category, once.
      (rule.code !== 'political' || !categories.includes('political')) &&
      isFor(rule, platform) &&
      rule.languages.includes(language) &&
      (rule.categories === 'all' || rule.categories.some((one) => categories.includes(one))),
  ).flatMap(({ rule, find }) =>
    find(folded)
      .filter((place) => !(rule.unlessProven && isLifted(place)))
      .map(
        ({ from, to }): Found => ({
          code: rule.code,
          severity: rule.severity,
          from,
          to,
          ruleId: rule.id,
          params: { word: text.slice(from, to) },
        }),
      ),
  );
  if (isName) return words;
  const isRefused = placesInside(words.filter(({ severity }) => severity === 'error'));
  const figures = figuresIn(folded, categories.includes('credit'))
    .filter((figure) => !isLifted(figure) && !isRefused(figure))
    .map(({ code, from, to }) => coreError(code, from, to, { word: text.slice(from, to) }));
  return [...words, ...figures];
};

/** A brand that must not be named, in a name too. No proven claim lifts it; an own brand does. */
const otherBrand: LineCheck = ({ text, folded }, { facts }) =>
  facts
    .otherBrands(folded)
    .map(({ from, to }) => coreError('other_brand', from, to, { word: text.slice(from, to) }));

/**
 * Lines that say the same, over all fields. The paths are part of the address and are compared with
 * each other only; the name may be a headline too. `max` is how often a line may stand in the ad.
 */
const duplicate: TextCheck = ({ platform, lines }) =>
  STYLE_RULES.filter((rule) => rule.check === 'duplicate' && isFor(rule, platform)).flatMap(
    (rule): TextIssue[] => {
      const seen = new Map<string, { field: TextField; index: number; count: number }>();
      const issues: TextIssue[] = [];
      for (const field of FIELDS) {
        if (field === 'businessName') continue;
        for (const [index, text] of lines[field].entries()) {
          if (isBlank(text)) continue;
          const key = `${field === 'paths' ? 'path' : 'line'} ${lineKey(text)}`;
          const first = seen.get(key) ?? { field, index, count: 0 };
          first.count += 1;
          seen.set(key, first);
          if (first.count <= rule.max) continue;
          issues.push({
            code: rule.check,
            severity: rule.severity,
            field,
            index,
            from: 0,
            to: text.length,
            ruleId: rule.id,
            params: {
              count: first.count,
              max: rule.max,
              firstField: first.field,
              firstIndex: first.index,
            },
          });
        }
      }
      return issues;
    },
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

/**
 * "sh*t", "f***", "fuc**", "bast***": what stands behind the asterisks is not known, so it is taken
 * as a swear word. A longer word with one or two behind it is one with a footnote.
 */
const HIDDEN_WORD = /(?<![\p{L}*])(?:\p{L}+\*+\p{L}[\p{L}*]*|\p{L}{1,3}\*{2,}|\p{L}+\*{3,})/gu;
const hiddenWord: LineCheck = ({ text }) =>
  [...text.matchAll(HIDDEN_WORD)].map(({ 0: word, index }) =>
    coreError('shocking', index, index + word.length, { word }),
  );

/** Political ads are never written, so a text of that category is refused whatever it says. */
const political: TextCheck = ({ categories }) =>
  categories.includes('political')
    ? [{ ...coreError('political', 0, 0), field: 'businessName', index: 0 }]
    : [];

const LINE_CHECKS: readonly LineCheck[] = [
  tooLong,
  empty,
  fieldNotSupported,
  controlCharacter,
  style,
  claims,
  otherBrand,
  hiddenWord,
];
const TEXT_CHECKS: readonly TextCheck[] = [lineCount, duplicate, political];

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
  const context: Context = {
    platform,
    textKind,
    language,
    categories,
    facts: factsOf(facts),
    lines,
    lengths,
    capitalWords: capitalWordsOf(facts),
  };
  const issues = TEXT_CHECKS.flatMap((check) => check(context));
  for (const field of FIELDS) {
    const length = lengths.find((rule) => rule.field === field);
    for (const [index, line] of lines[field].entries()) {
      const folded = foldLine(line);
      for (const check of LINE_CHECKS) {
        for (const found of check({ field, index, text: line, folded, length }, context)) {
          issues.push({ ...found, field, index });
        }
      }
    }
  }
  return issues.sort(compareIssues);
}
