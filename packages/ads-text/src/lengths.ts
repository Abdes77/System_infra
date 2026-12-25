// The length limits of an ad's fields. The numbers and the vendor page of each stand in
// `rules/length.<platform>.json`; docs/research/advertising-text-rules.md quotes the pages.
import google from './rules/length.google.json' with { type: 'json' };
import linkedin from './rules/length.linkedin.json' with { type: 'json' };
import meta from './rules/length.meta.json' with { type: 'json' };
import microsoft from './rules/length.microsoft.json' with { type: 'json' };
import tiktok from './rules/length.tiktok.json' with { type: 'json' };
import type { AdsPlatform, TextField, TextKind, TextRule } from './types.ts';

type LengthRule = Extract<TextRule, { kind: 'length' }>;

/** The order of `AdText`. */
export const FIELD_ORDER: Readonly<Record<TextField, number>> = {
  headlines: 0,
  longHeadlines: 1,
  descriptions: 2,
  primaryTexts: 3,
  paths: 4,
  businessName: 5,
};

const RULES = ([google, microsoft, meta, tiktok, linkedin].flat() as LengthRule[]).sort(
  (a, b) => FIELD_ORDER[a.field] - FIELD_ORDER[b.field] || b.chars - a.chars,
);

/**
 * The length rules of a platform and kind, field by field in the order of `AdText`; empty for a
 * pair without rules. A field's main rule comes first. A further rule of the same field has a
 * smaller `chars` and means: at least `min` lines of the field are at most `chars` long.
 */
export function lengthRules(platform: AdsPlatform, textKind: TextKind): LengthRule[] {
  return RULES.filter((rule) => rule.platform === platform && rule.textKind === textKind);
}
