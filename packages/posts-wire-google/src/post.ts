// A plan as the one request that publishes at Google, and the reading of its answer
// (docs/research/posting-google.md, the four `post.*`). Google knows no draft and no request id: one
// call makes the post. What the person chose is sent or refused with a TypeError of fixed words, never
// quietly changed; `prepare` throws the same, so that a post is refused while nothing has left.
import type {
  PostWire,
  PublishAnswer,
  SendPlan,
  WireAccount,
  WireAnswer,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { POSTS_HOST } from './constants.ts';
import { errorOf, failed } from './errors.ts';
import { readJson } from './json.ts';
import { accountName, at, placeName, postName, textOf, webAddress } from './read.ts';
import { post } from './request.ts';
import { dayOf, isOver } from './time.ts';

/** A signed address of a picture is long. */
const MAX_PICTURE_ADDRESS = 8_000;

const TOPICS: Readonly<Record<string, string>> = {
  standard: 'STANDARD',
  offer: 'OFFER',
  event: 'EVENT',
};
const BUTTONS: Readonly<Record<string, string>> = {
  learn_more: 'LEARN_MORE',
  book: 'BOOK',
  call: 'CALL',
};
/** The options of the rules, each with the topics that have it. */
const OPTIONS: Readonly<Record<string, readonly string[]>> = {
  topic: ['standard', 'offer', 'event'],
  button: ['standard', 'event'],
  heading: ['offer', 'event'],
  from: ['offer', 'event'],
  to: ['offer', 'event'],
  code: ['offer'],
  terms: ['offer'],
  redeem_at: ['offer'],
};

const refuse = (words: string): never => {
  throw new TypeError(words);
};

/** An answer of the person; null: none. */
function optionOf(options: SendPlan['options'], key: string): string | null {
  if (!Object.hasOwn(options, key)) return null;
  const answer: unknown = options[key];
  return typeof answer === 'string' && answer.trim() !== '' ? answer : refuse('an option is blank');
}

function topicOf(options: SendPlan['options']): string {
  const topic = optionOf(options, 'topic') ?? 'standard';
  if (!Object.hasOwn(TOPICS, topic)) refuse('the topic is unknown');
  for (const key of Object.keys(options)) {
    if (!Object.hasOwn(OPTIONS, key)) refuse('an option is unknown');
    if (!OPTIONS[key]?.includes(topic)) refuse('an option does not belong to this topic');
  }
  return topic;
}

/** An address of the plan, or a TypeError: a member is never left out because its value is bad. */
const addressOf = (value: unknown, most?: number): string =>
  webAddress(value, most) ?? refuse('an address of the post cannot be sent');

/** The title and the days of an offer or an event: whole days, for the rules know no hours. */
function eventOf({ options, now }: SendPlan) {
  const title = optionOf(options, 'heading');
  const from = optionOf(options, 'from');
  const to = optionOf(options, 'to');
  if (title === null || from === null || to === null) {
    return refuse('an offer or an event needs a heading and two days');
  }
  const [startDate, endDate] = [dayOf(from), dayOf(to)];
  // Google reads the year 0 as a date without a year, which is another thing.
  if (startDate.year === 0 || endDate.year === 0) refuse('a day needs a year');
  if (to < from) refuse('the last day is before the first one');
  if (isOver(to, now)) refuse('the offer or the event is over');
  return {
    title,
    schedule: {
      startDate,
      startTime: { hours: 0, minutes: 0, seconds: 0, nanos: 0 },
      endDate,
      endTime: { hours: 23, minutes: 59, seconds: 59, nanos: 0 },
    },
  };
}

/** The members of an offer that have a value; null: none. */
function offerOf({ options }: SendPlan) {
  const code = optionOf(options, 'code');
  const terms = optionOf(options, 'terms');
  const redeem = optionOf(options, 'redeem_at');
  const offer = {
    ...(code !== null && { couponCode: code }),
    ...(terms !== null && { termsConditions: terms }),
    // The only place where Google keeps an offer's address; sent sign for sign.
    ...(redeem !== null && { redeemOnlineUrl: addressOf(redeem) }),
  };
  return Object.keys(offer).length === 0 ? null : offer;
}

/** The button under a post that is no offer; null: none. */
function actionOf({ options, link }: SendPlan) {
  const button = optionOf(options, 'button');
  if (button !== null && !Object.hasOwn(BUTTONS, button)) refuse('the button is unknown');
  if (button === 'call') {
    // Google takes the number of the profile.
    if (link !== null) refuse('the button to call has no place for a link');
    return { actionType: BUTTONS.call };
  }
  if (link === null) {
    return button === null ? null : refuse('the button needs a link');
  }
  return { actionType: BUTTONS[button ?? 'learn_more'], url: addressOf(link.url) };
}

/** The one picture; null: none. */
function mediaOf({ media }: SendPlan) {
  if (media.length === 0) return null;
  if (media.length > 1) refuse('a post takes one picture');
  // A hole or an `undefined` is a picture that was lost on the way, not a post without one.
  const one = media[0];
  if (typeof one !== 'object' || one === null) return refuse('a picture of the post is missing');
  if (one.kind !== 'picture') refuse('a post takes no video');
  return [{ mediaFormat: 'PHOTO', sourceUrl: addressOf(one.url, MAX_PICTURE_ADDRESS) }];
}

function bodyOf(t: SendPlan): object {
  // Words or a language that were lost on the way would make a post without them, or with `null`.
  if (typeof t.text !== 'string' || typeof t.language !== 'string') {
    refuse('the words or the language of the post are missing');
  }
  const topic = topicOf(t.options);
  // Google ignores the button of an offer (`topicOf` refuses one), and the link in it would vanish.
  if (topic === 'offer' && t.link !== null) {
    refuse('an offer takes no link, its address is an answer of its own');
  }
  const event = topic === 'standard' ? null : eventOf(t);
  const offer = topic === 'offer' ? offerOf(t) : null;
  const action = topic === 'offer' ? null : actionOf(t);
  const media = mediaOf(t);
  return {
    ...(t.language !== '' && { languageCode: t.language }),
    ...(t.text !== '' && { summary: t.text }),
    topicType: TOPICS[topic],
    ...(event !== null && { event }),
    ...(offer !== null && { offer }),
    ...(action !== null && { callToAction: action }),
    ...(media !== null && { media }),
  };
}

/** `/v4/accounts/<Id>/locations/<Id>`, from the channel's own two ids. */
export function placePath(account: WireAccount): string {
  const parent = accountName(account.parentExternalId);
  const place = placeName(account.externalId);
  if (parent === null || place === null)
    throw new TypeError('not a place of Google with its account');
  return `/v4/${parent}/${place}`;
}

/**
 * The post of this place that `x` holds, or null. `id` is Google's `name` as it came, `post` its last id.
 * The account in the name may differ, for a place can move; the place may not.
 */
export function postOf(
  x: unknown,
  account: WireAccount,
): { id: string; post: string; state: string | null; url: string | null } | null {
  const id = at(x, 'name');
  const parts = postName(id);
  // With `at`: a reader never throws, also for a plan that lost its account.
  if (parts === null || parts.place !== at(account, 'externalId')) return null;
  return {
    id: id as string,
    post: parts.post,
    state: textOf(at(x, 'state')),
    url: webAddress(at(x, 'searchUrl')),
  };
}

/** What a state of Google says; null: one the wire does not know. */
export function standing(state: string | null): 'public' | 'working' | 'refused' | null {
  if (state === 'LIVE' || state === 'RECURRING') return 'public';
  if (state === 'PROCESSING' || state === 'SCHEDULED') return 'working';
  return state === 'REJECTED' ? 'refused' : null;
}

export function publish(t: SendPlan): WireRequest {
  return post(POSTS_HOST, `${placePath(t.account)}/localPosts`, bodyOf(t));
}

/** Google has nothing to prepare. The request of `publish` is made and thrown away, so that it throws here. */
export const prepare: PostWire['prepare'] = (t) => {
  publish(t);
  return null;
};

export const readPrepare: PostWire['readPrepare'] = () => failed('unclear', 'unknown');

export function readPublish(r: WireResponse, t: SendPlan): WireAnswer<PublishAnswer> {
  const error = errorOf(r);
  if (error !== null) {
    // A readable NOT_FOUND to a create: the place is not there and nothing was made. `not_found` would
    // make the caller begin anew.
    return error.class === 'not_found' ? failed('refused', 'place_gone') : { ok: false, error };
  }
  const made = postOf(readJson(r.body), at(t, 'account') as WireAccount);
  if (made === null) return failed('unclear', 'unreadable');
  // Any state but a public one: the post exists, and its id is kept for the look.
  const value: PublishAnswer =
    standing(made.state) === 'public'
      ? { state: 'published', externalId: made.id, url: made.url }
      : { state: 'accepted', externalId: made.id };
  return { ok: true, value };
}
