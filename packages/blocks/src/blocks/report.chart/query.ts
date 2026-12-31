// What the chart reads: the totals of its groups. The component and the prefetch of a page
// (`BlockDefinition.lazyData`) both ask by these, so the keys are the same. Loaded with the component
// or a prefetch, never by the definition.
import type { ResolvedRecordType } from '@erp/config';
import { chartNeeds } from '@erp/print/report/screen';
import type { DataNeed, Scope } from '../../contract.ts';
import { allVisible, filterFields, totalsQueryOf } from '../../report/context.ts';
import type { ChartSettings } from './settings.ts';

type Env = { recordTypes: readonly ResolvedRecordType[]; timeZone: string };

/** The totals of the chart; null when the person does not see its type or a field it names. */
export function chartTotals(settings: ChartSettings, scope: Scope, env: Env) {
  const { typeId, groupBy, seriesBy, measure, range, filter } = settings;
  const fields = [
    groupBy.field,
    seriesBy?.field,
    measure.fn === 'count' ? undefined : measure.field,
    range?.fieldId,
    ...filterFields(filter),
  ];
  if (!allVisible(env.recordTypes, typeId, fields)) return null;
  return chartNeeds(settings, scope, env);
}

/** What the chart reads before the user acts; nothing without the record types and the time zone. */
export function data(
  settings: ChartSettings,
  scope: Scope,
  recordTypes?: readonly ResolvedRecordType[],
  _views?: unknown,
  env?: { timeZone: string },
): DataNeed[] {
  if (!recordTypes || !env) return [];
  const need = chartTotals(settings, scope, { recordTypes, timeZone: env.timeZone });
  return need ? [{ source: 'records', kind: 'totals', ...totalsQueryOf(need, scope) }] : [];
}
