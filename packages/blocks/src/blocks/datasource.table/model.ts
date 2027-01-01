// Pure helpers of the block `datasource.table`: the values it asks with, the columns it shows, the
// text of a cell and what a refusal means to the reader. No React here.
import type { DataSourceColumn, DataSourceParam, ResolvedDataSource } from '@erp/config';
import type { Scope, ScopeValue } from '@erp/records/expr';
import { normalizeValue } from '@erp/records/model';
import { formatDate, formatDateTime, formatNumber } from '../../fields/format.ts';
import type { BlockDataError } from '../../hooks.ts';
import type { ParamOperand } from './settings.ts';

export type Cell = string | number | boolean | null;
export type ParamValues = Record<string, Cell>;

/** The value of an operand in the page scope; null when it has none. */
export function operandValue(operand: ParamOperand | undefined, scope: Scope): ScopeValue {
  if (!operand) return null;
  if ('value' in operand) return operand.value;
  const name = operand.var;
  if (name === 'user.id') return scope.user.id;
  if (name === 'now') return scope.now;
  if (name === 'today') return scope.today ?? scope.now.slice(0, 10);
  const bag = name.startsWith('page.')
    ? scope.page
    : name.startsWith('vars.')
      ? scope.vars
      : undefined;
  const key = name.slice(5);
  return bag && Object.hasOwn(bag, key) ? (bag[key] ?? null) : null;
}

/** The value as `dataSources.rows` takes it for a parameter of `type`; undefined when it cannot. */
function fitted(type: DataSourceParam['type'], value: Exclude<ScopeValue, null>): Cell | undefined {
  if (typeof value === 'object') return undefined;
  switch (type) {
    case 'text':
      return String(value);
    case 'number': {
      // `Number` reads a text of spaces alone as 0.
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
    }
    case 'boolean':
      if (typeof value === 'boolean') return value;
      return value === 'true' ? true : value === 'false' ? false : undefined;
    case 'date':
      return isDay(value) ? value : undefined;
  }
}

/** Why the block asks nothing at all: a text of `datasources:table`. */
export type Unasked = 'notSetUp' | 'invalidValue';

/**
 * The values of the source's parameters. An empty text is no value, as the server fills a text in.
 * A setting for a parameter the source no longer has is left out: the server would refuse it.
 */
export function paramValues(
  declared: readonly DataSourceParam[],
  settings: Readonly<Record<string, ParamOperand>>,
  scope: Scope,
): { params: ParamValues } | { unasked: Unasked } {
  const params: ParamValues = {};
  let invalid = false;
  for (const { name, type, required } of declared) {
    const operand = Object.hasOwn(settings, name) ? settings[name] : undefined;
    const value = operandValue(operand, scope);
    if (value === null || value === '') {
      if (required) return { unasked: 'notSetUp' };
      params[name] = null;
      continue;
    }
    const fits = fitted(type, value);
    if (fits === undefined) invalid = true;
    else params[name] = fits;
  }
  return invalid ? { unasked: 'invalidValue' } : { params };
}

export type ShownColumn = ResolvedDataSource['columns'][number];

/** The columns named in the settings, in that order; all of the source's when none is named. */
export function shownColumns(
  source: ResolvedDataSource,
  keys: readonly string[] | undefined,
): ShownColumn[] {
  if (!keys || keys.length === 0) return source.columns;
  return keys.flatMap((key) => source.columns.find((c) => c.key === key) ?? []);
}

const DAY = { id: '', key: '', type: 'date' } as const;
const INSTANT = { id: '', key: '', type: 'dateTime' } as const;
const isDay = (value: Cell): value is string =>
  typeof value === 'string' && normalizeValue(DAY, value).ok;

/** The text of a cell; a value that does not fit the column's type is shown as its own text. */
export function cellText(
  type: DataSourceColumn['type'],
  value: Exclude<Cell, null>,
  lang: string,
  words: { yes: string; no: string },
): string {
  if (type === 'number' && typeof value === 'number') return formatNumber(value, lang);
  if (type === 'boolean' && typeof value === 'boolean') return value ? words.yes : words.no;
  if (type === 'date' && isDay(value)) return formatDate(value, lang);
  if (type === 'datetime' && typeof value === 'string' && normalizeValue(INSTANT, value).ok) {
    return formatDateTime(value, lang);
  }
  return String(value);
}

export interface Problem {
  /** The catalog key of the text (namespace `datasources` unless it names another). */
  text: string;
  /** Whether asking again may help. */
  retry: boolean;
  /** The person is not given the source (any more): rows already here are not shown either. */
  gone?: true;
}

const NOT_GIVEN: Problem = { text: 'table.unavailable', retry: false, gone: true };

/** What a refusal of `dataSources.rows` means, by its code and path; never its message. */
export function problemOf(error: BlockDataError | null): Problem {
  switch (error?.code) {
    case 'NOT_FOUND':
    case 'FORBIDDEN':
      return NOT_GIVEN;
    case 'QUOTA_EXCEEDED':
      return { text: 'limits:quota.datasources.calls_month', retry: false };
    case 'RATE_LIMITED':
      return { text: 'table.rateLimited', retry: true };
    case 'VALIDATION': {
      const issues = error.issues ?? [];
      // Every code at `dataSource` says why the outside system gave no rows.
      if (issues.some((i) => i.path === 'dataSource'))
        return { text: 'table.noAnswer', retry: true };
      const params = issues.filter((i) => i.path.startsWith('params.'));
      if (params.some((i) => i.code === 'param_missing')) {
        return { text: 'table.notSetUp', retry: false };
      }
      if (params.length > 0) return { text: 'table.invalidValue', retry: false };
    }
  }
  return { text: 'table.failed', retry: true };
}
