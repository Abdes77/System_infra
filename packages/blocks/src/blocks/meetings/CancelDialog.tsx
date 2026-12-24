// Cancelling a meeting (TUI17, QU17.20), for the list and for one booking: it asks first, says that
// a Calendly meeting stays in Calendly and that the customer hears nothing by this, and says what
// became of the press. A refusal of the right is remembered (`useChangeRight`); without an answer
// nothing is said before the booking has been read again; a meeting that was gone is said to have
// been. While it asks, the dialog follows what is read: the time as it is now, and no question any
// more about a meeting that is cancelled, or that the member may not cancel or see.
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
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import type { KeyedType } from '../../inbox/keyed-type.ts';
import { type ChangeRight, RightNote, useChangeRight } from '../../inbox/rights.tsx';
import { dayLabel } from '../../inbox/times.tsx';
import { mayWrite } from '../../meetings/booking-model.ts';
import { meetingRefusalKey } from '../../meetings/refusals.ts';
import { ownTime, timeInZone } from '../../meetings/zones.ts';
import type { MeetingRefusal, MeetingsAccess } from '../../meetings.ts';
import { meetingOf } from './upcoming-model.ts';

type Note = 'forbidden' | { unanswered: MeetingRefusal };
type Outcome = 'closed' | 'gone' | { cancelled: RecordRow } | Note;

/**
 * The right to cancel: to change the booking, and in it the status, without which the server
 * refuses every cancel.
 */
export function useMayCancel(type: KeyedType, row: RecordRow): ChangeRight {
  const { may, refused } = useChangeRight(type.typeId, row);
  return { may: may && mayWrite(type, 'status'), refused };
}

export interface Cancelling {
  ask(row: RecordRow): void;
  /** Cancelled here, where `row` was read before that; a later change of the booking counts. */
  isCancelled(row: RecordRow): boolean;
  /** What the press on this meeting's button gave, to stand beside it. */
  noteOf(bookingId: string): ReactNode;
  /** The sentence of a meeting that was gone, and the dialog. */
  gone: ReactNode;
  dialog: ReactNode;
}

export function useCancelling({
  meetings,
  type,
  zone,
  ready,
  rowOf,
  root,
}: {
  meetings: MeetingsAccess;
  type: KeyedType;
  zone: string;
  /** The meetings are on the screen: not when the right was taken away meanwhile. */
  ready: boolean;
  /** The booking as last read. */
  rowOf(bookingId: string): RecordRow | undefined;
  /** Around the meetings and `gone`: where the focus goes when the dialog closes. */
  root: RefObject<HTMLElement | null>;
}): Cancelling {
  const { t } = useTranslation('meetings');
  const [asked, setAsked] = useState<RecordRow | null>(null);
  /** The version each booking had once it was cancelled here. */
  const [cancelled, setCancelled] = useState<ReadonlyMap<string, number>>(() => new Map());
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
    if (outcome === 'gone') setGone(true);
    else if (typeof outcome === 'object' && 'cancelled' in outcome) {
      const { version } = outcome.cancelled;
      setCancelled((now) => new Map(now).set(bookingId, version));
    } else note(bookingId, outcome);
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
    ask(row) {
      last.current = row.id;
      setGone(false);
      note(row.id, undefined);
      setAsked(row);
    },
    isCancelled: (row) => (cancelled.get(row.id) ?? -1) >= row.version,
    noteOf(bookingId) {
      const found = notes.get(bookingId);
      if (found === undefined) return null;
      if (found === 'forbidden') return <RightNote>{t('error.cancelForbidden')}</RightNote>;
      return (
        <Unanswered
          meetings={meetings}
          bookingId={bookingId}
          statusField={type.field('status') as string}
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
        meetings={meetings}
        row={rowOf(asked.id) ?? asked}
        type={type}
        zone={zone}
        ready={ready}
        onDone={(outcome) => done(asked.id, outcome)}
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
  // Said after the read that the cancel began, and then left standing through later ones.
  const [isRead, setRead] = useState(false);
  useEffect(() => {
    if (!read.loading) setRead(true);
  }, [read.loading]);
  const quiet = !isRead || read.row?.values[statusField] === 'cancelled';
  return (
    <p role="status" className="text-[13px] text-destructive">
      {quiet ? null : t(meetingRefusalKey(refusal, { action: 'cancel' }))}
    </p>
  );
}

function CancelDialog({
  meetings,
  row,
  type,
  zone,
  ready,
  onDone,
  onClosed,
}: {
  meetings: MeetingsAccess;
  row: RecordRow;
  type: KeyedType;
  zone: string;
  ready: boolean;
  onDone(outcome: Outcome): void;
  onClosed(): void;
}) {
  const { t, i18n } = useTranslation('meetings');
  const lang = i18n.language;
  const meeting = meetingOf(row, type.field);
  const right = useMayCancel(type, row);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<MeetingRefusal | null>(null);
  const busy = useRef(false);
  const own = ownTime(meeting, zone, meetings.timeZoneOfMember, lang);
  const [before, after] = t('upcoming.cancelText', {
    title: '\n',
    time: timeInZone(meeting.startsAt, zone, lang),
  }).split('\n');

  // There is nothing to ask any more. Not while it is sent: its answer is said.
  const isOut = !sending && (!ready || !right.may || meeting.status === 'cancelled');
  useEffect(() => {
    if (isOut) onDone('closed');
  }, [isOut]);

  const confirm = async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setFailed(null);
    try {
      onDone({ cancelled: await meetings.cancel(row.id) });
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
        // `DialogContent` is centred for left to right only: without this it is half off the screen.
        className="rtl:translate-x-[50%]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('upcoming.cancelTitle')}</DialogTitle>
          {/* All of it describes the dialog: a screen reader reads it when it opens. */}
          <DialogDescription asChild>
            <div className="wrap-anywhere flex flex-col gap-2">
              <p>
                {before}
                <bdi>{meeting.title}</bdi>
                {after}
              </p>
              <p>
                <span className="block text-foreground">
                  {dayLabel(meeting.startsAt, { lang, zone })}
                </span>
                {own === null ? null : (
                  <span className="block">{t('upcoming.yourTime', { time: own })}</span>
                )}
              </p>
              <p className="font-semibold text-foreground">
                {t(
                  meeting.origin === 'calendly'
                    ? 'upcoming.cancelCalendly'
                    : 'upcoming.cancelNotTold',
                )}
              </p>
            </div>
          </DialogDescription>
        </DialogHeader>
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
