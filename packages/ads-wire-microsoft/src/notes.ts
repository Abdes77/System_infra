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
  createConversion:
    'Refused too: a kind other than won and qualified, and a currency of the account that is not three ' +
    'capital letters.',
  sendResults:
    'Refused as a whole too: a ctx.now that is not written like at. Of the codes 5600 to 5627 two are not ' +
    'invalid: 5612 is transient, and 5613 (the feature is not open to the customer) is permission.',
};

function whole(name: string, note: WireNote): WireNote {
  const parts = [note.note];
  if (ADDED[name] !== undefined) parts.push(ADDED[name]);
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
