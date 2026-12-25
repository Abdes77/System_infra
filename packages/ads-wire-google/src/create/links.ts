// The links of a lead form and of a phone number (Q41.614), and what an answer says about each
// operation of a request that has them. Such a request is sent with `partialFailure`: status 200
// alone then does not say that anything was made.
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { byPlace, decidingOf, failuresOf, unknownError } from '../errors.ts';
import { digits, lastId, resource } from '../ids.ts';
import {
  isObject,
  type JsonObject,
  listAt,
  member,
  objectAt,
  textAt,
  Unreadable,
} from '../read.ts';
import { type Refusal, refusal } from '../refuse.ts';
import type { CreateAdInput, WireContext, WireError } from '../wire.ts';

/** The call asset does not exist yet; its link names it by this number. */
const NEW_CALL_ASSET = '-1';

/** `id` is Google's number of the campaign or ad group. */
interface LinkOwner {
  kind: 'campaign' | 'ad_group';
  id: string;
}

// ---------- sending ----------

/** Demand Gen takes neither of the two (C1); null when none is asked for. */
export function demandGenLinkRefusal({
  leadFormId,
  phone,
}: Pick<CreateAdInput, 'leadFormId' | 'phone'>): Refusal | null {
  if (leadFormId !== null) {
    return refusal(
      'lead_form_not_supported',
      'leadFormId',
      'A lead form cannot be linked to a Demand Gen campaign.',
    );
  }
  if (phone === null) return null;
  return refusal(
    'phone_not_supported',
    'phone',
    'A phone number cannot be linked to a Demand Gen campaign.',
  );
}

/** Google links a lead form to a campaign only, never to an ad group. */
export function leadFormLink(ctx: WireContext, campaign: string, leadFormId: string): JsonObject {
  return {
    campaignAssetOperation: {
      create: {
        campaign: resource(ctx, 'campaigns', digits(campaign, 'campaign')),
        asset: resource(ctx, 'assets', digits(leadFormId, 'leadFormId')),
        fieldType: 'LEAD_FORM',
      },
    },
  };
}

/** A number in E.164 as Google wants it: the country, and the national number beside it. */
export function callAsset(phone: string): { countryCode: string; phoneNumber: string } {
  const read = typeof phone === 'string' ? parsePhoneNumberFromString(phone) : undefined;
  // Without a country Google would read the number as one of another country.
  if (read?.country === undefined || read.number !== phone || !read.isPossible()) {
    throw new TypeError('phone is not a full number of a known country');
  }
  return { countryCode: read.country, phoneNumber: read.nationalNumber };
}

/** The phone number as a new asset, and its link. The two stand in this order. */
export function callLinks(ctx: WireContext, owner: LinkOwner, phone: string): JsonObject[] {
  const asset = resource(ctx, 'assets', NEW_CALL_ASSET);
  const link = { asset, fieldType: 'CALL' };
  const id = digits(owner.id, 'owner');
  return [
    { assetOperation: { create: { resourceName: asset, callAsset: callAsset(phone) } } },
    owner.kind === 'campaign'
      ? {
          campaignAssetOperation: {
            create: { campaign: resource(ctx, 'campaigns', id), ...link },
          },
        }
      : { adGroupAssetOperation: { create: { adGroup: resource(ctx, 'adGroups', id), ...link } } },
  ];
}

// ---------- reading ----------

const LINK_OPERATIONS = ['campaignAssetOperation', 'adGroupAssetOperation'];

/** The link was there before (OP1). It counts only on the operation that makes a link. */
export function isLinkThere(error: WireError): boolean {
  return error.code === 'mutateError.RESOURCE_ALREADY_EXISTS';
}

/**
 * The same for a link that was sent alone, without `partialFailure`: `error` is that of the whole
 * answer. It is false when anything else was wrong, or the status leaves open what happened.
 */
export function isOnlyLinkThere(error: WireError, json: JsonObject | null): boolean {
  // It is one of the errors read below, so when it is another one they need not be read.
  if (error.outcome !== 'not_applied' || !isLinkThere(error)) return false;
  const failures = failuresOf(member(json, 'error'));
  return failures.length > 0 && failures.every((failure) => isLinkThere(failure.error));
}

/** Whether the answer to an operation names nothing at all; anything else may stand for an object. */
const isNothing = (response: unknown): boolean =>
  response === undefined ||
  response === null ||
  (isObject(response) &&
    Object.values(response).every((result) => isObject(result) && !member(result, 'resourceName')));

/**
 * The error of the first operation that was not carried out, or null when each one was or its link
 * was there already. `operations` are those that were sent. The outcome is `not_applied` only when
 * every operation certainly failed.
 */
export function failureOf(operations: readonly JsonObject[], json: JsonObject): WireError | null {
  const responses = listAt(json, 'mutateOperationResponses');
  const failures = failuresOf(json.partialFailureError);
  const placed = byPlace(failures);
  const parts = operations.map((operation, i) => {
    const [name = ''] = Object.keys(operation);
    const result = member(responses[i], name.replace(/Operation$/, 'Result'));
    const made = member(result, 'resourceName');
    const errors = placed.get(i) ?? [];
    const isLink = LINK_OPERATIONS.includes(name);
    return {
      isMade: typeof made === 'string' && made !== '',
      isEmpty: isNothing(responses[i]),
      errors,
      // What is wrong with it: that a link is there already is not.
      faults: errors.filter((error) => !(isLink && isLinkThere(error))),
    };
  });
  // An error that names no operation of ours may be about any of them, so it is never passed over.
  const isUnplaced = ({ index }: (typeof failures)[number]): boolean =>
    index === null || index >= operations.length;
  // As `decidingOf`, without a second list: there can be hundreds of thousands of them.
  const unplaced =
    failures.find((failure) => isUnplaced(failure) && failure.error.class !== 'invalid') ??
    failures.find(isUnplaced);

  const first = parts.find(
    ({ isMade, errors, faults }) => faults.length > 0 || (errors.length === 0 && !isMade),
  );
  // Something named beyond what was sent: then no place in the list can be trusted.
  const hasMore = !responses.slice(operations.length).every(isNothing);
  if (first === undefined && unplaced === undefined && !hasMore) return null;
  const error =
    decidingOf(first?.faults ?? []) ??
    unplaced?.error ??
    unknownError(
      hasMore
        ? 'The answer of Google names more than was sent.'
        : 'The answer of Google has neither a result nor an error for an operation.',
    );
  const nothingMade =
    !hasMore &&
    parts.every(
      ({ isEmpty, errors }) =>
        isEmpty && errors.length > 0 && errors.every(({ outcome }) => outcome === 'not_applied'),
    );
  return { ...error, outcome: nothingMade ? 'not_applied' : 'unknown' };
}

/** As `failureOf`; besides, all that was made must be of this account, or the answer is not read. */
export function failureIn(
  ctx: WireContext,
  operations: readonly JsonObject[],
  json: JsonObject,
): WireError | null {
  const error = failureOf(operations, json);
  if (error !== null) return error;
  const own = `customers/${digits(ctx.accountId, 'accountId')}/`;
  for (const response of listAt(json, 'mutateOperationResponses')) {
    for (const result of isObject(response) ? Object.values(response) : []) {
      const name = member(result, 'resourceName');
      if (name && !String(name).startsWith(own)) {
        throw new Unreadable('resourceName does not name an object of this account');
      }
    }
  }
  return null;
}

/**
 * Throws unless each of these results names a criterion of the new campaign or ad group. One of
 * another would leave open whether the limits of this one were made.
 */
export function checkBelow(
  ctx: WireContext,
  responses: readonly JsonObject[],
  result: string,
  collection: string,
  parent: string,
): void {
  for (const response of responses) {
    if (!madeIn(ctx, objectAt(response, result), collection).startsWith(`${parent}~`)) {
      throw new Unreadable(`${result} does not name a limit of the new object`);
    }
  }
}

/** The last part of the name of a made object, which must be one of this account. */
export function madeIn(ctx: WireContext, made: JsonObject, collection: string): string {
  const name = textAt(made, 'resourceName');
  const id = lastId(name);
  if (id.startsWith('-') || name !== resource(ctx, collection, id)) {
    throw new Unreadable('resourceName does not name an object of this account');
  }
  return id;
}
