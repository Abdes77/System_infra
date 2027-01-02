// A booking: what can be booked, and a button that asks the server for free times. The same part draws
// the page that answers a person without script: the times, the booking there is, its end. Where nothing
// is booked, as the server says, it names the other ways to reach the company. What a person typed to
// book a time stands there once more with what is wrong, or with other times.
import type { ReactNode } from 'react';
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { textField } from '../../fields.ts';
import { definePart, type PartRenderInput } from '../../part.ts';
import { cleanText } from '../../render/clean.ts';
import { CatalogText, shownText, T } from '../../render/kit.tsx';
import type { SiteTextKey } from '../../text.ts';
import { ERROR_WORDS, FORM_HIDDEN, FORM_LIMITS } from '../form/texts.ts';
import { Back, DoorFields, Head, Hidden, Notice, Ways } from '../sending.tsx';
import {
  BOOKING_ANSWER,
  BOOKING_FIELDS,
  BOOKING_NOTE_MAX,
  BOOKING_OPEN,
  type BookingAnswer,
  type BookingTyped,
  bookingAnswerSchema,
  bookingOpenSchema,
} from './answer.ts';
import { css } from './style.ts';

export type BookingContent = {
  title: Text;
  intro: Text | null;
  /** What is booked: the title the booking gets. */
  meeting: Text;
  button: Text;
};

type Input = PartRenderInput<BookingContent>;

/** Null when there is none or it does not fit: then the page has the ordinary part. */
function answerOf(data: Input['data']): BookingAnswer | null {
  const read = bookingAnswerSchema.safeParse(data[BOOKING_ANSWER]);
  return read.success ? read.data : null;
}

/**
 * Whether bookings are taken. The server says its mode on every page it makes and a loader the rest: a
 * page of the server that lacks it, for the loader failed, does not guess. Where a document is drawn
 * without a server (the examples, a measurement) there is neither.
 */
function takesBookings(data: Input['data']): boolean {
  const open = bookingOpenSchema.safeParse(data[BOOKING_OPEN]);
  return open.success ? open.data.open : data['site.mode'] === undefined;
}

const Meeting = ({ input }: { input: Input }): ReactNode =>
  shownText(input, input.content.meeting) && (
    <p className="meeting">
      <T input={input} text={input.content.meeting} />
    </p>
  );

/** A time in the business's time zone; as it came where the zone is none this runtime knows. */
function Time(props: { input: Input; at: string; timeZone: string | undefined }): ReactNode {
  const { input, at, timeZone = 'UTC' } = props;
  let shown = at;
  try {
    shown = new Intl.DateTimeFormat(input.language, {
      dateStyle: 'full',
      timeStyle: 'short',
      timeZone,
    }).format(Date.parse(at));
  } catch {
    // The time stays as the server wrote it.
  }
  return <time dateTime={at}>{shown}</time>;
}

const Zone = ({ input, name }: { input: Input; name: string | undefined }): ReactNode =>
  name !== undefined && (
    <p>
      <CatalogText
        input={input}
        name="booking.zone"
        values={{ zone: <bdi dir="ltr">{name}</bdi> }}
      />
    </p>
  );

/** A button and what the door needs; it asks for times, or ends the booking `cancels`. */
function Send(props: {
  input: Input;
  answer?: BookingAnswer;
  cancels?: string | undefined;
  idle?: boolean;
}): ReactNode {
  const { input, answer, cancels, idle = false } = props;
  const { base, content, sectionId } = input;
  const ends = cancels !== undefined || answer?.ask === 'cancel';
  return (
    <form method="post" action={idle ? undefined : base.own(ends ? 'book/cancel' : 'book/times')}>
      <DoorFields
        input={input}
        trap={`b-${sectionId}-more`}
        place={answer?.place}
        ticket={answer?.ticket}
      >
        <Hidden name={BOOKING_FIELDS.booking} value={cancels} />
      </DoorFields>
      <button className="action" type="submit" disabled={idle}>
        {!ends && shownText(input, content.button) ? (
          <T input={input} text={content.button} />
        ) : (
          <CatalogText input={input} name={ends ? 'booking.cancel' : 'booking.show'} />
        )}
      </button>
    </form>
  );
}

type Typed = Exclude<BookingTyped, 'slot'>;
const TYPED: Readonly<Record<Typed, { words: SiteTextKey; max: number }>> = {
  name: { words: 'form.name', max: FORM_LIMITS.name },
  email: { words: 'contact.email', max: FORM_LIMITS.email },
  phone: { words: 'contact.phone', max: FORM_LIMITS.phone },
  note: { words: 'booking.note', max: BOOKING_NOTE_MAX },
};
const LOOKS = {
  name: { type: 'text', autoComplete: 'name', required: true },
  email: { type: 'email', dir: 'ltr', autoComplete: 'email' },
  phone: { type: 'tel', dir: 'ltr', autoComplete: 'tel' },
} as const;

/** The id of a time, as the schedule writes it. */
const SLOT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/;

/** What is wrong with a field of the booking, beside it; nothing where nothing is. */
function Wrong(props: {
  input: Input;
  answer: BookingAnswer;
  field: BookingTyped;
  id: string;
}): ReactNode {
  const { input, answer, field, id } = props;
  const code = answer.errors?.find((error) => error.field === field)?.code;
  if (code === undefined) return null;
  return (
    <p className="wrong" id={id}>
      {field === 'slot' ? (
        <CatalogText input={input} name="booking.choose" />
      ) : (
        <CatalogText input={input} name={ERROR_WORDS[code]} values={{ max: TYPED[field].max }} />
      )}
    </p>
  );
}

/** What was typed to book a time, to be sent once more: for the time that was chosen, or a new one. */
function Book({ input, answer }: { input: Input; answer: BookingAnswer }): ReactNode {
  const { sectionId } = input;
  const { values = {}, slots, timeZone } = answer;
  const idOf = (field: string): string => `b-${sectionId}-${field}`;
  const wrong = (field: BookingTyped): boolean =>
    answer.errors?.some((error) => error.field === field) === true;
  const field = (name: Typed): ReactNode => {
    const id = idOf(name);
    const value = cleanText(values[name]);
    const common = {
      id,
      name,
      defaultValue: value === '' ? undefined : value,
      ...(wrong(name) ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : {}),
    };
    const label = <CatalogText input={input} name={TYPED[name].words} />;
    return (
      <div>
        <label htmlFor={id}>
          {name === 'note' ? (
            <CatalogText input={input} name="form.optional" values={{ label }} />
          ) : (
            label
          )}
        </label>
        {name === 'note' ? (
          <textarea {...common} rows={4} />
        ) : (
          <input {...common} {...LOOKS[name]} />
        )}
        <Wrong input={input} answer={answer} field={name} id={`${id}-error`} />
      </div>
    );
  };
  return (
    <form method="post" action={input.base.own('book')}>
      <DoorFields input={input} trap={idOf('more')} place={answer.place} ticket={answer.ticket}>
        <Hidden name={FORM_HIDDEN.from} value={answer.from} />
        {slots === undefined && <Hidden name={BOOKING_FIELDS.slot} value={values.slot} />}
      </DoorFields>
      <div className="fields">
        {slots === undefined ? (
          // Anything else is nothing a page of ours offered, and is not shown.
          values.slot !== undefined &&
          SLOT.test(values.slot) &&
          timeZone !== undefined && (
            <p>
              <Time input={input} at={values.slot} timeZone={timeZone} />
            </p>
          )
        ) : (
          <fieldset>
            <legend>
              <CatalogText input={input} name="booking.choose" />
            </legend>
            <ul className="times">
              {slots.map(({ id, startsAt }) => (
                <li key={id}>
                  <label>
                    <input type="radio" name={BOOKING_FIELDS.slot} value={id} required />{' '}
                    <Time input={input} at={startsAt} timeZone={timeZone} />
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        <Wrong input={input} answer={answer} field="slot" id={idOf('slot-error')} />
        {field('name')}
        <fieldset>
          <legend>
            <CatalogText input={input} name="form.either" />
          </legend>
          {field('email')}
          {field('phone')}
        </fieldset>
        {field('note')}
        <button className="action" type="submit">
          <CatalogText input={input} name="booking.book" />
        </button>
      </div>
    </form>
  );
}

/** What the pages that answer say, those with nothing but a sentence. */
const SAID = {
  none: 'booking.none',
  closed: 'booking.closed',
  call_us: 'booking.callUs',
  // With nothing else to choose from.
  taken: 'booking.takenNone',
  cancelled: 'booking.cancelled',
  nothing: 'booking.nothing',
} as const satisfies Partial<Record<BookingAnswer['state'], SiteTextKey>>;

function Answer({ input, answer }: { input: Input; answer: BookingAnswer }): ReactNode {
  const { state, slots = [], booking, timeZone } = answer;
  if (state === 'errors' || (state === 'confirm' && answer.ask === 'book')) {
    return (
      <>
        <Notice input={input} name={state === 'errors' ? 'form.errors' : 'form.confirm'} />
        <Zone input={input} name={timeZone} />
        <Book input={input} answer={answer} />
        <Back input={input} />
      </>
    );
  }
  if (state === 'taken' && slots.length > 0) {
    return (
      <>
        <Notice input={input} name="booking.taken" />
        <Zone input={input} name={timeZone} />
        <Book input={input} answer={answer} />
        <Back input={input} />
      </>
    );
  }
  if (state === 'again') {
    return (
      <>
        <Notice input={input} name="booking.anew" />
        <Send input={input} answer={answer} />
        <Back input={input} />
      </>
    );
  }
  if (state === 'confirm') {
    const ends = answer.ask === 'cancel';
    return (
      <>
        <Notice input={input} name={ends ? 'booking.cancelAgain' : 'booking.again'} />
        <Send input={input} answer={answer} cancels={ends ? answer.bookingId : undefined} />
        <Back input={input} />
      </>
    );
  }
  if (state === 'times') {
    return (
      <>
        <Zone input={input} name={timeZone} />
        <ul className="times">
          {slots.map(({ id, startsAt }) => (
            <li key={id}>
              <Time input={input} at={startsAt} timeZone={timeZone} />
            </li>
          ))}
        </ul>
        <Back input={input} />
      </>
    );
  }
  if (state === 'booked') {
    return (
      <>
        <Notice input={input} name="booking.have" />
        {booking?.startsAt && (
          <>
            <p>
              <Time input={input} at={booking.startsAt} timeZone={timeZone} />
            </p>
            <Zone input={input} name={timeZone} />
          </>
        )}
        {booking && <Send input={input} answer={answer} cancels={booking.bookingId} />}
        <Back input={input} />
      </>
    );
  }
  return (
    <>
      <Notice input={input} name={SAID[state]} />
      {state !== 'cancelled' && state !== 'nothing' && <Ways input={input} />}
      <Back input={input} />
    </>
  );
}

export const booking = definePart<BookingContent>({
  key: 'booking',
  feature: 'sites.booking',
  entitlement: null,
  variants: ['simple'],
  schema: z.strictObject({
    title: textField(120),
    intro: textField(300).nullable(),
    meeting: textField(200),
    button: textField(60),
  }),
  // Not `BOOKING_ANSWER`: no loader gives it.
  data: [BOOKING_OPEN, 'profile.current'],
  script: null,
  css,
  render(input) {
    const { base, data } = input;
    const answer = answerOf(data);
    const idle = base.preview || base.version === null;
    return (
      <>
        <Head input={input} />
        <Meeting input={input} />
        {answer !== null ? (
          <Answer input={input} answer={answer} />
        ) : takesBookings(data) ? (
          <>
            {idle && <Notice input={input} name="form.preview" />}
            <Send input={input} idle={idle} />
          </>
        ) : (
          <>
            <Notice input={input} name="booking.closed" />
            <Ways input={input} />
          </>
        )}
      </>
    );
  },
});
