import type { AccountFacts } from './doc.ts';
import type { Prepared } from './wire.ts';
/** What we let out whatever a network would take (design 7.2 and 7.5). */
export const OUR_LIMITS = Object.freeze({
  /** A finished picture. */
  pictureBytes: 5_000_000,
  /** The longest side of a finished picture. */
  pictureSide: 2_048,
  /** A video: the largest file the app stores, 25 * 1024 * 1024. */
  videoBytes: 26_214_400,
  /** One request through the gate. */
  requestBytes: 6_291_456,
  /** At most this many percent of a side are cut off a picture without being asked. */
  cutPercent: 15,
});
/** `done` before the first `prepare`. */
export const NOTHING_PREPARED: Prepared = Object.freeze({
  kind: 'prepared',
  values: Object.freeze({}),
  draftId: null,
  addresses: Object.freeze({}),
  keptUntil: null,
});
/** An account of which the network said nothing. */
export const NO_ACCOUNT_FACTS: AccountFacts = Object.freeze({
  paying: null,
  textMax: null,
  perDay: null,
  postedToday: null,
  videoSecondsTo: null,
  options: Object.freeze({}),
});
