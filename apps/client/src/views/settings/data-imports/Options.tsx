// Q40.742: the country, the currency and the time zone of an import, used where the file itself says
// nothing: the fields of "Start a new import", and the drawer that changes them later. The server takes
// a new value and never an empty one, so what was chosen once can be changed, not taken away.
import { useTranslation } from '@erp/i18n';
import { CURRENCY_CODES } from '@erp/money';
import { Label } from '@erp/ui';
import { SELECT_CLASS } from '@erp/ui/page-parts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { errorCode, queryClient } from '../../../api';
import type { OwnWork } from '../../../own-api';
import { contextQuery } from '../currencies/queries';
import { countryOptions, currencyOptions, type Option, timeZoneOptions } from '../parts/countries';
import { FormDrawer } from '../parts/FormDrawer';
import { type Options, type Project, projectKey } from './queries';
import { refusalFrom, said } from './refusals';

const FIELDS = ['defaultCurrency', 'defaultCountry', 'zone'] as const;
export type OptionField = (typeof FIELDS)[number];
/** An empty string: not chosen. */
export type OptionValues = Record<OptionField, string>;

export const valuesOf = (options: Options): OptionValues => ({
  defaultCurrency: options.defaultCurrency ?? '',
  defaultCountry: options.defaultCountry ?? '',
  zone: options.zone ?? '',
});

/** What of `values` is chosen and not as in `before`, as the server takes it. */
export const chosen = (values: OptionValues, before?: OptionValues): Partial<OptionValues> =>
  Object.fromEntries(
    FIELDS.filter((f) => values[f] !== '' && values[f] !== before?.[f]).map((f) => [f, values[f]]),
  );

/**
 * What a new import starts with: currency and time zone of the default company. Without a company the
 * server's `USD` says nothing about this workspace, so the currency stays empty and the time zone is
 * the browser's. No answer names a country a person could mean, so that is always empty.
 */
export function useStartValues(): { values: OptionValues; hasCompany: boolean } {
  const { data } = useQuery({ ...contextQuery(), staleTime: 60_000 }, queryClient);
  const entity = data?.entities.find((e) => e.id === data.defaultEntityId);
  const hasCompany = data !== undefined && data.defaultEntityId !== null;
  return {
    hasCompany: hasCompany && entity !== undefined,
    values: {
      defaultCurrency: hasCompany ? data.baseCurrency : '',
      defaultCountry: '',
      zone: entity?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
  };
}

export function OptionFields({
  values,
  before,
  zoneHint,
  onChange,
}: {
  values: OptionValues;
  /** What is stored: a value that is there cannot be taken away. */
  before?: OptionValues;
  zoneHint: string;
  onChange: (field: OptionField, value: string) => void;
}) {
  const { t, i18n } = useTranslation('dataImports');
  const ids = useId();
  const lang = i18n.language;
  const withCode = (o: Option): Option => ({
    value: o.value,
    label: t('settings.currencyName', { name: o.label, code: o.value }),
  });
  const fields: Record<OptionField, { label: string; hint: string; options: Option[] }> = {
    defaultCurrency: {
      label: t('settings.currency'),
      hint: t('settings.currencyHint'),
      options: currencyOptions(CURRENCY_CODES, lang).map(withCode),
    },
    defaultCountry: {
      label: t('settings.country'),
      hint: t('settings.countryHint'),
      options: countryOptions(lang),
    },
    zone: {
      label: t('settings.zone'),
      hint: zoneHint,
      options: timeZoneOptions(lang, values.zone || undefined),
    },
  };
  return FIELDS.map((field) => {
    const { label, hint, options } = fields[field];
    const id = `${ids}-${field}`;
    const mayBeEmpty = before === undefined ? field !== 'zone' : before[field] === '';
    return (
      <div key={field} className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{label}</Label>
        <select
          id={id}
          data-field={field}
          className={SELECT_CLASS}
          value={values[field]}
          aria-describedby={`${id}-hint`}
          onChange={(event) => onChange(field, event.target.value)}
        >
          {mayBeEmpty ? <option value="">{t('settings.none')}</option> : null}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">
          {hint}
        </p>
      </div>
    );
  });
}

/** The drawer that changes them for an import that is there. */
export function OptionsDrawer({
  open,
  project,
  work,
  lockedText,
  onClose,
  onSaved,
}: {
  open: boolean;
  project: Project;
  work: OwnWork;
  /** Why nothing may be changed now, in words; null while it may. */
  lockedText: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation(['dataImports', 'billing', 'limits']);
  const [before] = useState(() => valuesOf(project.options));
  const [values, setValues] = useState(before);
  const changed = chosen(values, before);
  const dirty = Object.keys(changed).length > 0;
  const save = useMutation(
    {
      mutationFn: () =>
        work.api.intake.projects.update({ projectId: project.id, options: changed }),
      onSuccess: (answer) => {
        work.cache.setQueryData(projectKey(project.id), answer);
        onSaved();
      },
      // The import may be another by now: closed, or with something at work.
      onError: () =>
        work.cache.invalidateQueries({ queryKey: projectKey(project.id), exact: true }),
    },
    queryClient,
  );
  const isOther = errorCode(save.error) === 'UNAUTHENTICATED';
  return (
    <FormDrawer
      open={open}
      title={t('settings.title')}
      description={t('settings.help')}
      dirty={dirty}
      saving={save.isPending}
      canSave={lockedText === null}
      {...(lockedText === null ? {} : { cannotSaveReason: lockedText })}
      problem={save.error && !isOther ? said(refusalFrom(save.error), t) : undefined}
      onSubmit={() => (dirty ? save.mutate() : onClose())}
      onClose={onClose}
    >
      <OptionFields
        values={values}
        before={before}
        zoneHint={t('settings.zoneHint')}
        onChange={(field, value) => setValues((v) => ({ ...v, [field]: value }))}
      />
      <p className="text-sm">{t('settings.keep')}</p>
    </FormDrawer>
  );
}
