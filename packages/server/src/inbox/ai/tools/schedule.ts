// The booking tools of an AI turn of the inbox (TSCH2S05b; autobuild/SPEC.md Q37.53, Q37.55; KPI
// TSCH2-KS3): `offer_times`, `book_meeting` and `cancel_meeting`. Each checks its input, calls
// `../../../schedule/booking-callers.ts` as the turn's lead and puts the answer into words for the
// model. Every booking rule is that module's; none is here.
//
// - The lead, the conversation and the tenant are the turn's. The one id an input has is a
//   `slot_id`, which the module books only when it was offered in this conversation.
// - They are given, and each runs, only while the lead's person is known to write (`leadIsTheirs` of
//   `../../lead-scope.ts`).
// - A draft turn gets `offer_times` only: nobody has approved the reply yet, so it changes nothing.
// - A booking made by a turn whose reply the guard then refuses is cancelled again, also when a merge
//   gave it to another lead meanwhile (`takeBack` of `../reply/meeting.ts`). What the tools did and
//   named is kept in `turn.meetings`, so the job does the same for a turn that is lost (TINB4S08e).
// - A customer with several meetings (two leads were merged) cancels none here: the tool cannot say
//   which one is meant, and a cancel is also the first half of a move. The model hands over.
// - A lead only a website chat knows (TINB4S08f) is booked for when their name and an email address or
//   phone number are known: from the start form, or as they wrote them, which `book_meeting` takes then.
//   When a person has to confirm the time (`schedule_visitor_limit`), the turn ends in a handover, so
//   staff hear of it whatever the model does (`RunMeetings.toConfirm`).
// - No answer has a booking's or a lead's id, and none names a time the module did not give.
//
// Ported from the owner's Customer-Support repository (https://github.com/Abdes77/customer-support,
// branch claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, owner's own code):
// the descriptions and inputs of `packages/ai/src/tools/definitions.ts`, the form of a result of
// `packages/ai/src/engine/tools.ts` and the result texts of `packages/ai/src/dry-run/dry-run.ts` and
// `packages/scheduling/src/server/bookings.ts`. Changes: AI SDK `tool()`s with zod inputs; the
// routing decision, the Calendly link and the settings gates are left out; a customer who wants
// another time cancels first (the source moves the meeting); the reason of a cancel is not for the
// team, as it is not kept.
import { zoneAbbreviation } from '@erp/scheduling';
import { type ToolSet, tool } from 'ai';
import { z } from 'zod';
import { readScheduleBinding } from '../../../schedule/binding.ts';
import {
  type BookingCaller,
  type BookingRefusal,
  bookOffered,
  type CallerBooking,
  cancelBookings,
  offerTimes,
  type Refused,
} from '../../../schedule/booking-callers.ts';
import { leadPeople } from '../../lead-scope.ts';
import { leadMergedAway } from '../../leads/merged.ts';
import { isNameless } from '../../leads/unconfirmed.ts';
import { inboxText } from '../../text.ts';
import { runMeetings, takeBack } from '../reply/meeting.ts';
import type { ProvidedTurn, TurnLeadRecord, TurnToolProvider } from './providers.ts';

const text = z.string().trim().min(1);

// `z.object` drops every other key: an id the model adds never reaches a call.
const OfferTimes = z.object({
  preference: z.string().trim().nullable().describe("The customer's stated preference, or null."),
  count: z.number().int().min(1).max(5).describe('How many times to get, from 1 to 5.'),
});
const BookMeeting = z.object({
  slot_id: text.max(100).describe('The id of the chosen slot, from offer_times.'),
});
const typed = (what: string) =>
  z.string().trim().nullish().describe(`${what}, as the customer wrote it; null when not given.`);
const BookForVisitor = BookMeeting.extend({
  name: typed("The customer's name"),
  email: typed("The customer's email address"),
  phone: typed("The customer's phone number"),
});
const CancelMeeting = z.object({
  reason: text.describe('Why the customer cancels, in a few words.'),
});

const OFFER_TIMES =
  'Get concrete meeting times from the business\'s calendar to offer to the customer. Use it when the customer wants a meeting or a visit. Pass the customer\'s preference in their own words when they stated one, for example "weekday mornings", otherwise null. Offer only times that the result returns. When the result is rejected or has no times, follow the instruction in the result instead of promising a time.';
const BOOK_MEETING =
  'Book the meeting time the customer chose. Call it only with a slot_id that an offer_times result returned in this conversation, and only after the customer clearly picked that time. When the customer already has a meeting and wants another time, cancel that meeting with cancel_meeting first, then offer new times and book the one they pick. The result says whether the booking succeeded: confirm a meeting to the customer only when it did, and follow the instruction in the result when it did not.';
const CANCEL_MEETING =
  "Cancel the customer's booked meeting, when they clearly ask to cancel it or want another time instead. The result says whether it was cancelled: tell the customer only what the result says, and follow its instruction when it was not.";

/** What the system prompt says in a turn with these tools; a change to it changes the version. */
const PROMPT_PART = `# Booking a meeting

In this conversation you also have booking tools, beside the three tools under "Your tools". Their results say "applied" when the call was done and "rejected" when it was not.

- Offer only times that offer_times returned, written as it returned them.
- Book only a time the customer clearly picked from those offered.
- The conversation keeps the words of your earlier messages, not the ids of the times in them. When the customer picks a time from an earlier message, first call offer_times with that day and time as the preference, written like "March 4 from 10:30 AM", and book the id of that same time. When the result does not have it, it is no longer free: book nothing, say so and offer the times you got.
- Tell the customer a meeting is booked or cancelled only after a result with "status: applied" says so.
- A customer has one meeting at a time: to change it, cancel it first, then offer new times.
- When book_meeting is not among your tools, your reply is a draft that a person on the team checks before it is sent: you may offer times and ask which suits, but never promise one.`;

/** The most of the customer's words the module reads. */
const PREFERENCE_MAX = 200;
/** The longest customer name the module takes; a channel can give a longer one. */
const NAME_MAX = 200;

const CONTACT_NEEDED =
  "To book, the customer's name and an email address or phone number are needed. Ask for what they have not given, and pass it to book_meeting with the time they pick.";
const TEAM_CONFIRMS =
  'You cannot book now: the team has to confirm the time. Ask which one suits them and say the team will confirm it. When they pick one, call book_meeting with it: that books nothing, but asks the team.';
const TEAM_FINDS_A_TIME = 'Tell the customer the team will get back to them to find a time.';
const NEW_TIMES =
  'Nothing was booked: do not confirm this time. Get new times with offer_times and offer those.';

/** The result as the model reads it (the source's `resultText`). */
function resultText(status: 'applied' | 'rejected', message: string, data?: unknown): string {
  return [
    `status: ${status}`,
    message,
    ...(data === undefined ? [] : [`data: ${JSON.stringify(data)}`]),
  ].join('\n');
}

/** What the model does on each refusal of the module. */
function refusalText({ code, booking, others = [] }: Refused, mode: ProvidedTurn['mode']): string {
  const texts: Record<BookingRefusal, string> = {
    schedule_unavailable: `Online booking is not available. ${TEAM_FINDS_A_TIME}`,
    schedule_no_times: `There is no free time to offer. ${TEAM_FINDS_A_TIME}`,
    schedule_slot_not_offered:
      'That time is not one of the times offered in this conversation, and nothing was booked. Get times with offer_times first and use one of their ids.',
    schedule_slot_taken: `Someone else just took that time. ${NEW_TIMES}`,
    schedule_slot_unavailable: `That time is no longer free. ${NEW_TIMES}`,
    schedule_day_full: `That day is full. ${NEW_TIMES}`,
    schedule_caller_booked:
      booking && others.length > 0
        ? `${severalText([booking, ...others])} No other meeting can be offered or booked while more than one is ahead. ${TEAM_CHANGES}`
        : bookedText(booking?.label ?? null, mode),
    schedule_several_bookings: `${severalText(booking ? [booking, ...others] : others)} It is not known here which one they mean, and nothing was cancelled. ${TEAM_CHANGES}`,
    schedule_contact_missing: `Nothing was booked. ${CONTACT_NEEDED}`,
    schedule_visitor_limit:
      'Nothing was booked. The team has to confirm this time and is asked to now. Tell the customer the team will get back to them to confirm it, and ask nothing further.',
    schedule_nothing_to_cancel:
      'The customer has no booked meeting to cancel, and nothing was cancelled. If they mean a meeting that was arranged another way, tell them the team will take care of it.',
  };
  return resultText('rejected', texts[code]);
}

/** With several meetings no tool changes one: a cancel or a move is a person's. */
const TEAM_CHANGES =
  'If they want to cancel or move a meeting, call handoff_to_human with which one they mean, and tell them the team will take care of it. Do not say that anything was cancelled or moved.';

/** The customer has several meetings; one whose time cannot be told is only mentioned. */
function severalText(bookings: readonly CallerBooking[]): string {
  const when = bookings.flatMap(({ label }) => (label === null ? [] : [label]));
  if (when.length === 0)
    return 'The customer already has several meetings: state no time for them.';
  const more =
    when.length < bookings.length ? ', and one more, whose time is not known here: state none' : '';
  return `The customer already has a meeting on ${when.join(' and one on ')}${more}.`;
}

/** The customer has a meeting already; `label` is null when its time cannot be told. */
function bookedText(label: string | null, mode: ProvidedTurn['mode']): string {
  if (label === null) {
    return 'The customer already has a meeting, or one that is just being withdrawn, so no other can be offered or booked now. Its time is not known here: state no time for it and do not offer to change it. Tell the customer the team will get back to them about it.';
  }
  return [
    `The customer already has a meeting on ${label}, and a customer has one meeting at a time.`,
    mode === 'auto'
      ? 'If they want another time instead, cancel it with cancel_meeting first, then get times with offer_times.'
      : 'If they want another time instead, tell them the team will arrange it.',
  ].join(' ');
}

const cutName = (name: string) =>
  name
    .slice(0, NAME_MAX)
    .replace(/\p{Surrogate}/gu, '')
    .trim();

/** What a visitor typed, as the module takes it: no control or broken characters, at most `max`. */
const cleaned = (value: string | null | undefined, max: number): string | null => {
  const text = (value ?? '').replace(/[\p{Cc}\p{Surrogate}]/gu, ' ').trim();
  return text === '' || text.length > max ? null : text;
};

/**
 * The booking tools of `turn`, which must have a bound schedule. `visitor`: nothing but a website chat
 * says who the lead is.
 */
function toolsOf(turn: ProvidedTurn, lead: TurnLeadRecord, visitor: boolean): ToolSet {
  const { db, features, conversationId, mode, now } = turn;
  const { made, cancelled, named, toConfirm } = turn.meetings ?? runMeetings();
  const known = {
    name: isNameless(lead.name) ? '' : cutName(lead.name ?? ''),
    email: lead.email,
    phone: lead.phone,
  };
  const caller: BookingCaller = {
    kind: 'inbox_lead',
    db,
    features,
    leadId: lead.id,
    conversationId,
    gone: (tx) => leadMergedAway(tx, lead.id),
    visitor,
  };

  // The SDK starts all calls of one step at once; here each waits for the one before it, because a
  // later one may depend on it (cancel, then get times).
  let before: Promise<unknown> = Promise.resolve();
  const inOrder = (signal: AbortSignal | undefined, call: () => Promise<string>) => {
    const answer = before.then(async () => {
      // A call that waited in a turn given up meanwhile does nothing.
      signal?.throwIfAborted();
      try {
        // Asked now, not only when the turn began.
        if (!(await lead.stillTheirs())) {
          return refusalText({ status: 'refused', code: 'schedule_unavailable' }, mode);
        }
        return await call();
      } catch (error) {
        turn.failures.push(error);
        // The model gets this message; the error itself fails the run.
        throw new Error('This did not work. Say nothing about a meeting.');
      }
    });
    before = answer.catch(() => {});
    return answer;
  };
  /** The refusal in words, with the live bookings it names kept as told to the model. */
  const refuse = (answer: Refused) => {
    for (const booking of [answer.booking, ...(answer.others ?? [])]) {
      if (booking) named.add(booking.bookingId);
    }
    return refusalText(answer, mode);
  };

  const offer: ToolSet = {
    offer_times: tool({
      description: OFFER_TIMES,
      inputSchema: OfferTimes,
      execute: ({ preference, count }, { abortSignal }) =>
        inOrder(abortSignal, async () => {
          const answer = await offerTimes(
            caller,
            { count, ...(preference ? { preference: preference.slice(0, PREFERENCE_MAX) } : {}) },
            now,
          );
          if (answer.status === 'refused') return refuse(answer);
          const { slots, timeZone, matchedPreference, teamConfirms } = answer;
          return resultText(
            'applied',
            [
              'Offer these times as written, and nothing else.',
              ...(matchedPreference
                ? []
                : ['None matched what the customer asked for; say so and offer these instead.']),
              ...(mode === 'auto'
                ? []
                : ['You cannot book: ask which time suits them and say the team will confirm it.']),
              ...(mode === 'auto' && teamConfirms ? [TEAM_CONFIRMS] : []),
              ...(mode === 'auto' && visitor && !(known.name && (known.email || known.phone))
                ? [CONTACT_NEEDED]
                : []),
            ].join(' '),
            {
              slots: slots.map(({ id, label, startsAt }) => ({
                id,
                label: `${label} ${zoneAbbreviation(new Date(startsAt), timeZone)}`,
              })),
            },
          );
        }),
    }),
  };
  if (mode !== 'auto') return offer;

  // The booking this turn made itself; a repeated one is an earlier turn's.
  turn.onReplyRefused.push(async () => {
    const [own] = made;
    if (own === undefined) return null;
    const answer = await takeBack({ db, features, conversationId, now }, own, lead.id);
    if (answer === 'unavailable') return null;
    made.delete(own);
    named.delete(own);
    // Not live any more: a member cancelled it.
    if (answer === 'gone') return null;
    const when = answer.label;
    return when === null
      ? inboxText('ai.handoff.meetingCancelled')
      : inboxText('ai.handoff.meetingCancelledAt', { when });
  });

  return {
    ...offer,
    book_meeting: tool({
      description: BOOK_MEETING,
      inputSchema: visitor ? BookForVisitor : BookMeeting,
      execute: ({ slot_id, ...typed }: z.infer<typeof BookForVisitor>, { abortSignal }) =>
        inOrder(abortSignal, async () => {
          const name = known.name || (visitor ? cutName(cleaned(typed.name, 1000) ?? '') : '');
          const email = known.email ?? (visitor ? cleaned(typed.email, 320) : null);
          const phone = known.phone ?? (visitor ? cleaned(typed.phone, 40) : null);
          const answer = await bookOffered(
            caller,
            {
              slotId: slot_id,
              customer: {
                name: name || (visitor ? '' : inboxText('lead.unknown')),
                ...(email ? { email } : {}),
                ...(phone ? { phone } : {}),
              },
              title: inboxText('ai.booking.title'),
            },
            now,
          );
          if (answer.status === 'refused') {
            if (answer.code === 'schedule_visitor_limit') toConfirm.add(slot_id);
            return refuse(answer);
          }
          const { repeated, booking } = answer;
          if (!repeated) made.add(booking.bookingId);
          named.add(booking.bookingId);
          const done = repeated ? 'Already booked' : 'Booked';
          return booking.label === null
            ? resultText('applied', `${done}. Its time is not known here: state no time.`)
            : resultText('applied', `${done}: ${booking.label}.`);
        }),
    }),
    cancel_meeting: tool({
      description: CANCEL_MEETING,
      inputSchema: CancelMeeting,
      execute: (_input, { abortSignal }) =>
        inOrder(abortSignal, async () => {
          const answer = await cancelBookings(caller, {}, now);
          if (answer.status === 'refused') return refuse(answer);
          for (const { bookingId } of answer.bookings) {
            named.delete(bookingId);
            if (!made.delete(bookingId)) cancelled.add(bookingId);
          }
          const when = answer.bookings.flatMap(({ label }) => (label === null ? [] : [label]));
          return resultText(
            'applied',
            when.length === 0
              ? "Cancelled: the customer's meeting is off. Its time is not known here: state no time."
              : `Cancelled: the meeting on ${when.join(' and on ')} is off.`,
          );
        }),
    }),
  };
}

/**
 * Tools only for a tenant with both features on and a bound schedule, and for a lead that is this
 * person's: a booking is the lead's, so whoever has the tools hears of it and can cancel it.
 */
export const scheduleTools: TurnToolProvider = {
  name: 'schedule',
  promptPart: { name: 'schedule', text: PROMPT_PART },
  async tools(turn) {
    const on = ['schedule.core', 'inbox.ai.reply'].every((key) => turn.features.includes(key));
    if (!on || turn.lead === null) return null;
    if ((await readScheduleBinding(turn.db)).bindings === null) return null;
    const { identities, proven } = await leadPeople(turn.db, turn.lead.id);
    return toolsOf(turn, turn.lead, identities > 0 && !proven);
  },
};
