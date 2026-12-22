// T06AS04: the cursor text of the change feed (docs/design/part-06.md 2.2), `v1.<database id>.
// <epoch>.<txid>.<issued at, seconds>`. It is read back exactly as written; anything else, a
// negative or non-integer part, or more than 120 characters is unreadable (`null`), which the
// procedure answers with a reset.
import { describe, expect, it } from 'vitest';
import {
  FEED_CURSOR_MAX,
  FEED_TXID_MAX,
  type FeedCursor,
  formatCursor,
  parseCursor,
} from '../../src/feed/cursor.ts';

const CURSOR: FeedCursor = {
  databaseId: 'main',
  epoch: 1,
  txid: 9_007_199_254_740_993n,
  issuedAt: 1_797_000_000,
};

describe('formatCursor and parseCursor', () => {
  it('writes the five parts and reads them back, the transaction number as a bigint', () => {
    const text = formatCursor(CURSOR);
    expect(text).toBe('v1.main.1.9007199254740993.1797000000');
    const back = parseCursor(text);
    expect(back).toEqual(CURSOR);
    expect(typeof back?.txid).toBe('bigint');
  });

  it('reads the extremes: epoch 0, transaction 0 and the largest bigint, a database id with - and _', () => {
    for (const cursor of [
      { ...CURSOR, epoch: 0, txid: 0n, issuedAt: 0 },
      { ...CURSOR, databaseId: 'eu-west_2', txid: FEED_TXID_MAX },
    ]) {
      expect(parseCursor(formatCursor(cursor))).toEqual(cursor);
    }
  });

  it('cannot read anything else', () => {
    const unreadable: unknown[] = [
      null,
      undefined,
      42,
      '',
      'v1',
      'garbage',
      'v2.main.1.5.1797000000',
      'V1.main.1.5.1797000000',
      'v1.main.1.5',
      'v1.main.1.5.1797000000.7',
      'v1..1.5.1797000000',
      'v1.Main.1.5.1797000000',
      'v1.ma in.1.5.1797000000',
      'v1.main.-1.5.1797000000',
      'v1.main.1.-5.1797000000',
      'v1.main.1.5.-1797000000',
      'v1.main.1.5.5.1797000000',
      'v1.main.1.5x.1797000000',
      'v1.main.1.0x5.1797000000',
      'v1.main.1.5e3.1797000000',
      'v1.main.1.5.1797000000.5',
      'v1.main.1.5.17970000.00',
      'v1.main.+1.5.1797000000',
      'v1.main.01.5.1797000000',
      'v1.main.1.05.1797000000',
      'v1.main.1. 5.1797000000',
      'v1.main.1.5.1797000000 ',
      'v1.main.9007199254740993.5.1797000000',
      'v1.main.1.5.9007199254740993',
      `v1.main.1.${FEED_TXID_MAX + 1n}.1797000000`,
      'v1.main.1.99999999999999999999999999.1797000000',
    ];
    for (const text of unreadable) expect(parseCursor(text), String(text)).toBeNull();
  });

  it('reads the longest well-formed cursor, 120 characters, and nothing longer', () => {
    const longest: FeedCursor = {
      databaseId: 'd'.repeat(63),
      epoch: Number.MAX_SAFE_INTEGER,
      txid: FEED_TXID_MAX,
      issuedAt: Number.MAX_SAFE_INTEGER,
    };
    const text = formatCursor(longest);
    expect(text.length).toBe(FEED_CURSOR_MAX);
    expect(parseCursor(text)).toEqual(longest);
    expect(parseCursor(`${text} `)).toBeNull();
    expect(parseCursor(`v1.main.1.5.1797000000${' '.repeat(200)}`)).toBeNull();
    expect(parseCursor('x'.repeat(500))).toBeNull();
    expect(() => formatCursor({ ...longest, databaseId: 'd'.repeat(64) })).toThrow(TypeError);
  });

  it('refuses to write a cursor it could not read back', () => {
    const bad: FeedCursor[] = [
      { ...CURSOR, databaseId: 'Main' },
      { ...CURSOR, databaseId: 'a.b' },
      { ...CURSOR, epoch: -1 },
      { ...CURSOR, epoch: 1.5 },
      { ...CURSOR, txid: -1n },
      { ...CURSOR, txid: FEED_TXID_MAX + 1n },
      { ...CURSOR, issuedAt: 1.5 },
    ];
    for (const cursor of bad)
      expect(
        () => formatCursor(cursor),
        JSON.stringify(cursor, (_, v) => (typeof v === 'bigint' ? `${v}` : v)),
      ).toThrow(TypeError);
  });
});
