// What the comparison reads: the totals of its period and of the earlier one. The component and the
// prefetch of a page (`BlockDefinition.lazyData`) both ask by these, so the keys are the same.
// Loaded with the component or a prefetch, never by the definition.
import type { ResolvedRecordType } from '@erp/config';
import { compareNeeds, reportField } from '@erp/print/report/screen';
import type { DataNeed, Scope } from '../../contract.ts';
import { allVisible, filterFields, totalsQueryOf } from '../../report/context.ts';
import type { CompareSettings } from './settings.ts';

type Env = { recordTypes: readonly ResolvedRecordType[]; timeZone: string };

/** Whether the person sees the type and every field named, the date field being a date. */
export function compareVisible(settings: CompareSettings, { recordTypes }: Env): boolean {
  const { typeId, dateFieldId, measure, filter } = settings;
  const fields = [
    dateFieldId,
    measure.fn === 'count' ? undefined : measure.field,
    ...filterFields(filter),
  ];
  const date = reportField(recordTypes, typeId, dateFieldId)?.type;
  return allVisible(recordTypes, typeId, fields) && (date === 'date' || date === 'dateTime');
}

/** The two totals; null when nothing may be read or the two dates make no period. */
export function compareTotals(settings: CompareSettings, scope: Scope, env: Env) {
  return compareVisible(settings, env) ? compareNeeds(settings, scope, env) : null;
}

/** What the comparison reads before the user acts; nothing without the record types and zone. */
export function data(
  settings: CompareSettings,
  scope: Scope,
  recordTypes?: readonly ResolvedRecordType[],
  _views?: unknown,
  env?: { timeZone: string },
): DataNeed[] {
  if (!recordTypes || !env) return [];
  const needs = compareTotals(settings, scope, { recordTypes, timeZone: env.timeZone });
  if (!needs) return [];
  return [needs.current, needs.earlier].map((need) => ({
    source: 'records',
    kind: 'totals',
    ...totalsQueryOf(need, scope),
  }));
}
