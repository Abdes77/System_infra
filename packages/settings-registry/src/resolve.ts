// Resolving a module's settings through the layers default -> preset -> tenant, and the
// per-setting view a settings form needs (design part 37, M6; autobuild/SPEC.md Q37.120).
// Ported from the owner's repository (THIRD_PARTY.md), adapted: the scopes global, segment and
// business became the layers preset and tenant, the registry is the module's declarations,
// access rules are not here (the server checks permissions), and a reset leaves a tombstone.
// Pure: no database, no clock, safe in a browser.
import type { ModuleSettings, SettingDeclaration, SettingLayer, StoredLayer } from './define.ts';
import { hashValue } from './hash.ts';
import { type SettingProblem, validateSetting } from './validate.ts';

/** One stored row of a layer, as the store reads it. */
export interface StoredValue {
  key: string;
  value: unknown;
  /** Version of the key in its layer. Null for rows that were never stored (tests, previews). */
  version: number | null;
  /** ISO 8601. */
  updatedAt: string | null;
  /** A tenant row kept as a tombstone after a reset: counts as absent, keeps its version. */
  cleared?: boolean;
}

/** The stored rows that apply to one tenant, by layer. A missing layer has no rows. */
export interface SettingLayers {
  preset?: readonly StoredValue[];
  tenant?: readonly StoredValue[];
}

export interface ResolvedSetting<T = unknown> {
  key: string;
  value: T;
  source: SettingLayer;
  version: number | null;
  updatedAt: string | null;
}

/** A stored row that was skipped, and why. Never carries the value. */
export interface SettingIssue {
  layer: StoredLayer;
  key: string;
  reason: 'unknown_key' | 'scope_not_allowed' | 'invalid_value';
  problems: SettingProblem[];
}

export interface ResolvedModule {
  module: string;
  settings: Readonly<Record<string, ResolvedSetting>>;
  issues: readonly SettingIssue[];
  /** `hashValue({ key: value, ... })` of the resolved values: changes exactly when one changes. */
  hash: string;
}

export interface SettingViewEntry {
  key: string;
  /** The value in force. */
  value: unknown;
  source: SettingLayer;
  /** What applies without the tenant's own row. */
  inherited: { value: unknown; source: 'default' | 'preset' };
  /** The tenant's live row as stored, even when invalid; null when there is none or it was cleared. */
  tenant: { value: unknown; version: number | null; valid: boolean } | null;
  /** The version a set must name: the live row's, a tombstone's too; null when no row ever existed. */
  tenantVersion: number | null;
  tenantEditable: boolean;
}

const LAYER_ORDER: readonly StoredLayer[] = ['preset', 'tenant'];

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Rows of one layer by own key (a Map, never `obj[key]`); the last row of a key wins. */
function rowsByKey(rows: readonly StoredValue[] | undefined): Map<string, StoredValue> {
  const byKey = new Map<string, StoredValue>();
  for (const row of rows ?? []) byKey.set(row.key, row);
  return byKey;
}

/** The outcome of reading one row of one layer for one declaration. */
type RowCheck = { ok: true; value: unknown } | { ok: false; issue: SettingIssue };

function checkRow(declaration: SettingDeclaration, layer: StoredLayer, row: StoredValue): RowCheck {
  if (!declaration.scopes.includes(layer)) {
    return {
      ok: false,
      issue: { layer, key: row.key, reason: 'scope_not_allowed', problems: [] },
    };
  }
  const checked = validateSetting(declaration, row.value);
  if (!checked.ok) {
    return {
      ok: false,
      issue: { layer, key: row.key, reason: 'invalid_value', problems: checked.problems },
    };
  }
  return { ok: true, value: checked.value };
}

/**
 * Resolves one setting. Precedence, later wins: default, preset, tenant. A stored row counts
 * only when its layer is one of the setting's `scopes` and the value passes `validateSetting`;
 * otherwise it is skipped with an issue and the layer below applies. A `cleared` row is skipped
 * without an issue. The resolved value is the tidied value, deep-frozen.
 */
export function resolveSetting<T>(
  declaration: SettingDeclaration<T>,
  layers: SettingLayers,
): { setting: ResolvedSetting<T>; issues: SettingIssue[] } {
  return resolveWith(declaration, {
    preset: rowsByKey(layers.preset),
    tenant: rowsByKey(layers.tenant),
  });
}

function resolveWith<T>(
  declaration: SettingDeclaration<T>,
  rows: Readonly<Record<StoredLayer, Map<string, StoredValue>>>,
): { setting: ResolvedSetting<T>; issues: SettingIssue[] } {
  let setting: ResolvedSetting<T> = {
    key: declaration.key,
    value: declaration.default,
    source: 'default',
    version: null,
    updatedAt: null,
  };
  const issues: SettingIssue[] = [];
  for (const layer of LAYER_ORDER) {
    const row = rows[layer].get(declaration.key);
    if (row === undefined || row.cleared === true) continue;
    const checked = checkRow(declaration as SettingDeclaration, layer, row);
    if (!checked.ok) {
      issues.push(checked.issue);
      continue;
    }
    setting = {
      key: declaration.key,
      value: deepFreeze(checked.value) as T,
      source: layer,
      version: row.version,
      updatedAt: row.updatedAt,
    };
  }
  return { setting, issues };
}

/** Rows whose key the module does not declare, one issue each, by own key lookup. */
function unknownKeyIssues(
  mod: ModuleSettings,
  rows: Readonly<Record<StoredLayer, Map<string, StoredValue>>>,
): SettingIssue[] {
  const issues: SettingIssue[] = [];
  for (const layer of LAYER_ORDER) {
    for (const [key, row] of rows[layer]) {
      if (row.cleared === true || mod.find(key) !== undefined) continue;
      issues.push({ layer, key, reason: 'unknown_key', problems: [] });
    }
  }
  return issues;
}

function compareIssues(a: SettingIssue, b: SettingIssue): number {
  const byLayer = LAYER_ORDER.indexOf(a.layer) - LAYER_ORDER.indexOf(b.layer);
  if (byLayer !== 0) return byLayer;
  if (a.key === b.key) return 0;
  return a.key < b.key ? -1 : 1;
}

function layerRows(layers: SettingLayers): Record<StoredLayer, Map<string, StoredValue>> {
  return { preset: rowsByKey(layers.preset), tenant: rowsByKey(layers.tenant) };
}

/**
 * Resolves every setting of a module. The result is frozen. Stored rows are not trusted: an
 * undeclared key (`__proto__` and `constructor` included), a row at a layer outside the
 * setting's `scopes` and a value that fails validation are skipped and reported in `issues`
 * (sorted by layer, then key), never with the value. `hash` changes exactly when a resolved
 * value changes, whatever the order of the rows or the layer a value comes from.
 */
export function resolveModule(mod: ModuleSettings, layers: SettingLayers): ResolvedModule {
  const rows = layerRows(layers);
  const settings: Record<string, ResolvedSetting> = {};
  const values: Record<string, unknown> = {};
  const issues = unknownKeyIssues(mod, rows);
  for (const declaration of mod.settings) {
    const resolved = resolveWith(declaration, rows);
    settings[declaration.key] = Object.freeze(resolved.setting);
    values[declaration.key] = resolved.setting.value;
    issues.push(...resolved.issues);
  }
  issues.sort(compareIssues);
  return Object.freeze({
    module: mod.module,
    settings: Object.freeze(settings),
    issues: Object.freeze(issues.map((issue) => Object.freeze(issue))),
    hash: hashValue(values),
  });
}

/**
 * Everything a settings form shows, per setting in declaration order: the value in force and
 * its source, what it would be without the tenant's own row, that row (also when invalid, as
 * stored but not in force, so it can be fixed or reset), the version a set must name and
 * whether the tenant may edit it. `issues` are those of `resolveModule`.
 */
export function moduleView(
  mod: ModuleSettings,
  layers: SettingLayers,
): { entries: SettingViewEntry[]; issues: SettingIssue[] } {
  const rows = layerRows(layers);
  const presetOnly = { preset: rows.preset, tenant: new Map<string, StoredValue>() };
  const entries: SettingViewEntry[] = [];
  const issues = unknownKeyIssues(mod, rows);
  for (const declaration of mod.settings) {
    const resolved = resolveWith(declaration, rows);
    const inherited = resolveWith(declaration, presetOnly).setting;
    const row = rows.tenant.get(declaration.key);
    const live = row !== undefined && row.cleared !== true ? row : undefined;
    entries.push({
      key: declaration.key,
      value: resolved.setting.value,
      source: resolved.setting.source,
      inherited: {
        value: inherited.value,
        source: inherited.source === 'preset' ? 'preset' : 'default',
      },
      tenant:
        live === undefined
          ? null
          : {
              value: live.value,
              version: live.version,
              valid: checkRow(declaration, 'tenant', live).ok,
            },
      tenantVersion: row?.version ?? null,
      tenantEditable: declaration.tenantEditable,
    });
    issues.push(...resolved.issues);
  }
  issues.sort(compareIssues);
  return { entries, issues };
}
