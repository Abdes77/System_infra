// The CRM template's quotes, quote lines and interactions (step T10DS01; docs/design/part-10.md
// 2.30, 2.31, 4.5 and 5 "T10D"). Reads `templates/crm` as `pnpm seed:templates` does and proves:
// 1. the template opens and its stack has no issue; 2. every formula plans, with the modes of
// design 2.31; 3. the three types have the fixed ids, keys and field options; 4. each CRM role
// answers on `quote`, `quote_line` and `interaction` exactly as on `deal`, run for real through
// the record store with `buildAccessPolicy`, and `viewer` sees no money field of the new types as
// it sees no deal amount.
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigObject,
  type ConfigStack,
  effectiveConfig,
  parseConfigDoc,
  stackIssues,
  toSchemaView,
} from '@erp/config';
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { buildAccessPolicy, type RoleDef } from '@erp/permissions';
import {
  buildUniqueKeys,
  createRecordStore,
  NotFoundError,
  type RecordStore,
  reconcileFieldSettings,
  type SchemaView,
  ValidationError,
  type Values,
} from '@erp/records';
import { ensureDefaultEntity } from '@erp/records/entities';
import { formulaIssues, plansOf } from '@erp/records/formula/server';
import { columnKindOf, documentTypeOf, fieldOfColumn, typedTable } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';

const P = '0190f200-0000-7000-8000-';
const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };

const COMPANY = `${P}000000000101`;
const CONTACT = `${P}000000000102`;
const DEAL = `${P}000000000103`;
const QUOTE = `${P}000000000106`;
const QUOTE_LINE = `${P}000000000107`;
const INTERACTION = `${P}000000000108`;
const NEW_TYPES = { quote: QUOTE, quote_line: QUOTE_LINE, interaction: INTERACTION } as const;
type NewKey = keyof typeof NEW_TYPES;
const ROLE_KEYS = ['admin', 'sales', 'viewer'] as const;
type RoleKey = (typeof ROLE_KEYS)[number];

/** One parse of the template and its stack with the template as the only layer. */
function opened() {
  const doc = parseConfigDoc(crm.doc);
  const stack: ConfigStack = {
    layers: [{ templateId: crm.id, version: 1, doc }],
    doc: { schemaVersion: doc.schemaVersion, objects: [] },
  };
  return { doc, stack, schema: toSchemaView(effectiveConfig(stack)) };
}
const { doc, stack, schema } = opened();

const objectById = (id: string): ConfigObject => {
  const found = doc.objects.find((o) => o.id === id);
  if (!found) throw new Error(`crm has no object ${id}`);
  return found;
};
const typeOf = (id: string) => {
  const found = schema.types.find((t) => t.id === id);
  if (!found) throw new Error(`the schema has no type ${id}`);
  return found;
};
const fieldId = (typeId: string, key: string): string => {
  const found = typeOf(typeId).fields.find((f) => f.key === key);
  if (!found) throw new Error(`${typeOf(typeId).key} has no field ${key}`);
  return found.id;
};
/** The CRM role of `key` as `buildAccessPolicy` takes it (the body embeds a `RoleDef`). */
function roleOf(key: RoleKey): RoleDef {
  const found = doc.objects.find((o) => o.kind === 'role' && o.key === key);
  if (!found) throw new Error(`the CRM template has no role ${key}`);
  const body = found.body as { grants: RoleDef['grants']; rules: RoleDef['rules'] };
  return { id: found.id, grants: body.grants, rules: body.rules };
}

describe('the CRM template with quotes and interactions', () => {
  it('opens: the document parses and the stack has no issue', () => {
    expect(doc.objects.length).toBe(crm.doc.objects.length);
    expect(stackIssues(stack)).toEqual([]);
    expect(
      doc.objects
        .filter((o) => o.kind === 'record_type')
        .map((o) => o.key)
        .sort(),
    ).toEqual(
      expect.arrayContaining(['company', 'contact', 'deal', 'interaction', 'quote', 'quote_line']),
    );
  });

  it('plans every formula: amount at save, total by job, the two defaults, the number pattern', () => {
    expect(formulaIssues(schema)).toEqual([]);
    const plans = plansOf(schema);
    const line = plans.types.get(QUOTE_LINE);
    const quote = plans.types.get(QUOTE);
    expect(line?.computed.get(fieldId(QUOTE_LINE, 'amount'))?.mode).toBe('save');
    expect(line?.computed.get(fieldId(QUOTE_LINE, 'amount'))?.formula).toBe(
      'ROUND(quantity * unit_price * (1 - IFBLANK(discount_pct, 0) / 100))',
    );
    expect(quote?.computed.get(fieldId(QUOTE, 'total'))?.mode).toBe('job');
    expect(quote?.computed.get(fieldId(QUOTE, 'total'))?.formula).toBe('SUM(quote_line.amount)');
    // The total is kept by the job from the lines that point at the quote.
    expect(quote?.sources.get(QUOTE_LINE)?.map((s) => s.fieldId)).toEqual([
      fieldId(QUOTE, 'total'),
    ]);
    expect([...(quote?.defaults.keys() ?? [])].sort()).toEqual(
      [fieldId(QUOTE, 'issued_on'), fieldId(QUOTE, 'valid_until')].sort(),
    );
    const number = typeOf(QUOTE).fields.find((f) => f.key === 'number');
    expect(number?.autoNumber).toEqual({ pattern: 'Q-{YYYY}-{seq:4}' });
    const body = (id: string) => objectById(id).body as Record<string, unknown>;
    expect(body(`${P}000000011606`).defaultValue).toEqual({ formula: 'TODAY()' });
    expect(body(`${P}000000011607`).defaultValue).toEqual({ formula: 'ADDMONTHS(TODAY(), 1)' });
    expect(body(`${P}000000011609`).computed).toEqual({
      formula: 'SUM(quote_line.amount)',
      stored: true,
    });
    expect(body(`${P}000000011605`)).not.toHaveProperty('defaultValue');
  });

  it('gives the three types their ids, keys, field types and options', () => {
    const typeBody = (id: string) =>
      objectById(id).body as {
        name: unknown;
        pluralName: unknown;
        storage: string;
        labelFieldId: string;
      };
    expect(Object.values(NEW_TYPES).map((id) => [objectById(id).key, typeBody(id)])).toEqual([
      [
        'quote',
        {
          name: { en: 'Quote' },
          pluralName: { en: 'Quotes' },
          storage: 'json',
          labelFieldId: `${P}000000011601`,
        },
      ],
      [
        'quote_line',
        {
          name: { en: 'Quote line' },
          pluralName: { en: 'Quote lines' },
          storage: 'json',
          labelFieldId: `${P}000000011703`,
        },
      ],
      [
        'interaction',
        {
          name: { en: 'Interaction' },
          pluralName: { en: 'Interactions' },
          storage: 'json',
          labelFieldId: `${P}000000011802`,
        },
      ],
    ]);
    // [id, key, type, required, indexed, onDelete, target], in `order`.
    const shape = (typeId: string) =>
      doc.objects
        .filter((o) => o.kind === 'field' && (o.body as { typeId: string }).typeId === typeId)
        .map((o) => o.body as Record<string, unknown> & { order: number })
        .sort((a, b) => a.order - b.order)
        .map((b, i) => {
          const o = doc.objects.find((x) => x.body === b) as ConfigObject;
          expect(b.order).toBe((i + 1) * 10);
          expect(Object.keys(b.name as object)).toEqual(['en']);
          return [
            o.id.slice(P.length),
            o.key,
            b.type,
            b.required === true,
            b.indexed === true,
            b.onDelete ?? null,
            b.targetTypeId ?? null,
          ];
        });
    expect(shape(QUOTE)).toEqual([
      ['000000011601', 'number', 'text', false, false, null, null],
      ['000000011602', 'deal', 'reference', false, true, null, DEAL],
      ['000000011603', 'company', 'reference', false, true, null, COMPANY],
      ['000000011604', 'contact', 'reference', false, true, null, CONTACT],
      ['000000011605', 'status', 'choice', false, false, null, null],
      ['000000011606', 'issued_on', 'date', false, false, null, null],
      ['000000011607', 'valid_until', 'date', false, false, null, null],
      ['000000011608', 'notes', 'longText', false, false, null, null],
      ['000000011609', 'total', 'money', false, false, null, null],
    ]);
    expect(shape(QUOTE_LINE)).toEqual([
      ['000000011701', 'quote', 'reference', true, true, 'cascade', QUOTE],
      ['000000011702', 'position', 'number', false, false, null, null],
      ['000000011703', 'product', 'text', true, false, null, null],
      ['000000011704', 'description', 'longText', false, false, null, null],
      ['000000011705', 'quantity', 'number', true, false, null, null],
      ['000000011706', 'unit_price', 'money', true, false, null, null],
      ['000000011707', 'discount_pct', 'number', false, false, null, null],
      ['000000011708', 'amount', 'money', false, false, null, null],
    ]);
    expect(shape(INTERACTION)).toEqual([
      ['000000011801', 'kind', 'choice', false, false, null, null],
      ['000000011802', 'subject', 'text', true, false, null, null],
      ['000000011803', 'happened_at', 'dateTime', true, false, null, null],
      ['000000011804', 'ends_at', 'dateTime', false, false, null, null],
      ['000000011805', 'direction', 'choice', false, false, null, null],
      ['000000011806', 'body', 'longText', false, false, null, null],
      ['000000011807', 'company', 'reference', false, true, null, COMPANY],
      ['000000011808', 'contact', 'reference', false, true, null, CONTACT],
      ['000000011809', 'deal', 'reference', false, true, null, DEAL],
    ]);
    const options = (id: string) =>
      (
        objectById(`${P}${id}`).body as { options: { id: string; label: { en: string } }[] }
      ).options.map((o) => [o.id, o.label.en]);
    expect(options('000000011605')).toEqual([
      ['draft', 'Draft'],
      ['sent', 'Sent'],
      ['accepted', 'Accepted'],
      ['declined', 'Declined'],
      ['expired', 'Expired'],
    ]);
    expect(options('000000011801')).toEqual([
      ['call', 'Call'],
      ['meeting', 'Meeting'],
      ['email', 'E-mail'],
    ]);
    expect(options('000000011805')).toEqual([
      ['inbound', 'Inbound'],
      ['outbound', 'Outbound'],
    ]);
  });
});

// ---------- 4. the role answers, run through the record store ----------

const USER = '018f3c00-0000-7000-8000-00000000d001';
const OTHER = '018f3c00-0000-7000-8000-00000000d002';
const actorOf = (userId: string) => ({
  userId,
  staffId: null,
  requestId: `crm-template-${userId}`,
});

const OPS = [
  'get a record of another user',
  'list records of another user',
  'create a record',
  'update an own record',
  "update another user's record",
  'delete an own record',
  "delete another user's record",
] as const;
type Op = (typeof OPS)[number];
type Outcome = 'shown' | 'done' | 'not_found' | 'forbidden';

/** What deal answers per role: the copy must answer the same, and deal itself is pinned here. */
const DEAL_ANSWERS: Record<RoleKey, Record<Op, Outcome>> = {
  admin: {
    'get a record of another user': 'shown',
    'list records of another user': 'shown',
    'create a record': 'done',
    'update an own record': 'done',
    "update another user's record": 'done',
    'delete an own record': 'done',
    "delete another user's record": 'done',
  },
  sales: {
    'get a record of another user': 'shown',
    'list records of another user': 'shown',
    'create a record': 'done',
    'update an own record': 'done',
    "update another user's record": 'forbidden',
    'delete an own record': 'done',
    "delete another user's record": 'forbidden',
  },
  viewer: {
    'get a record of another user': 'shown',
    'list records of another user': 'shown',
    'create a record': 'forbidden',
    'update an own record': 'forbidden',
    "update another user's record": 'forbidden',
    'delete an own record': 'forbidden',
    "delete another user's record": 'forbidden',
  },
};
/** The money fields `viewer` may not see; every other field is visible to every role. */
const HIDDEN_FROM_VIEWER: Record<'deal' | NewKey, string[]> = {
  deal: ['amount'],
  quote: ['total'],
  quote_line: ['amount', 'unit_price'],
  interaction: [],
};

function refusal(e: unknown): 'not_found' | 'forbidden' {
  if (e instanceof NotFoundError) return 'not_found';
  if (e instanceof ForbiddenError) return 'forbidden';
  throw e;
}

describe('the CRM roles on quotes, quote lines and interactions, as on deals', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  const shared: Record<string, string> = {};
  let n = 0;
  const view: SchemaView = schema;

  const sys = (actor = OTHER): RecordStore =>
    createRecordStore({ db, schema: view, policy: systemPolicy(), actor: actorOf(actor) });
  const as = (role: RoleKey): RecordStore =>
    createRecordStore({
      db,
      schema: view,
      policy: buildAccessPolicy([roleOf(role)], { id: USER }),
      actor: actorOf(USER),
    });
  const EUR = (amount: number) => ({ amount, currency: 'EUR' });

  /** Values of a new record of `typeId` with every field the caller may send filled in. */
  function valuesOf(typeId: string, mark: string): Values {
    const f = (key: string) => fieldId(typeId, key);
    switch (typeId) {
      case DEAL:
        return {
          [f('name')]: mark,
          [f('company')]: shared.company,
          [f('contact')]: shared.contact,
          [f('amount')]: EUR(125000),
          [f('stage')]: 'lead',
          [f('expected_close')]: '2027-01-31',
          [f('probability')]: 40,
          [f('owner')]: OTHER,
          [f('description')]: 'a deal',
        };
      case QUOTE:
        return {
          [f('deal')]: shared.deal,
          [f('company')]: shared.company,
          [f('contact')]: shared.contact,
          [f('status')]: 'draft',
          [f('issued_on')]: '2026-12-18',
          [f('valid_until')]: '2027-01-18',
          [f('notes')]: mark,
        };
      case QUOTE_LINE:
        return {
          [f('quote')]: shared.quote,
          [f('position')]: 1,
          [f('product')]: mark,
          [f('description')]: 'a line',
          [f('quantity')]: 3,
          [f('unit_price')]: EUR(1999),
          [f('discount_pct')]: 10,
        };
      case INTERACTION:
        return {
          [f('kind')]: 'call',
          [f('subject')]: mark,
          [f('happened_at')]: '2026-12-18T09:00:00.000Z',
          [f('ends_at')]: '2026-12-18T09:30:00.000Z',
          [f('direction')]: 'outbound',
          [f('body')]: 'a call',
          [f('company')]: shared.company,
          [f('contact')]: shared.contact,
          [f('deal')]: shared.deal,
        };
    }
    throw new Error(`no values for ${typeId}`);
  }
  /** Fields the store fills itself: the quote's number, the line's amount computed at save. */
  const MADE_BY_STORE: Record<string, string[]> = { [QUOTE]: ['number'], [QUOTE_LINE]: ['amount'] };
  const MARK: Record<string, string> = {
    [DEAL]: 'name',
    [QUOTE]: 'notes',
    [QUOTE_LINE]: 'product',
    [INTERACTION]: 'subject',
  };

  async function stored(typeId: string, id: string) {
    try {
      return await sys().get(typeId, id);
    } catch (e) {
      if (e instanceof NotFoundError) return null;
      throw e;
    }
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    shared.company = (
      await sys().create(COMPANY, { values: { [fieldId(COMPANY, 'name')]: 'Acme' } })
    ).id;
    shared.contact = (
      await sys().create(CONTACT, { values: { [fieldId(CONTACT, 'last_name')]: 'Lovelace' } })
    ).id;
    shared.deal = (await sys().create(DEAL, { values: valuesOf(DEAL, 'the shared deal') })).id;
    shared.quote = (await sys().create(QUOTE, { values: valuesOf(QUOTE, 'the shared quote') })).id;
  }, 30_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** Runs `op` on `typeId` as `role` and answers what was observed. */
  async function observe(role: RoleKey, typeId: string, op: Op): Promise<Outcome | string> {
    n += 1;
    const mark = `${role} ${typeOf(typeId).key} ${n}`;
    const markField = fieldId(typeId, MARK[typeId] as string);
    const store = as(role);
    if (op === 'create a record') {
      try {
        const made = await store.create(typeId, { values: valuesOf(typeId, mark) });
        const kept = await stored(typeId, made.id);
        return kept?.values[markField] === mark && kept.ownerId === USER ? 'done' : 'not stored';
      } catch (e) {
        return refusal(e);
      }
    }
    const owner = op.includes('own record') ? USER : OTHER;
    const record = await sys(owner).create(typeId, { values: valuesOf(typeId, mark) });
    const before = await stored(typeId, record.id);
    try {
      switch (op) {
        case 'get a record of another user': {
          const row = await store.get(typeId, record.id);
          return row.values[markField] === mark ? 'shown' : 'another row';
        }
        case 'list records of another user': {
          const page = await store.list({
            typeId,
            filter: {
              v: 1,
              root: { op: 'eq', left: { field: 'id' }, right: { value: record.id } },
            },
          });
          return page.rows.some((r) => r.id === record.id) ? 'shown' : 'not_found';
        }
        case 'update an own record':
        case "update another user's record": {
          await store.update(typeId, record.id, {
            expectedVersion: record.version,
            values: { [markField]: `${mark} saved` },
          });
          const after = await stored(typeId, record.id);
          return after?.values[markField] === `${mark} saved` ? 'done' : 'not stored';
        }
        case 'delete an own record':
        case "delete another user's record": {
          await store.remove(typeId, record.id, { expectedVersion: record.version });
          return (await stored(typeId, record.id)) === null ? 'done' : 'still there';
        }
      }
    } catch (e) {
      const outcome = refusal(e);
      return JSON.stringify(await stored(typeId, record.id)) === JSON.stringify(before)
        ? outcome
        : `${outcome}, yet changed`;
    }
    return 'no operation';
  }

  /** The keys of the fields `role` gets back on a filled record of another user. */
  async function seenKeys(role: RoleKey, typeId: string): Promise<string[]> {
    const record = await sys().create(typeId, { values: valuesOf(typeId, `${role} fields`) });
    const row = await as(role).get(typeId, record.id);
    return typeOf(typeId)
      .fields.filter((f) => f.id in row.values)
      .map((f) => f.key)
      .sort();
  }

  it('each role answers on deal as design 5 says', async () => {
    for (const role of ROLE_KEYS) {
      for (const op of OPS) {
        expect(await observe(role, DEAL, op), `${role}: ${op} (deal)`).toBe(DEAL_ANSWERS[role][op]);
      }
    }
  }, 30_000);

  it('each role answers on quote, quote_line and interaction exactly as on deal', async () => {
    for (const role of ROLE_KEYS) {
      for (const [key, typeId] of Object.entries(NEW_TYPES)) {
        for (const op of OPS) {
          expect(await observe(role, typeId, op), `${role}: ${op} (${key})`).toBe(
            DEAL_ANSWERS[role][op],
          );
        }
      }
    }
  }, 60_000);

  it('viewer sees no money field of the new types, as no deal amount; the rest is seen by all', async () => {
    for (const role of ROLE_KEYS) {
      const policy = buildAccessPolicy([roleOf(role)], { id: USER });
      for (const [key, typeId] of Object.entries({ deal: DEAL, ...NEW_TYPES })) {
        const hidden = role === 'viewer' ? HIDDEN_FROM_VIEWER[key as 'deal' | NewKey] : [];
        const hiddenIds = hidden.map((k) => fieldId(typeId, k)).sort();
        expect([...(policy.types[typeId]?.hidden ?? [])].sort(), `${role} hides on ${key}`).toEqual(
          hiddenIds,
        );
        // Read for real: every field with a value comes back except the hidden ones. The
        // quote's total is the job's (none yet), so it is proven by the policy above only.
        const made = MADE_BY_STORE[typeId] ?? [];
        const filled = typeOf(typeId)
          .fields.filter((f) => f.id in valuesOf(typeId, 'x') || made.includes(f.key))
          .map((f) => f.key)
          .filter((k) => !hidden.includes(k))
          .sort();
        expect(await seenKeys(role, typeId), `${role} reads on ${key}`).toEqual(filled);
      }
    }
    // The line's amount is computed at save: ROUND(3 * 19.99 EUR * (1 - 10 / 100)) = 53.97 EUR.
    const line = await sys().create(QUOTE_LINE, { values: valuesOf(QUOTE_LINE, 'priced') });
    expect(line.values[fieldId(QUOTE_LINE, 'amount')]).toEqual(EUR(5397));
  }, 30_000);
});

// ---------- products and the company's invoicing fields (step T15IS01a) ----------

describe('product', () => {
  const PRODUCT = doc.objects.find((o) => o.kind === 'record_type' && o.key === 'product')
    ?.id as string;
  const UNIT_PRICE = fieldId(PRODUCT, 'unit_price');
  const CODE = fieldId(PRODUCT, 'code');
  const NAME = fieldId(PRODUCT, 'name');
  const COUNTRY = fieldId(COMPANY, 'country');
  const COMPANY_NAME = fieldId(COMPANY, 'name');

  let tenant: TestTenant;
  let db: TenantDb;
  let n = 0;

  const sys = (actor = OTHER): RecordStore =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(actor) });
  const as = (role: RoleKey): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy: buildAccessPolicy([roleOf(role)], { id: USER }),
      actor: actorOf(USER),
    });
  const valuesOf = (mark: string): Values => ({
    [NAME]: mark,
    [CODE]: `code ${mark}`,
    [fieldId(PRODUCT, 'description')]: 'a product',
    [UNIT_PRICE]: { amount: 1999, currency: 'EUR' },
    [fieldId(PRODUCT, 'unit')]: 'HUR',
    [fieldId(PRODUCT, 'tax_code')]: 'S',
    [fieldId(PRODUCT, 'kind')]: 'service',
    [fieldId(PRODUCT, 'active')]: true,
  });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    // As the publish does: the `unique` mark of `code` gets its state row and is built.
    for (const job of await reconcileFieldSettings({ db, schema })) {
      if (job.fieldId !== CODE) continue;
      while ((await buildUniqueKeys({ db, schema }, { fieldId: CODE, limit: 500 })).more);
    }
  }, 30_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('has its ids, keys, field types and options, and the company its seven fields', () => {
    expect(objectById(PRODUCT).body).toEqual({
      name: { en: 'Product' },
      pluralName: { en: 'Products' },
      storage: 'json',
      labelFieldId: NAME,
    });
    const fieldsOf = (typeId: string) =>
      doc.objects
        .filter((o) => o.kind === 'field' && (o.body as { typeId: string }).typeId === typeId)
        .map((o) => ({ key: o.key, body: o.body as Record<string, unknown> & { order: number } }))
        .sort((a, b) => a.body.order - b.body.order);
    const shape = (typeId: string) =>
      fieldsOf(typeId).map((f) => [
        f.key,
        f.body.type,
        f.body.required === true,
        f.body.unique === true,
      ]);
    expect(shape(PRODUCT)).toEqual([
      ['name', 'text', true, false],
      ['code', 'text', false, true],
      ['description', 'longText', false, false],
      ['unit_price', 'money', false, false],
      ['unit', 'choice', false, false],
      ['tax_code', 'text', false, false],
      ['kind', 'choice', false, false],
      ['active', 'boolean', false, false],
    ]);
    expect(shape(COMPANY).slice(8)).toEqual([
      ['vat_number', 'text', false, false],
      ['registration_number', 'text', false, false],
      ['country', 'text', false, false],
      ['billing_address', 'longText', false, false],
      ['billing_email', 'email', false, false],
      ['peppol_id', 'text', false, false],
      ['payment_terms_days', 'number', false, false],
    ]);
    const options = (key: string) =>
      (
        objectById(fieldId(PRODUCT, key)).body as {
          options: { id: string; label: { en: string } }[];
        }
      ).options.map((o) => [o.id, o.label.en]);
    expect(options('unit')).toEqual([
      ['C62', 'Piece'],
      ['HUR', 'Hour'],
      ['DAY', 'Day'],
      ['MON', 'Month'],
      ['KGM', 'Kilogram'],
      ['MTR', 'Metre'],
      ['LTR', 'Litre'],
      ['KWH', 'Kilowatt hour'],
    ]);
    expect(options('kind')).toEqual([
      ['goods', 'Goods'],
      ['service', 'Service'],
    ]);
  });

  it('lets admin do all, sales and viewer only read; viewer gets no unit price', async () => {
    for (const role of ROLE_KEYS) {
      const may = role === 'admin';
      const attempt = async (work: () => Promise<unknown>) => {
        try {
          await work();
          return 'done';
        } catch (e) {
          return refusal(e);
        }
      };
      n += 1;
      const record = await sys().create(PRODUCT, { values: valuesOf(`${role} ${n}`) });
      const store = as(role);
      const row = await store.get(PRODUCT, record.id);
      const seen = Object.keys(record.values).filter(
        (id) => role !== 'viewer' || id !== UNIT_PRICE,
      );
      expect(Object.keys(row.values).sort(), `${role} reads`).toEqual(seen.sort());
      expect(UNIT_PRICE in row.values, `${role} price`).toBe(role !== 'viewer');
      const page = await store.list({ typeId: PRODUCT });
      expect(page.rows.map((r) => r.id)).toContain(record.id);
      expect(page.rows.every((r) => UNIT_PRICE in r.values === (role !== 'viewer'))).toBe(true);

      expect(
        await attempt(() => store.create(PRODUCT, { values: valuesOf(`${role} made`) })),
        `${role} creates`,
      ).toBe(may ? 'done' : 'forbidden');
      expect(
        await attempt(() =>
          store.update(PRODUCT, record.id, {
            expectedVersion: record.version,
            values: { [NAME]: `${role} saved` },
          }),
        ),
        `${role} updates`,
      ).toBe(may ? 'done' : 'forbidden');
      const now = await sys().get(PRODUCT, record.id);
      expect(now.values[NAME]).toBe(may ? `${role} saved` : record.values[NAME]);
      expect(
        await attempt(() => store.remove(PRODUCT, record.id, { expectedVersion: now.version })),
        `${role} deletes`,
      ).toBe(may ? 'done' : 'forbidden');
    }
  }, 30_000);

  it('keeps the code unique', async () => {
    const values = (code: string) => ({ [NAME]: 'Twin', [CODE]: code });
    await sys().create(PRODUCT, { values: values('AB-1') });
    for (const code of ['AB-1', 'ab-1']) {
      await expect(sys().create(PRODUCT, { values: values(code) })).rejects.toMatchObject({
        issues: [{ path: CODE, code: 'not_unique' }],
      });
    }
    await sys().create(PRODUCT, { values: values('AB-2') });
  });

  it('takes a blank country or two capital letters, and nothing else', async () => {
    const rule = (objectById(COMPANY).body as { rules: { id: string; message: unknown }[] }).rules;
    expect(rule.map((r) => r.message)).toEqual([
      { en: 'Use the two-letter country code, for example SE' },
    ]);
    const refused = [{ path: COUNTRY, code: 'rule_failed', ruleId: rule[0]?.id }];
    for (const country of ['se', 'Se', 'sE', 'SWE', 'S', 'S1', '12', 'S-']) {
      const made = sys().create(COMPANY, {
        values: { [COMPANY_NAME]: country, [COUNTRY]: country },
      });
      await expect(made, country).rejects.toBeInstanceOf(ValidationError);
      await expect(made, country).rejects.toMatchObject({ issues: refused });
    }
    for (const country of ['SE', 'DE', '', null]) {
      const made = await sys().create(COMPANY, {
        values: { [COMPANY_NAME]: `ok ${country}`, [COUNTRY]: country },
      });
      expect(made.values[COUNTRY] ?? '', String(country)).toBe(country ?? '');
    }
    // A company without a country, as each one is after the upgrade, is saved as before.
    const old = await sys().create(COMPANY, { values: { [COMPANY_NAME]: 'Before' } });
    const saved = await sys().update(COMPANY, old.id, {
      expectedVersion: old.version,
      values: { [COMPANY_NAME]: 'After' },
    });
    await expect(
      sys().update(COMPANY, old.id, {
        expectedVersion: saved.version,
        values: { [COUNTRY]: 'se' },
      }),
    ).rejects.toMatchObject({ issues: refused });
  });
});

// ---------- invoices, their lines and their tax rows (step T15IS01b) ----------

describe('invoice types', () => {
  const TABLES = {
    invoice: 'rt_invoice',
    invoice_line: 'rt_invoice_line',
    invoice_tax: 'rt_invoice_tax',
  } as const;
  type Key = keyof typeof TABLES;
  const KEYS = Object.keys(TABLES) as Key[];
  const idOf = (key: string): string => {
    const found = doc.objects.find((o) => o.kind === 'record_type' && o.key === key);
    if (!found) throw new Error(`the CRM template has no type ${key}`);
    return found.id;
  };
  const bodiesOf = (key: Key) =>
    doc.objects
      .filter((o) => o.kind === 'field' && (o.body as { typeId: string }).typeId === idOf(key))
      .map((o) => ({ key: o.key, body: o.body as Record<string, unknown> & { order: number } }))
      .sort((a, b) => a.body.order - b.body.order);

  let tenant: TestTenant;
  let db: TenantDb;
  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  }, 30_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('stand on their tables, each found by its table, and the stack has no issue', () => {
    expect(stackIssues(stack)).toEqual([]);
    for (const key of KEYS) {
      const type = documentTypeOf(schema, TABLES[key]);
      expect([type?.id, type?.key, type?.storage], key).toEqual([idOf(key), key, 'table']);
    }
    const label = (key: Key) => {
      const { labelFieldId, ...body } = objectById(idOf(key)).body as { labelFieldId: string };
      return [objectById(labelFieldId).key, body];
    };
    expect(KEYS.map(label)).toEqual([
      [
        'number',
        {
          name: { en: 'Invoice' },
          pluralName: { en: 'Invoices' },
          storage: 'table',
          table: 'rt_invoice',
        },
      ],
      [
        'description',
        {
          name: { en: 'Invoice line' },
          pluralName: { en: 'Invoice lines' },
          storage: 'table',
          table: 'rt_invoice_line',
        },
      ],
      [
        'tax_code',
        {
          name: { en: 'Invoice tax row' },
          pluralName: { en: 'Invoice tax rows' },
          storage: 'table',
          table: 'rt_invoice_tax',
        },
      ],
    ]);
  });

  it.each(KEYS)('%s maps every column of its table by one field of a fitting kind', (key) => {
    const table = typedTable(TABLES[key]);
    const type = typeOf(idOf(key));
    const columns = Object.entries(table?.columns ?? {});
    expect(columns.length).toBeGreaterThan(0);
    for (const [column, declared] of columns) {
      const fields = type.fields.filter((f) => f.column === column);
      expect(fields, column).toHaveLength(1);
      const field = fieldOfColumn(type, column);
      expect(field, column).toBe(fields[0]);
      expect(columnKindOf(field?.type ?? 'text'), column).toBe(declared.kind);
      if (declared.system) {
        expect(field?.computed, column).toBeUndefined();
        expect(field?.defaultValue, column).toBeUndefined();
      }
    }
    // No field without a column: nothing of an invoice is kept in `extra`.
    expect(type.fields.map((f) => f.column).sort()).toEqual(columns.map(([c]) => c).sort());
    if (key === 'invoice_line') {
      expect(fieldOfColumn(type, 'posted_tax_code')).toMatchObject({
        key: 'posted_tax_code',
        type: 'text',
      });
    }
  });

  it('have the keys, types, targets and defaults of the design', () => {
    const shape = (key: Key) =>
      bodiesOf(key).map((f, i) => {
        expect(f.body.order, f.key).toBe((i + 1) * 10);
        expect(Object.keys(f.body.name as object), f.key).toEqual(['en']);
        const more = [
          f.body.column === f.key ? '' : String(f.body.column),
          f.body.required === true ? 'required' : '',
          f.body.indexed === true ? 'indexed' : '',
          f.body.targetTypeId === undefined ? '' : objectById(String(f.body.targetTypeId)).key,
          String(f.body.onDelete ?? ''),
          (f.body.defaultValue as { formula: string } | undefined)?.formula ?? '',
        ].filter(Boolean);
        return [f.key, f.body.type, ...more].join(' ');
      });
    expect(shape('invoice')).toEqual([
      'number text',
      'kind choice',
      'status choice',
      'legal_entity legalEntity legal_entity_id required',
      'customer reference customer_id indexed company',
      'credits reference credits_id indexed invoice',
      'issue_date date TODAY()',
      'delivery_date date',
      'due_date date',
      'currency text',
      'buyer_reference text',
      'order_reference text',
      'note longText',
      'buyer_name text',
      'buyer_vat_number text',
      'buyer_registration_number text',
      'buyer_country text',
      'buyer_peppol_id text',
      'buyer_address longText',
      'buyer_email email',
      'seller_name text',
      'seller_vat_number text',
      'seller_registration_number text',
      'seller_country text',
      'seller_peppol_id text',
      'payment_account text',
      'payment_reference text',
      'seller_address longText',
      'exchange_rate number',
      'net_total money',
      'tax_total money',
      'total money',
      'net_total_base money',
      'tax_total_base money',
      'total_base money',
      'paid_amount money',
      'credited_amount money',
      'open_amount money',
      'payment_state choice',
      'render_state choice',
      'delivery_state choice',
      'posted_at dateTime',
      'posted_by user',
    ]);
    expect(shape('invoice_line')).toEqual([
      'invoice reference invoice_id required indexed invoice cascade',
      'position number',
      'product reference product_id product',
      'description text required',
      'quantity number required',
      'unit choice',
      'unit_price money required',
      'discount_percent number',
      'tax_code text',
      'supply choice "services"',
      'net_amount money',
      'net_base money',
      'tax_category text',
      'tax_rate number',
      'posted_tax_code text',
    ]);
    expect(shape('invoice_tax')).toEqual([
      'invoice reference invoice_id indexed invoice cascade',
      'tax_code text',
      'category text',
      'rate number',
      'taxable money',
      'tax money',
      'taxable_base money',
      'tax_base money',
      'exemption_code text',
      'exemption_text longText',
    ]);
  });

  it('number an invoice when it is posted: per company, by the year of its issue date', () => {
    const numbered = KEYS.flatMap((key) =>
      typeOf(idOf(key)).fields.flatMap((f) => (f.autoNumber ? [[f.key, f.autoNumber]] : [])),
    );
    const f = (key: string) => fieldId(idOf('invoice'), key);
    expect(numbered).toEqual([
      [
        'number',
        {
          pattern: 'INV-{FY}-{seq:6}',
          perFieldId: f('legal_entity'),
          dateFieldId: f('issue_date'),
          at: 'post',
        },
      ],
    ]);
  });

  it('offer exactly the options the checks of the tables take, units as on a product', async () => {
    const options = (id: string) =>
      (objectById(id).body as { options: { id: string; label: { en: string } }[] }).options;
    const checks = await db.read((tx) =>
      tx.query<{ name: string; def: string }>(
        `select conname::text as name, pg_get_constraintdef(oid) as def from pg_constraint
          where contype = 'c' and conrelid in ('tenant.rt_invoice'::regclass,
            'tenant.rt_invoice_line'::regclass, 'tenant.rt_invoice_tax'::regclass)`,
      ),
    );
    let seen = 0;
    for (const key of KEYS) {
      for (const f of typeOf(idOf(key)).fields.filter((x) => x.type === 'choice')) {
        const check = checks.find((c) => c.name === `${TABLES[key]}_${f.column}_check`);
        const allowed = [...(check?.def ?? '').matchAll(/'([^']+)'::text/g)].map((m) => m[1]);
        expect(allowed.length, f.key).toBeGreaterThan(1);
        expect(
          options(f.id).map((o) => o.id),
          f.key,
        ).toEqual(allowed);
        seen += 1;
      }
    }
    expect(seen).toBe(7);
    expect(options(fieldId(idOf('invoice_line'), 'unit'))).toEqual(
      options(fieldId(idOf('product'), 'unit')),
    );
  });

  it('take a draft with a line: no number yet, the issue date of today, the services default', async () => {
    const store = createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(USER) });
    const entity = await ensureDefaultEntity(db, actorOf(USER), {
      name: 'Harbour AB',
      baseCurrency: 'SEK',
    });
    const INVOICE = idOf('invoice');
    const LINE = idOf('invoice_line');
    const f = (key: string) => fieldId(INVOICE, key);
    const l = (key: string) => fieldId(LINE, key);
    const company = await store.create(COMPANY, { values: { [fieldId(COMPANY, 'name')]: 'Acme' } });
    const before = new Date().toISOString().slice(0, 10);
    const made = await store.create(INVOICE, {
      values: {
        [f('legal_entity')]: entity.id,
        [f('customer')]: company.id,
        [f('currency')]: 'SEK',
        // The system's own: a sent number, status or total is dropped.
        [f('number')]: 'INV-1',
        [f('status')]: 'posted',
        [f('total')]: { amount: 1, currency: 'SEK' },
      },
    });
    const after = new Date().toISOString().slice(0, 10);
    const invoice = await store.get(INVOICE, made.id);
    expect(invoice.values[f('number')] ?? null).toBeNull();
    expect(invoice.values[f('total')] ?? null).toBeNull();
    expect(invoice.values).toMatchObject({
      [f('kind')]: 'invoice',
      [f('status')]: 'draft',
      [f('legal_entity')]: entity.id,
      [f('customer')]: company.id,
    });
    expect([before, after]).toContain(invoice.values[f('issue_date')]);
    expect(invoice.values[f('due_date')] ?? null).toBeNull();

    const line = await store.create(LINE, {
      values: {
        [l('invoice')]: invoice.id,
        [l('description')]: 'Work',
        [l('quantity')]: 2,
        [l('unit')]: 'HUR',
        [l('unit_price')]: { amount: 95000, currency: 'SEK' },
      },
    });
    const kept = await store.get(LINE, line.id);
    expect(kept.values).toMatchObject({
      [l('invoice')]: invoice.id,
      [l('description')]: 'Work',
      [l('quantity')]: 2,
      [l('unit')]: 'HUR',
      [l('unit_price')]: { amount: 95000, currency: 'SEK' },
      [l('supply')]: 'services',
    });
    for (const key of ['net_amount', 'tax_category', 'tax_rate', 'posted_tax_code']) {
      expect(kept.values[l(key)] ?? null, key).toBeNull();
    }
    // The tax rows are the system's alone.
    await expect(
      store.create(idOf('invoice_tax'), {
        values: { [fieldId(idOf('invoice_tax'), 'invoice')]: invoice.id },
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  }, 30_000);
});
