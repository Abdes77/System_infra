// Which items of the bar this person gets on this page, and the variables an item sets.
import type { ResolvedRecordType } from '@erp/config';
import { type ReportField, reportField } from '@erp/print/report/screen';
import type { Scope } from '../../contract.ts';
import type { ParamsItem } from './settings.ts';

export const namesOf = (item: ParamsItem): string[] =>
  item.kind === 'period' ? [item.fromVar, item.toVar] : [item.var];

/** The options of a choice item's field; undefined when the person does not see it or it has none. */
export function optionsOf(
  item: Extract<ParamsItem, { kind: 'choice' }>,
  recordTypes: readonly ResolvedRecordType[],
): ReportField['options'] {
  return reportField(recordTypes, item.typeId, item.fieldId)?.options;
}

/**
 * Whether the item is drawn: the page declares each of its variables (`vars` holds every declared
 * one, empty ones as null) and the person sees its record type and field. Nothing is said about one
 * that is not. Without a people lookup there is nobody to choose.
 */
export function isShown(
  item: ParamsItem,
  {
    vars,
    recordTypes,
    people,
  }: { vars: Scope['vars']; recordTypes: readonly ResolvedRecordType[]; people: boolean },
): boolean {
  if (!namesOf(item).every((name) => vars !== undefined && Object.hasOwn(vars, name))) return false;
  switch (item.kind) {
    case 'record':
      return recordTypes.some((type) => type.id === item.typeId);
    case 'choice':
      return optionsOf(item, recordTypes) !== undefined;
    case 'user':
      return people;
    default:
      return true;
  }
}
