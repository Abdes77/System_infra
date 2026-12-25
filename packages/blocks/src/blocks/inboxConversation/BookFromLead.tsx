// "Book a meeting" in the header of a conversation (TUI17, QU17.19): the booking drawer, filled in
// from what the member may see of the lead. The meeting keeps no link to the lead, so its title
// carries the lead's name. What is typed is kept per lead.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { usePageScope } from '../../hooks.ts';
import { keyedType } from '../../inbox/keyed-type.ts';
import type { InboxAccess } from '../../inbox.ts';
import { BookingDrawer } from '../../meetings/BookingDrawer.tsx';
import { type BookingInitial, mayBookWith } from '../../meetings/booking-model.ts';
import { type MeetingForm, type MeetingsAccess, useMeetings } from '../../meetings.ts';
import { headerTypes, leadView } from './header-model.ts';

interface BookFromLeadProps {
  inbox: InboxAccess;
  meetings: MeetingsAccess;
  leadId: string;
}

const NO_TEXTS = { title: '', name: '', email: '', phone: '' };

/** Whether the form holds what the lead gave it and nothing else. */
const isUntouched = (form: MeetingForm, given: BookingInitial | undefined): boolean =>
  Object.entries({ ...NO_TEXTS, location: '', notes: '', ...given }).every(
    ([name, value]) => form[name as keyof MeetingForm] === value,
  );

function BookFromLead({ inbox, meetings, leadId }: BookFromLeadProps) {
  const { t } = useTranslation('meetings');
  const { recordTypes } = usePageScope();
  const { row } = inbox.useLead(leadId);
  const [isOpen, setIsOpen] = useState(false);
  const [form, patch] = meetings.useForm(leadId);
  /** What the lead gave when the drawer was opened. */
  const [given, setGiven] = useState<BookingInitial>();

  // What nobody changed is filled in anew next time: the lead, or what the member may see of it, may
  // be another by then.
  const empty = () => {
    if (isUntouched(form, given)) patch(NO_TEXTS);
  };
  // Leaving the page closes the drawer too.
  const leave = useRef<() => void>(undefined);
  leave.current = isOpen ? empty : undefined;
  useEffect(() => () => leave.current?.(), []);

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
          setGiven(initial);
          setIsOpen(true);
        }}
      >
        {t('book.button')}
      </Button>
      <BookingDrawer
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) empty();
          setIsOpen(open);
        }}
        formKey={leadId}
        {...(initial ? { initial } : {})}
      />
    </>
  );
}

/**
 * The button for the header's `actions`; undefined, so that the header leaves no room for it, in a
 * workspace without meetings and for a member whose every booking the server would refuse, or who
 * may not read bookings, without which there are no free times.
 */
export function useBookFromLead(inbox: InboxAccess, leadId: string): ReactNode {
  const { recordTypes } = usePageScope();
  const meetings = useMeetings();
  const booking = keyedType(recordTypes, 'schedule_booking', [], []);
  if (!meetings || !booking?.type.access.read.allow || !mayBookWith(booking)) return undefined;
  return <BookFromLead inbox={inbox} meetings={meetings} leadId={leadId} />;
}
