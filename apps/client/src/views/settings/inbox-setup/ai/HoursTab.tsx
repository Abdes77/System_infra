// When the business is open (`hours` of the settings): the week, holidays, and what the AI does
// while it is closed. Times are in the time zone of the "Your business" tab.
import { useTranslation } from '@erp/i18n';
import { isTimeZone, localDay } from '@erp/money';
import { Input } from '@erp/ui';
import { useId, useRef, useState } from 'react';
import { ActionButton } from '../parts/action-button';
import { useErrorText } from '../parts/error-text';
import { Field } from '../parts/field';
import {
  ChoiceField,
  KeptNote,
  Rest,
  SwitchField,
  type TabProps,
  TextField,
  useFocusSoon,
  type Variable,
} from './fields';
import { toForm } from './form';
import {
  type Holiday,
  MAX_HOLIDAYS,
  MAX_PERIODS,
  type Period,
  WEEKDAYS,
  type Weekday,
  WORKDAYS,
  weekOrder,
} from './hours';

const AFTER_HOURS = ['normal', 'set_expectations', 'take_message', 'auto_reply', 'silent'] as const;
/** The modes in which the server uses `afterHoursMessage`. */
const WITH_MESSAGE: readonly string[] = ['set_expectations', 'take_message', 'auto_reply'];
const VARIABLES: readonly Variable[] = ['business_name', 'bot_name'];

const pathsOfPeriods = (periods: readonly Period[], path: string) =>
  periods.flatMap((_, i) => [`${path}.${i}.open`, `${path}.${i}.close`]);

/** The periods of one day or one holiday: at most four, each an opening and a closing time. */
function Periods({
  of,
  id,
  day,
  periods,
  onChange,
  closed,
}: {
  of: TabProps;
  /** The dotted key of the list, without `settings.`. */
  id: string;
  /** What the day is called in the names of its inputs. */
  day: string;
  periods: readonly Period[];
  onChange: (periods: Period[]) => void;
  closed: string;
}) {
  const { t } = useTranslation('channels');
  const errorText = useErrorText();
  const base = useId();
  const focusSoon = useFocusSoon();
  const readOnly = of.readOnlyId !== undefined;
  const full = periods.length >= MAX_PERIODS;

  const add = () =>
    onChange([
      ...periods,
      periods.length === 0 ? { open: '08:00', close: '17:00' } : { open: '', close: '' },
    ]);
  const remove = (i: number) => {
    onChange(periods.filter((_, at) => at !== i));
    // To the button that took the pressed one's place, else the one before, else "Add".
    const next = Math.min(i, periods.length - 2);
    focusSoon(next < 0 ? `[data-add="${id}"]` : `[data-remove="${id}.${next}"]`);
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {periods.length === 0 ? (
        <p data-slot="closed" className="m-0 text-sm text-muted-foreground">
          {closed}
        </p>
      ) : null}
      {periods.map((period, i) => {
        const nth = t(`hours.nth.${i}`);
        const errors = (['open', 'close'] as const).map((end) => ({
          end,
          refusal: of.refusalAt(`settings.${id}.${i}.${end}`),
        }));
        const input = ({ end, refusal }: (typeof errors)[number]) => (
          <Input
            type="time"
            max="23:59"
            data-time={`${id}.${i}.${end}`}
            aria-label={t(`hours.${end}`, { day, nth })}
            aria-invalid={refusal !== undefined || undefined}
            aria-describedby={refusal ? `${base}-${i}-${end}` : undefined}
            className="min-w-0 max-md:h-11 max-md:px-1.5"
            readOnly={readOnly}
            value={period[end]}
            onChange={(event) =>
              onChange(periods.map((p, at) => (at === i ? { ...p, [end]: event.target.value } : p)))
            }
          />
        );
        const [open, close] = errors as [(typeof errors)[number], (typeof errors)[number]];
        return (
          <div key={i} data-period={i} className="flex flex-col gap-1">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-1 md:gap-2">
              {input(open)}
              <span aria-hidden="true">–</span>
              {input(close)}
              <ActionButton
                variant="ghost"
                size="sm"
                className="max-md:size-11"
                data-remove={`${id}.${i}`}
                aria-label={t('hours.removePeriod', { day, nth })}
                offBecause={of.readOnlyId}
                onClick={() => remove(i)}
              >
                <span aria-hidden="true">×</span>
              </ActionButton>
            </div>
            {errors.map(({ end, refusal }) =>
              refusal === undefined ? null : (
                <p
                  key={end}
                  id={`${base}-${i}-${end}`}
                  role="alert"
                  className="m-0 text-[13px] text-destructive"
                >
                  {errorText(refusal.code, refusal.path)}
                </p>
              ),
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <ActionButton
          variant="outline"
          size="sm"
          data-add={id}
          aria-label={t('hours.addPeriodTo', { day })}
          offBecause={of.readOnlyId ?? (full ? `${base}-full` : undefined)}
          onClick={add}
        >
          {t('hours.addPeriod')}
        </ActionButton>
        {full ? (
          <span id={`${base}-full`} className="text-[13px] text-muted-foreground">
            {t('hours.fullDay')}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Week({ of }: { of: TabProps }) {
  const { t, i18n } = useTranslation('channels');
  const titles = useId();
  // The days as a copy left them. The note stands while they are still so: "Discard", a save and a
  // change to one of them end it.
  const [copied, setCopied] = useState<{ from: Weekday; days: Map<Weekday, Period[]> } | null>(
    null,
  );
  const stands =
    copied !== null &&
    [...copied.days].every(([day, periods]) => of.form.values[`hours.weekly.${day}`] === periods);
  // 1 January 2024 was a Monday.
  const dayName = (day: Weekday) =>
    new Intl.DateTimeFormat(i18n.language, { weekday: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, 0, 1 + WEEKDAYS.indexOf(day))),
    );
  return (
    <section aria-labelledby={titles} className="flex flex-col gap-3">
      <h2 id={titles} className="m-0 text-base font-bold">
        {t('hours.week')}
      </h2>
      <p className="m-0 text-[13px] text-muted-foreground">{t('hours.overnight')}</p>
      <ul className="m-0 flex list-none flex-col rounded-xl border bg-card p-0 text-card-foreground">
        {weekOrder(i18n.language).map((day) => {
          const key = `hours.weekly.${day}` as const;
          const periods = (of.form.values[key] ?? []) as Period[];
          const name = dayName(day);
          return (
            <li key={day} data-day={day} className="border-b px-2 py-3 last:border-b-0 md:px-4">
              <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                <legend className="mb-2 p-0 text-sm font-bold">{name}</legend>
                <Periods
                  of={of}
                  id={key}
                  day={name}
                  periods={periods}
                  onChange={(next) => {
                    setCopied(null);
                    of.edit(key, next);
                  }}
                  closed={t('hours.closed')}
                />
                {WORKDAYS.includes(day) ? (
                  <ActionButton
                    variant="link"
                    size="sm"
                    className="self-start px-0"
                    data-copy={day}
                    aria-label={t('hours.copyFrom', { day: name })}
                    offBecause={of.readOnlyId}
                    onClick={() => {
                      const days = new Map<Weekday, Period[]>();
                      for (const other of WORKDAYS) {
                        if (other === day) continue;
                        const copy = periods.map((period) => ({ ...period }));
                        days.set(other, copy);
                        of.edit(`hours.weekly.${other}`, copy);
                      }
                      setCopied({ from: day, days });
                    }}
                  >
                    {t('hours.copy')}
                  </ActionButton>
                ) : null}
                <Rest
                  of={of}
                  name={key}
                  drawn={new Set(pathsOfPeriods(periods, `settings.${key}`))}
                />
                <div className="text-[13px] empty:hidden">
                  <KeptNote of={of} name={key} />
                </div>
              </fieldset>
            </li>
          );
        })}
      </ul>
      <p role="status" data-slot="copied" className="m-0 text-[13px] empty:-mt-3">
        {stands ? t('hours.copied', { day: dayName(copied.from) }) : null}
      </p>
    </section>
  );
}

function Holidays({ of }: { of: TabProps }) {
  const { t } = useTranslation('channels');
  const title = useId();
  const full = useId();
  const focusSoon = useFocusSoon();
  const holidays = (of.form.values['hours.holidays'] ?? []) as Holiday[];
  const zone = String(of.form.values['business.timeZone'] ?? 'UTC');
  // Whether a holiday is folded away is decided when it is first seen, and goes with it through
  // every change: a row never moves away from under the person who is typing its date.
  const folded = useRef(new WeakMap<Holiday, boolean>()).current;
  const [opened, setOpened] = useState(false);
  // The server's zones are newer than some browsers'.
  const today = localDay(new Date(), isTimeZone(zone) ? zone : 'UTC');
  for (const holiday of holidays) {
    if (!folded.has(holiday)) folded.set(holiday, holiday.date !== '' && holiday.date < today);
  }
  const rows = holidays.map((holiday, i) => ({ holiday, i }));
  const past = rows.filter(({ holiday }) => folded.get(holiday));
  const upcoming = rows.filter(({ holiday }) => !folded.get(holiday));
  const troubled = past.some(({ i }) =>
    of
      .refusalsUnder('hours.holidays')
      .some(({ path }) => path?.startsWith(`settings.hours.holidays.${i}.`)),
  );

  const change = (i: number, next: Partial<Holiday>) =>
    of.edit(
      'hours.holidays',
      holidays.map((holiday, at) => {
        if (at !== i) return holiday;
        const changed = { ...holiday, ...next };
        folded.set(changed, folded.get(holiday) === true);
        return changed;
      }),
    );
  const add = () => {
    const holiday: Holiday = { date: '', name: '', hours: [] };
    folded.set(holiday, false);
    of.edit('hours.holidays', [...holidays, holiday]);
  };
  const remove = (i: number) => {
    of.edit(
      'hours.holidays',
      holidays.filter((_, at) => at !== i),
    );
    // The index, after the removal, of the next holiday in the same group, else the one before.
    const group = (past.some((row) => row.i === i) ? past : upcoming).map((row) => row.i);
    const after = group.find((at) => at > i);
    const next = after === undefined ? group.findLast((at) => at < i) : after - 1;
    focusSoon(next === undefined ? '[data-add="holiday"]' : `[data-remove-holiday="${next}"]`);
  };

  const drawn = new Set(
    holidays.flatMap(({ hours }, i) => [
      `settings.hours.holidays.${i}.date`,
      `settings.hours.holidays.${i}.name`,
      ...pathsOfPeriods(hours, `settings.hours.holidays.${i}.hours`),
    ]),
  );

  const row = ({ holiday, i }: { holiday: Holiday; i: number }) => {
    const label = t('hours.holiday', { n: i + 1 });
    return (
      <li key={i} data-holiday={i} className="border-b px-2 py-3 last:border-b-0 md:px-4">
        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
          <legend className="sr-only">{label}</legend>
          <div className="grid gap-3 md:grid-cols-2">
            <Field
              label={t('hours.date')}
              required
              refusal={of.refusalAt(`settings.hours.holidays.${i}.date`)}
            >
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  className="max-md:h-11"
                  readOnly={of.readOnlyId !== undefined}
                  value={holiday.date}
                  onChange={(event) => change(i, { date: event.target.value })}
                />
              )}
            </Field>
            <Field
              label={t('hours.name')}
              refusal={of.refusalAt(`settings.hours.holidays.${i}.name`)}
            >
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  maxLength={80}
                  className="max-md:h-11"
                  readOnly={of.readOnlyId !== undefined}
                  value={holiday.name}
                  onChange={(event) => change(i, { name: event.target.value })}
                />
              )}
            </Field>
          </div>
          <Periods
            of={of}
            id={`hours.holidays.${i}.hours`}
            day={label}
            periods={holiday.hours}
            onChange={(hours) => change(i, { hours })}
            closed={t('hours.closedAllDay')}
          />
          <ActionButton
            variant="outline"
            size="sm"
            className="self-start"
            data-remove-holiday={i}
            aria-label={t('hours.removeHoliday', { n: i + 1 })}
            offBecause={of.readOnlyId}
            onClick={() => remove(i)}
          >
            {t('hours.remove')}
          </ActionButton>
        </fieldset>
      </li>
    );
  };
  const list = (shown: typeof rows) => (
    <ul className="m-0 flex list-none flex-col rounded-xl border bg-card p-0 text-card-foreground">
      {shown.map(row)}
    </ul>
  );
  const atLimit = holidays.length >= MAX_HOLIDAYS;

  return (
    <section aria-labelledby={title} className="flex flex-col gap-3">
      <h2 id={title} className="m-0 text-base font-bold">
        {t('hours.holidays')}
      </h2>
      <p className="m-0 text-[13px] text-muted-foreground">{t('hours.holidaysHelp')}</p>
      {past.length > 0 ? (
        <details
          data-slot="past-holidays"
          open={opened || troubled}
          onToggle={(event) => setOpened(event.currentTarget.open)}
        >
          <summary className="cursor-pointer text-sm font-semibold">
            {t('hours.past', { count: past.length })}
          </summary>
          <div className="mt-3">{list(past)}</div>
        </details>
      ) : null}
      {upcoming.length > 0 ? (
        list(upcoming)
      ) : (
        <p data-slot="no-holidays" className="m-0 text-sm text-muted-foreground">
          {t('hours.noHolidays')}
        </p>
      )}
      <Rest of={of} name="hours.holidays" drawn={drawn} />
      <div className="text-[13px] empty:hidden">
        <KeptNote of={of} name="hours.holidays" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ActionButton
          variant="outline"
          data-add="holiday"
          offBecause={of.readOnlyId ?? (atLimit ? full : undefined)}
          onClick={add}
        >
          {t('hours.addHoliday')}
        </ActionButton>
        {atLimit ? (
          <span id={full} className="text-[13px] text-muted-foreground">
            {t('hours.fullHolidays')}
          </span>
        ) : null}
      </div>
    </section>
  );
}

export function HoursTab(props: TabProps) {
  const { t } = useTranslation('channels');
  const mode = String(props.form.values['hours.afterHoursMode']);
  const { from, values } = props.form;
  // Under a mode that does not use the message, a refused one is shown until it is corrected and
  // saved or discarded: without it nothing would say why the settings cannot be saved. So is one
  // that a conflict kept, with its mark: saving it may replace someone else's.
  const [refused, setRefused] = useState(false);
  const uses = WITH_MESSAGE.includes(mode);
  const corrects =
    !uses &&
    (props.kept['hours.afterHoursMessage'] !== undefined ||
      props.refusalsUnder('hours.afterHoursMessage').length > 0 ||
      (refused &&
        values['hours.afterHoursMessage'] !== toForm(from).values['hours.afterHoursMessage']));
  if (corrects !== refused) setRefused(corrects);
  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <p className="m-0 text-sm">
        {t('hours.zone', { zone: String(props.form.values['business.timeZone'] ?? '') })}{' '}
        <ActionButton
          variant="link"
          className="h-auto p-0 max-md:h-11"
          data-action="time-zone"
          onClick={() => props.openTab('business', '[data-setting="business.timeZone"] select')}
        >
          {t('hours.changeZone')}
        </ActionButton>
      </p>
      <Week of={props} />
      <SwitchField
        of={props}
        name="hours.usFederalHolidays"
        label={t('hours.federal.label')}
        help={<span>{t('hours.federal.help')}</span>}
      />
      <Holidays of={props} />
      <ChoiceField
        of={props}
        name="hours.afterHoursMode"
        label={t('hours.mode.label')}
        choices={AFTER_HOURS.map((value) => ({
          value,
          label: t(`hours.mode.${value}.label`),
          help: t(`hours.mode.${value}.help`),
        }))}
      />
      {uses || corrects ? (
        <TextField
          of={props}
          name="hours.afterHoursMessage"
          label={t('hours.message.label')}
          help={t('hours.message.help')}
          rows={3}
          maxLength={500}
          variables={VARIABLES}
        />
      ) : null}
    </div>
  );
}
