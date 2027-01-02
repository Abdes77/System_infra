// The hashes of the audit log's chain (T12IS01, docs/design/part-12-t12i.md section 2): fixed
// vectors, each also computed by a second writing of the rule in SQL with `sha256()`, so a change
// of one byte of the rule fails here. The vectors never change under version 1 of the rule: a
// stored chain is checked against them for years.
import { describe, expect, it } from 'vitest';
import type { AuditRowText } from '../../src/audit-chain.ts';
import { chainHash, detailHash, FIRST_PREV, metaHash, newSalt } from '../../src/index.ts';
import { tenantDatabases, withConn } from '../../src/testing.ts';

const DB = tenantDatabases()[0];
if (!DB) throw new Error('no tenant database is configured');
const TARGET = DB.target;

const ROW: AuditRowText = {
  id: '0190c7a0-0000-7000-8000-00000000000a',
  at: '2026-03-01T09:30:00.120000Z',
  actorUserId: '0190c7a0-0000-7000-8000-00000000000b',
  actorStaffId: null,
  action: 'record.update',
  objectKind: 'record',
  objectId: '',
  requestId: 'r-1',
  detail: '{"a": 1.0, "b": "\u{1F600}"}',
};
const SALT = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
const REDACTION = '0190c7a0-0000-7000-8000-00000000000c';
const WALK = '0190c7a0-0000-7000-8000-00000000000d';

const META = 'ac1c5db31f3db8859a065636f9abb335a28486dcfce48753cfd178a8398b9ee7';
const DETAIL = '393eb52ec8bec2044f9e2f4aa56e5d9e0bec7ee5fb57042a518f6aec567dc915';
const DETAIL_NULL = '359a5a71f3d17b422f85a614ea7b868b8a71603a583a44241d414ab8890389eb';
const ENTRY = '4484443b0d2ff00be71d15340aa53e121011ad0bef26628bf668f7f5ecd0c260';
/** Its `seq` is 2^53 + 1, which no JavaScript number holds. */
const AFTER_REDACTION = '9242c937005719d818044328f17772b9cd879f87a7d79a92fbf2282ebb6cdf22';
const BIG_SEQ = 9_007_199_254_740_993n;

const bytes = (hex: string) => Buffer.from(hex, 'hex');
const entry = {
  prev: FIRST_PREV,
  seq: 1n,
  kind: 'entry',
  auditId: ROW.id,
  redactionId: null,
  walkId: null,
  meta: bytes(META),
  detail: bytes(DETAIL),
} as const;
const redaction = {
  prev: bytes(ENTRY),
  seq: BIG_SEQ,
  kind: 'redaction',
  auditId: ROW.id,
  redactionId: REDACTION,
  walkId: WALK,
  meta: bytes(META),
  detail: bytes(DETAIL_NULL),
} as const;

/** The rule written in SQL: the version byte, then each part (a `bytea` expression) with its head. */
async function bySql(...parts: string[]): Promise<string> {
  const values = parts.map((p, i) => `(${i}, ${p})`).join(', ');
  const [row] = await withConn('admin', TARGET, (c) =>
    c.query<{ hash: string }>(
      `select encode(sha256('\\x01'::bytea || string_agg(
          case when p.v is null then '\\x0000000000'::bytea
               else '\\x01'::bytea || int4send(octet_length(p.v)) || p.v end, ''::bytea order by p.n)),
          'hex') as hash
         from (values ${values}) p(n, v)`,
    ),
  );
  return row?.hash ?? '';
}
const sqlText = (v: string | null) =>
  v === null ? 'null::bytea' : `convert_to('${v.replaceAll("'", "''")}', 'UTF8')`;
const sqlHex = (hex: string) => `'\\x${hex}'::bytea`;

describe('the fixed vectors', () => {
  it('metaHash', async () => {
    expect(metaHash(ROW).toString('hex')).toBe(META);
    const columns = [
      ROW.id,
      ROW.at,
      ROW.actorUserId,
      ROW.actorStaffId,
      ROW.action,
      ROW.objectKind,
      ROW.objectId,
      ROW.requestId,
    ];
    expect(await bySql(...columns.map(sqlText))).toBe(META);
  });

  it('detailHash, a missing detail being the JSON value null', async () => {
    expect(detailHash(SALT, ROW.detail).toString('hex')).toBe(DETAIL);
    expect(detailHash(SALT, null).toString('hex')).toBe(DETAIL_NULL);
    expect(detailHash(SALT, 'null').toString('hex')).toBe(DETAIL_NULL);
    const salt = sqlHex(SALT.toString('hex'));
    expect(await bySql(salt, sqlText(ROW.detail))).toBe(DETAIL);
    expect(await bySql(salt, sqlText('null'))).toBe(DETAIL_NULL);
  });

  it('chainHash, of an entry and of a redaction beyond 2^53', async () => {
    expect(FIRST_PREV).toEqual(Buffer.alloc(32));
    expect(chainHash(entry).toString('hex')).toBe(ENTRY);
    expect(chainHash({ ...entry, seq: 1 }).toString('hex')).toBe(ENTRY);
    expect(chainHash(redaction).toString('hex')).toBe(AFTER_REDACTION);
    expect(
      await bySql(
        sqlHex('00'.repeat(32)),
        'int8send(1)',
        sqlText('entry'),
        sqlText(ROW.id),
        'null::bytea',
        'null::bytea',
        sqlHex(META),
        sqlHex(DETAIL),
      ),
    ).toBe(ENTRY);
    expect(
      await bySql(
        sqlHex(ENTRY),
        `int8send(${BIG_SEQ})`,
        sqlText('redaction'),
        sqlText(ROW.id),
        sqlText(REDACTION),
        sqlText(WALK),
        sqlHex(META),
        sqlHex(DETAIL_NULL),
      ),
    ).toBe(AFTER_REDACTION);
  });
});

describe('what changes a hash and what does not', () => {
  it('an id counts by its lower-case text, every other text as it is', () => {
    expect(metaHash({ ...ROW, id: ROW.id.toUpperCase() }).toString('hex')).toBe(META);
    expect(chainHash({ ...entry, auditId: ROW.id.toUpperCase() }).toString('hex')).toBe(ENTRY);
    expect(metaHash({ ...ROW, action: 'Record.update' }).toString('hex')).not.toBe(META);
  });

  it('each column of the row, null against the empty text, and text moved between columns', () => {
    const changed: AuditRowText[] = [
      { ...ROW, id: WALK },
      { ...ROW, at: '2026-03-01T09:30:00.120001Z' },
      { ...ROW, actorUserId: null },
      { ...ROW, actorUserId: null, actorStaffId: ROW.actorUserId },
      { ...ROW, action: 'record.updat' },
      { ...ROW, action: 'record.updater', objectKind: 'ecord' },
      { ...ROW, objectKind: '' },
      { ...ROW, objectId: 'r-1', requestId: '' },
      { ...ROW, requestId: null },
      { ...ROW, requestId: '' },
    ];
    const hashes = new Set([META, ...changed.map((r) => metaHash(r).toString('hex'))]);
    expect(hashes.size).toBe(changed.length + 1);
    // The detail has its own hash and no part in this one.
    expect(metaHash({ ...ROW, detail: null }).toString('hex')).toBe(META);
  });

  it('each part of a link', () => {
    const other = bytes(AFTER_REDACTION);
    const changed = [
      { ...redaction, prev: other },
      { ...redaction, seq: BIG_SEQ - 1n },
      { ...redaction, kind: 'entry' as const },
      { ...redaction, auditId: WALK },
      { ...redaction, redactionId: null },
      { ...redaction, walkId: null },
      { ...redaction, redactionId: WALK, walkId: REDACTION },
      { ...redaction, meta: other },
      { ...redaction, detail: other },
      { ...redaction, meta: redaction.detail, detail: redaction.meta },
    ];
    const hashes = new Set([AFTER_REDACTION, ...changed.map((l) => chainHash(l).toString('hex'))]);
    expect(hashes.size).toBe(changed.length + 1);
  });

  it('a new salt is 32 random bytes and changes the hash of the same detail', () => {
    const [a, b] = [newSalt(), newSalt()];
    expect([a.length, b.length]).toEqual([32, 32]);
    expect(a.equals(b)).toBe(false);
    expect(detailHash(a, ROW.detail).equals(detailHash(b, ROW.detail))).toBe(false);
  });
});

it('refuses a hash or a salt that is not 32 bytes and a seq that is no bigint of the database', () => {
  const short = Buffer.alloc(31);
  expect(() => detailHash(short, 'null')).toThrow(/32 bytes/);
  for (const part of ['prev', 'meta', 'detail'] as const) {
    expect(() => chainHash({ ...entry, [part]: short })).toThrow(/32 bytes/);
  }
  for (const seq of [-1n, 2n ** 63n, 1.5, 2 ** 53, Number.NaN]) {
    expect(() => chainHash({ ...entry, seq })).toThrow(RangeError);
  }
});

it('refuses an id that is undefined, such as a misspelt column, instead of hashing it as null', () => {
  const missing = undefined as unknown as string;
  for (const key of ['id', 'actorUserId', 'actorStaffId'] as const) {
    expect(() => metaHash({ ...ROW, [key]: missing })).toThrow(TypeError);
  }
  for (const key of ['auditId', 'redactionId', 'walkId'] as const) {
    expect(() => chainHash({ ...redaction, [key]: missing })).toThrow(TypeError);
  }
});
