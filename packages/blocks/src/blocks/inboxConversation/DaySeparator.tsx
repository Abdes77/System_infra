// The day between two messages: a line of text, no heading.
import { useTranslation } from '@erp/i18n';
import { memo, useEffect, useState } from 'react';
import { dayKey, dayLabel } from '../../inbox/times.tsx';

const today = () => dayKey(new Date().toISOString());

/** The member's calendar day; the timeline is drawn again when it changes, not each minute. */
export function useToday(): string {
  const [day, setDay] = useState(today);
  useEffect(() => {
    const timer = setInterval(() => setDay(today()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return day;
}

export const DaySeparator = memo(function DaySeparator({
  day,
  iso,
}: {
  day: string;
  /** An instant of that day. */
  iso: string;
  /** Today: it decides which day is called so. */
  today: string;
}) {
  const { i18n } = useTranslation('inbox');
  return (
    <li data-day={day} className="py-1 text-center text-xs font-semibold text-muted-foreground">
      <time dateTime={day}>{dayLabel(iso, { lang: i18n.language })}</time>
    </li>
  );
});
