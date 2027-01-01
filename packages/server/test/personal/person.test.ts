// The own values about a person who is a record, and what one person is given (autobuild/SPEC.md
// Q47.210; packages/records/src/personal/person.ts, packages/server/src/personal/export.ts): the
// erasure takes everybody's values on one record and leaves only a note that was begun after it; both
// readings give what is stored, a page at a time, each row that stood the whole time exactly once.
import {
  commitChange,
  type Json,
  ownColumns,
  type PersonalTable,
  registerPreCommitCheck,
  TENANT_TABLES,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  changeOwnFields,
  erasePersonalOnRecord,
  erasePersonalOnRecordIn,
  PERSONAL_PAGE_BYTES,
  PERSONAL_PAGE_ROWS,
  type PersonalOnRecordValue,
  personalOnRecord,
} from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { lockOwnValues } from '../../../records/src/personal/lock.ts';
import { personalBatch } from '../../src/personal/batch.ts';
import { exportPersonal } from '../../src/personal/export.ts';
import { removeField, updateField } from '../../src/personal/fields.ts';
import { forgetPersonalIn } from '../../src/personal/forget.ts';
import type { PersonalPartEntry } from '../../src/personal/parts.ts';
import { rowsOf } from '../notifications/support.ts';
import {
  addField,
  type Desk,
  FIELDS_PART,
  fieldRows,
  invalid,
  logged,
  logText,
  markRows,
  member,
  OTHER,
  type OwnTenant,
  ownTenant,
  purgeOwnTenants,
  record,
  refusal,
  seed,
  seedFields,
  sql,
  TYPE,
  valueRows,
  valuesOf,
} from './own-support.ts';
import { emptyPart } from './sweep-support.ts';

let t: OwnTenant;
let other: OwnTenant;
beforeAll(async () => {
  t = await ownTenant();
  other = await ownTenant();
}, 60_000);
afterAll(purgeOwnTenants);

const BAD_CURSOR = invalid({ path: 'cursor', code: 'invalid' });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8');

/** `count` new users, in the order of their ids. */
const people = (count: number): string[] => Array.from({ length: count }, () => newId()).sort();

/** A row of values for each user on the record, written past the store; `data` may be one for all. */
const plant = (
  at: OwnTenant,
  recordId: string,
  userIds: readonly string[],
  data: Record<string, unknown> = { [newId()]: 'planted' },
  typeId = TYPE,
) =>
  sql(
    at,
    `insert into tenant.personal_values (tenant_id, type_id, record_id, user_id, data)
     select $1::uuid, $2::uuid, $3::uuid, id, $5::jsonb from unnest($4::uuid[]) id`,
    [at.tenantId, typeId, recordId, userIds, JSON.stringify(data)],
  );
/** The users who have a row on the record, in order. */
const usersOn = async (at: OwnTenant, recordId: string, typeId = TYPE): Promise<string[]> =>
  (
    await rowsOf<{ user_id: string }>(
      at.tenantId,
      `select user_id from tenant.personal_values
        where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid order by user_id`,
      [at.tenantId, typeId, recordId],
    )
  ).map((row) => row.user_id);

/** A member with one field and its value on the record, written as the app does. */
async function note(at: OwnTenant, recordId: string, text = 'a note') {
  const me = member(at);
  const field = (await addField(me)).id;
  await valuesOf(me).set(TYPE, recordId, { [field]: text });
  return { me, field };
}

/** How many rows the log has of the erasure. */
const erasures = async (at: OwnTenant): Promise<number> =>
  (await logText(at)).split('\n').filter((line) => line.includes(',erasure,')).length;

/** Runs `check` in each change that `when` takes, before its work, for as long as `fn` runs. */
async function beforeWork<T>(
  when: (id: string) => boolean,
  check: (tx: TenantWriteTx) => Promise<void>,
  fn: () => Promise<T>,
): Promise<T> {
  const drop = registerPreCommitCheck(async (change, tx) => {
    if (change.object.kind === 'personal' && when(change.object.id)) await check(tx);
  });
  try {
    return await fn();
  } finally {
    drop();
  }
}
/** A promise and the function that settles it. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

describe('own values of everybody on one record: the erasure', () => {
  it("person 1: every member's values on the record go, and nothing else does", async () => {
    const [id, second] = [await record(t), await record(t)];
    const notes = [await note(t, id), await note(t, id), await note(t, id)];
    const users = notes.map(({ me }) => me.userId).sort();
    const first = notes[0] as (typeof notes)[0];
    await valuesOf(first.me).set(TYPE, second, { [first.field]: 'elsewhere' });
    // The same id on another type and in another tenant is another record.
    await plant(t, id, users, undefined, OTHER);
    await plant(other, id, users);
    expect(await usersOn(t, id)).toEqual(users);

    await erasePersonalOnRecord(t.tenantId, TYPE, id);
    expect(await usersOn(t, id)).toEqual([]);
    expect(await usersOn(t, second)).toEqual([first.me.userId]);
    expect(await usersOn(t, id, OTHER)).toEqual(users);
    expect(await usersOn(other, id)).toEqual(users);
    // Neither the fields nor the marks are touched: no user's row is held.
    for (const { me } of notes) {
      expect(await fieldRows(me)).toHaveLength(1);
      expect(await markRows(me)).toEqual([{ has_fields: true }]);
    }
  });

  it('person 2: 1,200 members go in batches of 500, until one reads nothing', async () => {
    const at = await ownTenant();
    const id = newId();
    await plant(at, id, people(1200));
    const left: number[] = [];
    await beforeWork(
      (object) => object === 'erasure',
      async (tx) => {
        const [row] = await tx.query<{ n: number }>(
          'select count(*)::int as n from tenant.personal_values where tenant_id = $1::uuid',
          [at.tenantId],
        );
        left.push(row?.n as number);
      },
      () => erasePersonalOnRecord(at.tenantId, TYPE, id),
    );
    expect(left).toEqual([1200, 700, 200, 0]);
    expect(await erasures(at)).toBe(4);
  });

  it("person 3: its change has the form of the sweep's and the forgetting's, member by member", async () => {
    const seen: unknown[] = [];
    const drop = registerPreCommitCheck(async (change) => {
      if (change.object.id !== 'erasure') return;
      const { actor, action, object } = change;
      seen.push({
        members: Object.keys(change).sort(),
        actor,
        action,
        object,
        audit: change.audit(0),
        events: change.events(0),
      });
    });
    try {
      await commitChange(
        t.db,
        personalBatch('forget', async () => 0, { id: 'erasure' }),
      );
      await erasePersonalOnRecord(t.tenantId, TYPE, newId());
    } finally {
      drop();
    }
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[1]).toMatchObject({
      actor: { userId: null, staffId: null },
      action: 'personal.changed',
      object: { kind: 'personal', id: 'erasure' },
      audit: { did: 'forget' },
      events: [{ topic: 'personal.swept', payload: {} }],
    });
  });

  it('person 4: it answers nothing and says nothing of whom, what or how many', async () => {
    const at = await ownTenant();
    const id = newId();
    const users = people(3);
    await plant(at, id, users, { [newId()]: 'SENTINEL' });
    const said = await logged(async () => {
      expect(await erasePersonalOnRecord(at.tenantId, TYPE, id)).toBeUndefined();
      expect(await erasePersonalOnRecord(at.tenantId, TYPE, newId())).toBeUndefined();
    });
    expect(said).toBe('[]');
    const log = await logText(at);
    for (const secret of [id, TYPE, 'SENTINEL', ...users]) expect(log).not.toContain(secret);
    const feed = await rowsOf(
      at.tenantId,
      "select 1 from tenant.change_log where tenant_id = $1::uuid and subject = 'personal'",
      [at.tenantId],
    );
    expect(feed).toEqual([]);
  });

  it('person 5: a run that stops half-way is taken up again', async () => {
    const id = newId();
    await plant(t, id, people(600));
    let batches = 0;
    const killed = beforeWork(
      (object) => object === 'erasure',
      async () => {
        batches += 1;
        if (batches === 2) throw new Error('killed');
      },
      () => erasePersonalOnRecord(t.tenantId, TYPE, id),
    );
    await expect(killed).rejects.toThrow('killed');
    expect(await usersOn(t, id)).toHaveLength(100);
    await erasePersonalOnRecord(t.tenantId, TYPE, id);
    expect(await usersOn(t, id)).toEqual([]);
  });

  it('person 6: a first note that is written and not committed is waited for, then deleted', async () => {
    const id = await record(t);
    const me = member(t);
    const field = (await addField(me)).id;
    const written = gate();
    const commit = gate();
    // The change of `set`, step by step, held open behind its write.
    const set = changeOwnFields(t.db, me.actor, me.who, async (tx) => {
      await lockOwnValues(tx, TYPE, id, 'shared');
      await tx.query(
        `insert into tenant.personal_values (tenant_id, type_id, record_id, user_id, data)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::jsonb)`,
        [t.tenantId, TYPE, id, me.userId, JSON.stringify({ [field]: 'first' })],
      );
      written.open();
      await commit.opened;
    });
    await written.opened;
    let erased = false;
    const erasure = erasePersonalOnRecord(t.tenantId, TYPE, id).finally(() => {
      erased = true;
    });
    await pause(400);
    // Nobody sees the row yet: only the lock says that it is there.
    const meanwhile = [erased, await usersOn(t, id)];
    commit.open();
    await Promise.all([set, erasure]);
    expect(meanwhile).toEqual([false, []]);
    expect(await usersOn(t, id)).toEqual([]);
  });

  it('person 7: a note that waits for the erasure is a new one, and stands', async () => {
    // Also behind a reading that found nothing: it holds the lock all the same.
    for (const planted of [2, 0]) {
      const id = await record(t);
      await plant(t, id, people(planted));
      const me = member(t);
      const field = (await addField(me)).id;
      const erased = gate();
      const commit = gate();
      const erasure = seed(t, async (tx) => {
        await erasePersonalOnRecordIn(tx, { typeId: TYPE, recordId: id });
        erased.open();
        await commit.opened;
      });
      await erased.opened;
      let done = false;
      const set = valuesOf(me)
        .set(TYPE, id, { [field]: 'new' })
        .finally(() => {
          done = true;
        });
      await pause(400);
      const meanwhile = done;
      commit.open();
      await Promise.all([erasure, set]);
      expect(meanwhile).toBe(false);
      expect(await usersOn(t, id)).toEqual([me.userId]);
    }
  });

  it('person 8: a first note at the same moment, 20 rounds: only one begun afterwards stands', async () => {
    for (let round = 0; round < 20; round++) {
      const id = await record(t);
      const me = member(t);
      const field = (await addField(me)).id;
      // When the last batch, which read nothing, began: no row that is older may be left.
      let last = '';
      await beforeWork(
        (object) => object === 'erasure',
        async (tx) => {
          const [now] = await tx.query<{ at: string }>('select clock_timestamp()::text as at');
          last = now?.at as string;
        },
        () =>
          Promise.all([
            valuesOf(me).set(TYPE, id, { [field]: 'first' }),
            pause(round % 5).then(() => erasePersonalOnRecord(t.tenantId, TYPE, id)),
          ]),
      );
      const older = await rowsOf(
        t.tenantId,
        `select 1 from tenant.personal_values
          where tenant_id = $1::uuid and record_id = $2::uuid and updated_at <= $3::timestamptz`,
        [t.tenantId, id, last],
      );
      expect(older, `round ${round}`).toEqual([]);
    }
  }, 60_000);

  it('person 9: a row that another transaction is deleting is waited for and raises no alarm', async () => {
    const id = newId();
    const [leaving, staying] = people(2) as [string, string];
    await plant(t, id, [leaving, staying]);
    const deleted = gate();
    const commit = gate();
    // As the forgetting of a member does it, which does not ask for the lock of the record.
    const forgetting = seed(t, async (tx) => {
      await tx.query(
        'delete from tenant.personal_values where tenant_id = $1::uuid and user_id = $2::uuid',
        [t.tenantId, leaving],
      );
      deleted.open();
      await commit.opened;
    });
    await deleted.opened;
    const erasure = erasePersonalOnRecord(t.tenantId, TYPE, id);
    await pause(300);
    commit.open();
    await Promise.all([forgetting, erasure]);
    expect(await usersOn(t, id)).toEqual([]);
  });

  it('person 10: a batch that deleted another number than it read throws', async () => {
    const tx = {
      tenantId: t.tenantId,
      query: async (text: string) =>
        text.includes('select user_id') ? [{ user_id: newId() }, { user_id: newId() }] : [{}],
    } as unknown as TenantWriteTx;
    const at = { typeId: TYPE, recordId: newId() };
    await expect(erasePersonalOnRecordIn(tx, at)).rejects.toThrow(
      'personal: an erasure did not delete exactly the rows it read',
    );
  });

  it("person 11: inside a caller's transaction: all or nothing, and no trace of its own", async () => {
    const [id, second] = [newId(), newId()];
    const users = people(600);
    await plant(t, id, users);
    await plant(t, second, users.slice(0, 2));
    const before = await erasures(t);
    const back = new Error('rolled back');
    const both = async (tx: TenantWriteTx) => {
      await erasePersonalOnRecordIn(tx, { typeId: TYPE, recordId: id });
      await erasePersonalOnRecordIn(tx, { typeId: TYPE, recordId: second });
    };
    await expect(
      seed(t, async (tx) => {
        await both(tx);
        throw back;
      }),
    ).rejects.toBe(back);
    expect([await usersOn(t, id), (await usersOn(t, second)).length]).toEqual([users, 2]);
    await seed(t, both);
    expect([await usersOn(t, id), await usersOn(t, second)]).toEqual([[], []]);
    expect(await erasures(t)).toBe(before);
  });

  it('person 12: users first and records then, against writing, 20 rounds: no deadlock, nothing old left', async () => {
    for (let round = 0; round < 20; round++) {
      const ids = [await record(t), await record(t)].sort();
      const notes = [await note(t, ids[0] as string), await note(t, ids[1] as string)];
      const [gone, stays] = notes as [(typeof notes)[0], (typeof notes)[0]];
      const writes = notes.flatMap(({ me, field }) =>
        ids.map(async (id) => {
          try {
            await valuesOf(me).set(TYPE, id, { [field]: 'meanwhile' });
          } catch (error) {
            // Forgotten before its turn: the field is nobody's.
            expect(me).toBe(gone.me);
            expect(await refusal(Promise.reject(error))).toBe(
              invalid({ path: 'values', code: 'unknown_field' }),
            );
          }
        }),
      );
      let last = '';
      const erasure = seed(t, async (tx) => {
        const { tenantId } = t;
        await forgetPersonalIn(tx, { tenantId, userId: gone.me.userId }, { parts: FIELDS_PART });
        for (const recordId of ids) await erasePersonalOnRecordIn(tx, { typeId: TYPE, recordId });
        const [now] = await tx.query<{ at: string }>('select clock_timestamp()::text as at');
        last = now?.at as string;
      });
      await Promise.all([erasure, ...writes]);
      expect(await valueRows(gone.me)).toEqual([]);
      const older = await rowsOf(
        t.tenantId,
        `select 1 from tenant.personal_values
          where tenant_id = $1::uuid and user_id = $2::uuid and updated_at <= $3::timestamptz`,
        [t.tenantId, stays.me.userId, last],
      );
      expect(older, `round ${round}`).toEqual([]);
    }
  }, 60_000);
});

/** Every page of a reading from its beginning, each within the limit unless it holds one row. */
async function pagesOf<P extends { next: string | null }>(
  read: (cursor: string | null) => Promise<P>,
): Promise<P[]> {
  const pages: P[] = [];
  let cursor: string | null = null;
  do {
    const page: P = await read(cursor);
    pages.push(page);
    cursor = page.next;
    if (pages.length > 200) throw new Error('the pages have no end');
  } while (cursor !== null);
  return pages;
}
const readRecord = (at: OwnTenant, recordId: string, typeId = TYPE) =>
  pagesOf((cursor) => personalOnRecord(at.db, typeId, recordId, { cursor }));
const usersOf = (values: readonly PersonalOnRecordValue[]) => [
  ...new Set(values.map((value) => value.userId)),
];

/** The database of `t`, with every statement and how many rows it answered. */
function spied(sent: { text: string; params: readonly unknown[]; rows: number }[]): TenantDb {
  return {
    ...t.db,
    tenantId: t.tenantId,
    read: (fn) =>
      t.db.read((tx) =>
        fn({
          ...tx,
          tenantId: tx.tenantId,
          storage: tx.storage,
          query: async (text: string, params: unknown[] = []) => {
            const rows = await tx.query(text, params);
            sent.push({ text, params, rows: rows.length });
            return rows;
          },
        } as unknown as TenantReadTx),
      ),
  };
}

describe('own values of everybody on one record: the reading', () => {
  it('person 13: what every member wrote, by user and position, with what each field is called', async () => {
    const [id, second] = [await record(t), await record(t)];
    const desks = people(3).map((userId) => member(t, userId));
    const wanted: unknown[] = [];
    for (const me of desks) {
      const a = await addField(me, { label: 'First', type: 'text' });
      const b = await addField(me, {
        label: 'Second',
        type: 'choice',
        options: [{ label: 'Warm' }, { label: 'Cold' }],
      });
      const warm = b.options[0]?.id as string;
      await valuesOf(me).set(TYPE, id, { [b.id]: warm, [a.id]: `of ${me.userId}` });
      await valuesOf(me).set(TYPE, second, { [a.id]: 'elsewhere' });
      const userId = me.userId;
      wanted.push(
        {
          userId,
          fieldId: a.id,
          label: 'First',
          type: 'text',
          options: [],
          value: `of ${userId}`,
          removed: false,
        },
        {
          userId,
          fieldId: b.id,
          label: 'Second',
          type: 'choice',
          options: b.options,
          value: warm,
          removed: false,
        },
      );
    }
    await plant(other, id, people(1));
    expect(await personalOnRecord(t.db, TYPE, id, { cursor: null })).toEqual({
      values: wanted,
      next: null,
    });
  });

  it('person 14: as stored: a removed field, a choice that was taken away, a field without a row', async () => {
    const id = await record(t);
    const me = member(t);
    const text = await addField(me, { label: 'Gone', type: 'text' });
    const choice = await addField(me, {
      label: 'Choice',
      type: 'choice',
      options: [{ label: 'Kept' }, { label: 'Dropped' }],
    });
    const [kept, dropped] = choice.options as [(typeof choice.options)[0], { id: string }];
    await valuesOf(me).set(TYPE, id, { [text.id]: 'still here', [choice.id]: dropped.id });
    await removeField(t.db, me.actor, me.who, { id: text.id });
    await updateField(t.db, me.actor, me.who, { id: choice.id, options: [kept] });
    const nobodys = newId();
    await sql(
      t,
      `update tenant.personal_values set data = data || jsonb_build_object($3::text, 'left over')
        where tenant_id = $1::uuid and user_id = $2::uuid`,
      [t.tenantId, me.userId, nobodys],
    );
    const { values } = await personalOnRecord(t.db, TYPE, id, { cursor: null });
    const byField = Object.fromEntries(values.map((value) => [value.fieldId, value]));
    expect(values).toHaveLength(3);
    expect(byField[text.id]).toMatchObject({ label: 'Gone', value: 'still here', removed: true });
    expect(byField[choice.id]).toMatchObject({
      value: dropped.id,
      options: [kept],
      removed: false,
    });
    expect(byField[nobodys]).toMatchObject({
      label: null,
      type: null,
      options: [],
      value: 'left over',
      removed: true,
    });
  });

  it('person 15: a record that does not exist, a type that does not and no value are one answer', async () => {
    const nothing = { values: [], next: null };
    for (const [type, id] of [
      [TYPE, await record(t)],
      [TYPE, newId()],
      [newId(), newId()],
    ] as const) {
      expect(await personalOnRecord(t.db, type, id, { cursor: null })).toEqual(nothing);
    }
  });

  it('person 16: 501 members are two pages, each of them once', async () => {
    const id = newId();
    const users = people(PERSONAL_PAGE_ROWS + 1);
    await plant(t, id, users);
    const pages = await readRecord(t, id);
    expect(pages.map((page) => page.values.length)).toEqual([PERSONAL_PAGE_ROWS, 1]);
    expect(pages.flatMap((page) => page.values.map((value) => value.userId))).toEqual(users);
  });

  it('person 17: a last page that is exactly full is the last', async () => {
    const id = newId();
    const users = people(2 * PERSONAL_PAGE_ROWS);
    await plant(t, id, users.slice(0, PERSONAL_PAGE_ROWS));
    expect((await readRecord(t, id)).map((page) => page.values.length)).toEqual([500]);
    await plant(t, id, users.slice(PERSONAL_PAGE_ROWS));
    const pages = await readRecord(t, id);
    expect(pages.map((page) => page.values.length)).toEqual([500, 500]);
    expect(pages.flatMap((page) => usersOf(page.values))).toEqual(users);
  });

  it('person 18: 30 members with 60 KB each: the bytes end a page, and only what fits is read whole', async () => {
    const id = newId();
    const users = people(30);
    // Letters of two bytes: what is counted are bytes, not characters.
    await plant(t, id, users, { [newId()]: 'é'.repeat(30_000) });
    const sent: { text: string; params: readonly unknown[]; rows: number }[] = [];
    const db = spied(sent);
    const pages = await pagesOf((cursor) => personalOnRecord(db, TYPE, id, { cursor }));
    expect(pages.map((page) => page.values.length)).toEqual([16, 14]);
    for (const page of pages) expect(bytesOf(page)).toBeLessThanOrEqual(PERSONAL_PAGE_BYTES);
    expect(pages.flatMap((page) => page.values.map((value) => value.userId))).toEqual(users);
    // The keys with their sizes, then the rows of the page: no other content ever came.
    expect(sent.map(({ rows }) => rows)).toEqual([30, 16, 14, 14]);
  });

  it('person 19: a row larger than a page comes alone', async () => {
    const id = newId();
    const users = people(3);
    const big = member(t, users[1] as string);
    await seedFields(big, 40);
    await sql(
      t,
      `update tenant.personal_fields set options = $3::jsonb
        where tenant_id = $1::uuid and user_id = $2::uuid`,
      [
        t.tenantId,
        big.userId,
        JSON.stringify([{ id: newId(), label: 'o' }, { text: 'x'.repeat(30_000) }]),
      ],
    );
    const fields = (await fieldRows(big)).map((field) => field.id);
    await plant(t, id, [users[0] as string, users[2] as string]);
    await plant(t, id, [big.userId], Object.fromEntries(fields.map((field) => [field, 'x'])));
    const pages = await readRecord(t, id);
    expect(pages.map((page) => usersOf(page.values))).toEqual(users.map((user) => [user]));
    expect(pages[1]?.values).toHaveLength(40);
    expect(bytesOf(pages[1])).toBeGreaterThan(PERSONAL_PAGE_BYTES);
  });

  it('person 20: who was there the whole time comes once, whatever is erased and written between', async () => {
    const id = newId();
    const users = people(PERSONAL_PAGE_ROWS + 20);
    const early = users.filter((_, i) => i !== 510);
    await plant(t, id, early);
    const first = await personalOnRecord(t.db, TYPE, id, { cursor: null });
    // Two of the first page go, its last one too; one behind the place is new and one gone.
    const gone = [users[3], users[PERSONAL_PAGE_ROWS - 1], users[505]] as string[];
    await sql(
      t,
      'delete from tenant.personal_values where tenant_id = $1::uuid and user_id = any($2::uuid[])',
      [t.tenantId, gone],
    );
    await plant(t, id, [users[510] as string]);
    const rest = await personalOnRecord(t.db, TYPE, id, { cursor: first.next });
    const seen = [...first.values, ...rest.values].map((value) => value.userId);
    expect(new Set(seen).size).toBe(seen.length);
    for (const user of early) if (!gone.includes(user)) expect(seen).toContain(user);
    expect(seen).toContain(users[510]);
    expect(seen).not.toContain(users[505]);
    expect(rest.next).toBeNull();
  });

  it("person 21: a place of another form is refused, one of another record's only begins elsewhere", async () => {
    const id = newId();
    const users = people(4);
    await plant(t, id, users);
    for (const cursor of ['', 'x', `${users[0]}x`, `fields:${users[0]}`, "' or true --"]) {
      expect(await refusal(personalOnRecord(t.db, TYPE, id, { cursor }))).toBe(BAD_CURSOR);
    }
    const elsewhere = await personalOnRecord(t.db, TYPE, id, { cursor: users[1] as string });
    expect(usersOf(elsewhere.values)).toEqual(users.slice(2));
  });

  it('person 22: every statement that goes by a record names the tenant itself', async () => {
    const id = newId();
    await plant(t, id, people(2));
    const sent: { text: string; params: readonly unknown[] }[] = [];
    await personalOnRecord(spied(sent as never), TYPE, id, { cursor: null });
    await seed(t, (tx) =>
      erasePersonalOnRecordIn(
        {
          tenantId: tx.tenantId,
          storage: tx.storage,
          query: (text: string, params: unknown[]) => {
            sent.push({ text, params });
            return tx.query(text, params);
          },
        } as unknown as TenantWriteTx,
        { typeId: TYPE, recordId: id },
      ),
    );
    const onTables = sent.filter(({ text }) => text.includes('tenant.personal_'));
    // The keys, the rows; read, deleted, and read once more.
    expect(onTables).toHaveLength(5);
    for (const { text, params } of onTables) {
      expect(params[0]).toBe(t.tenantId);
      expect(text).toMatch(
        /tenant\.personal_values( v)?\s[\s\S]*where (v\.)?tenant_id = \$1::uuid/,
      );
      if (text.includes('personal_fields')) expect(text).toContain('f.tenant_id = v.tenant_id');
    }
  });
});

const readMember = (at: OwnTenant, userId: string, parts?: readonly PersonalPartEntry[]) =>
  pagesOf((cursor) => exportPersonal(at.db, userId, { cursor }, parts ? { parts } : {}));
interface FieldsOf {
  fields: { id: string; removedAt: string | null }[];
  values: { typeId: string; recordId: string; data: unknown }[];
}
const fieldsOf = (page: { fields: Json | null }) =>
  (page.fields ?? { fields: [], values: [] }) as unknown as FieldsOf;
/** `count` records with `data` of the user, past the store; their ids in order. */
async function plantRecords(me: Desk, count: number, data: unknown, typeId = TYPE) {
  const ids = people(count);
  await sql(
    me.t,
    `insert into tenant.personal_values (tenant_id, type_id, record_id, user_id, data)
     select $1::uuid, $2::uuid, id, $3::uuid, $5::jsonb from unnest($4::uuid[]) id`,
    [me.t.tenantId, typeId, me.userId, ids, JSON.stringify(data)],
  );
  return ids;
}

describe('what one member is given', () => {
  it('person 23: all fields, removed ones too, and all values, as they are stored', async () => {
    const me = member(t);
    const field = await addField(me, { label: 'Mine', type: 'text' });
    const removed = await addField(me, { label: 'Taken away', type: 'text' });
    const id = await record(t);
    await valuesOf(me).set(TYPE, id, { [field.id]: 'kept', [removed.id]: 'hidden by now' });
    await removeField(t.db, me.actor, me.who, { id: removed.id });
    await sql(
      t,
      `update tenant.personal_values set lost_since = '2026-01-02T03:04:05Z'
        where tenant_id = $1::uuid and user_id = $2::uuid`,
      [t.tenantId, me.userId],
    );
    await note(t, id, 'of a colleague');
    const at = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    const one = { typeId: TYPE, type: 'text', options: [], createdAt: at };
    expect(await exportPersonal(t.db, me.userId, { cursor: null })).toEqual({
      layout: null,
      fields: {
        fields: [
          { ...one, id: field.id, label: 'Mine', position: 0, removedAt: null },
          { ...one, id: removed.id, label: 'Taken away', position: 1, removedAt: at },
        ].sort((a, b) => (a.id < b.id ? -1 : 1)),
        values: [
          {
            typeId: TYPE,
            recordId: id,
            data: { [field.id]: 'kept', [removed.id]: 'hidden by now' },
            lostSince: '2026-01-02T03:04:05.000Z',
            updatedAt: at,
          },
        ],
      },
      pages: null,
      share: null,
      next: null,
    });
  });

  it('person 24: a member with nothing and one who never was are one answer', async () => {
    const nothing = { layout: null, fields: null, pages: null, share: null, next: null };
    expect(await exportPersonal(t.db, newId(), { cursor: null })).toEqual(nothing);
    const me = member(t);
    await note(t, await record(t));
    expect(await exportPersonal(t.db, me.userId, { cursor: null })).toEqual(nothing);
    // A member of this tenant has nothing in another.
    const { me: there } = await note(t, await record(t));
    expect(await exportPersonal(other.db, there.userId, { cursor: null })).toEqual(nothing);
  });

  it('person 25: pages through both lists, over two types, put together exactly the rows there are', async () => {
    const me = member(t);
    await seedFields(me, PERSONAL_PAGE_ROWS + 1);
    await plantRecords(me, 700, { [newId()]: 'a' });
    await plantRecords(me, 300, { [newId()]: 'b' }, OTHER);
    const pages = await readMember(t, me.userId);
    expect(pages.map(fieldsOf).map(({ fields, values }) => [fields.length, values.length])).toEqual(
      [
        [500, 0],
        [1, 500],
        [0, 500],
      ],
    );
    expect(pages[0]?.next).toMatch(/^fields:fields\/[0-9a-f-]{36}$/);
    expect(pages[1]?.next).toMatch(/^fields:values\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    const fields = pages.flatMap((page) => fieldsOf(page).fields.map((field) => field.id));
    expect(fields).toEqual((await fieldRows(me)).map((field) => field.id).sort());
    const values = pages.flatMap((page) => fieldsOf(page).values);
    expect(values.map((row) => [row.recordId, row.data])).toEqual(
      (await valueRows(me)).map((row) => [row.record_id, row.data]),
    );
  });

  it('person 26: the bytes end a page between the two lists and inside the values', async () => {
    const me = member(t);
    await seedFields(me, 31);
    await sql(
      t,
      `update tenant.personal_fields set options = $3::jsonb
        where tenant_id = $1::uuid and user_id = $2::uuid`,
      [t.tenantId, me.userId, JSON.stringify(['x'.repeat(31_000)])],
    );
    const ids = await plantRecords(me, 20, { [newId()]: 'y'.repeat(60_000) });
    const pages = await readMember(t, me.userId);
    expect(pages.map(fieldsOf).map(({ fields, values }) => [fields.length, values.length])).toEqual(
      [
        [31, 0],
        [0, 16],
        [0, 4],
      ],
    );
    // No value fitted beside the fields, so the second list begins on the next page.
    expect(pages[0]?.next).toBe('fields:values/');
    for (const page of pages) expect(bytesOf(page)).toBeLessThanOrEqual(PERSONAL_PAGE_BYTES);
    expect(pages.flatMap((page) => fieldsOf(page).values.map((row) => row.recordId))).toEqual(ids);
  });

  it('person 27: every table of the layer that holds content is in the answer', async () => {
    const tables = Object.keys(TENANT_TABLES).filter(
      (name) => name.startsWith('personal_') && name !== 'personal_users',
    );
    expect(tables).toEqual(expect.arrayContaining(['personal_fields', 'personal_values']));
    for (const table of tables) {
      const me = member(t);
      const sentinel = `SENTINEL-${table}-${newId()}`;
      const row = { ...tenantRows[table]?.(t.tenantId).row } as Record<string, unknown>;
      // The owner's column is the one `OWNER_COLUMN` of @erp/db names.
      const [, owner] = ownColumns(table as PersonalTable, me.who).columns.split(', ');
      row[owner as string] = me.userId;
      const text = ['label', 'name', 'title'].find((name) => typeof row[name] === 'string');
      const json = ['data', 'body', 'layout'].find((name) => typeof row[name] === 'object');
      if (text !== undefined) row[text] = sentinel.slice(0, 80);
      else if (json !== undefined) row[json] = { [newId()]: sentinel };
      else throw new Error(`${table}: this case does not know where its content stands`);
      const names = Object.keys(row);
      await sql(
        t,
        `insert into tenant.${table} (${names.join(', ')})
         select ${names.join(', ')} from jsonb_populate_record(null::tenant.${table}, $1::jsonb)`,
        [JSON.stringify(row)],
      );
      const answer = JSON.stringify(await readMember(t, me.userId));
      expect(answer, `${table}: its part has no \`export\``).toContain(sentinel.slice(0, 80));
    }
  });

  it('person 28: a page that ends between two parts goes on with the next one', async () => {
    const asked: unknown[] = [];
    const list = (key: 'pages' | 'layout', rows: string[]): PersonalPartEntry => ({
      ...emptyPart(key),
      // As a part has to do it: one row at least, however little is left.
      export: async (_tx, who, { cursor, bytes }) => {
        asked.push([key, who.userId, cursor]);
        const from = cursor === null ? 0 : Number(cursor) + 1;
        const fit = Math.max(1, Math.floor(bytes / 400_000));
        const data = rows.slice(from, from + fit);
        const last = from + data.length - 1;
        return {
          data: data.length > 0 ? data : null,
          next: last + 1 < rows.length ? String(last) : null,
        };
      },
    });
    const text = (mark: string, kilobytes: number) => mark.repeat(kilobytes * 1000);
    const userId = newId();
    const first = [text('a', 380), text('b', 380)];
    const second = [text('c', 300), text('d', 1200), text('e', 100)];
    const parts = [list('pages', first), emptyPart('fields'), list('layout', second)];
    const pages = await readMember(t, userId, parts);
    const heads = (rows: Json | null) => (rows as string[] | null)?.map((row) => row[0]) ?? null;
    expect(pages.map((page) => [heads(page.pages), heads(page.layout), page.next])).toEqual([
      // `c` does not fit any more: the part is asked again from its beginning.
      [['a', 'b'], null, 'layout:'],
      [null, ['c', 'd'], 'layout:1'],
      [null, ['e'], null],
    ]);
    expect(asked).toEqual([
      ['pages', userId, null],
      ['layout', userId, null],
      ['layout', userId, null],
      ['layout', userId, '1'],
    ]);
  });

  it('person 30: rows that grow while a page is read end it earlier, and none is passed over', async () => {
    const small = { [newId()]: 'small' };
    const large = JSON.stringify({ [newId()]: 'x'.repeat(60_000) });
    /** Once: between the sizes and the contents every row of `where` is written anew, larger. */
    const grown = (where: string, id: string): TenantDb => {
      let grows = true;
      return {
        ...t.db,
        tenantId: t.tenantId,
        read: (fn) =>
          t.db.read((tx) =>
            fn({
              ...tx,
              tenantId: tx.tenantId,
              storage: tx.storage,
              query: async (text: string, params: unknown[] = []) => {
                const rows = await tx.query(text, params);
                if (grows && text.includes('personal_values') && text.includes('octet_length')) {
                  grows = false;
                  await sql(
                    t,
                    `update tenant.personal_values set data = $3::jsonb
                      where tenant_id = $1::uuid and ${where} = $2::uuid`,
                    [t.tenantId, id, large],
                  );
                }
                return rows;
              },
            } as unknown as TenantReadTx),
          ),
      };
    };
    const id = newId();
    const users = people(20);
    await plant(t, id, users, small);
    const byRecord = grown('record_id', id);
    const pages = await pagesOf((cursor) => personalOnRecord(byRecord, TYPE, id, { cursor }));
    expect(pages.map((page) => page.values.length)).toEqual([16, 4]);
    expect(pages.flatMap((page) => usersOf(page.values))).toEqual(users);
    const me = member(t);
    const ids = await plantRecords(me, 20, small);
    const byMember = grown('user_id', me.userId);
    const own = await pagesOf((cursor) => exportPersonal(byMember, me.userId, { cursor }));
    expect(own.map((page) => fieldsOf(page).values.length)).toEqual([16, 4]);
    expect(own.flatMap((page) => fieldsOf(page).values.map((row) => row.recordId))).toEqual(ids);
    for (const page of [...pages, ...own]) {
      expect(bytesOf(page)).toBeLessThanOrEqual(PERSONAL_PAGE_BYTES);
    }
  });

  it('person 29: a place of another form is refused, and one of another member only begins elsewhere', async () => {
    const me = member(t);
    const ids = await plantRecords(me, 3, { [newId()]: 'x' });
    const at = `${TYPE}/${ids[0]}`;
    for (const cursor of [
      '',
      'fields',
      'fieldsx',
      ids[0] as string,
      `fields:${ids[0]}`,
      'fields:values',
      `fields:values/${ids[0]}`,
      `fields:values/${at}/x`,
      'fields:fields/',
      `values:${at}`,
      // No part without an `export` ever gives a place.
      'share:',
      'layout:x',
      'nothing:',
    ]) {
      const call = exportPersonal(t.db, me.userId, { cursor });
      expect(await refusal(call), cursor).toBe(BAD_CURSOR);
    }
    const page = await exportPersonal(t.db, me.userId, { cursor: `fields:values/${at}` });
    expect(fieldsOf(page).values.map((row) => row.recordId)).toEqual(ids.slice(1));
  });
});
