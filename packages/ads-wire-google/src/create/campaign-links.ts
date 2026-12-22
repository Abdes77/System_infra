// Links a lead form and a phone number to a Performance Max campaign (Q41.614), whose asset groups
// take neither. A link that is there already is success.
import { digits, readCampaignId } from '../ids.ts';
import { operation } from '../operation.ts';
import type { JsonObject } from '../read.ts';
import { type Refusal, refusal } from '../refuse.ts';
import { mutate } from '../request.ts';
import type { WireContext, WireOperation } from '../wire.ts';
import { callAsset, callLinks, failureOf, isOnlyLinkThere, leadFormLink } from './links.ts';

export interface LinkCampaignAssetsInput {
  campaignId: string;
  leadFormId: string | null;
  /** E.164. */
  phone: string | null;
}

function check(_ctx: WireContext, input: LinkCampaignAssetsInput): void {
  const { campaignId, leadFormId, phone } = input;
  const { letter } = readCampaignId(campaignId);
  // Demand Gen gets a refusal, because Google has no such link there. On search `createAd` links.
  if (letter !== 'P' && letter !== 'D') {
    throw new TypeError('campaignId is not a Performance Max campaign');
  }
  if (leadFormId === null && phone === null) {
    throw new TypeError('neither leadFormId nor phone is set');
  }
  if (leadFormId !== null) digits(leadFormId, 'leadFormId');
  if (phone !== null) callAsset(phone);
}

function refuse(_ctx: WireContext, input: LinkCampaignAssetsInput): Refusal | null {
  if (readCampaignId(input.campaignId).letter === 'P') return null;
  return input.leadFormId !== null
    ? refusal(
        'lead_form_not_supported',
        'leadFormId',
        'A lead form cannot be linked to a Demand Gen campaign.',
      )
    : refusal(
        'phone_not_supported',
        'phone',
        'A phone number cannot be linked to a Demand Gen campaign.',
      );
}

function operationsOf(ctx: WireContext, input: LinkCampaignAssetsInput): JsonObject[] {
  const { campaignId, leadFormId, phone } = input;
  const { campaign } = readCampaignId(campaignId);
  return [
    ...(leadFormId === null ? [] : [leadFormLink(ctx, campaign, leadFormId)]),
    ...(phone === null ? [] : callLinks(ctx, { kind: 'campaign', id: campaign }, phone)),
  ];
}

export const linkCampaignAssets: WireOperation<LinkCampaignAssetsInput, { ok: true }> = operation({
  effect: 'change',
  check,
  refuse,
  build(ctx, input) {
    const operations = operationsOf(ctx, input);
    // With more than one: a form that is linked already must not keep the number out.
    return mutate(ctx, operations, operations.length > 1 ? { partialFailure: true } : {});
  },
  read(ctx, input, json) {
    const error = failureOf(operationsOf(ctx, input), json);
    return error === null ? { ok: true, value: { ok: true } } : { ok: false, error };
  },
  onError(ctx, input, error, json) {
    // The form alone is sent without `partialFailure`, so "there already" is an ordinary error.
    const isAlone = operationsOf(ctx, input).length === 1;
    return isAlone && isOnlyLinkThere(error, json) ? { ok: true, value: { ok: true } } : null;
  },
});
