// Which fields an erasure empties and what it says of them (step T12IS03): required and locked ones,
// not a number of the store; calculated ones that read them, directly, through one another and
// through a job; two currencies; and a second call, which changes nothing.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecordStore } from '../../src/index.ts';
import { anyValue, ERASED, eraseRecordValues, otherCopy } from '../../src/store/erase.ts';
import {
  actor,
  byId,
  cause,
  idOf,
  idsOf,
  inChange,
  keysOf,
  newTraces,
  STORES,
  type World,
  worlds,
} from './support.ts';

const { world, purge } = worlds();
afterAll(purge);
const MARK = [ERASED, ERASED];

describe.each(STORES)('%s storage', (store) => {
  let w: World;
  beforeAll(async () => {
    w = await world(store);
  });
  const values = async (id: string) => (await w.storeOf().get(w.type.id, id))?.values ?? {};
  const value = async (id: string, key: string) => (await values(id))[idOf(w.type, key)] ?? null;
  const held = (id: string, fieldIds = w.all) =>
    w.db.read((tx) => anyValue(tx, w.schema, { typeId: w.type.id, id, fieldIds }));
  const person = async (name: string, more: Record<string, unknown> = {}) => {
    const email = `${name.toLowerCase()}@erase.example.test`;
    const id = await w.create({ text: name, email, ...more });
    await w.runJobs(w.type.id, id);
    return id;
  };

  it('empties a required field and one its user may not write, but not a number of the store', async () => {
    const id = await person('Wilmaqx');
    const [text, number] = idsOf(w.type, 'text', 'number_given');
    const allow = { allow: true };
    const rule = { read: allow, create: allow, update: allow, delete: allow, hidden: [] };
    const policy = { types: { [w.type.id]: { ...rule, readonly: [text as string] } } };
    const locked = createRecordStore({ db: w.db, schema: w.schema, policy, actor });
    await locked.update(w.type.id, id, {
      expectedVersion: 1,
      values: byId(w.type, { text: null, number: 4 }),
    });
    expect(await value(id, 'text')).toBe('Wilmaqx');

    const given = await value(id, 'number_given');
    const result = await w.erase({ id, fieldIds: [text, number] as string[] });
    expect(await value(id, 'text')).toBeNull();
    expect(await value(id, 'number_given')).toBe(given);
    expect(result.erased).toContain(text);
    expect(result.erased).not.toContain(number);
    expect(await held(id, [text, number] as string[])).toEqual([]);
  });

  it('leaves nothing in a calculated field, with the save, by a job and through another one', async () => {
    const town = await w.addTown('Kleinstadt');
    const id = await person('Ottilieqx', { reference: town });
    expect(await value(id, 'label_twice')).toBe('Ottilieqx / ottilieqx@erase.example.test again');
    expect(await value(id, 'town_label')).toBe('Kleinstadt Ottilieqx');
    expect(await value(id, 'town_twice')).toBe('Kleinstadt Ottilieqx twice');

    const before = await w.search(['ottilieqx']);
    const result = await w.erase({ id, fieldIds: idsOf(w.type, 'text', 'email') });
    const calculated = ['label', 'label_twice', 'town_label', 'town_twice'];
    expect(keysOf(w.type, result.erased)).toEqual([...calculated, 'email', 'text'].sort());
    expect(newTraces(before, await w.search(['ottilieqx']))).toEqual([]);
    expect(await value(id, 'label_twice')).toBe(' /  again');
    expect(await value(id, 'town_label')).toBeNull();
    expect(await value(id, 'town_twice')).toBe(' twice');
    const { history } = await w.stored(id);
    expect(history.at(-1)?.changes).toEqual(
      Object.fromEntries(result.erased.map((f) => [f, MARK])),
    );

    await w.runJobs(w.type.id, id);
    expect(newTraces(before, await w.search(['ottilieqx']))).toEqual([]);
    expect(await value(id, 'town_label')).toBe('Kleinstadt ');
    expect(await value(id, 'town_twice')).toBe('Kleinstadt  twice');
  });

  it('removes the text of an earlier formula, and of one that no longer holds', async () => {
    const id = await person('Altformelqx', { untouched: 'Free text' });
    const formulas: Record<string, string> = {
      label: 'untouched & "?"',
      label_twice: 'no_such_field & "?"',
    };
    const fields = w.type.fields.map((f) => {
      const formula = formulas[f.key];
      return formula === undefined ? f : { ...f, computed: { formula } };
    });
    const later = { ...w.type, fields };
    const schema = { types: w.schema.types.map((t) => (t.id === later.id ? later : t)) };
    const before = await w.search(['altformelqx']);
    const result = await w.erase({ id, fieldIds: idsOf(w.type, 'text', 'email') }, { schema });
    expect(newTraces(before, await w.search(['altformelqx']))).toEqual([]);
    for (const f of idsOf(w.type, 'label', 'label_twice')) expect(result.erased).toContain(f);
    const { row } = await w.stored(id);
    const json = (row.data ?? row.extra) as Record<string, unknown>;
    expect(json[idOf(w.type, 'label')]).toBe('Free text?');
    expect(json).not.toHaveProperty(idOf(w.type, 'label_twice'));
  });

  it('names only what was asked for and what reads it', async () => {
    const id = await person('Ignazqx', { untouched: 'Free text' });
    const result = await w.erase({ id, fieldIds: idsOf(w.type, 'untouched') });
    expect(keysOf(w.type, result.erased)).toEqual(['untouched', 'untouched_loud']);
    expect(await value(id, 'text')).toBe('Ignazqx');
    expect(await value(id, 'label')).toBe('Ignazqx / ignazqx@erase.example.test');
  });

  it('empties a record with two currencies, also where a formula adds them', async () => {
    const mixed = {
      ...w.type,
      fields: [
        ...w.type.fields,
        {
          id: '0190a5e0-0000-7000-8000-00000000f001',
          key: 'sum',
          type: 'money' as const,
          computed: { formula: 'money + second_money' },
        },
      ],
    };
    const schema = { types: w.schema.types.map((t) => (t.id === w.type.id ? mixed : t)) };
    const id = await person('Zweigeld', {
      money: { amount: 71_234_567, currency: 'EUR' },
      second_money: { amount: 81_234_567, currency: 'CHF' },
    });
    const fieldIds = idsOf(mixed, 'money', 'second_money', 'sum');
    expect(await held(id, fieldIds.slice(0, 2))).toHaveLength(2);
    // One of the two stays at first: the formula that mixes them does not stop the erasure.
    const first = await w.erase({ id, fieldIds: idsOf(mixed, 'text') }, { schema });
    expect(first.found).toBe(true);
    const result = await w.erase({ id, fieldIds }, { schema });
    expect(keysOf(mixed, result.erased)).toEqual(['money', 'second_money', 'sum']);
    expect(await held(id, fieldIds.slice(0, 2))).toEqual([]);
    const { row } = await w.stored(id);
    const text = JSON.stringify(row);
    for (const left of ['71234567', '81234567', '"CHF"', '"EUR"']) expect(text).not.toContain(left);
  });

  it('a second call changes nothing and names the fields again', async () => {
    const { values: planted } = await w.plant();
    const id = await w.create(planted);
    await w.runJobs(w.type.id, id);
    const first = await w.erase({ id, fieldIds: w.all });
    await w.runJobs(w.type.id, id);
    const tables = [w.table, w.index].map((t) => t.replace('tenant.', ''));
    const watched = [...tables, 'record_versions', 'search_index', 'record_links', 'change_log'];
    const before = await w.rowsOf(...watched);

    const copy = vi.spyOn(otherCopy, 'dropOtherCopy');
    const second = await w.erase({ id, fieldIds: w.all });
    expect(copy).toHaveBeenCalledWith(expect.anything(), w.type.id, id);
    copy.mockRestore();
    expect(second.events).toEqual([]);
    expect(second.erased).toEqual(first.erased);
    expect(await w.rowsOf(...watched)).toEqual(before);
  });

  it('a record somebody emptied by hand gets no version, and its fields are named', async () => {
    const id = await person('Handqx', { untouched: 'By hand' });
    await w.storeOf().update(w.type.id, id, {
      expectedVersion: 1,
      values: byId(w.type, { untouched: null }),
    });
    const before = await w.stored(id);
    const copy = vi.spyOn(otherCopy, 'dropOtherCopy');
    const result = await w.erase({ id, fieldIds: idsOf(w.type, 'untouched') });
    expect(copy).toHaveBeenCalledTimes(1);
    copy.mockRestore();
    expect(result).toMatchObject({ found: true, events: [], files: [] });
    expect(keysOf(w.type, result.erased)).toEqual(['untouched', 'untouched_loud']);
    expect(await w.stored(id)).toEqual(before);
  });

  it('lets go of a file the record held before, and names it until its bytes are gone', async () => {
    const [old, now] = [await w.addFile(), await w.addFile()];
    const id = await person('Aktenqx', { files: [old] });
    await w.storeOf().update(w.type.id, id, {
      expectedVersion: 1,
      values: byId(w.type, { files: [now] }),
    });
    const fieldIds = idsOf(w.type, 'files');
    const files = [old, now].sort();
    expect((await w.erase({ id, fieldIds })).files).toEqual(files);
    expect((await w.erase({ id, fieldIds })).files).toEqual(files);
    const rows = await w.owner((c) =>
      c.query<{ n: number }>(
        `update tenant.file_objects set deleted_at = now()
          where id = any($1::uuid[]) and detached_at is not null returning 1 as n`,
        [files],
      ),
    );
    expect(rows).toHaveLength(2);
    expect((await w.erase({ id, fieldIds })).files).toEqual([]);
  });

  it('a late save of an open form does not bring a value back through the merge', async () => {
    const id = await person('Spaetqx');
    await w.erase({ id, fieldIds: idsOf(w.type, 'text', 'url') });
    const save = (sent: Record<string, unknown>) =>
      w.storeOf().update(w.type.id, id, { expectedVersion: 1, values: byId(w.type, sent) });
    // Of `url` too, which was empty before: what was typed into the old form is about the person.
    await expect(save({ text: 'Spaetqx' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(save({ url: 'https://spaetqx.example.test/' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await save({ number: 5 });
    expect(await value(id, 'text')).toBeNull();
    expect(await value(id, 'label')).toBe(' / spaetqx@erase.example.test');
  });

  it('answers not found for a record and refuses a type, an id and a cause it does not know', async () => {
    const id = '0190a5e0-0000-7000-8000-00000000f0ff';
    expect(await w.erase({ id, fieldIds: w.all })).toEqual({
      found: false,
      erased: [],
      files: [],
      events: [],
    });
    expect(await held(id)).toEqual([]);
    await expect(w.erase({ id, typeId: id, fieldIds: [] })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(w.erase({ id: 'Nora', fieldIds: [] })).rejects.toThrow(/record id is not/);
    await expect(w.erase({ id, fieldIds: ['Nora'] })).rejects.toThrow(/field id is not/);
    await expect(w.erase({ id, fieldIds: [], cause: { kind: 'Nora asked' } })).rejects.toThrow(
      /short word/,
    );
  });

  it('an error of the database holds no value of the record', async () => {
    const id = await person('Fehlerqx');
    const table = w.table.replace('tenant.', '');
    const failing = inChange(w.db, (tx) => {
      const query = tx.query.bind(tx);
      // The erasing write meets a value of the wrong form: PostgreSQL then tells the value.
      const broken = {
        ...tx,
        query: (text: string, params?: readonly unknown[]) =>
          text.startsWith('update') && text.includes(table)
            ? query('select $1::text::int', ['Fehlerqx'])
            : query(text, params),
      } as typeof tx;
      return eraseRecordValues(broken, w.schema, {
        typeId: w.type.id,
        id,
        fieldIds: idsOf(w.type, 'text'),
        actor,
        cause,
      });
    });
    const error = await failing.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: '22P02' });
    const told =
      JSON.stringify([error, Object.getOwnPropertyNames(error as object)]) + String(error);
    expect(told + ((error as Error).stack ?? '')).not.toMatch(/fehlerqx/i);
    expect((error as Error).cause).toBeUndefined();
    expect(await value(id, 'text')).toBe('Fehlerqx');
  });
});
