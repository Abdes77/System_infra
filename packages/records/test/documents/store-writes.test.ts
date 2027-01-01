// Writes through the record store on the document, line and system-row tables (step T15DS06;
// docs/design/part-15.md D4, D5; records.md §6.8 to §6.10): a sent system value is dropped, a
// system row is refused, a document that is not a draft and its lines stay as they are, a refusal
// of the database is a clean one, and a document is locked before its lines. Each case has a tenant
// of its own. `commitChange` is wrapped, so a case sees the statements of the store's stages, can
// hold a write open once it is applied, and can plant an error of the database.
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { commitChange, ForbiddenError, getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  documentWrite,
  lockPeriod,
  must,
  newEntity,
  OK,
  postOutcome,
} from '../../../db/test/documents/support.ts';
import {
  type AccessPolicy,
  ConflictError,
  createRecordStore,
  databaseRefusal,
  type Expr,
  type FieldDef,
  type LockedRows,
  lockWithParents,
  NotFoundError,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '../../src/index.ts';
import { isSystemField } from '../../src/model/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';
import { fieldOf, invoiceSchema, typeByKey } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const spy = vi.hoisted(() => ({
  /** The statements of the stages of the store's writes (`record.*`). */
  texts: [] as string[],
  /** An error the next statement that starts with `text` answers. */
  plant: null as { text: string; error: unknown } | null,
  /** Called once, when the next write of the store is applied and not yet committed. */
  applied: null as ((tx: { query: TenantWriteTx['query'] }) => Promise<void>) | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const watched = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: (async (text: string, params?: unknown[]) => {
      spy.texts.push(text);
      if (spy.plant && text.startsWith(spy.plant.text)) {
        const { error } = spy.plant;
        spy.plant = null;
        throw error;
      }
      return tx.query(text, params as never);
    }) as TenantWriteTx['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) => {
      if (!/^record\.(create|update|delete)$/.test(change.action)) {
        return real.commitChange(db, change);
      }
      return real.commitChange(db, {
        ...change,
        authorize: (tx: TenantWriteTx) => change.authorize(watched(tx)),
        validate: (tx: TenantWriteTx) => change.validate(watched(tx)),
        apply: async (tx: TenantWriteTx) => {
          const result = await change.apply(watched(tx));
          const applied = spy.applied;
          spy.applied = null;
          await applied?.(tx);
          return result;
        },
      });
    },
  };
});

const tenants: TestTenant[] = [];
afterEach(async () => {
  spy.texts = [];
  spy.plant = null;
  spy.applied = null;
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const actor = { userId: newId(), staffId: null, requestId: 'test.store-writes' };
const DAY = '2026-03-15';
type Sent = Record<string, unknown>;

/** Values by field key as values by field id. */
const byId = (type: RecordTypeDef, values: Sent) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(type, k).id, v])) as never;
/** Values by field id as values by field key. */
const byKey = (type: RecordTypeDef, values: Sent) =>
  Object.fromEntries(type.fields.filter((f) => f.id in values).map((f) => [f.key, values[f.id]]));

const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
  hidden: [],
  readonly: [],
  ...over,
});
/** A person's policy: everything, but `types` as given. */
const person = (types: Record<string, Partial<TypePolicy>> = {}): AccessPolicy => ({
  types: Object.fromEntries(Object.entries(types).map(([id, over]) => [id, rule(over)])),
  all: rule(),
});
const when = (field: string, value: string) => ({
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field }, right: { value } } } as Expr,
});

/** A new tenant with a legal entity and the invoice types, `change` applied to their schema. */
async function world(change: (schema: SchemaView) => void = () => {}) {
  const tenant = await createTestTenant();
  tenants.push(tenant);
  const db = getTenantDb(tenant.tenantId);
  const schema = invoiceSchema();
  change(schema);
  const [invoice, line, tax] = ['invoice', 'invoice_line', 'invoice_tax'].map((k) =>
    typeByKey(schema, k),
  ) as [RecordTypeDef, RecordTypeDef, RecordTypeDef];
  /** As the owner of the tables: a second connection, committed. */
  const owner = <T>(fn: Parameters<typeof inTenant<T>>[3]) =>
    inTenant('admin', tenant.target, tenant.tenantId, fn, true);
  const as = (policy: AccessPolicy = systemPolicy(), with_: SchemaView = schema) =>
    createRecordStore({ db, schema: with_, policy, actor });
  const entity = await owner((c) => newEntity(c, tenant.tenantId));
  const store = as();
  // The first write of a tenant adds its row in `hosting.tenants`, on which every other write waits
  // until it is committed.
  await store.create(typeByKey(schema, 'company').id, { values: {} });
  const draft = (values: Sent = {}) =>
    store.create(invoice.id, {
      values: byId(invoice, { legal_entity: entity, issue_date: DAY, ...values }),
    });
  const lineOf = (invoiceId: string, values: Sent = {}): never =>
    byId(line, {
      invoice: invoiceId,
      description: 'Work',
      quantity: 1,
      unit_price: { amount: 100, currency: 'EUR' },
      ...values,
    });
  const addLine = (invoiceId: string, values: Sent = {}) =>
    store.create(line.id, { values: lineOf(invoiceId, values) });
  const post = async (id: string) => expect(await owner((c) => postOutcome(c, id))).toBe(OK);
  /** What the database holds of a record: the row, its history, its audit rows and its links. */
  const everything = (type: RecordTypeDef, id: string) =>
    owner(async (c) => ({
      row: await c.query(`select to_jsonb(r) as row from tenant.${type.table} r where id = $1`, [
        id,
      ]),
      history: await c.query(
        `select version, action, changes from tenant.record_versions where record_id = $1
          order by version`,
        [id],
      ),
      audit: await c.query(
        `select count(*)::int as n from (
           select object_id from tenant.audit_log union all
           select object_id from tenant.audit_log_v2) a where object_id = $1::text`,
        [id],
      ),
      links: await c.query(
        'select field_id, to_record_id from tenant.record_links where from_record_id = $1 order by 1',
        [id],
      ),
    }));
  return {
    tenant,
    db,
    schema,
    invoice,
    line,
    tax,
    owner,
    as,
    entity,
    store,
    draft,
    lineOf,
    addLine,
    post,
    everything,
  };
}
type World = Awaited<ReturnType<typeof world>>;

/** The error a promise rejects with. */
async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}
/** The issues of the `ValidationError` a promise rejects with. */
async function issuesOf(p: Promise<unknown>) {
  const e = await errorOf(p);
  if (!(e instanceof ValidationError)) throw e;
  return e.issues;
}
const refused = (path: string, code: string) => [{ path, code }];

/** A transaction of the system on a connection of its own, held open between two steps. */
async function hold(
  w: World,
  first: (tx: TenantWriteTx) => Promise<unknown>,
  second: (tx: TenantWriteTx) => Promise<unknown> = async () => {},
) {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let ready: (pid: number) => void = () => {};
  const started = new Promise<number>((r) => {
    ready = r;
  });
  const done = commitChange(w.db, {
    actor,
    action: 'test.hold',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await first(tx);
      const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      ready(Number(me?.pid));
      await gate;
      await second(tx);
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.hold', payload: {} }],
  });
  const pid = await Promise.race([started, done.then(() => Promise.reject(new Error('ended')))]);
  return {
    pid,
    /** Lets the holder go on, and answers when it is committed. */
    commit: () => {
      release();
      return done;
    },
  };
}

/** Waits until a backend of the app's role waits for a lock that backend `pid` holds. */
async function untilBlockedBy(w: World, pid: number): Promise<void> {
  const until = Date.now() + 4_000;
  while (Date.now() < until) {
    // As the role of the writes: `pg_stat_activity` shows a role its own backends only.
    const [row] = await inTenant('client', w.tenant.target, null, (c) =>
      c.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where wait_event_type = 'Lock' and $1::int = any(pg_blocking_pids(pid))`,
        [pid],
      ),
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('nothing ever waited for the holder');
}

/** A value of the right form for every system field of a type, by field id. */
const systemValues = (type: RecordTypeDef): Sent => {
  const samples: Partial<Record<FieldDef['type'], unknown>> = {
    text: 'SENT',
    longText: 'SENT',
    number: 7,
    money: { amount: 700, currency: 'SEK' },
    dateTime: '2026-01-01T00:00:00.000Z',
    user: newId(),
    reference: newId(),
  };
  return Object.fromEntries(
    type.fields
      .filter((f) => isSystemField(type, f))
      .map((f) => [f.id, f.type === 'choice' ? f.options?.at(-1)?.id : samples[f.type]]),
  );
};
const setting = (tx: TenantWriteTx) => documentWrite(tx, true);
const lockInvoice = (id: string) => (tx: TenantWriteTx) =>
  tx.query('select 1 from tenant.rt_invoice where id = $1::uuid for update', [id]);
/** The rest of a posting: its line, then the invoice. */
const postWith = (invoiceId: string, lineId: string) => async (tx: TenantWriteTx) => {
  await setting(tx);
  await tx.query(
    `update tenant.rt_invoice_line set net_amount = 100, net_amount_currency = 'EUR'
      where id = $1::uuid`,
    [lineId],
  );
  await tx.query(
    `update tenant.rt_invoice set status = 'posted', number = 'F-1', posted_at = now()
      where id = $1::uuid`,
    [invoiceId],
  );
};

describe('system columns are never taken from a caller', () => {
  it('system drop: a create leaves out every sent system value and shows the table defaults', async () => {
    const w = await world();
    const sent = systemValues(w.invoice);
    expect(Object.keys(sent)).toHaveLength(27);
    for (const store of [w.store, w.as(person())]) {
      const made = await store.create(w.invoice.id, {
        values: {
          ...sent,
          // Not even judged: a computed value sent wrong is dropped the same way.
          [fieldOf(w.invoice, 'net_total').id]: 'no money' as never,
          ...(byId(w.invoice, { legal_entity: w.entity, note: 'Mine' }) as object),
        } as never,
      });
      const shown = { kind: 'invoice', status: 'draft', legal_entity: w.entity, note: 'Mine' };
      expect(byKey(w.invoice, made.values)).toEqual(shown);
      expect((await store.get(w.invoice.id, made.id))?.values).toEqual(made.values);
      // The history names every stored value, those the table gave too.
      const { history } = await w.everything(w.invoice, made.id);
      expect(byKey(w.invoice, history[0]?.changes as Sent)).toEqual(
        Object.fromEntries(Object.entries(shown).map(([k, v]) => [k, [null, v]])),
      );
    }
    const invoice = await w.draft();
    const line = await w.store.create(w.line.id, {
      values: { ...systemValues(w.line), ...(w.lineOf(invoice.id) as object) } as never,
    });
    expect(byKey(w.line, line.values)).toEqual({
      ...byKey(w.line, w.lineOf(invoice.id)),
      supply: 'services',
    });
  });

  it('system drop: an update leaves them out and changes the rest', async () => {
    const w = await world();
    const made = await w.draft();
    for (const [at, store] of [w.store, w.as(person())].entries()) {
      const saved = await store.update(w.invoice.id, made.id, {
        expectedVersion: at + 1,
        values: {
          ...systemValues(w.invoice),
          ...(byId(w.invoice, { note: `Changed ${at}`, number: null, status: null }) as object),
        } as never,
      });
      expect(saved.version).toBe(at + 2);
      expect(byKey(w.invoice, saved.values)).toEqual({
        ...byKey(w.invoice, made.values),
        note: `Changed ${at}`,
      });
      const { history } = await w.everything(w.invoice, made.id);
      expect(Object.keys(history.at(-1)?.changes as Sent)).toEqual([fieldOf(w.invoice, 'note').id]);
    }
  });

  it('system drop: no default, formula, number, company or org unit fills one', async () => {
    const unit = newId();
    const w = await world((schema) => {
      const { fields } = typeByKey(schema, 'invoice');
      const set = (key: string, more: Partial<FieldDef>) =>
        Object.assign(fields.find((f) => f.key === key) as FieldDef, more);
      // None of these is a sound schema; the store is safe without the schema rule.
      set('seller_name', { defaultValue: { formula: '"Default"' } });
      set('seller_country', { computed: { formula: '"SE"' } });
      set('number', { autoNumber: { prefix: 'N-' }, required: true });
      set('credits', { type: 'orgUnit', orgUnitDefault: 'creator', targetTypeId: undefined });
      set('posted_by', { type: 'legalEntity', required: true });
    });
    await w.owner(async (c) => {
      await c.query(
        `insert into tenant.org_units (tenant_id, id, kind, name)
         values ($1::uuid, $2::uuid, 'branch', '{"en":"Unit"}')`,
        [w.tenant.tenantId, unit],
      );
      await must(c, 'update tenant.legal_entities set is_default = true where id = $1::uuid', [
        w.entity,
      ]);
    });
    const store = createRecordStore({
      db: w.db,
      schema: w.schema,
      policy: person(),
      actor,
      actorOrgUnitId: unit,
    });
    // The user column of the company is still filled with the default one.
    const made = await store.create(w.invoice.id, { values: {} });
    const filled = { kind: 'invoice', status: 'draft', legal_entity: w.entity };
    expect(byKey(w.invoice, made.values)).toEqual(filled);
    const saved = await store.update(w.invoice.id, made.id, {
      expectedVersion: 1,
      values: byId(w.invoice, { note: 'N' }),
    });
    expect(byKey(w.invoice, saved.values)).toEqual({ ...filled, note: 'N' });
    const counters = await w.owner((c) => c.query('select 1 from tenant.record_counters'));
    expect(counters).toEqual([]);
  });

  it('system drop: a required system field is not required of the caller', async () => {
    const w = await world((schema) => {
      for (const type of schema.types) {
        for (const f of type.fields) if (isSystemField(type, f)) f.required = true;
      }
    });
    const made = await w
      .as(person())
      .create(w.invoice.id, { values: byId(w.invoice, { legal_entity: w.entity }) });
    expect(byKey(w.invoice, made.values)).toMatchObject({ status: 'draft' });
    await w.as(person()).create(w.line.id, { values: w.lineOf(made.id) });
    // A required field of the caller still is.
    expect(
      await issuesOf(w.store.create(w.line.id, { values: byId(w.line, { invoice: made.id }) })),
    ).toEqual(
      ['description', 'quantity', 'unit_price'].map((k) => ({
        path: fieldOf(w.line, k).id,
        code: 'required',
      })),
    );
  });

  it('system drop: a role that locks a required system field can create and save', async () => {
    const w = await world((schema) => {
      const invoice = typeByKey(schema, 'invoice');
      for (const key of ['status', 'number', 'kind']) fieldOf(invoice, key).required = true;
    });
    const ids = (...keys: string[]) => keys.map((k) => fieldOf(w.invoice, k).id);
    const store = w.as(
      person({ [w.invoice.id]: { hidden: ids('status', 'number'), readonly: ids('kind') } }),
    );
    const made = await store.create(w.invoice.id, {
      values: byId(w.invoice, { legal_entity: w.entity, status: 'posted', kind: 'credit_note' }),
    });
    expect(byKey(w.invoice, made.values)).toEqual({ kind: 'invoice', legal_entity: w.entity });
    const saved = await store.update(w.invoice.id, made.id, {
      expectedVersion: 1,
      values: byId(w.invoice, { note: 'N', status: 'posted' }),
    });
    expect(byKey(w.invoice, saved.values)).toEqual({
      kind: 'invoice',
      legal_entity: w.entity,
      note: 'N',
    });
    // A locked required field of the caller's own still refuses the create.
    const closed = w.as(person({ [w.line.id]: { readonly: [fieldOf(w.line, 'quantity').id] } }));
    expect(await errorOf(closed.create(w.line.id, { values: w.lineOf(made.id) }))).toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('system drop: formulas and rules of a create see the values the table gives', async () => {
    const formula: FieldDef = {
      id: newId(),
      key: 'kind_text',
      type: 'text',
      computed: { formula: 'IF(kind = "invoice", "yes", "no")' },
    };
    const w = await world((schema) => {
      const invoice = typeByKey(schema, 'invoice');
      invoice.fields.push(formula);
      invoice.rules = [{ id: newId(), check: 'kind = "invoice"', message: { en: 'No' } }];
    });
    const made = await w.draft();
    expect(made.values[formula.id]).toBe('yes');
  });
});

describe('rows only the system makes', () => {
  /** A tenant with a tax row, and the stores of the system and of a person. */
  async function taxWorld() {
    const w = await world();
    const invoice = await w.draft();
    const id = newId();
    await w.owner(async (c) => {
      await documentWrite(c, true);
      await c.query(
        `insert into tenant.rt_invoice_tax (tenant_id, id, type_id, invoice_id)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`,
        [w.tenant.tenantId, id, w.tax.id, invoice.id],
      );
    });
    return { w, invoice, id, stores: [w.store, w.as(person())] };
  }

  it('system rows: create is forbidden for everyone, with a value, an id or nothing', async () => {
    const { w, invoice, id, stores } = await taxWorld();
    for (const store of stores) {
      for (const input of [
        { values: byId(w.tax, { invoice: invoice.id }) },
        { id, values: {} },
        { values: 'none' as never, commandId: 'not an id' },
      ]) {
        expect(await errorOf(store.create(w.tax.id, input))).toBeInstanceOf(ForbiddenError);
      }
    }
    expect(spy.texts.filter((t) => t.includes('rt_invoice_tax'))).toEqual([]);
  });

  it('system rows: update is forbidden, one answer for a known and an unknown id', async () => {
    const { w, id, stores } = await taxWorld();
    const before = await w.everything(w.tax, id);
    for (const store of stores) {
      const input = { expectedVersion: 1, values: byId(w.tax, { tax_code: 'X' }) };
      const [known, unknown] = [
        await errorOf(store.update(w.tax.id, id, input)),
        await errorOf(store.update(w.tax.id, newId(), input)),
      ];
      expect(known).toBeInstanceOf(ForbiddenError);
      expect(unknown).toEqual(known);
    }
    expect(await w.everything(w.tax, id)).toEqual(before);
  });

  it('system rows: remove is forbidden, one answer for a known and an unknown id', async () => {
    const { w, id, stores } = await taxWorld();
    const before = await w.everything(w.tax, id);
    for (const store of stores) {
      const [known, unknown] = [
        await errorOf(store.remove(w.tax.id, id, { expectedVersion: 1 })),
        await errorOf(store.remove(w.tax.id, newId(), { expectedVersion: 1 })),
      ];
      expect(known).toBeInstanceOf(ForbiddenError);
      expect(unknown).toEqual(known);
    }
    expect(await w.everything(w.tax, id)).toEqual(before);
  });

  it('system rows: they are read as before, and a refused write claims no command', async () => {
    const { w, id, stores } = await taxWorld();
    const commandId = newId();
    for (const store of stores) {
      expect((await store.get(w.tax.id, id))?.id).toBe(id);
      const write = store.remove(w.tax.id, id, { expectedVersion: 1, commandId });
      expect(await errorOf(write)).toBeInstanceOf(ForbiddenError);
    }
    const claims = await w.owner((c) =>
      c.query('select 1 from tenant.command_log where command_id = $1::uuid', [commandId]),
    );
    expect(claims).toEqual([]);
  });
});

describe('a document that is not a draft', () => {
  async function posted(state: 'posted' | 'reversed' = 'posted') {
    const w = await world();
    const { id } = await w.draft({ note: 'Fixed' });
    await w.post(id);
    if (state === 'reversed') {
      await w.owner(async (c) => {
        await documentWrite(c, true);
        await must(c, `update tenant.rt_invoice set status = 'reversed' where id = $1::uuid`, [id]);
      });
    }
    return { w, id, note: fieldOf(w.invoice, 'note').id };
  }

  it.each(['posted', 'reversed'] as const)(
    'document posted: an update of a %s one is refused at the first field sent',
    async (state) => {
      const { w, id, note } = await posted(state);
      const before = await w.everything(w.invoice, id);
      for (const store of [w.store, w.as(person())]) {
        const update = (expectedVersion: number, values: Sent) =>
          issuesOf(store.update(w.invoice.id, id, { expectedVersion, values: values as never }));
        expect(await update(1, { [note]: 'Other' })).toEqual(refused(note, 'document_posted'));
        // Another version than the stored one is told what a draft's writer is told.
        expect(await update(9, { [note]: 5 })).toEqual(refused(note, 'invalid_type'));
        const other = { expectedVersion: 9, values: { [note]: 'Other' } };
        expect(await errorOf(store.update(w.invoice.id, id, other))).toBeInstanceOf(ConflictError);
        const status = fieldOf(w.invoice, 'status').id;
        expect(await update(1, { [status]: 'draft', [note]: 'x' })).toEqual(
          refused(status, 'document_posted'),
        );
        expect(await update(1, {})).toEqual(refused('id', 'document_posted'));
      }
      expect(await w.everything(w.invoice, id)).toEqual(before);
    },
  );

  it('document posted: a remove is refused at id', async () => {
    const { w, id } = await posted();
    const before = await w.everything(w.invoice, id);
    for (const store of [w.store, w.as(person())]) {
      const remove = (expectedVersion: number) =>
        store.remove(w.invoice.id, id, { expectedVersion });
      expect(await issuesOf(remove(1))).toEqual(refused('id', 'document_posted'));
      expect(await errorOf(remove(9))).toBeInstanceOf(ConflictError);
    }
    expect(await w.everything(w.invoice, id)).toEqual(before);
  });

  it('document posted: a role that hides the status gets the same answer', async () => {
    const { w, id, note } = await posted();
    const store = w.as(person({ [w.invoice.id]: { hidden: [fieldOf(w.invoice, 'status').id] } }));
    const input = { expectedVersion: 1, values: { [note]: 'Other' } };
    expect(await issuesOf(store.update(w.invoice.id, id, input))).toEqual(
      refused(note, 'document_posted'),
    );
    expect(await issuesOf(store.remove(w.invoice.id, id, { expectedVersion: 1 }))).toEqual(
      refused('id', 'document_posted'),
    );
  });

  it('document posted: the permission is judged first', async () => {
    const { w, id, note } = await posted();
    const input = { expectedVersion: 1, values: { [note]: 'Other' } };
    const blind = w.as(person({ [w.invoice.id]: { read: when(note, 'Another') } }));
    expect(await errorOf(blind.update(w.invoice.id, id, input))).toBeInstanceOf(NotFoundError);
    expect(await errorOf(blind.remove(w.invoice.id, id, input))).toBeInstanceOf(NotFoundError);
    const reader = w.as(
      person({ [w.invoice.id]: { update: { allow: false }, delete: when(note, 'Another') } }),
    );
    expect(await errorOf(reader.update(w.invoice.id, id, input))).toBeInstanceOf(ForbiddenError);
    expect(await errorOf(reader.remove(w.invoice.id, id, input))).toBeInstanceOf(ForbiddenError);
  });

  it('document posted: a field of the tenant itself on the column status changes nothing', async () => {
    const { w, id, note } = await posted();
    const schema = invoiceSchema();
    const invoice = typeByKey(schema, 'invoice');
    invoice.fields = invoice.fields.map((f) =>
      f.column === 'status' ? { id: newId(), key: 'own', type: 'text', column: 'status' } : f,
    );
    const input = { expectedVersion: 1, values: { [note]: 'Other' } };
    expect(await issuesOf(w.as(person(), schema).update(w.invoice.id, id, input))).toEqual(
      refused(note, 'document_posted'),
    );
  });
});

describe('the lines of a document', () => {
  it('document lines: a posted document takes no line, changes none and loses none', async () => {
    const w = await world();
    const invoice = await w.draft();
    const line = await w.addLine(invoice.id);
    await w.post(invoice.id);
    const before = await w.everything(w.line, line.id);
    const [first, note] = [fieldOf(w.line, 'invoice').id, fieldOf(w.line, 'description').id];
    for (const store of [w.store, w.as(person())]) {
      expect(await issuesOf(store.create(w.line.id, { values: w.lineOf(invoice.id) }))).toEqual(
        refused(first, 'document_posted'),
      );
      const update = (expectedVersion: number) =>
        store.update(w.line.id, line.id, { expectedVersion, values: { [note]: 'Other' } });
      const remove = (expectedVersion: number) =>
        store.remove(w.line.id, line.id, { expectedVersion });
      expect(await issuesOf(update(1))).toEqual(refused(note, 'document_posted'));
      expect(await issuesOf(remove(1))).toEqual(refused('id', 'document_posted'));
      expect(await errorOf(update(9))).toBeInstanceOf(ConflictError);
      expect(await errorOf(remove(9))).toBeInstanceOf(ConflictError);
    }
    expect(await w.everything(w.line, line.id)).toEqual(before);
  });

  it('document lines: no document, a deleted one and one of another tenant are one answer', async () => {
    const w = await world();
    const other = await world();
    const foreign = await other.draft();
    await other.post(foreign.id);
    const deleted = await w.draft();
    await w.store.remove(w.invoice.id, deleted.id, { expectedVersion: 1 });
    const line = await w.addLine((await w.draft()).id);
    const at = fieldOf(w.line, 'invoice').id;
    for (const id of [newId(), deleted.id, foreign.id]) {
      expect(await issuesOf(w.store.create(w.line.id, { values: w.lineOf(id) }))).toEqual(
        refused(at, 'document_parent'),
      );
      const input = { expectedVersion: 1, values: { [at]: id } };
      expect(await issuesOf(w.store.update(w.line.id, line.id, input))).toEqual(
        refused(at, 'document_parent'),
      );
    }
  });

  it('document lines: a document the caller may not read never tells its state', async () => {
    const w = await world();
    const note = fieldOf(w.invoice, 'note').id;
    const [mine, open, closed] = [
      await w.draft({ note: 'Mine' }),
      await w.draft({ note: 'Theirs' }),
      await w.draft({ note: 'Theirs' }),
    ];
    const line = await w.addLine(mine.id);
    const hidden = await w.addLine(closed.id);
    await w.post(closed.id);
    const store = w.as(person({ [w.invoice.id]: { read: when(note, 'Mine') } }));
    const at = fieldOf(w.line, 'invoice').id;
    const answers = [];
    for (const id of [open.id, closed.id, newId()]) {
      answers.push(await issuesOf(store.create(w.line.id, { values: w.lineOf(id) })));
      const input = { expectedVersion: 1, values: { [at]: id } };
      answers.push(await issuesOf(store.update(w.line.id, line.id, input)));
    }
    // A line the caller may read, of an invoice they may not.
    const input = { expectedVersion: 1, values: byId(w.line, { description: 'x' }) };
    answers.push(await issuesOf(store.update(w.line.id, hidden.id, input)));
    answers.push(await issuesOf(store.remove(w.line.id, hidden.id, { expectedVersion: 1 })));
    for (const answer of answers) expect(answer).toEqual(refused(at, 'document_parent'));
    // Invoices the caller may not read at all.
    const none = w.as(person({ [w.invoice.id]: { read: { allow: false } } }));
    expect(await issuesOf(none.create(w.line.id, { values: w.lineOf(mine.id) }))).toEqual(
      refused(at, 'document_parent'),
    );
  });

  it('document lines: a line moves between drafts only, out of and into', async () => {
    const w = await world();
    const [a, b, closed] = [await w.draft(), await w.draft(), await w.draft()];
    const line = await w.addLine(a.id);
    const stuck = await w.addLine(closed.id);
    await w.post(closed.id);
    const at = fieldOf(w.line, 'invoice').id;
    const move = (id: string, to: string | null, expectedVersion = 1) =>
      w.as(person()).update(w.line.id, id, { expectedVersion, values: { [at]: to } });
    expect(await issuesOf(move(line.id, closed.id))).toEqual(refused(at, 'document_posted'));
    expect(await issuesOf(move(stuck.id, a.id))).toEqual(refused(at, 'document_posted'));
    expect(await issuesOf(move(line.id, null))).toEqual(refused(at, 'required'));
    const moved = await move(line.id, ` ${b.id.toUpperCase()} `);
    expect(moved.values[at]).toBe(b.id);
    expect((await w.everything(w.line, line.id)).links).toEqual([
      { field_id: at, to_record_id: b.id },
    ]);
  });

  it('document lines: a line without a document is refused, a hidden field is not named', async () => {
    const w = await world((schema) => {
      fieldOf(typeByKey(schema, 'invoice_line'), 'invoice').required = false;
    });
    const at = fieldOf(w.line, 'invoice').id;
    const line = await w.addLine((await w.draft()).id);
    const { [at]: _none, ...alone } = w.lineOf('') as Sent;
    expect(await issuesOf(w.store.create(w.line.id, { values: alone as never }))).toEqual(
      refused(at, 'document_parent'),
    );
    const cleared = { expectedVersion: 1, values: { [at]: null } };
    expect(await issuesOf(w.store.update(w.line.id, line.id, cleared))).toEqual(
      refused(at, 'document_parent'),
    );
    const blind = w.as(person({ [w.line.id]: { hidden: [at] } }));
    expect(await issuesOf(blind.create(w.line.id, { values: w.lineOf(newId()) }))).toEqual(
      refused('', 'document_parent'),
    );
    // A sent value of a locked field is dropped as before: the line stays where it is.
    const saved = await blind.update(w.line.id, line.id, {
      expectedVersion: 1,
      values: byId(w.line, { invoice: newId(), description: 'Kept' }),
    });
    expect(saved.version).toBe(2);
  });
});

describe('what the database refuses', () => {
  /** The error `text` ends with as the client role on a connection of its own. */
  const failing = (w: World, text: string, params: unknown[] = [], system = false) =>
    errorOf(
      inTenant('client', w.tenant.target, w.tenant.tenantId, async (c) => {
        await documentWrite(c, system);
        return c.query(text, params);
      }),
    );
  const issues = (type: RecordTypeDef, error: unknown) => databaseRefusal(type, error)?.issues;

  it('document refusal: each code of the guards, raised by its trigger', async () => {
    const w = await world();
    const closed = await w.draft();
    await w.post(closed.id);
    const open = await w.draft();
    const late = await w.draft({ issue_date: '2025-01-31' });
    await w.owner((c) => lockPeriod(c, w.tenant.tenantId, w.entity, '2025-12-31'));
    const set = (column: string) => `update tenant.rt_invoice set ${column} where id = $1::uuid`;
    const post = `status = 'posted', number = 'F-9', posted_at = now()`;
    const cases: [string, unknown][] = [
      ['document_posted', await failing(w, set(`note = 'x'`), [closed.id])],
      ['period_locked', await failing(w, set(post), [late.id], true)],
      ['system_column', await failing(w, set(`seller_name = 'x'`), [open.id])],
      [
        'document_parent',
        await failing(
          w,
          `insert into tenant.rt_invoice_line (tenant_id, id, type_id, invoice_id)
           values ($1::uuid, $2::uuid, $3::uuid, $2::uuid)`,
          [w.tenant.tenantId, newId(), w.line.id],
        ),
      ],
    ];
    for (const [code, error] of cases) {
      expect(error, code).toMatchObject({ code: 'P0001' });
      expect(issues(w.invoice, error), code).toEqual(refused('id', code));
    }
  });

  it('document refusal: any other message of a guard is a fault and stays an error', async () => {
    const w = await world();
    const open = await w.draft();
    const errors = [
      await failing(w, `update tenant.rt_invoice set status = 'reversed' where id = $1`, [open.id]),
      await failing(w, `do $$ begin raise exception 'DOCUMENT_DELETE'; end $$`),
      await failing(w, `do $$ begin raise exception 'DOCUMENT_POSTED: more'; end $$`),
    ];
    expect(errors.map((e) => (e as Error).message)).toEqual([
      'DOCUMENT_TRANSITION',
      'DOCUMENT_DELETE',
      'DOCUMENT_POSTED: more',
    ]);
    for (const error of errors) expect(databaseRefusal(w.invoice, error)).toBeNull();
    for (const none of [null, undefined, 'DOCUMENT_POSTED', new Error('DOCUMENT_POSTED')]) {
      expect(databaseRefusal(w.invoice, none)).toBeNull();
    }
  });

  it('document refusal: a guard that refuses the statement of the store is a ValidationError', async () => {
    const w = await world();
    const invoice = await w.draft();
    const error = Object.assign(new Error('DOCUMENT_POSTED'), { code: 'P0001' });
    const values = byId(w.invoice, { legal_entity: w.entity });
    const writes = {
      insert: () => w.store.create(w.invoice.id, { values }),
      update: () => w.store.update(w.invoice.id, invoice.id, { expectedVersion: 1, values }),
      'update ': () => w.store.remove(w.invoice.id, invoice.id, { expectedVersion: 1 }),
    };
    for (const [text, write] of Object.entries(writes)) {
      spy.plant = { text, error };
      expect(await issuesOf(write()), text).toEqual(refused('id', 'document_posted'));
    }
    expect((await w.store.get(w.invoice.id, invoice.id))?.version).toBe(1);
  });

  it('document refusal: a number the company already gave is number_taken', async () => {
    const w = await world();
    const second = await w.owner((c) => newEntity(c, w.tenant.tenantId));
    const [a, b] = [await w.draft(), await w.draft({ legal_entity: second })];
    await w.owner(async (c) => {
      await documentWrite(c, true);
      await must(c, `update tenant.rt_invoice set number = 'F-1' where id = any($1::uuid[])`, [
        [a.id, b.id],
      ]);
    });
    // A real 23505 of rt_invoice_number_key: a person moves the draft to the other company.
    const move = w.as(person()).update(w.invoice.id, b.id, {
      expectedVersion: 1,
      values: byId(w.invoice, { legal_entity: w.entity }),
    });
    expect(await issuesOf(move)).toEqual(refused(fieldOf(w.invoice, 'number').id, 'number_taken'));
  });

  it('document refusal: a refusal of another unique index is thrown on as it is', async () => {
    const w = await world();
    const twice = `insert into tenant.legal_entities (tenant_id, id, code, base_currency)
      select $1::uuid, i, 'SAME', 'EUR' from unnest($2::uuid[]) i`;
    const error = await errorOf(
      w.owner((c) => c.query(twice, [w.tenant.tenantId, [newId(), newId()]])),
    );
    expect(error).toMatchObject({ code: '23505' });
    const sample = sampleSchema().types as [RecordTypeDef, RecordTypeDef];
    for (const type of [w.invoice, w.line, ...sample]) {
      expect(databaseRefusal(type, error), type.key).toBeNull();
    }
    spy.plant = { text: 'insert into tenant."rt_invoice"', error };
    expect(await errorOf(w.draft())).toBe(error);
    // The keys of the other tables are not the type's own.
    const key = (constraint_name: string) => ({ code: '23505', constraint_name });
    const [json, table] = sample;
    const own: [RecordTypeDef, string][] = [
      [json, 'records_pkey'],
      [json, 'records_v2_p07_pkey'],
      [table, 'rt_sample_pkey'],
      [w.line, 'rt_invoice_line_pkey'],
    ];
    for (const [type, name] of own) {
      expect(issues(type, key(name)), name).toEqual(refused('id', 'id_taken'));
      for (const [other] of own.filter(([t]) => t !== type)) {
        expect(databaseRefusal(other, key(name)), `${other.key} ${name}`).toBeNull();
      }
    }
    expect(databaseRefusal(json, key('record_unique_keys_pkey'))).toBeNull();
    expect(databaseRefusal(w.line, key('rt_invoice_number_key'))).toBeNull();
  });

  it('document refusal: the currency eur is invalid_format at its field', async () => {
    const w = await world();
    const values = byId(w.invoice, { legal_entity: w.entity, currency: 'eur' });
    const at = refused(fieldOf(w.invoice, 'currency').id, 'invalid_format');
    const store = w.as(person());
    expect(await issuesOf(store.create(w.invoice.id, { values }))).toEqual(at);
    const { id } = await w.draft({ currency: 'EUR' });
    expect(await issuesOf(store.update(w.invoice.id, id, { expectedVersion: 1, values }))).toEqual(
      at,
    );
  });

  it('document refusal: a field hidden from the caller is not named', async () => {
    const w = await world((schema) => {
      // The caller of the first case never sent the value the check refuses.
      const currency = fieldOf(typeByKey(schema, 'invoice'), 'currency');
      currency.defaultValue = { formula: '"eur"' };
    });
    const hiding = (key: string) =>
      w.as(person({ [w.invoice.id]: { hidden: [fieldOf(w.invoice, key).id] } }));
    const values = byId(w.invoice, { legal_entity: w.entity });
    expect(await issuesOf(hiding('currency').create(w.invoice.id, { values }))).toEqual(
      refused('', 'invalid_format'),
    );
    const second = await w.owner((c) => newEntity(c, w.tenant.tenantId));
    const [a, b] = [
      await w.draft({ currency: 'EUR' }),
      await w.draft({ currency: 'EUR', legal_entity: second }),
    ];
    await w.owner(async (c) => {
      await documentWrite(c, true);
      await must(c, `update tenant.rt_invoice set number = 'F-1' where id = any($1::uuid[])`, [
        [a.id, b.id],
      ]);
    });
    const move = hiding('number').update(w.invoice.id, b.id, { expectedVersion: 1, values });
    expect(await issuesOf(move)).toEqual(refused('', 'number_taken'));
  });

  it('document refusal: an option only the configuration has is unknown_option', async () => {
    const own = newId();
    const w = await world((schema) => {
      const type = typeByKey(schema, 'invoice_line');
      // A field of the tenant itself on the column: the refusal names it, found by the column.
      type.fields = type.fields.map((f) =>
        f.column === 'unit' ? { ...f, id: own, options: [{ id: 'HUR' }, { id: 'SPRINT' }] } : f,
      );
    });
    const invoice = await w.draft();
    const at = refused(own, 'unknown_option');
    expect(await issuesOf(w.addLine(invoice.id, { unit: 'SPRINT' }))).toEqual(at);
    const line = await w.addLine(invoice.id, { unit: 'HUR' });
    const input = { expectedVersion: 1, values: { [own]: 'SPRINT' } };
    expect(await issuesOf(w.store.update(w.line.id, line.id, input))).toEqual(at);
  });

  it('document refusal: a check without a field of a person stays an error', async () => {
    const w = await world();
    const { id } = await w.draft();
    const set = (column: string) =>
      failing(w, `update tenant.rt_invoice set ${column} where id = $1::uuid`, [id], true);
    const errors = [
      await set('version = 0'),
      await set(`extra = '[]'`),
      await set('net_total = 5'),
      await set(`payment_state = 'gone'`),
    ];
    expect(errors.map((e) => (e as { constraint_name?: string }).constraint_name)).toEqual([
      'rt_invoice_version_min',
      'rt_invoice_extra_object',
      'rt_invoice_net_total_pair',
      'rt_invoice_payment_state_check',
    ]);
    for (const error of errors) expect(databaseRefusal(w.invoice, error)).toBeNull();
    spy.plant = { text: 'insert into tenant."rt_invoice"', error: errors[0] };
    expect(await errorOf(w.draft())).toBe(errors[0]);
  });
});

describe('two creates of one id at the same moment', () => {
  /** The first create is held open once its row is written; the second waits for it. */
  async function race(w: World, type: RecordTypeDef, values: Sent) {
    const id = newId();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const holder = new Promise<number>((resolve) => {
      spy.applied = async (tx) => {
        const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        resolve(Number(me?.pid));
        await gate;
      };
    });
    const create = () => w.store.create(type.id, { id, values: values as never });
    const first = create();
    const pid = await holder;
    const second = issuesOf(create());
    await untilBlockedBy(w, pid);
    release();
    expect((await first).id).toBe(id);
    expect(await second).toEqual(refused('id', 'id_taken'));
  }

  it.each(['split', 'legacy'] as const)(
    'id taken: a json type in the %s layout',
    async (layout) => {
      const w = await world();
      await setRecordStorage(w.tenant.tenantId, layout);
      spy.texts = [];
      await race(w, typeByKey(w.schema, 'company'), {});
      const table = layout === 'split' ? 'tenant.records_v2' : 'tenant.records';
      expect(spy.texts.filter((t) => t.startsWith(`insert into ${table} `))).toHaveLength(2);
    },
  );

  it('id taken: rt_invoice', async () => {
    const w = await world();
    await race(w, w.invoice, byId(w.invoice, { legal_entity: w.entity }));
  });
});

describe('the document is locked before its lines', () => {
  /** An invoice with a line, a posting that holds the invoice, and a person's write that waits. */
  async function duringPosting(
    write: (w: World, invoiceId: string, lineId: string) => Promise<unknown>,
  ) {
    const w = await world();
    const invoice = await w.draft();
    const line = await w.addLine(invoice.id);
    const posting = await hold(w, lockInvoice(invoice.id), postWith(invoice.id, line.id));
    spy.texts = [];
    const answer = issuesOf(write(w, invoice.id, line.id));
    await untilBlockedBy(w, posting.pid);
    // The write waits for the invoice with nothing of the line locked or written.
    const waiting = [...spy.texts];
    await posting.commit();
    return { w, line, waiting, answer: await answer };
  }
  const touched = (texts: string[]) =>
    texts.filter((t) => t.includes('for update') || /^(insert into|update) tenant\."rt_/.test(t));

  it('document locks: an update of a line beside a posting is document_posted', async () => {
    const { w, line, waiting, answer } = await duringPosting((v, _invoice, id) =>
      v.as(person()).update(v.line.id, id, {
        expectedVersion: 1,
        values: byId(v.line, { description: 'Late' }),
      }),
    );
    expect(answer).toEqual(refused(fieldOf(w.line, 'description').id, 'document_posted'));
    expect(touched(waiting)).toEqual([]);
    const { row } = await w.everything(w.line, line.id);
    expect(row[0]?.row).toMatchObject({ description: 'Work', net_amount: 100, version: 1 });
  });

  it('document locks: a remove of a line beside a posting is document_posted', async () => {
    const { w, line, waiting, answer } = await duringPosting((v, _invoice, id) =>
      v.as(person()).remove(v.line.id, id, { expectedVersion: 1 }),
    );
    expect(answer).toEqual(refused('id', 'document_posted'));
    expect(touched(waiting)).toEqual([]);
    const { row } = await w.everything(w.line, line.id);
    expect(row[0]?.row).toMatchObject({ deleted_at: null, version: 1 });
  });

  it('document locks: a create of a line waits before it inserts', async () => {
    const { w, waiting, answer } = await duringPosting((v, invoice) =>
      v.as(person()).create(v.line.id, { values: v.lineOf(invoice) }),
    );
    expect(answer).toEqual(refused(fieldOf(w.line, 'invoice').id, 'document_posted'));
    expect(touched(waiting)).toEqual([]);
    expect(touched(spy.texts)).toEqual([]);
  });

  it('document locks: a line that moved between the read and its lock starts again', async () => {
    const w = await world();
    const [a, b] = [await w.draft(), await w.draft()];
    const line = await w.addLine(a.id);
    const mover = await hold(w, (tx) =>
      tx.query('update tenant.rt_invoice_line set invoice_id = $1::uuid where id = $2::uuid', [
        b.id,
        line.id,
      ]),
    );
    spy.texts = [];
    const saving = w.as(person()).update(w.line.id, line.id, {
      expectedVersion: 1,
      values: byId(w.line, { description: 'Mine' }),
    });
    await untilBlockedBy(w, mover.pid);
    await mover.commit();
    const saved = await saving;
    expect(byKey(w.line, saved.values)).toMatchObject({ invoice: b.id, description: 'Mine' });
    const again = spy.texts.filter((t) => t.startsWith('rollback to savepoint'));
    expect(again).toHaveLength(1);
    expect(spy.texts.filter((t) => t.includes('for share'))).toHaveLength(2);
  });

  it('document locks: a line taken from the caller while they waited is not found', async () => {
    const w = await world();
    const invoice = await w.draft();
    const line = await w.addLine(invoice.id, { tax_code: 'MINE' });
    const store = w.as(
      person({ [w.line.id]: { read: when(fieldOf(w.line, 'tax_code').id, 'MINE') } }),
    );
    const take = (tax: string, description: string) => (tx: TenantWriteTx) =>
      tx.query(
        `update tenant.rt_invoice_line set tax_code = $2, description = $3, version = version + 1
          where id = $1::uuid`,
        [line.id, tax, description],
      );
    for (const write of [
      () => store.update(w.line.id, line.id, { expectedVersion: 1, values: {} }),
      () => store.remove(w.line.id, line.id, { expectedVersion: 1 }),
    ]) {
      const other = await hold(w, lockInvoice(invoice.id), take('THEIRS', 'Secret'));
      const answer = errorOf(write());
      await untilBlockedBy(w, other.pid);
      await other.commit();
      const error = await answer;
      expect(error).toBeInstanceOf(NotFoundError);
      expect(error).toEqual(new NotFoundError('record not found'));
      expect(JSON.stringify(error)).not.toContain('Secret');
      const back = await hold(w, take('MINE', 'Back'));
      await back.commit();
    }
    // Still the caller's, but changed: the conflict shows the row as it is under the lock.
    const conflict = await errorOf(store.remove(w.line.id, line.id, { expectedVersion: 1 }));
    expect(conflict).toBeInstanceOf(ConflictError);
  });

  it('document locks: a caller who may not read the line locks nothing', async () => {
    const w = await world();
    const invoice = await w.draft();
    const line = await w.addLine(invoice.id, { tax_code: 'THEIRS' });
    const store = w.as(
      person({ [w.line.id]: { read: when(fieldOf(w.line, 'tax_code').id, 'MINE') } }),
    );
    // The invoice is held: a write that asked for its lock would wait.
    const posting = await hold(w, lockInvoice(invoice.id));
    spy.texts = [];
    const error = await errorOf(store.remove(w.line.id, line.id, { expectedVersion: 1 }));
    expect(error).toBeInstanceOf(NotFoundError);
    expect(spy.texts.filter((t) => /for (share|update)/.test(t))).toEqual([]);
    await posting.commit();
  });

  it('document locks: a line that keeps moving ends in an error after three new starts', async () => {
    const w = await world();
    const [a, b] = [await w.draft(), await w.draft()];
    const line = await w.addLine(a.id);
    const texts: string[] = [];
    const run = (moving: boolean) =>
      commitChange(w.db, {
        actor,
        action: 'test.locks',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx): Promise<LockedRows> => {
          const query = (async (text: string, params?: unknown[]) => {
            texts.push(text);
            const rows = await tx.query(text, params as never);
            // The locked line shows another document than the one read before.
            return moving && text.includes('for update')
              ? rows.map((r) => ({ ...r, doc_parent: b.id }))
              : rows;
          }) as TenantWriteTx['query'];
          return lockWithParents({ tenantId: tx.tenantId, storage: tx.storage, query }, w.line, [
            line.id,
          ]);
        },
        audit: () => ({}),
        events: () => [{ topic: 'test.locks', payload: {} }],
      });
    const { rows, parents } = await run(false);
    expect(rows.map((r) => [r.id, r.doc_parent])).toEqual([[line.id, a.id]]);
    expect([...parents]).toEqual([[a.id, 'draft']]);
    texts.length = 0;
    expect(String(await errorOf(run(true)))).toContain('moved between documents');
    expect(texts.filter((t) => t.startsWith('rollback to'))).toHaveLength(3);
  });
});

describe('drafts', () => {
  it('document drafts: one is created, edited and deleted like any record', async () => {
    const w = await world();
    const store = w.as(person());
    const made = await store.create(w.invoice.id, {
      values: byId(w.invoice, { legal_entity: w.entity, note: 'One' }),
    });
    expect(made.version).toBe(1);
    const saved = await store.update(w.invoice.id, made.id, {
      expectedVersion: 1,
      values: byId(w.invoice, { note: 'Two', currency: 'EUR' }),
    });
    expect(byKey(w.invoice, saved.values)).toMatchObject({ note: 'Two', currency: 'EUR' });
    // An older version is merged, or a conflict, as on every type.
    const merged = await store.update(w.invoice.id, made.id, {
      expectedVersion: 1,
      values: byId(w.invoice, { buyer_name: 'Ada' }),
    });
    expect(merged.version).toBe(3);
    const stale = { expectedVersion: 1, values: byId(w.invoice, { note: 'Three' }) };
    expect(await errorOf(store.update(w.invoice.id, made.id, stale))).toBeInstanceOf(ConflictError);
    await store.remove(w.invoice.id, made.id, { expectedVersion: 3 });
    expect(await store.get(w.invoice.id, made.id)).toBeNull();
    const { history } = await w.everything(w.invoice, made.id);
    expect(history.map((h) => h.action)).toEqual(['create', 'update', 'update', 'delete']);
  });

  it('document drafts: so are its lines', async () => {
    const w = await world();
    const store = w.as(person());
    const invoice = await w.draft();
    const line = await store.create(w.line.id, { values: w.lineOf(invoice.id, { unit: 'HUR' }) });
    const saved = await store.update(w.line.id, line.id, {
      expectedVersion: 1,
      values: byId(w.line, { quantity: 2.5 }),
    });
    expect(byKey(w.line, saved.values)).toEqual({
      ...byKey(w.line, line.values),
      quantity: 2.5,
    });
    await store.remove(w.line.id, line.id, { expectedVersion: 2 });
    expect(await store.get(w.line.id, line.id)).toBeNull();
    expect((await store.get(w.invoice.id, invoice.id))?.version).toBe(1);
  });

  it('document drafts: a repeated command is answered once, after the posting too', async () => {
    const w = await world();
    const store = w.as(person());
    const [create, edit] = [newId(), newId()];
    const values = byId(w.invoice, { legal_entity: w.entity, issue_date: DAY });
    const made = await store.create(w.invoice.id, { values, commandId: create });
    const note = { expectedVersion: 1, values: byId(w.invoice, { note: 'N' }), commandId: edit };
    const saved = await store.update(w.invoice.id, made.id, note);
    expect(await store.update(w.invoice.id, made.id, note)).toEqual(saved);
    await w.post(made.id);
    // Both were done while it was a draft: the answer is the record now, not a refusal.
    for (const again of [
      await store.create(w.invoice.id, { values, commandId: create }),
      await store.update(w.invoice.id, made.id, note),
    ]) {
      expect(byKey(w.invoice, again.values)).toMatchObject({ status: 'posted', note: 'N' });
    }
    expect(
      await issuesOf(store.update(w.invoice.id, made.id, { ...note, commandId: newId() })),
    ).toEqual(refused(fieldOf(w.invoice, 'note').id, 'document_posted'));
  });

  it('document drafts: two people write lines of one draft at the same time', async () => {
    const w = await world();
    const invoice = await w.draft();
    const lines = await Promise.all(
      [1, 2, 3, 4].map((n) => w.addLine(invoice.id, { position: n })),
    );
    const saved = await Promise.all(
      lines.map((l) =>
        w.as(person()).update(w.line.id, l.id, {
          expectedVersion: 1,
          values: byId(w.line, { description: 'Together' }),
        }),
      ),
    );
    expect(saved.map((s) => s.version)).toEqual([2, 2, 2, 2]);
  });
});

/**
 * The statements of one write of a sample type without `indexed` flags, by the system policy and
 * without a `commandId`, measured on the store before this step (commit 4add8ac83).
 */
const BEFORE = { create: 4, update: 5, remove: 8 } as const;

describe.each(['json', 'table'] as const)('every other type, %s storage', (storage) => {
  it('other types: a write sends the statements it sent before', async () => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const schema: SchemaView = {
      types: sampleSchema().types.map((t) => ({
        ...t,
        fields: t.fields.map(({ indexed: _indexed, ...f }) => f),
      })),
    };
    const type = schema.types.find((t) => t.storage === storage) as RecordTypeDef;
    const store = createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema,
      policy: systemPolicy(),
      actor,
    });
    const text = fieldOf(type, 'text').id;
    const count = async <T>(write: () => Promise<T>) => {
      spy.texts = [];
      const result = await write();
      expect(spy.texts.filter((t) => /savepoint|for share|pg_attr|doc_/.test(t))).toEqual([]);
      return { result, n: spy.texts.length };
    };
    const made = await count(() => store.create(type.id, { values: { [text]: 'A' } }));
    const { id } = made.result;
    const saved = await count(() =>
      store.update(type.id, id, { expectedVersion: 1, values: { [text]: 'B' } }),
    );
    const gone = await count(() => store.remove(type.id, id, { expectedVersion: 2 }));
    expect({ create: made.n, update: saved.n, remove: gone.n }).toEqual(BEFORE);
  });
});
