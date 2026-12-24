// The booking drawer (TUI17, QU17.18): the day, then the time, then what is typed. One press books
// one meeting. What is typed is kept in the data layer while the drawer is closed, and a refused or
// unanswered press is kept here, so closing and opening changes nothing.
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
  type Dispatch,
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

/** The state of one press, which outlives the closed drawer. */
interface Press {
  outcome: Outcome;
  setOutcome: Dispatch<SetStateAction<Outcome>>;
  sending: boolean;
  setSending(sending: boolean): void;
  busy: RefObject<boolean>;
  /** The press that was refused: the focus goes to the first refused part. */
  toFocus: RefObject<boolean>;
}

export function BookingDrawer(props: BookingDrawerProps) {
  return <Drawer key={props.formKey} {...props} />;
}

function Drawer(props: BookingDrawerProps) {
  const { open, onOpenChange } = props;
  const { t } = useTranslation('meetings');
  const [outcome, setOutcome] = useState<Outcome>(NOTHING);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const toFocus = useRef(false);
  const opener = useRef<Element | null>(null);
  const press = { outcome, setOutcome, sending, setSending, busy, toFocus };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        // Set up meanwhile is found by the next reading of the free times.
        if (!next) setOutcome((now) => (now.notSetUp ? NOTHING : now));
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
          <Booking {...props} press={press} />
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
  press,
}: BookingDrawerProps & { press: Press }) {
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
  const [form, patch, clear] = meetings.useForm(formKey);
  const { outcome, setOutcome, sending, setSending, busy, toFocus } = press;
  const root = useRef<HTMLFormElement>(null);

  // Only when the drawer is opened (not when the form changes): what is emptied stays empty.
  useEffect(() => {
    const filled = open ? prefill(form, initial) : null;
    if (filled) patch(filled);
  }, [open]);

  const zone = free.timeZone ?? meetings.timeZoneOfMember;
  const today = dayInZone(new Date().toISOString(), zone);
  const [chosenMonth, setMonth] = useState<string | null>(() =>
    form.day ? monthOf(form.day) : null,
  );
  // A day kept from a month that is over leads to this month.
  const month = chosenMonth && chosenMonth > monthOf(today) ? chosenMonth : monthOf(today);
  const ready = free.status === 'success';
  // The spans up to the end of the month shown; again after they were dropped. `showMonth` is new
  // at every render and is no reason to run.
  useEffect(() => {
    if (open && ready) free.showMonth(`${month}-01`);
  }, [open, month, ready]);

  const days = freeDays(free.slots, zone);
  const times = slotsOfDay(free.slots, zone, form.day);
  const chosen = times.find((slot) => slot.id === form.slotId);

  // ---------- next free time ----------

  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<MeetingSlot | null>(null);
  const nextFree = async () => {
    setLooking(true);
    try {
      setFound(await free.findNext());
    } finally {
      setLooking(false);
    }
  };
  // Taken up when the zone of its day is there.
  useEffect(() => {
    if (!found || !free.timeZone) return;
    const day = dayInZone(found.startsAt, free.timeZone);
    setMonth(monthOf(day));
    choose(day, found.id);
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
  function choose(day: string, slotId: string | null) {
    patch({ day, slotId });
    if (slotId) forget('time');
  }
  const type = (changed: BookingTextPatch) => {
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

  const said = (row: Row) => {
    const startsAt = String(row.values[fields?.field('starts_at') ?? ''] ?? '');
    const day = new Intl.DateTimeFormat(lang, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${dayInZone(startsAt, zone)}T00:00:00Z`));
    toast.success(t('book.booked', { day, time: timeInZone(startsAt, zone, lang) }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current) return;
    let input = repeat;
    if (!input) {
      const errors = missingIn(form, chosen);
      // That an earlier press got no answer is still true.
      if (Object.keys(errors).length > 0) return refuse({ ...outcome, errors, refusal: undefined });
      input = current as MeetingInput;
      setOutcome(NOTHING);
    }
    busy.current = true;
    setSending(true);
    try {
      const answer = await meetings.book(input);
      if (answer.result === 'unknown') {
        setOutcome({ errors: {}, unknown: input });
      } else if (answer.result === 'booked') {
        setOutcome(NOTHING);
        clear();
        said(answer.row);
        onOpenChange(false);
        onBooked?.(answer.row);
      } else if (isNotSetUp(answer.error.refusal)) {
        setOutcome({ errors: {}, notSetUp: true });
      } else if (TIME_REFUSALS.has(answer.error.refusal)) {
        patch({ slotId: null });
        refuse({ errors: { time: answer.error.refusal } });
      } else {
        const { errors, rest } = errorsOf(answer.error.issues, (key) =>
          fields?.field(key as (typeof FIELD_KEYS)[keyof typeof FIELD_KEYS]),
        );
        refuse(rest ? { errors, refusal: answer.error } : { errors });
      }
    } finally {
      busy.current = false;
      setSending(false);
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
    <Alert variant="destructive" className="mx-6 mt-4 w-auto">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );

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
                <p>{t('book.loadFailed')}</p>
                <Button type="button" variant="outline" onClick={() => void free.reread()}>
                  {t('tryAgain')}
                </Button>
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
            hint={!form.day ? t('book.chooseTime') : ready ? t('book.noTimes') : t('loading')}
            error={
              outcome.errors.time === undefined
                ? null
                : outcome.errors.time === 'required'
                  ? t('book.chooseTime')
                  : t(meetingRefusalKey(outcome.errors.time))
            }
          />
          <BookingFields form={form} errors={outcome.errors} onChange={type} />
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
