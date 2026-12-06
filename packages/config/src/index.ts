// @erp/config: configuration formats, layers, `resolveConfig` and `planUpgrade`
// (docs/contracts/configuration.md). Pure and safe for the browser. The formats, layers and rules
// (S029) are in `./format`; the rest are stubs until the steps named in each message build them:
// S031 (draft operations and the rebase), S033 (`planUpgrade`).
import type {
  ConfigDoc,
  ConfigLayer,
  DraftOp,
  DraftTarget,
  UpgradeCurrent,
  UpgradePlan,
} from './contract.ts';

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
export { resolveConfig } from './resolve.ts';

const notBuilt = (name: string, step: string): Error =>
  new Error(`@erp/config: ${name} is not built yet (step ${step})`);

/** configuration.md §6: a draft document after a list of operations. */
export function applyOps(_target: DraftTarget, _ops: readonly DraftOp[]): ConfigDoc {
  throw notBuilt('applyOps', 'S031');
}

/** configuration.md §7.8: a draft moved from one base document to another. */
export function rebaseDraft(_oldBase: unknown, _newBase: unknown, _draft: unknown): ConfigDoc {
  throw notBuilt('rebaseDraft', 'S031');
}

/** configuration.md §10: the change list of a template upgrade. */
export function planUpgrade(_current: UpgradeCurrent, _target: ConfigLayer): UpgradePlan {
  throw notBuilt('planUpgrade', 'S033');
}
