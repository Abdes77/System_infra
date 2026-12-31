// The own fields of a user (autobuild/SPEC.md Q47.204, Q47.206; packages/server/src/personal/fields.ts):
// each rule and limit, whose field it is, the order of locks against an erasure, and what a change
// leaves behind.
import { PERSONAL_LIMITS } from '@erp/config';
import { newId } from '@erp/db/id';
import { changeOwnFields, NotFoundError, writeOwnRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { RequestContext } from '../../src/middleware/context.ts';
import {
  forgetFields,
  isPersonalField,
  ownFields,
  removeField,
  restoreField,
  type UpdateFieldInput,
  updateField,
} from '../../src/personal/fields.ts';
import { forgetPersonal } from '../../src/personal/forget.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import {
  addField,
  type Desk,
  expectTraces,
  FIELDS_PART,
  fieldRows,
  invalid,
  logged,
  logText,
  markRows,
  member,
  NOT_FOUND,
  OTHER,
  type OwnTenant,
  ownTenant,
  purgeOwnTenants,
  refusal,
  seed,
  seedFields,
  sql,
  TYPE,
  tracesOf,
  valueRows,
} from './own-support.ts';
import { ALL_ON, createPersonalWorld } from './support.ts';

const DAY = 86_400_000;
let t: OwnTenant;
let other: OwnTenant;
beforeAll(async () => {
  t = await ownTenant();
  other = await ownTenant();
}, 60_000);
afterEach(() => usePersonalSwitch(null));
afterAll(purgeOwnTenants);
afterAll(removeSupportStaff);

const update = (desk: Desk, input: UpdateFieldInput) =>
  updateField(desk.t.db, desk.actor, desk.who, input);
const remove = (desk: Desk, id: string, now?: Date) =>
  removeField(desk.t.db, desk.actor, desk.who, { id }, now);
const restore = (desk: Desk, id: string, now?: Date) =>
  restoreField(desk.t.db, desk.actor, desk.who, { id }, now);
const list = (desk: Desk, filter?: Parameters<typeof ownFields>[2]) =>
  desk.t.db.read((tx) => ownFields(tx, desk.who, filter));
const labels = async (desk: Desk, filter?: Parameters<typeof ownFields>[2]) =>
  (await list(desk, filter)).map((field) => field.label);
const TOO_MANY = invalid({ path: 'fields', code: 'too_many' });
const options = (...names: string[]) => names.map((label) => ({ label }));

describe('own fields', () => {
  it('own fields 1: a new field is answered, listed, and is the last of its type', async () => {
    const me = member(t);
    const first = await addField(me, { label: '  Call back  ' });
    expect(first).toEqual({
      id: expect.any(String),
      typeId: TYPE,
      label: 'Call back',
      type: 'longText',
      options: [],
      position: 0,
      removedAt: null,
    });
    const elsewhere = await addField(me, { typeId: OTHER, label: 'Elsewhere' });
    const second = await addField(me, { label: 'Second' });
    expect([elsewhere.position, second.position]).toEqual([0, 1]);
    expect(await list(me, { typeId: TYPE })).toEqual([first, second]);
    // By type, then by place.
    expect(await list(me)).toEqual(
      TYPE < OTHER ? [first, second, elsewhere] : [elsewhere, first, second],
    );
    expect(await markRows(me)).toEqual([{ has_fields: true }]);
  });

  it('own fields 2: a label is judged, and a type that is none or cannot be read is unknown', async () => {
    const me = member(t);
    for (const [label, code] of [
      [' ', 'required'],
      ['x'.repeat(81), 'too_long'],
      ['a\nb', 'invalid_format'],
    ] as const) {
      expect(await refusal(addField(me, { label }))).toBe(invalid({ path: 'label', code }));
    }
    expect(await refusal(addField(me, { type: 'formula' }))).toBe(
      invalid({ path: 'type', code: 'invalid_type' }),
    );
    expect(await refusal(addField(me, { type: 'reference' }))).toBe(
      invalid({ path: 'type', code: 'invalid_type' }),
    );
    // Together, and the same for a type that is not there as for one out of reach.
    const all = invalid(
      { path: 'typeId', code: 'unknown_type' },
      { path: 'label', code: 'required' },
      { path: 'options', code: 'required' },
    );
    for (const typeId of [TYPE, newId()]) {
      expect(await refusal(addField(me, { typeId, label: '', type: 'choice' }, false))).toBe(all);
    }
    expect(await fieldRows(me)).toEqual([]);
    expect(await markRows(me)).toEqual([]);
    await expectTraces(me, 0);
  });

  it('own fields 3: the options of a choice get ids of ours; other types have none', async () => {
    const me = member(t);
    const field = await addField(me, { type: 'choice', options: options(' Hot ', 'Cold') });
    expect(field.options.map((option) => option.label)).toEqual(['Hot', 'Cold']);
    expect(new Set(field.options.map((option) => option.id)).size).toBe(2);
    expect(await list(me)).toEqual([field]);
    const make = (over: Parameters<typeof addField>[1]) => refusal(addField(me, over));
    expect(await make({ type: 'multiChoice' })).toBe(
      invalid({ path: 'options', code: 'required' }),
    );
    expect(await make({ type: 'multiChoice', options: [] })).toBe(
      invalid({ path: 'options', code: 'required' }),
    );
    expect(await make({ type: 'text', options: options('Hot') })).toBe(
      invalid({ path: 'options', code: 'not_allowed' }),
    );
    // An id that is sent with a new option: one of another field, or one nobody has.
    const [known] = field.options;
    for (const id of [known?.id as string, newId()]) {
      expect(await make({ type: 'choice', options: [{ label: 'New' }, { id, label: '' }] })).toBe(
        invalid(
          { path: 'options.1.label', code: 'required' },
          { path: 'options.1.id', code: 'unknown_option' },
        ),
      );
    }
  });

  it('own fields 4: 50 options are taken, 51 are not', async () => {
    const me = member(t);
    const many = (n: number) => options(...Array.from({ length: n }, (_, i) => `Option ${i}`));
    const field = await addField(me, { type: 'choice', options: many(50) });
    expect(field.options).toHaveLength(50);
    const refused = invalid({ path: 'options', code: 'too_many' });
    expect(await refusal(addField(me, { type: 'choice', options: many(51) }))).toBe(refused);
    expect(await refusal(update(me, { id: field.id, options: many(51) }))).toBe(refused);
  });

  it('own fields 5: 30 fields in use on a type, 100 in all', async () => {
    const me = member(t);
    await seedFields(me, PERSONAL_LIMITS.fieldsPerType - 1);
    const last = await addField(me);
    expect(last.position).toBe(29);
    expect(await refusal(addField(me))).toBe(TOO_MANY);
    // Another type has room until the user has 100.
    for (const n of [30, 30, 9]) await seedFields(me, n, { typeId: newId() });
    await addField(me, { typeId: OTHER });
    expect(await fieldRows(me)).toHaveLength(PERSONAL_LIMITS.fields);
    expect(await refusal(addField(me, { typeId: OTHER }))).toBe(TOO_MANY);
    // A colleague's fields count for nobody else.
    await addField(member(t));
  });

  it('own fields 6: making and removing in a loop ends at 200 rows', async () => {
    const me = member(t);
    await seedFields(me, PERSONAL_LIMITS.fieldsKept - 2, { removedAt: new Date() });
    for (let i = 0; i < 2; i++) await remove(me, (await addField(me)).id);
    expect(await refusal(addField(me))).toBe(TOO_MANY);
    const rows = await fieldRows(me);
    expect(rows).toHaveLength(PERSONAL_LIMITS.fieldsKept);
    // None is in use, and one of them can still be taken back: that adds no row.
    expect(rows.every((row) => row.removed_at !== null)).toBe(true);
    await restore(me, rows[0]?.id as string);
  });

  it('own fields 7: the same command again answers the first field and writes nothing', async () => {
    const me = member(t);
    const commandId = newId();
    const field = await addField(me, { commandId });
    // Whatever else is sent, and also when the type is out of reach by now.
    expect(await addField(me, { commandId, label: '', type: 'nonsense' }, false)).toEqual(field);
    expect(await list(me)).toEqual([field]);
    await expectTraces(me, 1);
    const removed = await remove(me, field.id);
    expect(await addField(me, { commandId })).toEqual(removed);
    expect(await list(me)).toEqual([]);
    await expectTraces(me, 2);
  });

  it('own fields 8: one command twice at the same moment makes one field', async () => {
    for (let round = 0; round < 10; round++) {
      const me = member(t);
      const commandId = newId();
      const [a, b] = await Promise.all([addField(me, { commandId }), addField(me, { commandId })]);
      expect(a).toEqual(b);
      expect(await fieldRows(me)).toHaveLength(1);
      await expectTraces(me, 1);
    }
  });

  it('own fields 9: two at the same moment with room for one make one', async () => {
    const me = member(t);
    await seedFields(me, PERSONAL_LIMITS.fieldsPerType - 1);
    const done = await Promise.allSettled([addField(me), addField(me)]);
    expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await fieldRows(me)).toHaveLength(PERSONAL_LIMITS.fieldsPerType);
  });

  it("own fields 10: a colleague's command with the same id makes the colleague's own field", async () => {
    const [me, colleague] = [member(t), member(t)];
    const commandId = newId();
    const mine = await addField(me, { commandId, label: 'Mine' });
    const theirs = await addField(colleague, { commandId, label: 'Theirs' });
    expect(theirs.id).not.toBe(mine.id);
    expect(theirs.label).toBe('Theirs');
    expect(await list(me)).toEqual([mine]);
    expect(await list(colleague)).toEqual([theirs]);
  });

  it('own fields 11: the label changes, the type never does', async () => {
    const me = member(t);
    const field = await addField(me);
    const input = { id: field.id, label: ' New ', type: 'number' };
    expect(await update(me, input)).toEqual({ ...field, label: 'New' });
    expect(await list(me)).toEqual([{ ...field, label: 'New' }]);
    // An id in capitals is the same id.
    expect((await update(me, { id: field.id.toUpperCase(), label: 'Newer' })).label).toBe('Newer');
    expect(await refusal(update(me, { id: field.id, label: '\u200b' }))).toBe(
      invalid({ path: 'label', code: 'required' }),
    );
    expect(await refusal(update(me, { id: field.id, options: options('Hot') }))).toBe(
      invalid({ path: 'options', code: 'not_allowed' }),
    );
    expect(await refusal(update(me, { id: field.id }))).toBe(
      invalid({ path: 'label', code: 'required' }),
    );
    await expectTraces(me, 3);
  });

  it('own fields 12: options keep their ids, new ones get one, those left out are gone', async () => {
    const me = member(t);
    const field = await addField(me, { type: 'multiChoice', options: options('A', 'B', 'C') });
    const [a, b, c] = field.options as [
      { id: string; label: string },
      { id: string; label: string },
      { id: string; label: string },
    ];
    const now = await update(me, {
      id: field.id,
      options: [{ id: c.id, label: 'C2' }, { label: 'D' }, a],
    });
    expect(now.options.map((option) => option.label)).toEqual(['C2', 'D', 'A']);
    expect([now.options[0]?.id, now.options[2]?.id]).toEqual([c.id, a.id]);
    expect([a.id, b.id, c.id]).not.toContain(now.options[1]?.id);
    expect(await list(me)).toEqual([now]);
    const refused = (given: { id?: string; label: string }[]) =>
      refusal(update(me, { id: field.id, options: given }));
    const unknown = (n: number) => invalid({ path: `options.${n}.id`, code: 'unknown_option' });
    // Gone, of nobody, and the same twice.
    expect(await refused([b])).toBe(unknown(0));
    expect(await refused([{ id: newId(), label: 'X' }])).toBe(unknown(0));
    expect(await refused([a, { ...a, label: 'Again' }])).toBe(unknown(1));
    expect(await refused([])).toBe(invalid({ path: 'options', code: 'required' }));
    expect(await list(me)).toEqual([now]);
  });

  it('own fields 13: a place is a place on the type, numbered from 0', async () => {
    const me = member(t);
    const ids: string[] = [];
    for (const label of ['a', 'b', 'c', 'd']) ids.push((await addField(me, { label })).id);
    const elsewhere = await addField(me, { typeId: OTHER });
    const [a, , , d] = ids as [string, string, string, string];
    expect((await update(me, { id: d, position: 0 })).position).toBe(0);
    expect(await labels(me, { typeId: TYPE })).toEqual(['d', 'a', 'b', 'c']);
    expect((await update(me, { id: d, position: 999, label: 'D' })).position).toBe(3);
    expect(await labels(me, { typeId: TYPE })).toEqual(['a', 'b', 'c', 'D']);
    // The hole a removed one leaves is closed by the next move.
    await remove(me, ids[1] as string);
    expect((await update(me, { id: a, position: 1 })).position).toBe(1);
    const rows = await list(me, { typeId: TYPE });
    expect(rows.map((field) => [field.label, field.position])).toEqual([
      ['c', 0],
      ['a', 1],
      ['D', 2],
    ]);
    expect(await list(me, { typeId: OTHER })).toEqual([elsewhere]);
    for (const position of [-1, 0.5, Number.NaN]) {
      expect(await refusal(update(me, { id: a, position }))).toBe(
        invalid({ path: 'position', code: 'out_of_range' }),
      );
    }
  });

  it('own fields 14: removed: gone from the list, among the removed, and the same when removed again', async () => {
    const me = member(t);
    const field = await addField(me);
    const at = new Date(Date.now() - DAY);
    const removed = await remove(me, field.id, at);
    expect(removed).toEqual({ ...field, removedAt: at });
    expect(await remove(me, field.id)).toEqual(removed);
    await expectTraces(me, 2);
    expect(await list(me)).toEqual([]);
    expect(await list(me, { removed: true })).toEqual([removed]);
    expect(await list(me, { typeId: OTHER, removed: true })).toEqual([]);
    expect(await refusal(update(me, { id: field.id, label: 'x' }))).toBe(NOT_FOUND);
    expect(await markRows(me)).toEqual([{ has_fields: true }]);
  });

  it('own fields 15: taken back within 30 days as the last, and not after', async () => {
    const me = member(t);
    const now = new Date();
    const [a, b] = [await addField(me, { label: 'a' }), await addField(me, { label: 'b' })];
    const days = PERSONAL_LIMITS.lostDays * DAY;
    await remove(me, a.id, new Date(now.getTime() - days + 1));
    expect(await restore(me, a.id, now)).toEqual({ ...a, position: 2, removedAt: null });
    expect(await labels(me)).toEqual(['b', 'a']);
    await remove(me, b.id, new Date(now.getTime() - days));
    const before = await tracesOf(me);
    expect(await refusal(restore(me, b.id, now))).toBe(NOT_FOUND);
    expect(await refusal(remove(me, b.id, now))).toBe(NOT_FOUND);
    expect(await tracesOf(me)).toEqual(before);
    // One in use is answered as it stands.
    expect((await restore(me, a.id)).position).toBe(2);
    expect(await tracesOf(me)).toEqual(before);
  });

  it('own fields 15a: a removed field is listed exactly as long as it can be taken back', async () => {
    const me = member(t);
    const now = new Date();
    const [a, b] = [await addField(me, { label: 'a' }), await addField(me, { label: 'b' })];
    const days = PERSONAL_LIMITS.lostDays * DAY;
    await remove(me, a.id, new Date(now.getTime() - days + 1));
    await remove(me, b.id, new Date(now.getTime() - days));
    expect(await labels(me, { removed: true, now })).toEqual(['a']);
    expect(await labels(me, { removed: true, now: new Date(now.getTime() - 1) })).toEqual([
      'a',
      'b',
    ]);
    // By the clock of the request, which every caller but a test leaves out.
    expect(await labels(me, { removed: true })).not.toContain('b');
    expect(await refusal(restore(me, b.id, now))).toBe(NOT_FOUND);
    expect((await restore(me, a.id, now)).removedAt).toBeNull();
    expect(await fieldRows(me)).toHaveLength(2);
  });

  it('own fields 16: taking back asks the limits again', async () => {
    const me = member(t);
    const field = await addField(me);
    await remove(me, field.id);
    await seedFields(me, PERSONAL_LIMITS.fieldsPerType);
    expect(await refusal(restore(me, field.id))).toBe(TOO_MANY);
    const elsewhere = await addField(me, { typeId: OTHER });
    await remove(me, elsewhere.id);
    for (const n of [30, 30, 10]) await seedFields(me, n, { typeId: newId() });
    expect(await refusal(restore(me, elsewhere.id))).toBe(TOO_MANY);
    expect(await list(me, { removed: true })).toHaveLength(2);
  });

  it("own fields 17: a colleague's field, another tenant's and one nobody has are the same", async () => {
    const [me, colleague] = [member(t), member(t)];
    // The same person in another workspace is somebody else there.
    const abroad = member(other, me.userId);
    const theirs = await addField(colleague, { type: 'choice', options: options('Hot') });
    const foreign = await addField(abroad);
    const mine = await addField(me);
    for (const id of [theirs.id, foreign.id, newId(), 'nonsense', '__proto__']) {
      expect(await refusal(update(me, { id, label: 'x' }))).toBe(NOT_FOUND);
      expect(await refusal(update(me, { id, position: 0 }))).toBe(NOT_FOUND);
      expect(await refusal(update(me, { id, label: '', options: [] }))).toBe(NOT_FOUND);
      expect(await refusal(remove(me, id))).toBe(NOT_FOUND);
      expect(await refusal(restore(me, id))).toBe(NOT_FOUND);
    }
    // Nor does the work behind the refusal differ.
    const counts: number[] = [];
    for (const id of [theirs.id, foreign.id, newId()]) {
      counts.push(
        await countStatements(async () => void (await refusal(update(me, { id, label: 'x' })))),
      );
    }
    expect(new Set(counts).size).toBe(1);
    expect(await list(me)).toEqual([mine]);
    expect(await list(colleague)).toEqual([theirs]);
    expect(await list(abroad)).toEqual([foreign]);
    await expectTraces(colleague, 1);
    await expectTraces(me, 1);
  });

  it('own fields 18: a type that is no id has no fields', async () => {
    const me = member(t);
    await addField(me);
    expect(await list(me, { typeId: 'nonsense' })).toEqual([]);
    expect(await list(me, { typeId: newId() })).toEqual([]);
  });

  it('own fields 19: a row of a form this code does not know is left out and logged without it', async () => {
    const me = member(t);
    const good = await addField(me);
    const bad = await addField(me, { label: 'SENTINEL-LABEL' });
    await sql(
      t,
      `update tenant.personal_fields set options = '[{"id": 7}]'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [t.tenantId, bad.id],
    );
    const log = await logged(async () => {
      expect(await list(me)).toEqual([good]);
      expect(await refusal(update(me, { id: bad.id, label: 'x' }))).toBe(NOT_FOUND);
    });
    expect(JSON.parse(log)).toEqual(
      Array(2).fill(['personal.field_unreadable', { tenantId: t.tenantId }]),
    );
  });

  it('own fields 20: an audit row, an event and a line of the feed for each change, without what', async () => {
    const me = member(t);
    const label = 'SENTINEL-LABEL';
    const log = await logged(async () => {
      const field = await addField(me, { label, type: 'choice', options: options('SENTINEL-1') });
      await update(me, { id: field.id, label: `${label}-2`, position: 0 });
      await remove(me, field.id);
      await restore(me, field.id);
      const said = [
        await refusal(update(me, { id: field.id, options: [{ id: newId(), label }] })),
        await refusal(addField(me, { label: `${label}${'x'.repeat(80)}` })),
      ].join();
      expect(said).not.toMatch(/SENTINEL/);
      expect(said).not.toContain(field.id);
    });
    expect(log).toBe('[]');
    await expectTraces(me, 4);
    expect(await logText(t)).not.toMatch(/SENTINEL/);
  });

  it("own fields 21: PostgreSQL's refusal of a row goes on as its code and the constraint's name", async () => {
    const me = member(t);
    const insert = (label: string) =>
      changeOwnFields(t.db, me.actor, me.who, (tx) =>
        writeOwnRow(() =>
          tx.query(
            `insert into tenant.personal_fields
               (tenant_id, id, user_id, type_id, label, field_type, position, command_id)
             values ($1::uuid, $2::uuid, $3::uuid, $2::uuid, $4, 'text', 0, $2::uuid)`,
            [t.tenantId, newId(), me.userId, label],
          ),
        ),
      );
    expect(await refusal(insert(`SENTINEL${'x'.repeat(80)}`))).toBe(
      JSON.stringify({
        name: 'Error',
        message: 'personal: the row was refused (23514 personal_fields_label_len)',
      }),
    );
    // What is no refusal of the data is passed on as it is.
    const deadlock = Object.assign(new Error('deadlock detected'), { code: '40P01' });
    await expect(writeOwnRow(() => Promise.reject(deadlock))).rejects.toBe(deadlock);
    await expect(writeOwnRow(() => Promise.reject(new NotFoundError()))).rejects.toThrow(
      NotFoundError,
    );
  });

  it('own fields 22: forgetting takes values in batches, then the fields, and nobody else', async () => {
    const [me, colleague] = [member(t), member(t)];
    await addField(me);
    await remove(me, (await addField(me)).id);
    const theirs = await addField(colleague);
    for (const [desk, count] of [
      [me, PERSONAL_LIMITS.batchRows + 1],
      [colleague, 1],
    ] as const) {
      await sql(
        t,
        `insert into tenant.personal_values (tenant_id, type_id, record_id, user_id, data)
         select $1::uuid, $2::uuid, gen_random_uuid(), $3::uuid, '{"a": 1}'
           from generate_series(1, $4::int)`,
        [t.tenantId, TYPE, desk.userId, count],
      );
    }
    const batch = () => seed(t, (tx) => forgetFields(tx, me.who));
    expect(await batch()).toEqual({ read: 500, deleted: 500 });
    expect(await batch()).toEqual({ read: 1, deleted: 1 });
    expect(await fieldRows(me)).toHaveLength(2);
    expect(await batch()).toEqual({ read: 2, deleted: 2 });
    expect(await batch()).toEqual({ read: 0, deleted: 0 });
    expect(await valueRows(colleague)).toHaveLength(1);
    expect(await list(colleague)).toEqual([theirs]);
  });

  it('own fields 23: moving against forgetting, 20 rounds: no deadlock and no row left', async () => {
    for (let round = 0; round < 20; round++) {
      const me = member(t);
      await seedFields(me, 12);
      await addField(me);
      const ids = (await fieldRows(me)).map((row) => row.id);
      const moves = [ids[12], ids[0], ids[5]].map((id, position) =>
        update(me, { id: id as string, position }).catch((error: unknown) => {
          // Forgotten before its turn.
          if (!(error instanceof NotFoundError)) throw error;
        }),
      );
      await Promise.all([forgetPersonal(t.tenantId, me.userId, { parts: FIELDS_PART }), ...moves]);
      expect([await fieldRows(me), await markRows(me)]).toEqual([[], []]);
    }
  }, 60_000);

  it('own fields 24: a new field waits for whoever holds the row of the user', async () => {
    const me = member(t);
    await addField(me);
    let settled = false;
    let made: Promise<unknown> | undefined;
    await seed(t, async (tx) => {
      await tx.query(
        `select 1 from tenant.personal_users
          where tenant_id = $1::uuid and user_id = $2::uuid for update`,
        [t.tenantId, me.userId],
      );
      made = addField(me).finally(() => {
        settled = true;
      });
      // Another user's change goes by, so this one had its time too.
      await addField(member(t));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(settled).toBe(false);
    });
    await made;
    expect(await list(me)).toHaveLength(2);
  });

  it("own fields 27: a field that is being deleted is waited for, and is nobody's then", async () => {
    const calls = [
      (me: Desk, id: string) => update(me, { id, label: 'x' }),
      (me: Desk, id: string) => remove(me, id),
      (me: Desk, id: string) => restore(me, id),
    ];
    for (const call of calls) {
      const me = member(t);
      const { id } = await addField(me);
      let said: Promise<string> | undefined;
      // A batch of an erasure of the user, which does not hold the user's row.
      await seed(t, async (tx) => {
        await tx.query(
          'delete from tenant.personal_fields where tenant_id = $1::uuid and user_id = $2::uuid',
          [t.tenantId, me.userId],
        );
        said = refusal(call(me, id));
        await new Promise((resolve) => setTimeout(resolve, 200));
      });
      expect(await said).toBe(NOT_FOUND);
    }
  });
});

describe('isPersonalField', () => {
  it('own fields 25: true for a field in use of the caller alone, false when the part is off', async () => {
    usePersonalSwitch(ALL_ON);
    const w = await createPersonalWorld();
    const at = { tenantId: w.a.tenantId, db: w.a.db };
    const [owner, colleague] = [w.owner, w.colleague].map(({ userId }) => member(at, userId)) as [
      Desk,
      Desk,
    ];
    const field = await addField(owner);
    const removed = await addField(owner);
    await remove(owner, removed.id);
    const theirs = await addField(colleague);
    const ctx = await w.contextOf(w.owner);
    expect(await isPersonalField(ctx, field.id)).toBe(true);
    for (const id of [removed.id, theirs.id, newId(), 'nonsense']) {
      expect(await isPersonalField(ctx, id), id).toBe(false);
    }
    expect(await isPersonalField(await w.contextOf(w.colleague), field.id)).toBe(false);
    // A support session reads as the member.
    expect(await isPersonalField(await w.contextOf(w.support), field.id)).toBe(true);
    // Not a member (FORBIDDEN), and the part stopped (NOT_FOUND).
    const nobody = { ...ctx, user: null, session: null } as unknown as RequestContext;
    expect(await isPersonalField(nobody, field.id)).toBe(false);
    usePersonalSwitch({ ...ALL_ON, fields: false });
    expect(await isPersonalField(ctx, field.id)).toBe(false);
  }, 60_000);

  it('own fields 26: an error that is no refusal is thrown on', async () => {
    const broken = {} as RequestContext;
    const ctx = new Proxy(broken, {
      get() {
        throw new Error('the settings cannot be read');
      },
    });
    await expect(isPersonalField(ctx, newId())).rejects.toThrow('the settings cannot be read');
  });
});
