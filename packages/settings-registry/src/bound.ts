// A module that keeps its settings itself (design part 60, D9 and 4.6; autobuild/SPEC.md Q60.60):
// its values stay in its own table, with their versions, feature and grant, and are read and written
// with the module's own two procedures. Here it declares its fields as any other module does, and
// how an answer becomes values (`pick`) and values become an input (`input`). Both are pure.
import {
  assertPage,
  defineModule,
  type ModuleSettings,
  refuse,
  type SettingDeclaration,
} from './define.ts';
import type { AnyField } from './fields.ts';
import { assertLabelKey } from './names.ts';

/** What the values belong to where that is not the company: a member of the procedures' input. */
export interface BoundParam {
  readonly field: AnyField;
  readonly labelKey: string;
  readonly helpKey?: string;
}

/** What `pick` reads out of an answer. */
export interface BoundAnswer {
  /** The value of each setting, by its key. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Null where the module's table has no version: then the last save wins. */
  readonly version: number | null;
  /** False: this person may read but not write, whatever the grant says. */
  readonly canEdit?: boolean;
}

export interface BoundSpec {
  /** The address of the module's own page. */
  readonly page: string;
  readonly params?: Readonly<Record<string, BoundParam>>;
  readonly read: {
    readonly procedure: string;
    pick(answer: unknown): BoundAnswer;
  };
  readonly write: {
    readonly procedure: string;
    /**
     * The input of `procedure`. `answer` is what was read last: members a newer server sent and
     * this browser does not know go back as they came.
     */
    input(
      values: Readonly<Record<string, unknown>>,
      version: number | null,
      params: Readonly<Record<string, unknown>>,
      answer: unknown,
    ): unknown;
    /** By key, where its value stands in the input (`rules.timeZone`): a refusal finds its field. */
    readonly paths: Readonly<Record<string, string>>;
  };
  /** No longer served. A name is permanent once it is in `main`, so the declaration stays. */
  readonly retired?: true;
}

export interface BoundModule extends Pick<ModuleSettings, 'module' | 'settings' | 'find'> {
  readonly spec: BoundSpec;
}

/** `<name>.<name>`, two segments or more, as the contract's router names its procedures. */
const PROCEDURE_PATTERN = /^[a-z][A-Za-z0-9]*(?:\.[a-z][A-Za-z0-9]*)+$/;
const PARAM_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** A place in an input: names or positions, joined with dots. */
const PLACE_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*$/;

function checkProcedure(module: string, what: string, value: unknown): void {
  if (typeof value !== 'string' || !PROCEDURE_PATTERN.test(value)) {
    refuse(`${module}: ${what} "${String(value)}" is not the path of a procedure.`);
  }
  if (value.startsWith('settings.module.')) {
    refuse(`${module}: ${what} "${value}" belongs to the settings registry, not to the module.`);
  }
}

function checkFunction(module: string, what: string, value: unknown): void {
  if (typeof value !== 'function') refuse(`${module}: ${what} must be a function.`);
}

function checkSetting({ module, key, scopes, ...setting }: SettingDeclaration): void {
  const name = `${module}.${key}`;
  if (setting.staffOnly) {
    refuse(`${name}: the module keeps the value for the tenant, so it cannot be staffOnly.`);
  }
  if (scopes.length !== 1 || scopes[0] !== 'tenant') {
    refuse(`${name}: the module keeps the value, so its only scope is "tenant" (no preset).`);
  }
  if (setting.sensitive) refuse(`${name}: a sensitive setting cannot be kept by the module.`);
  if (!setting.tenantEditable) refuse(`${name}: it must be tenantEditable.`);
}

function paramsOf(module: string, params: Readonly<Record<string, BoundParam>>) {
  const copy = Object.entries(params).map(([name, param]) => {
    if (!PARAM_PATTERN.test(name)) refuse(`${module}: "${name}" cannot name a param.`);
    if (typeof param.field?.schema?.safeParse !== 'function') {
      refuse(`${module}: the field of param "${name}" must come from a builder of f.`);
    }
    assertLabelKey(param.labelKey, `labelKey of param "${name}" of ${module}`);
    if (param.helpKey !== undefined) {
      assertLabelKey(param.helpKey, `helpKey of param "${name}" of ${module}`);
    }
    return [name, Object.freeze({ ...param })] as const;
  });
  return Object.freeze(Object.fromEntries(copy));
}

function checkPaths(
  module: string,
  settings: readonly SettingDeclaration[],
  paths: Readonly<Record<string, string>>,
): void {
  const keys = new Set(settings.map((setting) => setting.key));
  for (const key of keys) {
    if (!Object.hasOwn(paths, key)) refuse(`${module}.${key}: write.paths does not name it.`);
  }
  const taken = new Map<string, string>();
  for (const [key, place] of Object.entries(paths)) {
    if (!keys.has(key)) refuse(`${module}: write.paths names "${key}", which is no setting.`);
    if (typeof place !== 'string' || !PLACE_PATTERN.test(place)) {
      refuse(`${module}.${key}: "${String(place)}" is no place in the input.`);
    }
    const other = taken.get(place);
    if (other !== undefined) {
      refuse(`${module}.${key}: write.paths gives it "${place}", the place of "${other}".`);
    }
    taken.set(place, key);
  }
}

/**
 * Declares the settings a module keeps itself. Throws `SettingDeclarationError` on a broken rule.
 * Whether the two procedures exist, and what their `meta` says, is checked by
 * `pnpm modules:catalogue`: this package cannot see the contract.
 */
export function defineBoundModule(
  module: string,
  spec: BoundSpec,
  settings: readonly SettingDeclaration[],
): BoundModule {
  const { settings: list, find } = defineModule(module, settings);
  if (list.length === 0) refuse(`${module}: it declares no settings.`);
  for (const setting of list) checkSetting(setting);
  assertPage(spec.page, `page of ${module}`);
  checkProcedure(module, 'read.procedure', spec.read.procedure);
  checkFunction(module, 'read.pick', spec.read.pick);
  checkProcedure(module, 'write.procedure', spec.write.procedure);
  checkFunction(module, 'write.input', spec.write.input);
  checkPaths(module, list, spec.write.paths);
  return Object.freeze({
    module,
    settings: list,
    find,
    spec: Object.freeze({
      ...spec,
      ...(spec.params === undefined ? {} : { params: paramsOf(module, spec.params) }),
      read: Object.freeze({ ...spec.read }),
      write: Object.freeze({ ...spec.write, paths: Object.freeze({ ...spec.write.paths }) }),
    }),
  });
}

/** A list of bound modules in which each stands once. */
export function defineBoundList(modules: readonly BoundModule[]): readonly BoundModule[] {
  const names = new Set<string>();
  for (const { module } of modules) {
    if (names.has(module)) refuse(`The module ${module} is listed twice.`);
    names.add(module);
  }
  return Object.freeze([...modules]);
}
