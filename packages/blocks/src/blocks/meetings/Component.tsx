// The block `meetings` in the page. NOT FINISHED: TUI17S13 builds the coming meetings and the
// setting `label`, S14 the booking and the setting `bookingId`. Until then the block says only what
// is already true: the meetings are not available here, a type or field it needs is not there for
// this member, or loading.
import { useTranslation } from '@erp/i18n';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import { keyedType, REQUIRED_FIELD_KEYS } from '../../inbox/keyed-type.ts';
import { useMeetings } from '../../meetings.ts';
import type { MeetingsSettings } from './settings.ts';

export default function MeetingsBlock({ id }: BlockProps<MeetingsSettings>) {
  const { t } = useTranslation('meetings');
  const { recordTypes } = usePageScope();
  const meetings = useMeetings();
  const type = keyedType(recordTypes, 'schedule_booking', REQUIRED_FIELD_KEYS.schedule_booking, []);
  const state = !meetings
    ? 'unavailable'
    : !type || type.missing.length > 0
      ? 'missingFields'
      : 'loading';
  return (
    <section
      data-slot="meetings-block"
      data-block-id={id}
      data-state={state}
      role="status"
      className="text-muted-foreground text-sm"
    >
      {t(state)}
    </section>
  );
}
