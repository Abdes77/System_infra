// The businesses taken out of the place catalogue (track TLFC, migration 3902):
// platform.finder_removals, the two functions that write it, and the two questions of the reader
// (`finder_removed`, `finder_catalogue_in_use`). What a row may hold, that a place or a record is
// listed once, who may do what, and that no answer gives the list itself.
//
// Every row is written in a transaction that is rolled back. The case that reads the whole list
// holds the lock of finder-catalogue.ts as well: other files commit removals under it.
import { describe, expect, it } from 'vitest';
import type { DbRole, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { platformApi } from '../../src/index.ts';
import { withConn } from '../../src/testing.ts';
import { holdFinderCatalogue } from '../finder-catalogue.ts';

const code = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'accepted',
    (e: { code?: unknown; message?: unknown }) =>
      e.code === 'P0001' ? String(e.message) : String(e.code ?? e),
  );

const rolledBack = <T>(role: DbRole, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });

/** A refused call does not end the transaction. */
async function attempt(c: SqlRunner, call: () => Promise<unknown>): Promise<string> {
  await c.query('savepoint attempt');
  const answer = await code(call());
  if (answer !== 'accepted') await c.query('rollback to savepoint attempt');
  await c.query('release savepoint attempt');
  return answer;
}

interface Row {
  id: string | null;
  placeId: string | null;
  source: string | null;
  recordId: string | null;
  reason: string | null;
  by: string | null;
}
async function add(c: SqlRunner, over: Partial<Row>): Promise<string> {
  const row: Row = {
    id: newId(),
    placeId: null,
    source: null,
    recordId: null,
    reason: 'Asked by the owner',
    by: newId(),
    ...over,
  };
  await c.query(
    `select platform_api.finder_removal_add($1::uuid, $2::text, $3::text, $4::text, $5::text,
       $6::uuid)`,
    [row.id, row.placeId, row.source, row.recordId, row.reason, row.by],
  );
  return row.id ?? '';
}
type Ids = Pick<Row, 'placeId' | 'source' | 'recordId'>;
const ids = (over: Partial<Ids>): Ids => ({
  placeId: null,
  source: null,
  recordId: null,
  ...over,
});
/** The row of `id` from `present` back to `before`; null: off the list. */
const takeBack = async (
  c: SqlRunner,
  id: string,
  present: Partial<Ids>,
  before: Partial<Ids> | null = null,
): Promise<unknown> =>
  (
    await c.query(
      'select platform_api.finder_removal_take_back($1::uuid, $2::jsonb, $3::jsonb) as v',
      [id, JSON.stringify(ids(present)), before && JSON.stringify(ids(before))],
    )
  )[0]?.v;
const all = (c: SqlRunner) =>
  c.query('select to_jsonb(r) as row from platform.finder_removals r order by id');
const removed = async (c: SqlRunner, ids: (string | null)[] | null): Promise<unknown> => {
  const [row] = await c.query('select platform_api.finder_removed($1::text[]) as v', [ids]);
  return row?.v;
};

/** 4 bytes a character that do not compress: the largest entry an index gets. */
const wide = (length: number): string =>
  Array.from({ length }, (_, i) => String.fromCodePoint(0x1f300 + ((i * 7919) % 0x2ff))).join('');

describe('platform.finder_removals', () => {
  it('takes a place, a record of a dataset or both, up to the bounds, and refuses any other row', async () => {
    await rolledBack('admin', async (c) => {
      const record = { source: 'meta', recordId: '1001' };
      const good: Partial<Row>[] = [
        { placeId: 'p1' },
        record,
        { placeId: 'p2', source: 'Foursquare', recordId: '1001' },
        { placeId: wide(200), source: wide(100), recordId: wide(500), reason: wide(500) },
        { placeId: 'p3', reason: 'abc' },
      ];
      for (const over of good) expect(await attempt(c, () => add(c, over))).toBe('accepted');
      const refused: Partial<Row>[] = [
        {},
        { source: 'meta' },
        { recordId: '1' },
        { placeId: 'x', source: 'meta' },
        { placeId: 'x', recordId: '1' },
        { placeId: '' },
        { placeId: 'x'.repeat(201) },
        { source: '', recordId: '1' },
        { source: 'x'.repeat(101), recordId: '1' },
        { source: 'meta', recordId: '' },
        { source: 'meta', recordId: 'x'.repeat(501) },
        { placeId: 'x', reason: 'ab' },
        { placeId: 'x', reason: 'x'.repeat(501) },
      ];
      for (const over of refused) {
        expect(await attempt(c, () => add(c, over)), JSON.stringify(over)).toBe('23514');
      }
      for (const over of [{ reason: null }, { by: null }, { id: null }]) {
        expect(await attempt(c, () => add(c, { placeId: 'x', ...over }))).toBe('23502');
      }
    });
  });

  it('a place and a record are listed once, in any combination: a refusal, and nothing is written', async () => {
    await rolledBack('admin', async (c) => {
      const id = await add(c, { placeId: 'p1', source: 'meta', recordId: '1' });
      const before = await all(c);
      for (const over of [
        { placeId: 'p1' },
        { source: 'meta', recordId: '1' },
        { placeId: 'p1', source: 'meta', recordId: '1' },
        { id, placeId: 'p9' },
      ]) {
        expect(await attempt(c, () => add(c, over)), JSON.stringify(over)).toBe('REMOVAL_EXISTS');
      }
      // Half of it is on the list and half is not: "exists" would not be true.
      for (const over of [
        { placeId: 'p2', source: 'meta', recordId: '1' },
        { placeId: 'p1', source: 'meta', recordId: '2' },
        { placeId: 'p1', source: 'Foursquare', recordId: '1' },
      ]) {
        expect(await attempt(c, () => add(c, over)), JSON.stringify(over)).toBe(
          'REMOVAL_CANNOT_JOIN',
        );
      }
      expect(await all(c)).toEqual(before);
      // The same id in another dataset is another record.
      expect(await attempt(c, () => add(c, { source: 'Foursquare', recordId: '1' }))).toBe(
        'accepted',
      );
    });
  });

  it.each([
    ['by its record', { source: 'meta', recordId: '1' }],
    ['by its place id', { placeId: 'p1' }],
  ])(
    'a row %s alone is completed by a later add of all three, which answers the row as it was',
    async (_what, first) => {
      // The list is read whole here, so no row that another file has committed may stand in it.
      const hold = await holdFinderCatalogue();
      const alone = rolledBack('admin', async (c) => {
        const whole = { placeId: 'p1', source: 'meta', recordId: '1' };
        const id = await add(c, first);
        const [row] = await all(c);
        const [answer] = await c.query(
          `select platform_api.finder_removal_add($1::uuid, 'p1', 'meta', '1', 'Another reason',
           $2::uuid) as v`,
          [newId(), newId()],
        );
        expect(answer?.v).toEqual({ id, ...ids(first), reason: 'Asked by the owner' });
        const joined = {
          ...(row?.row as object),
          place_id: 'p1',
          source: 'meta',
          record_id: '1',
        };
        // Its reason, staff member and time stay.
        expect(await all(c)).toEqual([{ row: joined }]);
        expect(await removed(c, ['p1'])).toEqual(['p1']);
        expect(await attempt(c, () => add(c, whole))).toBe('REMOVAL_EXISTS');

        // Back to what it was, once, and only from what it is.
        expect(await takeBack(c, id, first, null)).toBe(false);
        expect(await takeBack(c, id, whole, first)).toBe(true);
        expect(await all(c)).toEqual([row]);
        expect(await takeBack(c, id, whole, first)).toBe(false);
        // And forward again, unless another row has the id by now.
        expect(await takeBack(c, id, first, whole)).toBe(true);
        expect(await takeBack(c, id, whole, first)).toBe(true);
        const other = first.placeId ? { source: 'meta', recordId: '1' } : { placeId: 'p1' };
        await add(c, other);
        expect(await takeBack(c, id, first, whole)).toBe(false);
      }).finally(() => hold.release());
      await alone;
    },
  );

  it('place id and record in two rows: REMOVAL_CANNOT_JOIN, and both rows stay', async () => {
    await rolledBack('admin', async (c) => {
      await add(c, { placeId: 'p1' });
      await add(c, { source: 'meta', recordId: '1' });
      const before = await all(c);
      expect(await attempt(c, () => add(c, { placeId: 'p1', source: 'meta', recordId: '1' }))).toBe(
        'REMOVAL_CANNOT_JOIN',
      );
      expect(await all(c)).toEqual(before);
    });
  });

  it('two at the same moment: the second waits for the first and is refused', async () => {
    await rolledBack('admin', async (first) => {
      await add(first, { placeId: 'race-of-two' });
      await rolledBack('admin', async (second) => {
        await second.query(`set local lock_timeout = '200ms'`);
        // It waits for the lock of the table; it never writes a second row.
        expect(await code(add(second, { placeId: 'race-of-two' }))).toBe('55P03');
      });
    });
  });

  it('a row taken back is gone, once; the place may be listed again', async () => {
    await rolledBack('admin', async (c) => {
      const id = await add(c, { placeId: 'p1' });
      expect(await removed(c, ['p1'])).toEqual(['p1']);
      expect(await takeBack(c, id, { placeId: 'p2' })).toBe(false);
      expect(await takeBack(c, id, { placeId: 'p1' })).toBe(true);
      expect(await removed(c, ['p1'])).toEqual([]);
      expect(await takeBack(c, id, { placeId: 'p1' })).toBe(false);
      expect(await attempt(c, () => add(c, { id, placeId: 'p1' }))).toBe('accepted');
    });
  });

  it('erp_admin reads the table and writes it only through the functions; erp_client holds nothing', async () => {
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(`
        select array(select a.grantee::regrole::text || ' ' || a.privilege_type
                       from aclexplode(t.relacl) a where a.grantee <> t.relowner order by 1) as held
          from pg_class t where t.oid = 'platform.finder_removals'::regclass`),
    );
    expect(row).toEqual({ held: ['erp_admin SELECT'] });
    const read = 'select 1 from platform.finder_removals';
    const run = (role: DbRole, text: string) =>
      code(withConn(role, 'platform', (c) => c.query(text)));
    expect(await run('admin', read)).toBe('accepted');
    expect(await run('client', read)).toBe('42501');
    for (const statement of [
      `insert into platform.finder_removals (id, place_id, reason, by)
         values (gen_random_uuid(), 'x', 'because', gen_random_uuid())`,
      `update platform.finder_removals set reason = 'another'`,
      'delete from platform.finder_removals',
      'truncate platform.finder_removals',
    ]) {
      expect(await run('admin', statement), statement).toBe('42501');
      expect(await run('client', statement), statement).toBe('42501');
    }
    expect(await code(rolledBack('client', (c) => add(c, { placeId: 'x' })))).toBe('42501');
    expect(await code(rolledBack('client', (c) => takeBack(c, newId(), {})))).toBe('42501');
  });
});

describe('platform_api.finder_removed', () => {
  it('names only those that were asked for, and nothing for a removal by its record alone', async () => {
    await rolledBack('admin', async (c) => {
      await add(c, { placeId: 'p1' });
      await add(c, { placeId: 'p2', source: 'meta', recordId: 'r2' });
      await add(c, { source: 'meta', recordId: 'r3' });
      expect(await removed(c, ['p1', 'p0'])).toEqual(['p1']);
      expect(((await removed(c, ['p2', 'p1', 'p2'])) as string[]).sort()).toEqual(['p1', 'p2']);
      for (const ids of [[], null, [null], ['r2', 'r3', 'meta', '%', '', 'P1', 'p1 ']]) {
        expect(await removed(c, ids), JSON.stringify(ids)).toEqual([]);
      }
    });
  });

  it('answers 1,000 ids and refuses 1,001: TOO_MANY_IDS', async () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `none-${i}`);
    expect(await platformApi('client').finder_removed(ids(1000))).toEqual([]);
    expect(await code(platformApi('client').finder_removed(ids(1001)))).toBe('TOO_MANY_IDS');
  });
});

describe('platform_api.finder_catalogue_in_use', () => {
  const HASH = 'ab'.repeat(32);
  const scene = (state: string, countries: unknown) =>
    rolledBack('migrator', async (c) => {
      await c.query('lock table platform.finder_catalogues in share row exclusive mode');
      await c.query('delete from platform.finder_catalogues');
      await c.query(
        `insert into platform.finder_catalogues (release, source, state, countries)
         values ('2026-08-19.0', 'overture', $1::text, $2::jsonb)`,
        [state, JSON.stringify(countries)],
      );
      const [row] = await c.query('select platform_api.finder_catalogue_in_use() as v');
      return row?.v;
    });

  it('the release with the hash of each country that has one; null while none is in use', async () => {
    const countries = { SE: { places: 3, index: HASH }, FI: { places: 1, index: HASH } };
    expect(await scene('active', countries)).toEqual({
      release: '2026-08-19.0',
      index: { SE: HASH, FI: HASH },
    });
    for (const state of ['ready', 'old', 'importing']) {
      expect(await scene(state, countries), state).toBe(null);
    }
  });

  it('a country without a right hash is absent', async () => {
    const countries = {
      SE: { places: 3, index: HASH },
      FI: { places: 1 },
      NO: { index: null },
      FR: { index: 12 },
      GB: { index: HASH.toUpperCase() },
      US: { index: `${HASH}0` },
      CA: { index: [HASH] },
      IE: HASH,
    };
    expect(await scene('active', countries)).toEqual({
      release: '2026-08-19.0',
      index: { SE: HASH },
    });
    expect(await scene('active', {})).toEqual({ release: '2026-08-19.0', index: {} });
  });
});
