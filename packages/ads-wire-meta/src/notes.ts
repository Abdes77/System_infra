// What Meta's pages leave open, and what the server must do or keep in mind because of it (Q41.704).
// One entry per operation. The long form with every page is docs/research/advertising-wire-meta.md.
import type { manager, operations } from './registry.ts';

interface WireNote {
  /** The page of Meta the operation follows first. */
  page: string;
  /** The day it was read. */
  read: string;
  /** false: a request, answer or error of the tests stands on no page, so a live check must show it. */
  confirmed: boolean;
  note: string;
}

const DOCS = 'https://developers.facebook.com';
const M = `${DOCS}/documentation/ads-commerce/marketing-api`;
const GUIDES = `${DOCS}/docs/business-management-apis/business-asset-management/guides`;
const READ = '2026-12-22';

const about = (page: string, confirmed: boolean, ...lines: string[]): WireNote => ({
  page,
  read: READ,
  confirmed,
  note: lines.join(' '),
});

const NOT_ABSENT =
  'The error 100/33 does not prove absence: it can also be a missing right. Only 803 gives null.';
const NO_DECIMALS =
  'CLP, COP, CRC, HUF, IDR, ISK, JPY, KRW, PYG, TWD and VND have no decimals at Meta: where ours has them, the amount is rounded down and read back lower than asked; do not repeat the change for it.';
const REPEATS =
  'Every campaign, ad set and ad needs its own requestId: the key counts in the whole account and is kept for 7 days. An error on a repeat does not prove that nothing was made, so after every unknown outcome look with findByMarker first.';
const BID =
  'What bid_amount counts is contradictory on the pages: one click or result, or 1,000 impressions. The wire sends the amount for one click or result as it is. Compare the price of a click with the cap in a running ad before the bid of a customer is used.';
const PAGE_TOKEN =
  "Needs the Page's own token and the proof made from it, under the same two secret names (PAGE_TOKEN_OPERATIONS).";
const NO_KEY = 'There is no key against repeats.';
const OBJECT_RATE = 'The same object can be changed once in 30 seconds.';

/** One note per operation; the build of the server's binding starts here. */
export const WIRE_NOTES: Readonly<
  Record<keyof typeof operations | keyof typeof manager, WireNote>
> = {
  listAccounts: about(
    `${M}/reference/ad-account`,
    false,
    'The values of user_tasks stand on no page for this list; an account without that member counts as usable.',
    'One account that cannot be read makes the whole page an error.',
  ),
  getAccount: about(
    `${M}/reference/ad-account`,
    false,
    'No page names the unit of amount_spent; it is read in the smallest unit, as spend_cap is.',
    'payable null means that Meta names no way to pay; Meta makes ads without one and does not show them.',
    'Read the account before and after every setAccountCap.',
  ),
  listIdentities: about(
    `${DOCS}/docs/graph-api/reference/user/accounts/`,
    true,
    'Only Pages with the task ADVERTISE. A page of the list can be empty and still have a next one.',
    'No token of a Page is asked for: the server gets those another way.',
  ),
  listObjects: about(
    `${M}/reference/ad-campaign-group`,
    false,
    "The endDay of a campaign is Meta's read-only stop_time, merged from its ad sets. It does not prove that every ad set ends: what really ends a campaign are the end days of its ad sets, so read those.",
    'Archived and deleted objects are not in this list. Under a paused campaign nothing can be told about the review of an ad: it is unknown.',
    'The unit of a budget when it is read stands on no page; it is taken to be the unit it is set in.',
    NO_DECIMALS,
  ),
  getObject: about(
    `${M}/reference/ad-campaign-group`,
    false,
    NOT_ABSENT,
    'TADS must not take an object for removed because of it, and keeps what it knew; TADF2 checks the rights with getAccount and reports the account.',
    "The answer does not say its kind: ask with the kind that belongs to the id. A campaign's endDay is no proof, see listObjects.",
  ),
  findByMarker: about(
    `${M}/reference/ad-account/campaigns`,
    true,
    'Meta has no search by name: read every page of the list until nextCursor is null; an empty page can have a next one.',
    'Archived objects are found, deleted ones never.',
  ),
  findTargets: about(
    `${M}/audiences/reference/targeting-search`,
    false,
    'Places are countries, regions, cities and zips, targets are interests; every other facet throws.',
    'No page shows an answer with interests.',
    'A place of any other type is left out of the answer; one of the four whose id the wire cannot write makes the whole answer an error.',
  ),
  readFigures: about(
    `${M}/reference/ad-account/insights`,
    false,
    "The level account holds everything that was spent, below it Meta leaves deleted objects out: sums of lower levels can be smaller than the account's. Count money at the level account only.",
    'A day without a row is no proof of 0. Figures are estimates, refreshed about every 15 minutes and final after 28 days.',
    'The names of the filters for campaigns and ad sets stand on no page.',
    'What value holds when windows are named is not said; clicks are clicks on links.',
  ),
  createCampaign: about(
    `${M}/reference/ad-account/campaigns`,
    false,
    REPEATS,
    "The endDay is checked but not sent: a campaign has no end of its own at Meta, only its ad sets' own.",
    'The wire sends the budget here and never on an ad set. One day may cost up to 75 % more than the daily budget, a week never more than 7 times.',
    NO_DECIMALS,
    'sales runs as traffic to the website, as visits does.',
  ),
  createAdGroup: about(
    `${M}/reference/ad-campaign`,
    false,
    REPEATS,
    'Europe: an ad set shown in AT, BE, BG, HR, CY, CZ, DK, EE, FI, FR, DE, GR, HU, IE, IT, LV, LT, LU, MT, NL, PL, PT, RO, SK, SI, ES, SE, AX, GF, GP, MF, MQ, RE or YT needs a beneficiary and a payor.',
    'The wire does not send them. Before the first such ad set TADF2 sets both defaults of the account, always both together (default_dsa_beneficiary the customer, default_dsa_payor us in managed accounts); no operation of the wire does it. Without them Meta refuses with 100/3858079 or 100/3858081, or later the ad with 3858152.',
    'Singapore, Taiwan, Thailand, Australia, Malaysia and Brazil: Meta first verifies the persons by hand (3858634, 3858636).',
    BID,
    'A radius place beside other places can be refused (100/1815946): Meta advises one for each.',
    'With a special category Meta wants at least 25 km around a city and takes only interests it approved. A city place therefore throws: use a radius place of 25 km or more. The wire cannot check the interests.',
    'Hand over the categories of the campaign: the wire cannot see them, and without them it forbids nothing.',
    'Only English, German and French have a known number at Meta. With one language that has no number the limit by language is left out, and more people see the ad.',
    'A city without a radius of its own stands on no page.',
  ),
  createAd: about(
    `${M}/reference/ad-account/ads`,
    false,
    REPEATS,
    'One ad has one headline, one text and one picture or video: make one ad for each variant. A video needs a picture too, its still.',
    'Meta can change ads by itself; the wire opts out of 44 such features. 19 of the switches are names only on the pages: if Meta refuses one, every ad fails, and the error says so.',
    'Music has a switch of its own (asset_feed_spec.audios) that is not sent, because no page shows its form: read a new ad back.',
    'A call number must be of the country the ad is shown in. A phone goes with an image only: with a video the wire throws, because Meta has no place for the web address there and it would be lost in silence.',
    'With a lead form the web address of the input is not sent: Meta fixes the link of such an ad, so only the name holds the marker.',
    'A video must be ready (videoState) first. The ad then waits for the review of Meta.',
    "Meta's guides on leads and calls use the Page's token here, the reference does not ask for it.",
  ),
  setStatus: about(
    `${M}/reference/ad-campaign-group`,
    false,
    'removed is ARCHIVED, because the figures of deleted objects vanish. An account holds at most 100,000 archived campaigns, ad sets and ads each; after that the request fails (1487990).',
    'Nothing archived is set back.',
    OBJECT_RATE,
  ),
  setBudget: about(
    `${M}/get-started/manage-campaigns`,
    false,
    'Only a campaign has a budget here; an ad_group throws.',
    NO_DECIMALS,
    'Count on 4 changes an hour (613/1487632), which Meta names for ad sets.',
    OBJECT_RATE,
  ),
  setEndDay: about(
    `${M}/reference/ad-campaign`,
    false,
    'Meta keeps the end on each ad set: call it once for each ad set of the campaign, with one id in adGroupIds, and count the campaign as changed only when every one succeeded.',
    OBJECT_RATE,
  ),
  setBid: about(
    `${M}/reference/ad-campaign`,
    false,
    BID,
    'An ad set takes a new amount; a campaign only loses its cap. setBid cannot bring a cap back: that needs the amounts of all ad sets in one request, so make a new campaign.',
    'An ad set does not say its goal here: a cap for one click fits only sales and visits.',
    NO_DECIMALS,
  ),
  setAccountCap: about(
    `${M}/reference/ad-account`,
    false,
    'The cap is spentMinor plus moreMinor. Meta refuses a cap below what is spent, so a small moreMinor after an old reading can be refused: read the account again, then repeat.',
    'When a cap is changed, amount_spent goes on; at the first cap of an account it may start again, and the cap then allows too much by the old amount. So always read the account back, and if spentMinor fell, set the cap again with the new one.',
    'A cap works after about 15 minutes. At most 10 changes a day (17/1885172).',
    'An account on prepaid funds cannot have a cap. An account may reset its spending by itself on the 1st of the month, if somebody switched that on.',
    'The smallest cap stands on no page; the wire never sends 0, which means no cap.',
    NO_DECIMALS,
  ),
  uploadImage: about(
    `${M}/reference/ad-account/adimages`,
    false,
    'Meta takes no link: hand over the bytes, about 4.7 MB at most, because the whole request may have 6,291,456 bytes.',
    'The id is the hash of the image, so a repeat does no harm. That Meta takes a name stands on no page.',
  ),
  uploadVideo: about(
    `${M}/reference/ad-account/advideos`,
    false,
    'Meta fetches the video from the link: it must be public and stay open until videoState says ready.',
    NO_KEY,
    "Meta's newer guide has another way in three steps; this one may end.",
  ),
  videoState: about(
    `${M}/guides/videoads/fbvideoads`,
    true,
    'Ask again while it is running. An upload that Meta calls expired is failed: upload it again.',
  ),
  listLeadForms: about(
    `${M}/guides/lead-ads/create`,
    false,
    PAGE_TOKEN,
    'That status can be read stands on no page: a form without it is not active here. Whether archived forms are in the list is not said.',
  ),
  createLeadForm: about(
    `${DOCS}/docs/graph-api/reference/page/leadgen_forms/`,
    false,
    PAGE_TOKEN,
    'The open question has the constant label Message (OPEN_QUESTION_LABEL): a gap in the contract, which has no field for its text or language.',
    'The headline is also the title of the thank-you page, which Meta requires.',
    NO_KEY,
    'After an unknown outcome look for the marker in listLeadForms. A form cannot be deleted.',
  ),
  subscribeLeads: about(
    `${DOCS}/docs/graph-api/reference/page/subscribed_apps/`,
    false,
    PAGE_TOKEN,
    "Meta sends nothing unless our app is subscribed to leadgen in Meta's dashboard too.",
    'Whether it replaces other fields the app is subscribed to is not said, so it is taken to: what is sent is every field that was read and leadgen.',
    'It throws without seen, a clear reading of readPageFields of this Page that is at most 60 seconds old. Ask leadFieldStep first; after an unclear reading nothing is sent.',
    'Several fields go out as text with commas, which a page of Meta shows for the same edge of an Instagram account only.',
  ),
  listLeads: about(
    `${M}/guides/lead-ads/retrieving`,
    false,
    'One form at a time: a formId of null throws.',
    'No field marks a test lead, so test is always false.',
    'The filter by time stands on the page for an ad only, not for a form.',
  ),
  getLead: about(
    `${M}/guides/lead-ads/retrieving`,
    false,
    NOT_ABSENT,
    'TADI must not drop the lead because of it: it tries again and reads the form with listLeads.',
    'No field marks a test lead, so test is always false.',
  ),
  listConversions: about(
    `${M}/reference/ad-account/adspixels`,
    true,
    'Whether a dataset that the business only shares with the account is in the list is not said.',
  ),
  createConversion: about(
    `${M}/reference/ad-account/adspixels`,
    false,
    'An account that has a dataset already is a conflict (6200, 6202): take it from listConversions. One dataset takes every kind of result.',
    "Results of leads may need a dataset that somebody converts by hand in Events Manager. Meta's own way for that, ads_dataset of the business, is open only to apps on its allowlist.",
  ),
  sendResults: about(
    `${DOCS}/documentation/ads-commerce/conversions-api/guides/end-to-end-implementation`,
    false,
    'maxResults is 250, measured by the test "results-size: maxResults is what fits of the longest entry, rounded down to 50" of test/results.test.ts.',
    'A key is 1 to 100 of A-Z, a-z, 0-9, _, :, . and -, and goes out as it is: make it from ids or hashes only. A key with the phone digits of the same result throws; the digits of another person look like any key, and that cannot be proven.',
    'TADC hands over the click id ready as fb.1.<milliseconds>.<fbclid>, with the time it was first seen; a bare one gets the time of the result.',
    'Hand parse the same input and the same ctx.now as build: a later one changes which results count as too old.',
    'After an error of the request each sent result is unknown: Meta may have taken some. Sent again within 48 hours with the same key they count once.',
    'A currency we do not know (BGN) refuses the result: hand it over without value and currency. One we know goes out, also where Meta does not list it for ad accounts (GEL, KZT, MAD): the page of the parameters of server events (conversions-api/parameters/custom-data, read 2026-12-25) asks for any ISO 4217 code, confirmed.',
    'Results of leads may need a dataset converted by hand in Events Manager, see createConversion.',
    'A result with another kind, or with a consent that is neither granted nor unknown, is refused alone (bad_kind, no_consent), and so is one that cannot be read (bad_result).',
    'If every result is refused, the list data in the body is empty: do not send that request. parse still gives each refusal, whatever answer it is handed.',
  ),
  createAccount: about(
    `${M}/reference/business/adaccount`,
    false,
    'end_advertiser and media_agency are always UNFOUND and partner NONE, because another value can never be changed; identityId is not sent.',
    'A currency or zone that Meta does not list, or a currency we do not know (BGN), throws. billingId: null leaves billing out, group:<digits> names an invoice group, other text only asks for our credit line.',
    NO_KEY,
    'After an unknown outcome look for the marker with findAccounts over every page before trying again. By this interface a business makes 5 accounts at most (3979, account_limit), more only by hand.',
    'An account of ours in bad standing or in review blocks new ones (3980).',
    'The user of our token may still need a task at the new account. The guide gives it with assigned_users, which no operation of the wire does: go on only when getAccount answers and says usable.',
  ),
  findAccounts: about(
    `${M}/reference/business/owned_ad_accounts`,
    true,
    'Read every page until nextCursor is null; a page without a hit can have a next one.',
    'Whether an account just made is in the list at once stands on no page: wait and look again before making a second one.',
  ),
  requestIdentity: about(
    `${GUIDES}/pages`,
    false,
    'A Page must belong to a business: a customer whose Page is in none cannot be asked this way.',
    'The token needs the rights pages_manage_metadata and pages_show_list.',
    'ok means that Meta took the request, not that the Page is ours to use: identityState tells.',
    'The error 3944 (conflict) should mean that we have the Page already: ask identityState, not the owner.',
    'What a second request for the same Page answers is not known, and many requests reported as spam lock our business: ask once and remember it.',
  ),
  identityState: about(
    `${M}/reference/business/client_pages`,
    false,
    'That one request can read both lists is unproven, and so are the fields of a waiting request.',
    'Meta may leave out an empty list, so an absent one counts as empty. none alone is no reason to ask again when we remember a request.',
    'Only the first 100 Pages of each list are read: with more, a Page that is not among them is the error list_truncated. Then look for it in listIdentities, over every page: found there it is ours to use, not found there proves nothing.',
    'granted is the right of our business. The user of our token may still need a task at the Page, without which listIdentities does not show it. The guide gives it with assigned_users, which no operation of the wire does.',
    'The guide asks for the token of an admin system user for the waiting requests.',
  ),
};
