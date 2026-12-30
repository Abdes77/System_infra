// The CRM template's quotes, quote lines and interactions (step T10DS01; docs/design/part-10.md
// 2.30, 2.31, 4.5 and 5 "T10D"). Reads `templates/crm` as `pnpm seed:templates` does and proves:
// 1. the template opens and its stack has no issue; 2. every formula plans, with the modes of
// design 2.31; 3. the three types have the fixed ids, keys and field options; 4. each CRM role
// answers on `quote`, `quote_line` and `interaction` exactly as on `deal`, run for real through
// the record store with `buildAccessPolicy`, and `viewer` sees no money field of the new types as
// it sees no deal amount.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type ConfigDoc,
  type ConfigObject,
  type ConfigStack,
  effectiveConfig,
  parseConfigDoc,
  stackIssues,
  toSchemaView,
} from '@erp/config';
import { commitChange, ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { buildAccessPolicy, covers, type RoleDef } from '@erp/permissions';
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
import { lockDocument, systemPolicy, writeSystemColumns } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { inTenant } from '../../db/test/contract/support.ts';
import { documentWrite, must, OK, postOutcome } from '../../db/test/documents/support.ts';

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
/**
 * A line on a quote of another user (chain F repair F3): the lines of a quote follow the quote, so
 * `sales` writes none there, not even a line of their own; reading and the other roles are as on
 * a deal.
 */
const LINE_ON_ANOTHER_QUOTE: Record<RoleKey, Record<Op, Outcome>> = {
  ...DEAL_ANSWERS,
  sales: {
    ...DEAL_ANSWERS.sales,
    'create a record': 'forbidden',
    'update an own record': 'forbidden',
    'delete an own record': 'forbidden',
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
  /** The quote a new line is put on: another user's (`quote`) or the caller's own (`ownQuote`). */
  let lineQuote: 'quote' | 'ownQuote' = 'quote';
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
          [f('quote')]: shared[lineQuote],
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
    shared.ownQuote = (
      await sys(USER).create(QUOTE, { values: valuesOf(QUOTE, 'the own quote') })
    ).id;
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
    // A line is on a quote of the caller's own here; one on another user's quote is the next case.
    lineQuote = 'ownQuote';
    try {
      for (const role of ROLE_KEYS) {
        for (const [key, typeId] of Object.entries(NEW_TYPES)) {
          for (const op of OPS) {
            expect(await observe(role, typeId, op), `${role}: ${op} (${key})`).toBe(
              DEAL_ANSWERS[role][op],
            );
          }
        }
      }
    } finally {
      lineQuote = 'quote';
    }
  }, 60_000);

  it('a line on another user’s quote: sales writes none there, the other roles as on deal', async () => {
    expect(lineQuote).toBe('quote');
    for (const role of ROLE_KEYS) {
      for (const op of OPS) {
        expect(await observe(role, QUOTE_LINE, op), `${role}: ${op} (line on another quote)`).toBe(
          LINE_ON_ANOTHER_QUOTE[role][op],
        );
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
    [fieldId(PRODUCT, 'tax_class')]: 'general-services',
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

  it('has its ids, keys, field types and options, and the company its invoicing fields', () => {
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
      ['tax_class', 'choice', false, false],
    ]);
    expect(shape(COMPANY).slice(8)).toEqual([
      ['vat_number', 'text', false, false],
      ['registration_number', 'text', false, false],
      ['country', 'text', false, false],
      ['billing_address', 'longText', false, false],
      ['billing_email', 'email', false, false],
      ['peppol_id', 'text', false, false],
      ['payment_terms_days', 'number', false, false],
      ['address_line1', 'text', false, false],
      ['city', 'text', false, false],
      ['region', 'text', false, false],
      ['postal_code', 'text', false, false],
      ['tax_exempt', 'boolean', false, false],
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

  it('offers the tax classes of the country packs, and none is chosen for a person', async () => {
    const packs = fileURLToPath(new URL('../../country-packs/packs', import.meta.url));
    const classes = readdirSync(packs).flatMap((pack) => {
      const tax = JSON.parse(readFileSync(join(packs, pack, 'tax.json'), 'utf8')) as {
        taxClasses?: { id: string; label: { en: string } }[];
      };
      return (tax.taxClasses ?? []).map(({ id, label }) => ({ id, label }));
    });
    expect(classes.length).toBeGreaterThan(1);
    const taxClass = fieldId(PRODUCT, 'tax_class');
    const body = objectById(taxClass).body as Record<string, unknown>;
    expect(body.options).toEqual(classes);
    expect(body).not.toHaveProperty('defaultValue');
    // The case below reads a price in every product of this tenant.
    const price = { [UNIT_PRICE]: { amount: 1999, currency: 'EUR' } };
    const plain = await sys().create(PRODUCT, { values: { [NAME]: 'No class', ...price } });
    expect(plain.values[taxClass] ?? null).toBeNull();
    for (const { id } of classes) {
      const made = await sys().create(PRODUCT, {
        values: { [NAME]: id, ...price, [taxClass]: id },
      });
      expect(made.values[taxClass]).toBe(id);
    }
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
  /** The fields of US sales tax on the three types (T15US05). */
  const US_TAX_FIELDS = new Set([
    ...['buyer_line1', 'buyer_city', 'buyer_region', 'buyer_postal_code', 'tax_state'],
    ...['tax_calculation_ref', 'tax_account_ref', 'tax_transaction_ref', 'credits_line', 'line'],
    ...['jurisdiction_level', 'jurisdiction_region', 'jurisdiction_name', 'jurisdiction_code'],
    'taxability_reason',
  ]);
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
    const all = Object.entries(table?.columns ?? {});
    // Columns of T15DS08b no field maps yet (T15IS16b maps `service_place`), each optional.
    const unmapped = key === 'invoice_line' ? ['service_place'] : [];
    for (const column of unmapped) {
      expect(table?.columns[column]?.optional, column).toBe(true);
      expect(fieldOfColumn(type, column), column).toBeNull();
    }
    const columns = all.filter(([column]) => !unmapped.includes(column));
    expect(columns).toHaveLength(all.length - unmapped.length);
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
      'buyer_line1 text',
      'buyer_city text',
      'buyer_region text',
      'buyer_postal_code text',
      'tax_state choice',
      'tax_calculation_ref text',
      'tax_account_ref text',
      'tax_transaction_ref text',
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
      'credits_line reference credits_line_id invoice_line',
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
      'line reference line_id invoice_line',
      'jurisdiction_level choice',
      'jurisdiction_region text',
      'jurisdiction_name text',
      'jurisdiction_code text',
      'taxability_reason text',
    ]);
  });

  it('keep their ids for good, and name each field and option for what it holds', () => {
    // An upgrade knows an object by its id: another id would be another field, without its values.
    const PREFIX = '01a2a4c9-29a';
    // The fields of US sales tax (T15US05), which came later.
    const US_TAX_PREFIX = '01a2aeb5-e9';
    const fixed = (key: Key) =>
      [
        objectById(idOf(key)),
        ...bodiesOf(key).map((f) => objectById(fieldId(idOf(key), f.key))),
      ].map((o) => {
        const prefix = US_TAX_FIELDS.has(o.key) && o.kind === 'field' ? US_TAX_PREFIX : PREFIX;
        expect(o.id.startsWith(prefix), o.key).toBe(true);
        const name = (o.body as { name: { en: string } }).name.en;
        return `${o.id.slice(prefix.length)} ${o.kind === 'field' ? o.key : 'type'}: ${name}`;
      });
    expect(fixed('invoice')).toEqual([
      '4-74a2-b780-eafb8b022a24 type: Invoice',
      '4-74a5-9104-b8db567a1f06 number: Number',
      '4-74a6-b692-62f43a09ee5d kind: Kind',
      '4-74a7-afc7-fadcfe15713b status: Status',
      '4-74a8-8c4a-e8acf8545d5a legal_entity: Company',
      '4-74a9-a540-02ab6dc8a5a9 customer: Customer',
      '4-74aa-a555-41de62625c19 credits: Credits invoice',
      '5-777e-b7a1-f03194161b72 issue_date: Issue date',
      '5-777f-a30f-34de4afab5ba delivery_date: Delivery date',
      '5-7780-952d-a98a3c178610 due_date: Due date',
      '5-7781-8592-b2756ac3a9b2 currency: Currency',
      '5-7782-a1b2-0f316c36a41a buyer_reference: Buyer reference',
      '5-7783-b0d2-312550443200 order_reference: Order reference',
      '5-7784-83c8-98767ba6742b note: Note',
      '5-7785-9c2b-f8c4d94e0dbc buyer_name: Buyer name',
      '5-7786-b1f2-cf88ddd0bbd1 buyer_vat_number: Buyer VAT number',
      '5-7787-9773-27d81ffc5c4b buyer_registration_number: Buyer registration number',
      '5-7788-aa59-590a9321c882 buyer_country: Buyer country',
      '5-7789-86f5-44225fa2ac5d buyer_peppol_id: Buyer Peppol ID',
      '5-778a-a04a-fe8044cb691e buyer_address: Buyer address',
      '5-778b-86e8-8e342d3b6009 buyer_email: Buyer email',
      '5-778c-a86c-c36373aa7fca seller_name: Seller name',
      '5-778d-9284-1193a42f8f11 seller_vat_number: Seller VAT number',
      '5-778e-8671-058fd4e79c86 seller_registration_number: Seller registration number',
      '5-778f-bf42-92fba0a1398d seller_country: Seller country',
      '5-7790-8959-2c09d1855352 seller_peppol_id: Seller Peppol ID',
      '5-7791-99d9-20c5822facc1 payment_account: Payment account',
      '5-7792-9cc9-0ca856b68658 payment_reference: Payment reference',
      '5-7793-85da-fb0b33a2be7b seller_address: Seller address',
      '5-7794-a43f-6c71f9daddc3 exchange_rate: Exchange rate',
      '5-7795-89e7-b89b67c90a76 net_total: Net total',
      '5-7796-83c4-582bd2005703 tax_total: Tax total',
      '5-7797-a093-0ddd13e54653 total: Total',
      '5-7798-811f-5c7825726ed0 net_total_base: Net total in base currency',
      '5-7799-95cb-c01efd72a9d4 tax_total_base: Tax total in base currency',
      '5-779a-adbb-5dda4287722b total_base: Total in base currency',
      '5-779b-8756-5da516f6b16a paid_amount: Paid amount',
      '5-779c-9636-2a010f1d9abd credited_amount: Credited amount',
      '5-779d-a3c4-f2b9d02da91d open_amount: Open amount',
      '5-779e-8c66-3c7ed30eecbb payment_state: Payment state',
      '5-779f-8d60-e53455d14525 render_state: File state',
      '5-77a0-bd6f-dd3382fe093b delivery_state: Delivery state',
      '5-77a1-93c9-0af390577799 posted_at: Posted at',
      '5-77a2-a0db-781ceda8c68d posted_by: Posted by',
      'b0-7376-af51-7dfc6c142027 buyer_line1: Ship-to address line 1',
      'b0-7377-a7c7-ab46334c5767 buyer_city: Ship-to city',
      'b1-743c-98d1-01ade9c68e43 buyer_region: Ship-to state or region',
      'b1-743d-82c9-2327ab334479 buyer_postal_code: Ship-to postal code',
      'b1-743e-8628-c4a4ba4fa8b6 tax_state: Tax state',
      'b1-743f-b338-0e264ffe1e51 tax_calculation_ref: Tax calculation reference',
      'b1-7440-877b-a3cc4bf30bc6 tax_account_ref: Tax account reference',
      'b1-7441-9108-e89a51637be9 tax_transaction_ref: Tax transaction reference',
    ]);
    expect(fixed('invoice_line')).toEqual([
      '4-74a3-8200-19f8b537aca8 type: Invoice line',
      '5-77a3-8120-f82fc5ea5637 invoice: Invoice',
      '5-77a4-8010-4d7a62e0d38d position: Position',
      '5-77a5-b4f2-bff4071eda1b product: Product',
      '5-77a6-9195-6b82addb88d8 description: Description',
      '5-77a7-9efe-560b2f13de0e quantity: Quantity',
      '5-77a8-b637-092e40462876 unit: Unit',
      '5-77a9-8456-4af85f47fb8b unit_price: Unit price',
      '5-77aa-a1db-55e2d60bb2d3 discount_percent: Discount (%)',
      '5-77ab-96ab-9c014bab34f0 tax_code: Tax code',
      '5-77ac-84d8-5d43af52f275 supply: Supply',
      '5-77ad-b82c-37f0b3eef1db net_amount: Net amount',
      '5-77ae-a9ec-f3920a6e352e net_base: Net amount in base currency',
      '5-77af-8f7a-3c5cb2bd45e9 tax_category: Tax category',
      '5-77b0-b832-89f59a9fbc07 tax_rate: Tax rate (%)',
      '5-77b1-9208-56f477e2f9dd posted_tax_code: Tax code used',
      'b3-7235-a137-3a4f6b5c83cb credits_line: Credits line',
    ]);
    expect(fixed('invoice_tax')).toEqual([
      '4-74a4-8390-8472b4460e50 type: Invoice tax row',
      '5-77b2-9337-ab8500da4e12 invoice: Invoice',
      '5-77b3-a71c-cb0659d6a1db tax_code: Tax code',
      '5-77b4-bb5c-7de759d6c94c category: Tax category',
      '5-77b5-8d76-d0846de8618b rate: Tax rate (%)',
      '5-77b6-867b-67faa6abb1f4 taxable: Taxable amount',
      '5-77b7-ad1d-f1d38bb921ce tax: Tax',
      '5-77b8-a63f-83990f9f7e73 taxable_base: Taxable amount in base currency',
      '5-77b9-8426-5d43e42e26bf tax_base: Tax in base currency',
      '5-77ba-a4fe-95e412a14729 exemption_code: Exemption code',
      '5-77bb-98c5-99f2653fb000 exemption_text: Exemption text',
      'b4-759a-84fe-2768cdee437d line: Invoice line',
      'b4-759b-9a3d-aabe0f003dd8 jurisdiction_level: Jurisdiction level',
      'b4-759c-bc7b-4e6774ab1852 jurisdiction_region: Jurisdiction region',
      'b4-759d-8430-faee357ddb52 jurisdiction_name: Jurisdiction',
      'b4-759e-bb6d-bfd9962b4860 jurisdiction_code: Jurisdiction code',
      'b4-759f-bfab-fba56d5c0fb4 taxability_reason: Taxability reason',
    ]);
    // The units are held to those of a product below.
    const labels = KEYS.flatMap((key) =>
      bodiesOf(key).flatMap((f) => {
        const options = f.body.options as { label: { en: string } }[] | undefined;
        if (options === undefined || f.key === 'unit') return [];
        return [[f.key, options.map((o) => o.label.en).join(', ')]];
      }),
    );
    expect(labels).toEqual([
      ['kind', 'Invoice, Credit note'],
      ['status', 'Draft, Posted, Reversed'],
      ['payment_state', 'Open, Partly paid, Paid'],
      ['render_state', 'Pending, Done, Failed'],
      ['delivery_state', 'Sending, Sent, Delivered, Failed'],
      ['tax_state', 'None, Waiting, Failed'],
      ['supply', 'Goods, Services'],
      ['jurisdiction_level', 'Country, State, County, City, District'],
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
    expect(seen).toBe(9);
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

// ---------- US sales tax: the fields of migration 1540 (step T15US05) ----------

describe('invoice types and US sales tax', () => {
  const idOf = (key: string): string => {
    const found = doc.objects.find((o) => o.kind === 'record_type' && o.key === key);
    if (!found) throw new Error(`the CRM template has no type ${key}`);
    return found.id;
  };
  const [INVOICE, LINE] = [idOf('invoice'), idOf('invoice_line')];
  const f = (key: string) => fieldId(INVOICE, key);
  const l = (key: string) => fieldId(LINE, key);
  /** The template as T15I left it: a tenant that installed it has none of the new fields. */
  const older = (() => {
    const mine = new Set(
      doc.objects.filter((o) => o.id.startsWith('01a2aeb5-e9')).map((o) => o.id),
    );
    expect(mine.size).toBe(21);
    const kept = { ...doc, objects: doc.objects.filter((o) => !mine.has(o.id)) };
    const before: ConfigStack = { ...stack, layers: [{ ...stack.layers[0], doc: kept } as never] };
    return { stack: before, schema: toSchemaView(effectiveConfig(before)) };
  })();

  let tenant: TestTenant;
  let db: TenantDb;
  let entity = '';
  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    entity = (
      await ensureDefaultEntity(db, actorOf(USER), { name: 'Harbour Inc', baseCurrency: 'USD' })
    ).id;
  }, 30_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const storeOf = (view: SchemaView) =>
    createRecordStore({ db, schema: view, policy: systemPolicy(), actor: actorOf(USER) });
  const draftOf = (view: SchemaView, more: Values = {}) =>
    storeOf(view).create(INVOICE, {
      values: { [f('legal_entity')]: entity, [f('issue_date')]: '2026-03-15', ...more },
    });
  /** `writeSystemColumns` in a change of its own, as the posting writes. */
  const write = (view: SchemaView, typeId: string, id: string, values: Values) =>
    commitChange(db, {
      actor: actorOf(USER),
      action: 'test.system',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const c = { tx, schema: view, actor: actorOf(USER) };
        if (typeId === INVOICE) await lockDocument(c, INVOICE, id);
        return writeSystemColumns(c, typeId, id, values);
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.system', payload: {} }],
    });
  const posting = (): Values => ({
    [f('status')]: 'posted',
    [f('number')]: `INV-${newId()}`,
    [f('posted_at')]: '2026-03-15T10:00:00.000Z',
    [f('posted_by')]: USER,
  });
  const lineOf = (view: SchemaView, invoice: string) =>
    storeOf(view).create(LINE, {
      values: {
        [l('invoice')]: invoice,
        [l('description')]: 'Work',
        [l('quantity')]: 1,
        [l('unit_price')]: { amount: 10_000, currency: 'USD' },
      },
    });

  it('the version before them has no issue, and its drafts are written and posted', async () => {
    expect(stackIssues(older.stack)).toEqual([]);
    for (const table of ['rt_invoice', 'rt_invoice_line', 'rt_invoice_tax']) {
      const type = documentTypeOf(older.schema, table);
      const columns = Object.entries(typedTable(table)?.columns ?? {});
      const unmapped = columns.filter(([name]) => !type?.fields.some((x) => x.column === name));
      expect(unmapped.length, table).toBeGreaterThan(0);
      for (const [name, column] of unmapped) expect(column.optional, name).toBe(true);
    }
    const draft = await draftOf(older.schema, { [f('note')]: 'Before' });
    const line = await lineOf(older.schema, draft.id);
    await write(older.schema, LINE, line.id, { [l('tax_category')]: 'S' });
    const posted = await write(older.schema, INVOICE, draft.id, posting());
    expect(posted.values).toMatchObject({ [f('status')]: 'posted', [f('note')]: 'Before' });
    // After the upgrade the same invoice has the default of the state, and nothing else.
    const now = await storeOf(schema).get(INVOICE, draft.id);
    expect(now.values[f('tax_state')]).toBe('none');
    for (const key of ['buyer_line1', 'tax_calculation_ref', 'tax_transaction_ref']) {
      expect(now.values[f(key)] ?? null, key).toBeNull();
    }
  }, 30_000);

  it('a person writes the ship-to, the system the rest, two of them after posting too', async () => {
    const shipTo: Values = {
      [f('buyer_line1')]: '1 Pine Street',
      [f('buyer_city')]: 'Seattle',
      [f('buyer_region')]: 'WA',
      [f('buyer_postal_code')]: '98101',
    };
    const draft = await draftOf(schema, {
      ...shipTo,
      // The system's own: what is sent is dropped.
      [f('tax_state')]: 'failed',
      [f('tax_calculation_ref')]: 'sent',
      [f('tax_account_ref')]: 'sent',
      [f('tax_transaction_ref')]: 'sent',
    });
    const store = storeOf(schema);
    const kept = await store.get(INVOICE, draft.id);
    expect(kept.values).toMatchObject({ ...shipTo, [f('tax_state')]: 'none' });
    for (const key of ['tax_calculation_ref', 'tax_account_ref', 'tax_transaction_ref']) {
      expect(kept.values[f(key)] ?? null, key).toBeNull();
    }
    const line = await lineOf(schema, draft.id);
    const other = await lineOf(schema, draft.id);
    await write(schema, LINE, line.id, { [l('credits_line')]: other.id });
    expect((await store.get(LINE, line.id)).values[l('credits_line')]).toBe(other.id);

    await write(schema, INVOICE, draft.id, { [f('tax_state')]: 'waiting' });
    await write(schema, INVOICE, draft.id, {
      ...posting(),
      [f('tax_state')]: 'none',
      [f('tax_calculation_ref')]: 'taxcalc_1',
      [f('tax_account_ref')]: 'acct_1',
    });
    const later = { [f('tax_transaction_ref')]: 'tax_1', [f('tax_state')]: 'failed' };
    expect((await write(schema, INVOICE, draft.id, later)).values).toMatchObject(later);
    for (const key of ['tax_calculation_ref', 'tax_account_ref']) {
      await expect(
        write(schema, INVOICE, draft.id, { [f(key)]: 'another' }),
        key,
      ).rejects.toBeInstanceOf(ValidationError);
    }
  }, 30_000);

  it('no role has a rule on a new field: who may edit an invoice edits the ship-to, a viewer reads it', async () => {
    const mine = doc.objects.filter((o) => o.id.startsWith('01a2aeb5-e9'));
    expect(mine).toHaveLength(21);
    for (const role of doc.objects.filter((o) => o.kind === 'role')) {
      const text = JSON.stringify(role.body);
      for (const field of mine) expect(text, `${role.key} ${field.key}`).not.toContain(field.id);
    }
    // None of them holds money, which is what the rules on fields hide.
    for (const field of mine) expect((field.body as { type: string }).type).not.toBe('money');
    const as = (role: RoleKey) =>
      createRecordStore({
        db,
        schema,
        policy: buildAccessPolicy([roleOf(role)], { id: USER }),
        actor: actorOf(USER),
      });
    const shipTo = { [f('buyer_city')]: 'Seattle', [f('buyer_region')]: 'WA' };
    const made = await as('sales').create(INVOICE, {
      values: { [f('legal_entity')]: entity, ...shipTo, [f('tax_state')]: 'failed' },
    });
    const seen = { ...shipTo, [f('tax_state')]: 'none' };
    for (const role of ROLE_KEYS) {
      expect((await as(role).get(INVOICE, made.id)).values, role).toMatchObject(seen);
    }
    const change = { expectedVersion: made.version, values: { [f('buyer_city')]: 'Tacoma' } };
    await expect(as('viewer').update(INVOICE, made.id, change)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const saved = await as('sales').update(INVOICE, made.id, change);
    expect(saved.values[f('buyer_city')]).toBe('Tacoma');
  }, 30_000);
});

// ---------- the roles on invoices, and who may post and pay (step T15IS14) ----------

describe('invoice roles', () => {
  const ROLES = ['admin', 'sales', 'viewer', 'finance'] as const;
  type Role = (typeof ROLES)[number];
  /** A member with no role stands beside the four. */
  type Who = Role | 'nobody';
  const WHO: readonly Who[] = [...ROLES, 'nobody'];
  const TYPES = ['invoice', 'invoice_line', 'invoice_tax', 'product'] as const;
  type Key = (typeof TYPES)[number];
  /** `approve` is a key no role names: it must never allow. */
  const ACTIONS = ['read', 'create', 'update', 'delete', 'post', 'pay', 'approve'] as const;
  type Action = (typeof ACTIONS)[number];
  /** `draft`: only while the invoice is a draft. */
  type Reach = 'all' | 'draft';
  const four = { read: 'all', create: 'all', update: 'all', delete: 'all' } as const;
  const read = { read: 'all' } as const;
  const bookkeeper = {
    invoice: { ...four, post: 'all', pay: 'all' },
    invoice_line: four,
    invoice_tax: read,
    product: four,
  } as const;
  /** Who may do what; what is not named here is refused. */
  const MAY: Record<Who, Record<Key, Partial<Record<Action, Reach>>>> = {
    admin: bookkeeper,
    finance: bookkeeper,
    sales: {
      invoice: { read: 'all', create: 'all', update: 'draft', delete: 'draft' },
      invoice_line: four,
      invoice_tax: read,
      product: read,
    },
    viewer: { invoice: read, invoice_line: read, invoice_tax: read, product: read },
    nobody: { invoice: {}, invoice_line: {}, invoice_tax: {}, product: {} },
  };

  const idOf = (key: string): string => {
    const found = doc.objects.find((o) => o.kind === 'record_type' && o.key === key);
    if (!found) throw new Error(`the CRM template has no type ${key}`);
    return found.id;
  };
  const f = (key: Key, field: string) => fieldId(idOf(key), field);
  const roleDef = (key: Role): RoleDef => {
    const found = doc.objects.find((o) => o.kind === 'role' && o.key === key);
    if (!found) throw new Error(`the CRM template has no role ${key}`);
    const body = found.body as { grants: RoleDef['grants']; rules: RoleDef['rules'] };
    return { id: found.id, grants: body.grants, rules: body.rules };
  };
  const EUR = (amount: number) => ({ amount, currency: 'EUR' });

  let tenant: TestTenant;
  let db: TenantDb;
  let entity = '';
  const sys = (): RecordStore =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(OTHER) });
  const as = (who: Who): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy: buildAccessPolicy(who === 'nobody' ? [] : [roleDef(who)], { id: USER }),
      actor: actorOf(USER),
    });

  const invoiceValues = (note: string): Values => ({
    [f('invoice', 'legal_entity')]: entity,
    [f('invoice', 'issue_date')]: '2026-03-15',
    [f('invoice', 'note')]: note,
  });
  const lineValues = (invoice: string, description: string): Values => ({
    [f('invoice_line', 'invoice')]: invoice,
    [f('invoice_line', 'description')]: description,
    [f('invoice_line', 'quantity')]: 2,
    [f('invoice_line', 'unit_price')]: EUR(1999),
  });
  const productValues = (name: string): Values => ({
    [f('product', 'name')]: name,
    [f('product', 'unit_price')]: EUR(1999),
  });

  /**
   * An invoice of another user with one line and one tax row; posted as the tests of the document
   * guards do, with a value in every money column of the invoice.
   */
  async function planted(state: 'draft' | 'posted') {
    const invoice = await sys().create(idOf('invoice'), { values: invoiceValues(state) });
    const line = await sys().create(idOf('invoice_line'), {
      values: lineValues(invoice.id, state),
    });
    const tax = newId();
    await inTenant(
      'admin',
      tenant.target,
      tenant.tenantId,
      async (c) => {
        const money = (table: string) =>
          Object.entries(typedTable(table)?.columns ?? {})
            .filter(([, column]) => column.kind === 'money')
            .map(([name]) => name);
        const set = (names: string[]) =>
          names.map((name) => `${name} = 4711, ${name}_currency = 'EUR'`).join(', ');
        await documentWrite(c, true);
        await must(
          c,
          `insert into tenant.rt_invoice_tax (tenant_id, id, type_id, invoice_id, tax_code)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'S')`,
          [tenant.tenantId, tax, idOf('invoice_tax'), invoice.id],
        );
        for (const [table, id, names] of [
          ['rt_invoice_tax', tax, money('rt_invoice_tax')],
          ['rt_invoice', invoice.id, money('rt_invoice')],
          [
            'rt_invoice_line',
            line.id,
            money('rt_invoice_line').filter((name) => name !== 'unit_price'),
          ],
        ] as const) {
          await must(c, `update tenant.${table} set ${set(names)} where id = $1::uuid`, [id]);
        }
        if (state === 'posted') expect(await postOutcome(c, invoice.id)).toBe(OK);
      },
      true,
    );
    return { invoice: invoice.id, invoice_line: line.id, invoice_tax: tax };
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    entity = (
      await ensureDefaultEntity(db, actorOf(OTHER), { name: 'Harbour AB', baseCurrency: 'EUR' })
    ).id;
  }, 30_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('name exactly these rules', () => {
    expect(
      doc.objects
        .filter((o) => o.kind === 'role')
        .map((o) => o.key)
        .sort(),
    ).toEqual([...ROLES].sort());
    const draft = {
      allow: true,
      when: {
        v: 1,
        root: { op: 'eq', left: { field: f('invoice', 'status') }, right: { value: 'draft' } },
      },
    };
    const rule = (reach: Reach) => (reach === 'draft' ? draft : { allow: true });
    for (const role of ROLES) {
      for (const key of TYPES) {
        const { fields, ...found } = roleDef(role).rules[idOf(key)] ?? {};
        const money = typeOf(idOf(key)).fields.filter((x) => x.type === 'money');
        expect(fields, `${role} on the fields of ${key}`).toEqual(
          role === 'viewer' ? Object.fromEntries(money.map((x) => [x.id, 'hidden'])) : undefined,
        );
        const { post, pay, ...actions } = Object.fromEntries(
          Object.entries(MAY[role][key]).map(([action, reach]) => [action, rule(reach)]),
        );
        const expected = post === undefined ? actions : { ...actions, actions: { post, pay } };
        expect(found, `${role} on ${key}`).toEqual(expected);
      }
    }
    // Only an admin holds a grant: with one, another role could raise its own rights.
    expect(Object.fromEntries(ROLES.map((role) => [role, roleDef(role).grants]))).toEqual({
      admin: { customize: true, manageMembers: true },
      sales: {},
      viewer: {},
      finance: {},
    });
    // The id is what a tenant's members hold: another one would take the role from all of them.
    const finance = roleDef('finance');
    expect(finance.id).toBe('01a2a4cb-9bbd-756c-842f-d7a32fd29a23');
    expect(doc.objects.find((o) => o.id === finance.id)?.body).toMatchObject({
      name: { en: 'Finance' },
    });
    // `finance` reads the customers and nothing else of the CRM.
    expect(Object.keys(finance.rules).sort()).toEqual(
      [...TYPES.map(idOf), COMPANY, CONTACT].sort(),
    );
    for (const id of [COMPANY, CONTACT]) {
      expect(finance.rules[id]).toEqual({ read: { allow: true } });
    }
  });

  it('an admin may hand out finance; sales, viewer and finance may not hand out admin', () => {
    expect(covers([roleDef('admin')], roleDef('finance'))).toEqual({ ok: true });
    for (const role of ['sales', 'viewer', 'finance'] as const) {
      expect(covers([roleDef(role)], roleDef('admin')).ok, role).toBe(false);
    }
    for (const role of ['sales', 'viewer'] as const) {
      expect(covers([roleDef(role)], roleDef('finance')).ok, role).toBe(false);
    }
  });

  it('answer every action of every type, on a draft and on a posted invoice', async () => {
    const product = await sys().create(idOf('product'), { values: productValues('Hour') });
    for (const state of ['draft', 'posted'] as const) {
      const ids = { ...(await planted(state)), product: product.id };
      for (const who of WHO) {
        const store = as(who);
        for (const key of TYPES) {
          for (const action of ACTIONS) {
            const reach = MAY[who][key][action];
            const at = `${who}: ${action} on ${key}, ${state}`;
            expect(await store.allows(idOf(key), action), `${at}, the type`).toBe(
              reach !== undefined,
            );
            // Nobody creates a record that is there; the type's answer above is the whole rule.
            if (action === 'create') continue;
            expect(await store.allows(idOf(key), action, ids[key]), at).toBe(
              reach === 'all' || (reach === 'draft' && state === 'draft'),
            );
          }
        }
      }
    }
  }, 60_000);

  /** What a write answered: `done`, `forbidden`, or the code of the first issue. */
  async function answer(work: () => Promise<unknown>): Promise<string> {
    try {
      await work();
      return 'done';
    } catch (e) {
      if (e instanceof ValidationError) return String(e.issues[0]?.code);
      return refusal(e);
    }
  }

  it.each(WHO)(
    '%s writes what the table says, and nothing on a posted invoice',
    async (who) => {
      const store = as(who);
      const may = (key: Key, action: Action) => MAY[who][key][action];
      const [INVOICE, LINE, TAX, PRODUCT] = TYPES.map(idOf) as [string, string, string, string];
      for (const state of ['draft', 'posted'] as const) {
        const ids = await planted(state);
        /**
         * The rule first; then the guard, which takes no write on a posted document. A record the
         * member may not read does not exist for them (permissions.md §4.3).
         */
        const expected = (key: Key, action: Action) => {
          const reach = may(key, action);
          if (action !== 'create' && may(key, 'read') === undefined) return 'not_found';
          if (reach === undefined || (reach === 'draft' && state === 'posted')) return 'forbidden';
          return state === 'posted' ? 'document_posted' : 'done';
        };
        const now = async (typeId: string, id: string) => (await sys().get(typeId, id)).version;
        const at = (what: string) => `${who}: ${what}, ${state}`;

        const before = await sys().get(INVOICE, ids.invoice);
        const added = await answer(() =>
          store.create(LINE, { values: lineValues(ids.invoice, 'one more') }),
        );
        expect(added, at('create a line')).toBe(expected('invoice_line', 'create'));

        for (const [key, typeId, field] of [
          ['invoice_line', LINE, 'description'],
          ['invoice', INVOICE, 'note'],
        ] as const) {
          const id = ids[key];
          const version = await now(typeId, id);
          const values = { [f(key, field)]: `${who} was here` };
          const updated = await answer(() =>
            store.update(typeId, id, { expectedVersion: version, values }),
          );
          expect(updated, at(`update ${key}`)).toBe(expected(key, 'update'));
          const kept = (await sys().get(typeId, id)).values[f(key, field)];
          expect(kept, at(`${key} kept`)).toBe(updated === 'done' ? `${who} was here` : state);
        }

        for (const work of [
          () => store.update(TAX, ids.invoice_tax, { expectedVersion: 1, values: {} }),
          () => store.remove(TAX, ids.invoice_tax, { expectedVersion: 1 }),
          () => store.create(TAX, { values: { [f('invoice_tax', 'invoice')]: ids.invoice } }),
        ]) {
          expect(await answer(work), at('write a tax row')).toBe('forbidden');
        }

        // A line moves neither onto a posted invoice nor off one.
        const other = await planted(state === 'posted' ? 'draft' : 'posted');
        const line = await sys().get(LINE, ids.invoice_line);
        const moved = await answer(() =>
          store.update(LINE, line.id, {
            expectedVersion: line.version,
            values: { [f('invoice_line', 'invoice')]: other.invoice },
          }),
        );
        const mayMove = expected('invoice_line', 'update');
        expect(moved, at('move a line')).toBe(mayMove === 'done' ? 'document_posted' : mayMove);
        expect(await sys().get(LINE, line.id), at('the line stays')).toEqual(line);

        if (state === 'posted') {
          // No write went through: the invoice is, to the version, what it was.
          expect(await sys().get(INVOICE, ids.invoice), at('unchanged')).toEqual(before);
        }
        for (const [key, typeId] of [
          ['invoice_line', LINE],
          ['invoice', INVOICE],
        ] as const) {
          const version = await now(typeId, ids[key]);
          const removed = await answer(() =>
            store.remove(typeId, ids[key], { expectedVersion: version }),
          );
          expect(removed, at(`delete ${key}`)).toBe(expected(key, 'delete'));
          const left = await sys()
            .get(typeId, ids[key])
            .catch((e: unknown) => {
              if (e instanceof NotFoundError) return null;
              throw e;
            });
          expect(left === null, at(`${key} is gone`)).toBe(removed === 'done');
        }
      }

      const made = await answer(() => store.create(INVOICE, { values: invoiceValues(who) }));
      expect(made, `${who} creates an invoice`).toBe(
        may('invoice', 'create') ? 'done' : 'forbidden',
      );
      const product = await sys().create(PRODUCT, { values: productValues(`for ${who}`) });
      const { version: expectedVersion } = product;
      const onProduct = (action: Action) => {
        if (may('product', action) !== undefined) return 'done';
        return who === 'nobody' && action !== 'create' ? 'not_found' : 'forbidden';
      };
      const created = await answer(() =>
        store.create(PRODUCT, { values: productValues(`by ${who}`) }),
      );
      expect(created, `${who} creates a product`).toBe(onProduct('create'));
      const saved = await answer(() =>
        store.update(PRODUCT, product.id, {
          expectedVersion,
          values: { [f('product', 'name')]: `${who} saved` },
        }),
      );
      expect(saved, `${who} updates a product`).toBe(onProduct('update'));
      const { version } = await sys().get(PRODUCT, product.id);
      const removed = await answer(() =>
        store.remove(PRODUCT, product.id, { expectedVersion: version }),
      );
      expect(removed, `${who} deletes a product`).toBe(onProduct('delete'));
    },
    60_000,
  );

  it('every role reads each value of the four types, viewer all but the money; nobody reads', async () => {
    const product = await sys().create(idOf('product'), { values: productValues('Read') });
    const ids = { ...(await planted('posted')), product: product.id };
    for (const key of TYPES) {
      const typeId = idOf(key);
      const all = (await sys().get(typeId, ids[key])).values;
      const money = new Set(
        typeOf(typeId)
          .fields.filter((x) => x.type === 'money')
          .map((x) => x.id),
      );
      const rest = Object.fromEntries(Object.entries(all).filter(([id]) => !money.has(id)));
      expect(Object.keys(rest).length, key).toBeGreaterThan(0);
      for (const role of ROLES) {
        const row = await as(role).get(typeId, ids[key]);
        expect(row.values, `${role} reads ${key}`).toEqual(role === 'viewer' ? rest : all);
      }
      const store = as('nobody');
      await expect(store.get(typeId, ids[key]), key).rejects.toBeInstanceOf(ForbiddenError);
      await expect(store.list({ typeId }), key).rejects.toBeInstanceOf(ForbiddenError);
    }
  }, 60_000);

  it('viewer gets no money of the four types, in get, list and totals; finance gets it all', async () => {
    const ids = {
      ...(await planted('posted')),
      product: (await sys().create(idOf('product'), { values: productValues('Seen') })).id,
    };
    for (const key of TYPES) {
      const typeId = idOf(key);
      const money = typeOf(typeId)
        .fields.filter((x) => x.type === 'money')
        .map((x) => x.id)
        .sort();
      expect(money.length, key).toBeGreaterThan(0);
      expect(Object.keys(roleDef('viewer').rules[typeId]?.fields ?? {}).sort(), key).toEqual(money);
      for (const who of ['viewer', 'finance'] as const) {
        const seen = who === 'finance' ? money : [];
        const store = as(who);
        const moneyIn = (values: Values) => Object.keys(values).filter((id) => money.includes(id));
        const row = await store.get(typeId, ids[key]);
        expect(moneyIn(row.values).sort(), `${who} gets ${key}`).toEqual(seen);
        const listed = (await store.list({ typeId })).rows.find((r) => r.id === ids[key]);
        expect(moneyIn(listed?.values ?? {}).sort(), `${who} lists ${key}`).toEqual(seen);
        for (const field of money) {
          const sum = store.totals({ typeId, measures: [{ fn: 'sum', field }] });
          if (who === 'finance') {
            expect(JSON.stringify(await sum), `${who} sums ${key}`).toContain('EUR');
          } else {
            await expect(sum, `${who} sums ${key}`).rejects.toMatchObject({
              issues: [{ code: 'unknown_field' }],
            });
          }
        }
      }
    }
  }, 60_000);

  it('finance reads a company and a contact, and no other type of the CRM', async () => {
    const store = as('finance');
    const company = await sys().create(COMPANY, { values: { [fieldId(COMPANY, 'name')]: 'Acme' } });
    expect((await store.get(COMPANY, company.id)).id).toBe(company.id);
    const change = store.update(COMPANY, company.id, {
      expectedVersion: company.version,
      values: { [fieldId(COMPANY, 'name')]: 'Mine' },
    });
    await expect(change).rejects.toBeInstanceOf(ForbiddenError);
    const mine = new Set([...TYPES.map(idOf), COMPANY, CONTACT]);
    const others = schema.types.filter((t) => !mine.has(t.id));
    expect(others.length).toBe(schema.types.length - 6);
    for (const type of others) {
      for (const action of ACTIONS) {
        expect(await store.allows(type.id, action), `${action} on ${type.key}`).toBe(false);
      }
      await expect(store.list({ typeId: type.id }), type.key).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }
  }, 30_000);
});
