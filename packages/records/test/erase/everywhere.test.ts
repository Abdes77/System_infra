// The values of a record leave every place the record store keeps them in (step T12IS03): a record
// with every field type, in each storage, live and deleted. Every table of the tenant is searched
// for what was planted, before and after.
import { afterAll, describe, expect, it } from 'vitest';
import { ERASED } from '../../src/store/erase.ts';
import { idOf, idsOf, keysOf, newTraces, STORES, TRAIL, worlds } from './support.ts';

const { world, purge } = worlds();
afterAll(purge);

/** What no erasure empties: the number of the store, and what has nothing to do with the person. */
const STAYS = ['number_given', 'untouched'];

describe.each(STORES)('a record with every field type, %s storage', (store) => {
  it.each([
    ['live', false],
    ['deleted', true],
  ])('holds nothing of a %s one afterwards, in no table', async (_name, deleted) => {
    const w = await world(store);
    const { values, tokens, named } = await w.plant();
    const id = await w.create({ ...values, untouched: 'Keep me' });
    await w.runJobs(w.type.id, id);
    // A value left where an earlier layout or an earlier place of the field kept it.
    const [text, long] = idsOf(w.type, 'text', 'long_text');
    const beside = store === 'table' ? 'extra' : 'data';
    await w.owner((c) =>
      c.query(`update ${w.table} set ${beside} = ${beside} || $2::jsonb where id = $1::uuid`, [
        id,
        JSON.stringify({ [text as string]: values.text, [long as string]: values.long_text }),
      ]),
    );
    if (deleted) await w.remove(id);

    const before = await w.search(tokens, named);
    const places = new Set(before.map((h) => h.table));
    const table = w.table.replace('tenant.', '');
    expect(places).toContain(table);
    if (!deleted) {
      // The search finds what is there: each place the store writes shows up before.
      for (const place of ['search_index', w.index.replace('tenant.', ''), 'record_links']) {
        expect(places).toContain(place);
      }
      expect((await w.rowsOf('record_unique_keys')).record_unique_keys).toHaveLength(3);
    }
    expect([...places].some((p) => TRAIL.includes(p))).toBe(true);

    const version = await w.version(id);
    const result = await w.erase({
      id,
      fieldIds: w.all.filter((f) => f !== idOf(w.type, 'untouched')),
    });

    expect(newTraces(before, await w.search(tokens, named))).toEqual([]);
    expect((await w.rowsOf('record_unique_keys')).record_unique_keys).toEqual([]);
    const { row, history } = await w.stored(id);
    expect(row.version).toBe(version + 1);
    expect(row.updated_by).not.toBeNull();
    expect(row.deleted_at === null).toBe(!deleted);
    // A boolean and a lone currency leave no text to search for: what is left is counted instead.
    const left = {
      ...(row.data as object),
      ...(row.data_long as object),
      ...(row.extra as object),
    };
    const leftByKey = Object.fromEntries(
      Object.entries(left).map(([f, value]) => [keysOf(w.type, [f])[0], value]),
    );
    // What is calculated with the save is calculated again: the fixed part of its text is left.
    expect(leftByKey).toEqual({
      number_given: 'P-00001',
      untouched: 'Keep me',
      untouched_loud: 'Keep me!',
      label: ' / ',
      label_twice: ' /  again',
      town_twice: ' twice',
    });
    for (const [column, value] of Object.entries(row)) {
      if (column.startsWith('c_')) expect([column, value]).toEqual([column, null]);
    }

    expect(result.found).toBe(true);
    expect(result.refused).toBeUndefined();
    expect(result.files).toEqual(values.files);
    const emptied = w.type.fields.map((f) => f.key).filter((k) => !STAYS.includes(k));
    expect(keysOf(w.type, result.erased)).toEqual(emptied.sort());
    const last = history.at(-1);
    expect(last).toMatchObject({
      version: version + 1,
      action: 'update',
      cause: { kind: 'erasure' },
    });
    expect(last?.changes).toEqual(
      Object.fromEntries(result.erased.map((f) => [f, [ERASED, ERASED]])),
    );
    expect(result.events).toEqual([
      {
        topic: 'record.updated',
        payload: { typeId: w.type.id, id, version: version + 1, erased: true },
      },
    ]);
  });

  it('leaves the same record id of another tenant whole', async () => {
    const [mine, other] = [await world(store), await world(store)];
    const planted = await other.plant();
    const theirs = await other.create(planted.values);
    // The same schema and the same ids on both sides: only the tenant tells the rows apart.
    const { schema, type } = other;
    const id = (
      await mine.storeOf(schema).create(type.id, {
        id: theirs,
        values: {
          [idOf(type, 'text')]: 'Adaqzz',
          [idOf(type, 'email')]: 'adaqzz@erase.example.test',
        },
      } as never)
    ).id;
    expect(id).toBe(theirs);
    const tables = [
      ...[other.table, other.index].map((t) => t.replace('tenant.', '')),
      ...['search_index', 'record_links', 'record_unique_keys', 'file_objects'],
      ...[...TRAIL, 'change_log'],
    ];
    const before = await other.rowsOf(...tables);
    const input = { typeId: type.id, id, fieldIds: type.fields.map((f) => f.id) };
    const result = await mine.erase({ ...input, goneFields: 'all' }, { schema });
    expect(result.found).toBe(true);
    expect((await mine.search(['adaqzz'])).filter((h) => !TRAIL.includes(h.table))).toEqual([]);
    expect(await other.rowsOf(...tables)).toEqual(before);
  });
});
