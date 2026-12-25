// @erp/ads-text: the text of an ad. Pure: no workspace package, no Node built-in (design part 41,
// 14.7; the import rule is test/imports.test.ts).
export { CHECKED_LANGUAGES, checkAdText } from './check.ts';
export { textLength } from './count.ts';
export { lengthRules } from './lengths.ts';
export type {
  AdsPlatform,
  AdText,
  Category,
  RuleSource,
  TextFacts,
  TextField,
  TextIssue,
  TextIssueCode,
  TextKind,
  TextRule,
} from './types.ts';
