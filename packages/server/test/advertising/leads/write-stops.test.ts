// A lead is written whatever stops it, doubles it or changes under it (TADIS12a, Q41.1627): the run is
// stopped at every place by an error and by a connection that ends, the record is deleted, the role
// and the binding change between any two steps, workers overtake each other. After the repeat there
// is one record and one origin, and record and box together hold every value.
import { randomBytes } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import { getTenantDb, registerPreCommitCheck, type SqlRunner, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { TypeRule } from '@erp/permissions';
import type { RecordStore } from '@erp/records';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeadBinding } from '../../../src/advertising/leads/binding.ts';
import { openLead, sealLead } from '../../../src/advertising/leads/receipts.ts';
import {
  type LeadContext,
  parkReceipt,
  type WriteOutcome,
  type WriteSeams,
  type WriteStep,
  writeReceipt,
} from '../../../src/advertising/leads/write.ts';
import { cleanRecord } from '../../../src/origins/clean.ts';
import { keepSlice } from '../../../src/origins/keep.ts';
import { principalOf } from '../../../src/workflows/principal.ts';
import { inChange, insertRows, receipt, receiptOf, rowsOf } from '../../origins/support.ts';
import { leadAttack } from './attacks/cases.ts';
import {
  actor,
  asMigrator,
  INQUIRY,
  inquiryBound,
  LEAD,
  LEAD_EMAIL,
  LEAD_MESSAGE,
  LEAD_NAME,
  LEAD_PHONE,
  type LeadTenant,
  leadBound,
  leadTenant,
  OTHER_WRITER,
  ownRole,
  publishObjects,
  unique,
  WRITER,
  writeObjects,
  writerRules,
} from './support.ts';

const KEYS = `t1:${randomBytes(32).toString('base64')}`;
const START = '2026-03-12T10:00:00.000Z';
/** `minutes` after the first run. */
const at = (minutes: number) => new Date(Date.parse(START) + minutes * 60_000).toISOString();
const STEPS: WriteStep[] = ['claim', 'find', 'fix', 'write', 'finish'];
/** The role the tests look and delete with: it may do everything with both types. */
const KEEPER = newId();
const KEEPER_REF = { kind: 'role', userId: null, roleId: KEEPER } as const;
const everything = { read: { allow: true }, create: { allow: true }, delete: { allow: true } };

const base: ConfigObject[] = [
  ...writeObjects,
  ownRole(WRITER, 'writer', writerRules),
  ownRole(OTHER_WRITER, 'other_writer', writerRules),
  ownRole(KEEPER, 'keeper', { [LEAD]: everything, [INQUIRY]: everything }),
];
let t: LeadTenant;
let db: TenantDb;
let store: RecordStore;
let undo: (() => unknown)[] = [];

beforeAll(async () => {
  t = await leadTenant('leadstops', { objects: base });
  db = t.db;
  store = (await principalOf(db, KEEPER_REF, 'leads-test')).store;
}, 120_000);
beforeEach(() => {
  vi.stubEnv('TENANT_SECRETS_KEYS', KEYS);
});
afterEach(async () => {
  for (const f of undo) await f();
  undo = [];
  vi.unstubAllEnvs();
});

// ---------- a person, the receipt, and what must hold at the end ----------

interface Person {
  name: string;
  email: string;
  phone: string;
  message: string;
  /** The day of the lead: the counts of one test stand alone. */
  day: string;
}
let people = 0;
function somebody(): Person {
  const n = people++;
  return {
    name: `Anna ${n}`,
    email: `${unique('p')}${n}@example.com`,
    phone: `+4670123${String(4000 + n)}`,
    message: `Call me ${n}`,
    day: new Date(Date.parse('2020-01-01T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10),
  };
}
async function put(p: Person): Promise<string> {
  const row = receipt({ platform_at: `${p.day}T12:00:00.000Z`, click_id: 'click-1' });
  const fields = [
    { name: 'name', value: p.name },
    { name: 'email', value: p.email },
    { name: 'phone', value: p.phone },
    { name: 'message', value: p.message },
    { name: 'Colour?', value: 'red' },
  ];
  row.fields_box = sealLead(db.tenantId, row.id as string, fields);
  await insertRows(db, 'ads_lead_receipts', [row]);
  return row.id as string;
}
/** R1: a record with the address of the person and no phone. */
const oldRecord = (p: Person) =>
  store.create(LEAD, { values: { [LEAD_NAME]: 'Old name', [LEAD_EMAIL]: p.email } });

interface RunOptions {
  minutes?: number;
  seams?: WriteSeams;
  on?: TenantDb;
  ctx?: Partial<LeadContext>;
}
const run = (id: string, { minutes = 0, seams, on = db, ctx }: RunOptions = {}) => {
  const context = {
    binding: leadBound,
    roleId: WRITER,
    country: 'SE',
    unnamed: 'Unnamed',
    timeZone: null,
    ...ctx,
  };
  return writeReceipt(on, id, context, at(minutes), seams);
};

const recordsOf = async (p: Person, { typeId, fields }: LeadBinding = leadBound) => {
  const root = { op: 'eq' as const, left: { field: fields.email }, right: { value: p.email } };
  return (await store.list({ typeId, filter: { v: 1, root } })).rows;
};
async function leadsCounted(p: Person): Promise<number> {
  const rows = await db.read((tx) =>
    tx.query<{ leads: number }>(
      'select leads from tenant.ads_lead_days where tenant_id = $1::uuid and day = $2::date',
      [tx.tenantId, p.day],
    ),
  );
  return rows.reduce((sum, r) => sum + r.leads, 0);
}

/** One record of the person, one origin per receipt, one lead counted, and no value is lost. */
async function expectWhole(p: Person, ids: string[], binding = leadBound) {
  const records = await recordsOf(p, binding);
  expect(records).toHaveLength(1);
  const [record] = records;
  if (!record) throw new Error('no record');
  for (const id of ids) {
    const row = await receiptOf(db, id);
    expect(row).toMatchObject({ state: 'done', record_id: record.id, type_id: binding.typeId });
    expect(row).toMatchObject({ fields_box: null, person_keys: null, click_id: null });
    const box = row?.left_box as Parameters<typeof openLead>[2];
    const left = openLead(db.tenantId, id, box).fields.map((f) => f.value);
    const held = [...Object.values(record.values), ...left];
    expect(held).toEqual(expect.arrayContaining([p.name, p.email, p.phone, p.message, 'red']));
  }
  const origins = await rowsOf(db, { typeId: binding.typeId, recordId: record.id });
  expect(origins).toHaveLength(ids.length);
  expect(await receivedEvents(ids)).toBe(ids.length);
  expect(await leadsCounted(p)).toBe(1);
  return record;
}
/** How many events say that one of these receipts was finished. */
async function receivedEvents(ids: string[]): Promise<number> {
  let found = 0;
  for (const table of ['outbox', 'outbox_v2']) {
    const rows = await asMigrator(
      db.tenantId,
      `select 1 from tenant.${table}
        where topic = 'advertising.lead.received'
          and payload->>'receiptId' in (select jsonb_array_elements_text($1::jsonb))`,
      [JSON.stringify(ids)],
    );
    found += rows.length;
  }
  return found;
}

// ---------- stops ----------

type Place = `${'before' | 'after'} ${WriteStep}`;
const atPlace = (place: Place, act: () => Promise<void>): WriteSeams => {
  const [when, step] = place.split(' ');
  let once = false;
  const seam = async (now: WriteStep) => {
    if (now !== step || once) return;
    once = true;
    await act();
  };
  return when === 'before' ? { before: seam } : { after: seam };
};
const stop = async () => {
  throw new Error('stopped');
};
/** Ends the connection a transaction runs on, as a server that goes away does. */
async function endConnection(tx: SqlRunner): Promise<void> {
  const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
  await withConn('client', 'tenant', (c) =>
    c.query('select pg_terminate_backend($1::int)', [row?.pid]),
  );
}
const lostConnection = () =>
  db.read(async (tx) => {
    await endConnection(tx);
    await tx.query('select 1');
  });
/** The run is stopped at this place. */
async function stoppedAt(
  id: string,
  place: Place,
  act: () => Promise<void> = stop,
  options: RunOptions = {},
) {
  await expect(run(id, { ...options, seams: atPlace(place, act) })).rejects.toThrow(
    'the lead could not be written',
  );
}

const PLACES = STEPS.flatMap((step): Place[] => [`before ${step}`, `after ${step}`]);
const DONE = { outcome: 'done' };
const NAMES_NONE = { record_id: null, command_id: null, matched: null };

describe('a stop at any place, then the repeat', () => {
  for (const [how, act] of [
    ['an error', stop],
    ['a connection that ends', lostConnection],
  ] as const) {
    it.each(PLACES)(`${how} %s, a new record`, async (place) => {
      const p = somebody();
      const id = await put(p);
      await stoppedAt(id, place, act);
      expect(await run(id, { minutes: 1 })).toMatchObject(
        place === 'after finish' ? { outcome: 'skipped' } : DONE,
      );
      await expectWhole(p, [id]);
    });

    it.each(PLACES)(`${how} %s, a record that was there`, async (place) => {
      const p = somebody();
      const r1 = await oldRecord(p);
      const id = await put(p);
      await stoppedAt(id, place, act);
      await run(id, { minutes: 1 });
      const record = await expectWhole(p, [id]);
      expect(record.id).toBe(r1.id);
      expect(record.values).toMatchObject({ [LEAD_NAME]: 'Old name', [LEAD_PHONE]: p.phone });
    });
  }

  it.each([
    'advertising.lead.writing',
    'advertising.lead.fixed',
    'record.create',
    'record.update',
    'advertising.lead.received',
  ])('the connection ends in the middle of the transaction of %s', async (action) => {
    const p = somebody();
    if (action === 'record.update') await oldRecord(p);
    const id = await put(p);
    let ended = 0;
    const off = registerPreCommitCheck(async (change, tx) => {
      if (tx.tenantId !== db.tenantId || change.action !== action || ended++ > 0) return;
      await endConnection(tx);
    });
    undo.push(off);
    await expect(run(id)).rejects.toThrow('the lead could not be written');
    expect(ended).toBe(1);
    expect(await run(id, { minutes: 1 })).toMatchObject(DONE);
    await expectWhole(p, [id]);
  });

  it('the connection ends while a record is looked for', async () => {
    const p = somebody();
    const r1 = await oldRecord(p);
    const id = await put(p);
    const on = getTenantDb(db.tenantId);
    const read = on.read.bind(on);
    let looking = false;
    on.read = (fn) =>
      read(async (tx) => {
        if (looking) await endConnection(tx);
        return fn(tx);
      });
    const seams = atPlace('before find', async () => {
      looking = true;
    });
    await expect(run(id, { on, seams })).rejects.toThrow('the lead could not be written: find');
    expect(await run(id, { minutes: 1 })).toMatchObject({ ...DONE, recordId: r1.id });
    await expectWhole(p, [id]);
  });

  it('stopped at every place in turn, one after the other', async () => {
    const p = somebody();
    const id = await put(p);
    for (const place of PLACES.slice(0, -1)) {
      // A step that is behind the receipt already does not run again.
      await run(id, { seams: atPlace(place, stop) }).catch(() => {});
    }
    await run(id);
    await expectWhole(p, [id]);
  });
});

// ---------- the record is deleted ----------

const clean = (recordId: string) => cleanRecord(db, { typeId: LEAD, recordId, now: at(1), actor });
async function remove(recordId: string, cleaned: boolean) {
  const row = await store.get(LEAD, recordId);
  if (!row) throw new Error('there is no record to delete');
  await store.remove(LEAD, recordId, { expectedVersion: row.version });
  if (cleaned) await clean(recordId);
}
/** Nothing of the person is left, and the receipt is at its end. */
async function expectForgotten(p: Person, id: string, recordId: string) {
  await clean(recordId);
  expect(await recordsOf(p)).toEqual([]);
  expect(await store.get(LEAD, recordId)).toBeNull();
  const empty = { left_box: null, fields_box: null, person_keys: null, click_id: null };
  expect(await receiptOf(db, id)).toMatchObject({ state: 'done', record_id: null, ...empty });
  expect(await rowsOf(db, { typeId: LEAD, recordId })).toEqual([]);
  expect(await receivedEvents([id])).toBe(0);
  expect(await leadsCounted(p)).toBe(0);
}
const madeFor = async (id: string) => (await receiptOf(db, id))?.record_id as string;

describe('the record is deleted between two steps', () => {
  const role12 = leadAttack('role-12');
  const between: Place[] = ['after claim', 'after find', 'after fix', 'after write'];
  for (const cleaned of [true, false]) {
    const how = cleaned ? 'origins.clean ran' : 'origins.clean did not run';
    it.each(between)(`${role12.id}: ${role12.title} (${how}, stop %s)`, async (place) => {
      const p = somebody();
      const r1 = await oldRecord(p);
      const id = await put(p);
      await stoppedAt(id, place);
      await remove(r1.id, cleaned);
      expect(await run(id, { minutes: 1 })).toMatchObject(DONE);
      await clean(r1.id);
      const record = await expectWhole(p, [id]);
      expect(record.id).not.toBe(r1.id);
      expect(await store.get(LEAD, r1.id)).toBeNull();
      expect(record.values[LEAD_NAME]).toBe(p.name);
    });

    it.each([...between, 'before finish'] as Place[])(
      `the found record, in a run that goes on (${how}, %s)`,
      async (place) => {
        const p = somebody();
        const r1 = await oldRecord(p);
        const id = await put(p);
        const seams = atPlace(place, () => remove(r1.id, cleaned));
        expect(await run(id, { seams })).toMatchObject(DONE);
        await clean(r1.id);
        expect((await expectWhole(p, [id])).id).not.toBe(r1.id);
      },
    );
  }

  it('the found record, after the finish has read it: the finish writes nothing about it', async () => {
    const p = somebody();
    const r1 = await oldRecord(p);
    const id = await put(p);
    let once = false;
    undo.push(
      registerPreCommitCheck(async (change) => {
        if (change.action !== 'advertising.lead.received' || change.object.id !== id || once)
          return;
        once = true;
        await remove(r1.id, true);
      }),
    );
    expect(await run(id)).toMatchObject(DONE);
    expect(once).toBe(true);
    expect((await expectWhole(p, [id])).id).not.toBe(r1.id);
    expect(await rowsOf(db, { typeId: LEAD, recordId: r1.id })).toEqual([]);
  });

  const role13 = leadAttack('role-13');
  it.each([true, false])(`${role13.id}: ${role13.title} (origins.clean before: %s)`, async (c) => {
    const p = somebody();
    const id = await put(p);
    await stoppedAt(id, 'after write');
    const recordId = await madeFor(id);
    await remove(recordId, c);
    expect(await run(id, { minutes: 1 })).toEqual(
      c ? { outcome: 'skipped' } : { ...DONE, typeId: LEAD, recordId: null },
    );
    await expectForgotten(p, id, recordId);
    expect(await run(id, { minutes: 2 })).toEqual({ outcome: 'skipped' });
    await expectForgotten(p, id, recordId);
  });

  it.each([true, false])('the made record, in a run that goes on (cleaned: %s)', async (c) => {
    const p = somebody();
    const id = await put(p);
    let recordId = '';
    const seams = atPlace('after write', async () => {
      recordId = await madeFor(id);
      await remove(recordId, c);
    });
    await run(id, { seams });
    await expectForgotten(p, id, recordId);
  });

  it('the made record, and the binding changes too before the repeat', async () => {
    const p = somebody();
    const id = await put(p);
    await stoppedAt(id, 'after write');
    const recordId = await madeFor(id);
    await remove(recordId, false);
    const ctx = { binding: inquiryBound };
    expect(await run(id, { minutes: 1, ctx })).toEqual({ ...DONE, typeId: LEAD, recordId: null });
    expect(await recordsOf(p, inquiryBound)).toEqual([]);
    await expectForgotten(p, id, recordId);
  });

  it('the made record, while the receipt waits: it stays named and does not come back', async () => {
    const p = somebody();
    const id = await put(p);
    await stoppedAt(id, 'after write');
    const recordId = await madeFor(id);
    await parkReceipt(db, actor, { receiptId: id, reason: 'role', code: null, now: at(1) });
    expect(await madeFor(id)).toBe(recordId);
    await remove(recordId, false);
    await run(id, { minutes: 60 });
    await expectForgotten(p, id, recordId);
  });
});

// ---------- a receipt that waits ----------

const may = { allow: true };
const mine = {
  v: 1 as const,
  root: { op: 'eq' as const, left: { field: 'ownerId' }, right: { var: 'user.id' as const } },
};
const writerWith = (lead: TypeRule, grants = {}) => [
  ...writeObjects,
  ownRole(WRITER, 'writer', { ...writerRules, [LEAD]: lead }, { grants }),
  ownRole(OTHER_WRITER, 'other_writer', writerRules),
];
const withoutWriter = base.filter((o) => o.id !== WRITER);
const publish = (objects: ConfigObject[]) => publishObjects(t, objects);
/** Publishes this for the rest of the test. */
async function change(objects: ConfigObject[]) {
  undo.push(() => publish(base));
  await publish(objects);
}

/** The nightly `origins.keep`, 61 days after the receipts of this file came. */
const expire = () => keepSlice(db, '2026-05-10T09:01:00.000Z', { actor });
const stateOf = async (id: string) => (await receiptOf(db, id))?.state;

describe('a receipt that expires or waits between two steps', () => {
  it.each(['after claim', 'after find'] as Place[])(
    'expired %s: the run fixes no ids and makes no record',
    async (place) => {
      const p = somebody();
      const id = await put(p);
      const seams = atPlace(place, async () => {
        await expire();
        expect(await stateOf(id)).toBe('expired');
      });
      expect(await run(id, { seams })).toEqual({ outcome: 'skipped' });
      expect(await receiptOf(db, id)).toMatchObject({ state: 'expired', ...NAMES_NONE });
      expect(await recordsOf(p)).toEqual([]);
    },
  );

  it.each([true, false])(
    'the found record is deleted before the ids are fixed (cleaned: %s), then it waits: it names no record and can expire',
    async (c) => {
      const p = somebody();
      const r1 = await oldRecord(p);
      const id = await put(p);
      const seams: WriteSeams = {
        after: async (step) => {
          if (step === 'find') await remove(r1.id, c);
          if (step === 'fix') await change(withoutWriter);
        },
      };
      expect(await run(id, { seams })).toEqual({
        outcome: 'waiting',
        reason: 'role',
        code: 'role_gone',
      });
      expect(await receiptOf(db, id)).toMatchObject({ state: 'waiting', ...NAMES_NONE });
      // Nothing is lost by it: when the role is back the person gets a record.
      await publish(base);
      await run(id, { minutes: 1 });
      expect((await expectWhole(p, [id])).id).not.toBe(r1.id);
      // And one that goes on waiting expires.
      const other = await put(somebody());
      await stoppedAt(other, 'after fix');
      const input = { receiptId: other, reason: 'billing', code: null, now: at(1) } as const;
      expect(await parkReceipt(db, actor, input)).toBe(true);
      await expire();
      expect(await stateOf(other)).toBe('expired');
    },
  );

  it('a found record that was filled already stays named while the receipt waits', async () => {
    const p = somebody();
    const r1 = await oldRecord(p);
    const id = await put(p);
    await stoppedAt(id, 'after write');
    await change(withoutWriter);
    await run(id, { minutes: 1 });
    expect(await receiptOf(db, id)).toMatchObject({ state: 'waiting', record_id: r1.id });
    await publish(base);
    await run(id, { minutes: 2 });
    expect((await expectWhole(p, [id])).id).toBe(r1.id);
  });

  /** Gives it a command id of 20 days ago, as a swept log leaves it: the log does not know it. */
  const forgetCommand = (id: string) => {
    const old = Date.now() - 20 * 86_400_000;
    const hex = old.toString(16).padStart(12, '0');
    const commandId = `${hex.slice(0, 8)}-${hex.slice(8)}${newId().slice(13)}`;
    return inChange(db, (tx) =>
      tx.query(
        `update tenant.ads_lead_receipts set command_id = $3::uuid, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, commandId],
      ),
    );
  };

  it('ids that are older than the log of the commands are kept when the record was made', async () => {
    const p = somebody();
    const id = await put(p);
    await stoppedAt(id, 'after write');
    const recordId = await madeFor(id);
    await forgetCommand(id);
    await parkReceipt(db, actor, { receiptId: id, reason: 'billing', code: null, now: at(1) });
    expect(await madeFor(id)).toBe(recordId);
    await run(id, { minutes: 2 });
    await expectWhole(p, [id]);
  });

  it.each([leadBound, inquiryBound])(
    'the made record is deleted while the receipt waits longer than the log keeps: it stays deleted (binding %#)',
    async (binding) => {
      const p = somebody();
      const id = await put(p);
      await stoppedAt(id, 'after write');
      const recordId = await madeFor(id);
      await parkReceipt(db, actor, { receiptId: id, reason: 'role', code: null, now: at(1) });
      await forgetCommand(id);
      await remove(recordId, false);
      const ended = { ...DONE, typeId: LEAD, recordId: null };
      expect(await run(id, { minutes: 60, ctx: { binding } })).toEqual(ended);
      expect(await recordsOf(p, inquiryBound)).toEqual([]);
      await expectForgotten(p, id, recordId);
    },
  );

  it('ids that are older than the log are given up when no record was made with them', async () => {
    const [p, q] = [somebody(), somebody()];
    const id = await put(p);
    await stoppedAt(id, 'after fix');
    await forgetCommand(id);
    const ctx = { binding: inquiryBound };
    expect(await run(id, { minutes: 1, ctx })).toMatchObject({ ...DONE, typeId: INQUIRY });
    await expectWhole(p, [id], inquiryBound);
    const other = await put(q);
    await stoppedAt(other, 'after fix');
    await forgetCommand(other);
    await parkReceipt(db, actor, { receiptId: other, reason: 'billing', code: null, now: at(1) });
    expect(await receiptOf(db, other)).toMatchObject({ state: 'waiting', ...NAMES_NONE });
  });
});

// ---------- the role and the binding change ----------

const AFTER: Place[] = ['after claim', 'after find', 'after fix', 'after write'];
const wholeRule: TypeRule = { read: may, create: may, update: may };

describe('the role changes between two steps', () => {
  const role8 = leadAttack('role-8');
  const role9 = leadAttack('role-9');
  const role11 = leadAttack('role-11');
  for (const [name, code, objects] of [
    [role8, 'role_too_wide', writerWith(wholeRule, { 'config.edit.workflows': true })],
    [role9, 'role_cannot_create', writerWith({ ...wholeRule, read: { ...may, when: mine } })],
    [role11, 'role_gone', withoutWriter],
  ] as const) {
    it.each(AFTER)(`${name.id}: ${name.title} (stop %s)`, async (place) => {
      const p = somebody();
      const id = await put(p);
      await stoppedAt(id, place);
      await change([...objects]);
      expect(await run(id, { minutes: 1 })).toEqual({ outcome: 'waiting', reason: 'role', code });
      const row = await receiptOf(db, id);
      expect(row).toMatchObject({ state: 'waiting', wait_reason: 'role', error_code: code });
      expect(row?.fields_box).not.toBeNull();
      expect(await recordsOf(p)).toHaveLength(place === 'after write' ? 1 : 0);
      if (name === role11) {
        // Another fitting role is bound.
        await run(id, { minutes: 2, ctx: { roleId: OTHER_WRITER } });
      } else {
        await publish(base);
        await run(id, { minutes: 2 });
      }
      await expectWhole(p, [id]);
    });

    it.each(AFTER)(`${name.id}, in a run that goes on (%s)`, async (place) => {
      const p = somebody();
      const id = await put(p);
      const outcome = await run(id, { seams: atPlace(place, () => change([...objects])) });
      expect(['done', 'waiting']).toContain(outcome.outcome);
      await publish(base);
      await run(id, { minutes: 1 });
      await expectWhole(p, [id]);
    });
  }

  it('it may no longer create: waits, and the record it made is not made again', async () => {
    const p = somebody();
    const id = await put(p);
    await stoppedAt(id, 'after write');
    await change(writerWith({ read: may }));
    expect(await run(id, { minutes: 1 })).toMatchObject({ outcome: 'waiting', reason: 'role' });
    await publish(base);
    await run(id, { minutes: 2 });
    await expectWhole(p, [id]);
  });
});

describe('the binding changes between two steps', () => {
  const role10 = leadAttack('role-10');
  const ctx = { binding: inquiryBound };
  it.each(AFTER)(`${role10.id}: ${role10.title} (stop %s)`, async (place) => {
    const p = somebody();
    const id = await put(p);
    await stoppedAt(id, place);
    expect(await run(id, { minutes: 1, ctx })).toMatchObject(DONE);
    const made = place === 'after write';
    await expectWhole(p, [id], made ? leadBound : inquiryBound);
    expect(await recordsOf(p, made ? inquiryBound : leadBound)).toEqual([]);
  });

  it.each(AFTER)('a found record of the old type (stop %s)', async (place) => {
    const p = somebody();
    const r1 = await oldRecord(p);
    const id = await put(p);
    await stoppedAt(id, place);
    expect(await run(id, { minutes: 1, ctx })).toMatchObject(DONE);
    if (place === 'after write') {
      expect((await expectWhole(p, [id])).id).toBe(r1.id);
      expect(await recordsOf(p, inquiryBound)).toEqual([]);
    } else {
      await expectWhole(p, [id], inquiryBound);
      expect(await store.get(LEAD, r1.id)).toEqual(r1);
    }
  });

  it('the role cannot read the record of the old type: it is finished with every value', async () => {
    const p = somebody();
    const id = await put(p);
    await stoppedAt(id, 'after write');
    const { [LEAD]: _, ...rules } = writerRules;
    await change([...writeObjects, ownRole(WRITER, 'writer', rules)]);
    expect(await run(id, { minutes: 1, ctx })).toMatchObject({ ...DONE, typeId: LEAD });
    const row = await receiptOf(db, id);
    const box = row?.left_box as Parameters<typeof openLead>[2];
    expect(openLead(db.tenantId, id, box).fields).toHaveLength(5);
    await expectWhole(p, [id]);
    expect(await recordsOf(p, inquiryBound)).toEqual([]);
  });

  it('a late run with the old binding makes no second record', async () => {
    const p = somebody();
    const id = await put(p);
    let other: WriteOutcome | null = null;
    // It has the ids of the old type in its hand when the other run gives them up.
    const seams = atPlace('before write', async () => {
      other = await run(id, { ctx });
    });
    expect(await run(id, { seams })).toEqual({ outcome: 'skipped' });
    expect(other).toMatchObject({ ...DONE, typeId: INQUIRY });
    await expectWhole(p, [id], inquiryBound);
    expect(await recordsOf(p)).toEqual([]);
  });
});

// ---------- several at once ----------

/** A place where a run waits until it is let go. */
function gate() {
  let open: () => void = () => {};
  let arrive: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const wait = async () => {
    arrive();
    await opened;
  };
  return { arrived, open, wait };
}

describe('two workers', () => {
  const role17 = leadAttack('role-17');
  it.each(PLACES.slice(0, -1))(`${role17.id}: ${role17.title} (one waits %s)`, async (place) => {
    const p = somebody();
    const id = await put(p);
    const late = gate();
    const slow = run(id, { seams: atPlace(place, late.wait) });
    await late.arrived;
    const fixed = await madeFor(id);
    expect(await run(id)).toMatchObject(DONE);
    const done = await receiptOf(db, id);
    late.open();
    expect(['skipped', 'done']).toContain((await slow).outcome);
    const record = await expectWhole(p, [id]);
    if (fixed) expect(record.id).toBe(fixed);
    expect(record.version).toBe(1);
    expect(await receiptOf(db, id)).toEqual(done);
  });

  it('eight at the same moment', async () => {
    for (const old of [false, true]) {
      const p = somebody();
      if (old) await oldRecord(p);
      const id = await put(p);
      const outcomes = await Promise.all(Array.from({ length: 8 }, () => run(id)));
      expect(outcomes.map((o) => o.outcome)).toContain('done');
      await expectWhole(p, [id]);
    }
  });

  it('the late one comes when the record was deleted: it does not come back', async () => {
    const p = somebody();
    const id = await put(p);
    const late = gate();
    const slow = run(id, { seams: atPlace('before write', late.wait) });
    await late.arrived;
    await run(id);
    const recordId = await madeFor(id);
    await remove(recordId, true);
    late.open();
    expect(await slow).toEqual({ outcome: 'skipped' });
    expect(await recordsOf(p)).toEqual([]);
    expect(await receiptOf(db, id)).toMatchObject({ state: 'done', left_box: null });
  });

  it('one lets the receipt wait while the other writes: nothing is made twice', async () => {
    for (const place of ['before write', 'before finish'] as Place[]) {
      const p = somebody();
      const id = await put(p);
      const seams = atPlace(place, async () => {
        await parkReceipt(db, actor, { receiptId: id, reason: 'role', code: null, now: at(0) });
      });
      const waits = { outcome: 'waiting', reason: 'role', code: null };
      expect(await run(id, { seams })).toEqual(waits);
      expect(await recordsOf(p)).toHaveLength(place === 'before write' ? 0 : 1);
      await run(id, { minutes: 1 });
      await expectWhole(p, [id]);
    }
  });
});

describe('two receipts of one person', () => {
  it('the second waits for the first, for at most 10 minutes', async () => {
    const p = somebody();
    const [first, second] = [await put(p), await put(p)];
    await stoppedAt(first, 'after claim');
    const again = { outcome: 'again', afterMs: 5_000 };
    expect(await run(second)).toEqual(again);
    expect(await run(second, { minutes: 9.99 })).toEqual(again);
    // Waiting writes nothing.
    expect(await receiptOf(db, second)).toMatchObject({ state: 'new', attempts: 0 });
    expect(await run(second, { minutes: 10 })).toMatchObject(DONE);
    expect(await run(first, { minutes: 11 })).toMatchObject(DONE);
    await expectWhole(p, [first, second]);
  });

  it('the phone number alone makes them one person too', async () => {
    const p = somebody();
    const first = await put(p);
    const second = await put({ ...p, email: `other-${p.email}` });
    await stoppedAt(first, 'after claim');
    expect(await run(second)).toMatchObject({ outcome: 'again' });
    expect(await run(await put(somebody()))).toMatchObject(DONE);
  });

  it.each(['after fix', 'after write'] as Place[])(
    'the first hangs %s, the second is written, the first joins it',
    async (place) => {
      const p = somebody();
      const [first, second] = [await put(p), await put(p)];
      const late = gate();
      const slow = run(first, { seams: atPlace(place, late.wait) });
      await late.arrived;
      expect(await run(second, { minutes: 10 })).toMatchObject(DONE);
      expect(await run(first, { minutes: 20 })).toMatchObject(DONE);
      late.open();
      expect(await slow).toEqual({ outcome: 'skipped' });
      await expectWhole(p, [first, second]);
    },
  );

  it.each(['after claim', 'before write'] as Place[])(
    'the first hangs after fix, the second is written, the first is stopped again %s: it still joins',
    async (place) => {
      const p = somebody();
      const [first, second] = [await put(p), await put(p)];
      await stoppedAt(first, 'after fix');
      expect(await run(second, { minutes: 10 })).toMatchObject(DONE);
      // The pause is over with this claim; the repeat after it knows nothing of it.
      await stoppedAt(first, place, stop, { minutes: 11 });
      expect(await run(first, { minutes: 12 })).toMatchObject(DONE);
      await expectWhole(p, [first, second]);
    },
  );

  it('the first waited with its ids fixed, the second came before it', async () => {
    const p = somebody();
    const [first, second] = [await put(p), await put(p)];
    await stoppedAt(first, 'after fix');
    await change(withoutWriter);
    expect(await run(first, { minutes: 1 })).toMatchObject({ outcome: 'waiting' });
    await publish(base);
    expect(await run(second, { minutes: 2 })).toMatchObject(DONE);
    expect(await run(first, { minutes: 3 })).toMatchObject(DONE);
    await expectWhole(p, [first, second]);
  });

  const role15 = leadAttack('role-15');
  it(`${role15.id}: ${role15.title}`, async () => {
    const p = somebody();
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push(await put(p));
    const queue = [...ids];
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        const { outcome } = await run(id);
        if (outcome === 'again') queue.push(id);
        else expect(outcome).toBe('done');
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    const record = await expectWhole(p, ids);
    expect(record.values[LEAD_MESSAGE]).toBe(p.message);
    const origins = await rowsOf(db, { typeId: LEAD, recordId: record.id });
    expect(origins.filter((o) => o.isFirst)).toHaveLength(1);
  }, 60_000);

  it('20 receipts, each with a worker of its own', async () => {
    const p = somebody();
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push(await put(p));
    await Promise.all(
      ids.map(async (id) => {
        while ((await run(id)).outcome === 'again');
      }),
    );
    await expectWhole(p, ids);
  }, 60_000);
});
