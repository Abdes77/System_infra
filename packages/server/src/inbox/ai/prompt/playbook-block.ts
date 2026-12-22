// The playbook section of the reply prompt (TINB3S04, QINB.43). Ported from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/ai/src/prompt/playbook-block.ts`, and the playbook schema and `formatPriceNorm` of
// `packages/core/src/contracts/knowledge.ts`; owner's own code). Changes: a price norm is two
// amounts in minor units with an ISO 4217 code (`lowMinor`, `highMinor`, `currency`) instead of
// US dollars, stated with `amountText`; a snapshot names its trade instead of a segment id and
// slug; whether the norms may reach the customer is `InboxAiSettings.playbook.usePriceNorms` (the
// source's `pricing.disclosure` and `pricing.use_playbook_ranges`, which this inbox has not); the
// trade is `InboxAiSettings.playbook.trade`. No playbook is stored yet: the turn uses the
// built-in placeholder of the trade (`effectivePlaybook(null, trade)`).
//
// The playbook section is the second part of the system prompt, shared by every business of the
// trade with the same pricing choice. A playbook is written from web research and edited by
// people, so its text is placed as data (angle brackets neutralized) inside one tag; the core
// prompt says how to use it.
//
// Price norms are the exception to "the whole playbook is shown": they are general figures for a
// trade and a region, not this business's prices, so the model sees them only when the business
// lets the AI use them (`playbookPricesAllowed`). The output guard (TINB3S05) allows a playbook
// figure under the same condition and from the same list (`playbookPriceAmounts`), so what the
// model is shown and what it may say cannot drift apart.
import { currencyDigits, isCurrency } from '@erp/money';
import { z } from 'zod';
import { moneyAmounts } from '../guard/money.ts';
import type { InboxAiSettings } from '../settings.ts';
import { placeholderPlaybook } from './placeholder-playbooks.ts';
import { amountText, dataLine, dataText, lines } from './text.ts';

// ---------- the playbook document ----------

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

/** An amount in minor units as the number a text states, in major units ("$1,500" is 1500). */
function majorAmount(amountMinor: number, currency: string): number {
  return amountMinor / 10 ** currencyDigits(currency);
}

/** "about USD 149.50 per visit (US)", "USD 400 to USD 1,500 per repair (Colorado Front Range)". */
export function formatPriceNorm(norm: PlaybookPriceNorm): string {
  const range =
    norm.lowMinor === norm.highMinor
      ? `about ${amountText(norm.lowMinor, norm.currency)}`
      : `${amountText(norm.lowMinor, norm.currency)} to ${amountText(norm.highMinor, norm.currency)}`;
  return `${range} ${norm.unit} (${norm.region})`;
}

// ---------- what may be shown ----------

/** Whether the playbook's price norms may reach the customer: the business chose so. */
export function playbookPricesAllowed(settings: Pick<InboxAiSettings, 'playbook'>): boolean {
  return settings.playbook.usePriceNorms;
}

/** The price norms the model is shown: all of them when allowed, none otherwise. */
export function visiblePriceNorms(
  document: PlaybookDocument,
  settings: Pick<InboxAiSettings, 'playbook'>,
): readonly PlaybookPriceNorm[] {
  return playbookPricesAllowed(settings) ? document.priceNorms : [];
}

function priceNormLine(norm: PlaybookPriceNorm): string {
  const notes =
    norm.notes === null || norm.notes.trim().length === 0 ? '' : ` (${dataLine(norm.notes)})`;
  return `- ${dataLine(norm.job)}: ${dataLine(formatPriceNorm(norm))}${notes}`;
}

/**
 * Every figure in the price norms as the model is shown them, in major units: the two ends of
 * each range and any amount in its notes. This is the list the output guard allows.
 */
export function playbookPriceAmounts(norms: readonly PlaybookPriceNorm[]): number[] {
  return [
    ...new Set(
      norms.flatMap((norm) => [
        majorAmount(norm.lowMinor, norm.currency),
        majorAmount(norm.highMinor, norm.currency),
        ...(norm.notes === null ? [] : moneyAmounts(dataLine(norm.notes))),
      ]),
    ),
  ];
}

// ---------- rendering ----------

function section<T>(title: string, items: readonly T[], line: (item: T, index: number) => string) {
  if (items.length === 0) return null;
  return lines(`# ${title}`, ...items.map(line));
}

function renderDocument(
  document: PlaybookDocument,
  priceNorms: readonly PlaybookPriceNorm[],
): string {
  const parts = [
    section(
      'Common jobs',
      document.commonJobs,
      (job) => `- ${dataLine(job.name)}: ${dataLine(job.scope)}`,
    ),
    section(
      'How customers describe problems',
      document.customerLanguage,
      (item) => `- "${dataLine(item.phrase)}": ${dataLine(item.meaning)}`,
    ),
    section(
      'Urgency signals',
      document.urgencySignals,
      (item) => `- [${item.level}] ${dataLine(item.signal)}`,
    ),
    section(
      'Qualification questions, in the order they are usually asked',
      document.qualificationQuestions,
      (item, index) => `${index + 1}. ${dataLine(item.question)} (${dataLine(item.why)})`,
    ),
    section(
      'Objections and good answers',
      document.objections,
      (item) => `- "${dataLine(item.objection)}": ${dataLine(item.response)}`,
    ),
    section('Seasonal patterns', document.seasonalPatterns, (item) => `- ${dataLine(item)}`),
    section(
      "Price norms for the trade (general figures for the region named, never this business's own prices; the business's pricing rules say when you may state one)",
      priceNorms,
      priceNormLine,
    ),
    section(
      'Permits and regulations (mention carefully, never as legal advice)',
      document.permitsAndRegulations,
      (item) => `- ${dataLine(item)}`,
    ),
    section(
      'Vocabulary',
      document.vocabulary,
      (item) => `- ${dataLine(item.term)}: ${dataText(item.definition).replaceAll(/\s+/g, ' ')}`,
    ),
  ];
  return parts.filter((part): part is string => part !== null).join('\n\n');
}

/** The playbook in force, or the built-in placeholder of the trade when there is none. */
export function effectivePlaybook(
  playbook: PlaybookSnapshot | null,
  trade: string,
): { readonly label: string; readonly document: PlaybookDocument } {
  if (playbook !== null) {
    const own =
      (playbook.overriddenSections ?? []).length > 0 ? ", with this business's own sections" : '';
    return { label: `${playbook.trade} v${playbook.version}${own}`, document: playbook.document };
  }
  const placeholder = placeholderPlaybook(trade);
  return { label: `${placeholder.slug} (built-in placeholder)`, document: placeholder.document };
}

/** The trade as the playbook tag names it: the business's own word, or "general". */
function tradeName(playbook: PlaybookSnapshot | null, settings: InboxAiSettings): string {
  const trade = playbook?.trade ?? settings.playbook.trade;
  return trade.trim().length > 0 ? trade : 'general';
}

/** The whole playbook section, wrapped in its tag. */
export function renderPlaybookBlock(
  playbook: PlaybookSnapshot | null,
  settings: InboxAiSettings,
): string {
  const { label, document } = effectivePlaybook(playbook, settings.playbook.trade);
  const body = renderDocument(document, visiblePriceNorms(document, settings));
  return `<playbook trade="${dataLine(tradeName(playbook, settings))}" source="${dataLine(label)}">\n${body}\n</playbook>`;
}
