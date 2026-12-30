// The door of the one sender (autobuild/SPEC.md Q58.101), for a caller that sends: a checked request
// with the token of a tenant's connection, of a Page, or of a source of its own. Who may import it is
// fixed by `test/connectors/send/importers.test.ts`, and `connectors/index.ts` does not export it.
//
// What the caller does itself, in this order: `mayLeave` with its own features and what is
// configured; `checkRequest` with its table of hosts and secrets, on a `copyOf` the request; whose
// account the request names; at Meta `asksForPageToken`, or for a list `isPlainMetaRead`. Then
// `sendThrough` or `sendAsPage`, with the hooks `beforeAttempt` and `afterAttempt` of a `Call` and
// `beforeRenewal` of a `Connection`, never inside a database transaction.
//
// Not here: `exchange`, whose answer still holds the values of its call, and what makes or reads
// those values (`secrets.ts`): posting may not take them. The two pure parts `request.ts` and
// `page-tokens.ts` may be imported by themselves, without what sends.
export {
  LATER_MS,
  type NotSent,
  notSent,
  type Outcome,
  type Refusal,
  type SenderName,
  type SendRequest,
  type SendResponse,
} from './outcome.ts';
export {
  noteRate,
  OBJECT_WINDOW_SECONDS,
  setPaceScopeForTests,
  VENDOR_RATE,
  type Vendor,
} from './pacing.ts';
export { isPageId, type PageCall, sendAsPage } from './page.ts';
export { asksForPageToken, isPlainMetaRead } from './page-tokens.ts';
export {
  type AddressParts,
  addressParts,
  bodyText,
  checkRequest,
  copyOf,
  isDownloadHost,
  isUpload,
  memberName,
  queryMembers,
  type RequestRules,
  type UploadPlace,
} from './request.ts';
export { mayLeave, registerPlatformStop } from './seal.ts';
export type { SecretRules } from './secrets.ts';
export { type AttemptOutcome, type AttemptPurpose, type Call, sendThrough } from './send.ts';
export { type Connection, connectionSource, type Token, type TokenSource } from './token.ts';
