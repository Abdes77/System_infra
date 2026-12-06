// @erp/config: configuration formats, layers, `resolveConfig` and `planUpgrade`
// (docs/contracts/configuration.md). Pure and safe for the browser. The formats, layers and rules
// (S029) are in `./format`; the draft operations and the rebase (S031) are in `./ops`; `planUpgrade` is a stub until S033.
import type { ConfigLayer, UpgradeCurrent, UpgradePlan } from './contract.ts';

export * from './contract.ts';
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

const notBuilt = (name: string, step: string): Error =>
  new Error(`@erp/config: ${name} is not built yet (step ${step})`);

/** configuration.md §10: the change list of a template upgrade. */
export function planUpgrade(_current: UpgradeCurrent, _target: ConfigLayer): UpgradePlan {
  throw notBuilt('planUpgrade', 'S033');
}
