// What a caller must know about each operation and the contract does not say (Q41.603, Q41.628).
// The long form, with every page, is docs/research/advertising-wire-google.md. The conformance test
// compares these notes with the fixtures.
import { IMAGE_LIMITS } from './media.ts';
import { MAX_RESULTS } from './results.ts';

interface WireNote {
  /** The page of Google the operation rests on most, and the day it was read. */
  page: string;
  read: string;
  /**
   * True only when Google's pages show every shape of the operation's fixtures. No page shows a whole
   * error as REST sends it, so none is true before a live check; what else is open says the note.
   */
  confirmed: boolean;
  note: string;
}

const ADS = 'https://developers.google.com/google-ads/api';
const DATA = 'https://developers.google.com/data-manager/api';

const open = (page: string, ...sentences: readonly string[]): WireNote => ({
  page,
  read: '2026-12-22',
  confirmed: false,
  note: sentences.join(' '),
});

/** What Google bills besides the cost it reports, by its help page alone (C22). */
const SURCHARGES =
  'Google bills surcharges for ads that are served in some countries, once at the end of each month, on top of the advertising cost and on top of the account budget, plus any taxes such as VAT: with a budget of 100 EUR and 5 EUR of fees for Austria the bill is 105 EUR. The rates: Austria 5 %, United Kingdom 2 %, Spain 3 %, France 2 % (3 % from 2027-01-01), Italy 2.5 % (3 % from 2027-01-01), Turkey 4.5 % (2.25 % from 2027-01-01); India and Canada no longer (https://support.google.com/google-ads/answer/9750227, read 2026-12-24). With prepayment the surcharges may be charged after a payment is fully spent and are then taken from the next prepayment, so less of that one is left for ads. Any tax that applies (VAT, sales tax) comes on top of cost and surcharges alike (the same page). For a surcharge it counts where an ad is served, not where the advertiser is, and a campaign that does not name such a country can be served there too: that `PRESENCE` keeps Performance Max and Demand Gen in the chosen places is not confirmed (OP5). Taxes in the United States go by the billing address of the customer and are charged at the end of every month, sales tax of Washington since 2026-01-01 (https://support.google.com/google-ads/answer/2375370, read 2026-12-24).';

/** What a caller of an amount or an end day at Google must do (part 41, 4.2). */
const PLANNING =
  'Plan daily budgets with `largestMovableDaily` of `@erp/ads`, not with `largestDaily`: with the larger one the guard refuses later moves of the end day. When a cut of the budget or a nearer end day is refused, pause the campaign.';

/** By the name of the operation; `getAccount` also has what holds for all of them. */
export const WIRE_NOTES: Readonly<Record<string, WireNote>> = {
  // ---------- accounts ----------

  listAccounts: open(
    `${ADS}/docs/account-management/listing-accounts`,
    'The first page is always empty: follow `nextCursor` until it is null, also when `items` is empty.',
    'Each call is one request: first the numbers, then each account by itself, and after a manager the accounts below it, 500 at a time.',
    'The accounts are asked with themselves as login, so `managerId` of the context is not used.',
    'An account reached directly and through a manager, or through two, comes once for each with another `managerId`: the caller joins them.',
    'An account that answers with class `permission` or `notFound` (a closed one, say) is left out without a word.',
    'That also holds for a fault that is not of one account (`MISSING_TOS`, `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`): the list can then end empty and without an error.',
    'When a later page below a manager fails that way, the rest of that manager is left out.',
    'One account without currency or time zone makes its whole page an error of class `unknown`.',
  ),
  getAccount: open(
    `${ADS}/fields/v26/customer`,
    '`payable` and `cap` are always null: Google does not say them here.',
    '`usable` is false for a manager account and for every status but `ENABLED`; an account without a name has its number as name.',
    'A new account answers `authenticationError.CUSTOMER_NOT_FOUND` (class `notFound`) for about five minutes.',
    'For all operations: a refusal is class `invalid`, outcome `not_applied`, its code in small letters with `_`; `build` then makes a harmless read, so it costs one request. Codes of Google Ads read `<group>.<CODE>`, those of Data Manager are its reason in capitals.',
    'For all operations: a text of the input that begins like `customers/5` makes `accountOf` throw, so that request is not sent.',
    'For all operations: a text of the input that holds `{{secret:`, the beginning of a placeholder for a credential, is refused with `text_not_valid` and its field; a keyword and a result are refused alone.',
    'For all operations with an amount: `currencyDigits` of the context must be the digits of its `currency` in `packages/money` (HUF 0, not the 2 of ISO 4217), and a currency not in its table is refused like wrong digits: then `build` throws a `TypeError` and `parse` answers class `unknown`.',
    'Corrections to the table of errors in design 14.2:',
    '`auth` is every `authenticationError` but `CUSTOMER_NOT_FOUND`;',
    '`permission` is every `authorizationError`, `resourceAccessDeniedError` and `notAllowlistedError`, other 403, `LEAD_FORM_MISSING_AGREEMENT`, `CREATION_DENIED_INELIGIBLE_MCC`, and the terms nobody accepted at Data Manager;',
    '`rate` is also `EXCESSIVE_SHORT_TERM_QUERY_RESOURCE_CONSUMPTION`, other 429, and a conversion that is too new (six hours to wait);',
    '`quota` is also `EXCESSIVE_LONG_TERM_QUERY_RESOURCE_CONSUMPTION`, `TOO_MANY_ACCOUNTS`, `TOO_MANY_ACCOUNTS_AT_MANAGER`, `ACCOUNT_LIMIT`, and the day limit of Data Manager;',
    '`policy` is also `CREATION_DENIED_FOR_POLICY_VIOLATION`, and keywords come with `policyViolationError`;',
    '`billing` is also `INVALID_BILLING_SETUP`, `CANCELED_BILLING_SETUP`, `NOT_AUTHORIZED` and `CANNOT_CREATE_BUDGET_THROUGH_API` of an `accountBudgetProposalError`;',
    '`notFound` is also `idError.NOT_FOUND` and other 404;',
    '`conflict` is also `DUPLICATE_CAMPAIGN_NAME`, `DUPLICATE_ADGROUP_NAME`, `RESOURCE_ALREADY_EXISTS`, `PENDING_UPDATE_PROPOSAL_EXISTS` and other 409;',
    '`transient` is every 5xx, 408, 499 and every `internalError`.',
    'A status 5xx wins over the code; otherwise the code wins over the status.',
  ),

  // ---------- what runs ----------

  listObjects: open(
    `${ADS}/rest/common/search`,
    'A page can be empty and still have a `nextCursor`: ad groups and ads of the whole account come in two turns, first `ad_group` or `ad_group_ad`, then the asset groups of Performance Max.',
    'An asset group is listed twice, as the ad group `g<number>` and as its one ad `g<number>~ad`; it is one thing.',
    'Campaigns of kinds we never make are listed too (their id ends with `O`), so that all spending is seen; ad groups under such a campaign are read as ordinary ones only.',
    'What is removed, or stands under something removed, is left out without a word.',
    'A status Google adds later reads as `active`.',
    'A budget that is missing or 0 is null: not known, never "cannot spend". An amount is rounded up to our smallest unit.',
    'Keywords come by pages of Google of up to 8 MiB, everything else 500 at a time.',
    'Go on within two hours and with the same input: a page token of Google then ends.',
    'The keywords of an asset group are an empty list, because it has none.',
  ),
  getObject: open(
    `${ADS}/docs/concepts/retrieving-objects`,
    'A campaign is found by its number alone, the part before the first `~`: the answer has its id as it is now, which can differ from the one asked for. Keep the new one.',
    'What was removed, or stands under something removed, is given as `removed`; null means that there is no such object.',
    '`parentId` is checked but not used.',
    'An excluded keyword is null.',
    'Not confirmed: that a removed asset group and the ad of a removed ad group still come back (OP7).',
  ),
  findByMarker: open(
    `${ADS}/docs/query/grammar`,
    'Campaigns and ad groups are found by `[<marker>]` in the name, ads by the marker in the tracking parameters of their address: a person can change both.',
    'Removed ones are given too, as `removed`, so that nobody makes a thing twice.',
    'A page can be empty and still have a `nextCursor`: what only looks like the marker is left out, and the asset groups come in a second turn.',
  ),
  findTargets: open(
    `${ADS}/fields/v26/geo_target_constant`,
    'A place is found by its English name only.',
    'At most 25 come back, without a sign that there are more.',
    'Interests are only those that Demand Gen takes; today every create refuses them (`target_not_supported`, OP6).',
    'Every other kind is refused with `not_supported`.',
    'A blank `query` gives an empty list; `country` does nothing for an interest.',
  ),

  // ---------- creating ----------

  createCampaign: open(
    `${ADS}/docs/campaigns/search-campaigns/getting-started`,
    'The id is `<campaign>~<budget>~<S, P, D or O>`: number, number of its budget, and kind (search, Performance Max, Demand Gen, other). It changes when a person gives the campaign another budget; the number before the first `~` stays.',
    'Refused: `kind_not_supported` (feed, product), `local_services_not_supported` (paid per lead), `political_not_supported`, `places_required` (none would mean worldwide), `radius_not_supported` (on another kind than search, or excluded: Google does not list it for Performance Max, and for Demand Gen it is only not confirmed), `target_not_supported` (every target, interests on Demand Gen too, OP6), `age_not_supported` (another step than Google has: from 18, 25, 35, 45, 55, 65; to 24, 34, 44, 54, 64), `language_not_supported`, `bid_not_supported` (`max_clicks` on Performance Max, or an amount the strategy does not use), `keyword_not_supported` (excluded keywords on Demand Gen, OP19), `keyword_not_valid`, `amount_too_small`.',
    'An amount is sent as a whole number of what Google bills at least, rounded down (JOD and TND 0.01, RSD 1); below that it is refused with `amount_too_small`.',
    'Left out without a word: every language on search, because Google matches by itself there; on Performance Max a language does not hold on Google Search.',
    'Ages and gender of Demand Gen are checked here but sent with the ad group: until that exists the campaign does not have them.',
    'An age limit leaves out people whose age Google does not know, also a lowest age of 18, and a gender limit those of unknown gender: the ads reach fewer people than the limit names, not more.',
    'Until the server holds a table of surcharge rates (see `readFigures`), a managed campaign names places in the United States only: the wire does not know the country of a place, so the binding (TADG2) refuses any other on create and on change.',
    PLANNING,
    '`goal`, `requestId` and the categories housing, employment and credit are not sent; for these Google may answer `campaignError.HEC_AGREEMENT_REQUIRED`.',
    'A repeated request is class `conflict` while the first campaign has its name, and makes a second one when a person has changed it: look with `findByMarker` first.',
    'Demand Gen has a lowest budget of about 5 USD a day. A radius under 1 km or over 800 km is refused by Google, not here.',
    'Not confirmed: `PRESENCE`, only people in the place, on Performance Max and Demand Gen (OP5); ages and gender on search (OP9); two of the automatic settings of Performance Max. When Google refuses one, no campaign is made and the limit is never dropped.',
  ),
  createAdGroup: open(
    `${ADS}/docs/campaigns/create-ad-groups`,
    'Refused: `asset_group_needs_ad` (Performance Max: use `googleAds.createAssetGroup`), `kind_not_supported`, `target_not_supported` (every target, OP6), `age_not_supported`.',
    'Not sent, because the campaign has them: places, languages, bid and end. They are not compared with the campaign.',
    'Ages and gender are sent as exclusions, on search too, where the campaign has its own: an ad group can only narrow them.',
    '`requestId` is not sent: look with `findByMarker` before a repeat.',
    'On Demand Gen the ad group runs on all channels of Google, its display network included.',
    'An age limit leaves out people of unknown age, a gender limit those of unknown gender.',
    'Not confirmed: ages and gender on search (OP9); when Google refuses one, no ad group is made. Nor that Google keeps to the chosen ages and gender on Demand Gen (`optimizedTargetingEnabled` false, OP18), so do not promise an exact audience.',
  ),
  createAd: open(
    `${ADS}/docs/responsive-search-ads/create-responsive-search-ads`,
    'Refused: `asset_group_needs_ad` (Performance Max: use `googleAds.createAssetGroup`), `kind_not_supported`, `lead_form_not_supported` and `phone_not_supported` (Google links neither to Demand Gen), `ad_not_complete` (too few or too many parts, or an image of a ratio without a place, such as 16:9), `text_not_valid` (a text with `{{secret:`).',
    'Left out without a word on search: name, business name, button, images, logos, videos, long headlines, primary texts and product ids. On Demand Gen: paths, videos, long headlines, primary texts and product ids.',
    'Text length is not checked: Google decides.',
    'A lead form is linked to the whole campaign, a phone number to the ad group. Google shows a lead form only with a bid for conversions.',
    'With one of the two, an error with outcome `unknown` can mean that the ad is there and only the link is missing: read back by the marker.',
    'A repeated request makes the call asset again, so an ad group can get the same number twice. `requestId` is not sent.',
    'Only parameters that begin with `utm_` go into the suffix, and the marker must stand in one of them.',
    'Not confirmed: the form of a partial failure (OP14), the code for a link that is there already (OP1), the national form of the phone number. Another form at Google gives an error, never a success.',
  ),
  createKeywords: open(
    `${ADS}/docs/targeting/criteria`,
    'A text with more than 80 characters or 10 words, or one that begins like `customers/5` or holds `{{secret:`, is not sent and gets `keyword_not_valid`; the others go on.',
    'An asset group has no keywords: `not_supported`.',
    '`field` of an error counts the texts that were sent, not those of the input.',
    'Not confirmed: what Google answers for a keyword that is there already.',
  ),
  addNegativeKeywords: open(
    `${ADS}/docs/targeting/criteria`,
    'Always phrase match, on the whole campaign.',
    'Refused on Demand Gen with `keyword_not_supported`: Google has excluded keywords there on the account only (OP19).',
    'A text with more than 80 characters or 10 words, or one that begins like `customers/5` or holds `{{secret:`, is not sent and gets `keyword_not_valid`; the others go on.',
    'No id comes back, and there is no operation to take one away.',
  ),

  // ---------- changing ----------

  setStatus: open(
    `${ADS}/rest/common/mutate`,
    'Removing is final, and the budget of a removed campaign stays.',
    'The ad of an asset group is the asset group: changing one changes the other.',
    'The last asset group of a campaign cannot be removed (`assetGroupError.CANNOT_REMOVE_ALL_ASSET_GROUPS_FROM_CAMPAIGN`, class `invalid`): add another active one first, or pause or remove the campaign.',
    'Whoever must stop the ads for certain pauses the campaign. Not confirmed: whether the last asset group can be paused.',
    '`parentId` is not read.',
  ),
  setBudget: open(
    `${ADS}/docs/campaigns/budgets/assign-budgets`,
    'A budget that several campaigns share changes for all of them, and the id does not say so: look at `sharedBudgetId` first.',
    'The campaign is tied to the budget in its id again. When a person had given it another one, Google does not count what was spent on that: 10 spent and then a budget of 11 can cost 21 on that day.',
    PLANNING,
    'On one day Google can spend more than the daily amount, in a month at most 30.4 times the amount.',
    'An ad group, and a campaign id without a budget (`~0~`), are a `TypeError`.',
    'An amount is sent as a whole number of what Google bills at least, rounded down (JOD and TND 0.01, RSD 1); below that it is refused with `amount_too_small`.',
    'Not confirmed: that Google accepts the budget the campaign has already (OP3). If not, nothing has changed and the error says `not_applied`.',
  ),
  setEndDay: open(
    `${ADS}/docs/campaigns/create-campaigns`,
    'The end is on the campaign, at 23:59:59 of that day in the time zone of the account; `adGroupIds` is not read.',
    PLANNING,
    'Google refuses a day in the past, and may refuse to change a campaign that has ended.',
  ),
  setBid: open(
    `${ADS}/docs/campaigns/bidding/strategy-types`,
    'Refused: `not_supported` for an ad group and for a campaign of a kind we never make, `bid_not_supported` for `max_clicks` on Performance Max and for an amount the strategy does not use.',
    'An amount is sent as a whole number of what Google bills at least, rounded down (JOD and TND 0.01, RSD 1); below that it is refused with `amount_too_small`.',
    'No amount clears the old one: `max_clicks` without `maxClickMinor` removes an old most for one click, and a change of strategy leaves the limit of the old one behind. Send a limit again to keep it.',
    'Not confirmed: `max_clicks` without an amount, and `max_conversions` on Demand Gen.',
  ),
  setAccountCap: open(
    `${ADS}/docs/billing/account-budgets`,
    'Always refused with `needs_account_budget`: Google limits an account only through an account budget, and this input names none.',
    '`googleAds.readAccountBudget` and `googleAds.accountCapFor` do the work, only with monthly invoicing. Without it there is no cap at Google, and our own guard is the only one.',
  ),
  uploadImage: open(
    `${ADS}/docs/assets/working-with-assets`,
    `By bytes only: \`url\` and \`uploadUrl\` are not read. More than ${IMAGE_LIMITS.maxBytes} bytes are refused with \`image_too_large\` (\`IMAGE_LIMITS\`).`,
    'A repeated upload is harmless: Google keeps the same image once, gives the same id and drops the new name. An image can never be removed.',
    'Not checked here: type, size in pixels and side ratio, which Google checks when the image is used, and the 150 KB of a Demand Gen logo.',
  ),

  // ---------- figures ----------

  readFigures: open(
    `${ADS}/docs/reporting/zero-metrics`,
    'Pages of up to 8 MiB. A page can be empty and still have a `nextCursor`: for `ad_group` and `ad` the asset groups of Performance Max come in a second turn.',
    'Ask for fewer than 31 days at once: more than 100 is a `TypeError`, and Google has `queryError.DATE_RANGE_TOO_WIDE` for 31 and more without saying where it applies.',
    'A day without a row is a zero; a row without its cost makes the page an error of class `unknown`, never a 0.',
    'Earlier days still change (costs, conversions): read them again.',
    'Days are those of the time zone of the account. `leads` can be a fraction and counts on the day of the click.',
    'Keywords add up to less than their ad group, because Google lists only those that were shown. Never add up two levels.',
    'What was removed is in it, because it has cost money. A manager account has no figures.',
    'A cost is rounded up to our smallest unit, the value of conversions half up.',
    SURCHARGES,
    'The page names the invoice and "Transactions" as the places that show the surcharges and says nothing of the cost in reports, so count on a bill that is higher than these figures.',
    'Spending by the country an ad was served in is not in these figures. Google has it in `user_location_view` (`country_criterion_id`, `targeting_location`, `metrics.cost_micros`; https://developers.google.com/google-ads/api/fields/v26/user_location_view, read 2026-12-25), which this wire does not read yet.',
  ),
  readSearchTerms: open(
    `${ADS}/fields/v26/search_term_view`,
    'Never the whole spending: Google leaves out rare terms, and those of Performance Max are in another report without an ad group (C18).',
    'The same words can come once for each ad group and once for each page: the caller adds them up.',
    'Pages of up to 8 MiB. A page of 10,000 very long terms may pass that and then fails visibly at the gate: ask for fewer days.',
    'The terms of a day are ready 6 to 23 hours after it ends.',
  ),

  // ---------- leads ----------

  listLeadForms: open(
    `${ADS}/fields/v26/asset`,
    '`active` is always true: a form at Google has no status and cannot be removed. Whether it runs depends on its link to a campaign.',
    'A form without a name has its headline as name.',
  ),
  createLeadForm: open(
    `${ADS}/reference/rpc/v26/LeadFormAsset`,
    'Google wants a business name and a call line that the input lacks: the business name is `name` without the marker, cut to 25 characters at a word, and the call line is `headline` cut to 30. So `name` must read like the business. The button is "Learn more".',
    'The question `message` is refused with `field_not_supported`.',
    'A person must first accept the terms for lead forms in the account, once and by hand; until then `assetError.LEAD_FORM_MISSING_AGREEMENT`, class `permission`.',
    'The request holds the key of the form in its body: never log it. An empty key is a `TypeError`.',
    'With `notify` an error has class, code and field of Google, but a message of ours, because Google can repeat the key in any spelling; a code or field that could hold a part of it is left out.',
    'A form cannot be removed, and its questions cannot be changed later. `googleAds.linkCampaignAssets` or `createAd` puts it on a campaign.',
    'Not confirmed: that the thank-you address works as the address of the button, and the longest business name and description.',
  ),
  listLeads: open(
    `${ADS}/fields/v26/lead_form_submission_data`,
    'Leads are made only from this list, never from the id of a notification: no page says that `lead_id` of the notification is `id` here, nor that its `form_id` is `formId` (OP21).',
    'Google keeps a lead for 60 days. An older `from` is moved up without a word.',
    'Whole days in the time zone of the account are compared, so leads from some hours before `from` can come: know a lead by its id.',
    'Keep `from` and `now` the same through all pages of one list. Pages of up to 8 MiB.',
    'One lead that cannot be read makes its page an error, so that none is lost without a word.',
    'A lead of Performance Max has no ad group. `test` is always false: test leads come only as notifications.',
    'Not confirmed: the condition on the time (OP16).',
  ),
  leadHook: open(
    'https://developers.google.com/google-ads/webhook/docs/implementation',
    'A notification is only a bell: make the lead from `listLeads`. Whether its id is the same there is not confirmed (OP21), and an id that never comes there makes nothing.',
    '`read` does not look at the key: ask `verify` first. The key in the body is the only proof, because Google signs nothing.',
    'Find the form by the address that was called and its key, too, not by `routeId` alone.',
    'A test notification reads like a real one; `listLeads` never has its lead.',
    'A body over 262144 bytes gives false and null.',
    'Never answer 4XX for a fault of ours: Google repeats only after a 5XX. The same lead can be notified more than once.',
  ),

  // ---------- results ----------

  listConversions: open(
    `${ADS}/fields/v26/conversion_action`,
    'Only conversions for uploaded clicks that are switched on and belong to this account. Those of a manager that tracks for it are left out, because results sent to them under this account are refused (C12).',
  ),
  createConversion: open(
    `${ADS}/docs/conversions/getting-started`,
    'A new conversion takes no results for about six hours: `sendResults` then answers class `rate` with that time to wait.',
    '`qualified` counts for the bidding of the campaigns that use the goals of the account, `won` does not, or one person would count twice.',
    'The name is unique in the account: a repeat is class `conflict`, so look with `listConversions`.',
    'When another account tracks conversions for this one, Google wants the conversion made there; this operation cannot see that.',
  ),
  sendResults: open(
    `${DATA}/devguides/concepts/understand-errors`,
    '200 means accepted, not counted: Google works on the results later, and the wire cannot ask what became of them.',
    `At most ${MAX_RESULTS} results in one request (\`maxResults\`), shown by the test \`measured: the largest sendResults body fits the gate\`; more is a \`TypeError\`.`,
    'One wrong result keeps all others back. The wrong one has its own error; each other has `not_processed`, class `rate`, outcome `not_applied`: send those again without it. A second fault can show only then.',
    'A `TypeError` for the whole request: an empty `key`, an unknown `kind`, an `at` that is no instant, a `valueMinor` that is negative or no whole number. Never pass such a result.',
    'Refused one by one, not sent: `not_supported` (`lost`), `too_old` (over 90 days), `in_future`, `no_match_key`, `click_id_too_long` (over 200), `key_too_long` (over 100), `currency_not_valid` (also a code that `packages/money` does not know), `text_not_valid` (a `key` that begins like `customers/5` or holds `{{secret:`).',
    '`key` and click ids are sent exactly as given: never put an e-mail address or a phone number in them. Keep a key within 64 characters, the number Google names for a website tag.',
    'A click id that holds an e-mail address or a sign no click id of Google has, reads like `customers/5`, or is nothing but a phone number, is not used: the next one counts, or the hashes do.',
    'E-mail and phone go out only as hashes, and only without a click id; a phone without `+` and a country is left out. The lead id of Google is no match key.',
    'The same `key` again changes value and currency of the first result and does not count twice. Nothing can be taken back.',
    'With unknown consent nothing is said about it, and the setting of the account counts; Google advises "denied".',
    'Needs the second scope of the sign-in, `https://www.googleapis.com/auth/datamanager`. The limits, 300 requests a minute and 100000 a day, are those of our whole project.',
    'A 409 `ABORTED` is class `conflict`, but Google says that it may be sent again.',
    'Terms nobody accepted in the account are class `permission`, a conversion that is only hours old is class `rate`.',
  ),

  // ---------- our manager account ----------

  'manager.createAccount': open(
    `${ADS}/docs/account-management/create-account`,
    'A repeated request makes a second account. After outcome `unknown` look with `manager.findAccounts`; when that is empty, look again some minutes later, because no page says how soon a new account is listed.',
    'Only name, currency and time zone are sent. Country, address, website, phone, `trade`, `identityId` and `billingId` are not: Google has no field for them here, so the way to pay is set up elsewhere.',
    'Currency and time zone can never be changed.',
    'Only for a manager account that has spent more than 1000 USD, and not at the Explorer access level.',
    'For about five minutes the new account answers class `notFound`.',
  ),
  'manager.findAccounts': open(
    `${ADS}/fields/v26/customer_client`,
    'All accounts below our manager on every level, without managers; closed and suspended ones too, with `usable` false.',
    'With a marker only names that end with it are given, as `manager.createAccount` writes them: an account that a person renamed is not found.',
    'An empty list right after creating is no proof that no account was made.',
    'A page can be empty and still have a `nextCursor`.',
  ),
  'manager.closeAccount': open(
    `${ADS}/fields/v26/customer`,
    'Always refused with `not_supported`: the state of an account can only be read. Ending our link instead would leave it running where we cannot stop it.',
    'Closing is staff work in the web interface of Google. Pause the campaigns first.',
  ),

  // ---------- what only Google has ----------

  'googleAds.createAssetGroup': open(
    `${ADS}/performance-max/asset-groups`,
    'Ad group and ad of Performance Max in one request, all or nothing. It gives both ids, `g<number>` and `g<number>~ad`.',
    'Refused: `ad_not_complete` (3 to 15 headlines, 1 to 5 long ones, 2 to 5 descriptions with one of at most 60 characters, 1 to 20 images each of 1.91:1 and 1:1, at most 20 of 4:5, 1 to 5 square logos, a business name; what stands twice counts once; no 9:16 and no 16:9), `link_separately` (a lead form or phone: use `googleAds.linkCampaignAssets`), `target_not_supported` (every target).',
    'Not sent and not checked, because the campaign has them: the other targeting, bid, days, goal and categories. Left out without a word: button, videos, primary texts, product ids and the name of the ad.',
    'It runs only when both statuses are `active`. Text length is not checked otherwise. `requestId` is not sent.',
  ),
  'googleAds.linkCampaignAssets': open(
    `${ADS}/docs/assets/working-with-assets`,
    'For Performance Max only: on Demand Gen refused with `lead_form_not_supported` or `phone_not_supported`, on search a `TypeError`, because `createAd` links there.',
    'A link that is there already is success.',
    'A repeated request makes the call asset again, so a campaign can get the same number twice.',
    'An error with outcome `unknown` can mean that one of the two links is there.',
    'Google shows a lead form only with a bid for conversions.',
    'Not confirmed: the code for a link that is there already (OP1), the form of a partial failure (OP14).',
  ),
  'googleAds.accountCapFor': open(
    `${ADS}/docs/billing/account-budgets`,
    'It only proposes: Google reviews a proposal, usually within an hour, and until then the old limit holds. `{ ok: true }` means proposed, not in force. Nothing may rely on it.',
    'It needs monthly invoicing, and does not work at the Explorer access level.',
    '`spentMinor` comes only from `googleAds.readAccountBudget`, never from the figures; for a first budget (`accountBudgetId` null) it is 0. A value that is too high raises the cap.',
    'Read the budget again after the approval and compare `limitMinor` less `spentMinor` with what was meant: when a credit of Google is larger than `moreMinor`, or than the amount served, up to the credit more can be spent (C14).',
    'While a proposal waits, a second one is class `conflict`.',
    'An amount is sent as a whole number of what Google bills at least, rounded down (JOD and TND 0.01, RSD 1); below that it is refused with `amount_too_small`.',
    SURCHARGES,
    'So this cap does not limit the bill.',
  ),
  'googleAds.readAccountBudget': open(
    `${ADS}/fields/v26/account_budget`,
    'Null means that no approved budget runs now: also without invoicing, and while a first budget waits for approval. A second first budget is then refused by Google.',
    '`limitMinor` less `spentMinor` is what may still be spent; a credit of Google is taken off both (C14). `limitMinor` null: no limit.',
    '`spentMinor` is for `googleAds.accountCapFor` alone, never the cost of the account: `readFigures` gives that.',
    SURCHARGES,
    'So more than `limitMinor` can be billed.',
  ),
};
