// A booking: what can be booked, and a button that asks the server for free times. The same part draws
// the page that answers a person without script: the times, the booking there is, its end. Where nothing
// is booked, as the server says, it names the other ways to reach the company.
import type { ReactNode } from 'react';
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { textField } from '../../fields.ts';
import { definePart, type PartRenderInput } from '../../part.ts';
import { CatalogText, shownText, T } from '../../render/kit.tsx';
import type { SiteTextKey } from '../../text.ts';
import { Back, DoorFields, Head, Hidden, Notice, Ways } from '../sending.tsx';
import {
  BOOKING_ANSWER,
  BOOKING_FIELDS,
  BOOKING_OPEN,
  type BookingAnswer,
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

/** What the pages that answer say, those with nothing but a sentence. */
const SAID = {
  none: 'booking.none',
  closed: 'booking.closed',
  call_us: 'booking.callUs',
  cancelled: 'booking.cancelled',
  nothing: 'booking.nothing',
} as const satisfies Partial<Record<BookingAnswer['state'], SiteTextKey>>;

function Answer({ input, answer }: { input: Input; answer: BookingAnswer }): ReactNode {
  const { state, slots = [], booking, timeZone } = answer;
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
