// The booking drawer (TUI17, QU17.18): the day, then the time, then what is typed. One press books
// one meeting. What is typed is kept in the data layer while the drawer is closed, and what became of
// a press is kept here per form, so neither closing nor another lead in between changes it.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  toast,
} from '@erp/ui';
import { XIcon } from 'lucide-react';
import {
  type FormEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  Suspense,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePageScope } from '../hooks.ts';
import { keyedType } from '../inbox/keyed-type.ts';
import { NotSetUp } from '../inbox/States.tsx';
import {
  type MeetingInput,
  type MeetingRefusal,
  type MeetingSlot,
  type MeetingsAccess,
  useMeetings,
} from '../meetings.ts';
import { BookingFields } from './BookingFields.tsx';
import {
  type BookingErrors,
  type BookingInitial,
  type BookingTextPatch,
  bookingInput,
  errorsOf,
  FIELD_KEYS,
  freeDays,
  isNotSetUp,
  missingIn,
  monthOf,
  OPTIONAL_FIELDS,
  prefill,
  sameInput,
  slotsOfDay,
  TIME_REFUSALS,
} from './booking-model.ts';
import { DayChoice } from './DayChoice.tsx';
import { meetingRefusalKey } from './refusals.ts';
import { TimeChoice } from './TimeChoice.tsx';
import { dayInZone, timeInZone, zoneName } from './zones.ts';

type Row = Extract<Awaited<ReturnType<MeetingsAccess['book']>>, { result: 'booked' }>['row'];

export interface BookingDrawerProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Which kept form: a lead's id, or `page`. */
  formKey: string;
  /** Fills a form nobody typed in yet. */
  initial?: BookingInitial;
  onBooked?(row: Row): void;
}

/** What the last press gave, and where its sentences stand. */
interface Outcome {
  errors: BookingErrors;
  /** A refusal whose sentence stands above the buttons. */
  refusal?: MeetingRefusal;
  /** Sent, and no answer came: the input it was. */
  unknown?: MeetingInput;
  notSetUp?: boolean;
}
const NOTHING: Outcome = { errors: {} };

/** The last press of one form. */
interface Press {
  outcome: Outcome;
  sending: boolean;
}
const IDLE: Press = { outcome: NOTHING, sending: false };

/** What outlives the closed drawer and the change to another form. */
interface Presses {
  press: Press;
  setOutcome(next: SetStateAction<Outcome>): void;
  setSending(sending: boolean): void;
  /** The forms whose booking is under way. */
  busy: RefObject<Set<string>>;
  /** The form on the screen; null while the drawer is closed, and once it is gone. */
  shown: RefObject<string | null>;
  /** The business's zone as last read. */
  zone: RefObject<string | null>;
}

export function BookingDrawer(props: BookingDrawerProps) {
  const { open, onOpenChange, formKey } = props;
  const { t } = useTranslation('meetings');
  const [all, setAll] = useState<Readonly<Record<string, Press>>>({});
  const busy = useRef(new Set<string>());
  const shown = useRef<string | null>(null);
  const zone = useRef<string | null>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    shown.current = open ? formKey : null;
    return () => {
      shown.current = null;
    };
  }, [open, formKey]);

  const change = (next: (now: Press) => Press) =>
    setAll((now) => ({ ...now, [formKey]: next(now[formKey] ?? IDLE) }));
  const setOutcome: Presses['setOutcome'] = (next) =>
    change((now) => ({ ...now, outcome: typeof next === 'function' ? next(now.outcome) : next }));
  const presses: Presses = {
    press: all[formKey] ?? IDLE,
    setOutcome,
    setSending: (sending) => change((now) => ({ ...now, sending })),
    busy,
    shown,
    zone,
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        // Set up meanwhile is found by the next reading of the free times.
        if (!next) setOutcome((now) => ({ ...now, notSetUp: false }));
        onOpenChange(next);
      }}
    >
      <SheetContent
        side="end"
        showCloseButton={false}
        data-slot="booking-drawer"
        className="w-[min(480px,100%)] gap-0 sm:max-w-[480px]"
        // Opened by a button of the page and not by a trigger of the sheet: the focus goes back.
        onOpenAutoFocus={() => {
          opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          const from = opener.current;
          if (!(from instanceof HTMLElement) || !from.isConnected) return;
          event.preventDefault();
          from.focus();
        }}
      >
        <Suspense
          fallback={
            <>
              <Header />
              <p role="status" className="p-6 text-muted-foreground text-sm">
                {t('loading')}
              </p>
            </>
          }
        >
          <Booking key={formKey} {...props} presses={presses} />
        </Suspense>
      </SheetContent>
    </Sheet>
  );
}

function Header({ note }: { note?: string }) {
  const { t } = useTranslation('meetings');
  return (
    <SheetHeader className="flex-row items-start justify-between gap-4 px-6 py-5">
      <div className="flex min-w-0 flex-col gap-1">
        <SheetTitle className="font-bold text-lg">{t('book.title')}</SheetTitle>
        <SheetDescription className="text-[13px]">{note ?? t('loading')}</SheetDescription>
      </div>
      <SheetClose asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={t('book.close')}>
          <XIcon aria-hidden="true" />
        </Button>
      </SheetClose>
    </SheetHeader>
  );
}

function Booking({
  open,
  onOpenChange,
  formKey,
  initial,
  onBooked,
  presses,
}: BookingDrawerProps & { presses: Presses }) {
  const meetings = useMeetings() as MeetingsAccess;
  const { t, i18n } = useTranslation('meetings');
  const lang = i18n.language;
  const { recordTypes } = usePageScope();
  const fields = keyedType(
    recordTypes,
    'schedule_booking',
    [],
    ['starts_at', ...Object.values(FIELD_KEYS)],
  );
  const free = meetings.useFreeTimes(open);
  const [kept, patch, clear] = meetings.useForm(formKey);
  const { press, setOutcome, setSending, busy, shown } = presses;
  const { outcome, sending } = press;
  const root = useRef<HTMLFormElement>(null);
  /** The press was refused: the focus goes to the first refused part. */
  const toFocus = useRef(false);

  // The server drops without a word what the member may not write: it is not asked for.
  const dropped = OPTIONAL_FIELDS.filter(
    (name) => fields?.type.fields.find((f) => f.key === FIELD_KEYS[name])?.readonly !== false,
  );
  const form = { ...kept, ...Object.fromEntries(dropped.map((name) => [name, ''])) };

  // Only when the drawer is opened (not when the form changes): what is emptied stays empty.
  useEffect(() => {
    const filled = open ? prefill(form, initial) : null;
    if (filled) patch(filled);
  }, [open]);

  const zone = free.timeZone ?? meetings.timeZoneOfMember;
  useEffect(() => {
    if (free.timeZone) presses.zone.current = free.timeZone;
  }, [free.timeZone]);
  const today = dayInZone(new Date().toISOString(), zone);
  const [chosenMonth, setMonth] = useState<string | null>(() =>
    form.day ? monthOf(form.day) : null,
  );
  // A day kept from a month that is over leads to this month.
  const month = chosenMonth && chosenMonth > monthOf(today) ? chosenMonth : monthOf(today);
  const ready = free.status === 'success';
  // The spans up to the end of the month shown; again after they were read anew, which can happen
  // between two renders, so `ready` alone does not tell. A read that failed changes no slots and is
  // not repeated by itself. `showMonth` is new at every render and is no reason to run.
  useEffect(() => {
    if (open && ready) free.showMonth(`${month}-01`);
  }, [open, month, ready, free.slots]);

  const days = freeDays(free.slots, zone);
  const times = slotsOfDay(free.slots, zone, form.day);
  const chosen = times.find((slot) => slot.id === form.slotId);
  /** The day is read: without a time in `times` it has none. */
  const isRead = free.ended || (form.day !== null && form.day <= (free.spanEnd ?? ''));

  // ---------- next free time ----------

  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<MeetingSlot | null>(null);
  /** What was chosen by it, for who does not see the month change. */
  const [foundText, setFoundText] = useState('');
  const nextFree = async () => {
    setLooking(true);
    setFoundText('');
    try {
      setFound(await free.findNext());
    } finally {
      setLooking(false);
    }
  };
  // Taken up when the zone of its day is there.
  useEffect(() => {
    if (!found || !free.timeZone) return;
    if (busy.current.has(formKey)) return setFound(null);
    const day = dayInZone(found.startsAt, free.timeZone);
    setMonth(monthOf(day));
    choose(day, found.id);
    setFoundText(
      `${dayText(found.startsAt, free.timeZone)}, ${timeInZone(found.startsAt, free.timeZone, lang)}`,
    );
    setFound(null);
  }, [found, free.timeZone]);

  // ---------- what is chosen and typed ----------

  /** A refusal goes when what it was about is changed. */
  const forget = (...names: (keyof BookingErrors)[]) =>
    setOutcome((now) => {
      if (!names.some((name) => now.errors[name] !== undefined)) return now;
      const errors = { ...now.errors };
      for (const name of names) delete errors[name];
      return { ...now, errors };
    });
  // Nothing changes while a booking is under way: it is sent as it was, and then the form is emptied.
  function choose(day: string, slotId: string | null) {
    if (busy.current.has(formKey)) return;
    patch({ day, slotId });
    // "This day is full" is not true of another one.
    if (slotId || day !== form.day) forget('time');
  }
  const type = (changed: BookingTextPatch) => {
    if (busy.current.has(formKey)) return;
    patch(changed);
    forget(...(Object.keys(changed) as (keyof BookingTextPatch)[]));
  };

  // ---------- booking ----------

  const current = bookingInput(form);
  const repeat =
    outcome.unknown && current && sameInput(current, outcome.unknown) ? outcome.unknown : null;

  const refuse = (next: Outcome) => {
    toFocus.current = true;
    setOutcome(next);
  };
  useEffect(() => {
    if (!toFocus.current) return;
    toFocus.current = false;
    root.current
      ?.querySelector<HTMLElement>('[data-invalid="true"], [aria-invalid="true"]')
      ?.focus();
  }, [outcome]);

  function dayText(iso: string, inZone: string): string {
    return new Intl.DateTimeFormat(lang, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${dayInZone(iso, inZone)}T00:00:00Z`));
  }
  const said = (row: Row) => {
    const startsAt = String(row.values[fields?.field('starts_at') ?? ''] ?? '');
    // The one read since, when this press began before the times were there.
    const of = presses.zone.current ?? zone;
    if (!dayInZone(startsAt, of)) return;
    toast.success(
      t('book.booked', { day: dayText(startsAt, of), time: timeInZone(startsAt, of, lang) }),
    );
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // Also not while the drawer slides away after a booking: the form is empty by then.
    if (!open || busy.current.has(formKey)) return;
    let input = repeat;
    if (!input) {
      const errors = missingIn(form, chosen);
      if (Object.keys(errors).length > 0) return refuse({ ...outcome, errors, refusal: undefined });
      input = current as MeetingInput;
    }
    // That an earlier press got no answer stays true whatever becomes of another booking: a time
    // that is taken may be taken by it.
    const unknown = repeat ? undefined : outcome.unknown;
    setOutcome({ errors: {}, unknown: outcome.unknown });
    busy.current.add(formKey);
    setSending(true);
    const answer = await meetings.book(input).finally(() => {
      busy.current.delete(formKey);
      setSending(false);
    });
    const isShown = shown.current === formKey;
    if (answer.result === 'booked') {
      setOutcome(NOTHING);
      clear();
      said(answer.row);
      // The drawer may show another lead by now.
      if (isShown) onOpenChange(false);
      onBooked?.(answer.row);
      return;
    }
    // Nobody sees the drawer: it is said on the page.
    if (!isShown) {
      toast.error(t(answer.result === 'unknown' ? 'book.unknown' : 'book.notBooked'));
    }
    if (answer.result === 'unknown') {
      setOutcome({ errors: {}, unknown: input });
    } else if (isNotSetUp(answer.error.refusal)) {
      setOutcome({ errors: {}, notSetUp: isShown, unknown });
    } else if (TIME_REFUSALS.has(answer.error.refusal)) {
      patch({ slotId: null });
      refuse({ errors: { time: answer.error.refusal }, unknown });
    } else {
      const { errors, rest } = errorsOf(answer.error.issues, (key) =>
        fields?.field(key as (typeof FIELD_KEYS)[keyof typeof FIELD_KEYS]),
      );
      refuse({ errors, unknown, ...(rest ? { refusal: answer.error } : {}) });
    }
  };

  // ---------- what is drawn ----------

  const note = free.timeZone
    ? t('book.businessZone', { zone: zoneName(free.timeZone, lang) })
    : free.error
      ? ''
      : undefined;

  if (outcome.notSetUp || isNotSetUp(free.error?.refusal)) {
    return (
      <>
        <Header note={t('notSetUp.title')} />
        <div className="overflow-y-auto p-6">
          <NotSetUp ns="meetings" mayCustomize={meetings.mayCustomize} />
        </div>
      </>
    );
  }

  const alert = (children: ReactNode) => (
    <Alert variant="destructive" className="mx-6 my-3 w-auto">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );

  const hint = !form.day
    ? t('book.chooseTime')
    : isRead
      ? t('book.noTimes')
      : free.error
        ? null
        : t('loading');
  const refusedTime = outcome.errors.time;

  return (
    <>
      <Header note={note} />
      <form ref={root} noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
          <DayChoice
            month={month}
            today={today}
            selected={form.day}
            free={days}
            onMonthChange={setMonth}
            onSelect={(day) => choose(day, day === form.day ? form.slotId : null)}
            looking={looking}
            onNextFree={() => void nextFree()}
          />
          <p role="status" className="sr-only">
            {foundText}
          </p>
          {free.loading ? (
            <p role="status" className="text-muted-foreground text-sm">
              {t('loading')}
            </p>
          ) : null}
          {free.ended && free.slots.length === 0 ? (
            <p role="status" className="text-sm">
              {t('book.none')}
            </p>
          ) : null}
          {free.error ? (
            <Alert variant="destructive">
              <AlertDescription>
                {free.error.code === 'FORBIDDEN' ? (
                  <p>{t('error.FORBIDDEN')}</p>
                ) : (
                  <>
                    <p>{t('book.loadFailed')}</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="max-sm:h-11"
                      onClick={() => void free.reread()}
                    >
                      {t('tryAgain')}
                    </Button>
                  </>
                )}
              </AlertDescription>
            </Alert>
          ) : null}
          <TimeChoice
            slots={times}
            day={form.day}
            zone={zone}
            memberZone={meetings.timeZoneOfMember}
            selected={form.slotId}
            onSelect={(slotId) => choose(form.day as string, slotId)}
            hint={hint}
            error={
              // The time kept with the form may be read only after the press.
              refusedTime === undefined || (refusedTime === 'required' && chosen)
                ? null
                : refusedTime === 'required'
                  ? t('book.chooseTime')
                  : t(meetingRefusalKey(refusedTime))
            }
          />
          <BookingFields
            form={form}
            dropped={dropped}
            locked={sending}
            errors={outcome.errors}
            onChange={type}
          />
        </div>
        {outcome.refusal ? alert(t(meetingRefusalKey(outcome.refusal))) : null}
        {outcome.unknown
          ? alert(
              <>
                <p>{t('book.unknown')}</p>
                {repeat ? null : <p>{t('book.changedAfterUnknown')}</p>}
              </>,
            )
          : null}
        <div className="flex justify-end gap-2 border-t px-6 py-4">
          <SheetClose asChild>
            <Button type="button" variant="outline" className="max-sm:h-11">
              {t('book.close')}
            </Button>
          </SheetClose>
          <Button
            type="submit"
            aria-busy={sending}
            aria-disabled={sending}
            className="aria-disabled:opacity-50 max-sm:h-11"
          >
            {repeat ? t('book.repeat') : t('book.submit')}
          </Button>
        </div>
      </form>
    </>
  );
}
