// What a reader gets of a record that was emptied (step T12IS03b; docs/contracts/records.md §6.13):
// the history with the mark of `eraseRecordValues`, and with the mark put into the older rows by hand
// as the later walk over the history does it. The mark itself leaves the store on no way, and a field
// the reader may not see is named nowhere.
import type { TenantDb, TenantReadTx } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  ConflictError,
  createRecordStore,
  type FieldChanges,
  type HistoryEntry,
  type SchemaView,
} from '../../src/index.ts';
import { ERASED } from '../../src/store/erase.ts';
import { changedSince, withoutMarks } from '../../src/store/history.ts';
import { markHistory } from './marks.ts';
import { actor, byId, idOf, idsOf, STORES, type World, without, worlds } from './support.ts';

const { world, purge } = worlds();
afterAll(purge);

const allow = { allow: true };
const NONE = [null, null];

describe.each(STORES)('%s storage', (store) => {
  let w: World;
  beforeAll(async () => {
    w = await world(store);
  });
  const person = (name: string, more: Record<string, unknown> = {}) =>
    w.create({ text: name, email: `${name.toLowerCase()}@erase.example.test`, ...more });
  const hiding = (...keys: string[]): AccessPolicy => ({
    types: {
      [w.type.id]: {
        ...{ read: allow, create: allow, update: allow, delete: allow, readonly: [] },
        hidden: idsOf(w.type, ...keys),
      },
      // What is calculated from the town is seen by who may read the town.
      [w.town.id]: { read: allow, create: allow, update: allow, delete: allow, hidden: [] },
    },
  });
  const entriesOf = async (
    id: string,
    policy: AccessPolicy = hiding(),
    schema: SchemaView = w.schema,
  ): Promise<HistoryEntry[]> => {
    const reader = createRecordStore({ db: w.db, schema, policy, actor });
    const { entries } = await reader.history(w.type.id, id, { limit: 100 });
    expect(JSON.stringify(entries)).not.toContain('$erased');
    return entries;
  };
  const mark = (id: string, ...keys: string[]) =>
    markHistory(w.tenant, w.type.id, id, idsOf(w.type, ...keys));
  const keyed = (ids: readonly string[] | undefined) =>
    ids?.map((id) => w.type.fields.find((f) => f.id === id)?.key).sort();

  it('shows an emptied field as empty and names it, before and after the older rows are marked', async () => {
    const id = await person('Hannaqx', { long_text: 'a story', number: 7 });
    await w.erase({ id, fieldIds: idsOf(w.type, 'text', 'long_text') });
    const [text, long, number] = idsOf(w.type, 'text', 'long_text', 'number') as [
      string,
      string,
      string,
    ];
    const [erasure, made] = await entriesOf(id);
    expect(erasure).toMatchObject({ version: 2, action: 'update' });
    expect(keyed(erasure?.erased)).toEqual(
      ['label', 'label_twice', 'long_text', 'text', 'town_label', 'town_twice'].sort(),
    );
    for (const f of erasure?.erased ?? []) expect(erasure?.changes[f]).toEqual(NONE);
    expect(Object.keys(erasure?.changes ?? {}).sort()).toEqual([...(erasure?.erased ?? [])].sort());
    // Its own older row is as it was until the walk.
    expect(made).not.toHaveProperty('erased');
    expect(made?.changes[text]).toEqual([null, 'Hannaqx']);

    await mark(id, 'text', 'long_text');
    const [, marked] = await entriesOf(id);
    expect(keyed(marked?.erased)).toEqual(['long_text', 'text']);
    expect(marked?.changes[text]).toEqual(NONE);
    expect(marked?.changes[long]).toEqual(NONE);
    expect(marked?.changes[number]).toEqual([null, 7]);
  });

  it('names no field the reader may not see, in neither member, nor that there is one', async () => {
    const id = await person('Ingeqx', { long_text: 'first', number: 1 });
    const system = w.storeOf();
    // A version that changed only what will be hidden, one that changed both, and one of neither.
    for (const values of [
      { long_text: 'second' },
      { long_text: 'third', number: 2 },
      { url: 'https://a.example.test' },
    ]) {
      await system.update(w.type.id, id, {
        expectedVersion: await w.version(id),
        values: byId(w.type, values),
      });
    }
    const untouched = await entriesOf(id, hiding('long_text', 'text'));
    await mark(id, 'long_text', 'text');
    // The same answer as before the marks, byte for byte: no member, no empty list, no count.
    const hidden = await entriesOf(id, hiding('long_text', 'text'));
    expect(JSON.stringify(hidden)).toBe(JSON.stringify(untouched));
    expect(hidden.map((e) => e.version)).toEqual([4, 3, 1]);

    await w.erase({ id, fieldIds: idsOf(w.type, 'long_text', 'number') });
    for (const e of await entriesOf(id, hiding('long_text', 'text'))) {
      for (const f of idsOf(w.type, 'long_text', 'text')) {
        expect(e.erased ?? []).not.toContain(f);
        expect(Object.keys(e.changes)).not.toContain(f);
      }
    }
    // `text` is hidden, and with it what is calculated from it.
    const [erasure] = await entriesOf(id, hiding('long_text', 'text'));
    expect(keyed(erasure?.erased)).toEqual(['number']);
    // An erasure of hidden fields alone is no entry, as any change of them.
    await w.erase({ id, fieldIds: idsOf(w.type, 'text') });
    expect((await entriesOf(id, hiding('long_text', 'text')))[0]?.version).toBe(erasure?.version);
    expect((await entriesOf(id))[0]?.version).toBe((erasure?.version ?? 0) + 1);
  });

  it('names no field the type no longer has', async () => {
    const id = await person('Juttaqx', { url: 'https://jutta.example.test' });
    await w.erase({ id, fieldIds: idsOf(w.type, 'url', 'email') });
    const less = without(w.schema, w.type, 'url');
    const [erasure] = await entriesOf(id, hiding(), less.schema);
    expect(erasure?.erased).toContain(idOf(w.type, 'email'));
    expect(erasure?.erased).not.toContain(idOf(w.type, 'url'));
    expect(erasure?.changes).not.toHaveProperty(idOf(w.type, 'url'));
  });

  it('pages over entries with nothing but erased fields, each once', async () => {
    const id = await person('Karlaqx');
    for (const text of ['Karlaqx B', 'Karlaqx C']) {
      await w.storeOf().update(w.type.id, id, {
        expectedVersion: await w.version(id),
        values: byId(w.type, { text }),
      });
    }
    await w.erase({ id, fieldIds: idsOf(w.type, 'text') });
    await mark(id, 'text', 'label', 'label_twice', 'town_label', 'town_twice');
    const seen: number[] = [];
    let cursor: string | undefined;
    do {
      const page = await w
        .storeOf()
        .history(w.type.id, id, { limit: 1, ...(cursor ? { cursor } : {}) });
      seen.push(...page.entries.map((e) => e.version));
      cursor = page.nextCursor;
    } while (cursor && seen.length < 20);
    expect(seen).toEqual([4, 3, 2, 1]);
  });

  it('answers for a record nothing was erased of exactly what is stored, in as many statements', async () => {
    const plain = await person('Lenaqx', {
      money: { amount: 5, currency: 'EUR' },
      multi_choice: ['other'],
    });
    await w.storeOf().update(w.type.id, plain, {
      expectedVersion: 1,
      values: byId(w.type, { text: 'Lena', number: 3 }),
    });
    const emptied = await person('Marthaqx');
    await w.erase({ id: emptied, fieldIds: idsOf(w.type, 'text') });
    const read = async (id: string) => {
      const sent: string[] = [];
      const db: TenantDb = {
        ...w.db,
        tenantId: w.db.tenantId,
        read: (fn) =>
          w.db.read((tx) => {
            const counted: TenantReadTx = {
              ...tx,
              query: (text: string, params?: readonly unknown[]) => {
                sent.push(text);
                return tx.query(text, params as never);
              },
            } as TenantReadTx;
            return fn(counted);
          }),
      };
      const s = createRecordStore({ db, schema: w.schema, policy: hiding(), actor });
      return { page: await s.history(w.type.id, id), statements: sent.length };
    };
    const { page, statements } = await read(plain);
    expect(statements).toBe(3);
    expect((await read(emptied)).statements).toBe(3);
    const { history } = await w.stored(plain);
    const expected = [...history].reverse().map((h, i) => ({
      version: Number(h.version),
      at: page.entries[i]?.at,
      action: h.action,
      actor: { userId: actor.userId, staff: false, system: false },
      changes: h.changes,
    }));
    expect(JSON.stringify(page)).toBe(JSON.stringify({ entries: expected }));
  });

  it('a save on an old version brings no erased value back, and one of another field still merges', async () => {
    const id = await person('Norma', { long_text: 'kept', untouched: 'a' });
    await w.erase({ id, fieldIds: idsOf(w.type, 'text', 'email') });
    await mark(id, 'text', 'email');
    const since = await w.db.read((tx) => changedSince(tx, w.type, id, 1, 2));
    // The names of the fields alone, and every one of them.
    expect([...since.fields].sort()).toEqual(
      idsOf(w.type, 'text', 'email', 'label', 'label_twice', 'town_label', 'town_twice').sort(),
    );
    const save = (values: Record<string, unknown>) =>
      w.storeOf().update(w.type.id, id, { expectedVersion: 1, values: byId(w.type, values) });
    for (const values of [
      { text: 'Norma', email: 'norma@erase.example.test' },
      { email: 'norma@erase.example.test', untouched: 'b' },
    ]) {
      const refused = await save(values).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(ConflictError);
      expect(JSON.stringify(refused)).not.toMatch(/\$erased/);
      expect((refused as ConflictError).current.values).not.toHaveProperty(idOf(w.type, 'email'));
    }
    const merged = await save({ untouched: 'b' });
    expect(merged.version).toBe(3);
    const now = await w.storeOf().get(w.type.id, id);
    expect(now?.values).not.toHaveProperty(idOf(w.type, 'text'));
    expect(now?.values[idOf(w.type, 'untouched_loud')]).toBe('b!');
    // What is calculated from an erased field is calculated from nothing.
    expect(now?.values[idOf(w.type, 'label_twice')]).toBe(' /  again');
    expect(JSON.stringify(now)).not.toMatch(/Norma|\$erased/i);
  });

  it('a value written after the erasure is shown, with nothing before it', async () => {
    const id = await person('Olgaqx');
    await w.erase({ id, fieldIds: idsOf(w.type, 'text') });
    await w.storeOf().update(w.type.id, id, {
      expectedVersion: 2,
      values: byId(w.type, { text: 'Olga again' }),
    });
    const [again] = await entriesOf(id);
    expect(again).not.toHaveProperty('erased');
    expect(again?.changes[idOf(w.type, 'text')]).toEqual([null, 'Olga again']);
  });
});

describe('withoutMarks', () => {
  const changes = (value: unknown) => value as FieldChanges;

  it('empties both sides when one is marked, in the order of the fields', () => {
    const money = { amount: 1, currency: 'EUR' };
    const given = { a: [null, 'x'], b: [ERASED, 'y'], c: [money, ERASED], d: [['p'], money] };
    const { changes: shown, erased } = withoutMarks(changes(given));
    expect(Object.entries(shown)).toEqual([
      ['a', [null, 'x']],
      ['b', NONE],
      ['c', NONE],
      ['d', [['p'], money]],
    ]);
    expect(erased).toEqual(['b', 'c']);
    expect(given.b).toEqual([ERASED, 'y']);
  });

  it('gives changes without a mark back as they are', () => {
    const given = changes({ a: [null, '$erased'], b: [['$erased'], null] });
    expect(withoutMarks(given).changes).toBe(given);
    expect(withoutMarks(given).erased).toEqual([]);
  });
});
