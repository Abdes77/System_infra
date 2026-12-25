// The example set (Q41.310): lines of ad text that must be refused, each with its code, and lines
// that must pass. They were written before the rules and by another agent, so they say what a
// platform's reviewer or an advertising lawyer would say, not what a rule finds.
//
// - One file per code in `fixtures/examples/`, with the lines refused for that code and the passing
//   lines that look like them; `plain.json` holds ordinary lines that must pass.
// - The id is `<file>.<trade>.<side>.<number>`. The side is `bad` (refused), `near` (passes although
//   it looks like a breach; its note says why) or `good` (passes).
// - The frame puts the line at the end of its field in an otherwise clean ad text. A `duplicate`
//   example is therefore the second of two equal lines; the first stands in `FRAMES`.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  type AdsPlatform,
  type AdText,
  checkAdText,
  lengthRules,
  type TextIssue,
  type TextIssueCode,
  type TextKind,
} from '../src/index.ts';

/**
 * Whether a line of an ad can have the code by what it says. The other codes are about the number of
 * lines, the platform or hidden characters; `check.test.ts` tests them.
 */
const IN_A_LINE: Readonly<Record<TextIssueCode, boolean>> = {
  too_long: true,
  too_long_advised: false,
  too_few: false,
  too_many: false,
  empty: false,
  not_supported: false,
  exclamation: true,
  capitals: true,
  repeated_punctuation: true,
  symbols: true,
  phone_in_text: true,
  url_in_text: true,
  emoji: true,
  duplicate: true,
  superlative_unproven: true,
  guarantee: true,
  price_unproven: true,
  number_unproven: true,
  health_claim: true,
  money_claim: true,
  personal_attribute: true,
  discrimination: true,
  credit_terms_missing: true,
  political: true,
  forbidden_product: true,
  other_brand: true,
  platform_name: true,
  shocking: true,
  control_character: false,
};
const ALL_CODES = Object.keys(IN_A_LINE) as TextIssueCode[];
/** The codes that have examples. */
export const LINE_CODES = ALL_CODES.filter((code) => IN_A_LINE[code]);
/** The codes of the frame of the checker. Only `too_long` has examples. */
export const STRUCTURAL_CODES: readonly TextIssueCode[] = [
  'too_long',
  ...ALL_CODES.filter((code) => !IN_A_LINE[code]),
];

const ID = /^([a-z_]+)\.([a-z_]+)\.(bad|near|good)\.\d{2}$/;
const facts = z.array(z.string().min(2));

export const exampleSchema = z
  .strictObject({
    id: z.string().regex(ID),
    platform: z.enum(['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon']),
    textKind: z.enum(['search', 'performance_max', 'demand_gen', 'feed']),
    language: z.enum(['en', 'es']),
    categories: z.array(z.enum(['housing', 'employment', 'credit', 'political'])),
    field: z.enum([
      'headlines',
      'longHeadlines',
      'descriptions',
      'primaryTexts',
      'paths',
      'businessName',
    ]),
    line: z.string().min(1),
    facts: z.strictObject({ proven: facts, brands: facts, otherBrands: facts }),
    expect: z.enum(LINE_CODES).nullable(),
    note: z.string().min(1).optional(),
  })
  .superRefine((example, context) => {
    const problem = (message: string) => context.addIssue({ code: 'custom', message });
    const { file, side } = idParts(example.id);
    if ((side === 'bad') !== (example.expect !== null)) problem('the side and `expect` disagree');
    if (example.expect !== null && example.expect !== file) problem('the id names another code');
    if (side === 'near' && example.note === undefined) problem('a near miss says why it passes');
    if (example.categories.includes('political') && example.expect !== 'political') {
      problem('the category `political` is always refused');
    }
    const rules = lengthRules(example.platform, example.textKind);
    if (!rules.some((rule) => rule.field === example.field)) {
      problem(`${example.platform} ${example.textKind} has no ${example.field}`);
    }
  });
export type Example = z.infer<typeof exampleSchema>;

/** What an id says: the file, the trade and the side. */
export function idParts(id: string): { file: string; trade: string; side: string } {
  const [, file = '', trade = '', side = ''] = ID.exec(id) ?? [];
  return { file, trade, side };
}

const examplesDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'examples');

/** All examples, file by file. It throws for a file that breaks the schema. */
export function loadExamples(): Example[] {
  return readdirSync(examplesDir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .flatMap((file) => {
      const parsed = z
        .array(exampleSchema)
        .safeParse(JSON.parse(readFileSync(join(examplesDir, file), 'utf8')));
      if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
      const stray = parsed.data.find(({ id }) => `${idParts(id).file}.json` !== file);
      if (stray !== undefined) throw new Error(`${file}: ${stray.id} belongs to another file`);
      return parsed.data;
    });
}

/** Lines that fit every trade, platform and category and give no issue. */
const FRAMES: Readonly<Record<Example['language'], AdText>> = {
  en: {
    headlines: ['Ask us a question', 'See what we do', 'Plan your visit'],
    longHeadlines: ['Tell us about your plans and we will help you choose'],
    descriptions: ["We're here to help.", 'Talk to our team.'],
    primaryTexts: ['Send us a message and we will get back to you.'],
    paths: ['services'],
    businessName: 'Cedar Lane Studio',
  },
  es: {
    headlines: ['Haz una pregunta', 'Nuestro trabajo', 'Planea tu visita'],
    longHeadlines: ['Cuéntanos qué necesitas y te ayudamos a elegir'],
    descriptions: ['Estamos para ayudarte.', 'Habla con el equipo.'],
    primaryTexts: ['Escríbenos y te respondemos.'],
    paths: ['servicios'],
    businessName: 'Estudio Cedro',
  },
};

/** The frame alone, or with a line at the end of its field: a complete ad text. */
export function frameText(
  platform: AdsPlatform,
  textKind: TextKind,
  language: Example['language'],
  added?: Pick<Example, 'field' | 'line'>,
): AdText {
  const rules = lengthRules(platform, textKind);
  const frame = FRAMES[language];
  /** The last lines of a field, as many as the platform takes. */
  const lines = (field: Exclude<Example['field'], 'businessName'>): string[] => {
    const max = rules.find((rule) => rule.field === field)?.max ?? 0;
    const all = added?.field === field ? [...frame[field], added.line] : frame[field];
    return all.slice(Math.max(0, all.length - max));
  };
  return {
    headlines: lines('headlines'),
    longHeadlines: lines('longHeadlines'),
    descriptions: lines('descriptions'),
    primaryTexts: lines('primaryTexts'),
    paths: lines('paths'),
    businessName: added?.field === 'businessName' ? added.line : frame.businessName,
  };
}

/** Every issue of the example's whole ad text. */
export function textIssues(example: Example, check = checkAdText): TextIssue[] {
  const { platform, textKind, language, categories, facts } = example;
  const text = frameText(platform, textKind, language, example);
  return check({ platform, textKind, language, categories, text, facts });
}

/** Whether an issue stands on the example's line. */
export function onLine({ platform, textKind, language, field, line }: Example, issue: TextIssue) {
  const text = frameText(platform, textKind, language, { field, line });
  const index = field === 'businessName' ? 0 : text[field].length - 1;
  return issue.field === field && issue.index === index;
}

/**
 * The codes of the errors that count for an example: those of its line, and with the category
 * `political` those of the whole text, because that error stands on `businessName`.
 */
export function errorCodes(example: Example, check = checkAdText): TextIssueCode[] {
  const wholeText = example.categories.includes('political');
  const errors = textIssues(example, check).filter(
    (issue) => issue.severity === 'error' && (wholeText || onLine(example, issue)),
  );
  return [...new Set(errors.map(({ code }) => code))];
}

/** The content of `.tmp/ads-text-examples.json`. */
export interface Figures {
  /** Refused lines whose expected code is not among the errors, of an open code or not. */
  badPassed: number;
  bad: number;
  /** Passing lines with an error of a finished code. */
  goodRefused: number;
  good: number;
  openCodes: TextIssueCode[];
  /** The ids behind `badPassed` and `goodRefused`. */
  misses: string[];
}
export interface Judgement {
  figures: Figures;
  /** Ids of bad lines that passed though their code is finished. Must stay empty. */
  finishedPassed: string[];
  /** Good lines refused only by open codes: shown, not counted. */
  refusedByOpen: string[];
  /** Open codes that no example is wrong because of: they have to leave the list. */
  finishedCodes: TextIssueCode[];
}

/** Runs the examples through the checker and counts what went wrong. */
export function judge(
  examples: readonly Example[],
  openCodes: readonly TextIssueCode[],
  check = checkAdText,
): Judgement {
  const open = new Set(openCodes);
  const stillWrong = new Set<TextIssueCode>();
  const badPassed: string[] = [];
  const finishedPassed: string[] = [];
  const goodRefused: string[] = [];
  const refusedByOpen: string[] = [];
  for (const example of examples) {
    const { id, expect } = example;
    const codes = errorCodes(example, check);
    if (expect !== null) {
      if (codes.includes(expect)) continue;
      badPassed.push(id);
      if (open.has(expect)) stillWrong.add(expect);
      else finishedPassed.push(id);
    } else if (codes.length > 0) {
      for (const code of codes) stillWrong.add(code);
      (codes.every((code) => open.has(code)) ? refusedByOpen : goodRefused).push(id);
    }
  }
  const bad = examples.filter(({ expect }) => expect !== null).length;
  return {
    figures: {
      badPassed: badPassed.length,
      bad,
      goodRefused: goodRefused.length,
      good: examples.length - bad,
      openCodes: [...openCodes],
      misses: [...badPassed, ...goodRefused],
    },
    finishedPassed,
    refusedByOpen,
    finishedCodes: openCodes.filter((code) => !stillWrong.has(code)),
  };
}
