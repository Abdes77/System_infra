// Fields the type no longer has (step T12IS03). Removing a field keeps its values, its index entry,
// its unique key and its history, and nobody sees them any more: `goneFields` takes them along.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anyValue } from '../../src/store/erase.ts';
import {
  byId,
  idOf,
  idsOf,
  inChange,
  newTraces,
  STORES,
  TRAIL,
  type World,
  without,
  worlds,
} from './support.ts';

const { world, purge } = worlds();
afterAll(purge);

describe.each(STORES)('fields a type no longer has, %s storage', (store) => {
  let w: World;
  beforeAll(async () => {
    w = await world(store);
  });
  const person = (name: string, more: Record<string, unknown> = {}) =>
    w.create({ text: name, email: `${name.toLowerCase()}@erase.example.test`, ...more });

  it.each([
    ['live', false],
    ['deleted', true],
  ])('all of them go from a %s record, and come back empty', async (_name, deleted) => {
    const { values, tokens, named } = await w.plant();
    const id = await w.create(values);
    const gone = ['text', 'email', 'long_text', 'number', 'money', 'reference', 'links', 'files'];
    const less = without(
      w.schema,
      w.type,
      ...gone,
      'label',
      'label_twice',
      'town_label',
      'town_twice',
    );
    if (deleted) await w.remove(id);
    const before = await w.search(tokens, named);
    const kept = less.type.fields.map((f) => f.id);
    const result = await w.erase(
      { id, fieldIds: kept, goneFields: 'all' },
      { schema: less.schema },
    );

    expect(newTraces(before, await w.search(tokens, named))).toEqual([]);
    expect((await w.rowsOf('record_unique_keys')).record_unique_keys).toEqual([]);
    for (const f of idsOf(w.type, ...gone)) expect(result.erased).toContain(f);
    expect(result.files).toEqual(values.files);
    // The fields added again, with the ids they had.
    const found = await w.db.read((tx) =>
      anyValue(tx, w.schema, { typeId: w.type.id, id, fieldIds: w.all }),
    );
    expect(found).toEqual([]);
    if (!deleted) {
      const row = await w.storeOf().get(w.type.id, id);
      for (const f of idsOf(w.type, ...gone)) expect(row?.values[f]).toBeUndefined();
    }
  });

  it('one that was emptied before its removal is named through its history alone', async () => {
    const id = await person('Elseqx', { url: 'https://elseqx.example.test/' });
    const url = idOf(w.type, 'url');
    await w.storeOf().update(w.type.id, id, {
      expectedVersion: 1,
      values: byId(w.type, { url: null }),
    });
    const less = without(w.schema, w.type, 'url');
    const before = await w.stored(id);
    const quiet = { id, fieldIds: idsOf(w.type, 'number') };
    const plain = await w.erase(quiet, { schema: less.schema });
    expect(plain.erased).not.toContain(url);
    const all = await w.erase({ ...quiet, goneFields: 'all' }, { schema: less.schema });
    expect(all.erased).toContain(url);
    expect(all.events).toEqual([]);
    expect(await w.stored(id)).toEqual(before);
  });

  it('with `equals` only the one that holds the value goes, however it is written', async () => {
    const id = await person('Emilqx', {
      phone: '+4917012345678',
      url: 'https://other.example.test/',
      untouched: 'Somebody else',
    });
    const less = without(w.schema, w.type, 'text', 'email', 'phone', 'url', 'untouched');
    const fields = ['text', 'email', 'phone', 'url', 'untouched'];
    const [text, email, phone, url, untouched] = idsOf(w.type, ...fields) as [string, ...string[]];
    const equals = [' EMILQX@erase.example.TEST ', '+49 170 (1234) 56-78', ''];
    const result = await w.erase(
      { id, fieldIds: [], goneFields: { equals } },
      { schema: less.schema },
    );
    for (const f of [email, phone]) expect(result.erased).toContain(f);
    for (const f of [text, url, untouched]) expect(result.erased).not.toContain(f);

    const row = await w.storeOf().get(w.type.id, id);
    expect(row?.values[email as string]).toBeUndefined();
    expect(row?.values[phone as string]).toBeUndefined();
    expect(row?.values[text]).toBe('Emilqx');
    expect(row?.values[url as string]).toBe('https://other.example.test/');
    const places = async (token: string) =>
      (await w.search([token])).map((h) => h.table).filter((t) => !TRAIL.includes(t));
    expect(await places('17012345678')).toEqual([]);
    expect(await places('emilqx@erase')).toEqual([]);
  });

  it('with `equals` one that held the value once is named, and its value of now stays findable', async () => {
    const other = await world(store);
    const id = await other.create({ text: 'Mia', email: 'miaqx@erase.example.test' });
    await other.storeOf().update(other.type.id, id, {
      expectedVersion: 1,
      values: byId(other.type, { email: 'office@erase.example.test' }),
    });
    const email = idOf(other.type, 'email');
    await inChange(other.db, (tx) =>
      tx.query(
        `update tenant.record_index_fields set ready = true, ready_at = now()
          where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    const root = {
      op: 'eq',
      left: { field: email },
      right: { value: 'office@erase.example.test' },
    };
    const find = async () => {
      const filter = { v: 1, root } as never;
      return (await other.storeOf().list({ typeId: other.type.id, filter })).rows.map((r) => r.id);
    };
    const keys = async () =>
      (await other.rowsOf('record_unique_keys')).record_unique_keys?.filter((k) =>
        k.includes(email),
      );
    expect(await find()).toEqual([id]);
    const before = await keys();
    expect(before).toHaveLength(1);
    const less = without(other.schema, other.type, 'email', 'label', 'label_twice');
    const erase = (equal: string) =>
      other.erase({ id, fieldIds: [], goneFields: { equals: [equal] } }, { schema: less.schema });

    // Its history holds the value: it is named for the redaction.
    expect((await erase('miaqx@erase.example.test')).erased).toContain(email);
    expect(await keys()).toEqual(before);
    // The field added again: the index answers for the value that stayed.
    expect(await find()).toEqual([id]);

    expect((await erase('office@erase.example.test')).erased).toContain(email);
    expect(await keys()).toEqual([]);
    expect(await find()).toEqual([]);
    const row = await other.storeOf().get(other.type.id, id);
    expect(row?.values[email]).toBeUndefined();
  });

  it('with `equals` the unique key goes too where only the history tells the field', async () => {
    const other = await world(store);
    // Without an index entry nothing in a typed table says which field a column was.
    const fields = other.type.fields.map((f) => (f.key === 'text' ? { ...f, indexed: false } : f));
    const type = { ...other.type, fields };
    const schema = { types: other.schema.types.map((t) => (t.id === type.id ? type : t)) };
    const values = { text: 'Piaqx', email: 'piaqx@erase.example.test' };
    const id = await other.create(values, schema);
    const text = idOf(type, 'text');
    const keys = async () =>
      (await other.rowsOf('record_unique_keys')).record_unique_keys?.filter((k) =>
        k.includes(text),
      );
    expect(await keys()).toHaveLength(1);
    const less = without(schema, type, 'text', 'label', 'label_twice', 'town_label', 'town_twice');
    const goneFields = { equals: [values.text] };
    const result = await other.erase({ id, fieldIds: [], goneFields }, { schema: less.schema });
    expect(result.erased).toContain(text);
    expect(await keys()).toEqual([]);
    expect((await other.storeOf().get(type.id, id))?.values[text]).toBeUndefined();
  });

  it('a removed field named by its id goes without the others', async () => {
    const id = await person('Gustavqx', {
      url: 'https://gustavqx.example.test/',
      untouched: 'Stay',
    });
    const less = without(w.schema, w.type, 'url', 'untouched');
    const [url, untouched] = idsOf(w.type, 'url', 'untouched') as [string, string];
    const held = () =>
      w.db.read((tx) =>
        anyValue(tx, less.schema, { typeId: w.type.id, id, fieldIds: [url, untouched] }),
      );
    expect(await held()).toEqual([url, untouched]);
    const result = await w.erase({ id, fieldIds: [url] }, { schema: less.schema });
    expect(result.erased).toContain(url);
    expect(result.events).toHaveLength(1);
    expect(await held()).toEqual([untouched]);
    const index = w.index.replace('tenant.', '');
    const entries = (await w.rowsOf(index))[index] as string[];
    expect(entries.filter((e) => e.includes(id) && e.includes(url))).toEqual([]);
    expect(entries.filter((e) => e.includes(id) && e.includes(untouched))).toHaveLength(1);
  });
});
