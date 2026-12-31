// The own values of a user (autobuild/SPEC.md Q47.203; packages/records/src/personal/values.ts): the
// record store is asked first and once more after a write, what is out of reach is like nothing, and
// nothing of a colleague's comes into an answer, an error, a log or a trace.
import { registerPreCommitCheck, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { NotFoundError, personalValuesSql, type RecordRow } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lockOwnValues } from '../../../records/src/personal/lock.ts';
import { removeField, restoreField, updateField } from '../../src/personal/fields.ts';
import { forgetPersonal } from '../../src/personal/forget.ts';
import { countStatements } from '../support/statements.ts';
import {
  addField,
  type Desk,
  expectTraces,
  FIELDS_PART,
  fieldRows,
  HIDDEN,
  invalid,
  LIMITS,
  logged,
  logText,
  markRows,
  member,
  NOT_FOUND,
  OTHER,
  type OwnTenant,
  ownTenant,
  purgeOwnTenants,
  ROLE_WITHOUT,
  record,
  refusal,
  SCHEMA_WITHOUT,
  seed,
  sql,
  storeOf,
  TYPE,
  tracesOf,
  valueRows,
  valuesOf,
} from './own-support.ts';

let t: OwnTenant;
let other: OwnTenant;
beforeAll(async () => {
  t = await ownTenant();
  other = await ownTenant();
}, 60_000);
afterAll(purgeOwnTenants);

const UNKNOWN_FIELD = invalid({ path: 'values', code: 'unknown_field' });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** The one row of the user, or undefined. */
const rowOf = async (desk: Desk) => (await valueRows(desk))[0];
/** Marks the user's rows as out of reach since long ago, as the sweep does. */
const lose = (desk: Desk) =>
  sql(
    t,
    `update tenant.personal_values set lost_since = '2026-01-01'
      where tenant_id = $1::uuid and user_id = $2::uuid`,
    [t.tenantId, desk.userId],
  );
const eraseRows = (desk: Desk) =>
  sql(t, 'delete from tenant.personal_values where tenant_id = $1::uuid and user_id = $2::uuid', [
    t.tenantId,
    desk.userId,
  ]);
const deleteRecord = (id: string) =>
  t.db
    .read((tx) => Promise.resolve(tx.storage.records))
    .then((layout) =>
      sql(
        t,
        `update tenant.${layout === 'split' ? 'records_v2' : 'records'} set deleted_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, id],
      ),
    );

/** A store that is the real one for its first question, then `second` answers. */
const store2 = (desk: Desk, second: () => Promise<RecordRow[]>) => {
  const real = storeOf(desk);
  let asked = 0;
  return {
    getMany: (typeId: string, ids: string[]) => {
      asked += 1;
      return asked === 1 ? real.getMany(typeId, ids) : second();
    },
  };
};
/** A member with a text field, a record of theirs to write on, and the access to the values. */
async function world() {
  const me = member(t);
  const [field, more, id] = [await addField(me), await addField(me), await record(t)];
  return { me, field: field.id, more: more.id, id, values: valuesOf(me) };
}

/** The ids that must be answered like one nobody has, each with own values of the caller. */
async function outOfReach(me: Desk, field: string) {
  const data = { [field]: 'SENTINEL-VALUE' };
  const [gone, hidden] = [await record(t), await record(t, HIDDEN)];
  const [foreign, ofOther] = [await record(other), await record(t, '', OTHER)];
  await deleteRecord(gone);
  const never = newId();
  for (const id of [gone, hidden, foreign, ofOther, never]) {
    await sql(
      t,
      `insert into tenant.personal_values (tenant_id, type_id, record_id, user_id, data)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::jsonb)`,
      [t.tenantId, TYPE, id, me.userId, JSON.stringify(data)],
    );
  }
  return { gone, hidden, foreign, ofOther, never };
}

describe('own values: get', () => {
  it('own values 1: what was written, by record and field, for its owner alone', async () => {
    const { me, field, more, id, values } = await world();
    const second = await record(t);
    const empty = await record(t);
    await values.set(TYPE, id, { [field]: 'call back', [more]: ' in May ' });
    await values.set(TYPE, second, { [field]: 'two' });
    expect(await values.get(TYPE, [second, id, empty])).toEqual({
      [id]: { [field]: 'call back', [more]: ' in May ' },
      [second]: { [field]: 'two' },
    });
    const colleague = member(t);
    const theirs = await addField(colleague);
    expect(await valuesOf(colleague).get(TYPE, [id, second])).toEqual({});
    await valuesOf(colleague).set(TYPE, id, { [theirs.id]: 'theirs' });
    expect(await valuesOf(colleague).get(TYPE, [id])).toEqual({ [id]: { [theirs.id]: 'theirs' } });
    expect(Object.keys((await values.get(TYPE, [id]))[id] ?? {}).sort()).toEqual(
      [field, more].sort(),
    );
    expect(await valueRows(me)).toHaveLength(2);
  });

  it('own values 2: the store is asked first, and only what it answered is read', async () => {
    const { me, field, id, values } = await world();
    const second = await record(t);
    await values.set(TYPE, id, { [field]: 'one' });
    await values.set(TYPE, second, { [field]: 'two' });
    const steps: string[] = [];
    const asked: unknown[] = [];
    const real = storeOf(me);
    const db: TenantDb = {
      ...t.db,
      read: (fn) =>
        t.db.read((tx) =>
          fn({
            ...tx,
            query: (text, params) => {
              steps.push(text === personalValuesSql(me.who, TYPE, []).text ? 'values' : 'fields');
              asked.push(params);
              return tx.query(text, params);
            },
          }),
        ),
    };
    const store = {
      getMany: async (typeId: string, ids: string[]) => {
        steps.push('getMany');
        return (await real.getMany(typeId, ids)).filter((row) => row.id === second);
      },
    };
    expect(await valuesOf(me, { db, store }).get(TYPE, [id, second, id])).toEqual({
      [second]: { [field]: 'two' },
    });
    expect(steps).toEqual(['getMany', 'values', 'fields']);
    expect(asked[0]).toEqual([t.tenantId, me.userId, TYPE, [second]]);
  });

  it('own values 3: a store that answers nothing: no statement at all, in get and in set', async () => {
    const { me, field, id } = await world();
    await valuesOf(me).set(TYPE, id, { [field]: 'one' });
    let asked = 0;
    const store = {
      getMany: async () => {
        asked += 1;
        return [];
      },
    };
    const values = valuesOf(me, { store });
    const count = await countStatements(async () => {
      expect(await values.get(TYPE, [id])).toEqual({});
      expect(await refusal(values.set(TYPE, id, { [field]: 'two' }))).toBe(NOT_FOUND);
    });
    expect([asked, count]).toEqual([2, 0]);
    expect((await rowOf(me))?.data).toEqual({ [field]: 'one' });
  });

  it('own values 4: out of reach, absent and nothing written are the same nothing', async () => {
    const { me, field, id, values } = await world();
    const ids = await outOfReach(me, field);
    for (const one of [...Object.values(ids), id, 'nonsense', '__proto__']) {
      expect(JSON.stringify(await values.get(TYPE, [one])), one).toBe('{}');
    }
    // Among others too: the one that is in reach is all there is.
    await values.set(TYPE, id, { [field]: 'seen' });
    expect(await values.get(TYPE, [...Object.values(ids), id])).toEqual({
      [id]: { [field]: 'seen' },
    });
    // The type taken from the role, out of the configuration, and one there never was.
    for (const store of [storeOf(me, ROLE_WITHOUT), storeOf(me, undefined, SCHEMA_WITHOUT)]) {
      expect(JSON.stringify(await valuesOf(me, { store }).get(TYPE, [id]))).toBe('{}');
    }
    expect(JSON.stringify(await values.get(newId(), [id]))).toBe('{}');
  });

  it('own values 5: the same number of statements for each of them', async () => {
    const { me, field, values } = await world();
    const ids = await outOfReach(me, field);
    const get: number[] = [];
    const set: number[] = [];
    for (const id of Object.values(ids)) {
      get.push(await countStatements(async () => void (await values.get(TYPE, [id]))));
      set.push(
        await countStatements(
          async () => void (await refusal(values.set(TYPE, id, { [field]: 'x' }))),
        ),
      );
    }
    expect(new Set(get).size).toBe(1);
    expect(new Set(set).size).toBe(1);
  });

  it('own values 6: 200 records at once, 201 are refused, repeated ones count once', async () => {
    const { field, id, values } = await world();
    await values.set(TYPE, id, { [field]: 'one' });
    const ids = [id, ...Array.from({ length: 199 }, () => newId())];
    const answer = { [id]: { [field]: 'one' } };
    expect(await values.get(TYPE, ids)).toEqual(answer);
    expect(await values.get(TYPE, [...ids, ...ids])).toEqual(answer);
    expect(await refusal(values.get(TYPE, [...ids, newId()]))).toBe(
      invalid({ path: 'recordIds', code: 'out_of_range' }),
    );
    expect(await values.get(TYPE, [])).toEqual({});
  });

  it('own values 7: an error of the store is no empty answer', async () => {
    const { me, field, id } = await world();
    const failure = new Error('the store is away');
    const store = { getMany: () => Promise.reject(failure) };
    const values = valuesOf(me, { store });
    await expect(values.get(TYPE, [id])).rejects.toBe(failure);
    await expect(values.set(TYPE, id, { [field]: 'x' })).rejects.toBe(failure);
    expect(await valueRows(me)).toEqual([]);
  });

  it('own values 8: a removed field is not shown, keeps its value and shows it again', async () => {
    const { me, field, more, id, values } = await world();
    await values.set(TYPE, id, { [field]: 'kept', [more]: 'seen' });
    await removeField(t.db, me.actor, me.who, { id: field });
    expect(await values.get(TYPE, [id])).toEqual({ [id]: { [more]: 'seen' } });
    await values.set(TYPE, id, { [more]: null });
    expect(await values.get(TYPE, [id])).toEqual({});
    expect((await rowOf(me))?.data).toEqual({ [field]: 'kept' });
    await restoreField(t.db, me.actor, me.who, { id: field });
    expect(await values.get(TYPE, [id])).toEqual({ [id]: { [field]: 'kept' } });
  });

  it('own values 9: an option that is taken away is not shown', async () => {
    const me = member(t);
    const id = await record(t);
    const values = valuesOf(me);
    const field = await addField(me, {
      type: 'multiChoice',
      options: [{ label: 'A' }, { label: 'B' }],
    });
    const [a, b] = field.options as [{ id: string; label: string }, { id: string; label: string }];
    await values.set(TYPE, id, { [field.id]: [b.id, a.id] });
    expect(await values.get(TYPE, [id])).toEqual({ [id]: { [field.id]: [a.id, b.id] } });
    const keep = (options: { id?: string; label: string }[]) =>
      updateField(t.db, me.actor, me.who, { id: field.id, options });
    await keep([a]);
    expect(await values.get(TYPE, [id])).toEqual({ [id]: { [field.id]: [a.id] } });
    expect(await refusal(values.set(TYPE, id, { [field.id]: [b.id] }))).toBe(
      invalid({ path: `values.${field.id}`, code: 'unknown_option' }),
    );
    await keep([{ label: 'C' }]);
    expect(await values.get(TYPE, [id])).toEqual({});
  });

  it("own values 10: a colleague's field in one's own row is never shown", async () => {
    const { me, field, id, values } = await world();
    const theirs = await addField(member(t));
    await values.set(TYPE, id, { [field]: 'mine' });
    await sql(
      t,
      `update tenant.personal_values set data = data || $3::jsonb
        where tenant_id = $1::uuid and user_id = $2::uuid`,
      [t.tenantId, me.userId, JSON.stringify({ [theirs.id]: 'x', [newId()]: 'y' })],
    );
    expect(await values.get(TYPE, [id])).toEqual({ [id]: { [field]: 'mine' } });
  });
});

describe('own values: set', () => {
  it('own values 11: a record out of reach is refused like one nobody has, and nothing is written', async () => {
    const { me, field, id, values } = await world();
    const ids = await outOfReach(me, field);
    const before = [await valueRows(me), await tracesOf(me)];
    for (const one of [...Object.values(ids), 'nonsense', '__proto__']) {
      expect(await refusal(values.set(TYPE, one, { [field]: 'x' })), one).toBe(NOT_FOUND);
      // Also when the values are wrong: the record is asked for first.
      expect(await refusal(values.set(TYPE, one, { [newId()]: 'x' })), one).toBe(NOT_FOUND);
    }
    for (const store of [storeOf(me, ROLE_WITHOUT), storeOf(me, undefined, SCHEMA_WITHOUT)]) {
      const set = valuesOf(me, { store }).set(TYPE, id, { [field]: 'x' });
      expect(await refusal(set)).toBe(NOT_FOUND);
    }
    expect(await refusal(values.set(newId(), id, { [field]: 'x' }))).toBe(NOT_FOUND);
    expect([await valueRows(me), await tracesOf(me)]).toEqual(before);
  });

  it('own values 12: an id that is no own field in use here is refused once, without the id', async () => {
    const { me, field, more, id, values } = await world();
    const theirs = await addField(member(t));
    const elsewhere = await addField(me, { typeId: OTHER });
    await removeField(t.db, me.actor, me.who, { id: more });
    const foreign = [
      theirs.id,
      more,
      elsewhere.id,
      newId(),
      'nonsense',
      '__proto__',
      'constructor',
    ];
    for (const one of foreign) {
      const entry = (value: unknown) => Object.fromEntries([[one, value]]);
      expect(await refusal(values.set(TYPE, id, entry('x'))), one).toBe(UNKNOWN_FIELD);
      expect(await refusal(values.set(TYPE, id, entry(null))), one).toBe(UNKNOWN_FIELD);
      const beside = Object.fromEntries([
        [field, 'good'],
        [one, 'x'],
      ]);
      expect(await refusal(values.set(TYPE, id, beside)), one).toBe(UNKNOWN_FIELD);
    }
    const all = Object.fromEntries(foreign.map((one) => [one, 'x']));
    expect(await refusal(values.set(TYPE, id, all))).toBe(UNKNOWN_FIELD);
    expect(await valueRows(me)).toEqual([]);
  });

  it('own values 13: what is wrong with an own field is not told beside a foreign one', async () => {
    const me = member(t);
    const id = await record(t);
    const [number, date] = [
      await addField(me, { type: 'number' }),
      await addField(me, { type: 'date' }),
    ];
    const values = valuesOf(me);
    const wrong = { [number.id]: 'many', [date.id]: '2026-02-30' };
    expect(await refusal(values.set(TYPE, id, wrong))).toBe(
      invalid(
        { path: `values.${number.id}`, code: 'invalid_type' },
        { path: `values.${date.id}`, code: 'invalid_format' },
      ),
    );
    expect(await refusal(values.set(TYPE, id, { ...wrong, [newId()]: 1 }))).toBe(UNKNOWN_FIELD);
    expect(await valueRows(me)).toEqual([]);
  });

  it('own values 14: 1 to 100 values at a time', async () => {
    const { id, values } = await world();
    const some = (n: number) => Object.fromEntries(Array.from({ length: n }, () => [newId(), 1]));
    const range = invalid({ path: 'values', code: 'out_of_range' });
    expect(await refusal(values.set(TYPE, id, {}))).toBe(range);
    expect(await refusal(values.set(TYPE, id, some(101)))).toBe(range);
    expect(await refusal(values.set(TYPE, id, some(100)))).toBe(UNKNOWN_FIELD);
  });

  it('own values 15: the values of others stay, null and an empty text remove one, the last takes the row', async () => {
    const { me, field, more, id, values } = await world();
    await values.set(TYPE, id, { [field]: 'one', [more]: 'two' });
    await values.set(TYPE, id, { [field]: 'three' });
    expect((await rowOf(me))?.data).toEqual({ [field]: 'three', [more]: 'two' });
    await values.set(TYPE, id, { [field]: null });
    expect((await rowOf(me))?.data).toEqual({ [more]: 'two' });
    await values.set(TYPE, id, { [more]: '  ' });
    expect(await valueRows(me)).toEqual([]);
    // Nothing to remove is no error, and makes no row.
    await values.set(TYPE, id, { [more]: null });
    expect(await valueRows(me)).toEqual([]);
    expect(await markRows(me)).toEqual([{ has_fields: true }]);
    // Two fields and five times values.
    await expectTraces(me, 7);
  });

  it('own values 16: bytes of a record in UTF-8, at the limit and above', async () => {
    const { me, field, more, id } = await world();
    const text = 'ä€😀';
    const valueBytes = Buffer.byteLength(JSON.stringify({ [field]: text }));
    const values = valuesOf(me, { limits: { ...LIMITS, valueBytes } });
    await values.set(TYPE, id, { [field]: text });
    const large = invalid({ path: 'values', code: 'too_large' });
    expect(await refusal(values.set(TYPE, id, { [field]: `${text}x` }))).toBe(large);
    // What stands already counts, also under a removed field.
    expect(await refusal(values.set(TYPE, id, { [more]: 'x' }))).toBe(large);
    await removeField(t.db, me.actor, me.who, { id: field });
    expect(await refusal(values.set(TYPE, id, { [more]: 'x' }))).toBe(large);
    expect((await rowOf(me))?.data).toEqual({ [field]: text });
  });

  it('own values 17: the number of records, at the limit and above', async () => {
    const { me, field, id } = await world();
    const [second, third] = [await record(t), await record(t)];
    const values = valuesOf(me, { limits: { ...LIMITS, valueRecords: 2 } });
    await values.set(TYPE, id, { [field]: 'one' });
    await values.set(TYPE, second, { [field]: 'two' });
    expect(await refusal(values.set(TYPE, third, { [field]: 'three' }))).toBe(
      invalid({ path: 'records', code: 'too_many' }),
    );
    // A row there is may change, and one that goes makes room. A colleague's do not count.
    await values.set(TYPE, second, { [field]: 'changed' });
    await values.set(TYPE, id, { [field]: null });
    await values.set(TYPE, third, { [field]: 'three' });
    expect(await valueRows(me)).toHaveLength(2);
    const colleague = member(t);
    const theirs = await addField(colleague);
    const limits = { ...LIMITS, valueRecords: 1 };
    await valuesOf(colleague, { limits }).set(TYPE, id, { [theirs.id]: 'x' });
  });

  it('own values 18: the size PostgreSQL refuses is too large, without the row', async () => {
    const me = member(t);
    const id = await record(t);
    const fields: string[] = [];
    for (let i = 0; i < 4; i++) fields.push((await addField(me)).id);
    const values = valuesOf(me, { limits: { ...LIMITS, valueBytes: 1_000_000 } });
    const given = Object.fromEntries(fields.map((field) => [field, 'SENTINEL'.repeat(2400)]));
    expect(await refusal(values.set(TYPE, id, given))).toBe(
      invalid({ path: 'values', code: 'too_large' }),
    );
    expect(await valueRows(me)).toEqual([]);
  });

  it('own values 19: writing takes the mark of a lost record away', async () => {
    const { me, field, id, values } = await world();
    await values.set(TYPE, id, { [field]: 'one' });
    await lose(me);
    expect((await rowOf(me))?.lost_since).not.toBeNull();
    await values.set(TYPE, id, { [field]: 'two' });
    expect((await rowOf(me))?.lost_since).toBeNull();
  });

  it('own values 20: two at once on one record with different fields keep both', async () => {
    for (let round = 0; round < 10; round++) {
      const { me, field, more, id, values } = await world();
      if (round % 2 === 1) await values.set(TYPE, id, { [field]: 'before' });
      await Promise.all([
        values.set(TYPE, id, { [field]: 'one' }),
        values.set(TYPE, id, { [more]: 'two' }),
      ]);
      expect((await valueRows(me)).map((row) => row.data)).toEqual([
        { [field]: 'one', [more]: 'two' },
      ]);
    }
  }, 60_000);

  it('own values 21: a first note at once with the last room for a record: one of the two', async () => {
    const { me, field, id } = await world();
    const second = await record(t);
    const values = valuesOf(me, { limits: { ...LIMITS, valueRecords: 1 } });
    const done = await Promise.allSettled(
      [id, second].map((one) => values.set(TYPE, one, { [field]: 'x' })),
    );
    expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await valueRows(me)).toHaveLength(1);
  });
});

describe('own values: reach lost while writing', () => {
  /** What the second question does before it answers that the record is out of reach. */
  const losing = (me: Desk, meanwhile: () => Promise<unknown> = async () => {}) =>
    valuesOf(me, {
      store: store2(me, async () => {
        await meanwhile();
        return [];
      }),
    });

  it('own values 22: without a row before, what was written is gone', async () => {
    const { me, field, id } = await world();
    let written: unknown;
    const values = losing(me, async () => {
      written = (await rowOf(me))?.data;
    });
    expect(await refusal(values.set(TYPE, id, { [field]: 'new' }))).toBe(NOT_FOUND);
    // It was asked behind the commit.
    expect(written).toEqual({ [field]: 'new' });
    expect(await valueRows(me)).toEqual([]);
    // Two fields, the write and the taking back.
    await expectTraces(me, 4);
  });

  it('own values 23: with a row before, it stands again and its 30 days begin anew', async () => {
    const { me, field, more, id, values } = await world();
    await values.set(TYPE, id, { [field]: 'old', [more]: 'too' });
    await lose(me);
    expect(await refusal(losing(me).set(TYPE, id, { [field]: 'new', [more]: null }))).toBe(
      NOT_FOUND,
    );
    expect(await rowOf(me)).toEqual({
      record_id: id,
      data: { [field]: 'old', [more]: 'too' },
      lost_since: null,
    });
    expect(await values.get(TYPE, [id])).toEqual({ [id]: { [field]: 'old', [more]: 'too' } });
  });

  it('own values 24: a row the write had taken away stays away, whoever erased it meanwhile', async () => {
    // A row that is gone does not say who took it: put back, it could be a note that an erasure of
    // the record or of the user took between the two changes. What is lost is what the caller
    // asked to remove, and nothing else.
    const erasures = [
      async () => {},
      (me: Desk) => eraseRows(me),
      (me: Desk) => forgetPersonal(t.tenantId, me.userId, { parts: FIELDS_PART }),
    ];
    const left: number[][] = [];
    for (const erase of erasures) {
      const { me, field, id, values } = await world();
      await values.set(TYPE, id, { [field]: 'old' });
      const emptied = losing(me, () => erase(me));
      expect(await refusal(emptied.set(TYPE, id, { [field]: null }))).toBe(NOT_FOUND);
      left.push([(await valueRows(me)).length, (await markRows(me)).length]);
    }
    // Rows of values and of the user: one who was forgotten has no mark again either.
    expect(left).toEqual([
      [0, 1],
      [0, 1],
      [0, 0],
    ]);
  });

  it('own values 25: a row that was changed again meanwhile is left alone', async () => {
    const { me, field, more, id, values } = await world();
    await values.set(TYPE, id, { [field]: 'old' });
    const again = losing(me, () => values.set(TYPE, id, { [more]: 'later' }));
    expect(await refusal(again.set(TYPE, id, { [field]: 'new' }))).toBe(NOT_FOUND);
    expect((await rowOf(me))?.data).toEqual({ [field]: 'new', [more]: 'later' });
    // Written again with the same content it is another row too.
    const same = losing(me, () => values.set(TYPE, id, { [field]: 'newer' }));
    expect(await refusal(same.set(TYPE, id, { [field]: 'newer' }))).toBe(NOT_FOUND);
    expect((await rowOf(me))?.data).toEqual({ [field]: 'newer', [more]: 'later' });
  });

  it('own values 26: a row that an erasure took is not brought back', async () => {
    const { me, field, id, values } = await world();
    await values.set(TYPE, id, { [field]: 'old' });
    const erased = losing(me, () => eraseRows(me));
    expect(await refusal(erased.set(TYPE, id, { [field]: 'new' }))).toBe(NOT_FOUND);
    expect(await valueRows(me)).toEqual([]);
    // Nor is anything left of a user who was forgotten meanwhile, a mark neither.
    const forgotten = losing(me, () =>
      forgetPersonal(t.tenantId, me.userId, { parts: FIELDS_PART }),
    );
    expect(await refusal(forgotten.set(TYPE, id, { [field]: 'new' }))).toBe(NOT_FOUND);
    expect([await valueRows(me), await fieldRows(me), await markRows(me)]).toEqual([[], [], []]);
  });

  it('own values 27: a type that is unknown by then is out of reach; an error is not', async () => {
    const { me, field, id, values } = await world();
    const gone = valuesOf(me, {
      store: store2(me, () => Promise.reject(new NotFoundError('unknown record type'))),
    });
    expect(await refusal(gone.set(TYPE, id, { [field]: 'new' }))).toBe(NOT_FOUND);
    expect(await valueRows(me)).toEqual([]);
    const failure = new Error('the store is away');
    const failing = valuesOf(me, { store: store2(me, () => Promise.reject(failure)) });
    await expect(failing.set(TYPE, id, { [field]: 'stays' })).rejects.toBe(failure);
    expect(await values.get(TYPE, [id])).toEqual({ [id]: { [field]: 'stays' } });
  });

  it('own values 28: a taking back that fails is the same answer and one line without ids', async () => {
    const { me, field, id } = await world();
    let drop = () => {};
    const values = losing(me, async () => {
      drop = registerPreCommitCheck(async (change) => {
        if (change.object.id === me.userId) throw new Error(`SENTINEL ${id}`);
      });
    });
    try {
      const log = await logged(async () => {
        expect(await refusal(values.set(TYPE, id, { [field]: 'new' }))).toBe(NOT_FOUND);
      });
      expect(JSON.parse(log)).toEqual([['personal.take_back_failed', { error: 'Error' }]]);
    } finally {
      drop();
    }
    expect(await valueRows(me)).toHaveLength(1);
  });
});

describe('own values: the access of now', () => {
  /** Two stores that say when they are asked, the first the real one. */
  const asked = (me: Desk, later: () => Promise<RecordRow[]> | undefined) => {
    const steps: string[] = [];
    const real = storeOf(me);
    const told = (
      name: string,
      answer: (typeId: string, ids: string[]) => Promise<RecordRow[]>,
    ) => ({
      getMany: (typeId: string, ids: string[]) => {
        steps.push(name);
        return answer(typeId, ids);
      },
    });
    const values = valuesOf(me, {
      store: told('store', (typeId, ids) => real.getMany(typeId, ids)),
      storeNow: async () => {
        steps.push(`load ${JSON.stringify((await rowOf(me))?.data)}`);
        return told('now', (typeId, ids) => later() ?? real.getMany(typeId, ids));
      },
    });
    return { steps, values };
  };

  it('own values 37: loaded anew for the second question of set alone, behind its commit', async () => {
    const { me, field, id } = await world();
    const { steps, values } = asked(me, () => undefined);
    await values.set(TYPE, id, { [field]: 'one' });
    expect(steps.splice(0)).toEqual(['store', `load {"${field}":"one"}`, 'now']);
    expect(await values.get(TYPE, [id])).toEqual({ [id]: { [field]: 'one' } });
    expect(steps.splice(0)).toEqual(['store']);
    // Out of reach at once: nothing is loaded for it.
    expect(await refusal(values.set(TYPE, newId(), { [field]: 'two' }))).toBe(NOT_FOUND);
    expect(steps).toEqual(['store']);
  });

  it('own values 38: what it says holds: out of reach takes back, an error is thrown and the value stays', async () => {
    const { me, field, id, values: plain } = await world();
    await plain.set(TYPE, id, { [field]: 'before' });
    const lost = asked(me, async () => []).values;
    expect(await refusal(lost.set(TYPE, id, { [field]: 'after' }))).toBe(NOT_FOUND);
    expect((await rowOf(me))?.data).toEqual({ [field]: 'before' });
    for (const failure of [new Error('the access is away'), new NotFoundError()]) {
      const failing = valuesOf(me, { storeNow: () => Promise.reject(failure) });
      await expect(failing.set(TYPE, id, { [field]: 'stays' })).rejects.toBe(failure);
      expect((await rowOf(me))?.data).toEqual({ [field]: 'stays' });
    }
  });
});

describe('own values: beside others', () => {
  /** Holds the exclusive lock of a record on a connection of its own while `fn` runs. */
  const holding = (recordId: string, fn: () => Promise<void>) =>
    withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      // In capitals, as an id may be sent: the same lock.
      await c.query(
        `select pg_advisory_xact_lock(hashtextextended(
           'erp.own_values:' || $1::uuid || ':' || $2::uuid || ':' || $3::uuid, 0))`,
        [t.tenantId, TYPE.toUpperCase(), recordId.toUpperCase()],
      );
      try {
        await fn();
      } finally {
        await c.query('rollback');
      }
    });

  it('own values 29: a write waits for the exclusive lock of its record and for no other', async () => {
    const { me, field, id, values } = await world();
    const colleague = member(t);
    const theirs = await addField(colleague);
    const second = await record(t);
    let settled = false;
    let written: Promise<void> | undefined;
    await holding(id, async () => {
      written = values.set(TYPE, id, { [field]: 'after' }).finally(() => {
        settled = true;
      });
      await valuesOf(colleague).set(TYPE, second, { [theirs.id]: 'x' });
      await pause(300);
      expect(settled).toBe(false);
      expect(await valueRows(me)).toEqual([]);
    });
    await written;
    expect((await rowOf(me))?.data).toEqual({ [field]: 'after' });
  });

  it('own values 30: the lock is taken in front of the row, and in the taking back too', async () => {
    const { me, field, id, values } = await world();
    await values.set(TYPE, id, { [field]: 'old' });
    // The erasure holds the lock and then takes the rows: a write that had the row would block it.
    let written: Promise<void> | undefined;
    await holding(id, async () => {
      written = values.set(TYPE, id, { [field]: 'new' });
      await pause(300);
      await eraseRows(me);
    });
    await written;
    expect((await rowOf(me))?.data).toEqual({ [field]: 'new' });

    let settled = false;
    let release = () => {};
    let held = Promise.resolve();
    const store = store2(me, async () => {
      const locked = new Promise<void>((ready) => {
        held = holding(id, async () => {
          ready();
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        });
      });
      await locked;
      return [];
    });
    const refusedNow = refusal(valuesOf(me, { store }).set(TYPE, id, { [field]: 'newer' })).finally(
      () => {
        settled = true;
      },
    );
    await pause(500);
    expect(settled).toBe(false);
    expect((await rowOf(me))?.data).toEqual({ [field]: 'newer' });
    release();
    await held;
    expect(await refusedNow).toBe(NOT_FOUND);
    expect((await rowOf(me))?.data).toEqual({ [field]: 'new' });
  });

  it('own values 31: writing against forgetting, 20 rounds: no deadlock and no row left', async () => {
    const ids = [await record(t), await record(t), await record(t)];
    for (let round = 0; round < 20; round++) {
      const me = member(t);
      const field = (await addField(me)).id;
      const values = valuesOf(me);
      await values.set(TYPE, ids[0] as string, { [field]: 'before' });
      const writes = ids.map(async (id) => {
        try {
          await values.set(TYPE, id, { [field]: 'meanwhile' });
        } catch (error) {
          // Forgotten before its turn: the field is nobody's.
          expect(await refusal(Promise.reject(error))).toBe(UNKNOWN_FIELD);
        }
      });
      await Promise.all([forgetPersonal(t.tenantId, me.userId, { parts: FIELDS_PART }), ...writes]);
      expect([await valueRows(me), await fieldRows(me), await markRows(me)]).toEqual([[], [], []]);
    }
  }, 60_000);

  it('own values 32: no value, field, record or type in a trace, a log line or an error', async () => {
    const { me, field, more, id, values } = await world();
    const text = 'SENTINEL-NOTE';
    const said: string[] = [];
    const log = await logged(async () => {
      await values.set(TYPE, id, { [field]: text });
      await values.set(TYPE, id, { [field]: `${text}-2`, [more]: text });
      await values.get(TYPE, [id]);
      const lost = valuesOf(me, { store: store2(me, async () => []) });
      said.push(await refusal(lost.set(TYPE, id, { [field]: `${text}-3` })));
      said.push(await refusal(values.set(TYPE, id, { [newId()]: text })));
      said.push(await refusal(values.set(TYPE, id, { [field]: text.repeat(1500) })));
      said.push(await refusal(values.set(TYPE, newId(), { [field]: text })));
    });
    expect(log).toBe('[]');
    await expectTraces(me, 6);
    expect(await logText(t)).not.toContain('SENTINEL');
    for (const line of [...said, JSON.stringify(await tracesOf(me))]) {
      for (const secret of ['SENTINEL', field, more, id, TYPE]) expect(line).not.toContain(secret);
    }
  });

  it('own values 33: the time of a row is the one given, else the database has its own', async () => {
    const { me, field, id, values } = await world();
    const at = async () => {
      const [row] = await t.db.read((tx) =>
        tx.query<{ at: Date }>(
          `select updated_at as at from tenant.personal_values
            where tenant_id = $1::uuid and user_id = $2::uuid`,
          [t.tenantId, me.userId],
        ),
      );
      return new Date(row?.at as Date).toISOString();
    };
    const now = '2026-06-15T12:00:00.123Z';
    await valuesOf(me, { now: () => new Date(now) }).set(TYPE, id, { [field]: 'one' });
    expect(await at()).toBe(now);
    await values.set(TYPE, id, { [field]: 'two' });
    expect(Math.abs(Date.parse(await at()) - Date.now())).toBeLessThan(3_600_000);
  });

  it('own values 34: a row that is being deleted is waited for, and nothing of it comes back', async () => {
    const { me, field, more, id, values } = await world();
    await values.set(TYPE, id, { [field]: 'old' });
    let written: Promise<void> | undefined;
    // A batch of an erasure of the user, which does not hold the user's row.
    await seed(t, async (tx) => {
      await tx.query(
        'delete from tenant.personal_values where tenant_id = $1::uuid and user_id = $2::uuid',
        [t.tenantId, me.userId],
      );
      written = values.set(TYPE, id, { [more]: 'new' });
      await pause(300);
    });
    await written;
    expect((await valueRows(me)).map((row) => row.data)).toEqual([{ [more]: 'new' }]);
  });

  it('own values 35: writes on one record do not wait on each other; an exclusive lock waits for all', async () => {
    const { me, field, id, values } = await world();
    let settled = false;
    let exclusive: Promise<void> | undefined;
    await seed(t, async (tx) => {
      await lockOwnValues(tx, TYPE, id, 'shared');
      await values.set(TYPE, id, { [field]: 'one' });
      exclusive = seed(t, (mine) => lockOwnValues(mine, TYPE.toUpperCase(), id, 'exclusive'));
      exclusive = exclusive.finally(() => {
        settled = true;
      });
      await pause(300);
      expect(settled).toBe(false);
    });
    await exclusive;
    expect((await rowOf(me))?.data).toEqual({ [field]: 'one' });
  });

  it("own values 36: a colleague's row on the same record is neither read nor touched", async () => {
    const { me, field, id, values } = await world();
    const colleague = member(t);
    const theirs = await addField(colleague);
    await valuesOf(colleague).set(TYPE, id, { [theirs.id]: 'theirs' });
    // Even a row of theirs that names a field of mine: the statement itself goes by the user.
    await sql(
      t,
      `update tenant.personal_values set data = data || $3::jsonb
        where tenant_id = $1::uuid and user_id = $2::uuid`,
      [t.tenantId, colleague.userId, JSON.stringify({ [field]: 'SENTINEL' })],
    );
    const before = await valueRows(colleague);
    const { text, params } = personalValuesSql(me.who, TYPE, [id]);
    const read = () => t.db.read((tx) => tx.query(text, params));
    expect(await read()).toEqual([]);
    expect(await values.get(TYPE, [id])).toEqual({});
    await values.set(TYPE, id, { [field]: 'mine' });
    expect(await read()).toEqual([{ record_id: id, data: { [field]: 'mine' } }]);
    expect(await values.get(TYPE, [id])).toEqual({ [id]: { [field]: 'mine' } });
    await values.set(TYPE, id, { [field]: null });
    const lost = valuesOf(me, { store: store2(me, async () => []) });
    expect(await refusal(lost.set(TYPE, id, { [field]: 'new' }))).toBe(NOT_FOUND);
    expect(await valueRows(me)).toEqual([]);
    expect(await valueRows(colleague)).toEqual(before);
  });
});
