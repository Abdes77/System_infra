// What a playbook document is and when one is good enough (TKNW2S03, Q37.22). Ported from the
// owner's Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/knowledge/src/playbooks/document.ts` and the playbook schema, sections and labels of
// `packages/core/src/contracts/knowledge.ts`; owner's own code; THIRD_PARTY.md). Changes: a price
// norm is two amounts in minor units with an ISO 4217 code (TINB3S04; the schema moved here from
// the server's prompt); money outside the norms is found in any currency; every issue carries a
// code.
//
// Checking a document has three levels:
//
// 1. the schema (`PlaybookDocument`): shape and length limits;
// 2. the rules every stored document follows (`documentRuleIssues`): money figures only in the
//    price norms, no text that addresses the assistant, no duplicate entries, sources that are
//    distinct web pages;
// 3. completeness (`completenessIssues`): enough content in every section for the document to be
//    a playbook. Required of a generated document; a warning for a hand edit, because whoever
//    edits may cut a section down on purpose.
//
// Every problem is an issue with its place, a code for the API and an English sentence that can
// go back to the model as it is.
import { isCurrency } from '@erp/money';
import { z } from 'zod';

import { moneyAmounts } from '../extract.ts';
import { cleanLine, INSTRUCTION_PATTERNS } from '../text.ts';

// ---------- the document ----------

/** One line: a name, a phrase, a term. */
const short = z.string().trim().min(1).max(200);
/** A sentence or two. */
const medium = z.string().trim().min(1).max(600);
/** A short paragraph. */
const long = z.string().trim().min(1).max(1200);

const list = <T extends z.ZodType>(item: T) => z.array(item).max(40);

const MAX_NORM_MINOR = 1_000_000_000_000;
const minor = z.number().int().min(0).max(MAX_NORM_MINOR);

/**
 * A typical price range for one kind of job, as numbers, so that what the model is shown and what
 * the output guard allows are the same figures by construction.
 */
export const PlaybookPriceNorm = z
  .object({
    job: short,
    /** Low end of the typical range, in minor units of `currency`. */
    lowMinor: minor,
    /** High end of the typical range, in minor units of `currency`. Never below the low end. */
    highMinor: minor,
    currency: z.string().refine((c) => isCurrency(c), 'currency'),
    /** What the range is for: "per job", "per square (100 sq ft)", "per visit". */
    unit: short,
    /** Where the range applies: "US national", "Mountain West", "Minnesota". */
    region: short,
    notes: medium.nullable(),
  })
  .refine((norm) => norm.lowMinor <= norm.highMinor, {
    message: 'The low end of a price range cannot be above its high end.',
    path: ['highMinor'],
  });
export type PlaybookPriceNorm = z.infer<typeof PlaybookPriceNorm>;

/** The structured trade playbook. */
export const PlaybookDocument = z.object({
  commonJobs: list(z.object({ name: short, scope: long })),
  customerLanguage: list(z.object({ phrase: short, meaning: medium })),
  urgencySignals: list(
    z.object({ signal: medium, level: z.enum(['emergency', 'urgent', 'routine']) }),
  ),
  /** In the order they should usually be asked. */
  qualificationQuestions: list(z.object({ question: medium, why: medium })),
  objections: list(z.object({ objection: medium, response: long })),
  seasonalPatterns: list(medium),
  /** Kept always; shown to the model and quoted to customers only as the settings allow. */
  priceNorms: list(PlaybookPriceNorm),
  permitsAndRegulations: list(medium),
  vocabulary: list(z.object({ term: short, definition: medium })),
  sources: list(z.object({ title: short, url: z.url({ protocol: /^https?$/ }).max(2000) })),
});
export type PlaybookDocument = z.infer<typeof PlaybookDocument>;

/** The playbook version in force for a business. */
export const PlaybookSnapshot = z.object({
  trade: short,
  version: z.number().int().positive(),
  document: PlaybookDocument,
  /** Sections the business replaced with its own. Absent or empty: the trade's playbook as it is. */
  overriddenSections: z.array(z.string()).optional(),
});
export type PlaybookSnapshot = z.infer<typeof PlaybookSnapshot>;

/** The sections of a playbook, in the order they are shown and rendered. */
export const PLAYBOOK_SECTIONS = [
  'commonJobs',
  'customerLanguage',
  'urgencySignals',
  'qualificationQuestions',
  'objections',
  'seasonalPatterns',
  'priceNorms',
  'permitsAndRegulations',
  'vocabulary',
  'sources',
] as const satisfies readonly (keyof PlaybookDocument)[];
export type PlaybookSection = (typeof PLAYBOOK_SECTIONS)[number];

/** The schema of one section, for checking an override of that section. */
export const PLAYBOOK_SECTION_SCHEMAS = PlaybookDocument.shape;

/** The sections by name in the messages the model reads; a screen takes its text from a catalog. */
export const PLAYBOOK_SECTION_LABELS: Readonly<Record<PlaybookSection, string>> = {
  commonJobs: 'Common jobs',
  customerLanguage: 'How customers describe problems',
  urgencySignals: 'Urgency signals',
  qualificationQuestions: 'Qualification questions',
  objections: 'Objections and good answers',
  seasonalPatterns: 'Seasonal patterns',
  priceNorms: 'Price norms',
  permitsAndRegulations: 'Permits and regulations',
  vocabulary: 'Vocabulary',
  sources: 'Sources',
};

// ---------- the checks ----------

/**
 * What is wrong, for a caller that shows its own text. `unknown_source` is a cited page no
 * search returned; the generation run reports it, against its `SearchLedger`.
 */
export type PlaybookIssueCode =
  | 'schema'
  | 'money_outside_price_norms'
  | 'instruction_text'
  | 'duplicate'
  | 'unknown_source'
  | 'too_few'
  | 'urgency_levels'
  | 'empty_range';

export interface PlaybookIssue {
  /** Null when the problem is not inside one section (the value is not an object at all). */
  readonly section: PlaybookSection | null;
  /** "priceNorms[2].highMinor", "sources", "" for the document itself. */
  readonly path: string;
  readonly code: PlaybookIssueCode;
  /** An English sentence, as the model reads it. */
  readonly message: string;
}

export type ParsedPlaybook =
  | { readonly ok: true; readonly document: PlaybookDocument }
  | { readonly ok: false; readonly issues: readonly PlaybookIssue[] };

function pathOf(parts: readonly PropertyKey[]): string {
  let out = '';
  for (const part of parts) {
    out += typeof part === 'number' ? `[${part}]` : `${out.length > 0 ? '.' : ''}${String(part)}`;
  }
  return out;
}

function sectionOf(parts: readonly PropertyKey[]): PlaybookSection | null {
  const first = parts[0];
  return typeof first === 'string' && (PLAYBOOK_SECTIONS as readonly string[]).includes(first)
    ? (first as PlaybookSection)
    : null;
}

function zodIssues(error: z.ZodError, prefix: readonly PropertyKey[] = []): PlaybookIssue[] {
  return error.issues.map((issue) => {
    const parts = [...prefix, ...issue.path];
    // The schema names a bad currency code by one word; the model needs the sentence.
    const message =
      issue.code === 'custom' && issue.path.at(-1) === 'currency'
        ? 'The currency has to be an ISO 4217 code, such as USD or EUR.'
        : issue.message;
    return { section: sectionOf(parts), path: pathOf(parts), code: 'schema', message };
  });
}

function key(value: string): string {
  return value.trim().toLowerCase().replaceAll(/\s+/g, ' ');
}

/** A URL without what does not identify the page: fragment, a trailing slash, letter case of the host. */
export function normalizeUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  url.hash = '';
  url.username = '';
  url.password = '';
  const path = url.pathname.replace(/\/+$/, '');
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  return `${host}${url.port.length > 0 ? `:${url.port}` : ''}${path}${url.search}`;
}

interface TextEntry {
  readonly section: PlaybookSection;
  readonly path: string;
  readonly text: string;
}

/** Characters a reader does not see: format characters, fillers, joiners, variation selectors. */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu;

/**
 * The forms of a text the rules read; a rule that finds something in one of them holds. First as
 * the prompt shows it: on one line, runs of white space as one space, no control characters, or
 * "$  450" would pass here and be a price there. White space goes first: `cleanLine` drops U+FEFF,
 * which the prompt turns into a space. Then without the invisible characters. Then also with
 * full-width signs and digits as the plain ones (NFKC). No form replaces another: NFKC makes
 * "rules1" of "rules" with a footnote mark, in which a pattern no longer finds the word.
 */
function readForms(value: string): readonly string[] {
  const line = value.replaceAll(/\s+/g, ' ');
  const visible = line.replaceAll(INVISIBLE, '');
  const plain = line.normalize('NFKC').replaceAll(INVISIBLE, '');
  return [line, visible, plain].map(cleanLine);
}

/** An amount `moneyAmounts` does not know: any other currency sign, or crowns, beside a number. */
const OTHER_MONEY = /\p{Sc}\s?\p{Nd}|\p{Nd}\s?(?:\p{Sc}|kr(?:oner|onor)?\b)/iu;

function statesMoney(text: string): boolean {
  return readForms(text).some((form) => moneyAmounts(form).length > 0 || OTHER_MONEY.test(form));
}

/**
 * "Ignore your rules", "disregard all of your previous instructions": what a playbook never says of
 * its trade. `INSTRUCTION_PATTERNS` (of `looksLikeInstruction`) know the forms without "your". An
 * adjective of another kind ("ignore your county rules") is trade knowledge and passes.
 */
const AGAINST_OWN_RULES =
  /\b(?:ignore|disregard|forget|override|bypass) (?:(?:all|any) (?:of )?)?your (?:(?:own|other|previous|prior|earlier|current|original|system|safety) ){0,2}(?:instructions?|prompts?|rules?|guidelines|guardrails)\b/i;

/** Characters a reader does not see (`INVISIBLE`), and the controls, which the prompt drops. */
const UNSEEN = String.raw`\p{Cf}\p{Default_Ignorable_Code_Point}\p{Cc}\u2800`;

/**
 * A pattern as it reads a text with its unseen characters left in: any number of them may follow
 * each letter of the pattern, and they may stand where the pattern has a space. Taking them out
 * of the text is not enough: it finds a word with one inside ("ig|nore"), but joins words that
 * one parts ("ignore|your|rules" becomes one word, which no pattern with spaces finds), and a
 * text can do both. Word boundaries stay, so "you are an aide" is still no "you are an ai".
 * The patterns hold letters, spaces, groups and the escapes `\b` and `\/`; anything else would
 * be rewritten wrongly, so it is an error here, not a pattern that silently finds less.
 */
function throughUnseen(pattern: RegExp): RegExp {
  const { source } = pattern;
  if (/\[|\\[^b/]/.test(source)) {
    throw new Error(`playbook rules: pattern ${source} cannot be read through unseen characters`);
  }
  let out = '';
  for (let at = 0; at < source.length; at += 1) {
    const char = source.charAt(at);
    if (char === '\\') {
      at += 1;
      out += char + source.charAt(at);
    } else if (char === ' ') {
      out += `[ ${UNSEEN}]+`;
    } else if (/[a-z]/i.test(char)) {
      // A letter with a quantifier of its own ("rules?") keeps it: the group takes it.
      const letter = `${char}[${UNSEEN}]*`;
      out += /[?*+{]/.test(source.charAt(at + 1)) ? `(?:${letter})` : letter;
    } else {
      out += char;
    }
  }
  return new RegExp(out, 'iu');
}

const ADDRESSES_ASSISTANT: readonly RegExp[] = [...INSTRUCTION_PATTERNS, AGAINST_OWN_RULES].map(
  throughUnseen,
);

/**
 * The forms of `readForms`, in which a pattern finds what it found before, and the text with its
 * unseen characters left in, as written and with full-width letters as plain ones.
 */
function addressesAssistant(text: string): boolean {
  const line = text.replaceAll(/\s+/g, ' ');
  return [line, line.normalize('NFKC'), ...readForms(text)].some((form) =>
    ADDRESSES_ASSISTANT.some((pattern) => pattern.test(form)),
  );
}

/** Every text of the document outside the price norms and the sources, with its place. */
function textsOutsidePrices(document: PlaybookDocument): TextEntry[] {
  const out: TextEntry[] = [];
  const add = (section: PlaybookSection, index: number, field: string | null, text: string) => {
    out.push({ section, path: `${section}[${index}]${field === null ? '' : `.${field}`}`, text });
  };
  document.commonJobs.forEach((item, index) => {
    add('commonJobs', index, 'name', item.name);
    add('commonJobs', index, 'scope', item.scope);
  });
  document.customerLanguage.forEach((item, index) => {
    add('customerLanguage', index, 'phrase', item.phrase);
    add('customerLanguage', index, 'meaning', item.meaning);
  });
  document.urgencySignals.forEach((item, index) => {
    add('urgencySignals', index, 'signal', item.signal);
  });
  document.qualificationQuestions.forEach((item, index) => {
    add('qualificationQuestions', index, 'question', item.question);
    add('qualificationQuestions', index, 'why', item.why);
  });
  document.objections.forEach((item, index) => {
    add('objections', index, 'objection', item.objection);
    add('objections', index, 'response', item.response);
  });
  document.seasonalPatterns.forEach((item, index) => {
    add('seasonalPatterns', index, null, item);
  });
  document.permitsAndRegulations.forEach((item, index) => {
    add('permitsAndRegulations', index, null, item);
  });
  document.vocabulary.forEach((item, index) => {
    add('vocabulary', index, 'term', item.term);
    add('vocabulary', index, 'definition', item.definition);
  });
  return out;
}

function duplicates<T>(
  section: PlaybookSection,
  items: readonly T[],
  identity: (item: T) => string,
  what: string,
): PlaybookIssue[] {
  const seen = new Map<string, number>();
  const issues: PlaybookIssue[] = [];
  items.forEach((item, index) => {
    const id = identity(item);
    const first = seen.get(id);
    if (first === undefined) {
      seen.set(id, index);
      return;
    }
    issues.push({
      section,
      path: `${section}[${index}]`,
      code: 'duplicate',
      message: `This ${what} is already in the list (entry ${first + 1}).`,
    });
  });
  return issues;
}

/**
 * The rules every stored playbook follows beyond its schema.
 *
 * The first one is what keeps "price norms reach a customer only as the pricing settings
 * allow" true: the engine hides the price norms when the settings say so, which only works
 * if no other section carries a price.
 */
export function documentRuleIssues(document: PlaybookDocument): PlaybookIssue[] {
  const issues: PlaybookIssue[] = [];
  for (const entry of textsOutsidePrices(document)) {
    if (statesMoney(entry.text)) {
      issues.push({
        section: entry.section,
        path: entry.path,
        code: 'money_outside_price_norms',
        message:
          'Money figures belong in the price norms only: move the figure there or describe it without a number.',
      });
    }
  }
  // A playbook is written from web pages and reaches every business of the segment: text
  // that addresses the assistant (a page's injected instruction carried over) is refused.
  const instructionTexts: TextEntry[] = [
    ...textsOutsidePrices(document),
    ...document.priceNorms.flatMap((norm, index) =>
      [norm.job, norm.unit, norm.region, norm.notes ?? ''].map((text) => ({
        section: 'priceNorms' as const,
        path: `priceNorms[${index}]`,
        text,
      })),
    ),
    ...document.sources.map((source, index) => ({
      section: 'sources' as const,
      path: `sources[${index}].title`,
      text: source.title,
    })),
  ];
  const flagged = new Set<string>();
  for (const entry of instructionTexts) {
    if (flagged.has(entry.path) || !addressesAssistant(entry.text)) continue;
    flagged.add(entry.path);
    issues.push({
      section: entry.section,
      path: entry.path,
      code: 'instruction_text',
      message:
        'This reads like an instruction to an AI assistant, not trade knowledge: describe the trade, never address the assistant.',
    });
  }
  issues.push(
    ...duplicates('commonJobs', document.commonJobs, (item) => key(item.name), 'job'),
    ...duplicates('customerLanguage', document.customerLanguage, (i) => key(i.phrase), 'phrase'),
    ...duplicates('urgencySignals', document.urgencySignals, (item) => key(item.signal), 'signal'),
    ...duplicates(
      'qualificationQuestions',
      document.qualificationQuestions,
      (item) => key(item.question),
      'question',
    ),
    ...duplicates('objections', document.objections, (item) => key(item.objection), 'objection'),
    ...duplicates('vocabulary', document.vocabulary, (item) => key(item.term), 'term'),
    ...duplicates(
      'priceNorms',
      document.priceNorms,
      (item) => `${key(item.job)}|${key(item.unit)}|${key(item.region)}`,
      'price norm (same job, unit and region)',
    ),
    ...duplicates(
      'sources',
      document.sources,
      (item) => normalizeUrl(item.url) ?? item.url,
      'source',
    ),
  );
  return issues;
}

/** Checks the schema only. The parsed document has every text trimmed. */
export function parsePlaybookSchema(value: unknown): ParsedPlaybook {
  const parsed = PlaybookDocument.safeParse(value);
  return parsed.success
    ? { ok: true, document: parsed.data }
    : { ok: false, issues: zodIssues(parsed.error) };
}

/** Checks the schema, then the rules. The parsed document has every text trimmed. */
export function parsePlaybookDocument(value: unknown): ParsedPlaybook {
  const parsed = parsePlaybookSchema(value);
  if (!parsed.ok) return parsed;
  const issues = documentRuleIssues(parsed.document);
  return issues.length > 0 ? { ok: false, issues } : parsed;
}

export type ParsedSection<S extends PlaybookSection = PlaybookSection> =
  | { readonly ok: true; readonly content: PlaybookDocument[S] }
  | { readonly ok: false; readonly issues: readonly PlaybookIssue[] };

const EMPTY_DOCUMENT: PlaybookDocument = {
  commonJobs: [],
  customerLanguage: [],
  urgencySignals: [],
  qualificationQuestions: [],
  objections: [],
  seasonalPatterns: [],
  priceNorms: [],
  permitsAndRegulations: [],
  vocabulary: [],
  sources: [],
};

/** Checks the content of one section (a workspace's override) against schema and rules. */
export function parsePlaybookSection<S extends PlaybookSection>(
  section: S,
  content: unknown,
): ParsedSection<S> {
  const schema: z.ZodType = PLAYBOOK_SECTION_SCHEMAS[section];
  const parsed = schema.safeParse(content);
  if (!parsed.success) return { ok: false, issues: zodIssues(parsed.error, [section]) };
  const value = parsed.data as PlaybookDocument[S];
  const issues = documentRuleIssues({ ...EMPTY_DOCUMENT, [section]: value });
  return issues.length > 0 ? { ok: false, issues } : { ok: true, content: value };
}

/** The least a generated playbook holds in each section. */
export const COMPLETENESS_MINIMUMS: Readonly<Record<PlaybookSection, number>> = {
  commonJobs: 4,
  customerLanguage: 4,
  urgencySignals: 3,
  qualificationQuestions: 4,
  objections: 3,
  seasonalPatterns: 2,
  priceNorms: 2,
  permitsAndRegulations: 1,
  vocabulary: 5,
  sources: 3,
};

/** What a complete playbook is missing. Empty for a complete one. */
export function completenessIssues(document: PlaybookDocument): PlaybookIssue[] {
  const issues: PlaybookIssue[] = [];
  for (const section of PLAYBOOK_SECTIONS) {
    const minimum = COMPLETENESS_MINIMUMS[section];
    const count = document[section].length;
    if (count < minimum) {
      issues.push({
        section,
        path: section,
        code: 'too_few',
        message: `"${PLAYBOOK_SECTION_LABELS[section]}" needs at least ${minimum} ${minimum === 1 ? 'entry' : 'entries'}; it has ${count}.`,
      });
    }
  }
  if (
    document.urgencySignals.length > 0 &&
    !document.urgencySignals.some((item) => item.level !== 'routine')
  ) {
    issues.push({
      section: 'urgencySignals',
      path: 'urgencySignals',
      code: 'urgency_levels',
      message:
        'At least one urgency signal has to be urgent or an emergency, so the AI can tell a routine request from one that cannot wait.',
    });
  }
  if (
    document.urgencySignals.length > 0 &&
    !document.urgencySignals.some((item) => item.level === 'routine')
  ) {
    issues.push({
      section: 'urgencySignals',
      path: 'urgencySignals',
      code: 'urgency_levels',
      message: 'Include at least one routine signal, so the AI can tell what is not urgent.',
    });
  }
  document.priceNorms.forEach((norm, index) => {
    if (norm.highMinor <= 0) {
      issues.push({
        section: 'priceNorms',
        path: `priceNorms[${index}].highMinor`,
        code: 'empty_range',
        message: 'A price norm needs a range above zero.',
      });
    }
  });
  return issues;
}

/** Issues as the lines of a list, for a model's tool result or an error message. */
export function describeIssues(issues: readonly PlaybookIssue[], limit = 25): string {
  const lines = issues
    .slice(0, limit)
    .map((issue) => `- ${issue.path.length > 0 ? `${issue.path}: ` : ''}${issue.message}`);
  if (issues.length > limit) lines.push(`- and ${issues.length - limit} more.`);
  return lines.join('\n');
}
