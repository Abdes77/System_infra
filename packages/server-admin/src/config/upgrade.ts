// Template upgrades of tenants, staff only (docs/contracts/configuration.md §10.7, R17). Each
// tenant is planned with `planUpgrade` and written with `commitVersion` (one `commitChange`, which
// also rebases an open draft); a tenant that fails stops nobody. Staff's choices on merged patch
// overrides (design part 4, 3.4) are given per tenant, and each tenant is planned with its own
// only. Rolling an upgrade back is the ordinary `rollback` of `@erp/config/server` to the version
// before it (§7.15).
import {
  ConfigConflictError,
  type ConfigIssue,
  type ConfigLayer,
  ID_PATTERN,
  type Pin,
  planUpgrade,
  type UpgradeChoices,
  type UpgradeCurrent,
  type UpgradePlan,
} from '@erp/config';
import { commitVersion, getDraft, getPublished, getStoredDraft } from '@erp/config/server';
import { type Actor, getTenantDb, platformApi, ValidationError } from '@erp/db';

/** The result for one tenant; a failed tenant wrote nothing. */
export type UpgradeOutcome =
  | { tenantId: string; ok: true; version: number; plan: UpgradePlan }
  | { tenantId: string; ok: false; code: string; message: string; issues?: ConfigIssue[] };

/** At most this many tenants per call (§10.7). */
export const UPGRADE_TENANTS_MAX = 100;

/** The error codes an outcome names as they are; anything else is `ERROR` (§10.7). */
const KNOWN_CODES = new Set(['VALIDATION', 'CONFLICT', 'CONFIG_FORMAT', 'TENANT_NOT_FOUND']);

const invalid = (path: string, code: ConfigIssue['code']): ValidationError =>
  new ValidationError([{ path, code }]);

/** Published template versions never change (§9.1), so they are kept for the life of the process. */
const layerCache = new Map<string, ConfigLayer>();

/** The published template version a pin names, or null. */
async function layerOf(pin: Pin): Promise<ConfigLayer | null> {
  if (typeof pin?.templateId !== 'string' || !ID_PATTERN.test(pin.templateId)) return null;
  if (!Number.isInteger(pin.version) || pin.version < 1) return null;
  const key = `${pin.templateId}:${pin.version}`;
  const cached = layerCache.get(key);
  if (cached) return cached;
  const found = await platformApi().template_version(pin.templateId, pin.version);
  if (!found) return null;
  const layer = { templateId: found.templateId, version: found.version, doc: found.doc };
  layerCache.set(key, layer);
  return layer;
}

/** The outcome of an error: its code when it is one §10.7 names, its message and its issues. */
function failed(tenantId: string, error: unknown): UpgradeOutcome {
  const { code, message, issues } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
    issues?: unknown;
  };
  const outcome: UpgradeOutcome = {
    tenantId,
    ok: false,
    code: typeof code === 'string' && KNOWN_CODES.has(code) ? code : 'ERROR',
    message: typeof message === 'string' && message !== '' ? message : String(error),
  };
  if (Array.isArray(issues)) outcome.issues = issues as ConfigIssue[];
  return outcome;
}

/**
 * What `planUpgrade` takes for one tenant: its published version on its layers and, with an open
 * draft, the draft as the store holds it (`getStoredDraft`: its patch entries as patches, so the
 * plan's draft is the one the store will hold after the upgrade). Throws when the tenant has no
 * configuration or its draft is not based on the published version.
 */
export async function upgradeCurrentOf(
  db: ReturnType<typeof getTenantDb>,
  layerOfPin: (pin: Pin) => Promise<ConfigLayer | null> = layerOf,
): Promise<{ current: UpgradeCurrent; version: number; hasDraft: boolean }> {
  const published = await getPublished(db);
  const draft = await getDraft(db);
  if (!published || !draft) throw new ConfigConflictError('not_provisioned');
  // §7.7: the base of an open draft is always the published version; otherwise a write came between
  if (draft.open && draft.baseVersion !== published.version) {
    throw new ConfigConflictError('stale_base');
  }
  const layers: ConfigLayer[] = [];
  for (const pin of published.pins) {
    const layer = await layerOfPin(pin);
    if (!layer) throw new Error(`template version ${pin.templateId}@${pin.version} is missing`);
    layers.push(layer);
  }
  const current: UpgradeCurrent = { layers, doc: published.doc };
  if (draft.open) {
    const stored = await getStoredDraft(db);
    if (!stored) throw new ConfigConflictError('stale_base');
    current.draft = stored;
  }
  return { current, version: published.version, hasDraft: draft.open };
}

/** One tenant: read, plan and write the upgraded version. Throws when the tenant fails. */
async function upgradeOne(
  tenantId: string,
  target: ConfigLayer,
  actor: Actor,
  choices: UpgradeChoices | undefined,
): Promise<UpgradeOutcome> {
  const db = getTenantDb(tenantId);
  const { current, version } = await upgradeCurrentOf(db);
  const plan = planUpgrade(current, target, choices);
  if (plan.issues.length > 0) {
    throw new ValidationError(plan.issues, 'the upgraded configuration has issues');
  }
  const info = await commitVersion(db, actor, {
    source: 'upgrade',
    expectedVersion: version,
    pins: plan.pins,
    doc: plan.doc,
  });
  return { tenantId, ok: true, version: info.version, plan };
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * configuration.md §10.7: upgrades each tenant to `target` on its own; one outcome per different
 * tenant id, in the order of first occurrence. The whole call is refused only for a bad list of
 * tenants, `choices` that are no object or name a tenant that is not in the call, or a target
 * that is no published template version. Each tenant is planned with its own entry of `choices`
 * only; a choice `planUpgrade` refuses (an object that is no merged item of that tenant's plan, a
 * unit choice its status does not allow) fails that tenant alone, with nothing written for it.
 */
export async function applyUpgrade(
  tenantIds: readonly string[],
  target: Pin,
  actor: Actor,
  choices?: Record<string, UpgradeChoices>,
): Promise<UpgradeOutcome[]> {
  if (
    !Array.isArray(tenantIds) ||
    tenantIds.length === 0 ||
    tenantIds.length > UPGRADE_TENANTS_MAX
  ) {
    throw invalid('tenantIds', 'out_of_range');
  }
  if (choices !== undefined) {
    const called = new Set(tenantIds);
    if (!isPlainObject(choices) || Object.keys(choices).some((id) => !called.has(id))) {
      throw invalid('choices', 'invalid_shape');
    }
  }
  const layer = await layerOf(target);
  if (!layer) throw invalid('target', 'unknown_template_version');
  const outcomes: UpgradeOutcome[] = [];
  for (const tenantId of new Set(tenantIds)) {
    const mine = choices && Object.hasOwn(choices, tenantId) ? choices[tenantId] : undefined;
    try {
      outcomes.push(await upgradeOne(tenantId, layer, actor, mine));
    } catch (error) {
      outcomes.push(failed(tenantId, error));
    }
  }
  return outcomes;
}
