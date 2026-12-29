// The drawer that adds and edits a company (board 25). The form's state is `entity-form.ts`. A
// save that meets a newer version reads the company again, keeps what was typed, shows the stored
// value under every field that differs and sends the new version with the next save.
import { useTranslation } from '@erp/i18n';
import { CURRENCY_CODES } from '@erp/money';
import { MONEY_MUTATION } from '@erp/runtime';
import { Button, Input, Label } from '@erp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useReducer, useState } from 'react';
import { api, queryClient } from '../../../api';
import { SELECT_CLASS } from '../parts/controls';
import { countryOptions, currencyOptions, type Option, timeZoneOptions } from '../parts/countries';
import { FormDrawer } from '../parts/FormDrawer';
import { conflictReason } from '../parts/problem';
import {
  ADDRESS_FIELDS,
  createInput,
  type EntityField,
  emptyValues,
  formReducer,
  missingFields,
  patchOf,
  startForm,
  valuesOf,
} from './entity-form';
import { dayOf, PACK_STATUS_KEY, packDefaultsQuery, packStatusQuery, prefillOf } from './pack';
import { ENTITIES_KEY, entitiesQuery, type LegalEntity } from './queries';
import { refusalOf } from './texts';

/** The names of the twelve months in the reader's language. */
export function monthOptions(lang: string): Option[] {
  const format = new Intl.DateTimeFormat(lang, {
    month: 'long',
    timeZone: 'UTC',
    calendar: 'gregory',
  });
  return Array.from({ length: 12 }, (_, month) => ({
    value: String(month + 1),
    label: format.format(Date.UTC(2000, month, 15)),
  }));
}

/** The options plus the stored code when the list does not hold it. */
const withStored = (options: Option[], stored: string): Option[] =>
  stored === '' || options.some((o) => o.value === stored)
    ? options
    : [...options, { value: stored, label: stored }];

export function EntityDrawer({
  open,
  entity,
  limit,
  onClose,
  onSaved,
  packs = false,
  focusCountry = false,
}: {
  open: boolean;
  /** The company as the list holds it now; null adds one. */
  entity: LegalEntity | null;
  /** The number of companies the workspace may have, for the refusal that names it. */
  limit: number | undefined;
  onClose: () => void;
  onSaved: (name: string, added: boolean) => void;
  /** The workspace has the country packs (`money.packs`). */
  packs?: boolean;
  /** Opened to choose a country: the focus goes there. */
  focusCountry?: boolean;
}) {
  const { t, i18n } = useTranslation('money');
  const lang = i18n.language;
  const ids = useId();
  // The stored entity the form compares against, as read at the opening or after a conflict.
  const [stored, setStored] = useState(entity);
  const [initial] = useState(() => (entity ? valuesOf(entity) : emptyValues()));
  const [form, dispatch] = useReducer(formReducer, initial, startForm);
  const [missing, setMissing] = useState<EntityField[]>([]);
  const [conflict, setConflict] = useState<'reloaded' | 'failed' | null>(null);
  /** The read of the usual values of a new company's country, while it runs and after it failed. */
  const [usual, setUsual] = useState<{ country: string; state: 'loading' | 'failed' } | null>(null);

  // An applied pack fixes the country and allows only its start months.
  const packStatus = useQuery(
    {
      ...packStatusQuery({ id: stored?.id ?? '', country: stored?.country ?? null }),
      enabled: packs && stored !== null,
    },
    queryClient,
  );
  const applied = packs ? (packStatus.data?.applied ?? null) : null;
  const packValues = useQuery(
    { ...packDefaultsQuery(stored?.country ?? ''), enabled: applied !== null },
    queryClient,
  );

  useEffect(() => {
    if (!focusCountry) return;
    // After the sheet has given its first field the focus.
    const timer = setTimeout(() => document.getElementById(`${ids}-country`)?.focus(), 0);
    return () => clearTimeout(timer);
  }, [focusCountry, ids]);

  /** A new company takes the usual values of its country, where nothing was typed. */
  async function prefill(country: string) {
    // What an earlier country filled goes with it.
    const { baseCurrency, fiscalYearStartMonth, timeZone } = emptyValues();
    dispatch({
      type: 'prefill',
      country,
      values: { baseCurrency, fiscalYearStartMonth, timeZone },
    });
    setUsual(country === '' ? null : { country, state: 'loading' });
    if (country === '') return;
    // A late answer for a country no longer chosen says nothing about the one that is.
    const settle = (next: typeof usual) => setUsual((u) => (u?.country === country ? next : u));
    try {
      const defaults = await queryClient.fetchQuery(packDefaultsQuery(country));
      dispatch({ type: 'prefill', country, values: prefillOf(defaults) });
      settle(null);
    } catch {
      // Nothing is filled, and the form says so; a country the server refuses is told at the save.
      settle({ country, state: 'failed' });
    }
  }

  const locked = entity !== null && entity.currencyLockedAt !== null;
  const storedValues = stored ? valuesOf(stored) : initial;
  const patch = stored ? patchOf(storedValues, form.values, locked, applied !== null) : undefined;
  const dirty = patch
    ? Object.keys(patch).length > 0
    : Object.entries(form.values).some(([field, v]) => v !== initial[field as EntityField]);

  const save = useMutation({
    mutationKey: [MONEY_MUTATION, 'entities', 'save'],
    mutationFn: () =>
      stored && patch
        ? api.money.entities.update({ id: stored.id, expectedVersion: stored.version, patch })
        : api.money.entities.create(createInput(form.values)),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ENTITIES_KEY });
      onSaved(saved.name, stored === null);
    },
    onError: async (error) => {
      // A pack applied meanwhile fixes the country and the months.
      if (packs) await queryClient.invalidateQueries({ queryKey: PACK_STATUS_KEY });
      if (conflictReason(error) !== 'version') {
        // A refusal can mean the list is behind (a currency locked meanwhile).
        await queryClient.invalidateQueries({ queryKey: ENTITIES_KEY });
        return;
      }
      try {
        const list = await queryClient.fetchQuery({ ...entitiesQuery(), staleTime: 0 });
        const newer = list.entities.find((e) => e.id === stored?.id);
        if (!newer) throw new Error('gone');
        setStored(newer);
        dispatch({ type: 'rebase', was: storedValues, stored: valuesOf(newer) });
        setConflict('reloaded');
      } catch {
        setConflict('failed');
      }
    },
  });
  const refusal = refusalOf(conflictReason(save.error) === 'version' ? null : save.error);

  function submit() {
    const without = missingFields(form.values);
    setMissing(without);
    if (without.length > 0) return;
    setConflict(null);
    save.reset();
    if (patch && Object.keys(patch).length === 0) onClose();
    else save.mutate();
  }

  const countries = withStored(countryOptions(lang), form.values.country);
  const currencies = currencyOptions(
    withStored(
      CURRENCY_CODES.map((value) => ({ value, label: value })),
      form.values.baseCurrency,
    ).map((o) => o.value),
    lang,
  );
  const zones = timeZoneOptions(lang, form.values.timeZone);
  // With a pack applied only its months are offered; a stored one outside them stays.
  const allowedMonths = applied ? packValues.data?.allowedStartMonths : undefined;
  const months = monthOptions(lang).filter(
    (month) =>
      !allowedMonths ||
      allowedMonths.includes(Number(month.value)) ||
      month.value === storedValues.fiscalYearStartMonth ||
      month.value === form.values.fiscalYearStartMonth,
  );
  const choices: Partial<Record<EntityField, Option[]>> = {
    country: countries,
    baseCurrency: currencies,
    fiscalYearStartMonth: months,
    timeZone: zones,
  };
  const labelOf = (field: EntityField, value: string) =>
    value === ''
      ? t('entities.nothing')
      : (choices[field]?.find((o) => o.value === value)?.label ?? value);

  /** The label, control, refusal and stored value of one field. */
  function field(name: EntityField, extra: { blank?: string } = {}) {
    const id = `${ids}-${name}`;
    // A field the pack filled after the save asked for it is no longer missing.
    const errorKey =
      missing.includes(name) && form.values[name].trim() === ''
        ? 'entities.errors.required'
        : refusal.fields[name];
    const differs = form.conflicted && form.values[name] !== storedValues[name];
    const described =
      [errorKey ? `${id}-error` : '', differs ? `${id}-stored` : ''].join(' ').trim() || undefined;
    const common = {
      id,
      name,
      'aria-invalid': errorKey ? true : undefined,
      'aria-describedby': described,
      value: form.values[name],
      onChange: (event: { target: { value: string } }) => {
        setMissing((list) => list.filter((f) => f !== name));
        dispatch({ type: 'type', field: name, value: event.target.value });
        if (name === 'country' && packs && entity === null) void prefill(event.target.value);
      },
    } as const;
    const options = choices[name];
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={id}>{t(`entities.fields.${name}`)}</Label>
        {options ? (
          <select {...common} className={SELECT_CLASS}>
            {extra.blank === undefined ? null : <option value="">{extra.blank}</option>}
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <Input {...common} autoComplete="off" />
        )}
        {errorKey ? (
          <p id={`${id}-error`} role="alert" className="text-[13px] text-destructive">
            {t(errorKey)}
          </p>
        ) : null}
        {differs ? (
          <p id={`${id}-stored`} data-stored={name} className="text-[13px] text-muted-foreground">
            {t('entities.stored', { value: labelOf(name, storedValues[name]) })}
          </p>
        ) : null}
      </div>
    );
  }

  /** Says that a read of the country's rules failed; the focus goes on at `next` with the retry. */
  const unread = (text: string, next: EntityField, retry: () => void) => (
    <div className="flex flex-col items-start gap-2" data-slot="usual-failed">
      <p role="alert" className="text-[13px] text-destructive">
        {t(text)}
      </p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          // The button goes while the values are read again.
          document.getElementById(`${ids}-${next}`)?.focus();
          retry();
        }}
      >
        {t('common:tryAgain')}
      </Button>
    </div>
  );

  const problems = [
    ...(conflict === 'reloaded' ? [t('entities.changed')] : []),
    ...(conflict === 'failed' ? [t('entities.errors.general')] : []),
    ...refusal.general.map((key) => t(key, { limit })),
  ];

  return (
    <FormDrawer
      open={open}
      title={entity ? t('entities.editTitle', { name: entity.name }) : t('entities.addTitle')}
      dirty={dirty}
      saving={save.isPending}
      // Saved now, the company would get the general values and never those of its country.
      canSave={usual?.state !== 'loading'}
      cannotSaveReason={t('entities.usualLoading')}
      problem={
        problems.length > 0
          ? problems.map((text) => (
              <span key={text} className="block">
                {text}
              </span>
            ))
          : undefined
      }
      onSubmit={submit}
      onClose={onClose}
    >
      {field('name')}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {field('code')}
        {applied ? (
          <div className="flex min-w-0 flex-col gap-1.5" data-slot="locked-country">
            <span className="text-sm font-medium">{t('entities.fields.country')}</span>
            <p className="text-sm">{labelOf('country', storedValues.country)}</p>
            <p className="text-[13px] text-muted-foreground">
              {t('pack.countryFixed', { day: dayOf(applied.appliedAt, lang) })}
            </p>
            {refusal.fields.country ? (
              <p role="alert" className="text-[13px] text-destructive">
                {t(refusal.fields.country)}
              </p>
            ) : null}
          </div>
        ) : (
          field('country', { blank: t('entities.noCountry') })
        )}
      </div>
      {usual?.state === 'failed'
        ? unread('entities.usualFailed', 'country', () => void prefill(usual.country))
        : null}
      {field('legalName')}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {field('registrationNumber')}
        {field('vatNumber')}
      </div>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-sm font-bold">{t('entities.address')}</legend>
        {ADDRESS_FIELDS.map((line) => (
          <div key={line}>{field(line)}</div>
        ))}
      </fieldset>
      {locked && entity ? (
        <div className="flex flex-col gap-1.5" data-slot="locked-currency">
          <span className="text-sm font-medium">{t('entities.fields.baseCurrency')}</span>
          <p className="text-sm">{labelOf('baseCurrency', entity.baseCurrency)}</p>
          <p className="text-[13px] text-muted-foreground">{t('entities.currencyLocked')}</p>
          {refusal.fields.baseCurrency ? (
            <p role="alert" className="text-[13px] text-destructive">
              {t(refusal.fields.baseCurrency)}
            </p>
          ) : null}
        </div>
      ) : (
        field('baseCurrency', { blank: t('entities.chooseCurrency') })
      )}
      {field('fiscalYearStartMonth')}
      {applied && packValues.isError && !packValues.isFetching
        ? unread('entities.monthsFailed', 'fiscalYearStartMonth', () => void packValues.refetch())
        : null}
      {field('timeZone')}
    </FormDrawer>
  );
}
