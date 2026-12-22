// Keywords of an ad group and excluded keywords of a campaign (Q41.617). Google carries out each
// one by itself (`partialFailure`), so every text of the input gets its own result or error.
import { isKeyword } from './create/criteria.ts';
import { madeIn } from './create/links.ts';
import { failuresOf, unknownError } from './errors.ts';
import { readCampaignId, readGroupId, resource } from './ids.ts';
import { operation } from './operation.ts';
import { type JsonObject, listAt, member, Unreadable } from './read.ts';
import { type Refusal, refusal, refusalError, refusalRequest } from './refuse.ts';
import { adsPost } from './request.ts';
import type {
  WireContext,
  WireError,
  WireOperation,
  WireOperations,
  WireResponse,
} from './wire.ts';

const MOST_KEYWORDS = 100;

const MATCH_TYPES = { exact: 'EXACT', phrase: 'PHRASE', broad: 'BROAD' } as const;

/** What became of one text: Google's id `<parent>~<criterion>`, or why there is none. */
type Outcome = { id: string; error: null } | { id: null; error: WireError };

const failed = (error: WireError): Outcome => ({ id: null, error });

const NO_ANSWER = unknownError(
  'The answer of Google has neither a result nor an error for a text.',
);

interface KeywordParts<I, E> {
  collection: 'adGroupCriteria' | 'campaignCriteria';
  /** The member of the input that holds the texts. */
  field: string;
  textsOf(input: I): readonly string[];
  /** Google's number of the ad group or campaign. */
  parentOf(input: I): string;
  check(input: I): void;
  refuse(input: I): Refusal | null;
  /** What is created for the text at place `i` of the input. */
  create(ctx: WireContext, input: I, i: number): JsonObject;
  entry(text: string, outcome: Outcome): E;
}

/** The places of the input that are sent, in its order. Google's numbers count these. */
const sentPlaces = (texts: readonly string[]): number[] =>
  texts.flatMap((text, i) => (isKeyword(text) ? [i] : []));

/** The id in a result, or null when it does not name a new object below the parent. */
function madeId(
  ctx: WireContext,
  result: unknown,
  collection: string,
  parent: string,
): string | null {
  try {
    const id = madeIn(ctx, result as JsonObject, collection);
    return id.startsWith(`${parent}~`) ? id : null;
  } catch {
    return null;
  }
}

/** What became of each sent operation, in the order sent. */
function outcomesOf(
  ctx: WireContext,
  json: JsonObject,
  { count, collection, parent }: { count: number; collection: string; parent: string },
): Outcome[] {
  const listed = listAt(json, 'results');
  // One result for each operation, or no place in the list can be trusted.
  const results = listed.length === count ? listed : [];
  const failures = failuresOf(json.partialFailureError);
  const outcomes = Array.from({ length: count }, (_, i): Outcome => {
    const errors = failures.filter(({ index }) => index === i).map(({ error }) => error);
    // Of several errors the first that is not only our wrong input, as in errors.ts.
    const error = errors.find((one) => one.class !== 'invalid') ?? errors[0];
    if (error !== undefined) {
      const isCertain =
        member(results[i], 'resourceName') === undefined &&
        errors.every(({ outcome }) => outcome === 'not_applied');
      return failed({ ...error, outcome: isCertain ? 'not_applied' : 'unknown' });
    }
    const id = madeId(ctx, results[i], collection, parent);
    return id === null ? failed(NO_ANSWER) : { id, error: null };
  });
  // An error without a place belongs to a text that has no result. When there is none, nobody knows
  // which text it is about, and it must not be passed over.
  const isUnplaced = failures.some(({ index }) => index === null || index >= count);
  if (isUnplaced && !outcomes.some(({ error }) => error === NO_ANSWER)) {
    throw new Unreadable('partialFailureError names no operation that was sent');
  }
  return outcomes;
}

const NOTHING: WireResponse = { status: 200, headers: {}, body: new TextEncoder().encode('{}') };

function adding<I, E>(parts: KeywordParts<I, E>): WireOperation<I, E[]> {
  const { collection, field, textsOf, parentOf, entry } = parts;
  const notValid = failed(
    refusalError(
      refusal('keyword_not_valid', field, 'A keyword has 1 to 80 characters and at most 10 words.'),
    ),
  );
  const isNothingSent = (input: I): boolean => {
    try {
      return sentPlaces(textsOf(input)).length === 0;
    } catch {
      return false;
    }
  };
  const made = operation<I, E[]>({
    effect: 'change',
    check(_ctx, input) {
      parts.check(input);
      const texts = textsOf(input);
      if (texts.length < 1 || texts.length > MOST_KEYWORDS) {
        throw new TypeError(`${field} does not have 1 to ${MOST_KEYWORDS} entries`);
      }
      if (!texts.every((text) => typeof text === 'string')) {
        throw new TypeError(`${field} holds something that is not a text`);
      }
    },
    refuse: (_ctx, input) => parts.refuse(input),
    build(ctx, input) {
      const places = sentPlaces(textsOf(input));
      if (places.length === 0) return refusalRequest(ctx);
      return adsPost(ctx, `/${collection}:mutate`, {
        operations: places.map((i) => ({ create: parts.create(ctx, input, i) })),
        partialFailure: true,
      });
    },
    read(ctx, input, json) {
      const texts = textsOf(input);
      const places = sentPlaces(texts);
      const parent = parentOf(input);
      const outcomes = outcomesOf(ctx, json, { count: places.length, collection, parent });
      const byPlace = new Map(places.map((place, i) => [place, outcomes[i]]));
      return { ok: true, value: texts.map((text, i) => entry(text, byPlace.get(i) ?? notValid)) };
    },
  });
  return {
    ...made,
    // The harmless read says nothing about the texts, so its answer is never looked at (Q41.606).
    parse: (ctx, input, response) =>
      made.parse(ctx, input, isNothingSent(input) ? NOTHING : response),
  };
}

export const createKeywords: NonNullable<WireOperations['createKeywords']> = adding({
  collection: 'adGroupCriteria',
  field: 'keywords',
  textsOf: ({ keywords }) => keywords.map(({ text }) => text),
  parentOf: ({ adGroupId }) => readGroupId(adGroupId).id,
  check({ campaignId, adGroupId, keywords }) {
    readCampaignId(campaignId);
    readGroupId(adGroupId);
    if (!keywords.every(({ match }) => Object.hasOwn(MATCH_TYPES, match))) {
      throw new TypeError('keywords holds a match that is not known');
    }
  },
  refuse: ({ adGroupId }) =>
    readGroupId(adGroupId).kind === 'asset_group'
      ? refusal('not_supported', 'adGroupId', 'An asset group has no keywords.')
      : null,
  create(ctx, { adGroupId, keywords }, i) {
    const { text, match } = keywords[i] as (typeof keywords)[number];
    return {
      adGroup: resource(ctx, 'adGroups', readGroupId(adGroupId).id),
      status: 'ENABLED',
      keyword: { text, matchType: MATCH_TYPES[match] },
    };
  },
  entry: (text, { id, error }) => ({ text, id, error }),
});

export const addNegativeKeywords: NonNullable<WireOperations['addNegativeKeywords']> = adding({
  collection: 'campaignCriteria',
  field: 'texts',
  textsOf: ({ texts }) => texts,
  parentOf: ({ campaignId }) => readCampaignId(campaignId).campaign,
  check({ campaignId }) {
    readCampaignId(campaignId);
  },
  // Google Ads Help: Demand Gen has excluded keywords on the account only (OP19).
  refuse: ({ campaignId }) =>
    readCampaignId(campaignId).letter === 'D'
      ? refusal(
          'keyword_not_supported',
          'texts',
          'Excluded keywords are not supported for this kind of campaign.',
        )
      : null,
  // No `status`: Google refuses one on an exclusion (C8).
  create: (ctx, { campaignId, texts }, i) => ({
    campaign: resource(ctx, 'campaigns', readCampaignId(campaignId).campaign),
    negative: true,
    keyword: { text: texts[i], matchType: 'PHRASE' },
  }),
  entry: (text, { error }) => ({ text, error }),
});
