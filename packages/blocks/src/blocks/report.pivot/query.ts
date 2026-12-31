// What the cross table reads: its cells, the order and totals of its columns, the totals of its rows
// and the corner. The component and the prefetch of a page (`BlockDefinition.lazyData`) both ask by
// these, so the keys are the same. Loaded with the component or a prefetch, never by the definition.
import type { ResolvedRecordType } from '@erp/config';
import { type PivotNeeds, pivotNeeds } from '@erp/print/report/screen';
import type { DataNeed, Scope } from '../../contract.ts';
import { allVisible, filterFields, totalsQueryOf } from '../../report/context.ts';
import type { PivotSettings } from './settings.ts';

type Env = { recordTypes: readonly ResolvedRecordType[]; timeZone: string };

/** The totals of the table; null when the person does not see its type or a field it names. */
export function pivotTotals(settings: PivotSettings, scope: Scope, env: Env): PivotNeeds | null {
  const { typeId, rows, columns, measure, range, filter } = settings;
  const fields = [
    rows.field,
    columns.field,
    measure.fn === 'count' ? undefined : measure.field,
    range?.fieldId,
    ...filterFields(filter),
  ];
  if (!allVisible(env.recordTypes, typeId, fields)) return null;
  return pivotNeeds(settings, scope, env);
}

/** The needs that are asked: those the settings want. */
export const askedOf = ({ cells, columns, rows, total }: PivotNeeds) =>
  [cells, columns, rows, total].filter((need) => need !== null);

/** What the table reads before the user acts; nothing without the record types and the time zone. */
export function data(
  settings: PivotSettings,
  scope: Scope,
  recordTypes?: readonly ResolvedRecordType[],
  _views?: unknown,
  env?: { timeZone: string },
): DataNeed[] {
  if (!recordTypes || !env) return [];
  const needs = pivotTotals(settings, scope, { recordTypes, timeZone: env.timeZone });
  if (!needs) return [];
  return askedOf(needs).map((need) => ({
    source: 'records',
    kind: 'totals',
    ...totalsQueryOf(need, scope),
  }));
}
