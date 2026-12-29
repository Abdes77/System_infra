// The day of a meeting (TUI17): a month in which only days with a free time can be chosen, and
// "Next free time". The month is `Calendar` of `@erp/ui`; here are its words and its size.
import { useTranslation } from '@erp/i18n';
import { Button, Calendar } from '@erp/ui';
import { useId } from 'react';
import { firstDayOfWeek } from '../blocks/calendar/model.ts';
import { dateOfDay, dayOfDate, monthOf } from './booking-model.ts';

export function DayChoice({
  month,
  today,
  selected,
  free,
  onMonthChange,
  onSelect,
  looking,
  onNextFree,
}: {
  /** The month shown, `YYYY-MM`. */
  month: string;
  /** `YYYY-MM-DD` in the business's zone, as `selected` and `free`. */
  today: string;
  selected: string | null;
  free: ReadonlySet<string>;
  onMonthChange(month: string): void;
  onSelect(day: string): void;
  /** "Next free time" is looking: its button is busy. */
  looking: boolean;
  onNextFree(): void;
}) {
  const { t, i18n } = useTranslation('meetings');
  const lang = i18n.language;
  const id = useId();
  const word = (options: Intl.DateTimeFormatOptions, date: Date) =>
    new Intl.DateTimeFormat(lang, options).format(date);
  const caption = (date: Date) => word({ month: 'long', year: 'numeric' }, date);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot size the month in a flex column.
    <div role="group" aria-labelledby={id} className="flex flex-col items-start gap-2">
      <p id={id} className="font-semibold text-sm">
        {t('book.day')}
      </p>
      <Calendar
        mode="single"
        required
        dir={i18n.dir(lang)}
        lang={lang}
        month={dateOfDay(`${month}-01`)}
        startMonth={dateOfDay(today)}
        today={dateOfDay(today)}
        weekStartsOn={(firstDayOfWeek('locale', lang) % 7) as 0 | 1 | 2 | 3 | 4 | 5 | 6}
        selected={selected ? dateOfDay(selected) : undefined}
        onSelect={(date) => onSelect(dayOfDate(date))}
        onMonthChange={(date) => onMonthChange(monthOf(dayOfDate(date)))}
        disabled={(date) => !free.has(dayOfDate(date))}
        showOutsideDays={false}
        formatters={{
          formatCaption: caption,
          formatDay: (date) => new Intl.NumberFormat(lang).format(date.getDate()),
          formatWeekdayName: (date) => word({ weekday: 'short' }, date),
        }}
        labels={{
          labelNav: () => t('book.day'),
          labelPrevious: () => t('book.previousMonth'),
          labelNext: () => t('book.nextMonth'),
          labelGrid: caption,
          labelWeekday: (date) => word({ weekday: 'long' }, date),
          labelDayButton: (date) =>
            word({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, date),
        }}
        // 36 px a day, 44 on a phone; as wide as the drawer lets it be, also on a narrow phone, and
        // wide enough for the names of the days in Arabic. No colour of today behind the corners of
        // the chosen day, and a day without a free time is made pale once, not in its cell as well.
        className="[&_td[data-selected=true]]:bg-transparent [&_td[data-disabled=true]]:opacity-100 [&_th]:text-xs w-full max-w-88 p-0 [--cell-size:--spacing(9)] max-sm:[--cell-size:--spacing(11)] [&_td>button]:aspect-auto [&_td>button]:h-(--cell-size) [&_td>button]:min-w-0 [&_td]:aspect-auto"
      />
      <Button
        type="button"
        variant="outline"
        aria-busy={looking}
        aria-disabled={looking}
        onClick={looking ? undefined : onNextFree}
        className="aria-disabled:opacity-50 max-sm:h-11"
      >
        {t('book.nextFree')}
      </Button>
    </div>
  );
}
