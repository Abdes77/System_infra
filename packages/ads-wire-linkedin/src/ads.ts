// Q41.1019: an ad is a creative that brings its own post, in the name of the customer's page. The
// post is never shown as a post of the page. What LinkedIn cannot do as asked is a `TypeError`.
import { onlyFeed } from './create.ts';
import { createdId, parsing } from './errors.ts';
import { bareId, identityUrn, urn } from './ids.ts';
import { fitName } from './names.ts';
import { restRequest } from './request.ts';
import { value } from './restli.ts';
import type { CreateAdInput, WireOperations } from './wire.ts';

const MAX_LANDING_PAGE = 500;

function first(texts: readonly string[], what: string): string {
  const text = texts[0];
  if (typeof text !== 'string' || text.trim() === '') throw new TypeError(`An ad needs ${what}`);
  return text;
}

/** LinkedIn reads these signs as mentions, hashtags and templates; after a backslash they are text. */
const escaped = (text: string) => text.replace(/[\\|{}@[\]()<>#*_~]/g, '\\$&');

function theImage({ images, videos }: CreateAdInput): string {
  if (videos.length > 0) throw new TypeError('An ad with a video cannot be created');
  if (images[0] === undefined) throw new TypeError('An ad needs an image');
  return urn('image', images[0].platformId);
}

/** An address of the customer's website, as it came. `what` names it in the exception. */
export function webAddress(address: string, what: string): string {
  // `URL` repairs white space, backslashes and a third slash, and what is sent is the text.
  if (!/^https?:\/\/(?!\/)[^\s\p{Cc}\\]+$/iu.test(address) || !URL.canParse(address)) {
    throw new TypeError(`${what} is not an http or https address`);
  }
  return address;
}

/** The address as it came: its marker is how a visit is traced back to the ad. */
function landingPage(address: string): string {
  webAddress(address, 'The landing page');
  if (address.length > MAX_LANDING_PAGE) {
    throw new TypeError(`The landing page is over ${MAX_LANDING_PAGE} characters`);
  }
  return address;
}

function labelOf(action: CreateAdInput['callToAction']): string {
  switch (action) {
    case 'learn_more':
    case 'contact_us':
    case 'book_now':
    case 'call_now':
      return 'LEARN_MORE';
    case 'get_quote':
      return 'VIEW_QUOTE';
    case 'shop_now':
      return 'SHOP_NOW';
    case 'sign_up':
      return 'SIGN_UP';
    default:
      throw new TypeError('The call to action is not known');
  }
}

function statusWord(status: CreateAdInput['status']): 'ACTIVE' | 'PAUSED' {
  switch (status) {
    case 'active':
      return 'ACTIVE';
    case 'paused':
      return 'PAUSED';
    default:
      throw new TypeError('An ad is created active or paused');
  }
}

export const createAd: WireOperations['createAd'] = {
  effect: 'change',
  build: (ctx, input) => {
    onlyFeed(input.campaignKind);
    const label = labelOf(input.callToAction);
    const post = {
      adContext: { dscAdAccount: urn('sponsoredAccount', ctx.accountId), dscStatus: 'ACTIVE' },
      author: identityUrn(ctx),
      commentary: escaped(first(input.primaryTexts, 'a primary text')),
      visibility: 'PUBLIC',
      // Any other word would show the ad as a post on the customer's page.
      distribution: { feedDistribution: 'NONE', thirdPartyDistributionChannels: [] },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
      contentCallToActionLabel: label,
      contentLandingPage: landingPage(input.finalUrl),
      content: { media: { title: first(input.headlines, 'a headline'), id: theImage(input) } },
    };
    const form = input.leadFormId;
    return restRequest({
      method: 'POST',
      path: ['adAccounts', value(bareId('sponsoredAccount', ctx.accountId)), 'creatives'],
      query: [['action', value('createInline')]],
      body: {
        creative: {
          inlineContent: { post },
          campaign: urn('sponsoredCampaign', input.adGroupId),
          ...(form === null
            ? {}
            : { leadgenCallToAction: { destination: urn('adForm', form), label } }),
          intendedStatus: statusWord(input.status),
          name: fitName(input.name, input.marker),
        },
      },
    });
  },
  parse: parsing([201], (_ctx, _input, response) => createdId(response, 'sponsoredCreative')),
};
