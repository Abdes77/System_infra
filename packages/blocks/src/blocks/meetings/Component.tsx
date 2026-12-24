// The block `meetings` in the page: the coming meetings with "Book a meeting", or with the setting
// `bookingId` that one booking.
import { text as pickText, useTranslation } from '@erp/i18n';
import type { ReactNode } from 'react';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import { keyedType, REQUIRED_FIELD_KEYS } from '../../inbox/keyed-type.ts';
import { ChangeRights } from '../../inbox/rights.tsx';
import { MissingFields, NoRight } from '../../inbox/States.tsx';
import { useMeetings } from '../../meetings.ts';
import { resolveRecordId } from '../form/model.ts';
import { OneBooking } from './OneBooking.tsx';
import type { MeetingsSettings } from './settings.ts';
import { Upcoming } from './Upcoming.tsx';
import { OPTIONAL_KEYS } from './upcoming-model.ts';

/** The states that are one thing to hear: there the section itself is the status. */
const STATUS_STATES: ReadonlySet<string> = new Set([
  'unavailable',
  'noRight',
  'missingFields',
  'loading',
]);

export default function MeetingsBlock({ id, settings }: BlockProps<MeetingsSettings>) {
  const { t, i18n } = useTranslation('meetings');
  const { recordTypes, scope } = usePageScope();
  const meetings = useMeetings();
  const type = keyedType(
    recordTypes,
    'schedule_booking',
    REQUIRED_FIELD_KEYS.schedule_booking,
    OPTIONAL_KEYS,
  );
  const frame = (state: string, children: ReactNode) => (
    <section
      data-slot="meetings-block"
      data-block-id={id}
      data-state={state}
      role={STATUS_STATES.has(state) ? 'status' : undefined}
      // The blocks of a page stand 8 px apart, which is too close to a card (the page Meetings has
      // the calendar below this one).
      className="not-last:mb-2"
    >
      {children}
    </section>
  );
  if (!meetings) {
    return frame(
      'unavailable',
      <p className="text-muted-foreground text-sm">{t('unavailable')}</p>,
    );
  }
  if (!type) return frame('noRight', <NoRight ns="meetings" />);
  if (type.missing.length > 0) return frame('missingFields', <MissingFields ns="meetings" />);

  const label = settings.label ? pickText(settings.label, i18n.language) : '';
  const shared = { meetings, type, label, frame };
  if (!settings.bookingId) {
    return (
      <ChangeRights>
        <Upcoming {...shared} />
      </ChangeRights>
    );
  }
  const bookingId = resolveRecordId(settings.bookingId, scope);
  return (
    <ChangeRights>
      <OneBooking key={bookingId ?? ''} {...shared} bookingId={bookingId} />
    </ChangeRights>
  );
}
