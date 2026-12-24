// "Book a meeting" in the header of a conversation (TUI17, QU17.19): the booking drawer, filled in
// from what the member may see of the lead. The meeting keeps no link to the lead, so its title
// carries the lead's name. What is typed is kept per lead.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { type ReactNode, useState } from 'react';
import { usePageScope } from '../../hooks.ts';
import { keyedType, REQUIRED_FIELD_KEYS } from '../../inbox/keyed-type.ts';
import type { InboxAccess } from '../../inbox.ts';
import { BookingDrawer } from '../../meetings/BookingDrawer.tsx';
import type { BookingInitial } from '../../meetings/booking-model.ts';
import { useMeetings } from '../../meetings.ts';
import { headerTypes, leadView } from './header-model.ts';

interface BookFromLeadProps {
  inbox: InboxAccess;
  leadId: string;
}

function BookFromLead({ inbox, leadId }: BookFromLeadProps) {
  const { t } = useTranslation('meetings');
  const { recordTypes } = usePageScope();
  const { row } = inbox.useLead(leadId);
  const [isOpen, setIsOpen] = useState(false);

  let initial: BookingInitial | undefined;
  if (row) {
    const { name, email, phone } = leadView(row, headerTypes(recordTypes).lead);
    initial = { email, phone, ...(name ? { name, title: t('book.leadTitle', { name }) } : {}) };
  }
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="font-semibold max-md:h-11"
        onClick={(event) => {
          // Not every browser focuses a pressed button; the drawer gives the focus back.
          event.currentTarget.focus();
          setIsOpen(true);
        }}
      >
        {t('book.button')}
      </Button>
      <BookingDrawer
        open={isOpen}
        onOpenChange={setIsOpen}
        formKey={leadId}
        {...(initial ? { initial } : {})}
      />
    </>
  );
}

/**
 * The button for the header's `actions`; undefined, so that the header leaves no room for it, in a
 * workspace without meetings and for a member who may not book one or not see what one is made of.
 */
export function useBookFromLead(inbox: InboxAccess, leadId: string): ReactNode {
  const { recordTypes } = usePageScope();
  const meetings = useMeetings();
  const booking = keyedType(
    recordTypes,
    'schedule_booking',
    REQUIRED_FIELD_KEYS.schedule_booking,
    [],
  );
  const mayBook = booking?.missing.length === 0 && booking.type.access.create.allow;
  return meetings && mayBook ? <BookFromLead inbox={inbox} leadId={leadId} /> : undefined;
}
