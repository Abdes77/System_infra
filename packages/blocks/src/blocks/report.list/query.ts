// What the list reads: its first page, and the columns the person sees. The component and the
// prefetch of a page (`BlockDefinition.lazyData`) both ask by this, so the keys are the same. Loaded
// with the component or a prefetch, never by the definition.
import type { ResolvedRecordType } from '@erp/config';
import { listNeed, type ReportField, reportField } from '@erp/print/report/screen';
import type { DataNeed, RecordsQuery, Scope } from '../../contract.ts';
import { allVisible, filterFields } from '../../report/context.ts';
import { bindScope, knownSort } from '../list/query.ts';
import type { ListSettings } from './settings.ts';

type Env = { recordTypes: readonly ResolvedRecordType[]; timeZone: string };

/** Rows one read may ask for (`LIST_LIMIT_MAX` of the record store, which refuses more). */
const ROWS_AT_ONCE = 200;

export interface ListRead {
  query: RecordsQuery & { limit: number };
  columns: ReportField[];
}

/**
 * The read of the list; null when the person does not see its type, a field of its condition or
 * range, or any of its columns. A column or a sort they do not see is left out, as the configuration
 * they get leaves it out.
 */
export function listRead(settings: ListSettings, scope: Scope, env: Env): ListRead | null {
  const { typeId, range, filter: own, sort } = settings;
  const type = env.recordTypes.find((t) => t.id === typeId);
  const conditions = [range?.fieldId, ...filterFields(own)];
  if (!type || !allVisible(env.recordTypes, typeId, conditions)) return null;
  const columns = settings.columns
    .map((ref) => reportField(env.recordTypes, typeId, ref))
    .filter((field) => field !== undefined);
  const need = listNeed(settings, scope, env);
  if (!need || columns.length === 0) return null;
  const filter = bindScope(need.filter, scope);
  return {
    query: {
      typeId,
      ...(filter ? { filter } : {}),
      ...(sort ? { sort: knownSort(type, sort) } : {}),
      limit: Math.min(settings.limit, ROWS_AT_ONCE),
    },
    columns,
  };
}

/** What the list reads before the user acts; nothing without the record types and the time zone. */
export function data(
  settings: ListSettings,
  scope: Scope,
  recordTypes?: readonly ResolvedRecordType[],
  _views?: unknown,
  env?: { timeZone: string },
): DataNeed[] {
  if (!recordTypes || !env) return [];
  const read = listRead(settings, scope, { recordTypes, timeZone: env.timeZone });
  return read ? [{ source: 'records', kind: 'list', ...read.query }] : [];
}
