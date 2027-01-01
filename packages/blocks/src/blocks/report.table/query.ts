// What the report table reads: the totals of its groups and those of its total row. The component and
// the prefetch of a page (`BlockDefinition.lazyData`) both ask by these, so the keys are the same.
// Loaded with the component or a prefetch, never by the definition.
import type { ResolvedRecordType } from '@erp/config';
import { tableNeeds } from '@erp/print/report/screen';
import type { DataNeed, Scope } from '../../contract.ts';
import { allVisible, filterFields, totalsQueryOf } from '../../report/context.ts';
import type { TableSettings } from './settings.ts';

type Env = { recordTypes: readonly ResolvedRecordType[]; timeZone: string };
type TableNeeds = NonNullable<ReturnType<typeof tableNeeds>>;

/** The totals of the table; null when the person does not see its type or a field it names. */
export function tableTotals(settings: TableSettings, scope: Scope, env: Env): TableNeeds | null {
  const { typeId, groupBy, thenBy, measures, range, filter } = settings;
  const fields = [
    groupBy.field,
    thenBy?.field,
    ...measures.map((m) => (m.fn === 'count' ? undefined : m.field)),
    range?.fieldId,
    ...filterFields(filter),
  ];
  if (!allVisible(env.recordTypes, typeId, fields)) return null;
  return tableNeeds(settings, scope, env);
}

/** What the table reads before the user acts; nothing without the record types and the time zone. */
export function data(
  settings: TableSettings,
  scope: Scope,
  recordTypes?: readonly ResolvedRecordType[],
  _views?: unknown,
  env?: { timeZone: string },
): DataNeed[] {
  if (!recordTypes || !env) return [];
  const needs = tableTotals(settings, scope, { recordTypes, timeZone: env.timeZone });
  if (!needs) return [];
  return [needs.groups, ...(needs.foot ? [needs.foot] : [])].map((need) => ({
    source: 'records',
    kind: 'totals',
    ...totalsQueryOf(need, scope),
  }));
}
