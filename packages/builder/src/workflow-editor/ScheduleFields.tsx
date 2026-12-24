// The fields of a schedule trigger and the next five times it will run, in its own time zone.
// A field that a kind of schedule does not use is not in the value; what was chosen for it comes
// back when that kind does.
import { useTranslation } from '@erp/i18n';
import { Input, Label } from '@erp/ui';
import { canonicalJson, type Trigger } from '@erp/workflow';
import { workflowScheduleNextRuns } from '@erp/workflow/editor';
import { useId, useMemo, useRef } from 'react';
import { ErrorList, selectClass } from '../forms/parts.tsx';

export type ScheduleTrigger = Extract<Trigger, { kind: 'schedule' }>;
type Every = ScheduleTrigger['every'];
export type ScheduleMember = 'every' | 'minute' | 'hour' | 'weekday' | 'monthDay' | 'timeZone';

const EVERY: readonly Every[] = ['hour', 'day', 'week', 'month'];
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const two = (n: number) => String(n).padStart(2, '0');
/** 1 is Monday; 1 January 2024 was one. */
const weekdayName = (lang: string, day: number) =>
  new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(
    Date.UTC(2024, 0, day),
  );

export const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** The zones offered: what the browser knows, and `UTC`. */
const zonesOffered = (): string[] => [
  ...new Set([...(Intl.supportedValuesOf?.('timeZone') ?? []), 'UTC']),
];

/** A number chosen from a list; a stored value outside the list stays visible. */
function NumberSelect({
  label,
  value,
  values,
  name,
  hint,
  errors,
  onChange,
}: {
  label: string;
  value: number | undefined;
  values: readonly number[];
  name(n: number): string;
  hint?: string;
  errors: readonly string[];
  onChange(n: number): void;
}) {
  const id = useId();
  const described = [hint ? `${id}-hint` : '', errors.length > 0 ? `${id}-error` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        className={selectClass}
        value={value === undefined ? '' : String(value)}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={described || undefined}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {value === undefined ? <option value="" /> : null}
        {value !== undefined && !values.includes(value) ? (
          <option value={value}>{value}</option>
        ) : null}
        {values.map((n) => (
          <option key={n} value={n}>
            {name(n)}
          </option>
        ))}
      </select>
      {hint ? (
        <p id={`${id}-hint`} className="m-0 text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <ErrorList id={`${id}-error`} errors={errors} />
    </div>
  );
}

export interface ScheduleFieldsProps {
  value: ScheduleTrigger;
  onChange(value: ScheduleTrigger): void;
  /** The problems at one member of the trigger. */
  errorsAt(member: ScheduleMember): readonly string[];
}

export function ScheduleFields({ value, onChange, errorsAt }: ScheduleFieldsProps) {
  const { t, i18n } = useTranslation('workflowEditor');
  const lang = i18n.language;
  const base = useId();
  const zones = useMemo(zonesOffered, []);
  const kept = useRef<Pick<ScheduleTrigger, 'hour' | 'weekday' | 'monthDay'>>({});
  const { hour, weekday, monthDay } = value;
  kept.current = {
    ...kept.current,
    ...(hour === undefined ? {} : { hour }),
    ...(weekday === undefined ? {} : { weekday }),
    ...(monthDay === undefined ? {} : { monthDay }),
  };

  const setEvery = (every: Every) => {
    const { hour: _h, weekday: _w, monthDay: _m, ...rest } = value;
    onChange({
      ...rest,
      every,
      ...(every === 'hour' ? {} : { hour: kept.current.hour ?? 8 }),
      ...(every === 'week' ? { weekday: kept.current.weekday ?? 1 } : {}),
      ...(every === 'month' ? { monthDay: kept.current.monthDay ?? 1 } : {}),
    });
  };
  const zoneErrors = errorsAt('timeZone');

  return (
    <div data-slot="schedule-fields" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${base}-every`}>{t('trigger.every')}</Label>
        <select
          id={`${base}-every`}
          className={selectClass}
          value={value.every}
          onChange={(e) => setEvery(e.target.value as Every)}
        >
          {EVERY.map((e) => (
            <option key={e} value={e}>
              {t(`trigger.everyOption.${e}`)}
            </option>
          ))}
        </select>
        <ErrorList errors={errorsAt('every')} />
      </div>
      {value.every === 'week' ? (
        <NumberSelect
          label={t('trigger.weekday')}
          value={value.weekday}
          values={range(1, 7)}
          name={(n) => weekdayName(lang, n)}
          errors={errorsAt('weekday')}
          onChange={(n) => onChange({ ...value, weekday: n as NonNullable<typeof weekday> })}
        />
      ) : null}
      {value.every === 'month' ? (
        <NumberSelect
          label={t('trigger.monthDay')}
          value={value.monthDay}
          values={range(1, 28)}
          name={String}
          hint={t('trigger.monthDayHint')}
          errors={errorsAt('monthDay')}
          onChange={(n) => onChange({ ...value, monthDay: n })}
        />
      ) : null}
      {value.every === 'hour' ? null : (
        <NumberSelect
          label={t('trigger.hour')}
          value={value.hour}
          values={range(0, 23)}
          name={two}
          errors={errorsAt('hour')}
          onChange={(n) => onChange({ ...value, hour: n })}
        />
      )}
      <NumberSelect
        label={t('trigger.minute')}
        value={value.minute}
        values={range(0, 59)}
        name={two}
        errors={errorsAt('minute')}
        onChange={(n) => onChange({ ...value, minute: n })}
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${base}-zone`}>{t('trigger.zone')}</Label>
        <Input
          id={`${base}-zone`}
          dir="ltr"
          list={`${base}-zones`}
          autoComplete="off"
          value={value.timeZone}
          aria-invalid={zoneErrors.length > 0 || undefined}
          aria-describedby={zoneErrors.length > 0 ? `${base}-zone-error` : undefined}
          onChange={(e) => onChange({ ...value, timeZone: e.target.value })}
        />
        <datalist id={`${base}-zones`}>
          {zones.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
        <ErrorList id={`${base}-zone-error`} errors={zoneErrors} />
      </div>
      <NextRuns trigger={value} />
    </div>
  );
}

function NextRuns({ trigger }: { trigger: ScheduleTrigger }) {
  const { t, i18n } = useTranslation('workflowEditor');
  const titleId = useId();
  const key = canonicalJson(trigger);
  const lang = i18n.language;
  const times = useMemo(() => {
    try {
      const runs = workflowScheduleNextRuns(trigger, new Date(), 5);
      const format = new Intl.DateTimeFormat(lang, {
        timeZone: trigger.timeZone,
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZoneName: 'short',
      });
      return runs.map((r) => ({ at: r.toISOString(), words: format.format(r) }));
    } catch (error) {
      // Only an impossible value of the schedule is expected here.
      if (error instanceof RangeError) return null;
      throw error;
    }
  }, [key, lang]);
  return (
    <section data-slot="next-runs" aria-labelledby={titleId} aria-live="polite">
      <h3 id={titleId} className="m-0 text-sm font-semibold">
        {t('trigger.nextRuns')}
      </h3>
      {times === null ? (
        <p data-slot="next-runs-none" className="m-0 text-sm text-destructive">
          {t('trigger.noNextRuns')}
        </p>
      ) : (
        <ol className="m-0 text-sm" style={{ paddingInlineStart: 20 }}>
          {times.map((time) => (
            <li key={time.at}>
              <time dateTime={time.at}>{time.words}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
