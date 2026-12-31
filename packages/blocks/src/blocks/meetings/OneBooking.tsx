// One booking (TUI17, QU17.21), as the template's drawer page "Meeting" shows it: the facts of the
// list with the day and the notes, and "Cancel meeting" by the same rules. No "Edit", which would
// skip the free times. A cancelled one stays, as cancelled.
import { useTranslation } from '@erp/i18n';
import { useRef } from 'react';
import { usePeopleNames } from '../../hooks.ts';
import type { KeyedType } from '../../inbox/keyed-type.ts';
import { RightNote } from '../../inbox/rights.tsx';
import { Empty, LoadError, NoRight } from '../../inbox/States.tsx';
import { zoneName } from '../../meetings/zones.ts';
import type { MeetingsAccess } from '../../meetings.ts';
import { useCancelling } from './CancelDialog.tsx';
import { MeetingItem } from './MeetingItem.tsx';
import { type Frame, Loading, useRetry } from './Upcoming.tsx';
import { meetingOf } from './upcoming-model.ts';

export function OneBooking({
  meetings,
  type,
  label,
  bookingId,
  frame,
}: {
  meetings: MeetingsAccess;
  type: KeyedType;
  /** The heading of the settings; empty: none. */
  label: string;
  /** Null when the setting gives no id. */
  bookingId: string | null;
  frame: Frame;
}) {
  const { t, i18n } = useTranslation('meetings');
  const booking = meetings.useBooking(bookingId);
  const zone = booking.timeZone ?? meetings.timeZoneOfMember;
  const root = useRef<HTMLDivElement>(null);
  const row = booking.row;

  const code = booking.error?.code;
  const state =
    booking.status === 'pending'
      ? 'loading'
      : row
        ? 'ready'
        : code === 'FORBIDDEN'
          ? 'noRight'
          : booking.status === 'error' && code !== 'NOT_FOUND'
            ? 'error'
            : 'notFound';

  const cancelling = useCancelling({
    meetings,
    type,
    zone,
    ready: state === 'ready',
    rowOf: () => row ?? undefined,
    root,
  });
  const found = row ? meetingOf(row, type.field) : null;
  const meeting =
    row && found && cancelling.isCancelled(row)
      ? { ...found, status: 'cancelled' as const }
      : found;
  const names = usePeopleNames(meeting?.personId ? [meeting.personId] : []);
  const retry = useRetry(booking.refetch, root);

  return (
    <>
      {frame(
        state,
        <div
          ref={root}
          tabIndex={-1}
          className="@container flex min-w-0 flex-col gap-3 rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {label ? <h2 className="wrap-anywhere font-semibold text-lg">{label}</h2> : null}
          {cancelling.gone}
          {state === 'loading' ? <Loading /> : null}
          {state === 'noRight' ? <NoRight ns="meetings" /> : null}
          {state === 'notFound' ? <Empty text={t('upcoming.notFound')} /> : null}
          {booking.error && (state === 'error' || state === 'ready') ? (
            <LoadError ns="meetings" onRetry={retry} />
          ) : null}
          {row && meeting ? (
            <>
              <p className="text-[13px] text-muted-foreground">
                {t('upcoming.timesIn', { zone: zoneName(zone, i18n.language) })}
              </p>
              <div className="@lg:rounded-[12px] @lg:border @lg:bg-card">
                <MeetingItem
                  as="div"
                  detailed
                  meeting={meeting}
                  type={type}
                  row={row}
                  zone={zone}
                  memberZone={meetings.timeZoneOfMember}
                  person={meeting.personId ? names[meeting.personId] : undefined}
                  notAllowed={<RightNote>{t('error.cancelForbidden')}</RightNote>}
                  note={cancelling.noteOf(meeting.id)}
                  onCancel={() => cancelling.ask(row)}
                />
              </div>
            </>
          ) : null}
        </div>,
      )}
      {cancelling.dialog}
    </>
  );
}
