// Q41.1004: what is known about each operation, by its name (manager operations as
// `manager.<name>`, the hook as `leadHook`). Each operation brings its own entry.
interface WireNote {
  /** The vendor's documentation page. */
  page: string;
  /** Day the page was read (YYYY-MM-DD). */
  read: string;
  confirmed: boolean;
  note: string;
}

const DOC = 'https://learn.microsoft.com/en-us/linkedin/marketing/';
const VIEW = '?view=li-lms-2026-11';
const ACCOUNTS = `${DOC}integrations/ads/account-structure/create-and-manage-accounts${VIEW}`;
const CAMPAIGNS = `${DOC}integrations/ads/account-structure/create-and-manage-campaigns${VIEW}`;
const CAMPAIGN_GROUPS = `${DOC}integrations/ads/account-structure/create-and-manage-campaign-groups${VIEW}`;
const CREATIVES = `${DOC}integrations/ads/account-structure/create-and-manage-creatives${VIEW}`;
const TARGETING = `${DOC}integrations/ads/advertising-targeting/ads-targeting${VIEW}`;
const REPORTING = `${DOC}integrations/ads-reporting/ads-reporting${VIEW}`;
const IMAGES = `${DOC}community-management/shares/images-api${VIEW}`;
const UPLOADS = `${DOC}community-management/shares/vector-asset-api${VIEW}`;
const LEADS = `${DOC}lead-sync/leadsync${VIEW}`;
const CONVERSIONS = `${DOC}integrations/ads-reporting/conversions-api${VIEW}`;
const WEBHOOKS = `https://learn.microsoft.com/en-us/linkedin/shared/api-guide/webhook-validation${VIEW}`;
const PAGE_ROLES = `${DOC}community-management/organizations/organization-access-control-by-role${VIEW}`;
const TRACKING = `${DOC}integrations/ads-reporting/conversion-tracking${VIEW}`;
const LOOKUP = `${DOC}community-management/organizations/organization-lookup-api${VIEW}`;

export const WIRE_NOTES: Record<string, WireNote> = {
  listAccounts: {
    page: ACCOUNTS,
    read: '2026-12-22',
    confirmed: true,
    note: 'Business accounts, active and closed, 100 a page; test accounts come too. LinkedIn gives no time zone and no cap: budget days and figures are in UTC.',
  },
  getAccount: {
    page: ACCOUNTS,
    read: '2026-12-22',
    confirmed: true,
    note: 'The account of the context, read as in listAccounts.',
  },
  listIdentities: {
    page: PAGE_ROLES,
    read: '2026-12-22',
    confirmed: true,
    note: 'LinkedIn names no greatest count, so 100 rows a page are asked for and not promised, and an organization can come again on a later page. The answer has no names (name is the id), and brand pages (urn:li:organizationBrand) are left out, because we send urn:li:organization only. An older form of the organization URN is read too, although no page shows it for page roles. This page answers 401 "Malformed requests" for wrong fields too: it stays class auth, so it need not mean that the token is bad.',
  },
  listObjects: {
    page: CAMPAIGNS,
    read: '2026-12-22',
    confirmed: true,
    note: 'A campaign is a campaign group, an ad group a LinkedIn campaign, an ad a creative; 100 a page, every status but REMOVED. An unknown status is active, a budget in another currency or with too many decimals null. The landing address of an ad is not in a list. An answer may have 8,388,608 bytes, because LinkedIn campaigns with long targeting can fill more than 1,048,576 with one page.',
  },
  getObject: {
    page: CREATIVES,
    read: '2026-12-22',
    confirmed: true,
    note: 'Not found is null. LinkedIn says that some restricted interfaces of its ads answer 404 too. An answer about another object than the one asked for is class unknown. The landing address comes only here, for an ad.',
  },
  findByMarker: {
    page: CAMPAIGNS,
    read: '2026-12-22',
    confirmed: true,
    note: 'The pages of listObjects, newest first, kept when the name ends with the marker: read them to the end before "not there". The search by name is not used, because no page says whether it finds a part of a name and creatives have none.',
  },
  findTargets: {
    page: TARGETING,
    read: '2026-12-22',
    confirmed: false,
    note: 'At most 100 rows, with English names. country is not sent and does not filter: LinkedIn has no parameter for it. Job functions, seniorities and firm sizes have no search at LinkedIn, so the whole facet is asked for and the names are filtered here. No finder is documented for audiences (audienceMatchingSegments), nor for places without a query: the request is sent all the same, and a refusal by LinkedIn is an error.',
  },
  readFigures: {
    page: REPORTING,
    read: '2026-12-22',
    confirmed: true,
    note: 'An empty answer is not a cost of 0: it can also mean that the member may not read the account, and days without activity may have no row. LinkedIn keeps daily figures for 6 months; an older day can be a 400 DATE_TOO_EARLY. Days are UTC and both ends count; the day of today is not finished. One request covers 31 days of the account, 7 of campaigns and ad groups, 1 of ads. LinkedIn has no pages and gives at most 15,000 rows, so an answer with as many is class unknown, code truncated. A cost is rounded up to a minor unit for each row, so the sum of the ads can be above the cost of the account; the value of conversions is rounded down. There are no figures of keywords.',
  },
  createCampaign: {
    page: CAMPAIGN_GROUPS,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: the page names neither the status of the answer (201) nor the header of the id (x-restli-id); both are what the page of LinkedIn campaigns says of their create. The campaign group is always a DRAFT, which cannot spend, and has no end and no budget: these, the bid and the targeting stand on the ad group. Negative keywords and requestId are not sent: LinkedIn has no field for them. To start: setStatus active for the campaign, then for its ad groups, then for the ads. A start of today is the instant of the context, which LinkedIn may refuse as DATE_TOO_EARLY when the request arrives later: that is a 400 and creates nothing.',
  },
  createAdGroup: {
    page: CAMPAIGNS,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: CAP_COST_AND_MAXIMIZE_LEADS (target_cost with the goal leads) for the objective LEAD_GENERATION; one page lists it, two leave it out. A refusal is a 400 that creates nothing. paused is sent as DRAFT, which cannot spend and is read back as paused: a draft campaign takes only drafts, so active works only once the campaign itself is active. To start: setStatus active for the campaign, then for its ad groups, then for the ads. The end is 00:00 UTC of the day after endDay. LinkedIn may charge up to 150 % of the daily budget on one day. That the whole run costs not more than its days times the budget is promised only under lifetime pacing (pacingStrategy LIFETIME), which is not sent: do not count on it. Ages are widened to the ranges LinkedIn has. Languages are those LinkedIn has: send the language alone (en), because another region of it (en-GB) throws. A start of today can be refused as DATE_TOO_EARLY, as for createCampaign.',
  },
  createAd: {
    page: CREATIVES,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: no sample of createInline shows distribution (required by the schema of the post; always NONE, so the ad is never a post on the page) or leadgenCallToAction (required for the goal leads). A refusal is a 400 that creates nothing. One image, the first primary text and the first headline are sent; further ones, videos, logos, descriptions, businessName, paths, phone, productIds and requestId are not. The first text is plain: mentions and hashtags are escaped. contact_us, book_now and call_now have no button of their own and are LEARN_MORE.',
  },
  setStatus: {
    page: CAMPAIGNS,
    read: '2026-12-22',
    confirmed: true,
    note: 'removed is PENDING_DELETION, for an ad too. The input does not say whether the object is a draft, so three cases are sent that LinkedIn refuses, with nothing changed. removed on a draft, or on an ad in a draft LinkedIn campaign: the pages ask for DELETE there, which this wire cannot choose; that the refusal is a 400 is likely, not confirmed, and the draft that is left spends nothing. paused or active on an ad group inside a draft campaign: 400; it does not run there. paused on an ad that LinkedIn still reviews: 400; pause its ad group instead. To start: setStatus active for the campaign, then for its ad groups, then for the ads.',
  },
  setBudget: {
    page: CAMPAIGNS,
    read: '2026-12-22',
    confirmed: true,
    note: 'The daily budget of an ad group; the budget of a campaign throws. The smallest budget depends on the audience: below it LinkedIn answers 400 FIELD_VALUE_TOO_LOW and nothing changes.',
  },
  setBid: {
    page: CAMPAIGNS,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: no page shows a patch of costType. The goal is guessed, because the input has none: max_clicks takes the bids of the goals visits, calls and sales, max_conversions and target_cost those of the goal leads. A wrong guess is a 400 (INVALID_CAMPAIGN_CONFIGURATION) with nothing changed; then replace the ad group.',
  },
  setEndDay: {
    page: CAMPAIGNS,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: the nested patch that sends the end without the start; the page shows it for offsitePreferences, not for runSchedule. Nor does a page name the status of the answer for several ad groups: a 200 is read by its entries, and a 204, which names no ad group, is class unknown. When one ad group fails or is missing, the outcome is unknown and field is its id: the others may have the new end, so read them back. About 400 ad groups or more do not fit in one address and throw: send them in parts. The end is 00:00 UTC of the day after endDay. No page shows that a new end alone starts a COMPLETED ad group again.',
  },
  startImageUpload: {
    page: IMAGES,
    read: '2026-12-22',
    confirmed: true,
    note: 'The page of the context owns the image, and the image is listed in the media library of the account. The member needs the administrator or sponsored content role on the page. An answer whose address uploadImage would refuse is class unknown.',
  },
  uploadImage: {
    page: UPLOADS,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: no page shows Content-Type for an image, and none promises that the path of the address holds the id of the image, so use the id that startImageUpload gave. The token goes to uploadUrl: only an address under https://www.linkedin.com/dms-uploads/ is accepted, and the call must not follow a redirect. The answer names the image of the address in the forms seen so far, sp/v2/<id> among them, which no page shows; another form is class unknown. url is not used. Errors are read by their status alone. After the answer LinkedIn can still be processing the image.',
  },
  listLeadForms: {
    page: LEADS,
    read: '2026-12-22',
    confirmed: true,
    note: 'The forms of the account in every state, 100 a page; active is the state PUBLISHED alone. LinkedIn may still be reviewing an active form, or have rejected it. A 401 that says the member is not authorized is class permission.',
  },
  createLeadForm: {
    page: LEADS,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: the state PUBLISHED on creation; the page shows DRAFT, and forbids neither. A refusal is a 4xx that creates nothing. Publishing a draft afterwards would be a gap in the contract: no operation does it. LinkedIn requires a text for after the form, so a fixed English one is sent, with a button to thankYouUrl. The form is English, which campaigns of every language may use. The questions carry our own names, by which listLeads reads them back.',
  },
  listLeads: {
    page: LEADS,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: start and count, which the page does not list as parameters, and the form of submittedAtTimeRange, which it shows only for another endpoint. Nor does it name the order of the leads or say whether the end of the range counts: read again from a little before the last time, and know a lead by its id and its time together, because LinkedIn uses the id again when the same person sends the same form again. formId is filtered here, so a page may be empty and still have a nextCursor. A question of a form made elsewhere comes as question_<id>, and a choice as the ids of its options. No page shows how a question comes back that was left empty: an answer without its text cannot be read. When one lead cannot be read, or belongs to another account, the whole answer is class unknown and none is given. In an error whatever looks like an e-mail address or a phone number is masked. Needs the permission r_marketing_leadgen_automation, and a role of the member on the page too.',
  },
  listConversions: {
    page: CONVERSIONS,
    read: '2026-12-22',
    confirmed: true,
    note: 'The rules of the account that take results through the API and are not disabled: LinkedIn refuses results for a disabled rule. One request without pages, so a cursor throws. Rules of the website tag, and rules another account shares, are left out.',
  },
  createConversion: {
    page: CONVERSIONS,
    read: '2026-12-22',
    confirmed: true,
    note: 'The rule covers only the LinkedIn campaigns that exist at that moment: at most 200, active, paused or draft. Results for later ones are accepted but not counted. LinkedIn may count QUALIFIED_LEAD only for LinkedIn campaigns with the optimisation MAX_QUALIFIED_LEAD, which ours do not use; the page says so of another way of tying them, and nothing of this one. A click counts for 90 days, a view for 30.',
  },
  sendResults: {
    page: CONVERSIONS,
    read: '2026-12-22',
    confirmed: true,
    note: 'At most 300 results: that many of the greatest length fit in the body the gate sends (measured by test/max-results.test.ts); LinkedIn itself takes 5,000. LinkedIn has no field for consent: the wire sends what it is given, so TADC decides first. E-mail address and phone number leave as SHA-256 only, and one without the right form is left out; key, click id and lead id leave as they are, so never build a key from an address or a number. A value in another currency than that of the account is left out, because the input does not give its digits; the result is sent without it. LinkedIn refuses the whole batch for one bad entry: that one is class invalid, each other one class conflict with the code batch_rejected, and can be sent again without it. When the wire refuses every result, elements is empty: do not send it, and give parse an empty 200 to read the reasons. Only a 201 counts as arrived; the page shows no body for it, and none is read. At most 600 requests a minute.',
  },
  'manager.createAccount': {
    page: ACCOUNTS,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: the status of the answer (201); the page names it only for each entry of a batch. LinkedIn has no field for timeZone, country, advertiser (legalName, websiteUrl, trade, street, city, region, postalCode, phone) and billingId: they are not sent, so a payment method has to be added at LinkedIn by hand. The page of identityId is sent as reference. One of 31 currencies, another throws. An account in BRL is billed in USD. The member who signed in owns the account. With development access LinkedIn lets an app create only its one test account, which this wire never asks for. After an unknown outcome look with findAccounts first: LinkedIn has no key against a second account.',
  },
  'manager.findAccounts': {
    page: ACCOUNTS,
    read: '2026-12-22',
    confirmed: true,
    note: 'The request of listAccounts; the marker is compared here, so a page may be empty and still have a nextCursor: read to the end before "not there". The search by name is not used, because the page does not say how it matches. Only active and closed (CANCELED) accounts come: one that closeAccount has sent to PENDING_DELETION does not.',
  },
  'manager.requestIdentity': {
    page: PAGE_ROLES,
    read: '2026-12-22',
    confirmed: true,
    note: 'Asks for the role DIRECT_SPONSORED_CONTENT_POSTER, only for the member who signed in; an administrator of the page then decides at LinkedIn, and identityState tells. This page answers 401 "Malformed requests" for wrong fields too: it stays class auth, so it need not mean that the token is bad. What a second request does is not described: read identityState first.',
  },
  'manager.identityState': {
    page: PAGE_ROLES,
    read: '2026-12-22',
    confirmed: false,
    note: 'Not confirmed: count 500; the page names no greatest count, and LinkedIn may give fewer rows. When the page is not in an answer that has more rows behind it, the result is class unknown, code truncated, never none. Only the role DIRECT_SPONSORED_CONTENT_POSTER is read: an administrator of the page without it is none, although listIdentities shows the page. REJECTED, REVOKED and every new word are none. Both forms of the organization URN are read. Only the rows of the member who signed in count (roleAssignee is urn:li:person:<accountId>, exact text); a row of another person is skipped, and truncated is asked of our rows alone. A row of the role whose roleAssignee is missing, encoded or no person, for whatever page, makes the whole answer class unknown.',
  },
  'manager.closeAccount': {
    page: ACCOUNTS,
    read: '2026-12-22',
    confirmed: true,
    note: 'Only the billing admin of the account may do it. The account is that of the input. PENDING_DELETION starts the deletion and does not finish it. A draft account needs DELETE, which this wire does not send; ours are created active.',
  },
  leadHook: {
    page: WEBHOOKS,
    read: '2026-12-22',
    confirmed: true,
    note: 'One lead a notification, for an account. The same one can come twice: LinkedIn knows it by the lead and occurredAt, which read does not give. The id of a lead comes again when the same person sends the same form again, so an id already known is no reason to skip a notification: read the leads. A lead that was deleted gives an entry without lead ids. The body is not the lead: read it with listLeads. For whoever builds the answer to the challenge of LinkedIn: it is signed with the same secret, over challengeCode alone, so answer only a code that is a UUID. A code that starts with hmacsha256= would give a stranger the signature of any body.',
  },
};

/** The same for each operation of `linkedinAds` (Q41.1586). None is tried against LinkedIn yet. */
export const LINKEDIN_NOTES: Record<string, WireNote> = {
  readState: {
    page: CAMPAIGNS,
    read: '2026-12-23',
    confirmed: false,
    note: 'Not confirmed: that every answer has the status and the schedule; no sample of a COMPLETED LinkedIn campaign is shown. The word is the status as LinkedIn writes it, also one that no page names. The start and the end are epoch milliseconds, the end exclusive, and null when LinkedIn gives none. A member of the schedule that is there and is no whole number above 0 makes the answer class unknown: a doubt is never read as "no end". Not found is null; LinkedIn says that some restricted interfaces of its ads answer 404 too. Only a campaign (campaign group) and an ad group (LinkedIn campaign) have a schedule; another kind throws.',
  },
  setRun: {
    page: CAMPAIGNS,
    read: '2026-12-23',
    confirmed: false,
    note: 'Not confirmed: the schedule without the status, which the page shows only together, to start a COMPLETED LinkedIn campaign again; and whether LinkedIn takes a start that has passed for one that runs: the page calls the start immutable, the page of errors shows DATE_TOO_EARLY and DATE_IMMUTABLE_WHEN_PASSED, a 400 with nothing changed. Send the start that readState gave, unchanged. startAgain sends the status ACTIVE and so starts a paused ad group too: only the caller knows whether COMPLETED hides a pause. Without startAgain no status is sent, but a later end alone may bring back an ad group that is ACTIVE and stopped only because its end was reached (CAMPAIGN_END_DATE_HOLD): treat each call as one that can start spending. The end is 00:00 UTC of the day after endDay; an end that is over, or not after the start, throws.',
  },
  setGroupTotal: {
    page: CAMPAIGN_GROUPS,
    read: '2026-12-23',
    confirmed: false,
    note: 'Nothing sends it but the live check (Q41.1595): no limit may count on it. Not confirmed: the schedule in an update of a campaign group; the page shows the total alone and says that the end is required when a total is set. Nor does a page say what a total below the amount already spent does, whether the end can be moved later, or what the smallest total is. In an account of type ENTERPRISE only name and status can be changed. The total covers all LinkedIn campaigns of the group, for its whole run. The end is 00:00 UTC of the day after endDay, and when it comes the whole group stops. A later end or a higher total may start a group again that stopped at the old one.',
  },
  deleteDraft: {
    page: CAMPAIGNS,
    read: '2026-12-23',
    confirmed: false,
    note: 'Not confirmed: the status of the answer (204) for the deletion of each kind; the pages name it below the updates and deletions together. LinkedIn deletes this way only a DRAFT campaign group or LinkedIn campaign, and a creative that is a draft, is in a draft LinkedIn campaign or is a video that failed; for anything else it is setStatus removed, and the refusal here is expected to be a 4xx with nothing changed. The header X-RestLi-Method DELETE goes with a creative alone, as the page of creatives asks. No page says whether a group with LinkedIn campaigns in it can be deleted, or what a second deletion answers.',
  },
  imageState: {
    page: IMAGES,
    read: '2026-12-23',
    confirmed: false,
    note: 'Not confirmed: the URN encoded in the path, for the sample of a single image writes it plain and only the other samples of the page encode it; that every answer has a status: the schema calls it optional, and an answer without it is class unknown. AVAILABLE is ready and PROCESSING_FAILED is failed; PROCESSING, WAITING_UPLOAD and every other word are waiting, so a caller must give up after a time of its own. The member needs the role on the page that owns the image.',
  },
  tieConversion: {
    page: TRACKING,
    read: '2026-12-23',
    confirmed: false,
    note: 'Not confirmed: what a second PUT of the same pair answers, which refusals there are, and whether a rule or a LinkedIn campaign of another account is refused. The key of the path and the body name the same two. No account stands in the request: the caller must know that both belong to the account it means. Only a 204 is success.',
  },
  pageNames: {
    page: LOOKUP,
    read: '2026-12-23',
    confirmed: false,
    note: 'Not confirmed: the limit of ids in one request (50 is ours), and how an id that does not exist or is not active comes back; the sample shows results by id, statuses and errors, and only results is read. The page does not say whether localizedName is always there: a Page without it is left out. Its permissions table names rw_organization_admin and r_compliance, although the lookup needs no administrator: whether our permissions are enough is open.',
  },
};
