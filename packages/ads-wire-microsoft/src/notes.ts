// The notes of all operations in one table. Each file says what its own operations do; what holds for
// a whole service of Microsoft's, and what no file says, is added here.
import { ACCOUNT_NOTES } from './accounts.ts';
import { CALL_NOTES } from './call.ts';
import { CHANGE_NOTES } from './change.ts';
import { CREATE_NOTES } from './create.ts';
import { KEYWORD_NOTES } from './keywords.ts';
import { MANAGER_NOTES } from './manager.ts';
import { MEDIA_NOTES } from './media.ts';
import type { WireNote } from './note.ts';
import { OBJECT_NOTES } from './objects.ts';
import { PLACES_NOTES } from './places-file.ts';
import { REPORT_NOTES } from './report.ts';
import { RESULT_NOTES } from './results.ts';
import { TARGETING_NOTES } from './targeting.ts';

/** One list for each file. A name that stands in two of them is a mistake (conformance.test.ts). */
export const NOTE_LISTS: readonly Readonly<Record<string, WireNote>>[] = [
  ACCOUNT_NOTES,
  OBJECT_NOTES,
  REPORT_NOTES,
  CREATE_NOTES,
  KEYWORD_NOTES,
  CHANGE_NOTES,
  MEDIA_NOTES,
  RESULT_NOTES,
  MANAGER_NOTES,
  TARGETING_NOTES,
  PLACES_NOTES,
  CALL_NOTES,
];

/** Neither of the two downloads asks a service of Microsoft's, and `findTargets` reads no answer. */
const WITHOUT_SERVICE = ['downloadReport', 'placesFile', 'findTargets'];
const CUSTOMER_SERVICE = ['listAccounts', 'getAccount', 'createAccount', 'findAccounts'];

const ERRORS =
  'Errors of the whole request: 401 is auth, 403 permission and 429 rate, whatever the body says. ' +
  'Under any other status the code in the body decides, under 500 too. A code we do not know is ' +
  'transient from 500 on, else invalid. Without a readable error 408 and 500 and above are ' +
  'transient, the others unknown. Code 0 is transient. A good answer with an error in a list that this ' +
  'operation does not have is unreadable.';
const ACCOUNT_IN_HEADER =
  'Refused too: a missing managerId, which goes into the header CustomerId, an id that is not 1 to ' +
  '19 digits, and a request over 262,144 bytes (too_large).';
const NO_CUSTOMER_HEADER =
  'No header names a customer or an account here, so managerId is not sent; where accountId is sent, one ' +
  'that is not 1 to 19 digits is refused. 207 without a name is a line ' +
  'of the address in this service: invalid, not rate. Only 1143 and 2204 are of class billing. No code ' +
  'says that a card was declined or an account is held: payable of getAccount shows that.';

/** The body of these names a campaign or an ad group and no account. `setStatus` says it itself. */
const HEADER_ONLY = [
  ...['createAdGroup', 'createAd', 'createKeywords', 'addNegativeKeywords'],
  ...['setEndDay', 'setTargets', 'readTargets', 'setIntent'],
];
const CHECK_ACCOUNT =
  'The request names the account in the header only, so the caller checks that the campaign or ad ' +
  'group it names is in this account.';

const CURRENCY =
  'a ctx whose currency is not one of ours (three capital ' +
  'letters) or whose currencyDigits are not the digits of that currency (bad_currency). The digits ' +
  'follow CLDR, as our minor units do, not ISO 4217: for example HUF, IDR, COP, ' +
  'PKR and IQD have none. With such a ctx the answer is bad_currency as well, whatever Microsoft said, and never an amount.';
const ALWAYS = `Refused too, whatever the input holds: ${CURRENCY}`;
const CAMPAIGN_ONLY = `Refused too, for a campaign only, because ad groups, ads and keywords hold no amount: ${CURRENCY}`;
const CHANGED = `${ALWAYS} Its outcome is unknown, because the change may have been made: put the ctx right and`;
/** The operations that send an amount or whose answer is read as one, with what the pair means there. */
const WITH_AMOUNTS: Readonly<Record<string, string>> = {
  createCampaign: `${CHANGED} look before it is sent again.`,
  setBudget: `${CHANGED} look before it is sent again.`,
  setBid: `${CHANGED} send the same setBid again.`,
  sendResults:
    `${CHANGED} send again only the results whose msclkid is sent, because Microsoft ignores a repeat ` +
    'with the same click id and time. No operation reads which results arrived, so one that went with ' +
    'only hashes stays open and is not sent again.',
  listObjects: CAMPAIGN_ONLY,
  getObject: CAMPAIGN_ONLY,
  findByMarker: CAMPAIGN_ONLY,
  submitReport: ALWAYS,
  downloadReport: ALWAYS,
};
const OTHER_PAIR =
  'A pair that fits but is not that of the account (JPY for an account in dollars) cannot be seen here ' +
  'and makes every amount wrong, so the caller takes the currency from getAccount.';
const STOPPED =
  'With a ctx whose currency and currencyDigits do not fit (bad_currency elsewhere) a pause and an end ' +
  'day can be sent and ad groups, ads and keywords can be read, but a paused campaign cannot be read ' +
  'back until the pair is right.';

/** What a caller must keep to, although the wire takes more: a point or an id names no country. */
const US_ONLY =
  'The wire knows no country, neither of an id nor of a radius, and takes any. Until the server has a ' +
  'table of surcharges for the country where an ad is shown, it sends only places in the United States ' +
  'for a campaign that we pay for, and checks that before the request: an id by the places file, a ' +
  'radius by its centre and its size.';

/** Read 2026-12-24, on pages that are not those of the operations. */
const WITH_TAX = ['createCampaign', 'setBudget', 'createAccount'];
const TAX =
  'Tax comes on top of what the ads cost: "The insertion order budget only applies to ad spend" ' +
  '(https://learn.microsoft.com/en-us/advertising/customer-billing-service/insertionorder, and help ' +
  'article 52094). It follows the business location of the advertiser, not where the ad is shown ' +
  '(https://help.ads.microsoft.com/apex/index/3/en/52032). For the United States Microsoft is not ' +
  'required to charge tax, but "Alaska, Hawaii, and Washington State may be charged in certain areas". ' +
  'No surcharge by the country where an ad is shown was found, which is not a promise that there is ' +
  'none. These pages were read 2026-12-24.';

/** What the file of the operation does not say. */
const ADDED: Readonly<Record<string, string>> = {
  listAccounts: 'Refused: a cursor that this operation did not give.',
  findAccounts:
    'Refused: a cursor that this operation did not give, and a marker that has not 12 characters or has ' +
    'white space.',
  listObjects: 'Refused: any cursor, and ad groups, ads or keywords without parentId.',
  getObject: 'Refused: an ad group, ad or keyword without parentId.',
  findByMarker: 'Refused too: any cursor, and ad groups or ads without parentId.',
  submitReport:
    'Refused too: a level that has no report. 207 is rate only with its name ConcurrentRequestOverLimit; ' +
    'without a name it is invalid.',
  downloadReport:
    'Refused: an address that is not one of the file store, a level that has no report, an end before ' +
    'the start and a day that does not exist.',
  createCampaign:
    "Microsoft's refusal of a political campaign has no number: its code is the name " +
    'PoliticalCampaignsAreNotSupported, its class policy.',
  setStatus: STOPPED,
  setTargets: US_ONLY,
  setBudget:
    'What it does to a campaign that a person gave a budget for its whole life is not confirmed: it could ' +
    'turn that bounded total into an amount per day without a total, so it is not sent for one.',
  setEndDay:
    'Whether it has any force on a campaign of a person that keeps its dates itself ' +
    `(UseCampaignLevelDates true) is not confirmed: do not count that end as in force. ${STOPPED}`,
  createConversion:
    'Refused too: a kind other than won and qualified, and a currency of the account that is not three ' +
    'capital letters.',
  sendResults:
    'Refused as a whole too: a ctx.now that is not written like at. Of the codes 5600 to 5627 two are not ' +
    'invalid: 5612 is transient, and 5613 (the feature is not open to the customer) is permission. A ' +
    'bad_currency of the answer stands on every input, also on those the wire refuses for another reason. ' +
    'So does a bad_time with the field now, when ctx.now cannot be read there: its outcome is unknown too, ' +
    'and the same holds for sending again.',
};

function whole(name: string, note: WireNote): WireNote {
  const parts = [note.note];
  if (ADDED[name] !== undefined) parts.push(ADDED[name]);
  if (HEADER_ONLY.includes(name)) parts.push(CHECK_ACCOUNT);
  if (WITH_AMOUNTS[name] !== undefined) parts.push(WITH_AMOUNTS[name], OTHER_PAIR);
  if (WITH_TAX.includes(name)) parts.push(TAX);
  if (!WITHOUT_SERVICE.includes(name)) {
    parts.push(CUSTOMER_SERVICE.includes(name) ? NO_CUSTOMER_HEADER : ACCOUNT_IN_HEADER, ERRORS);
  }
  return Object.freeze({ ...note, note: parts.join(' ') });
}

/** For each operation: the page it follows, the day it was read, and what a caller must know. */
export const WIRE_NOTES: Readonly<Record<string, WireNote>> = Object.freeze(
  Object.fromEntries(
    NOTE_LISTS.flatMap((list) => Object.entries(list)).map(([name, note]) => [
      name,
      whole(name, note),
    ]),
  ),
);
