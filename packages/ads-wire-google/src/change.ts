// Changes of what exists (Q41.616): status, budget, end day and bid. Each names in `updateMask` only
// what it changes, and counts as done only when the answer names the object that was changed.
import { bidOf, checkBid } from './create/bid.ts';
import { checkDaily, dailyMicros, dailyRefusal } from './create/campaign.ts';
import { accepted } from './create/criteria.ts';
import { failureIn } from './create/links.ts';
import { readAdId, readCampaignId, readGroupId, readKeywordId, resource } from './ids.ts';
import { operation } from './operation.ts';
import { type JsonObject, listAt, member, Unreadable } from './read.ts';
import { type Refusal, refusal } from './refuse.ts';
import { mutate } from './request.ts';
import { dayEnd } from './time.ts';
import type { WireContext, WireOperation, WireOperations, WireStatus } from './wire.ts';

type InputOf<K extends keyof WireOperations> =
  NonNullable<WireOperations[K]> extends WireOperation<infer I, infer _O> ? I : never;

/** The kinds of object, with the collection each stands in. */
const COLLECTIONS = {
  campaign: 'campaigns',
  campaignBudget: 'campaignBudgets',
  adGroup: 'adGroups',
  adGroupAd: 'adGroupAds',
  adGroupCriterion: 'adGroupCriteria',
  assetGroup: 'assetGroups',
} as const;

interface Changed {
  type: keyof typeof COLLECTIONS;
  /** Google's number, or `<number>~<number>`. */
  id: string;
}

const nameOf = (ctx: WireContext, { type, id }: Changed): string =>
  resource(ctx, COLLECTIONS[type], id);

/** The change of one object, or its removal when `update` is null. */
interface Change {
  object: Changed;
  update: { fields: JsonObject; mask: string } | null;
}

/** A change whose mask is the names of the fields it sends. */
const changeOf = (object: Changed, fields: JsonObject): Change => ({
  object,
  update: { fields, mask: Object.keys(fields).join(',') },
});

function sentOf(ctx: WireContext, { object, update }: Change): JsonObject {
  const resourceName = nameOf(ctx, object);
  return {
    [`${object.type}Operation`]:
      update === null
        ? { remove: resourceName }
        : { update: { resourceName, ...update.fields }, updateMask: update.mask },
  };
}

interface ChangeParts<I> {
  /** The id of the input, which the answer gives back. */
  idOf(input: I): string;
  /** Without it `changes` does all the checks. */
  check?(ctx: WireContext, input: I): void;
  refuse?(ctx: WireContext, input: I): Refusal | null;
  /** In one request, all or nothing. */
  changes(ctx: WireContext, input: I): Change[];
}

function changing<I>(parts: ChangeParts<I>): WireOperation<I, { id: string }> {
  const { idOf, refuse, changes } = parts;
  const check =
    parts.check ??
    ((ctx: WireContext, input: I): void => {
      changes(ctx, input);
    });
  const operationsOf = (ctx: WireContext, input: I): JsonObject[] =>
    changes(ctx, input).map((change) => sentOf(ctx, change));
  return operation({
    effect: 'change',
    check,
    ...(refuse === undefined ? {} : { refuse }),
    build: (ctx, input) => mutate(ctx, operationsOf(ctx, input)),
    read(ctx, input, json) {
      const error = failureIn(ctx, operationsOf(ctx, input), json);
      if (error !== null) return { ok: false, error };
      const responses = listAt(json, 'mutateOperationResponses');
      changes(ctx, input).forEach(({ object }, i) => {
        const result = member(responses[i], `${object.type}Result`);
        if (member(result, 'resourceName') !== nameOf(ctx, object)) {
          throw new Unreadable('resourceName is not the changed object');
        }
      });
      return { ok: true, value: { id: idOf(input) } };
    },
  });
}

// ---------- status ----------

/** The ad of an asset group is the asset group itself. `parentId` is not read. */
function objectOf({ kind, id }: InputOf<'setStatus'>): Changed {
  switch (kind) {
    case 'campaign':
      return { type: 'campaign', id: readCampaignId(id).campaign };
    case 'ad_group': {
      const group = readGroupId(id);
      return { type: group.kind === 'ad_group' ? 'adGroup' : 'assetGroup', id: group.id };
    }
    case 'ad': {
      const ad = readAdId(id);
      return ad.kind === 'ad' ? { type: 'adGroupAd', id } : { type: 'assetGroup', id: ad.id };
    }
    case 'keyword':
      readKeywordId(id);
      return { type: 'adGroupCriterion', id };
    default:
      throw new TypeError('kind is not known');
  }
}

function statusChange(object: Changed, status: WireStatus): Change {
  switch (status) {
    case 'active':
      return changeOf(object, { status: 'ENABLED' });
    case 'paused':
      return changeOf(object, { status: 'PAUSED' });
    case 'removed':
      return { object, update: null };
    default:
      throw new TypeError('status is not known');
  }
}

export const setStatus: WireOperations['setStatus'] = changing({
  idOf: ({ id }) => id,
  changes: (_ctx, input) => [statusChange(objectOf(input), input.status)],
});

// ---------- budget ----------

/**
 * The amount of the budget in the campaign's id, and the campaign tied to that budget again: a
 * person may have given it another one. A budget that several campaigns share changes for all.
 */
export const setBudget: WireOperations['setBudget'] = changing({
  idOf: ({ id }) => id,
  check(ctx, { kind, id, dailyMinor }) {
    if (kind !== 'campaign') throw new TypeError('kind is not campaign: it alone has a budget');
    if (readCampaignId(id).budget === '0') throw new TypeError('the campaign id names no budget');
    checkDaily(ctx, dailyMinor);
  },
  refuse: (ctx, { dailyMinor }) => dailyRefusal(ctx, dailyMinor),
  changes(ctx, { id, dailyMinor }) {
    const { campaign, budget } = readCampaignId(id);
    const object: Changed = { type: 'campaignBudget', id: budget };
    return [
      changeOf(object, { amountMicros: dailyMicros(ctx, dailyMinor) }),
      changeOf({ type: 'campaign', id: campaign }, { campaignBudget: nameOf(ctx, object) }),
    ];
  },
});

// ---------- end day ----------

/** Google keeps the end on the campaign, so `adGroupIds` is not read. */
export const setEndDay: WireOperations['setEndDay'] = changing({
  idOf: ({ campaignId }) => campaignId,
  changes: (_ctx, { campaignId, endDay }) => [
    changeOf(
      { type: 'campaign', id: readCampaignId(campaignId).campaign },
      { endDateTime: dayEnd(endDay) },
    ),
  ],
});

// ---------- bid ----------

/** Without an amount the strategy is an empty object; only the mask then names its field (C3). */
const withoutEmpty = (fields: JsonObject): JsonObject =>
  Object.fromEntries(
    Object.entries(fields).filter(([, value]) => Object.keys(value as JsonObject).length > 0),
  );

/** No amount clears an old target or an old most for one click. */
export const setBid: WireOperations['setBid'] = changing({
  idOf: ({ id }) => id,
  check(_ctx, { kind, id, bid }) {
    if (kind === 'campaign') readCampaignId(id);
    else if (kind === 'ad_group') readGroupId(id);
    else throw new TypeError('kind is not known');
    checkBid(bid);
  },
  refuse(ctx, { kind, id, bid }) {
    if (kind === 'ad_group') {
      return refusal(
        'not_supported',
        'kind',
        'The bid stands on the campaign, not on the ad group.',
      );
    }
    const { letter } = readCampaignId(id);
    if (letter === 'O') {
      return refusal('not_supported', 'id', 'The bid of this kind of campaign is not changed.');
    }
    const made = bidOf(letter, bid, ctx);
    return 'code' in made ? made : null;
  },
  changes(ctx, { id, bid }) {
    const { campaign, letter } = readCampaignId(id);
    const { fields, mask } = accepted(bidOf(letter, bid, ctx));
    return [
      {
        object: { type: 'campaign', id: campaign },
        update: { fields: withoutEmpty(fields), mask: mask.join(',') },
      },
    ];
  },
});
