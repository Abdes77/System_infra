// When a scheduled import runs: every hour, day, week or month with the parts each needs, its time
// zone, and the same in words.
import { useTranslation } from '@erp/i18n';
import { Input, Label } from '@erp/ui';
import { SELECT_CLASS } from '@erp/ui/page-parts';
import { useId } from 'react';
import { timeZoneOptions } from '../parts/countries';
import { type Form, scheduleOf } from './schedule-form';
import { scheduleWords, weekdayName } from './words';

const EVERY = ['hour', 'day', 'week', 'month'] as const;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
/** A schedule names a day of the month that every month has. */
const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

export function When({
  form,
  error,
  onChange,
}: {
  form: Form;
  error: string | undefined;
  onChange: (patch: Partial<Form>) => void;
}) {
  const { t, i18n } = useTranslation('imports');
  const lang = i18n.language;
  const id = useId();
  const number = new Intl.NumberFormat(lang);
  const schedule = scheduleOf(form);
  const invalid = {
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  } as const;

  const box = (name: string, label: string, control: (at: string) => React.ReactNode) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={`${id}-${name}`}>{label}</Label>
      {control(`${id}-${name}`)}
    </div>
  );
  const select = (
    name: 'weekday' | 'monthDay' | 'timeZone',
    label: string,
    options: { value: string; label: string }[],
  ) =>
    box(name, label, (at) => (
      <select
        id={at}
        name={name}
        className={SELECT_CLASS}
        value={form[name]}
        onChange={(e) => onChange({ [name]: e.target.value })}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    ));

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-bold">{t('editor.when')}</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {box('every', t('editor.every'), (at) => (
          <select
            id={at}
            name="every"
            className={SELECT_CLASS}
            value={form.every}
            {...invalid}
            onChange={(e) => onChange({ every: e.target.value as Form['every'] })}
          >
            {EVERY.map((every) => (
              <option key={every} value={every}>
                {t(`editor.everyOption.${every}`)}
              </option>
            ))}
          </select>
        ))}
        {form.every === 'week'
          ? select(
              'weekday',
              t('editor.weekday'),
              WEEKDAYS.map((d) => ({ value: String(d), label: weekdayName(d, lang) })),
            )
          : null}
        {form.every === 'month'
          ? select(
              'monthDay',
              t('editor.monthDay'),
              MONTH_DAYS.map((d) => ({ value: String(d), label: number.format(d) })),
            )
          : null}
        {form.every === 'hour'
          ? box('minute', t('editor.minute'), (at) => (
              <Input
                id={at}
                name="minute"
                type="number"
                min={0}
                max={59}
                value={form.minute}
                {...invalid}
                onChange={(e) => onChange({ minute: e.target.value })}
              />
            ))
          : box('time', t('editor.time'), (at) => (
              <Input
                id={at}
                name="time"
                type="time"
                value={form.time}
                {...invalid}
                onChange={(e) => onChange({ time: e.target.value })}
              />
            ))}
      </div>
      {select('timeZone', t('editor.timeZone'), timeZoneOptions(lang, form.timeZone))}
      {error ? (
        <p id={`${id}-error`} role="alert" className="m-0 text-[13px] text-destructive">
          {t(error)}
        </p>
      ) : null}
      {schedule ? (
        <p data-slot="schedule-words" className="m-0 text-[13px] text-muted-foreground">
          {scheduleWords(schedule, t, lang)}
        </p>
      ) : null}
    </fieldset>
  );
}
