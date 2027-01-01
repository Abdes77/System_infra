// The display of one stored value, whatever the field type.
import { text as pickText, useTranslation } from '@erp/i18n';
import type { FieldValue as StoredValue } from '@erp/records/model';
import { Badge } from '@erp/ui';
import { hasPeople, hasUnits, type LabelsState, useLabels, usePeopleNames } from '../hooks.ts';
import {
  filesKey,
  filesText,
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  type WidgetField,
} from './format.ts';
import { isMoney, MoneyValue } from './MoneyValue.tsx';
import { UnitValue } from './UnitPicker.tsx';

export interface FieldValueProps {
  field: WidgetField;
  /** The stored value; `null` or `undefined` when the field has none. */
  value: StoredValue | null | undefined;
  /** How a `choice` shows: as text, or as a badge (detail and list). */
  choiceAs?: 'text' | 'badge';
  /** Money: also show the value in the base currency (default true); cells of a list pass false. */
  converted?: boolean;
}

/**
 * The words for a stored reference, never its id: the record's name; a dash when it has none that
 * the reader may see; that they cannot see the record when the answer came without it; nothing as
 * long as no answer came.
 */
export function referenceText(
  { status, labels }: LabelsState,
  id: string,
  t: (key: 'field.empty' | 'field.unseen') => string,
): string {
  if (labels[id]) return labels[id];
  if (Object.hasOwn(labels, id)) return t('field.empty');
  return status === 'success' ? t('field.unseen') : '';
}

function ReferenceValue({ typeId, id }: { typeId: string; id: string }) {
  const { t } = useTranslation('records');
  return <span>{referenceText(useLabels(typeId, [id]), id, t)}</span>;
}

function UserValue({ id }: { id: string }) {
  const { t } = useTranslation('records');
  const names = usePeopleNames([id]);
  // An id the lookup leaves out is someone who left.
  if (!(id in names)) return <>{t('user.unknown')}</>;
  return <>{names[id] || t('user.unnamed')}</>;
}

/**
 * Whether a value of the field is an id nothing here can name, which shows as an empty one: a
 * company has no name on screen yet (part 14), a reference to no type (the system field `id`) has
 * nobody to ask, and who gets no list of the members, as a customer in the portal, is not told that
 * there is one, nor the company's units.
 */
const isUnnamed = ({ type, targetTypeId }: WidgetField, people: boolean, units: boolean): boolean =>
  type === 'legalEntity' ||
  (type === 'reference' && !targetTypeId) ||
  (type === 'user' && !people) ||
  (type === 'orgUnit' && !people && !units);

export function FieldValue({ field, value, choiceAs = 'text', converted = true }: FieldValueProps) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const people = hasPeople();
  const units = hasUnits();
  const attrs = { 'data-slot': 'field-value', 'data-type': field.type };
  if (
    value === null ||
    value === undefined ||
    (Array.isArray(value) && value.length === 0) ||
    isUnnamed(field, people, units)
  ) {
    return (
      <span {...attrs} data-empty="" className="text-muted-foreground">
        {t('field.empty')}
      </span>
    );
  }
  const optionLabel = (id: string) => {
    const o = field.options?.find((x) => x.id === id);
    return o?.label ? pickText(o.label, lang) || id : id;
  };
  switch (field.type) {
    case 'text':
    case 'email':
    case 'phone':
    case 'url': {
      const s = String(value);
      if (field.type === 'email')
        return (
          <a {...attrs} href={`mailto:${s}`} className="underline">
            {s}
          </a>
        );
      if (field.type === 'phone')
        return (
          <a {...attrs} href={`tel:${s}`} dir="ltr" className="underline">
            {s}
          </a>
        );
      if (field.type === 'url' && /^https?:\/\//i.test(s))
        return (
          <a {...attrs} href={s} target="_blank" rel="noopener noreferrer" className="underline">
            {s}
          </a>
        );
      return <span {...attrs}>{s}</span>;
    }
    case 'longText':
      return (
        <span {...attrs} className="whitespace-pre-wrap">
          {String(value)}
        </span>
      );
    case 'number':
      return <span {...attrs}>{formatNumber(Number(value), lang)}</span>;
    case 'money':
      return isMoney(value) ? (
        <span {...attrs}>
          <MoneyValue value={value} converted={converted} />
        </span>
      ) : null;
    case 'date':
      return <span {...attrs}>{formatDate(String(value), lang)}</span>;
    case 'dateTime':
      return <span {...attrs}>{formatDateTime(String(value), lang)}</span>;
    case 'boolean':
      return <span {...attrs}>{value === true ? t('field.yes') : t('field.no')}</span>;
    case 'choice':
      return choiceAs === 'badge' ? (
        <Badge {...attrs} variant="secondary">
          {optionLabel(String(value))}
        </Badge>
      ) : (
        <span {...attrs}>{optionLabel(String(value))}</span>
      );
    case 'multiChoice':
      return (
        <span {...attrs} className="inline-flex flex-wrap gap-1">
          {(Array.isArray(value) ? value : []).map((id) => (
            <span key={id} className="rounded-md border px-1.5 text-xs">
              {optionLabel(id)}
            </span>
          ))}
        </span>
      );
    case 'reference':
      return (
        <span {...attrs}>
          <ReferenceValue typeId={field.targetTypeId ?? ''} id={String(value)} />
        </span>
      );
    case 'user':
      return (
        <span {...attrs}>
          <UserValue id={String(value)} />
        </span>
      );
    case 'orgUnit':
      return <span {...attrs}>{units ? <UnitValue id={String(value)} /> : t('unit.off')}</span>;
    case 'attachment': {
      // How many, in the words of print; the ids of files are never shown. A record's page lists the
      // files themselves (`Files.tsx`).
      const count = Array.isArray(value) ? value.length : 1;
      return <span {...attrs}>{filesText(t(filesKey(count)), count, lang)}</span>;
    }
    default:
      // A field type this code does not know shows its value as text, as in print. A
      // `multiReference`, a list of ids, has no display here yet.
      if (Array.isArray(value)) return null;
      return <span {...attrs}>{isMoney(value) ? formatMoney(value, lang) : String(value)}</span>;
  }
}
