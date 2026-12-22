/**
 * What a member of the wire was written from. `page` is TikTok's documentation page, `read` the
 * day it was read (YYYY-MM-DD), `confirmed` false when the page could not settle the point, with
 * the reason in `note`.
 */
export interface WireNote {
  page: string;
  read: string;
  confirmed: boolean;
  note: string;
}

/** Keys are the operation names, `manager.<name>` and `leadHook`. */
export const WIRE_NOTES: Readonly<Record<string, WireNote>> = {
  listAccounts: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1739432717798401',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'With a managerId: /advertiser/balance/get/ (doc 1739939106470913), one request per 50 accounts;',
      'only accounts the Business Center administers, and the user must be Finance Manager or Analyst.',
      'Without: /bc/get/ (doc 1737115687501826), /bc/asset/get/ per Business Center, then',
      '/advertiser/info/ (doc 1739593083610113) per account. Requests: one per 50 Business Centers, for',
      'each Business Center at least one and one per 50 accounts, and one per account; 3 Business',
      'Centers with 20 accounts each cost 64. An account in two Business Centers comes twice, perhaps',
      'usable only once. An account outside every Business Center does not come at all. Rows of',
      '/advertiser/balance/get/ also hold names and addresses of people; they are not read.',
      'Not confirmed: total_page of an empty list; whether a Business Center still lists a deleted',
      'account (40300 and 40301 are passed over); the code for an account the token is not for',
      '(it ends the list as an error).',
    ].join(' '),
  },
  getAccount: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1739593083610113',
    read: '2026-12-22',
    confirmed: true,
    note: [
      'Always with fields, otherwise names, addresses and telephone numbers of people come too.',
      'Statuses: doc 1737174886619138. owner_bc_id comes only for an admin of the owning Business',
      'Center. It does not say the role of the user: only listAccounts knows an analyst.',
    ].join(' '),
  },
  listIdentities: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1740218420781057',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'One stage per identity_type, because page_info is right only with one. AUTH_CODE (single posts',
      'of others) is not asked for. Left out: is_gpppa true, and for the two linked types',
      'can_push_video false or an available_status other than AVAILABLE. Not confirmed: what these',
      'two fields hold for CUSTOMIZED_USER (the page speaks only of the linked types), so they are',
      'not read there.',
    ].join(' '),
  },
  listObjects: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1843312818332930',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'Stage one /smart_plus/campaign/get/, /smart_plus/adgroup/get/ (doc 1843314879617026) or',
      '/smart_plus/ad/get/ (doc 1843317378982914); stage two /campaign/get/ (doc 1739315828649986),',
      '/adgroup/get/ (doc 1739314558673922) or /ad/get/ (doc 1735735588640770), without its rows of',
      'UPGRADED_SMART_PLUS and UPGRADED_SMART_PLUS_CREATIVE. Always with STATUS_ALL: the ordinary paths',
      'and the one of Smart+ ad groups leave removed objects out by default, the pages of Smart+',
      'campaigns and ads do not name theirs. Statuses: docs 1737174886619138 and 1757239620352002.',
      'Not seen: Promote campaigns (made in the TikTok app) and TopView ads. The ordinary path leaves',
      'both out unless campaign_system_origins or buying_types asks for them alone, and what they',
      'spend is not in this list. Nor is a budget that is scheduled for tomorrow on a Smart+ ad group:',
      'its page has no field for it. Not confirmed: whether budget_auto_adjust_strategy comes with',
      'every daily budget of the Smart+ path. The page lists it, its example lacks it; without it the',
      'budget is null.',
    ].join(' '),
  },
  getObject: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1843312818332930',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'The Smart+ path by id (ad groups: doc 1843314879617026, ads: doc 1843317378982914), removed',
      'objects too. An object made by hand is on the ordinary path only and gives null here. Not',
      'confirmed: whether an unknown id gives an empty list (null) or an error (40007).',
    ].join(' '),
  },
  findByMarker: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1843312818332930',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'Campaigns by filtering.campaign_name, ad groups (doc 1843314879617026) and ads (doc',
      '1843317378982914) by listing their parent; every row is compared again here. Not confirmed:',
      'how the "fuzzy match" of names treats a part of a name in brackets, and how long after a',
      'creation the lists show the object: an empty answer right after it proves nothing.',
    ].join(' '),
  },
  createCampaign: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1843312852800706',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'Always sent: operation_status DISABLE (without it TikTok starts the campaign at once),',
      'BUDGET_MODE_DYNAMIC_DAILY_BUDGET (at most 125 % of the budget on a day, 7 times it in a week)',
      'and budget_auto_adjust_strategy UNSET. startDay, endDay, bid and targeting are checked here',
      'and not sent: TikTok has them on the ad group, so the campaign alone has no end day.',
      'request_id comes from requestId; a repeated one makes no second campaign. TikTok takes',
      'special_industries only from advertisers registered in the US or Canada, which the wire cannot',
      'know. The smallest daily budget is not checked: 50 USD in the table per currency (doc',
      '1737585839634433), 20 USD on the budget page (doc 1739381246298114). Nor are the last start',
      '(2028-01-01) and the last end (2038-01-01) of an ad group (doc 1843314887930946). A campaign',
      'returned with another status or budget than asked is unknown, not success: read it back. Not',
      'confirmed: whether a repeated request_id is answered with 40050, and for how long TikTok',
      'remembers it; whether UNSET is accepted from an account that is not approved for the',
      'raising budget (two guides leave the field out); what TikTok does with special_industries',
      'outside the US and Canada.',
    ].join(' '),
  },
  createAdGroup: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1843314887930946',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'Always sent: operation_status, SCHEDULE_START_END with the end, and PLACEMENT_TIKTOK alone. Not',
      'sent, and these two only: marker (it stands in the name) and campaignKind (always feed). The',
      'categories have no field here: TikTok keeps them on the campaign, so the caller must give the',
      'same ones to both; here they decide the targeting mode. TikTok ignores without an error what',
      'does not fit the mode. AUTOMATIC: no age, gender or target asked, 18 and older, or 25 and',
      'older (doc 1847839827327106). Else MANUAL, always with age_groups and gender, and with the two',
      'smart switches off, which let TikTok show ads outside the interests and audiences (doc',
      '1783164662979586). bid_price and conversion_bid_price are averages TikTok aims at, no most for',
      'one click. A cost target for a lead form: doc 1843324592169986. The bid must be lower than the',
      "campaign's budget, and goal, bid and billing event the same in all its ad groups: this request",
      'cannot see either. sales is paid and optimised for loaded landing pages, not for purchases:',
      'that needs a pixel. A start in the past becomes now. Returned with another status, schedule',
      'type, end, bid or targeting mode, it is unknown, not success: read it back. Not confirmed:',
      'whether a restricted category may be AUTOMATIC here (doc 1739381236849665 forbids it, written',
      'for the older paths; MANUAL with five adult groups and GENDER_UNLIMITED is sent); whether a',
      'repeated request_id is answered with 40050, and for how long TikTok remembers it.',
    ].join(' '),
  },
  findTargets: {
    page: 'https://business-api.tiktok.com/portal/docs?id=1761236883355649',
    read: '2026-12-22',
    confirmed: false,
    note: [
      'Places: a POST that only reads, at most 100 results. objective_type and promotion_type are',
      'required and the input names no goal: LEAD_GENERATION for both, the pair of a lead form. New',
      'countries (Bulgaria and Croatia among them) need approval by TikTok. No zip codes: their ids',
      'belong in another field. Interests: /targeting/search/ (doc 1796638342793218), general ones',
      'only, the keyword at most 100 characters and taken for English; the path has no field for a',
      'country, so country is not used there. Not confirmed: what a search that finds nothing answers;',
      'an empty list and null are both read as none.',
    ].join(' '),
  },
};
