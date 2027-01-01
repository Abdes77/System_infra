// Declaring settings (design part 37, M1, M6; autobuild/SPEC.md Q37.120). Ported from the owner's
// repository (THIRD_PARTY.md), adapted: a setting belongs to a module (not a category of one
// catalogue), its layers are default -> preset -> tenant, and labels are catalog keys.
import type { z } from 'zod';
import type { AnyField, FieldValue } from './fields.ts';
import { assertLabelKey, KEY_PATTERN, MODULE_PATTERN, SettingDeclarationError } from './names.ts';
import { validateSetting } from './validate.ts';

/** The layers a value is resolved through, lowest first (later wins). */
export const SETTING_LAYERS = ['default', 'preset', 'tenant'] as const;
export type SettingLayer = (typeof SETTING_LAYERS)[number];
/** The layers a value may be stored at; the default lives in code. */
export type StoredLayer = 'preset' | 'tenant';

const STORED_LAYERS: readonly StoredLayer[] = ['preset', 'tenant'];

/** Another page of the app on which this value is changed more easily, and what the link says. */
export interface SettingElsewhere {
  readonly href: string;
  readonly labelKey: string;
}

export interface SettingSpec<F extends AnyField> {
  module: string;
  key: string;
  field: F;
  default: NoInfer<FieldValue<F>>;
  /** Where an override may be stored. Default `['preset', 'tenant']`. */
  scopes?: readonly StoredLayer[];
  /** A tenant's administrator may change it. Default false; true needs `tenant` in scopes. */
  tenantEditable?: boolean;
  labelKey: string;
  helpKey?: string;
  /** Audit and logs say "changed", never the value. Default false. */
  sensitive?: boolean;
  elsewhere?: SettingElsewhere;
  /**
   * Only staff know of it: `settings.module.*` answers a tenant as if there were no such setting.
   * Default false; true needs scopes to be exactly `['preset']`.
   */
  staffOnly?: boolean;
}

/** One declared setting: everything the resolver, the store, the docs and a form need. */
export interface SettingDeclaration<T = unknown> {
  readonly module: string;
  readonly key: string;
  readonly field: AnyField;
  readonly schema: z.ZodType<T>;
  /** Deep-frozen, already tidied by the schema. */
  readonly default: T;
  readonly scopes: readonly StoredLayer[];
  readonly tenantEditable: boolean;
  readonly labelKey: string;
  readonly helpKey: string | null;
  readonly sensitive: boolean;
  readonly staffOnly: boolean;
  /** Left out when there is no better place. */
  readonly elsewhere?: SettingElsewhere;
}

/** A path of this app: one slash first (two, or a backslash, would leave the app), no space. */
const PAGE_PATTERN = /^\/(?![/\\])\S*$/;

/** Throws unless `value` is the address of a page of this app; `what` names the place. */
export function assertPage(value: unknown, what: string): asserts value is string {
  if (typeof value !== 'string' || !PAGE_PATTERN.test(value)) {
    refuse(`${what} must be the address of a page of this app (/settings/…).`);
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

export function refuse(message: string): never {
  throw new SettingDeclarationError(message);
}

/** Declares one setting. Its value type is the type of its field. Throws on a broken rule. */
export function defineSetting<F extends AnyField>(
  spec: SettingSpec<F>,
): SettingDeclaration<FieldValue<F>> {
  if (typeof spec.module !== 'string' || !MODULE_PATTERN.test(spec.module)) {
    refuse(`"${String(spec.module)}" is not a module name.`);
  }
  if (typeof spec.key !== 'string' || !KEY_PATTERN.test(spec.key)) {
    refuse(`"${String(spec.key)}" is not a setting key.`);
  }
  const name = `${spec.module}.${spec.key}`;
  assertLabelKey(spec.labelKey, `labelKey of ${name}`);
  if (spec.helpKey !== undefined) assertLabelKey(spec.helpKey, `helpKey of ${name}`);
  if (spec.elsewhere !== undefined) {
    assertPage(spec.elsewhere.href, `elsewhere.href of ${name}`);
    assertLabelKey(spec.elsewhere.labelKey, `elsewhere.labelKey of ${name}`);
  }
  if (
    spec.field === null ||
    typeof spec.field !== 'object' ||
    typeof spec.field.schema?.safeParse !== 'function'
  ) {
    refuse(`${name}: field must come from a builder of f.`);
  }

  const scopes = spec.scopes === undefined ? [...STORED_LAYERS] : [...spec.scopes];
  if (scopes.length === 0) refuse(`${name}: scopes must not be empty.`);
  for (const scope of scopes) {
    if (!STORED_LAYERS.includes(scope)) refuse(`${name}: "${String(scope)}" is not a scope.`);
  }
  if (new Set(scopes).size !== scopes.length) refuse(`${name}: a scope is listed twice.`);
  const tenantEditable = spec.tenantEditable ?? false;
  if (tenantEditable && !scopes.includes('tenant')) {
    refuse(`${name}: tenantEditable needs the scope "tenant".`);
  }
  const staffOnly = spec.staffOnly ?? false;
  if (staffOnly && (scopes.length !== 1 || scopes[0] !== 'preset')) {
    refuse(`${name}: staffOnly needs the scope "preset" and no other.`);
  }

  const schema = spec.field.schema as z.ZodType<FieldValue<F>>;
  const checked = validateSetting({ schema }, spec.default);
  if (!checked.ok) {
    const codes = checked.problems
      .map((problem) => `${problem.path.join('.') || '(value)'} ${problem.code}`)
      .join(', ');
    refuse(`${name}: the default is not valid (${codes}).`);
  }

  return Object.freeze({
    module: spec.module,
    key: spec.key,
    field: spec.field,
    schema,
    default: deepFreeze(checked.value),
    scopes: Object.freeze(scopes),
    tenantEditable,
    labelKey: spec.labelKey,
    helpKey: spec.helpKey ?? null,
    sensitive: spec.sensitive ?? false,
    ...(spec.elsewhere === undefined ? {} : { elsewhere: Object.freeze({ ...spec.elsewhere }) }),
    staffOnly,
  });
}

/** The settings of one module. */
export interface ModuleSettings {
  readonly module: string;
  readonly settings: readonly SettingDeclaration[];
  /** The module's own page, which draws it: the general form leaves the module out. */
  readonly page?: string;
  find(key: string): SettingDeclaration | undefined;
}

/** Groups the declarations of one module: all of that module, no key twice. */
export function defineModule(
  module: string,
  settings: readonly SettingDeclaration[],
  options: { page?: string } = {},
): ModuleSettings {
  if (typeof module !== 'string' || !MODULE_PATTERN.test(module)) {
    refuse(`"${String(module)}" is not a module name.`);
  }
  if (options.page !== undefined) assertPage(options.page, `page of ${module}`);
  const byKey = new Map<string, SettingDeclaration>();
  for (const declaration of settings) {
    if (declaration.module !== module) {
      refuse(`${declaration.module}.${declaration.key} is not a setting of module ${module}.`);
    }
    if (byKey.has(declaration.key)) refuse(`${module}.${declaration.key} is declared twice.`);
    byKey.set(declaration.key, declaration);
  }
  const list = Object.freeze([...settings]);
  return Object.freeze({
    module,
    settings: list,
    ...(options.page === undefined ? {} : { page: options.page }),
    find: (key: string) => byKey.get(key),
  });
}

/** Every module's settings, sorted by module name. */
export interface SettingsRegistry {
  modules(): readonly ModuleSettings[];
  module(name: string): ModuleSettings | undefined;
  find(module: string, key: string): SettingDeclaration | undefined;
}

/** Builds the registry; a module name may appear once. */
export function createRegistry(modules: readonly ModuleSettings[]): SettingsRegistry {
  const byName = new Map<string, ModuleSettings>();
  for (const entry of modules) {
    if (byName.has(entry.module)) refuse(`The module ${entry.module} is listed twice.`);
    byName.set(entry.module, entry);
  }
  const sorted = Object.freeze(
    [...modules].sort((a, b) => (a.module < b.module ? -1 : a.module > b.module ? 1 : 0)),
  );
  return Object.freeze({
    modules: () => sorted,
    module: (name: string) => byName.get(name),
    find: (module: string, key: string) => byName.get(module)?.find(key),
  });
}
