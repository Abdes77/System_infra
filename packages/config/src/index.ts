// @erp/config: configuration formats, layers, `resolveConfig` and `planUpgrade`
// (docs/contracts/configuration.md). Pure and safe for the browser. Stubs until the steps named
// in each message build them: S029 (formats, layers, rules), S030 (`resolveConfig`), S031 (draft
// operations and the rebase), S033 (`planUpgrade`).
import type { PolicyUser, RoleDef } from '@erp/permissions';
import type { SchemaView } from '@erp/records/model';
import type {
  ConfigDoc,
  ConfigInput,
  ConfigIssue,
  ConfigLayer,
  ConfigObject,
  ConfigStack,
  DraftOp,
  DraftTarget,
  EffectiveConfig,
  ResolvedConfig,
  UpgradeCurrent,
  UpgradePlan,
} from './contract.ts';

export * from './contract.ts';

const notBuilt = (name: string, step: string): Error =>
  new Error(`@erp/config: ${name} is not built yet (step ${step})`);

/** configuration.md §11.2: a stored document of any known `schemaVersion`, in the current format. */
export function migrateConfigDoc(_input: unknown): ConfigDoc {
  throw notBuilt('migrateConfigDoc', 'S029');
}

/** configuration.md §11.3: `migrateConfigDoc`, then the format rules of §4.1. */
export function parseConfigDoc(_input: unknown): ConfigDoc {
  throw notBuilt('parseConfigDoc', 'S029');
}

/** configuration.md §3.5: the live objects of a stack. */
export function effectiveConfig(_stack: ConfigStack): EffectiveConfig {
  throw notBuilt('effectiveConfig', 'S029');
}

/** configuration.md §3.6: the record types and fields as the record store takes them. */
export function toSchemaView(_effective: EffectiveConfig): SchemaView {
  throw notBuilt('toSchemaView', 'S029');
}

/** configuration.md §3.6: the roles with these ids as `buildAccessPolicy` takes them. */
export function rolesOf(_effective: EffectiveConfig, _roleIds: readonly string[]): RoleDef[] {
  throw notBuilt('rolesOf', 'S029');
}

/** configuration.md §4.3: the ids an object names. */
export function referencedIds(_object: ConfigObject): string[] {
  throw notBuilt('referencedIds', 'S029');
}

/** configuration.md §4.2: what is wrong with a stack; empty for a sound one. */
export function stackIssues(_stack: ConfigStack): ConfigIssue[] {
  throw notBuilt('stackIssues', 'S029');
}

/** configuration.md §4.4: what a new stack changes that is permanent. */
export function changeIssues(_before: ConfigStack, _after: ConfigStack): ConfigIssue[] {
  throw notBuilt('changeIssues', 'S029');
}

/** configuration.md §5: what one user sees. */
export function resolveConfig(
  _input: ConfigInput,
  _roles: readonly string[],
  _user: PolicyUser,
): ResolvedConfig {
  throw notBuilt('resolveConfig', 'S030');
}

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
