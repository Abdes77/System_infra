// The shared setting field with the staff catalog's texts, and a value shown by it that cannot be
// changed.
import { minorToMajor } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { Label } from '@erp/ui';
import {
  draftOf,
  isKnownField,
  SettingField,
  type SettingFieldDescription,
  type SettingFieldTexts,
  valueOf as readDraft,
} from '@erp/ui/setting-field';
import { type Declaration, sameValue } from './queries';

/** Digits of a currency's minor unit, from the table the blocks use (never `Intl`). */
export const currencyDigits = (currency: string): number =>
  (minorToMajor(0, currency).split('.')[1] ?? '').length;

export const fieldOf = (declaration: Declaration) =>
  declaration.field as unknown as SettingFieldDescription;

/** Whether a value of the right shape keeps the limits of its description. */
function inLimits(field: SettingFieldDescription, value: unknown): boolean {
  if (!isKnownField(field)) return true;
  const within = (n: number, min: number | null, max: number | null) =>
    (min === null || n >= min) && (max === null || n <= max);
  switch (field.kind) {
    case 'number':
    case 'duration':
      return within(value as number, field.min, field.max);
    case 'text':
      return within((value as string).length, field.minLength, field.maxLength);
    case 'choice':
      return !field.multiple || within((value as unknown[]).length, field.minItems, field.maxItems);
    case 'list': {
      const entries = value as unknown[];
      return (
        within(entries.length, field.minItems, field.maxItems) &&
        entries.every((entry) => inLimits(field.item, entry))
      );
    }
    case 'object':
      return field.properties.every((p) =>
        inLimits(p.field, (value as Record<string, unknown>)[p.name]),
      );
    case 'nullable':
      return value === null || inLimits(field.inner, value);
    case 'money':
      return within((value as { amount: number }).amount, field.min, field.max);
    default:
      return true;
  }
}

/**
 * Whether a stored value still fits its setting, as far as the description tells. The server skips
 * one that does not, and the field would show it as another value.
 */
export function fitsField(field: SettingFieldDescription, value: unknown): boolean {
  if (!isKnownField(field)) return true;
  const read = readDraft(field, draftOf(field, value, currencyDigits), currencyDigits);
  return read.ok && sameValue(read.value, value) && inLimits(field, value);
}

export function useFieldTexts(): { texts: SettingFieldTexts; lang: string } {
  const { t, i18n } = useTranslation('admin');
  const at = (key: string) => t(`presetsPage.field.${key}`);
  return {
    lang: i18n.language,
    texts: {
      label: (key) => t(key),
      problem: (code) => t(`presetsPage.problems.${code}`),
      add: (item) => t('presetsPage.field.add', { item }),
      remove: (n) => t('presetsPage.field.remove', { n }),
      moveUp: (n) => t('presetsPage.field.moveUp', { n }),
      moveDown: (n) => t('presetsPage.field.moveDown', { n }),
      entry: (n) => t('presetsPage.field.entry', { n }),
      emptyList: at('emptyList'),
      currency: at('currency'),
      amount: at('amount'),
      on: at('on'),
      off: at('off'),
      unit: at('unit'),
      seconds: at('seconds'),
      minutes: at('minutes'),
      hours: at('hours'),
      days: at('days'),
    },
  };
}

/** `of`: the setting's name, read out before `label` so that the controls can be told apart. */
export function ShownValue({
  id,
  of,
  label,
  field,
  value,
}: {
  id: string;
  of: string;
  label: string;
  field: SettingFieldDescription;
  value: unknown;
}) {
  const { texts, lang } = useFieldTexts();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label id={`${id}-label`} htmlFor={id} className="font-semibold">
        <span className="sr-only">{of}: </span>
        {label}
      </Label>
      <SettingField
        id={id}
        field={field}
        value={value}
        onChange={() => {}}
        disabled
        texts={texts}
        lang={lang}
        currencyDigits={currencyDigits}
      />
    </div>
  );
}
