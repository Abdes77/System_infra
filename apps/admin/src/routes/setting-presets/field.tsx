// The shared setting field with the staff catalog's texts, and a value shown by it that cannot be
// changed.
import { minorToMajor } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { Label } from '@erp/ui';
import {
  SettingField,
  type SettingFieldDescription,
  type SettingFieldTexts,
} from '@erp/ui/setting-field';
import type { Declaration } from './queries';

/** Digits of a currency's minor unit, from the table the blocks use (never `Intl`). */
export const currencyDigits = (currency: string): number =>
  (minorToMajor(0, currency).split('.')[1] ?? '').length;

export const fieldOf = (declaration: Declaration) =>
  declaration.field as unknown as SettingFieldDescription;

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
