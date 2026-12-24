// How often the client asks and how long it waits, in milliseconds.

const SECOND = 1000;

export const VISIBLE_PAUSE = 3 * SECOND;
export const HIDDEN_PAUSE = 30 * SECOND;
/** The pause after failed lists, doubled from the first to the longest. */
export const LIST_BACKOFF_FIRST = 3 * SECOND;
export const LIST_BACKOFF_MOST = 60 * SECOND;
/** The same after session checks. */
export const CHECK_BACKOFF_FIRST = 6 * SECOND;
export const CHECK_BACKOFF_MOST = 300 * SECOND;
/** A send asks for a session check no sooner than this after the last one. */
export const CHECK_APART = 3 * SECOND;
export const RENEW_AFTER = 12 * 60 * 60 * SECOND;
/** Pages of a long conversation asked for without a pause: a cursor that moves for ever is no loop. */
export const PAGES_AT_ONCE = 50;

/** How long a call of the API may take, the body included. */
export const CALL_TIMEOUT = 15 * SECOND;
/** How long the bytes of a file may take on their way. */
export const PUT_TIMEOUT = 120 * SECOND;
