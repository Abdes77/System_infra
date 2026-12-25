// Q41.1586 and Q41.1597: ties a LinkedIn campaign to a conversion rule, so that the results sent for
// the rule count for the campaign.
import { parsing } from './errors.ts';
import { urn } from './ids.ts';
import { restRequest } from './request.ts';
import { record, value } from './restli.ts';
import type { WireOperation } from './wire.ts';

export const tieConversion: WireOperation<
  { adGroupId: string; conversionId: string },
  { id: string }
> = {
  effect: 'change',
  build: (_, { adGroupId, conversionId }) => {
    const campaign = urn('sponsoredCampaign', adGroupId);
    const conversion = urn('llaPartnerConversion', conversionId);
    // The key in the path and the body name the same two.
    const key = record([
      ['campaign', value(campaign)],
      ['conversion', value(conversion)],
    ]);
    return restRequest({
      method: 'PUT',
      path: ['campaignConversions', key],
      body: { campaign, conversion },
    });
  },
  parse: parsing([204], (_ctx, { adGroupId }) => ({
    ok: true,
    value: { id: adGroupId },
  })),
};
