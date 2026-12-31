// @erp/knowledge/playbooks: what a playbook document is and when one is good enough. Pure, like
// the rest of the package; besides it, only `@erp/money` (the currency check of the price norms).
// Add each new name here by name, never as a star export.

export type { PlaybookDiff, SectionDiff } from './diff.ts';
export { diffPlaybooks, summarizeDiff } from './diff.ts';
export type {
  ParsedPlaybook,
  ParsedSection,
  PlaybookIssue,
  PlaybookIssueCode,
  PlaybookSection,
} from './document.ts';
export {
  COMPLETENESS_MINIMUMS,
  completenessIssues,
  describeIssues,
  documentRuleIssues,
  normalizeUrl,
  PLAYBOOK_SECTION_LABELS,
  PLAYBOOK_SECTION_SCHEMAS,
  PLAYBOOK_SECTIONS,
  PlaybookDocument,
  PlaybookPriceNorm,
  PlaybookSnapshot,
  parsePlaybookDocument,
  parsePlaybookSchema,
  parsePlaybookSection,
} from './document.ts';
export type { OverridableSection } from './overrides.ts';
export { applyOverrides, isOverridableSection, OVERRIDABLE_SECTIONS } from './overrides.ts';
export { PLACEHOLDER_PLAYBOOK_SLUGS, placeholderPlaybook, tradeSegment } from './placeholders.ts';
export type { SearchLedger, SearchSource } from './sources.ts';
export { createSearchLedger, findSource, recordSearches } from './sources.ts';
export { starterPlaybook } from './starter.ts';
