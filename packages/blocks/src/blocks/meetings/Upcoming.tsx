// The coming meetings by day, in the business's zone (TUI17, QU17.20), with "Book a meeting" and
// "Meeting hours" for who may.
import { useTranslation } from '@erp/i18n';
import { Button, Skeleton } from '@erp/ui';
import { type ReactNode, useId, useRef, useState } from 'react';
import { usePeopleNames } from '../../hooks.ts';
import type { KeyedType } from '../../inbox/keyed-type.ts';
import { RightNote } from '../../inbox/rights.tsx';
import { Empty, LoadError, NoRight, NotSetUp } from '../../inbox/States.tsx';
import { dayLabel } from '../../inbox/times.tsx';
import { BookingDrawer } from '../../meetings/BookingDrawer.tsx';
import { isNotSetUp } from '../../meetings/booking-model.ts';
import { zoneName } from '../../meetings/zones.ts';
import type { MeetingsAccess } from '../../meetings.ts';
import { useCancelling } from './CancelDialog.tsx';
import { MeetingItem } from './MeetingItem.tsx';
import { groupByDay, meetingOf } from './upcoming-model.ts';

/** The route of the settings page of the schedule. */
export const HOURS_PATH = '/settings/scheduling';

/** The block's section with its state, for tests and styles. */
export type Frame = (state: string, children: ReactNode) => ReactNode;

export function Loading() {
  const { t } = useTranslation('meetings');
  return (
    <div className="flex flex-col gap-2">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}

function Hours() {
  const { t } = useTranslation('meetings');
  return (
    <a href={HOURS_PATH} className="text-primary text-sm underline underline-offset-4">
      {t('hours')}
    </a>
  );
}

export function Upcoming({
  meetings,
  type,
  label,
  frame,
}: {
  meetings: MeetingsAccess;
  type: KeyedType;
  /** The heading of the settings; empty: the catalog's. */
  label: string;
  frame: Frame;
}) {
  const { t, i18n } = useTranslation('meetings');
  const lang = i18n.language;
  const upcoming = meetings.useUpcoming();
  const [booking, setBooking] = useState(false);
  const mayBook = type.type.access.create.allow;
  const zone = upcoming.timeZone ?? meetings.timeZoneOfMember;
  const root = useRef<HTMLDivElement>(null);
  const days = useId();
  const cancelling = useCancelling({
    meetings,
    typeId: type.typeId,
    statusField: type.field('status') as string,
    zone,
    root,
  });

  const rows = new Map(upcoming.rows.map((row) => [row.id, row]));
  const shown = upcoming.rows
    .map((row) => meetingOf(row, type.field))
    .filter((m) => m.status !== 'cancelled' && !cancelling.cancelled.has(m.id));
  const names = usePeopleNames([...new Set(shown.flatMap((m) => m.personId ?? []))]);

  const refusal = upcoming.error?.refusal;
  const state = isNotSetUp(refusal)
    ? 'notSetUp'
    : upcoming.status === 'success'
      ? 'ready'
      : upcoming.status === 'pending'
        ? 'loading'
        : upcoming.error?.code === 'FORBIDDEN'
          ? 'noRight'
          : 'error';

  const content = () => {
    if (state === 'notSetUp') {
      return (
        <NotSetUp
          ns="meetings"
          mayCustomize={meetings.mayCustomize}
          hint={meetings.mayCustomize ? <Hours /> : undefined}
        />
      );
    }
    if (state === 'noRight') return <NoRight ns="meetings" />;
    if (state === 'error') return <LoadError ns="meetings" onRetry={upcoming.refetch} />;
    if (state === 'loading') return <Loading />;
    return (
      <div ref={root} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            data-focus
            tabIndex={-1}
            className="rounded-sm font-semibold text-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {label || t('upcoming.title')}
          </h2>
          <div className="ms-auto flex flex-wrap items-center gap-3">
            {meetings.mayCustomize ? <Hours /> : null}
            {mayBook ? (
              <Button
                type="button"
                className="max-sm:h-11"
                onClick={(event) => {
                  // Not every browser focuses a pressed button; the drawer gives the focus back.
                  event.currentTarget.focus();
                  setBooking(true);
                }}
              >
                {t('book.button')}
              </Button>
            ) : null}
          </div>
        </div>
        {mayBook ? null : <RightNote>{t('error.FORBIDDEN')}</RightNote>}
        {cancelling.gone}
        {upcoming.error ? <LoadError ns="meetings" onRetry={upcoming.refetch} /> : null}
        {shown.length === 0 ? (
          <Empty text={t('upcoming.empty')} />
        ) : (
          <>
            <p className="text-[13px] text-muted-foreground">
              {t('upcoming.timesIn', { zone: zoneName(zone, lang) })}
            </p>
            {groupByDay(shown, zone).map(({ day, meetings: ofDay }) => (
              <section key={day} aria-labelledby={`${days}-${day}`}>
                <h3
                  id={`${days}-${day}`}
                  className="mb-2 font-bold text-muted-foreground text-xs uppercase tracking-[0.06em]"
                >
                  {dayLabel((ofDay[0] as (typeof ofDay)[number]).startsAt, { lang, zone })}
                </h3>
                <ul className="flex flex-col max-sm:gap-2.5 sm:divide-y sm:rounded-[12px] sm:border sm:bg-card">
                  {ofDay.map((meeting) => {
                    const row = rows.get(meeting.id);
                    if (!row) return null;
                    return (
                      <MeetingItem
                        key={meeting.id}
                        as="li"
                        meeting={meeting}
                        typeId={type.typeId}
                        row={row}
                        zone={zone}
                        memberZone={meetings.timeZoneOfMember}
                        person={meeting.personId ? names[meeting.personId] : undefined}
                        note={cancelling.noteOf(meeting.id)}
                        onCancel={() => cancelling.ask(meeting, row)}
                      />
                    );
                  })}
                </ul>
              </section>
            ))}
          </>
        )}
        {upcoming.atLimit ? (
          <p className="text-muted-foreground text-sm">{t('upcoming.later')}</p>
        ) : null}
      </div>
    );
  };

  return (
    <>
      {frame(state, content())}
      {cancelling.dialog}
      {mayBook ? <BookingDrawer open={booking} onOpenChange={setBooking} formKey="page" /> : null}
    </>
  );
}
