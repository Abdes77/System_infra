// The parts a card of one setting and the form of a whole module are made of: the name with its help
// and the link to an easier page, the field, a value only shown, where a value comes from, and the
// two lines that say how a press ended.
import { useTranslation } from '@erp/i18n';
import { Badge, inAppHref, Label } from '@erp/ui';
import { SettingField, type SettingFieldTexts } from '@erp/ui/setting-field';
import type { ReactNode, Ref } from 'react';
import { minorDigits } from '../../fields/format.ts';
import { useAddressOpener } from '../../hooks.ts';
import type { ModuleField, SettingInfo, SettingsAccess } from '../../modules.ts';
import type { Problem } from './model.ts';

/** Below `md` every control is at least 44 px high. */
export const TOUCH = 'max-md:min-h-11';

function useFieldTexts(): { texts: SettingFieldTexts; lang: string } {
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

/** A link to an address of the app, which opens without loading the app again. */
export function AppLink({ href, children }: { href: string; children: ReactNode }) {
  const open = useAddressOpener();
  return (
    <a
      href={href}
      className={`inline-flex items-center underline ${TOUCH}`}
      onClick={(event) => {
        const to = inAppHref(event);
        if (!open || to === null) return;
        event.preventDefault();
        open(to);
      }}
    >
      {children}
    </a>
  );
}

/** The name of a setting, which is the label of its field, its help, and where else it is changed. */
export function SettingHead({
  id,
  setting,
  heading,
}: {
  id: string;
  setting: SettingInfo;
  heading?: Ref<HTMLHeadingElement>;
}) {
  const { t } = useTranslation('shell');
  return (
    <div className="flex flex-col gap-1">
      <h3 ref={heading} tabIndex={-1} className="m-0 text-base font-bold">
        <Label id={`${id}-label`} htmlFor={id} className="text-base font-bold">
          {t(setting.labelKey)}
        </Label>
      </h3>
      {setting.helpKey === undefined ? null : (
        <p id={`${id}-help`} className="m-0 text-sm text-muted-foreground">
          {t(setting.helpKey)}
        </p>
      )}
      {setting.elsewhere ? (
        <p className="m-0 text-sm">
          <AppLink href={setting.elsewhere.href}>{t(setting.elsewhere.labelKey)}</AppLink>
        </p>
      ) : null}
    </div>
  );
}

export function Field({
  id,
  field,
  value,
  disabled,
  problems,
  helped,
  onChange,
  onShapeChange,
}: {
  id: string;
  field: ModuleField;
  value: unknown;
  disabled: boolean;
  problems?: readonly Problem[];
  /** `SettingHead` shows a help for it, which a reader hears with the field. */
  helped?: boolean;
  onChange?(value: unknown): void;
  /** What is typed stopped (false) or started to be readable. */
  onShapeChange?(readable: boolean): void;
}) {
  const { texts, lang } = useFieldTexts();
  return (
    <SettingField
      id={id}
      field={field}
      value={value}
      disabled={disabled}
      problems={problems ?? []}
      describedBy={helped ? `${id}-help` : undefined}
      texts={texts}
      lang={lang}
      currencyDigits={minorDigits}
      onChange={(next) => onChange?.(next)}
      onShapeChange={(found) => onShapeChange?.(found.length === 0)}
    />
  );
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
  field: ModuleField;
  value: unknown;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label id={`${id}-label`} htmlFor={id}>
        {label}
      </Label>
      <Field id={id} field={field} value={value} disabled />
    </div>
  );
}

/**
 * Where the value comes from, with the inherited one under an own one. Without `shown` only what a
 * person has to know anyway: that a setting is ours to change, and that a stored value is skipped.
 */
export function Source({
  id,
  setting,
  source,
  shown,
}: {
  id: string;
  setting: SettingInfo;
  source: SettingsAccess['sources'][string] | undefined;
  shown: boolean;
}) {
  const { t } = useTranslation('shell');
  const ours = setting.editable === false;
  const named = shown && source !== undefined;
  const skipped = setting.skipped ?? [];
  if (!named && !ours && skipped.length === 0) return null;
  return (
    <div data-slot="setting-source" className="flex min-w-0 flex-col gap-2 text-sm">
      {named || ours ? (
        <div className="flex flex-wrap items-center gap-2">
          {named ? (
            <>
              <span className="text-muted-foreground">{t('moduleSettings.sourceLabel')}</span>
              <Badge variant="secondary" data-source={source}>
                {t(`moduleSettings.source.${source}`)}
              </Badge>
            </>
          ) : null}
          {ours ? <Badge variant="outline">{t('moduleSettings.setByUs')}</Badge> : null}
        </div>
      ) : null}
      {skipped.includes('tenant') ? (
        <p className="m-0">{t(`moduleSettings.${ours ? 'ownSkipped' : 'invalidOwn'}`)}</p>
      ) : null}
      {skipped.includes('preset') ? (
        <p className="m-0">{t('moduleSettings.invalidPreset')}</p>
      ) : null}
      {named && source === 'tenant' && setting.inherited ? (
        <div data-slot="setting-inherited" className="rounded-lg border border-border p-3">
          <ShownValue
            id={`${id}-inherited`}
            label={t('moduleSettings.inherited', {
              source: t(`moduleSettings.source.${setting.inherited.source}`),
            })}
            field={setting.field}
            value={setting.inherited.value}
          />
        </div>
      ) : null}
    </div>
  );
}

/** How the last press ended: `said` is read out when there is time, `refused` at once. */
export function Notes({ said, refused }: { said: string; refused: string }) {
  return (
    <>
      <p role="status" data-slot="setting-note" className="m-0 text-sm">
        {said}
      </p>
      {refused ? (
        <p role="alert" data-slot="setting-refusal" className="m-0 text-sm text-destructive">
          {refused}
        </p>
      ) : null}
    </>
  );
}
