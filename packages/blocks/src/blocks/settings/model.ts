// Pure helpers of the block `settings`: what it asks for, which settings it draws, and what a
// refusal says of a value. No React here.
import type { Scope } from '@erp/records/expr';
import type { BlockDataError } from '../../hooks.ts';
import type { ModuleValues, SettingInfo, SettingsAccess } from '../../modules.ts';
import { operandValue } from '../datasource.table/model.ts';
import type { SettingsSettings } from './settings.ts';

export interface Asked {
  module: string;
  params?: ModuleValues;
}

/**
 * The module and its params in the page scope. Null while one of them has no value: without it the
 * server would answer for something else than the page means (another legal entity).
 */
export function askedOf(
  settings: Pick<SettingsSettings, 'module' | 'params'>,
  scope: Scope,
): Asked | null {
  const module = operandValue(settings.module, scope);
  if (typeof module !== 'string' || module === '') return null;
  const params = Object.entries(settings.params ?? {}).map(
    ([name, operand]) => [name, operandValue(operand, scope)] as const,
  );
  if (params.some(([, value]) => value === null || value === '')) return null;
  return params.length > 0 ? { module, params: Object.fromEntries(params) } : { module };
}

/** The settings named in `keys`, in that order; all of them when none is named. */
export function shownSettings(
  descriptions: readonly SettingInfo[],
  keys: readonly string[] | undefined,
): readonly SettingInfo[] {
  if (!keys || keys.length === 0) return descriptions;
  return keys.flatMap((key) => descriptions.find((one) => one.key === key) ?? []);
}

/** The same JSON value; the order of members means nothing. */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/** What is wrong inside one value, as its field places it. */
export interface Problem {
  path: string[];
  code: string;
}

/** The problems of one setting. A key may begin with another one and a dot: the longest is meant. */
export function problemsAt(
  access: Pick<SettingsAccess, 'problems' | 'descriptions'>,
  key: string,
): Problem[] {
  const under = (path: string, one: string) => path === one || path.startsWith(`${one}.`);
  return access.problems
    .filter(
      ({ path }) =>
        under(path, key) &&
        !access.descriptions.some(
          (other) => other.key.length > key.length && under(path, other.key),
        ),
    )
    .map(({ path, code }) => ({ path: path.slice(key.length).split('.').slice(1), code }));
}

/**
 * Whether the refusal of one setting's value says what is wrong with that value. One about something
 * else of the write (its key) stands at the setting as well, where "check the value" would mislead.
 */
export function blamesValue(error: BlockDataError, problems: readonly Problem[]): boolean {
  // Before the server sees a value, the only thing it is refused for is its size.
  if (error.code === 'BAD_REQUEST') return problems.some(({ code }) => code === 'too_large');
  if (problems.length === 0) return false;
  return error.issues?.some(({ path }) => path.split('.')[0] === 'value') ?? true;
}
