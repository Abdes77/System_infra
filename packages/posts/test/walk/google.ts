// Google Business Profile: one request with the picture's address and a button; the place stands in every
// address. Accounts come in steps: the accounts of the person, then the places of each.

import { NO_ACCOUNT_FACTS } from '../../src/limits.ts';
import type { FoundAccount, LookAnswer, LookPost, PostWire, WireResponse } from '../../src/wire.ts';
import {
  accountIn,
  at,
  get,
  plainError,
  read,
  type Sample,
  send,
  unclear,
  value,
  word,
} from './frame.ts';

const POSTS = 'https://mybusiness.googleapis.com/v4';
const errorOf = (r: WireResponse) =>
  plainError(r, (body) => word(at(body, 'error', 'status')) && 'not_taken');
/** `2027-02-01` as the parts it wants. */
const dayOf = (text: string | undefined) => {
  const [year, month, day] = (text ?? '').split('-').map(Number);
  return { year, month, day };
};
const TOPICS: Readonly<Record<string, string>> = { offer: 'OFFER', event: 'EVENT' };
const BUTTONS: Readonly<Record<string, string>> = {
  learn_more: 'LEARN_MORE',
  book: 'BOOK',
  call: 'CALL',
};
const STATES: Readonly<Record<string, LookPost['state']>> = {
  LIVE: 'public',
  PROCESSING: 'working',
  REJECTED: 'refused',
};
/** `accounts/1/locations/2`: the account and the place. */
const placeOf = (t: { account: { externalId: string; parentExternalId: string | null } }) =>
  `${t.account.parentExternalId}/${t.account.externalId}`;

function postIn(x: unknown): LookPost | null {
  const externalId = word(at(x, 'name'));
  const said = word(at(x, 'state'));
  if (externalId === null || said === null || !Object.hasOwn(STATES, said)) return null;
  return {
    externalId,
    state: STATES[said] as LookPost['state'],
    url: word(at(x, 'searchUrl')),
    text: word(at(x, 'summary')),
    link: word(at(x, 'callToAction', 'url')) ?? word(at(x, 'offer', 'redeemOnlineUrl')),
    at: word(at(x, 'createTime')),
    ours: null,
  };
}

/** Where the search of accounts stands: accounts whose places are still to be asked for, and a page. */
interface Step {
  open: string[];
  token: string | null;
}
const stepOf = (page: string | null): Step | null => (page === null ? null : JSON.parse(page));
const after = (step: Step): string | null => (step.open.length === 0 ? null : JSON.stringify(step));

export const google: Sample & Pick<PostWire, 'accounts' | 'readAccounts'> = {
  network: 'google_business',
  hosts: [
    'mybusiness.googleapis.com',
    'mybusinessaccountmanagement.googleapis.com',
    'mybusinessbusinessinformation.googleapis.com',
  ],
  uploadHosts: [],
  errorOf,
  accountOf: (r) => accountIn(r, /^\/v4\/accounts\/[0-9]+\/(locations\/[0-9]+)\/localPosts/),
  accounts(page) {
    const step = stepOf(page);
    if (step === null) return get('https://mybusinessaccountmanagement.googleapis.com/v1/accounts');
    const more = step.token === null ? '' : `&pageToken=${encodeURIComponent(step.token)}`;
    return get(
      `https://mybusinessbusinessinformation.googleapis.com/v1/${step.open[0]}/locations?readMask=name,title,storefrontAddress,metadata${more}`,
    );
  },
  readAccounts(r, page) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const body = read(r);
    const step = stepOf(page);
    if (typeof body !== 'object' || body === null) return unclear;
    if (step === null) {
      const list = at(body, 'accounts');
      if (!Array.isArray(list)) return unclear;
      const open = list.flatMap((one) => word(at(one, 'name')) ?? []);
      return value({ items: [], next: after({ open, token: null }) });
    }
    // An account without places answers `{}`.
    const list = at(body, 'locations') ?? [];
    if (!Array.isArray(list)) return unclear;
    const items = list.flatMap((one): FoundAccount[] => {
      const externalId = word(at(one, 'name'));
      if (externalId === null) return [];
      return [
        {
          network: 'google_business',
          externalId,
          parentExternalId: step.open[0] ?? null,
          name: word(at(one, 'title')) ?? externalId,
          detail: word(at(one, 'storefrontAddress', 'addressLines', 0)),
          blocked: at(one, 'metadata', 'hasVoiceOfMerchant') === true ? null : 'not_verified',
          facts: NO_ACCOUNT_FACTS,
        },
      ];
    });
    const token = word(at(body, 'nextPageToken'));
    return value({
      items,
      next: after(token === null ? { open: step.open.slice(1), token } : { ...step, token }),
    });
  },
  prepare: () => null,
  readPrepare: () => unclear,
  publish(t) {
    const button = BUTTONS[t.options.button ?? 'learn_more'] ?? 'LEARN_MORE';
    const topicType = TOPICS[t.options.topic ?? ''] ?? 'STANDARD';
    const { heading, from, to, code, terms, redeem_at } = t.options;
    const event = {
      title: heading,
      schedule: { startDate: dayOf(from), endDate: dayOf(to) },
    };
    const offer = { couponCode: code, termsConditions: terms, redeemOnlineUrl: redeem_at };
    // To call, the button takes the place's own number and no address; an offer shows no button at all.
    // The check refuses such a post: here nothing is left out in silence.
    const isCall = button === 'CALL';
    const isLinked = t.link !== null;
    const isOffer = topicType === 'OFFER' && (isLinked || t.options.button !== undefined);
    if (isOffer || (isCall ? isLinked : t.options.button !== undefined && !isLinked)) {
      throw new TypeError('the link and the button do not go together');
    }
    return send(`${POSTS}/${placeOf(t)}/localPosts`, {
      languageCode: t.language,
      summary: t.text,
      topicType,
      ...(topicType === 'STANDARD' ? {} : { event }),
      ...(topicType === 'OFFER' ? { offer } : {}),
      ...(isCall ? { callToAction: { actionType: button } } : {}),
      ...(isCall || t.link === null
        ? {}
        : { callToAction: { actionType: button, url: t.link.url } }),
      media: t.media.map((m) => ({ mediaFormat: 'PHOTO', sourceUrl: m.url })),
    });
  },
  readPublish(r) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const post = postIn(read(r));
    if (post === null) return unclear;
    // Refused after it was taken is found by the look, like everything that is not public yet.
    return value(
      post.state === 'public'
        ? { state: 'published', externalId: post.externalId, url: post.url }
        : { state: 'accepted', externalId: post.externalId },
    );
  },
  look: (t, _done, step) =>
    t.externalId === null
      ? get(
          `${POSTS}/${placeOf(t)}/localPosts?pageSize=20${step === null ? '' : `&pageToken=${encodeURIComponent(step)}`}`,
        )
      : get(`${POSTS}/${t.externalId}`),
  readLook(r, t) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const body = read(r);
    if (t.externalId !== null) {
      const post = postIn(body);
      if (post === null) return unclear;
      const answers: Record<LookPost['state'], LookAnswer> = {
        public: { state: 'published', externalId: post.externalId, url: post.url },
        working: { state: 'not_yet' },
        refused: { state: 'refused', code: 'not_processed' },
      };
      return value(answers[post.state]);
    }
    const list = at(body, 'localPosts');
    if (!Array.isArray(list)) return unclear;
    const posts = list.map(postIn);
    if (posts.includes(null)) return unclear;
    return value({
      state: 'candidates',
      posts: posts as LookPost[],
      next: word(at(body, 'nextPageToken')),
    });
  },
};
