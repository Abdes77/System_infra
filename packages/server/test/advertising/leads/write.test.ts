// One receipt to one record (TADIS12a, Q41.1627, Q41.1628), as which role and into which record, on
// the CRM template with a real database. Stops, late runs and changes in between are in
// `write-stops.test.ts`.
import { randomBytes } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import { ForbiddenError, registerPreCommitCheck, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  ConflictError,
  type RecordRow,
  type RecordStore,
  resetGuardLimits,
  setGuardLimits,
  type Values,
} from '@erp/records';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type LeadField, openLead, sealLead } from '../../../src/advertising/leads/receipts.ts';
import {
  type LeadContext,
  LeadWriteError,
  parkReceipt,
  writeReceipt,
} from '../../../src/advertising/leads/write.ts';
import { principalOf } from '../../../src/workflows/principal.ts';
import {
  countsOf,
  insertRows,
  receipt,
  receiptOf,
  rowsOf,
  writesOf,
} from '../../origins/support.ts';
import { leadAttack } from './attacks/cases.ts';
import {
  ADMIN,
  actor,
  asMigrator,
  crm,
  LEAD,
  LEAD_EMAIL,
  LEAD_MESSAGE,
  LEAD_NAME,
  LEAD_PHONE,
  type LeadTenant,
  leadBound,
  leadTenant,
  ownField,
  ownRole,
  publishObjects,
  SALES,
  unique,
  WRITER,
  writeObjects,
  writerRules,
} from './support.ts';

const KEYS = `t1:${randomBytes(32).toString('base64')}`;
const NOW = '2026-03-12T10:00:00.000Z';
const base: ConfigObject[] = [...writeObjects, ownRole(WRITER, 'writer', writerRules)];

let t1: LeadTenant;
let t2: LeadTenant;
let db: TenantDb;
let store: RecordStore;
let undo: (() => void)[] = [];

const adminStore = async (on: TenantDb): Promise<RecordStore> =>
  (await principalOf(on, { kind: 'role', userId: null, roleId: ADMIN }, 'leads-test')).store;

beforeAll(async () => {
  t1 = await leadTenant('leadwrite', { objects: base });
  t2 = await leadTenant('leadother');
  db = t1.db;
  store = await adminStore(db);
}, 120_000);
beforeEach(() => {
  vi.stubEnv('TENANT_SECRETS_KEYS', KEYS);
});
afterEach(() => {
  for (const f of undo) f();
  undo = [];
  resetGuardLimits();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const context = (over: Partial<LeadContext> = {}): LeadContext => ({
  binding: leadBound,
  roleId: WRITER,
  country: 'SE',
  unnamed: 'Unnamed lead',
  timeZone: 'Europe/Stockholm',
  ...over,
});
const field = (name: string, value: string): LeadField => ({ name, value });
const address = () => `${unique('p')}@example.com`;
let numbers = 0;
/** A valid Swedish mobile number nobody else of this file has. */
const number = () => `+4670123${String(1000 + numbers++)}`;

/** A receipt in state `new` with these answers. */
async function put(fields: LeadField[], over: Record<string, unknown> = {}, on = db) {
  const row = receipt(over);
  row.fields_box = sealLead(on.tenantId, row.id as string, fields);
  expect(await insertRows(on, 'ads_lead_receipts', [row])).toBe(1);
  return row.id as string;
}
const run = (id: string, over: Partial<LeadContext> = {}) =>
  writeReceipt(db, id, context(over), NOW);
/** Writes these answers; answers the finished receipt, its record and what was left. */
async function written(fields: LeadField[], over: Partial<LeadContext> = {}, columns = {}) {
  const id = await put(fields, columns);
  const outcome = await run(id, over);
  const row = await receiptOf(db, id);
  expect(outcome).toEqual({ outcome: 'done', typeId: LEAD, recordId: row?.record_id });
  expect(row).toMatchObject({ state: 'done', fields_box: null, person_keys: null, click_id: null });
  const recordId = row?.record_id as string;
  const record = (await store.get(LEAD, recordId)) as RecordRow;
  return { id, row, recordId, record, left: await leftOf(id) };
}
async function leftOf(id: string): Promise<LeadField[]> {
  const row = await receiptOf(db, id);
  if (!row?.left_box) return [];
  return openLead(db.tenantId, id, row.left_box as Parameters<typeof openLead>[2]).fields;
}
const old = async (values: Values): Promise<RecordRow> => store.create(LEAD, { values });
const holding = async (fieldId: string, value: string) => {
  const root = { op: 'eq' as const, left: { field: fieldId }, right: { value } };
  return (await store.list({ typeId: LEAD, filter: { v: 1, root } })).rows;
};
/** Makes the next writes of this tenant with this action fail, one after the other. */
function refuse(action: string, errors: (() => Error)[]) {
  undo.push(
    registerPreCommitCheck(async (change, tx) => {
      if (tx.tenantId !== db.tenantId || change.action !== action) return;
      const next = errors.shift();
      if (next) throw next();
    }),
  );
}

describe('a new record', () => {
  it('holds the lead, its origin and one lead counted on the day of the zone', async () => {
    const [email, phone] = [address(), number()];
    const { id, row, record, recordId, left } = await written(
      [
        field('full_name', 'Anna Berg'),
        field('email', ` ${email.toUpperCase()} `),
        field('phone_number', phone.replace('+46', '0')),
        field('message', 'Call me'),
        field('How big is your house?', '120 m2'),
      ],
      {},
      {
        platform: 'google',
        platform_at: '2026-01-05T23:30:00.000Z',
        external_ids: { campaignId: '71', adGroupId: null, adId: '73' },
        external_lead_id: 'lead-7',
        click_id: 'click-7',
      },
    );
    expect(record.values).toEqual({
      [LEAD_NAME]: 'Anna Berg',
      [LEAD_EMAIL]: email,
      [LEAD_PHONE]: phone,
      [LEAD_MESSAGE]: 'Call me',
    });
    expect(record.createdBy).toBeNull();
    expect(left).toEqual([field('How big is your house?', '120 m2')]);
    expect(row).toMatchObject({ matched: false, attempts: 1, type_id: LEAD, error_code: null });
    expect(row).toMatchObject({ done_at: new Date(NOW), updated_at: new Date(NOW) });
    expect(await rowsOf(db, { typeId: LEAD, recordId })).toMatchObject([
      {
        source: 'ad_form',
        isFirst: true,
        at: '2026-01-05T23:30:00.000Z',
        landedAt: null,
        platform: 'google',
        accountId: null,
        campaignId: null,
        adGroupId: null,
        adId: null,
        externalIds: { campaignId: '71', adId: '73' },
        platformLeadId: 'lead-7',
        clickIds: { gclid: 'click-7' },
        country: null,
        consent: 'unknown',
      },
    ]);
    expect((await countsOf(db)).filter((c) => c.day === '2026-01-06')).toEqual([
      { day: '2026-01-06', platform: 'google', keys: ['', '', '', ''], leads: 1 },
    ]);
    // Again: nothing is written.
    const before = await writesOf(db);
    expect(await run(id)).toEqual({ outcome: 'skipped' });
    expect(await writesOf(db)).toBe(before);
  });

  it('is named after the address, the number or the given text when nobody gave a name', async () => {
    const [email, phone] = [address(), number()];
    expect((await written([field('email', email)])).record.values[LEAD_NAME]).toBe(email);
    expect((await written([field('phone', phone)])).record.values[LEAD_NAME]).toBe(phone);
    const { record, left } = await written([field('Colour?', 'red')]);
    expect(record.values).toEqual({ [LEAD_NAME]: 'Unnamed lead' });
    expect(left).toEqual([field('Colour?', 'red')]);
  });

  it('is made when the search is refused as too slow or not indexed', async () => {
    const email = address();
    await old({ [LEAD_NAME]: 'Old', [LEAD_EMAIL]: email });
    await asMigrator(
      db.tenantId,
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, 90000, now())
       on conflict (tenant_id, type_id) do update set live_count = excluded.live_count`,
      [db.tenantId, LEAD],
    );
    setGuardLimits({ slowFrom: 1, refuseFrom: 2 });
    const { row } = await written([field('email', email)]);
    expect(row?.matched).toBe(false);
    resetGuardLimits();
    await asMigrator(db.tenantId, 'delete from tenant.record_counts where tenant_id = $1::uuid', [
      db.tenantId,
    ]);
    expect(await holding(LEAD_EMAIL, email)).toHaveLength(2);
  });

  it('is written also when an answer holds half a character', async () => {
    const { record, left } = await written([
      field('full_name', 'Anna \ud83d'),
      field('message', 'Call \ude00 me'),
      field('Colour?', 'red\ud83d'),
    ]);
    expect(record.values).toEqual({ [LEAD_NAME]: 'Anna \ufffd', [LEAD_MESSAGE]: 'Call \ufffd me' });
    expect(left).toEqual([field('Colour?', 'red\ufffd')]);
  });

  it('says still that an answer was cut, also when the record holds all that is left', async () => {
    const boxOf = (id: string, box: unknown) =>
      openLead(db.tenantId, id, box as Parameters<typeof openLead>[2]);
    const long = field('message', 'm'.repeat(2_001));
    const alone = await written([field('email', address()), long]);
    expect(alone.record.values[LEAD_MESSAGE]).toBe('m'.repeat(2_000));
    expect(boxOf(alone.id, alone.row?.left_box)).toEqual({ fields: [], cut: true });
    const colour = field('Colour?', 'red');
    const beside = await written([field('email', address()), long, colour]);
    expect(boxOf(beside.id, beside.row?.left_box)).toEqual({ fields: [colour], cut: true });
    // A lead that was not cut has no box, or one that says so.
    expect((await written([field('email', address())])).row?.left_box).toBeNull();
    const whole = await written([field('email', address()), colour]);
    expect(boxOf(whole.id, whole.row?.left_box)).toEqual({ fields: [colour], cut: false });
  });

  it('counts on the UTC day when the zone cannot be read', async () => {
    const at = { platform_at: '2026-01-15T23:30:00.000Z' };
    await written([field('email', address())], { timeZone: 'Mars/North' }, at);
    expect((await countsOf(db)).filter((c) => c.day === '2026-01-15')).toHaveLength(1);
  });
});

describe('a record that was there', () => {
  it('is found by the address in any case; only its empty fields are filled', async () => {
    const [email, phone] = [address(), number()];
    const before = await old({ [LEAD_NAME]: 'Anna B.', [LEAD_EMAIL]: email });
    const lead = [
      field('name', 'Anna Berg'),
      field('email', email.toUpperCase()),
      field('phone', phone),
    ];
    const { row, recordId, record, left } = await written(lead);
    expect(recordId).toBe(before.id);
    expect(row?.matched).toBe(true);
    expect(record.values).toEqual({ ...before.values, [LEAD_PHONE]: phone });
    expect(left).toEqual([field('name', 'Anna Berg')]);
    // The same person again brings nothing new: the record is not written, the origin is.
    const again = await written(lead);
    expect(again.record.version).toBe(record.version);
    const origins = await rowsOf(db, { typeId: LEAD, recordId });
    expect(origins.map((o) => o.isFirst)).toEqual([true, false]);
  });

  it('is found by the phone of a lead without an address, never of a lead with another one', async () => {
    const phone = number();
    const before = await old({ [LEAD_NAME]: 'Home', [LEAD_PHONE]: phone });
    const alone = await written([field('phone', phone)]);
    expect(alone.recordId).toBe(before.id);
    const email = address();
    const other = await written([field('phone', phone), field('email', email)]);
    expect(other.recordId).not.toBe(before.id);
    expect((await store.get(LEAD, before.id))?.version).toBe(before.version);
  });

  it('keeps the first and the last name together in the box as they were asked', async () => {
    const email = address();
    await old({ [LEAD_NAME]: 'Company', [LEAD_EMAIL]: email });
    const names = [field('first_name', 'Anna'), field('last_name', 'Berg')];
    expect((await written([...names, field('email', email)])).left).toEqual(names);
  });
});

describe('what the store refuses', () => {
  const invalid =
    (path: string, code = 'invalid_format') =>
    () =>
      new ValidationError([{ path, code }]);

  it('a refused field goes to the box, the record is made without it', async () => {
    const [email, phone] = [address(), number()];
    refuse('record.create', [invalid(LEAD_PHONE)]);
    const { record, left } = await written([field('email', email), field('phone', phone)]);
    expect(record.values).toEqual({ [LEAD_NAME]: email, [LEAD_EMAIL]: email });
    expect(left).toEqual([field('phone', phone)]);
  });

  it('a name no field can hold is kept, and the address is the name', async () => {
    const email = address();
    for (const name of [`Anna\nBerg`, 'x'.repeat(501)]) {
      const { record, left } = await written([field('name', name), field('email', email)]);
      expect(record.values[LEAD_NAME]).toBe(email);
      expect(left).toEqual([field('name', name)]);
    }
  });

  it('a second refusal waits and drops nothing', async () => {
    const [email, phone] = [address(), number()];
    const id = await put([field('email', email), field('phone', phone)]);
    refuse('record.create', [invalid(LEAD_PHONE), invalid(LEAD_EMAIL, 'not_unique')]);
    const waits = { outcome: 'waiting', reason: 'required', code: 'not_unique' };
    expect(await run(id)).toEqual(waits);
    const row = await receiptOf(db, id);
    expect(row).toMatchObject({ state: 'waiting', wait_reason: 'required', person_keys: null });
    expect(row?.fields_box).not.toBeNull();
    expect(await holding(LEAD_EMAIL, email)).toHaveLength(0);
    expect(await run(id)).toMatchObject({ outcome: 'done' });
    expect(await holding(LEAD_EMAIL, email)).toHaveLength(1);
  });

  it('a found record takes what is not refused, and nothing when all is', async () => {
    const [email, phone] = [address(), number()];
    const before = await old({ [LEAD_NAME]: 'Anna', [LEAD_EMAIL]: email });
    const lead = [field('email', email), field('phone', phone), field('message', 'Hello')];
    refuse('record.update', [invalid(LEAD_PHONE), invalid('', 'rule_failed')]);
    const none = await written(lead);
    expect(none.record.version).toBe(before.version);
    expect(none.left).toEqual([field('phone', phone), field('message', 'Hello')]);
    refuse('record.update', [invalid(LEAD_PHONE)]);
    const some = await written(lead);
    expect(some.record.values[LEAD_MESSAGE]).toBe('Hello');
    expect(some.left).toEqual([field('phone', phone)]);
  });

  it('a record that changes all the time is tried 3 times, then again later', async () => {
    const email = address();
    const before = await old({ [LEAD_NAME]: 'Anna', [LEAD_EMAIL]: email });
    const id = await put([field('email', email), field('message', 'Hello')]);
    const conflict = () => new ConflictError(before);
    const left = [conflict, conflict, conflict, conflict];
    refuse('record.update', left);
    expect(await run(id)).toEqual({ outcome: 'again', afterMs: 5_000 });
    expect(left).toHaveLength(1);
    expect(await run(id)).toMatchObject({ outcome: 'done', recordId: before.id });
    expect((await store.get(LEAD, before.id))?.values[LEAD_MESSAGE]).toBe('Hello');
  });
});

describe('other configurations', () => {
  const configured = async (objects: ConfigObject[], work: () => Promise<void>) => {
    await publishObjects(t1, [...base, ...objects]);
    store = await adminStore(db);
    try {
      await work();
    } finally {
      await publishObjects(t1, base);
      store = await adminStore(db);
    }
  };

  it('a required field the lead does not have: waits, and is written once it is there', async () => {
    const required = ownField(newId(), 'budget', { typeId: LEAD, type: 'text', required: true });
    const email = address();
    const id = await put([field('email', email)]);
    await configured([required], async () => {
      const waits = { outcome: 'waiting', reason: 'required', code: 'required' };
      expect(await run(id)).toEqual(waits);
      expect(await holding(LEAD_EMAIL, email)).toHaveLength(0);
    });
    expect(await run(id)).toMatchObject({ outcome: 'done' });
    expect(await holding(LEAD_EMAIL, email)).toHaveLength(1);
  });

  it('a value the store drops without a word (a numbered name, a computed field) is in the box', async () => {
    const template = crm.doc.objects.find((o) => o.id === LEAD_NAME);
    if (template?.kind !== 'field' || template.removed) throw new Error('no field name');
    const numbered: ConfigObject = {
      ...template,
      rev: template.rev + 1,
      base: { layer: crm.id, rev: template.rev },
      body: { ...template.body, autoNumber: { prefix: 'L-', digits: 4 } },
    };
    const computed = ownField(newId(), 'twice', {
      typeId: LEAD,
      type: 'text',
      computed: { formula: 'name' },
    });
    await configured([numbered, computed], async () => {
      const lead = [field('name', 'Anna Berg'), field('email', address()), field('city', 'Lund')];
      const fields = { ...leadBound.fields, city: computed.id };
      const { record, left } = await written(lead, { binding: { ...leadBound, fields } });
      expect(record.values[LEAD_NAME]).toBe('L-0001');
      expect(left).toEqual([lead[0], lead[2]]);
    });
  });

  it('the source of a new record is the option of the bound field, an old one keeps its own', async () => {
    const options = [{ id: 'advertising', label: { en: 'Advertising' } }];
    const source = ownField(newId(), 'source', {
      typeId: LEAD,
      type: 'choice',
      options,
    } as Parameters<typeof ownField>[2]);
    await configured([source], async () => {
      const binding = { ...leadBound, fields: { ...leadBound.fields, source: source.id } };
      const { record, left } = await written([field('email', address())], { binding });
      expect(record.values[source.id]).toBe('advertising');
      expect(left).toEqual([]);
      const email = address();
      const before = await old({ [LEAD_NAME]: 'Old', [LEAD_EMAIL]: email });
      const found = await written([field('email', email)], { binding });
      expect(found.record).toMatchObject({ id: before.id, values: before.values });
    });
    // The optional field is gone from the configuration: unbound, and no lead is held up by it.
    const binding = { ...leadBound, fields: { ...leadBound.fields, source: source.id } };
    await written([field('email', address())], { binding });
  });

  it('a type or a required field that is gone: waits as unbound', async () => {
    const id = await put([field('email', address())]);
    const waits = { outcome: 'waiting', reason: 'unbound', code: 'leads_binding_stale' };
    expect(await run(id, { binding: { ...leadBound, typeId: newId() } })).toEqual(waits);
    const fields = { ...leadBound.fields, email: newId() };
    expect(await run(id, { binding: { ...leadBound, fields } })).toEqual(waits);
    expect(await run(id)).toMatchObject({ outcome: 'done' });
  });
});

describe('parkReceipt', () => {
  it('lets an open receipt wait and keeps its answers; the same again writes nothing', async () => {
    const id = await put([field('email', address())]);
    const input = { receiptId: id, reason: 'billing', code: 'shut', now: NOW } as const;
    expect(await parkReceipt(db, actor, input)).toBe(true);
    const row = await receiptOf(db, id);
    expect(row).toMatchObject({ state: 'waiting', wait_reason: 'billing', error_code: 'shut' });
    expect(row).toMatchObject({ updated_at: new Date(NOW), attempts: 0 });
    expect(row?.fields_box).not.toBeNull();
    const before = await writesOf(db);
    const later = { ...input, now: '2026-03-13T10:00:00.000Z' };
    expect(await parkReceipt(db, actor, later)).toBe(true);
    expect(await receiptOf(db, id)).toEqual(row);
    expect(await writesOf(db)).toBe(before);
    await run(id);
    const done = await receiptOf(db, id);
    expect(await parkReceipt(db, actor, input)).toBe(false);
    expect(await parkReceipt(t2.db, actor, input)).toBe(false);
    expect(await receiptOf(db, id)).toEqual(done);
  });

  it('stores no code that is a text', async () => {
    const id = await put([field('email', address())]);
    const input = { receiptId: id, reason: 'required', code: 'Anna Berg', now: NOW } as const;
    expect(await parkReceipt(db, actor, input)).toBe(true);
    expect(await receiptOf(db, id)).toMatchObject({ error_code: null });
  });
});

describe('an error that leaves the function', () => {
  it('names the step, a class and a code, never a value', async () => {
    const id = await put([field('email', 'marker-41@example.com')]);
    const database = () =>
      Object.assign(new Error('row (marker-41@example.com)'), { code: '23514' });
    refuse('record.create', [database]);
    const error = await run(id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LeadWriteError);
    expect(String(error)).toBe('LeadWriteError: the lead could not be written: write Error 23514');
    expect((error as Error).stack).not.toContain('marker-41');
    expect(await receiptOf(db, id)).toMatchObject({ state: 'writing' });
    expect(await run(id)).toMatchObject({ outcome: 'done' });
  });

  it('without a sealing key nothing is written', async () => {
    const id = await put([field('email', address())]);
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    await expect(run(id)).rejects.toMatchObject({ code: 'secrets_unavailable' });
    expect(await receiptOf(db, id)).toMatchObject({ state: 'new', attempts: 0 });
  });
});

describe('attack cases', () => {
  const role14 = leadAttack('role-14');
  it(`${role14.id}: ${role14.title}`, async () => {
    const phone = number();
    const two = [
      await old({ [LEAD_NAME]: 'R1', [LEAD_PHONE]: phone }),
      await old({ [LEAD_NAME]: 'R2', [LEAD_PHONE]: phone }),
    ];
    const { recordId, row } = await written([field('phone', phone)]);
    expect(row?.matched).toBe(false);
    expect(await holding(LEAD_PHONE, phone)).toHaveLength(3);
    for (const r of two) {
      expect(r.id).not.toBe(recordId);
      expect(await store.get(LEAD, r.id)).toEqual(r);
    }
  });

  const role16 = leadAttack('role-16');
  it(`${role16.id}: ${role16.title}`, async () => {
    for (const roleId of [WRITER, SALES]) {
      const [email, had, other] = [address(), number(), number()];
      const r1 = await old({ [LEAD_NAME]: 'Anna', [LEAD_EMAIL]: email, [LEAD_PHONE]: had });
      const lead = [
        field('name', 'Another'),
        field('email', email),
        field('phone', other),
        field('message', 'Hello'),
      ];
      const { recordId, record, left } = await written(lead, { roleId });
      expect(recordId).toBe(r1.id);
      expect(record.values).toMatchObject(r1.values);
      expect(left).toEqual(expect.arrayContaining([lead[0], lead[2]]));
      expect(await rowsOf(db, { typeId: LEAD, recordId })).toHaveLength(1);
      expect(await holding(LEAD_EMAIL, email)).toHaveLength(1);
      // The role that may not change it leaves the record as it was, and every value in the box.
      if (roleId === SALES) expect([record, left]).toEqual([r1, lead]);
      else expect(record.values[LEAD_MESSAGE]).toBe('Hello');
    }
  });

  const foreign2 = leadAttack('foreign-ids-2');
  it(`${foreign2.id}: ${foreign2.title}`, async () => {
    const q2 = await put([field('email', address())], {}, t2.db);
    const row = await receiptOf(t2.db, q2);
    const before = [await writesOf(db), await writesOf(t2.db)];
    for (const id of [q2, newId(), "x' or 1=1"]) {
      expect(await run(id)).toEqual({ outcome: 'skipped' });
    }
    expect([await writesOf(db), await writesOf(t2.db)]).toEqual(before);
    expect(await receiptOf(t2.db, q2)).toEqual(row);
    expect(row).toMatchObject({ state: 'new', attempts: 0 });
  });

  const foreign17 = leadAttack('foreign-ids-17');
  it(`${foreign17.id}: ${foreign17.title}`, async () => {
    const r1 = await old({ [LEAD_NAME]: 'R1' });
    const r5 = await old({ [LEAD_NAME]: 'R5' });
    const others = [
      field('record_id', r1.id),
      field('id', r5.id),
      field('type_id', newId()),
      field('role_id', ADMIN),
      field('tenant_id', t2.tenantId),
      field('assignee', newId()),
    ];
    const email = address();
    const before = await writesOf(t2.db);
    const { recordId, record, left } = await written([...others, field('email', email)]);
    expect([r1.id, r5.id]).not.toContain(recordId);
    expect(record.values).toEqual({ [LEAD_NAME]: email, [LEAD_EMAIL]: email });
    expect(left).toEqual(others);
    expect([await store.get(LEAD, r1.id), await store.get(LEAD, r5.id)]).toEqual([r1, r5]);
    expect(await writesOf(t2.db)).toBe(before);
  });

  const leaks2 = leadAttack('leaks-2');
  it(`${leaks2.id}: ${leaks2.title}`, async () => {
    const person = ['Anna Zzyzx', 'zzyzx@example.com', '+46701234567', 'Marker-Leak-41'];
    const [name = '', email = '', phone = '', message = ''] = person;
    const answers = [
      field('name', name),
      field('email', email),
      field('phone', phone),
      field('message', message),
    ];
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const seen: unknown[] = [];
    const untilDone = async (id: string) => {
      for (let i = 0; i < 5; i++) {
        const outcome = await run(id).catch((e: Error) => ({ outcome: String(e), stack: e.stack }));
        seen.push(outcome);
        if (outcome.outcome === 'done') return;
      }
      throw new Error('never done');
    };
    refuse('record.create', [
      () => new ForbiddenError(),
      () => Object.assign(new Error(person.join()), { detail: person.join() }),
      () => new ValidationError([{ path: LEAD_PHONE, code: 'invalid_format', message: phone }]),
    ]);
    const first = await put(answers, { click_id: 'click-41' });
    await untilDone(first);
    const second = await put(answers);
    const [row] = await holding(LEAD_EMAIL, email);
    refuse('record.update', [() => new ConflictError(row as RecordRow, phone)]);
    await untilDone(second);
    expect(seen.map((s) => (s as { outcome: string }).outcome)).toEqual([
      'waiting',
      'LeadWriteError: the lead could not be written: write Error',
      'done',
      'done',
    ]);
    expect((await store.get(LEAD, row?.id as string))?.values[LEAD_PHONE]).toBe(phone);

    const said: unknown[] = [seen, logs.map((l) => l.mock.calls)];
    for (const table of ['audit_log', 'audit_log_v2']) {
      const rows = `select t::text as row from tenant.${table} t where action like 'advertising.%'`;
      said.push(await asMigrator(db.tenantId, rows));
    }
    const events: { topic: string; payload: Record<string, unknown> }[] = [];
    for (const table of ['outbox', 'outbox_v2']) {
      const rows = `select topic, payload from tenant.${table} where topic like 'advertising.%'`;
      events.push(...(await asMigrator<(typeof events)[number]>(db.tenantId, rows)));
    }
    const text = JSON.stringify([said, events]);
    expect(text).toContain(first);
    for (const value of [...person, 'click-41']) expect(text).not.toContain(value);
    const finished = events.filter(
      (e) =>
        e.topic === 'advertising.lead.received' &&
        [first, second].includes(e.payload.receiptId as string),
    );
    expect(finished).toHaveLength(2);
    for (const { payload } of finished) {
      expect(Object.keys(payload).sort()).toEqual([
        'accountId',
        'platform',
        'receiptId',
        'recordId',
        'typeId',
      ]);
    }
    for (const id of [first, second]) {
      const empty = { fields_box: null, person_keys: null, click_id: null };
      expect(await receiptOf(db, id)).toMatchObject(empty);
    }
  });
});
