// The strict shape of the rule files `src/rules/*.json` (Q41.302). A file is a JSON array of
// `TextRule`. Zod is a development dependency: the checker itself never loads it.
import { z } from 'zod';
import type { AdsPlatform, Category, TextIssueCode, TextRule } from '../src/index.ts';

// Records keyed by the frozen types: a member missing or extra here fails the typecheck.
const keys = <T extends string>(all: Record<T, true>) => Object.keys(all) as [T, ...T[]];

const PLATFORMS = keys<AdsPlatform>({
  google: true,
  meta: true,
  microsoft: true,
  tiktok: true,
  linkedin: true,
  amazon: true,
});
const CATEGORIES = keys<Category>({
  housing: true,
  employment: true,
  credit: true,
  political: true,
});
const CODES = keys<TextIssueCode>({
  too_long: true,
  too_long_advised: true,
  too_few: true,
  too_many: true,
  empty: true,
  not_supported: true,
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
  control_character: true,
});

/**
 * Signs of a regular expression. Words are plain text, so `#1`, `18+`, `$0`, `$$$`, `no. 1` and a
 * closing question mark stay allowed.
 */
const PATTERN = /[\\^*|()[\]{}]|\.[+?]|\p{L}[+?]\p{L}|[^\s$]\$$/u;

const ruleId = z.string().regex(/^[a-z0-9_]+(\.[a-z0-9_]+){1,5}$/);
const count = z.number().int().min(0);
const severity = z.enum(['error', 'warning']);
const platforms = z.union([z.literal('all'), z.array(z.enum(PLATFORMS)).min(1)]);
const source = z.strictObject({
  page: z.url({ protocol: /^https$/ }),
  read: z.iso.date(),
  confirmed: z.boolean(),
});
const word = z
  .string()
  .refine((w) => w.trim() !== '' && w === w.trim(), 'blank, or white space around the word')
  .refine((w) => !PATTERN.test(w), 'a pattern; words are plain text');

export const textRuleSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    id: ruleId,
    kind: z.literal('length'),
    platform: z.enum(PLATFORMS),
    textKind: z.enum(['search', 'performance_max', 'demand_gen', 'feed']),
    field: z.enum([
      'headlines',
      'longHeadlines',
      'descriptions',
      'primaryTexts',
      'paths',
      'businessName',
    ]),
    min: count,
    max: count,
    chars: count.min(1),
    advisedChars: count.min(1).nullable(),
    count: z.enum(['characters', 'double_width']),
    source,
  }),
  z.strictObject({
    id: ruleId,
    kind: z.literal('words'),
    platforms,
    languages: z.array(z.string().regex(/^[a-z]{2,3}$/)).min(1),
    categories: z.union([z.literal('all'), z.array(z.enum(CATEGORIES)).min(1)]),
    words: z.array(word).min(1),
    match: z.enum(['word', 'phrase', 'start']),
    unlessProven: z.boolean(),
    code: z.enum(CODES),
    severity,
    source,
  }),
  z.strictObject({
    id: ruleId,
    kind: z.literal('style'),
    platforms,
    check: z.enum([
      'exclamation',
      'capitals',
      'repeated_punctuation',
      'symbols',
      'phone_in_text',
      'url_in_text',
      'emoji',
      'duplicate',
    ]),
    max: count,
    severity,
    source,
  }),
]) satisfies z.ZodType<TextRule>;

/** Two words are one when they differ only in form, case, apostrophe or white space. */
const sameWord = (w: string) =>
  w.normalize('NFKC').toLowerCase().replace(/[‘’ʼ]/g, "'").replace(/\s+/g, ' ');

/**
 * `files` maps a file name to its parsed JSON. Returns one line per problem, over all files
 * together: a shape that breaks the schema, a repeated `id`, and a word listed twice for one code,
 * language and platform (`'all'` overlaps every platform).
 */
export function ruleFileProblems(files: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const ids = new Map<string, string>();
  const words = new Map<string, string>();
  for (const [file, content] of Object.entries(files)) {
    if (!Array.isArray(content)) {
      problems.push(`${file}: not an array of rules`);
      continue;
    }
    for (const [index, entry] of content.entries()) {
      const parsed = textRuleSchema.safeParse(entry);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          problems.push(`${file}[${index}] ${issue.path.join('.')}: ${issue.message}`);
        }
        continue;
      }
      const rule = parsed.data;
      const first = ids.get(rule.id);
      if (first !== undefined) problems.push(`${file}: id ${rule.id} is already in ${first}`);
      else ids.set(rule.id, file);
      if (rule.kind === 'length') {
        if (rule.min > rule.max) problems.push(`${file}: ${rule.id} has min above max`);
        if (rule.advisedChars !== null && rule.advisedChars > rule.chars) {
          problems.push(`${file}: ${rule.id} advises more than chars`);
        }
      }
      if (rule.kind !== 'words') continue;
      const on = rule.platforms === 'all' ? PLATFORMS : new Set(rule.platforms);
      for (const w of rule.words) {
        const twice = new Set<string>();
        for (const language of new Set(rule.languages)) {
          for (const platform of on) {
            const key = JSON.stringify([rule.code, language, platform, sameWord(w)]);
            const other = words.get(key);
            if (other !== undefined) twice.add(other);
            else words.set(key, rule.id);
          }
        }
        for (const other of twice) {
          problems.push(`${file}: ${rule.id} lists "${w}" again (first in ${other})`);
        }
      }
    }
  }
  return problems;
}
