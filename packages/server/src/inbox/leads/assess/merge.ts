// Merging what a turn learned into what is known of a lead (TINB4S05). Ported from the owner's
// Customer-Support repository, `packages/leads/src/assess/merge.ts`
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
// Changes: on `LeadFact` (no time stamp); an answer counts only with a quote, so a statement
// without one does not replace a quoted answer; the source's `plain` is `dataShort`.
import { dataShort } from '../../ai/prompt/text.ts';
import { type LeadFact, type LeadFactKey, MAX_QUOTE_CHARACTERS } from '../contract.ts';
import { counts, hasQuote, MIN_CONFIDENCE } from './criteria.ts';

export type LeadFacts = Readonly<Partial<Record<LeadFactKey, LeadFact>>>;

export interface MergeResult {
  readonly fields: LeadFacts;
  /** Keys whose stored fact changes. */
  readonly changed: readonly LeadFactKey[];
  /** Keys that were sent but kept as they were (a weaker statement than the stored one). */
  readonly kept: readonly LeadFactKey[];
}

/**
 * The newest statement wins, with two exceptions that keep a stated answer from being lost: a
 * guess (lower confidence, or no quote) does not replace a firmer answer that already counts, and
 * "would not say" (null) does not erase an answer that counts. A stored value that does not count
 * is always replaced.
 */
export function mergeFields(
  existing: LeadFacts,
  incoming: readonly LeadFact[],
  minimumConfidence = MIN_CONFIDENCE,
): MergeResult {
  const fields: Partial<Record<LeadFactKey, LeadFact>> = { ...existing };
  const changed: LeadFactKey[] = [];
  const kept: LeadFactKey[] = [];
  for (const entry of incoming) {
    const before = fields[entry.key];
    const quote =
      entry.quote === null ? null : dataShort(entry.quote, MAX_QUOTE_CHARACTERS) || null;
    if (before !== undefined) {
      const weaker = entry.confidence < before.confidence || !hasQuote(entry);
      if (counts(before, minimumConfidence) && (entry.value === null || weaker)) {
        kept.push(entry.key);
        continue;
      }
      if (
        JSON.stringify(before.value) === JSON.stringify(entry.value) &&
        before.confidence === entry.confidence &&
        before.quote === quote
      ) {
        continue;
      }
    }
    fields[entry.key] = { ...entry, quote };
    if (!changed.includes(entry.key)) changed.push(entry.key);
  }
  return { fields, changed, kept: [...new Set(kept)].filter((key) => !changed.includes(key)) };
}
