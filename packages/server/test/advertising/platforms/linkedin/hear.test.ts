// Q41.1504, the part that hears: every request of the wire is heard as what was asked, and what
// LinkedIn refuses is refused. The check itself is tried with broken readers and broken lists.
import { readdirSync, readFileSync } from 'node:fs';
import { linkedinAds, type WireOperation, type WireRequest, wire } from '@erp/ads-wire-linkedin';
import { describe, expect, it } from 'vitest';
import { EXTRAS } from './cases.ts';
import {
  type BuildFixture,
  buildFixtures,
  checkSpeaker,
  type Lists,
  type Subject,
  spotsOf,
} from './fixture-check.ts';
import { hear, SAME_REQUEST } from './speaker/hear.ts';
import type { Heard, Speaker } from './speaker-types.ts';

const FIXTURES = new URL('../../../../../ads-wire-linkedin/test/fixtures/', import.meta.url);
const list = (name: string) =>
  JSON.parse(readFileSync(new URL(`./${name}.json`, import.meta.url), 'utf8'));
const lists: Lists = { unheard: list('unheard'), changed: list('changed'), alike: list('alike') };

type AnyOperation = WireOperation<unknown, unknown>;
const byName = new Map<string, AnyOperation>([
  ...Object.entries(wire.operations),
  ...Object.entries(wire.manager ?? {}).map(([name, x]): [string, AnyOperation] => [
    `manager.${name}`,
    x,
  ]),
  ...Object.entries(linkedinAds),
]);
const fixtures = buildFixtures(FIXTURES);
const at = { asPage: null };

/** The fixture's request with one thing spoiled in it. The body is the JSON, to be changed in place. */
interface Spoiled {
  method: string;
  url: string;
  headers: Record<string, string>;
  // biome-ignore lint/suspicious/noExplicitAny: a body of any form, changed member by member
  body: any;
}
function spoiled(name: string, change: (request: Spoiled) => void): WireRequest {
  const found = fixtures.find((one) => one.name === `${name}.json`);
  if (!found) throw new Error(`No fixture ${name}`);
  const { body, headers, ...rest } = found.request;
  const json = typeof body === 'string' ? JSON.parse(body) : body;
  const request: Spoiled = { ...rest, headers: { ...headers }, body: json };
  change(request);
  const sent = request.body instanceof Uint8Array || typeof request.body !== 'object';
  return {
    ...request,
    method: request.method as WireRequest['method'],
    secrets: rest.secrets,
    body: sent ? request.body : JSON.stringify(request.body),
  };
}
const swap = (from: string, to: string) => (request: Spoiled) => {
  if (!request.url.includes(from)) throw new Error(`${from} is not in ${request.url}`);
  request.url = request.url.replace(from, to);
};
const without = (header: string) => (request: Spoiled) => {
  if (!Object.hasOwn(request.headers, header)) throw new Error(`No header ${header}`);
  delete request.headers[header];
};

// ---------- what LinkedIn refuses ----------

type Bad = [wrong: string, why: RegExp, fixture: string, change: (request: Spoiled) => void];
const REST = 'X-RestLi-Method';
const BAD: Bad[] = [
  // A wrong method for the path.
  [
    'a budget with PUT',
    /405/,
    'setBudget/build',
    (r) => {
      r.method = 'PUT';
    },
  ],
  [
    'a list with POST and no body',
    /X-RestLi-Method is FINDER/,
    'listObjects/build-ad',
    (r) => {
      r.method = 'POST';
    },
  ],
  [
    'a creative with PUT',
    /405/,
    'createAd/build',
    (r) => {
      r.method = 'PUT';
    },
  ],
  [
    'an upload with POST',
    /405/,
    'uploadImage/build',
    (r) => {
      r.method = 'POST';
    },
  ],
  ['a path that does not exist', /404/, 'getAccount/build', swap('adAccounts', 'accounts')],
  // A wrong header for the path.
  ['a change without its method', /X-RestLi-Method is missing/, 'setBudget/build', without(REST)],
  ['a list of creatives without FINDER', /is missing/, 'listObjects/build-ad', without(REST)],
  ['a deleted creative without DELETE', /is missing/, 'deleteDraft/build', without(REST)],
  ['results without BATCH_CREATE', /is missing/, 'sendResults/build', without(REST)],
  [
    'a batch as one update',
    /BATCH_PARTIAL/,
    'setEndDay/build-several',
    (r) => {
      r.headers[REST] = 'PARTIAL_UPDATE';
    },
  ],
  [
    'one update as a batch',
    /PARTIAL_UPDATE/,
    'setEndDay/build',
    (r) => {
      r.headers[REST] = 'BATCH_PARTIAL_UPDATE';
    },
  ],
  ['no version', /VERSION/, 'getAccount/build', without('LinkedIn-Version')],
  [
    'another version',
    /VERSION/,
    'getAccount/build',
    (r) => {
      r.headers['LinkedIn-Version'] = '202401';
    },
  ],
  ['no protocol', /protocol/, 'findTargets/build-facet', without('X-Restli-Protocol-Version')],
  ['a body of no type', /415/, 'setBudget/build', without('Content-Type')],
  ['no token', /401/, 'getAccount/build', without('Authorization')],
  [
    'a header twice',
    /twice/,
    'getAccount/build',
    (r) => {
      r.headers['linkedin-version'] = '202611';
    },
  ],
  [
    'an upload with a version',
    /header/,
    'uploadImage/build',
    (r) => {
      r.headers['LinkedIn-Version'] = '202611';
    },
  ],
  // A member no page has.
  [
    'a member of another platform',
    /daily_budget/,
    'createAdGroup/build-leads',
    (r) => {
      r.body.daily_budget = 1800;
    },
  ],
  [
    'a member too many in a patch',
    /together/,
    'setBudget/build',
    (r) => {
      r.body.patch.$set.budget = 1;
    },
  ],
  [
    'a member too many in a post',
    /linkUrl/,
    'createAd/build',
    (r) => {
      r.body.creative.inlineContent.post.linkUrl = 'https://example.com';
    },
  ],
  [
    'a parameter no finder has',
    /limit/,
    'listObjects/build-ad',
    (r) => {
      r.url += '&limit=10';
    },
  ],
  [
    'a filter the groups do not have',
    /campaignGroup/,
    'listObjects/build-ad-group',
    swap('/adCampaigns?', '/adCampaignGroups?'),
  ],
  [
    'a facet that does not exist',
    /facet/,
    'findTargets/build-facet',
    swap('industries', 'industry'),
  ],
  // A required one that is missing.
  [
    'no political statement',
    /politicalIntent/,
    'createAdGroup/build-leads',
    (r) => {
      delete r.body.politicalIntent;
    },
  ],
  [
    'no language to reach',
    /interfaceLocales/,
    'createAdGroup/build-leads',
    (r) => {
      r.body.targetingCriteria.include.and.pop();
    },
  ],
  [
    'no place',
    /locations/,
    'createAdGroup/build-leads',
    (r) => {
      r.body.targetingCriteria.include.and.shift();
    },
  ],
  [
    'no start of a group',
    /runSchedule/,
    'createCampaign/build',
    (r) => {
      delete r.body.runSchedule;
    },
  ],
  [
    'a schedule without its start',
    /start/,
    'setRun/build',
    (r) => {
      delete r.body.patch.$set.runSchedule.start;
    },
  ],
  [
    'a total without its end',
    /end/,
    'setGroupTotal/build',
    (r) => {
      delete r.body.patch.$set.runSchedule.end;
    },
  ],
  [
    'an event without userIds',
    /userIds/,
    'sendResults/build-lead-only',
    (r) => {
      delete r.body.elements[0].user.userIds;
    },
  ],
  [
    'a form without its legal part',
    /legalInfo/,
    'createLeadForm/build',
    (r) => {
      delete r.body.content.legalInfo;
    },
  ],
  [
    'a picture without its name',
    /assetName/,
    'startImageUpload/build',
    (r) => {
      delete r.body.initializeUploadRequest.mediaLibraryMetadata.assetName;
    },
  ],
  [
    'a search without a filter',
    /search/,
    'listAccounts/build',
    (r) => {
      r.url = r.url.replace(/&search=[^&]*/, '');
    },
  ],
  [
    'a typeahead without its text',
    /query/,
    'findTargets/build-typeahead',
    swap('&query=afric', ''),
  ],
  // Money.
  [
    'a budget with too many decimals',
    /too many decimals/,
    'setBudget/build',
    (r) => {
      r.body.patch.$set.dailyBudget.amount = '30.005';
    },
  ],
  [
    'yen with decimals',
    /too many decimals/,
    'setBudget/build-yen',
    (r) => {
      r.body.patch.$set.dailyBudget.amount = '3000.00';
    },
  ],
  [
    'a total with too many decimals',
    /too many decimals/,
    'setGroupTotal/build-dinar',
    (r) => {
      r.body.patch.$set.totalBudget.amount = '300.0000';
    },
  ],
  [
    'a budget as a number',
    /decimal text/,
    'setBudget/build',
    (r) => {
      r.body.patch.$set.dailyBudget.amount = 30;
    },
  ],
  [
    'a budget of 0',
    /above zero/,
    'setBudget/build',
    (r) => {
      r.body.patch.$set.dailyBudget.amount = '0.00';
    },
  ],
  [
    'a budget below 0',
    /decimal text/,
    'setBudget/build',
    (r) => {
      r.body.patch.$set.dailyBudget.amount = '-30.00';
    },
  ],
  [
    'a budget in no currency',
    /currency/,
    'setBudget/build',
    (r) => {
      r.body.patch.$set.dailyBudget.currencyCode = 'usd';
    },
  ],
  [
    'a bid in another currency',
    /CURRENCY_MISMATCH/,
    'createAdGroup/build-leads',
    (r) => {
      r.body.unitCost.currencyCode = 'EUR';
    },
  ],
  [
    'a bid of 0 by click',
    /bid of 0/,
    'setBid/build',
    (r) => {
      r.body.patch.$set.unitCost.amount = '0.00';
    },
  ],
  [
    'an automatic bid with a cost',
    /cost of 0/,
    'setBid/build-automatic',
    (r) => {
      r.body.patch.$set.unitCost.amount = '4.50';
    },
  ],
  [
    'a bid for clicks with a goal of leads',
    /INVALID_CAMPAIGN/,
    'createAdGroup/build-leads',
    (r) => {
      r.body.optimizationTargetType = 'TARGET_COST_PER_CLICK';
    },
  ],
  [
    'half a bid',
    /together/,
    'setBid/build',
    (r) => {
      delete r.body.patch.$set.unitCost;
    },
  ],
  [
    'a daily budget of a group',
    /together/,
    'setBudget/build',
    swap('adCampaigns', 'adCampaignGroups'),
  ],
  // Time.
  [
    'an end that is the start',
    /ends before/,
    'createAdGroup/build-leads',
    (r) => {
      r.body.runSchedule.end = r.body.runSchedule.start;
    },
  ],
  [
    'a new end before the start',
    /ends before/,
    'setRun/build',
    (r) => {
      r.body.patch.$set.runSchedule.end = 1_795_996_800_000;
    },
  ],
  [
    'a total that ends before it starts',
    /ends before/,
    'setGroupTotal/build',
    (r) => {
      r.body.patch.$set.runSchedule.end = 1_795_996_800_000;
    },
  ],
  [
    'leads up to before their first instant',
    /ends before/,
    'listLeads/build',
    swap('end:1797847200000', 'end:1797724800000'),
  ],
  [
    'figures that end before they start',
    /START_DATE/,
    'readFigures/build-campaign',
    swap('day:10', 'day:7'),
  ],
  ['30 February', /no day/, 'readFigures/build-ad', swap('month:12,day:2)', 'month:2,day:30)')],
  [
    'seconds for milliseconds',
    /milliseconds/,
    'createCampaign/build',
    (r) => {
      r.body.runSchedule.start = 1_798_761_600;
    },
  ],
  [
    'an instant as text',
    /milliseconds/,
    'setEndDay/build',
    (r) => {
      r.body.patch.runSchedule.$set.end = '1799625600000';
    },
  ],
  [
    'an end of a group without a total',
    /member that does not belong/,
    'createCampaign/build',
    (r) => {
      r.body.runSchedule.end = 1_799_625_600_000;
    },
  ],
  // A token.
  [
    'a placeholder in the body',
    /token/,
    'setBudget/build',
    (r) => {
      r.body.patch.$set.dailyBudget.currencyCode = '{{secret:oauthAccessToken}}';
    },
  ],
  [
    'a token in a text',
    /token/,
    'createLeadForm/build',
    (r) => {
      r.body.content.description.localized.en_US = `Bearer ${'AQXk'.repeat(10)}`;
    },
  ],
  [
    'a token in the address',
    /token/,
    'getAccount/build',
    (r) => {
      r.url += '?oauth2_access_token=AQXk';
    },
  ],
  [
    'a token in the picture',
    /token/,
    'uploadImage/build',
    (r) => {
      r.body = new TextEncoder().encode('{{secret:oauthAccessToken}}');
    },
  ],
  // The rest of the form.
  [
    'a URN that is not encoded',
    /encoded/,
    'listConversions/build',
    (r) => {
      r.url = decodeURIComponent(r.url);
    },
  ],
  ['a list that is not closed', /closed/, 'pageNames/build', swap('79988552)', '79988552')],
  ['two queries', /two queries/, 'listConversions/build', swap('&', '?')],
  [
    'a parameter twice',
    /twice/,
    'listLeadForms/build',
    (r) => {
      r.url += '&start=0';
    },
  ],
  ['dots in the path', /dots/, 'getAccount/build', swap('510000001', '../adAccounts')],
  [
    'an address over 8 KB',
    /414/,
    'listAccounts/build',
    (r) => {
      r.url += 'x'.repeat(8_200);
    },
  ],
  [
    'a query over 4 KB',
    /414/,
    'listAccounts/build',
    (r) => {
      r.url += 'x'.repeat(4_100);
    },
  ],
  [
    'pages of 101 creatives',
    /pageSize/,
    'listObjects/build-ad',
    swap('pageSize=100', 'pageSize=101'),
  ],
  [
    'a group where a campaign belongs',
    /URN/,
    'createAd/build',
    (r) => {
      r.body.creative.campaign = 'urn:li:sponsoredCampaignGroup:140000001';
    },
  ],
  [
    'a creative without its URN',
    /URN/,
    'setStatus/build-ad',
    swap('urn%3Ali%3AsponsoredCreative%3A', ''),
  ],
  [
    'the account of another in the body',
    /another account/,
    'createCampaign/build',
    (r) => {
      r.body.account = 'urn:li:sponsoredAccount:510000002';
    },
  ],
  [
    'a tie whose body names another rule',
    /another conversion/,
    'tieConversion/build',
    (r) => {
      r.body.conversion = 'urn:lla:llaPartnerConversion:70204';
    },
  ],
  [
    'a batch whose body names another campaign',
    /140000003/,
    'setEndDay/build-several',
    swap('140000002', '140000003'),
  ],
  [
    'the old id of a country',
    /no place/,
    'createAdGroup/build-leads',
    (r) => {
      r.body.targetingCriteria.include.and[0].or['urn:li:adTargetingFacet:locations'] = [
        'urn:li:country:us',
      ];
    },
  ],
  [
    'a language to reach without its URN',
    /no locale/,
    'createAdGroup/build-leads',
    (r) => {
      r.body.targetingCriteria.include.and.at(-1).or['urn:li:adTargetingFacet:interfaceLocales'] = [
        'en_US',
      ];
    },
  ],
  [
    'a country as a list',
    /country is no text/,
    'createAdGroup/build-leads',
    (r) => {
      r.body.locale.country = ['US'];
    },
  ],
  [
    'ages that do not exist',
    /age range/,
    'createAdGroup/build-visits',
    (r) => {
      r.body.targetingCriteria.include.and[2].or['urn:li:adTargetingFacet:ageRanges'] = [
        'urn:li:ageRange:(20,30)',
      ];
    },
  ],
  [
    'a text with a sign that is not escaped',
    /escaped/,
    'createAd/build',
    (r) => {
      r.body.creative.inlineContent.post.commentary = 'A new roof (free)';
    },
  ],
  [
    'a landing page over 500 characters',
    /TOO_LONG/,
    'createAd/build',
    (r) => {
      r.body.creative.inlineContent.post.contentLandingPage += 'x'.repeat(500);
    },
  ],
  [
    'a landing page of another scheme',
    /address/,
    'createAd/build',
    (r) => {
      r.body.creative.inlineContent.post.contentLandingPage = 'ftp://example.com';
    },
  ],
  [
    'a name over 200 bytes',
    /200 bytes/,
    'createCampaign/build',
    (r) => {
      r.body.name = `${'é'.repeat(100)} [ab12]`;
    },
  ],
  [
    'the same question twice',
    /409/,
    'createLeadForm/build',
    (r) => {
      r.body.content.questions[3] = r.body.content.questions[2];
    },
  ],
  [
    'a plain address for a hash',
    /INVALID_USER/,
    'sendResults/build',
    (r) => {
      r.body.elements[0].user.userIds[0].idValue = 'jane@example.com';
    },
  ],
  [
    'an event of nobody',
    /nobody/,
    'sendResults/build-lead-only',
    (r) => {
      r.body.elements[1].user.userIds = [];
    },
  ],
  [
    'a currency without accounts',
    /CURRENCY_NOT/,
    'manager.createAccount/build',
    (r) => {
      r.body.currency = 'KWD';
    },
  ],
  [
    'a typeahead of seniorities',
    /finder/,
    'findTargets/build-audience',
    swap('audienceMatchingSegments', 'seniorities'),
  ],
  ['every place there is', /finder/, 'findTargets/build-facet', swap('industries', 'locations')],
  [
    'a body that is not JSON',
    /not JSON/,
    'setBudget/build',
    (r) => {
      r.body = '{';
    },
  ],
  [
    'a picture of another type',
    /415/,
    'uploadImage/build',
    (r) => {
      r.headers['Content-Type'] = 'image/gif';
    },
  ],
  [
    'a picture without bytes',
    /no bytes/,
    'uploadImage/build',
    (r) => {
      r.body = new Uint8Array();
    },
  ],
  [
    'a picture for another host',
    /own/,
    'uploadImage/build',
    swap('www.linkedin.com', 'www.linkedin.example'),
  ],
];
const malformed = BAD.map(([wrong, , fixture, change]) => ({
  wrong,
  request: spoiled(fixture, change),
}));

const subject: Subject = {
  speaker: { hear },
  operations: [...byName.keys()],
  fixtures: FIXTURES,
  lists,
  sameRequest: SAME_REQUEST,
  malformed,
};

describe('the speaker hears every request of the wire', () => {
  it('as its own input, but for the three lists, and refuses what LinkedIn refuses', () => {
    expect(checkSpeaker(subject)).toEqual([]);
    const heard = new Set(fixtures.map(({ operation }) => operation));
    expect([...heard].sort()).toEqual([...byName.keys()].sort());
    expect(byName.size).toBe(28 + 7);
  });

  it('knows the seven extras by the names the wire has', () => {
    expect([...EXTRAS].sort()).toEqual(Object.keys(linkedinAds).sort());
  });

  it.each(BAD)('refuses %s', (_, why, fixture, change) => {
    expect(() => hear(spoiled(fixture, change), at)).toThrow(why);
  });

  it('names the account the wire reads from the same request', () => {
    for (const { name, request } of fixtures) {
      expect(hear(request, at).accountId, name).toBe(wire.accountOf(request));
    }
  });

  // The roles of `cases/order.json`: whom a request changes or reads, and nothing it only lists.
  it('names every object of a request, in the order of the cases', () => {
    const [group, adGroup, ad, page] = ['610000001', '140000001', '120000001', '2414183'];
    const [image, form, lead] = [
      'C4E10AQExampleImage',
      '6755260984438374400',
      'aaaabbbb-0000-cccc-1111-dddd2222eeee-5',
    ];
    const wanted: Record<string, string[]> = {
      'createAd/build-leads': [adGroup, page, image, form],
      'createAd/build': [adGroup, page, image],
      'createAdGroup/build-leads': [group, page],
      'createAdGroup/build-visits': [group, page],
      'createAdGroup/build-yen': [group, page],
      'deleteDraft/build-ad-group': [adGroup],
      'deleteDraft/build-campaign': [group],
      'deleteDraft/build': [ad],
      'findByMarker/build-ad': [adGroup],
      'findByMarker/build': [group],
      'getObject/build-ad-group': [adGroup],
      'getObject/build-campaign': [group],
      'getObject/build': [ad],
      'imageState/build': ['C4E10AQFn10_iWtK-xVA'],
      'listObjects/build-ad-group': [group],
      'listObjects/build-ad': [adGroup],
      'manager.createAccount/build': [page],
      'manager.requestIdentity/build': [page],
      'pageNames/build': ['90966477', '79988552'],
      'readState/build-group': [group],
      'readState/build': [adGroup],
      'sendResults/build-lead-only': ['104012', lead],
      'sendResults/build': ['104012', lead],
      'setBid/build-automatic': [adGroup],
      'setBid/build-leads': [adGroup],
      'setBid/build-target': [adGroup],
      'setBid/build': [adGroup],
      'setBudget/build-yen': [adGroup],
      'setBudget/build': [adGroup],
      'setEndDay/build-several': [adGroup, '140000002'],
      'setEndDay/build': [adGroup],
      'setGroupTotal/build-dinar': [group],
      'setGroupTotal/build-yen': [group],
      'setGroupTotal/build': [group],
      'setRun/build-again': [adGroup],
      'setRun/build': [adGroup],
      'setStatus/build-ad': [ad],
      'setStatus/build-campaign': [group],
      'setStatus/build': [adGroup],
      'startImageUpload/build': [page],
      'tieConversion/build': ['337643194', '70203'],
      'uploadImage/build': [image],
      'uploadImage/build-sp': [image],
      'uploadImage/build-sp-sync': [image],
      'uploadImage/build-sp-sync-v2': [image],
      'uploadImage/build-sp-v2': [image],
    };
    const heard = fixtures.map(({ name, request }) => [
      name.replace('.json', ''),
      hear(request, at).objectIds,
    ]);
    expect(Object.fromEntries(heard.filter(([, ids]) => ids?.length))).toEqual(wanted);
  });

  it('hears a pair of operations with one request under one name', () => {
    for (const [one, other] of Object.entries(SAME_REQUEST)) {
      const asked = (name: string) =>
        fixtures
          .filter(({ operation }) => operation === name)
          .map(({ request }) => hear(request, at).operation);
      expect(new Set([...asked(one), ...asked(other)])).toEqual(new Set([other]));
    }
  });
});

// ---------- nothing of a request goes unnoticed ----------

/** Texts LinkedIn shows to people that no input gives. */
const FREE = /\.questions\.\d+\.question\.localized\.en_US$|\.message\.localized\.en_US$/;
/**
 * What `Heard` has no member for, so that no speaker can pass it on: the currency of a change (LinkedIn
 * would answer CURRENCY_MISMATCH), and the time of the day at which something new starts. A new LinkedIn
 * campaign names its currency twice: only two that differ are refused.
 */
const NO_MEMBER: Readonly<Record<string, RegExp>> = {
  'in another currency': /^\.patch\.\$set\.(unitCost|dailyBudget|totalBudget)\.currencyCode$/,
  'an hour later': /^\.runSchedule\.start$/,
};
/** Sizes of a page: another one changes how often is asked, not what. */
const SIZE = /^(count|pageSize)$/;

function* placesIn(
  x: unknown,
  path = '',
): Generator<{ owner: Record<string, unknown>; key: string; path: string }> {
  if (typeof x !== 'object' || x === null) return;
  for (const key of Object.keys(x)) {
    const owner = x as Record<string, unknown>;
    yield { owner, key, path: `${path}.${key}` };
    yield* placesIn(owner[key], `${path}.${key}`);
  }
}
const heardOrNot = (request: WireRequest) => {
  try {
    return JSON.stringify(hear(request, at));
  } catch {
    return 'refused';
  }
};

describe('nothing of a request goes unnoticed', () => {
  const bodies = fixtures.filter(({ request }) => typeof request.body === 'string');
  const other = (x: unknown) =>
    typeof x === 'number'
      ? x + 86_400_000
      : typeof x === 'boolean'
        ? !x
        : typeof x === 'string'
          ? x.replace(/[A-Za-z0-9](?=\W*$)/, (c) => (c === '3' ? '4' : '3'))
          : null;

  it.each(bodies.map((one): [string, BuildFixture] => [one.name, one]))(
    'in the body of %s',
    (_, { request }) => {
      const right = heardOrNot(request);
      const paths = [...placesIn(JSON.parse(String(request.body)))].map(({ path }) => path);
      const changes: Record<string, (owner: Record<string, unknown>, key: string) => void> = {
        dropped: (owner, key) => {
          if (Array.isArray(owner)) owner.splice(Number(key), 1);
          else delete owner[key];
        },
        renamed: (owner, key) => {
          owner[`${key}s`] = owner[key];
          delete owner[key];
        },
        'of another type': (owner, key) => {
          owner[key] = typeof owner[key] === 'string' ? 7 : String(owner[key]);
        },
        changed: (owner, key) => {
          owner[key] = other(owner[key]);
        },
        'in a list': (owner, key) => {
          owner[key] = [owner[key]];
        },
        'without its URN': (owner, key) => {
          const text = owner[key];
          if (typeof text === 'string') owner[key] = text.replace(/^urn:[a-z]+:[A-Za-z]+:/, '');
        },
        'in another currency': (owner, key) => {
          if (key === 'currencyCode') owner[key] = owner[key] === 'EUR' ? 'USD' : 'EUR';
        },
        'an hour later': (owner, key) => {
          const time = owner[key];
          if (typeof time === 'number' && time > 1e12) owner[key] = time + 3_600_000;
        },
      };
      const unnoticed: string[] = [];
      for (const path of paths) {
        for (const [what, change] of Object.entries(changes)) {
          const body = JSON.parse(String(request.body));
          const spot = [...placesIn(body)].find((one) => one.path === path);
          if (!spot || (what === 'renamed' && Array.isArray(spot.owner))) continue;
          change(spot.owner, spot.key);
          const text = JSON.stringify(body);
          // Not every change fits every member.
          if (text === JSON.stringify(JSON.parse(String(request.body)))) continue;
          if (what === 'changed' && FREE.test(path)) continue;
          if (NO_MEMBER[what]?.test(path)) continue;
          if (heardOrNot({ ...request, body: text }) === right) unnoticed.push(`${path} ${what}`);
        }
      }
      expect(unnoticed).toEqual([]);
    },
  );

  it('in an address', () => {
    const unnoticed: string[] = [];
    for (const { name, request } of fixtures) {
      const right = heardOrNot(request);
      const [address = '', query = ''] = request.url.split('?', 2);
      const parts = query === '' ? [] : query.split('&');
      const tryWith = (what: string, url: string) => {
        if (heardOrNot({ ...request, url }) === right) unnoticed.push(`${name}: ${what}`);
      };
      tryWith('one more parameter', `${request.url}${query === '' ? '?' : '&'}more=1`);
      tryWith('one more segment', `${address}/more${query === '' ? '' : `?${query}`}`);
      for (const [index, part] of parts.entries()) {
        const [key = '', text = ''] = part.split(/=(.*)/s);
        const put = (one: string[]) => `${address}?${parts.toSpliced(index, 1, ...one).join('&')}`;
        tryWith(`without ${key}`, put([]));
        tryWith(`${key} by another name`, put([`${key}s=${text}`]));
        // The end of the time of leads has no member in the input; it is only held to be after the start.
        if (
          !SIZE.test(key) &&
          name !== 'uploadImage/build.json' &&
          key !== 'submittedAtTimeRange'
        ) {
          tryWith(`${key} with another value`, put([`${key}=${other(text)}`]));
        }
      }
    }
    expect(unnoticed).toEqual([]);
  });
});

// ---------- the wire itself confirms the lists ----------

/** Another value of each member of `unheard.json`, by the last name of its path. */
const OTHER: Readonly<Record<string, unknown>> = {
  advertiser: { legalName: 'Other' },
  bid: { strategy: 'target_cost', targetMinor: 625, maxClickMinor: null },
  billingId: '900000009',
  businessName: 'Other',
  campaignId: '610000009',
  campaignKind: 'search',
  categories: ['housing'],
  consent: 'unknown',
  country: 'DE',
  descriptions: ['Other'],
  endDay: '2027-02-28',
  formId: '6755260984438374409',
  gclid: 'other',
  goal: 'sales',
  identityId: '2414189',
  kind: 'won',
  label: 'Other',
  localServices: true,
  logos: [{ platformId: 'other', ratio: '1:1' }],
  longHeadlines: ['Other'],
  marker: 'zz99',
  name: 'other.jpg',
  negativeKeywords: ['other'],
  notify: { url: 'https://example.com/hook', key: 'other' },
  parentId: '610000009',
  paths: ['other'],
  phone: '+16505551213',
  productIds: ['other'],
  ratio: '1:1',
  requestId: 'f'.repeat(32),
  targeting: {},
  timeZone: 'Europe/Berlin',
  url: 'https://example.com/other.jpg',
};
/** The wire takes one value only and throws for another. */
const REFUSED = new Set([
  'createAd campaignKind',
  'createCampaign kind',
  'createCampaign localServices',
  'createLeadForm notify',
]);

function built(operation: string, { ctx, input }: Pick<BuildFixture, 'ctx' | 'input'>): string {
  const bytes =
    typeof input.bytes === 'object' && input.bytes ? { bytes: new Uint8Array([1]) } : {};
  return JSON.stringify(byName.get(operation)?.build(ctx, { ...input, ...bytes }) ?? null);
}
function withValue(fixture: BuildFixture, path: string, value: unknown) {
  const input = structuredClone(fixture.input);
  const spots = spotsOf(input, path);
  for (const { owner, key } of spots) owner[key] = value;
  return { ctx: fixture.ctx, input, spots: spots.length };
}

describe('the wire itself confirms the lists', () => {
  const unheard = Object.entries(lists.unheard).flatMap(([operation, paths]) =>
    paths.map((path) => ({ operation, path, title: `${operation} ${path}` })),
  );
  it.each(unheard)('$title is never sent', ({ operation, path, title }) => {
    const name = path.split(/\.|\[\]/).at(-1) ?? '';
    expect(Object.keys(OTHER)).toContain(name);
    let tried = 0;
    for (const fixture of fixtures.filter((one) => one.operation === operation)) {
      // Here the kind decides that nothing is sent (`resultsLinkedInTakes`).
      if (path === 'results[].kind' && fixture.name.includes('nothing-to-send')) continue;
      const other = withValue(fixture, path, OTHER[name]);
      tried += other.spots;
      if (REFUSED.has(title)) expect(() => built(operation, other)).toThrow(TypeError);
      else expect(built(operation, other)).toBe(built(operation, fixture));
    }
    expect(tried).toBeGreaterThan(0);
  });

  const alike = Object.entries(lists.alike).flatMap(([operation, entries]) =>
    entries.flatMap(({ path, groups }) =>
      groups.map((group) => ({
        operation,
        path,
        group,
        title: `${path} ${JSON.stringify(group)}`,
      })),
    ),
  );
  it.each(alike)('$operation writes $title alike', ({ operation, path, group }) => {
    const base =
      operation === 'createAdGroup' ? 'createAdGroup/build-leads.json' : 'createAd/build.json';
    const fixture = fixtures.find(({ name }) => name === base);
    if (!fixture) throw new Error(`No fixture ${base}`);
    const texts = new Set(group.map((value) => built(operation, withValue(fixture, path, value))));
    expect(texts.size).toBe(1);
    const { input } = hear(JSON.parse([...texts][0] ?? ''), at);
    const heard = spotsOf(input as Record<string, unknown>, path).map(
      ({ owner, key }) => owner[key],
    );
    expect(heard).toEqual([group[0]]);
  });

  it.each([
    [null, 24, 18, 24],
    [18, null, 18, null],
    [30, 40, 25, 54],
    [60, null, 55, null],
  ])('ages from %s to %s are heard as the ranges LinkedIn has', (ageMin, ageMax, min, max) => {
    const fixture = fixtures.find(({ name }) => name === 'createAdGroup/build-visits.json');
    if (!fixture) throw new Error('No fixture');
    const from = withValue(fixture, 'targeting.ageMin', ageMin);
    const both = withValue({ ...fixture, input: from.input }, 'targeting.ageMax', ageMax);
    const { input } = hear(JSON.parse(built('createAdGroup', both)), at);
    expect(input).toMatchObject({ targeting: { ageMin: min, ageMax: max } });
  });
});

describe('the speaker hears what no fixture has', () => {
  const SIGNS = String.raw`a\|{}@[](),<>#*_~!':;%2C%25+&=?/é😀 b`;
  const targets = [
    { facet: 'interest', id: 'urn:li:interest:1' },
    { facet: 'interest', id: 'urn:li:interest:2' },
    { facet: 'industry', id: 'urn:li:industry:4' },
    { facet: 'seniority', id: 'urn:li:seniority:10' },
    { facet: 'audience', id: 'urn:li:adSegment:12345' },
  ];
  it.each<[string, string, unknown, unknown]>([
    ['createAd/build', 'primaryTexts', [SIGNS], [SIGNS]],
    ['createAd/build', 'headlines', [SIGNS], [SIGNS]],
    [
      'createAd/build',
      'finalUrl',
      'https://example.com/r?a=(b),[c]',
      'https://example.com/r?a=(b),[c]',
    ],
    ['createAd/build', 'callToAction', 'shop_now', 'shop_now'],
    ['createAd/build', 'callToAction', 'sign_up', 'sign_up'],
    ['createAdGroup/build-leads', 'targeting.targets', targets, targets],
    ['createAdGroup/build-leads', 'targeting.gender', 'male', 'male'],
    ['createAdGroup/build-leads', 'dailyMinor', 5, 5],
    ['createAdGroup/build-leads', 'dailyMinor', 123456789012, 123456789012],
    ['createConversion/build', 'name', SIGNS, SIGNS],
    ['createLeadForm/build', 'fields', ['city', 'full_name'], ['city', 'full_name']],
    ['createLeadForm/build', 'headline', SIGNS, SIGNS],
    ['findTargets/build-typeahead', 'query', SIGNS, SIGNS],
    ['findTargets/build-typeahead', 'kind', 'interest', 'interest'],
    ['findTargets/build-facet', 'kind', 'job_function', 'job_function'],
    ['findTargets/build-facet', 'kind', 'firm_size', 'firm_size'],
    ['listAccounts/build', 'cursor', SIGNS, SIGNS],
    ['setEndDay/build', 'endDay', '2028-02-29', '2028-02-29'],
    ['setEndDay/build', 'endDay', '2027-12-31', '2027-12-31'],
  ])('%s with another %s', (name, path, given, wanted) => {
    const fixture = fixtures.find((one) => one.name === `${name}.json`);
    if (!fixture) throw new Error(`No fixture ${name}`);
    const text = built(fixture.operation, withValue(fixture, path, given));
    const heard = hear(JSON.parse(text), at);
    expect(heard.operation).toBe(fixture.operation);
    const input = heard.input as Record<string, unknown>;
    expect(spotsOf(input, path).map(({ owner, key }) => owner[key])).toEqual([wanted]);
  });
});

// ---------- the check finds what is broken ----------

const broken =
  (change: (heard: Heard) => unknown): Speaker['hear'] =>
  (request, page) =>
    ({ ...hear(request, page), input: change(hear(request, page)) }) as Heard;
const inputOf = ({ input }: Heard) => input as Record<string, unknown>;
const problemsOf = (change: Partial<Subject>) => checkSpeaker({ ...subject, ...change }).join('\n');
const withLists = (change: Partial<Lists>) => problemsOf({ lists: { ...lists, ...change } });

describe('the check finds a broken reader', () => {
  it('that drops a member', () => {
    const dropped = broken((heard) => {
      const { endDay: _, ...rest } = inputOf(heard);
      return rest;
    });
    const problems = problemsOf({ speaker: { hear: dropped } });
    for (const name of [
      'createAdGroup/build-leads',
      'setEndDay/build-several',
      'setRun/build',
      'setGroupTotal/build',
    ]) {
      expect(problems).toContain(`${name}.json: heard`);
    }
    expect(problems).not.toContain('setBudget');
  });

  it('that hears a number as text', () => {
    const text = broken((heard) => {
      const input = inputOf(heard);
      return 'dailyMinor' in input ? { ...input, dailyMinor: String(input.dailyMinor) } : input;
    });
    expect(problemsOf({ speaker: { hear: text } })).toContain('setBudget/build.json: heard');
  });

  it('that is kinder than LinkedIn', () => {
    // It puts the header that was forgotten in its place, and cuts decimals LinkedIn does not take.
    const kind: Speaker['hear'] = (request, page) => {
      try {
        return hear(request, page);
      } catch {
        const body = String(request.body).replace(/("amount":"\d+\.\d\d)\d+"/, '$1"');
        return hear(
          { ...request, headers: { ...request.headers, [REST]: 'PARTIAL_UPDATE' }, body },
          page,
        );
      }
    };
    const problems = problemsOf({ speaker: { hear: kind } });
    expect(problems).toContain('a change without its method is heard as setBudget');
    expect(problems).toContain('a budget with too many decimals is heard as setBudget');
    expect(problems).not.toContain('a body that is not JSON');
  });

  it('that names another account, another Page or an id nobody gave', () => {
    const ids = (change: Partial<Heard>): Subject['speaker'] => ({
      hear: (request, page) => ({ ...hear(request, page), ...change }),
    });
    expect(problemsOf({ speaker: ids({ accountId: '7' }) })).toContain(
      'setBudget/build.json: the account 7',
    );
    expect(problemsOf({ speaker: ids({ accountId: null }) })).toContain('is named and not heard');
    expect(problemsOf({ speaker: ids({ objectIds: ['7'] }) })).toContain(
      'createAd/build.json: nobody gave the id 7',
    );
    expect(problemsOf({ speaker: ids({ objectIds: [] }) })).toContain(
      'createAd/build.json: the Page is named',
    );
  });
});

describe('the check finds a broken list', () => {
  const rule = { path: 'cursor', rule: 'noCursor', reason: 'Tried here.' };
  const [query] = lists.changed.findTargets ?? [];
  const results = lists.changed.sendResults ?? [];

  it.each([
    ['createAd', 'finalUrl', 'body.creative'],
    ['listObjects', 'parentId', 'query.search'],
    ['setEndDay', 'endDay', 'runSchedule.$set.end'],
    ['setBudget', 'dailyMinor', 'dailyBudget.amount'],
    ['readFigures', 'from', 'query.dateRange'],
    ['manager.closeAccount', 'accountId', 'path.5'],
  ])('with a member that is sent: %s %s', (operation, path, place) => {
    const paths = [...(lists.unheard[operation] ?? []), path];
    const problems = withLists({ unheard: { ...lists.unheard, [operation]: paths } });
    expect(problems).toContain(`unheard: ${path} is sent, ${operation}/build`);
    expect(problems).toContain(place);
  });

  it('with an entry that changes nothing', () => {
    const problems = withLists({ changed: { ...lists.changed, listConversions: [rule] } });
    expect(problems).toBe('changed: listConversions cursor changes nothing in any fixture');
  });

  it('with a wrong expected value', () => {
    const wrong = results.map((one) =>
      one.path === 'results[].email' ? { ...one, rule: 'phoneHash' } : one,
    );
    const problems = withLists({ changed: { ...lists.changed, sendResults: wrong } });
    expect(problems).toContain('sendResults/build.json: heard');
  });

  it('with an unknown rule', () => {
    const problems = withLists({
      changed: { ...lists.changed, findTargets: [{ ...rule, path: 'query', rule: 'asSent' }] },
    });
    expect(problems).toContain('changed: findTargets query has the unknown rule asSent');
  });

  it('with a name that does not exist, or an entry that says nothing', () => {
    expect(withLists({ unheard: { ...lists.unheard, setBudget: ['reason'] } })).toBe(
      'unheard: no input of setBudget has reason',
    );
    expect(withLists({ unheard: { ...lists.unheard, moveBalance: [] } })).toBe(
      'unheard: moveBalance is no operation',
    );
    const silent = { ...rule, ...query, reason: '' };
    expect(withLists({ changed: { ...lists.changed, findTargets: [silent] } })).toContain(
      'has no reason',
    );
    const alone = { path: 'goals', groups: [['leads']], reason: '' };
    const problems = withLists({ alike: { ...lists.alike, createCampaign: [alone] } });
    for (const what of ['has no reason', 'is in no input', 'has a group of one'])
      expect(problems).toContain(what);
  });

  it('that leaves a member or a pair out', () => {
    for (const [operation, paths] of Object.entries(lists.unheard)) {
      for (const path of paths) {
        const fewer = { ...lists.unheard, [operation]: paths.filter((one) => one !== path) };
        expect(withLists({ unheard: fewer }), `${operation} ${path}`).toContain(
          `${operation}/build`,
        );
      }
    }
    expect(problemsOf({ sameRequest: {} })).toContain('is heard as getObject, not as readState');
  });

  it('and an operation without a fixture, or a fixture without an operation', () => {
    const operations = subject.operations.filter((name) => name !== 'setRun');
    expect(problemsOf({ operations: [...operations, 'setCap'] })).toBe(
      'setCap has no fixture\nsetRun is no operation',
    );
  });
});

// ---------- the speaker's own reading ----------

describe('the speaker reads LinkedIn by itself', () => {
  const folder = new URL('./speaker/', import.meta.url);
  const files = [...readdirSync(folder).map((name) => `speaker/${name}`), 'speaker-types.ts'];

  it.each(files)('%s has nothing of the wire but its types', (file) => {
    const text = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
    const imports = [
      ...text.matchAll(/^(?:import|export)\s+(type\s)?[^;'"]*?from\s+['"]([^'"]+)['"]/gm),
    ];
    for (const [, type, from = ''] of imports) {
      if (from === '@erp/ads-wire-linkedin') expect(type).toBeDefined();
      else
        expect(from).toMatch(
          /^(node:util|@erp\/(db|money)|\.\/restli\.ts|\.\.\/speaker-types\.ts)$/,
        );
    }
    // No other way in: every `from`, every `import` and every path is one of those above.
    expect(text.match(/\bfrom\s+['"]/g)?.length).toBe(imports.length);
    expect(text).not.toMatch(
      /\bimport\s*\(|\bimport\s+['"]|\brequire\b|ads-wire-linkedin\/|\btypeof import/,
    );
  });
});
