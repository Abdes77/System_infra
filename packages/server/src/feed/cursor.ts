// The cursor of the change feed (docs/design/part-06.md 2.2): `v1.<database id>.<epoch>.<txid>.
// <issued at, seconds>`. It is not secret and not signed: a forged cursor only makes the server
// read older rows of the caller's own tenant, filtered by the caller's own rights. Whether a
// readable cursor is still usable (its database, epoch, age and transaction number) is for
// `since.ts` to say; here only its form is checked.
import { FEED_CURSOR_MAX } from '@erp/api-contract';

export { FEED_CURSOR_MAX };

/** The largest transaction number a cursor may carry (Postgres's `bigint`). */
export const FEED_TXID_MAX = 2n ** 63n - 1n;

export interface FeedCursor {
  /** The tenant database the cursor was issued on (`platform.databases.id`). */
  databaseId: string;
  /** The tenant's epoch when it was issued (`tenant.change_feed_epoch`, 1 without a row). */
  epoch: number;
  /** The horizon it was issued at: the next poll reads the rows from this number on. */
  txid: bigint;
  /** When it was issued, in whole seconds since 1970 (UTC). */
  issuedAt: number;
}

const DATABASE_ID = /^[a-z0-9][a-z0-9_-]{0,62}$/;
// A whole number without sign or leading zero.
const WHOLE = /^(?:0|[1-9][0-9]*)$/;

const whole = (text: string): number | null => {
  if (!WHOLE.test(text)) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) ? n : null;
};

/** The text of a cursor; throws on a part that `parseCursor` would not read back. */
export function formatCursor(cursor: FeedCursor): string {
  const { databaseId, epoch, txid, issuedAt } = cursor;
  if (!DATABASE_ID.test(databaseId)) throw new TypeError('formatCursor: invalid database id');
  if (!Number.isSafeInteger(epoch) || epoch < 0) throw new TypeError('formatCursor: invalid epoch');
  if (typeof txid !== 'bigint' || txid < 0n || txid > FEED_TXID_MAX) {
    throw new TypeError('formatCursor: invalid transaction number');
  }
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
    throw new TypeError('formatCursor: invalid time');
  }
  const text = `v1.${databaseId}.${epoch}.${txid}.${issuedAt}`;
  if (text.length > FEED_CURSOR_MAX) throw new TypeError('formatCursor: the cursor is too long');
  return text;
}

/**
 * The parts of a cursor text, or null when it cannot be read: not a string, more than 120
 * characters, another version or number of parts, a database id of other characters, or a
 * number part that is negative, not whole, written with a sign or leading zero, or too large.
 */
export function parseCursor(text: unknown): FeedCursor | null {
  if (typeof text !== 'string' || text.length > FEED_CURSOR_MAX) return null;
  const parts = text.split('.');
  if (parts.length !== 5) return null;
  const [version, databaseId, epochText, txidText, issuedText] = parts as [
    string,
    string,
    string,
    string,
    string,
  ];
  if (version !== 'v1' || !DATABASE_ID.test(databaseId)) return null;
  const epoch = whole(epochText);
  const issuedAt = whole(issuedText);
  if (epoch === null || issuedAt === null || !WHOLE.test(txidText)) return null;
  const txid = BigInt(txidText);
  if (txid > FEED_TXID_MAX) return null;
  return { databaseId, epoch, txid, issuedAt };
}
