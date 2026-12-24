// Cancelling a meeting (TUI17, QU17.20), for the list and for one booking: it asks first, says that
// a Calendly meeting stays in Calendly, and says what became of the press. A refusal of the right
// is remembered (`useChangeRight`); without an answer nothing is said before the booking has been
// read again; a meeting that was gone is said to have been.
import { useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { type ReactNode, type RefObject, useRef, useState } from 'react';
import { RightNote, useChangeRight } from '../../inbox/rights.tsx';
import { dayLabel } from '../../inbox/times.tsx';
import { meetingRefusalKey } from '../../meetings/refusals.ts';
import { timeInZone } from '../../meetings/zones.ts';
import type { MeetingRefusal, MeetingsAccess } from '../../meetings.ts';
import { type Meeting, ownTime } from './upcoming-model.ts';

interface Asked {
  meeting: Meeting;
  row: RecordRow;
}
type Note = 'forbidden' | { unanswered: MeetingRefusal };
type Outcome = 'closed' | 'cancelled' | 'gone' | Note;

export interface Cancelling {
  ask(meeting: Meeting, row: RecordRow): void;
  /** Cancelled here: it may still be in what was read before. */
  cancelled: ReadonlySet<string>;
  /** What the press on this meeting's button gave, to stand beside it. */
  noteOf(bookingId: string): ReactNode;
  /** The sentence of a meeting that was gone, and the dialog. */
  gone: ReactNode;
  dialog: ReactNode;
}

export function useCancelling({
  meetings,
  typeId,
  statusField,
  zone,
  root,
}: {
  meetings: MeetingsAccess;
  typeId: string;
  statusField: string;
  zone: string;
  /** Around the meetings and `gone`: where the focus goes when the dialog closes. */
  root: RefObject<HTMLElement | null>;
}): Cancelling {
  const { t } = useTranslation('meetings');
  const [asked, setAsked] = useState<Asked | null>(null);
  const [cancelled, setCancelled] = useState<ReadonlySet<string>>(() => new Set());
  const [notes, setNotes] = useState<ReadonlyMap<string, Note>>(() => new Map());
  const [wasGone, setGone] = useState(false);
  const last = useRef('');

  const note = (bookingId: string, next: Note | undefined) =>
    setNotes((now) => {
      const changed = new Map(now);
      if (next === undefined) changed.delete(bookingId);
      else changed.set(bookingId, next);
      return changed;
    });

  const done = (bookingId: string, outcome: Outcome) => {
    setAsked(null);
    if (outcome === 'closed') return;
    if (outcome === 'cancelled') setCancelled((now) => new Set(now).add(bookingId));
    else if (outcome === 'gone') setGone(true);
    else note(bookingId, outcome);
  };

  // What was said of a meeting that was gone, else the meeting's button while it is there, else
  // the heading, else what is around.
  const focusBack = () => {
    const within = root.current;
    const target =
      within?.querySelector<HTMLElement>('[data-gone]') ??
      within?.querySelector<HTMLElement>(
        `[data-booking="${last.current}"] :is(button, [tabindex="0"])`,
      ) ??
      within?.querySelector<HTMLElement>('[data-focus]') ??
      within;
    target?.focus();
  };

  return {
    ask(meeting, row) {
      last.current = meeting.id;
      setGone(false);
      note(meeting.id, undefined);
      setAsked({ meeting, row });
    },
    cancelled,
    noteOf(bookingId) {
      const found = notes.get(bookingId);
      if (found === undefined) return null;
      if (found === 'forbidden') return <RightNote>{t('error.cancelForbidden')}</RightNote>;
      return (
        <Unanswered
          meetings={meetings}
          bookingId={bookingId}
          statusField={statusField}
          refusal={found.unanswered}
        />
      );
    },
    gone: wasGone ? (
      <p
        data-gone
        role="status"
        tabIndex={-1}
        className="rounded-sm text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {t('upcoming.gone')}
      </p>
    ) : null,
    dialog: asked ? (
      <CancelDialog
        {...asked}
        meetings={meetings}
        typeId={typeId}
        zone={zone}
        onDone={(outcome) => done(asked.meeting.id, outcome)}
        onClosed={focusBack}
      />
    ) : null,
  };
}

/**
 * No answer came to a cancel. The booking is read again first; the sentence stands only while what
 * was read does not show it cancelled.
 */
function Unanswered({
  meetings,
  bookingId,
  statusField,
  refusal,
}: {
  meetings: MeetingsAccess;
  bookingId: string;
  statusField: string;
  refusal: MeetingRefusal;
}) {
  const { t } = useTranslation('meetings');
  const read = meetings.useBooking(bookingId);
  const quiet = read.status === 'pending' || read.row?.values[statusField] === 'cancelled';
  return (
    <p role="status" className="text-[13px] text-destructive">
      {quiet ? null : t(meetingRefusalKey(refusal, { action: 'cancel' }))}
    </p>
  );
}

function CancelDialog({
  meetings,
  meeting,
  row,
  typeId,
  zone,
  onDone,
  onClosed,
}: Asked & {
  meetings: MeetingsAccess;
  typeId: string;
  zone: string;
  onDone(outcome: Outcome): void;
  onClosed(): void;
}) {
  const { t, i18n } = useTranslation('meetings');
  const lang = i18n.language;
  const right = useChangeRight(typeId, row);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<MeetingRefusal | null>(null);
  const busy = useRef(false);
  const own = ownTime(meeting, zone, meetings.timeZoneOfMember, lang);

  const confirm = async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setFailed(null);
    try {
      await meetings.cancel(meeting.id);
      onDone('cancelled');
    } catch (error) {
      const refusal = error as MeetingRefusal;
      if (refusal.code === 'FORBIDDEN') {
        right.refused();
        onDone('forbidden');
      } else if (refusal.code === 'NOT_FOUND') onDone('gone');
      else if (refusal.noAnswer) onDone({ unanswered: refusal });
      else setFailed(refusal);
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  return (
    <Dialog
      open
      // Not while it is sent: every answer is said.
      onOpenChange={(open) => {
        if (!open && !busy.current) onDone('closed');
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-slot="cancel-dialog"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('upcoming.cancelTitle')}</DialogTitle>
          <DialogDescription>
            {t('upcoming.cancelText', {
              title: meeting.title,
              time: timeInZone(meeting.startsAt, zone, lang),
            })}
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          {dayLabel(meeting.startsAt, { lang, zone })}
          {own === null ? null : (
            <span className="block text-muted-foreground">
              {t('upcoming.yourTime', { time: own })}
            </span>
          )}
        </p>
        {meeting.origin === 'calendly' ? (
          <p className="font-semibold text-sm">{t('upcoming.cancelCalendly')}</p>
        ) : null}
        {failed ? (
          <p role="alert" className="text-destructive text-sm">
            {t(meetingRefusalKey(failed, { action: 'cancel' }))}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="aria-disabled:opacity-50 max-sm:h-11"
            aria-disabled={sending}
            onClick={() => {
              if (!busy.current) onDone('closed');
            }}
          >
            {t('upcoming.keep')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="aria-disabled:opacity-50 max-sm:h-11"
            aria-busy={sending}
            aria-disabled={sending}
            onClick={() => void confirm()}
          >
            {t('upcoming.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
