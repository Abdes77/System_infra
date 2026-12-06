// @erp/config: configuration formats, layers, `resolveConfig` and `planUpgrade`
// (docs/contracts/configuration.md). Pure and safe for the browser. The formats, layers and rules
// (S029) are in `./format`; the draft operations and the rebase (S031) are in `./ops`; the change
// list of a template upgrade (S033) is in `./diff`.

export * from './contract.ts';
export { planUpgrade } from './diff.ts';
export * from './features.ts';
export {
  changeIssues,
  effectiveConfig,
  migrateConfigDoc,
  parseConfigDoc,
  referencedIds,
  rolesOf,
  stackIssues,
  toSchemaView,
} from './format/index.ts';
export { applyOps, rebaseDraft } from './ops.ts';
export { resolveConfig } from './resolve.ts';
