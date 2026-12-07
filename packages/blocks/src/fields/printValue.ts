// The text of one stored value in a printed page (PDF): the same formatting as `FieldValue`, as
// plain text. No React here.
import { text as pickText } from '@erp/i18n';
import type { FieldValue as StoredValue } from '@erp/records/model';
import type { PrintContext } from '../contract.ts';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  type WidgetField,
} from './format.ts';

function isMoney(v: unknown): v is { amount: number; currency: string } {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'amount' in v;
}

/** The value as printed text; an empty value prints as the catalog's dash. */
export function printValue(
  field: WidgetField,
  value: StoredValue | null | undefined,
  ctx: PrintContext,
): string {
  const empty = ctx.t('field.empty');
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return empty;
  }
  const lang = ctx.lang;
  const option = (id: string) => {
    const o = field.options?.find((x) => x.id === id);
    return o?.label ? pickText(o.label, lang) || id : id;
  };
  switch (field.type) {
    case 'number':
      return formatNumber(Number(value), lang);
    case 'money':
      return isMoney(value) ? formatMoney(value, lang) : empty;
    case 'date':
      return formatDate(String(value), lang);
    case 'dateTime':
      return formatDateTime(String(value), lang);
    case 'boolean':
      return value === true ? ctx.t('field.yes') : ctx.t('field.no');
    case 'choice':
      return option(String(value));
    case 'multiChoice':
      return (Array.isArray(value) ? value : []).map((id) => option(String(id))).join(', ');
    case 'reference': {
      const id = String(value);
      return (field.targetTypeId && ctx.label(field.targetTypeId, id)) || id;
    }
    default:
      return String(value);
  }
}
