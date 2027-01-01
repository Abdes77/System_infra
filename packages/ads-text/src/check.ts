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
import smallWords from './data/small-words.json' with { type: 'json' };
import { type Facts, factsOf, figuresIn } from './facts.ts';
import { hiddenCharacters } from './hidden.ts';
import { FIELD_ORDER, lengthRules } from './lengths.ts';
import {
  type FoldedLine,
  graphemeStarts,
  IS_FOREIGN,
  IS_LATIN,
  IS_LETTER,
  IS_LOOKALIKE,
  IS_MARK,
  IS_PUNCTUATION,
  IS_SIGN,
  isSpaceAt,
  kindsBetween,
  type Place,
  placesInside,
  placesOf,
  placesTouching,
  remembered,
  runsOf,
} from './match.ts';
import { disguiseFinder, type ReadLine, readAcross, readLine } from './readings.ts';
import styleRules from './rules/style.json' with { type: 'json' };
import wordsEn from './rules/words.en.json' with { type: 'json' };
import wordsEs from './rules/words.es.json' with { type: 'json' };
import {
  capitalWordsOf,
  lineKey,
  MOST_FOUND,
  type StyleRule,
  styleExcess,
  styleInput,
} from './style.ts';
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
  /** The same lines in all the ways they can be read. */
  reads: Readonly<Record<TextField, readonly ReadLine[]>>;
  /** The length rules of the platform and kind; the main rule of a field comes first. */
  lengths: readonly LengthRule[];
  /** The words that may stand in capitals, as written. */
  capitalWords: ReadonlySet<string>;
  /** The style rules of the platform for a field, and which of `WORD_RULES` it is checked for. */
  styleRules: (field: TextField) => readonly StyleRule[];
  isAsked: (field: TextField) => (index: number) => boolean;
}
interface Line {
  field: TextField;
  index: number;
  text: string;
  folded: FoldedLine;
  /** The line in all the ways it can be read. */
  read: ReadLine;
  /** The `graphemeStarts` of the line, found when they are first asked for. */
  graphemes: () => Int32Array;
  /** The most issues a check may give. */
  most: number;
  /** The main length rule of the field; none when the platform has no such field. */
  length: LengthRule | undefined;
}
type Found = Omit<TextIssue, 'field' | 'index'>;
type LineCheck = (line: Line, context: Context) => Found[];
type TextCheck = (context: Context) => TextIssue[];

const STYLE_RULES = styleRules as StyleRule[];
const WORD_RULES = [wordsEn, wordsEs].flat() as WordsRule[];
const findWords = disguiseFinder(
  WORD_RULES,
  WORD_RULES.map(({ code }) => code),
);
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
  return { code, severity: 'error', from, to, ruleId: coreRule(code), params };
}
/** Made once for each code: a line may have thousands of errors. */
const coreRule = remembered((code) => `core.${code}`);

const CORE_SYMBOLS = 'core.symbols';

/** An error of the frame for every place of a pattern. */
const foundIn = ({ text, most }: Line, code: TextIssueCode, pattern: RegExp): Found[] =>
  placesOf(text, pattern)
    .slice(0, most)
    .map(({ from, to }) => {
      const word = text.slice(from, to).trimEnd();
      return coreError(code, from, from + word.length, { word });
    });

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

const controlCharacter: LineCheck = ({ field, text, read, graphemes, most }) =>
  hiddenCharacters(text, read.kinds, graphemes)
    .filter(({ codePoint }) => !(field === 'primaryTexts' && codePoint === 0x0a))
    .slice(0, most)
    .map(({ from, to, codePoint }) =>
      coreError('control_character', from, to, {
        code: codePoint.toString(16).toUpperCase().padStart(4, '0'),
      }),
    );

/** A name has rules of its own; the other fields have those of the platform. */
const style: LineCheck = ({ field, read, graphemes, most }, { capitalWords, styleRules }) => {
  const input = styleInput(read, field === 'businessName', capitalWords, graphemes);
  return styleRules(field).flatMap((rule) =>
    styleExcess(rule, input)
      .slice(0, most)
      .map(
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

/** A value for the name and one for all other fields, which are checked for the same. */
function byField<T>(make: (isName: boolean) => T): (field: TextField) => T {
  const name = make(true);
  const other = make(false);
  return (field) => (field === 'businessName' ? name : other);
}

const styleRulesOf = (platform: AdsPlatform) =>
  byField((isName) =>
    STYLE_RULES.filter((rule) => isFor(rule, platform) && rule.id.startsWith(NAME_RULE) === isName),
  );

const askedOf = (
  platform: AdsPlatform,
  language: CheckedLanguage,
  categories: readonly Category[],
) =>
  byField((isName) => {
    const asked = WORD_RULES.map(
      (rule) =>
        (!isName || NAME_CODES.has(rule.code)) &&
        // `political` below refuses the whole text of that category, once.
        (rule.code !== 'political' || !categories.includes('political')) &&
        isFor(rule, platform) &&
        rule.languages.includes(language) &&
        (rule.categories === 'all' || rule.categories.some((one) => categories.includes(one))),
    );
    return (index: number) => asked[index] === true;
  });

/**
 * Claims, forbidden content and figures. The other fields have every code; a name has `NAME_CODES`
 * and may hold a figure. A figure inside words that are refused anyway ("#1") is not named twice.
 */
const claims: LineCheck = (line, context) => {
  const { field, text, folded, read, most } = line;
  const { categories, facts } = context;
  const isName = field === 'businessName';
  const isLifted = facts.lifted(folded);
  const places = findWords(read, context.isAsked(field)).filter(
    (place) => !WORD_RULES[place.list]?.unlessProven || !isLifted(place, 'word'),
  );
  const words = places.slice(0, most).map(({ list, from, to }): Found => {
    const { code, severity, id: ruleId } = WORD_RULES[list] as WordsRule;
    return { code, severity, from, to, ruleId, params: { word: text.slice(from, to) } };
  });
  if (isName) return words;
  const isRefused = placesInside(
    places.filter(({ list }) => WORD_RULES[list]?.severity === 'error'),
  );
  const figures = figuresIn(
    read,
    categories.includes('credit'),
    (figure) => !isLifted(figure.whole, 'figure') && !isRefused(figure),
    most,
  ).map(({ code, from, to }) => coreError(code, from, to, { word: text.slice(from, to) }));
  return [...words, ...figures];
};

/**
 * Words the checker cannot read, on every platform: it knows English and Spanish, so what stands in
 * another script may say anything. An own brand or a proven claim may be written so. A name may be in
 * any script too, but no word of it may mix Latin letters with their look-alikes.
 */
const unreadable: LineCheck = ({ field, text, folded, read, most }, { facts }) => {
  const isName = field === 'businessName';
  const { all } = read.kinds;
  if (isName && ((all & IS_LOOKALIKE) === 0 || (all & IS_LATIN) === 0)) return [];
  const unknown = isName ? undefined : notPlain(read.letters, text.length);
  if (unknown === undefined && (all & IS_FOREIGN) === 0) return [];
  const isLifted = facts.lifted(folded);
  const isUnreadable = (place: Place): boolean => {
    const kinds = kindsBetween(read.kinds, place.from, place.to);
    if (isName) return (kinds & IS_LOOKALIKE) !== 0 && (kinds & IS_LATIN) !== 0;
    if ((kinds & IS_FOREIGN) === 0) {
      return unknown?.subarray(place.from, place.to).includes(1) ?? false;
    }
    return (kinds & IS_LATIN) !== 0 || !isLifted(place, 'letters');
  };
  const found: Found[] = [];
  for (const place of runsOf(read.kinds, IS_LETTER | IS_MARK)) {
    if (found.length === most) break;
    if (!isUnreadable(place)) continue;
    const { from, to } = place;
    found.push(coreError('symbols', from, to, { word: text.slice(from, to) }));
  }
  return found;
};

/**
 * Where a line of `size` units has a letter that is none of the plain ones after all look-alikes are
 * read as those: 1 at its first unit. Nothing when there is none.
 */
function notPlain({ text, from, kinds }: FoldedLine, size: number): Uint8Array | undefined {
  let places: Uint8Array | undefined;
  const isLetter = IS_LETTER;
  if ((kinds.all & isLetter) === 0) return places;
  for (let at = 0; at < text.length; at++) {
    if (text.charCodeAt(at) < 0x80 || ((kinds.at[at] as number) & isLetter) === 0) continue;
    places ??= new Uint8Array(size);
    places[from[at] as number] = 1;
  }
  return places;
}

/** "{{product.name}}", "{keyword:roofs}": the platform would put words there nobody has checked. */
const FILLED_IN = /[{}]+/gu;
/** "🈚" and "㊙" are words of another script in a frame. */
const FRAMED =
  /[\u3220-\u3247\u3280-\u32B0\u32C0-\u32CB\u32D0-\u32FE\u3300-\u3370\u337B-\u337F\u{1F200}-\u{1F265}]+/gu;
/** Signs that make another part of the address of a path. */
const NO_PATH = /[/\\?#:@=]+/gu;
/** Four stars and more: what guests gave, and no decoration. */
const RATING = /(?:[⭐🌟★☆✭✮✯]\uFE0F?\s?){4,}/gu;
const planted: LineCheck = (line) => {
  const hasSigns = (line.read.kinds.all & (IS_PUNCTUATION | IS_SIGN)) !== 0;
  return [
    ...(hasSigns ? foundIn(line, 'symbols', FILLED_IN) : []),
    ...(hasSigns && line.field === 'paths' ? foundIn(line, 'symbols', NO_PATH) : []),
    ...(line.field === 'businessName' ? [] : foundIn(line, 'symbols', FRAMED)),
    ...(hasSigns && line.field !== 'businessName'
      ? foundIn(line, 'superlative_unproven', RATING)
      : []),
  ];
};

/** A brand that must not be named, in a name too. No proven claim lifts it; an own brand does. */
const otherBrand: LineCheck = ({ text, read, most }, { facts }) =>
  facts
    .otherBrands(read)
    .slice(0, most)
    .map(({ from, to }) => coreError('other_brand', from, to, { word: text.slice(from, to) }));

/**
 * Lines that say the same, over all fields. The paths are part of the address and are compared with
 * each other only; the name may be a headline too. `max` is how often a line may stand in the ad.
 */
const duplicate: TextCheck = ({ platform, lines, reads }) =>
  STYLE_RULES.filter((rule) => rule.check === 'duplicate' && isFor(rule, platform)).flatMap(
    (rule): TextIssue[] => {
      const seen = new Map<string, { field: TextField; index: number; count: number }>();
      const issues: TextIssue[] = [];
      for (const field of FIELDS) {
        if (field === 'businessName') continue;
        for (const [index, text] of lines[field].entries()) {
          if (isBlank(text)) continue;
          const key = `${field === 'paths' ? 'path' : 'line'} ${lineKey((reads[field][index] as ReadLine).folded)}`;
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
const hiddenWord: LineCheck = (line) =>
  line.text.includes('*') ? foundIn(line, 'shocking', HIDDEN_WORD) : [];

const LETTER = /\p{L}/u;
/** As many letters as the longest word of the lists has. */
const LONGEST_WORD = 25;
/** The last word of a line, or its first one; "" for more than a word. */
function lastWord(text: string): string {
  let start = text.length;
  while (start > 0 && !isSpaceAt(text, start - 1)) {
    start -= 1;
    if (text.length - start > LONGEST_WORD) return '';
  }
  return text.slice(start);
}
function firstWord(text: string): string {
  let end = 0;
  while (end < text.length && !isSpaceAt(text, end)) {
    end += 1;
    if (end > LONGEST_WORD) return '';
  }
  return text.slice(0, end);
}
/** "Worth your money" and "Back in May": two words of two lines that would be a listed one together. */
const NOT_ACROSS = new Set(smallWords.notAcross);
/**
 * A word that begins at the end of a line and goes on in the next one of the field: "Guaran" and
 * "teed roofs", and the name of another brand so, as the paths "rapid" and "rooter" show it. The
 * error stands on the second line.
 */
const splitWord: TextCheck = (context) =>
  FIELDS.flatMap((field) =>
    context.lines[field].flatMap((text, index, lines): TextIssue[] => {
      if (index === 0) return [];
      const before = lastWord(lines[index - 1] as string);
      const after = firstWord(text);
      if (!LETTER.test(before) || !LETTER.test(after)) return [];
      const seam = before.length;
      const across = readAcross(before, after);
      const isOver = ({ from, to }: Place) => from < seam && to > seam + 1;
      const endOf = (to: number) => to - seam - 1;
      const wordOf = ({ from, to }: Place) => before.slice(from) + after.slice(0, endOf(to));
      const words = findWords(across, context.isAsked(field))
        .filter((place) => {
          const { from, to } = place;
          if (!isOver(place) || WORD_RULES[place.list]?.match === 'phrase') return false;
          return !NOT_ACROSS.has(across.text.slice(from, to).toLowerCase());
        })
        .map((place) => {
          const { code, severity, id: ruleId } = WORD_RULES[place.list] as WordsRule;
          return {
            code,
            severity,
            from: 0,
            to: endOf(place.to),
            ruleId,
            params: { word: wordOf(place) },
          };
        });
      const brands = context.facts
        .otherBrands(across)
        .filter(isOver)
        .map((place) => coreError('other_brand', 0, endOf(place.to), { word: wordOf(place) }));
      return [...words, ...brands].map((found) => ({ ...found, field, index }));
    }),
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
  unreadable,
  planted,
];
const TEXT_CHECKS: readonly TextCheck[] = [lineCount, duplicate, splitWord, political];

/** By UTF-16 code unit, the same on every machine. */
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const compareFound = (a: Found, b: Found): number =>
  a.from - b.from || compareText(a.code, b.code) || compareText(a.ruleId, b.ruleId);
const compareIssues = (a: TextIssue, b: TextIssue): number =>
  FIELD_ORDER[a.field] - FIELD_ORDER[b.field] || a.index - b.index || compareFound(a, b);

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
    reads: Object.fromEntries(FIELDS.map((field) => [field, lines[field].map(readLine)])) as Record<
      TextField,
      ReadLine[]
    >,
    lengths,
    capitalWords: capitalWordsOf(facts),
    styleRules: styleRulesOf(platform),
    isAsked: askedOf(platform, language, categories),
  };
  const issues: TextIssue[] = [];
  for (const field of FIELDS) {
    const length = lengths.find((rule) => rule.field === field);
    for (const [index, line] of lines[field].entries()) {
      const read = context.reads[field][index] as ReadLine;
      const { folded } = read;
      const most = issues.length < MOST_FOUND ? MOST_FOUND : 1;
      let starts: Int32Array | undefined;
      const graphemes = () => (starts ??= graphemeStarts(line));
      const given: Line = { field, index, text: line, folded, read, graphemes, most, length };
      const found = LINE_CHECKS.flatMap((check) => check(given, context));
      const own = found.filter(({ ruleId }) => ruleId === CORE_SYMBOLS);
      // The rule of the platform says it already.
      const isNamed =
        own.length === 0
          ? () => false
          : placesTouching(
              found.filter(({ code, ruleId }) => code === 'symbols' && ruleId !== CORE_SYMBOLS),
            );
      const ofLine: TextIssue[] = [];
      for (const one of found) {
        if (one.ruleId !== CORE_SYMBOLS || !isNamed(one)) {
          const issue = one as TextIssue;
          issue.field = field;
          issue.index = index;
          ofLine.push(issue);
        }
      }
      for (const issue of ofLine.sort(compareFound)) issues.push(issue);
    }
  }
  return merged(issues, TEXT_CHECKS.flatMap((check) => check(context)).sort(compareIssues));
}

/** Two sorted lists as one. The lines are checked in order, so that only a few are ever sorted. */
function merged(a: readonly TextIssue[], b: readonly TextIssue[]): TextIssue[] {
  if (b.length === 0) return [...a];
  const all: TextIssue[] = [];
  let next = 0;
  for (const issue of a) {
    while (next < b.length && compareIssues(b[next] as TextIssue, issue) < 0) {
      all.push(b[next++] as TextIssue);
    }
    all.push(issue);
  }
  while (next < b.length) all.push(b[next++] as TextIssue);
  return all;
}
