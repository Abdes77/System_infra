// Where a setting's value comes from (TUI08, QU08.12): "Built in", "From your plan" or "Your
// own", with the inherited value under an own one, written by the same field in read-only form.
// Also the texts and the money digits the setting field is given.
import { minorToMajor } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { Badge, Label } from '@erp/ui';
import {
  SettingField,
  type SettingFieldDescription,
  type SettingFieldTexts,
} from '@erp/ui/setting-field';
import type { api } from '../../../api';

export type ModuleView = Awaited<ReturnType<typeof api.settings.module.get>>;
export type Setting = ModuleView['settings'][number];
export type Issue = ModuleView['issues'][number];

/** Digits of a currency's minor unit, from the table the blocks use (never `Intl`). */
export const currencyDigits = (currency: string): number =>
  (minorToMajor(0, currency).split('.')[1] ?? '').length;

export const fieldOf = (field: Setting['field']) => field as unknown as SettingFieldDescription;

export function useFieldTexts(): { texts: SettingFieldTexts; lang: string } {
  const { t, i18n } = useTranslation('shell');
  const at = (key: string) => t(`moduleSettings.field.${key}`);
  return {
    lang: i18n.language,
    texts: {
      label: (key) => t(key),
      problem: (code) => t(`moduleSettings.problems.${code}`),
      add: (item) => t('moduleSettings.field.add', { item }),
      remove: (n) => t('moduleSettings.field.remove', { n }),
      moveUp: (n) => t('moduleSettings.field.moveUp', { n }),
      moveDown: (n) => t('moduleSettings.field.moveDown', { n }),
      entry: (n) => t('moduleSettings.field.entry', { n }),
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

/** A value shown by the field, not to be changed. */
export function ShownValue({
  id,
  label,
  field,
  value,
}: {
  id: string;
  label: string;
  field: SettingFieldDescription;
  value: unknown;
}) {
  const { texts, lang } = useFieldTexts();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label id={`${id}-label`} htmlFor={id}>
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

export function Source({
  id,
  setting,
  field,
  issues,
}: {
  id: string;
  setting: Setting;
  field: SettingFieldDescription;
  /** The stored values of this setting that were skipped. */
  issues: readonly Issue[];
}) {
  const { t } = useTranslation('shell');
  const own = setting.tenant !== null && !setting.tenant.valid;
  const invalidOwn = own || issues.some((i) => i.layer === 'tenant');
  return (
    <div data-slot="setting-source" className="flex min-w-0 flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">{t('moduleSettings.sourceLabel')}</span>
        <Badge variant="secondary" data-source={setting.source}>
          {t(`moduleSettings.source.${setting.source}`)}
        </Badge>
        {setting.tenantEditable ? null : (
          <Badge variant="outline">{t('moduleSettings.setByUs')}</Badge>
        )}
      </div>
      {invalidOwn ? (
        <p className="m-0">
          {setting.tenantEditable ? t('moduleSettings.invalidOwn') : t('moduleSettings.ownSkipped')}
        </p>
      ) : null}
      {issues.some((i) => i.layer === 'preset') ? (
        <p className="m-0">{t('moduleSettings.invalidPreset')}</p>
      ) : null}
      {setting.source === 'tenant' ? (
        <div data-slot="setting-inherited" className="rounded-lg border border-border p-3">
          <ShownValue
            id={`${id}-inherited`}
            label={t('moduleSettings.inherited', {
              source: t(`moduleSettings.source.${setting.inherited.source}`),
            })}
            field={field}
            value={setting.inherited.value}
          />
        </div>
      ) : null}
    </div>
  );
}
