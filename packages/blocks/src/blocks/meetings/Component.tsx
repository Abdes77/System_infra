// The block `meetings` in the page: the button "Book a meeting" with its drawer, for whoever may
// create a booking. NOT FINISHED: TUI17S14 builds the list of coming meetings and the settings
// `label` and `bookingId`.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { type ReactNode, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import { keyedType, REQUIRED_FIELD_KEYS } from '../../inbox/keyed-type.ts';
import { RightNote } from '../../inbox/rights.tsx';
import { LoadError, MissingFields, NoRight, NotSetUp } from '../../inbox/States.tsx';
import { BookingDrawer } from '../../meetings/BookingDrawer.tsx';
import { isNotSetUp } from '../../meetings/booking-model.ts';
import { type MeetingsAccess, useMeetings } from '../../meetings.ts';
import type { MeetingsSettings } from './settings.ts';

export default function MeetingsBlock({ id }: BlockProps<MeetingsSettings>) {
  const { t } = useTranslation('meetings');
  const { recordTypes } = usePageScope();
  const meetings = useMeetings();
  const type = keyedType(recordTypes, 'schedule_booking', REQUIRED_FIELD_KEYS.schedule_booking, []);
  const frame = (state: string, children: ReactNode) => (
    <section
      data-slot="meetings-block"
      data-block-id={id}
      data-state={state}
      role={state === 'noRight' || state === 'missingFields' ? 'status' : undefined}
    >
      {children}
    </section>
  );
  if (!meetings) {
    return frame(
      'unavailable',
      <p role="status" className="text-muted-foreground text-sm">
        {t('unavailable')}
      </p>,
    );
  }
  if (!type) return frame('noRight', <NoRight ns="meetings" />);
  if (type.missing.length > 0) return frame('missingFields', <MissingFields ns="meetings" />);
  return <Meetings meetings={meetings} mayBook={type.type.access.create.allow} frame={frame} />;
}

function Meetings({
  meetings,
  mayBook,
  frame,
}: {
  meetings: MeetingsAccess;
  mayBook: boolean;
  frame(state: string, children: ReactNode): ReactNode;
}) {
  const { t } = useTranslation('meetings');
  const upcoming = meetings.useUpcoming();
  const [booking, setBooking] = useState(false);
  const refusal = upcoming.error?.refusal;

  const state = isNotSetUp(refusal)
    ? 'notSetUp'
    : upcoming.status === 'success'
      ? 'ready'
      : upcoming.status === 'error'
        ? 'error'
        : 'loading';

  return (
    <>
      {frame(
        state,
        state === 'notSetUp' ? (
          <NotSetUp ns="meetings" mayCustomize={meetings.mayCustomize} />
        ) : state === 'error' ? (
          <LoadError ns="meetings" onRetry={upcoming.refetch} />
        ) : state === 'loading' ? (
          <p role="status" className="text-muted-foreground text-sm">
            {t('loading')}
          </p>
        ) : mayBook ? (
          <div className="flex justify-end">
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
          </div>
        ) : (
          <RightNote>{t('error.FORBIDDEN')}</RightNote>
        ),
      )}
      {mayBook ? <BookingDrawer open={booking} onOpenChange={setBooking} formKey="page" /> : null}
    </>
  );
}
