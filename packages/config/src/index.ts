// @erp/config: configuration formats, layers, `resolveConfig` and `planUpgrade`
// (docs/contracts/configuration.md). Pure and safe for the browser. The formats, layers and rules
// (S029) are in `./format`; the draft operations and the rebase (S031) are in `./ops`; the change
// list of a template upgrade (S033) is in `./diff`; the document of a non-publisher's preview
// (T04S03) is in `./preview`; what of a body needs `builder.role_apps` (T04S10) is in `./role-apps`;
// the patches of overrides and their merge (T04S14) are in `./merge`.

export * from './contract.ts';
export { planUpgrade } from './diff.ts';
export * from './features.ts';
export {
  changeIssues,
  effectiveConfig,
  isPatchEntry,
  migrateConfigDoc,
  parseConfigDoc,
  referencedIds,
  rolesOf,
  stackIssues,
  toSchemaView,
} from './format/index.ts';
export {
  CONFIG_LIMIT_KEYS,
  type ConfigLimits,
  configLimitsOf,
  DEFAULT_CONFIG_LIMITS,
} from './limits.ts';
export {
  applyPatch,
  diffBody,
  isObjectPatch,
  type MergeChoices,
  materialize,
  rebasePatch,
} from './merge.ts';
export { applyOps, rebaseDraft } from './ops.ts';
export { PREVIEW_DRAFT_KINDS, previewDoc } from './preview.ts';
export { resolveConfig } from './resolve.ts';
export { type RoleAppUnits, roleAppUnits } from './role-apps.ts';
