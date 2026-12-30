// The CRM template's quotes, quote lines and interactions (step T10DS01; docs/design/part-10.md
// 2.30, 2.31, 4.5 and 5 "T10D"). Reads `templates/crm` as `pnpm seed:templates` does and proves:
// 1. the template opens and its stack has no issue; 2. every formula plans, with the modes of
// design 2.31; 3. the three types have the fixed ids, keys and field options; 4. each CRM role
// answers on `quote`, `quote_line` and `interaction` exactly as on `deal`, run for real through
// the record store with `buildAccessPolicy`, and `viewer` sees no money field of the new types as
// it sees no deal amount.
// Below it: products (T15IS01a), the stock types (T16CS03) and what each role, `warehouse` among
// them, may do with stock (T16CS15).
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
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  buildAccessPolicy,
  covers,
  grantsOf,
  type RoleDef,
  type UserAttributes,
} from '@erp/permissions';
import { getUserAttributes, saveOrgUnit, setMembership } from '@erp/permissions/server';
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
import { formulaIssues, plansOf } from '@erp/records/formula/server';
import { typedTableOf } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { insertSql, inTenant } from '../../db/test/contract/support.ts';
import { postMoveOutcome, stockRow } from '../../db/test/documents/stock-support.ts';
import { DAY, documentWrite, must, newEntity, OK } from '../../db/test/documents/support.ts';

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
/** Every role of the template: `warehouse` has rights on products and stock alone (T16CS15). */
const EVERY_ROLE = [...ROLE_KEYS, 'warehouse'] as const;
type AnyRole = (typeof EVERY_ROLE)[number];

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
function roleOf(key: AnyRole): RoleDef {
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
  const STANDARD_COST = fieldId(PRODUCT, 'standard_cost');
  /** What a role that reads products does not see of them: no role but `admin` sees a cost. */
  const HIDDEN: Record<AnyRole, string[]> = {
    admin: [],
    sales: [STANDARD_COST],
    viewer: [UNIT_PRICE, STANDARD_COST],
    warehouse: [STANDARD_COST],
  };
  const CODE = fieldId(PRODUCT, 'code');
  const NAME = fieldId(PRODUCT, 'name');
  const COUNTRY = fieldId(COMPANY, 'country');
  const COMPANY_NAME = fieldId(COMPANY, 'name');

  let tenant: TestTenant;
  let db: TenantDb;
  let n = 0;

  const sys = (actor = OTHER): RecordStore =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(actor) });
  const as = (role: AnyRole): RecordStore =>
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
    [STANDARD_COST]: { amount: 1234, currency: 'EUR' },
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
      ['standard_cost', 'money', false, false],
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

  it('lets admin do all, every other role only read; viewer gets no unit price, none of them a cost', async () => {
    for (const role of EVERY_ROLE) {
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
      expect(record.values[STANDARD_COST]).toEqual({ amount: 1234, currency: 'EUR' });
      const hidden = buildAccessPolicy([roleOf(role)], { id: USER }).types[PRODUCT]?.hidden;
      expect([...(hidden ?? [])].sort(), `${role} hides`).toEqual([...HIDDEN[role]].sort());
      const seen = Object.keys(record.values).filter((id) => !HIDDEN[role].includes(id));
      expect(Object.keys(row.values).sort(), `${role} reads`).toEqual(seen.sort());
      expect(UNIT_PRICE in row.values, `${role} price`).toBe(role !== 'viewer');
      expect(STANDARD_COST in row.values, `${role} cost`).toBe(role === 'admin');
      const page = await store.list({ typeId: PRODUCT });
      expect(page.rows.map((r) => r.id)).toContain(record.id);
      expect(page.rows.every((r) => UNIT_PRICE in r.values === (role !== 'viewer'))).toBe(true);
      expect(page.rows.some((r) => STANDARD_COST in r.values)).toBe(role === 'admin');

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

// ---------- stock (step T16CS03; docs/design/part-16.md 3.1) ----------

describe('the stock types', () => {
  const STOCK_KEYS = [
    'stock_balance',
    'stock_entry',
    'stock_move',
    'stock_move_line',
    'stock_reorder',
  ] as const;
  type StockKey = (typeof STOCK_KEYS)[number];
  const typeByKey = (key: string) => {
    const found = schema.types.find((t) => t.key === key);
    if (!found) throw new Error(`the schema has no type ${key}`);
    return found;
  };
  const idOf = (key: string) => typeByKey(key).id;
  /** [key, type, column, required, indexed], in `order`: the tables of design 3.1. */
  const FIELDS: Record<StockKey, [string, string, string, boolean, boolean][]> = {
    stock_move: [
      ['kind', 'choice', 'kind', true, false],
      ['status', 'choice', 'status', false, false],
      ['number', 'text', 'number', false, false],
      // Required against the design: the pattern of T16CS07a counts per legal entity.
      ['legal_entity', 'legalEntity', 'legal_entity_id', true, false],
      ['warehouse', 'orgUnit', 'warehouse_id', true, true],
      ['to_warehouse', 'orgUnit', 'to_warehouse_id', false, false],
      ['move_date', 'date', 'move_date', false, false],
      ['reason', 'choice', 'reason', false, false],
      ['reference', 'text', 'reference', false, false],
      ['note', 'longText', 'note', false, false],
      ['currency', 'text', 'currency', false, false],
      ['exchange_rate', 'number', 'exchange_rate', false, false],
      ['total_value', 'money', 'total_value', false, false],
      ['reverses', 'reference', 'reverses_id', false, true],
      ['source_type', 'text', 'source_type_id', false, false],
      ['source', 'text', 'source_id', false, false],
      ['posted_at', 'dateTime', 'posted_at', false, false],
      ['posted_by', 'user', 'posted_by', false, false],
    ],
    stock_move_line: [
      ['move', 'reference', 'move_id', true, true],
      ['position', 'number', 'position', false, false],
      ['product', 'reference', 'product_id', true, true],
      ['quantity', 'number', 'quantity', false, false],
      ['counted_quantity', 'number', 'counted_quantity', false, false],
      ['unit_cost', 'money', 'unit_cost', false, false],
      ['note', 'text', 'note', false, false],
      ['unit', 'text', 'unit', false, false],
      ['expected_quantity', 'number', 'expected_quantity', false, false],
      ['quantity_delta', 'number', 'quantity_delta', false, false],
      ['value', 'money', 'value', false, false],
      ['source_line', 'text', 'source_line_id', false, false],
      ['given_value', 'money', 'given_value', false, false],
    ],
    stock_entry: [
      ['move', 'reference', 'move_id', false, true],
      ['line', 'reference', 'line_id', false, false],
      ['legal_entity', 'legalEntity', 'legal_entity_id', false, false],
      ['warehouse', 'orgUnit', 'warehouse_id', false, true],
      ['product', 'reference', 'product_id', false, true],
      ['entry_date', 'date', 'entry_date', false, true],
      ['kind', 'choice', 'kind', false, false],
      ['entry_type', 'choice', 'entry_type', false, false],
      ['reason', 'choice', 'reason', false, false],
      ['quantity', 'number', 'quantity', false, false],
      ['value', 'money', 'value', false, false],
      ['quantity_after', 'number', 'quantity_after', false, false],
      ['value_after', 'money', 'value_after', false, false],
      ['source_type', 'text', 'source_type_id', false, false],
      ['source', 'text', 'source_id', false, false],
    ],
    stock_balance: [
      ['warehouse', 'orgUnit', 'warehouse_id', false, true],
      ['legal_entity', 'legalEntity', 'legal_entity_id', false, false],
      ['product', 'reference', 'product_id', false, true],
      ['on_hand', 'number', 'on_hand', false, false],
      ['value', 'money', 'value', false, false],
      ['average_cost', 'money', 'average_cost', false, false],
      ['cost_rate', 'text', 'cost_rate', false, false],
      ['min_quantity', 'number', 'min_quantity', false, false],
      ['below_minimum', 'boolean', 'below_minimum', false, false],
      ['last_entry_at', 'dateTime', 'last_entry_at', false, false],
    ],
    stock_reorder: [
      ['warehouse', 'orgUnit', 'warehouse_id', true, true],
      ['product', 'reference', 'product_id', true, true],
      ['min_quantity', 'number', 'min_quantity', true, false],
      ['reorder_quantity', 'number', 'reorder_quantity', false, false],
      ['note', 'text', 'note', false, false],
    ],
  };
  const everyField = schema.types.flatMap((t) =>
    t.fields.map((f) => ({ at: `${t.key}.${f.key}`, f })),
  );

  it('stand on their tables, with the fields of the design, every column mapped by one', () => {
    expect(stackIssues(stack)).toEqual([]);
    expect(
      schema.types
        .filter((t) => t.storage === 'table')
        .map((t) => t.key)
        .sort(),
    ).toEqual(STOCK_KEYS);
    for (const key of STOCK_KEYS) {
      const type = typeByKey(key);
      expect(type, key).toMatchObject({ storage: 'table', table: `rt_${key}` });
      expect(
        type.fields.map((f) => [f.key, f.type, f.column, f.required === true, f.indexed === true]),
        key,
      ).toEqual(FIELDS[key]);
      const columns = Object.keys(typedTableOf(type)?.columns ?? {});
      expect(columns.length, key).toBeGreaterThan(0);
      expect(type.fields.map((f) => f.column).sort(), key).toEqual(columns.sort());
    }
    expect(typeByKey('stock_move').labelFieldId).toBe(fieldId(idOf('stock_move'), 'number'));
  });

  it('tag every cost and value `financial`, and nothing else', () => {
    expect(
      everyField.filter(({ f }) => f.tags !== undefined).map(({ at, f }) => [at, f.tags]),
    ).toEqual(
      [
        'product.standard_cost',
        'stock_balance.value',
        'stock_balance.average_cost',
        'stock_balance.cost_rate',
        'stock_entry.value',
        'stock_entry.value_after',
        'stock_move.total_value',
        'stock_move_line.unit_cost',
        'stock_move_line.value',
        'stock_move_line.given_value',
      ].map((at) => [at, ['financial']]),
    );
  });

  it('say of every reference what a delete of its record does', () => {
    const keyOf = new Map(schema.types.map((t) => [t.id, t.key]));
    const references = STOCK_KEYS.flatMap((key) =>
      typeByKey(key)
        .fields.filter((f) => f.type === 'reference' || f.type === 'multiReference')
        .map((f) => [`${key}.${f.key}`, keyOf.get(f.targetTypeId ?? ''), f.onDelete]),
    );
    expect(references).toEqual([
      ['stock_balance.product', 'product', 'block'],
      ['stock_entry.move', 'stock_move', 'block'],
      ['stock_entry.line', 'stock_move_line', 'block'],
      ['stock_entry.product', 'product', 'block'],
      ['stock_move.reverses', 'stock_move', 'block'],
      ['stock_move_line.move', 'stock_move', 'cascade'],
      ['stock_move_line.product', 'product', 'block'],
      ['stock_reorder.product', 'product', 'cascade'],
    ]);
  });

  it('offer the choices the tables take, and default the day and the kind of a move only', () => {
    const options = (key: StockKey, field: string) =>
      typeByKey(key)
        .fields.find((f) => f.key === field)
        ?.options?.map((o) => o.id);
    const kinds = ['receipt', 'issue', 'transfer', 'adjustment', 'count'];
    const reasons = [
      ...['purchase', 'sale', 'return', 'production', 'scrap', 'internal_use'],
      ...['correction', 'count', 'other'],
    ];
    expect(options('stock_move', 'kind')).toEqual(kinds);
    expect(options('stock_entry', 'kind')).toEqual(kinds);
    expect(options('stock_move', 'reason')).toEqual(reasons);
    expect(options('stock_entry', 'reason')).toEqual(reasons);
    expect(options('stock_move', 'status')).toEqual(['draft', 'posted', 'reversed']);
    expect(options('stock_entry', 'entry_type')).toEqual(['move', 'revaluation']);
    const fields = everyField.filter(({ at }) => at.startsWith('stock_'));
    expect(
      fields
        .filter(({ f }) => f.defaultValue !== undefined)
        .map(({ at, f }) => [at, f.defaultValue?.formula]),
    ).toEqual([
      ['stock_move.kind', '"receipt"'],
      ['stock_move.move_date', 'TODAY()'],
    ]);
    // The number gets its pattern with the posting that takes it (T16CS07a).
    expect(
      fields.filter(({ f }) => f.autoNumber !== undefined || f.computed !== undefined),
    ).toEqual([]);
  });

  describe('a draft move', () => {
    const MOVE = idOf('stock_move');
    const f = (key: string) => fieldId(MOVE, key);
    let tenant: TestTenant;
    let db: TenantDb;
    let warehouse: string;
    const storeOf = () =>
      createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(OTHER) });

    beforeAll(async () => {
      tenant = await createTestTenant();
      db = getTenantDb(tenant.tenantId);
      const unit = await saveOrgUnit(db, actorOf(OTHER), {
        parentId: null,
        kind: 'warehouse',
        name: { en: 'North' },
      });
      warehouse = unit.id;
    }, 30_000);
    afterAll(async () => {
      await purgeTenant(tenant.tenantId);
    });

    it('is created without a legal entity, as a receipt of today, and has no number', async () => {
      const before = new Date().toISOString().slice(0, 10);
      const made = await storeOf().create(MOVE, { values: { [f('warehouse')]: warehouse } });
      const after = new Date().toISOString().slice(0, 10);
      const { values } = await storeOf().get(MOVE, made.id);
      expect(values[f('warehouse')]).toBe(warehouse);
      expect(values[f('kind')]).toBe('receipt');
      expect([before, after]).toContain(values[f('move_date')]);
      expect(values[f('status')]).toBe('draft');
      expect(values[f('legal_entity')] ?? null).toBeNull();
      expect(values[f('number')] ?? null).toBeNull();
      // The warehouse is what a person must give.
      await expect(storeOf().create(MOVE, { values: {} })).rejects.toMatchObject({
        issues: [{ path: f('warehouse'), code: 'required' }],
      });
    });
  });
});

// ---------- what each role may do with stock (step T16CS15; docs/design/part-16.md 4.6) ----------

describe('the roles on stock', () => {
  const typeId = (key: string): string => {
    const found = schema.types.find((t) => t.key === key);
    if (!found) throw new Error(`the schema has no type ${key}`);
    return found.id;
  };
  const TYPE = {
    stock_move: typeId('stock_move'),
    stock_move_line: typeId('stock_move_line'),
    stock_entry: typeId('stock_entry'),
    stock_balance: typeId('stock_balance'),
    stock_reorder: typeId('stock_reorder'),
  } as const;
  type StockKey = keyof typeof TYPE;
  const STOCK = Object.keys(TYPE) as StockKey[];
  const PRODUCT = typeId('product');
  const MOVE = TYPE.stock_move;
  const LINE = TYPE.stock_move_line;
  const f = (key: StockKey, field: string) => fieldId(TYPE[key], field);

  /** `inside`: a warehouse below the unit of the member; `outside`: one beside it. */
  const PLACES = ['inside', 'outside'] as const;
  type Place = (typeof PLACES)[number];
  const ACTIONS = ['read', 'create', 'update', 'delete'] as const;
  type Action = (typeof ACTIONS)[number];
  type Answers = Record<Action, string>;

  const answers = (read: string, create: string, update: string, remove: string): Answers => ({
    read,
    create,
    update,
    delete: remove,
  });
  const everywhere = (same: Answers): Record<Place, Answers> => ({ inside: same, outside: same });
  const ALL = everywhere(answers('shown', 'done', 'done', 'done'));
  /** Reads and writes nothing. */
  const READS = everywhere(answers('shown', 'forbidden', 'forbidden', 'forbidden'));
  /** No right: a record that is not shown does not exist for the member who would change it. */
  const NOTHING = everywhere(answers('forbidden', 'forbidden', 'not_found', 'not_found'));
  /** The same on a type whose rows only the system makes: a write is refused before the record. */
  const NOTHING_OF_THE_SYSTEM = everywhere(
    answers('forbidden', 'forbidden', 'forbidden', 'forbidden'),
  );
  /** Entries and balances: read, by `warehouse` of its own units; written by nobody. */
  const READS_ITS_OWN: Record<Place, Answers> = {
    inside: answers('shown', 'forbidden', 'forbidden', 'forbidden'),
    outside: answers('not_found', 'forbidden', 'forbidden', 'forbidden'),
  };
  /** Each role on a draft move, a line of one, an entry, a balance and a reorder rule. */
  const EXPECTED: Record<AnyRole, Record<StockKey, Record<Place, Answers>>> = {
    // The rule of `admin` allows every write; of entries and balances the store itself makes none.
    admin: {
      stock_move: ALL,
      stock_move_line: ALL,
      stock_entry: READS,
      stock_balance: READS,
      stock_reorder: ALL,
    },
    sales: {
      stock_move: NOTHING,
      stock_move_line: NOTHING,
      stock_entry: NOTHING_OF_THE_SYSTEM,
      stock_balance: READS,
      stock_reorder: NOTHING,
    },
    viewer: {
      stock_move: READS,
      stock_move_line: READS,
      stock_entry: READS,
      stock_balance: READS,
      stock_reorder: READS,
    },
    warehouse: {
      stock_move: {
        inside: answers('shown', 'done', 'done', 'done'),
        outside: answers('not_found', 'forbidden', 'not_found', 'not_found'),
      },
      // A line outside is refused as one of a move that is not there.
      stock_move_line: {
        inside: answers('shown', 'done', 'done', 'done'),
        outside: answers('not_found', 'document_parent', 'not_found', 'not_found'),
      },
      stock_entry: READS_ITS_OWN,
      stock_balance: READS_ITS_OWN,
      // Made and changed, never deleted: the design gives the role no such right.
      stock_reorder: {
        inside: answers('shown', 'done', 'done', 'forbidden'),
        outside: answers('not_found', 'forbidden', 'not_found', 'not_found'),
      },
    },
  };

  let tenant: TestTenant;
  let db: TenantDb;
  let attributes: UserAttributes;
  let product = '';
  const warehouse: Record<Place, string> = { inside: '', outside: '' };
  /** In each warehouse: a draft and a posted move with a line each, an entry and a balance. */
  const draft: Record<Place, string> = { inside: '', outside: '' };
  const posted: Record<Place, string> = { inside: '', outside: '' };
  const draftLine: Record<Place, string> = { inside: '', outside: '' };
  const postedLine: Record<Place, string> = { inside: '', outside: '' };
  const entry: Record<Place, string> = { inside: '', outside: '' };
  const balance: Record<Place, string> = { inside: '', outside: '' };

  const sys = (): RecordStore =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(OTHER) });
  /** The member with the role, with the units `within` (default those the member was given). */
  const as = (role: AnyRole, within: UserAttributes | null = attributes): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy: buildAccessPolicy([roleOf(role)], { ...within, id: USER }),
      actor: actorOf(USER),
    });
  const EUR = (amount: number) => ({ amount, currency: 'EUR' });
  /** One transaction on the tables themselves, for what only the system writes. */
  const raw = <T>(fn: Parameters<typeof inTenant<T>>[3]) =>
    inTenant('admin', 'tenant', tenant.tenantId, fn, true);

  /** What a person sends for a new record of the type in the warehouse of `place`. */
  function valuesOf(key: StockKey, place: Place): Values {
    if (key === 'stock_move_line') {
      return {
        [f(key, 'move')]: draft[place],
        [f(key, 'product')]: product,
        [f(key, 'quantity')]: 2,
        [f(key, 'note')]: 'made',
      };
    }
    const values = { [f(key, 'warehouse')]: warehouse[place] };
    if (key === 'stock_move') return { ...values, [f(key, 'note')]: 'made' };
    if (key === 'stock_reorder') {
      return {
        ...values,
        [f(key, 'product')]: product,
        [f(key, 'min_quantity')]: 5,
        [f(key, 'note')]: 'made',
      };
    }
    return { ...values, [f(key, 'product')]: product };
  }
  /** A record of the type in the warehouse of `place`: a new one, but for what the system makes. */
  async function recordIn(key: StockKey, place: Place): Promise<{ id: string; version: number }> {
    if (key === 'stock_entry') return { id: entry[place], version: 1 };
    if (key === 'stock_balance') return { id: balance[place], version: 1 };
    const { id, version } = await sys().create(TYPE[key], { values: valuesOf(key, place) });
    return { id, version };
  }
  const refusalOf = (e: unknown): string =>
    e instanceof ValidationError ? (e.issues[0]?.code ?? 'no issue') : refusal(e);
  async function attempt(work: () => Promise<string>): Promise<string> {
    try {
      return await work();
    } catch (e) {
      return refusalOf(e);
    }
  }
  const byId = (id: string) => ({
    v: 1 as const,
    root: { op: 'eq' as const, left: { field: 'id' }, right: { value: id } },
  });
  /** What `get` and `list` answer of one record; they always agree. */
  async function readsOf(store: RecordStore, type: string, id: string): Promise<string> {
    const got = await attempt(async () => ((await store.get(type, id)) ? 'shown' : 'not_found'));
    const listed = await attempt(async () => {
      const { rows } = await store.list({ typeId: type, filter: byId(id) });
      return rows.some((r) => r.id === id) ? 'shown' : 'not_found';
    });
    return got === listed ? got : `get ${got}, list ${listed}`;
  }
  /** Runs the action as the role on a record of its own and answers what came of it. */
  async function observe(
    role: AnyRole,
    key: StockKey,
    place: Place,
    action: Action,
  ): Promise<string> {
    const store = as(role);
    const type = TYPE[key];
    if (action === 'create') {
      return attempt(async () => {
        const made = await store.create(type, { values: valuesOf(key, place) });
        return (await sys().get(type, made.id))?.ownerId === USER ? 'done' : 'not stored';
      });
    }
    const { id, version } = await recordIn(key, place);
    if (action === 'read') return readsOf(store, type, id);
    const before = JSON.stringify(await sys().get(type, id));
    const outcome = await attempt(async () => {
      if (action === 'delete') {
        await store.remove(type, id, { expectedVersion: version });
        return (await sys().get(type, id)) === null ? 'done' : 'still there';
      }
      const system = key === 'stock_entry' || key === 'stock_balance';
      const field = f(key, system ? 'product' : 'note');
      await store.update(type, id, {
        expectedVersion: version,
        values: { [field]: system ? product : 'changed' },
      });
      return (await sys().get(type, id))?.values[field] === 'changed' ? 'done' : 'not stored';
    });
    if (outcome === 'done') return outcome;
    const after = JSON.stringify(await sys().get(type, id));
    return after === before ? outcome : `${outcome}, yet changed`;
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const unit = async (parentId: string | null, kind: 'branch' | 'warehouse', name: string) =>
      (await saveOrgUnit(db, actorOf(OTHER), { parentId, kind, name: { en: name } })).id;
    const branch = await unit(null, 'branch', 'North');
    warehouse.inside = await unit(branch, 'warehouse', 'North store');
    warehouse.outside = await unit(null, 'warehouse', 'South store');
    // The member belongs to the branch, so the warehouse below it is theirs too.
    await setMembership(db, actorOf(OTHER), USER, [{ orgUnitId: branch, includeBelow: true }]);
    attributes = await getUserAttributes(db, USER);
    product = (await sys().create(PRODUCT, { values: { [fieldId(PRODUCT, 'name')]: 'Bolt' } })).id;

    for (const place of PLACES) {
      const move = async () =>
        (await sys().create(MOVE, { values: valuesOf('stock_move', place) })).id;
      const line = async (of: string) =>
        (
          await sys().create(LINE, {
            values: {
              ...valuesOf('stock_move_line', place),
              [f('stock_move_line', 'move')]: of,
              [f('stock_move_line', 'unit_cost')]: EUR(1250),
            },
          })
        ).id;
      draft[place] = await move();
      draftLine[place] = await line(draft[place]);
      posted[place] = await move();
      postedLine[place] = await line(posted[place]);
      await raw(async (c) => {
        const entityId = await newEntity(c, tenant.tenantId);
        const at = { warehouse_id: warehouse[place], product_id: product };
        const put = async (table: string, over: Parameters<typeof stockRow>[2]) => {
          const row = stockRow(table, tenant.tenantId, {
            ...at,
            legal_entity_id: entityId,
            ...over,
          });
          const { text, params } = insertSql(table, row);
          await c.query(text, params);
          return String(row.id);
        };
        // A value in every field that tells a cost, as the posting writes them.
        await documentWrite(c, true);
        await must(
          c,
          `update tenant.rt_stock_move_line
              set value = 2500, value_currency = 'EUR', given_value = 2500, given_value_currency = 'EUR'
            where id = $1::uuid`,
          [postedLine[place]],
        );
        await must(
          c,
          `update tenant.rt_stock_move set total_value = 2500, total_value_currency = 'EUR'
            where id = $1::uuid`,
          [posted[place]],
        );
        expect(await postMoveOutcome(c, posted[place], entityId)).toBe(OK);
        entry[place] = await put('rt_stock_entry', {
          type_id: TYPE.stock_entry,
          move_id: posted[place],
          line_id: postedLine[place],
          entry_date: DAY,
        });
        balance[place] = await put('rt_stock_balance', {
          type_id: TYPE.stock_balance,
          on_hand: '2',
          value: 2500,
          average_cost: 1250,
          average_cost_currency: 'USD',
          cost_rate: '1250.000000000000',
        });
      });
    }
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('gives the role `warehouse` products and stock, no other type and no grant', () => {
    expect(EVERY_ROLE).toEqual(
      doc.objects
        .filter((o) => o.kind === 'role')
        .map((o) => o.key)
        .sort(),
    );
    const role = roleOf('warehouse');
    expect(Object.keys(role.rules).sort()).toEqual([PRODUCT, ...Object.values(TYPE)].sort());
    expect(role.grants).toEqual({});
    expect(Object.values(grantsOf([role]))).not.toContain(true);
    // Beside `admin` no role gained or lost a grant with stock.
    for (const other of ['sales', 'viewer'] as const) {
      expect(roleOf(other).grants, other).toEqual({});
    }
  });

  it('knows the warehouses of a member from the unit above them', () => {
    expect(attributes.orgUnitsBelow).toContain(warehouse.inside);
    expect(attributes.orgUnitsBelow).not.toContain(warehouse.outside);
  });

  it.each(EVERY_ROLE)(
    '%s: reads, makes, changes and deletes of each stock type what the design gives it',
    async (role) => {
      const seen: Record<string, Record<string, Record<string, string>>> = {};
      for (const key of STOCK) {
        const places: Record<string, Record<string, string>> = {};
        for (const place of PLACES) {
          const got: Record<string, string> = {};
          for (const action of ACTIONS) got[action] = await observe(role, key, place, action);
          places[place] = got;
        }
        seen[key] = places;
      }
      expect(seen).toEqual(EXPECTED[role]);
    },
    60_000,
  );

  it('a posted move and its lines: read as a draft is, changed by no role', async () => {
    const outcomes: Record<string, string[]> = {};
    // A role of this test: `warehouse` with its rules on a move kept past the draft, so no rule
    // refuses and what the store itself says of a posted document is seen through the link rules.
    const own = roleOf('warehouse');
    const ownMove = own.rules[MOVE];
    const pastDraft: RoleDef = {
      ...own,
      rules: { ...own.rules, [MOVE]: { ...ownMove, update: ownMove?.read, delete: ownMove?.read } },
    };
    const holders = { admin: roleOf('admin'), pastDraft, warehouse: own };
    for (const [role, held] of Object.entries(holders)) {
      const policy = buildAccessPolicy([held], { ...attributes, id: USER });
      const store = createRecordStore({ db, schema, policy, actor: actorOf(USER) });
      const at = { move: posted.inside, line: postedLine.inside };
      const [move, line] = [await sys().get(MOVE, at.move), await sys().get(LINE, at.line)];
      const note = (key: StockKey) => ({ [f(key, 'note')]: 'late' });
      const expected = { expectedVersion: move?.version ?? 0 };
      const ofLine = { expectedVersion: line?.version ?? 0 };
      const tried = (work: () => Promise<unknown>) =>
        attempt(async () => {
          await work();
          return 'done';
        });
      outcomes[role] = [
        await readsOf(store, MOVE, at.move),
        await readsOf(store, LINE, at.line),
        await tried(() => store.update(MOVE, at.move, { ...expected, values: note('stock_move') })),
        await tried(() => store.remove(MOVE, at.move, expected)),
        await tried(() =>
          store.create(LINE, {
            values: {
              ...valuesOf('stock_move_line', 'inside'),
              [f('stock_move_line', 'move')]: at.move,
            },
          }),
        ),
        await tried(() =>
          store.update(LINE, at.line, { ...ofLine, values: note('stock_move_line') }),
        ),
        await tried(() => store.remove(LINE, at.line, ofLine)),
      ];
      expect(await sys().get(MOVE, at.move), role).toEqual(move);
      expect(await sys().get(LINE, at.line), role).toEqual(line);
    }
    const fixed = 'document_posted';
    const no = 'forbidden';
    expect(outcomes).toEqual({
      admin: ['shown', 'shown', fixed, fixed, fixed, fixed, fixed],
      pastDraft: ['shown', 'shown', fixed, fixed, fixed, fixed, fixed],
      // Its rule on a move ends with the draft and a line asks for the right to change its move, so
      // the rule refuses a move and its lines (FORBIDDEN) before the store does. A new line is
      // judged by its move first, by the rule after.
      warehouse: ['shown', 'shown', no, no, fixed, no, no],
    });
  });

  it('warehouse moves nothing out of its warehouses, and a member without a unit reaches nothing', async () => {
    const store = as('warehouse');
    const outside = { [f('stock_move', 'warehouse')]: warehouse.outside };
    const move = await recordIn('stock_move', 'inside');
    const reorder = await recordIn('stock_reorder', 'inside');
    const line = await recordIn('stock_move_line', 'inside');
    const update = (key: StockKey, of: { id: string; version: number }, values: Values) =>
      attempt(async () => {
        await store.update(TYPE[key], of.id, { expectedVersion: of.version, values });
        return 'done';
      });
    expect(await update('stock_move', move, outside)).toBe('forbidden');
    expect(
      await update('stock_reorder', reorder, {
        [f('stock_reorder', 'warehouse')]: warehouse.outside,
      }),
    ).toBe('forbidden');
    expect(
      await update('stock_move_line', line, { [f('stock_move_line', 'move')]: draft.outside }),
    ).toBe('document_parent');
    const kept = async (key: StockKey, id: string, field: string) =>
      (await sys().get(TYPE[key], id))?.values[f(key, field)];
    expect(await kept('stock_move', move.id, 'warehouse')).toBe(warehouse.inside);
    expect(await kept('stock_reorder', reorder.id, 'warehouse')).toBe(warehouse.inside);
    expect(await kept('stock_move_line', line.id, 'move')).toBe(draft.inside);

    const nowhere = as('warehouse', null);
    for (const key of STOCK) {
      expect((await nowhere.list({ typeId: TYPE[key] })).rows, key).toEqual([]);
    }
    for (const place of PLACES) {
      const made = nowhere.create(MOVE, { values: valuesOf('stock_move', place) });
      await expect(made, place).rejects.toBeInstanceOf(ForbiddenError);
      expect(await nowhere.allows(MOVE, 'post', draft[place]), place).toBe(false);
    }
  });

  it.each(['viewer', 'sales'] as const)(
    'a member who holds warehouse and %s changes and posts what is in their units alone, lines among it',
    async (other) => {
      const policy = buildAccessPolicy([roleOf('warehouse'), roleOf(other)], {
        ...attributes,
        id: USER,
      });
      const store = createRecordStore({ db, schema, policy, actor: actorOf(USER) });
      const tried = (work: () => Promise<unknown>) =>
        attempt(async () => {
          await work();
          return 'done';
        });
      /** Read, create, update, delete of a new record of the type, tried in this order. */
      const triedOn = async (key: StockKey, place: Place) => {
        const { id } = await recordIn(key, place);
        const now = async () => ({
          expectedVersion: (await sys().get(TYPE[key], id))?.version ?? 0,
        });
        const values = { [f(key, 'note')]: 'changed' };
        return [
          await readsOf(store, TYPE[key], id),
          await tried(() => store.create(TYPE[key], { values: valuesOf(key, place) })),
          await tried(async () => store.update(TYPE[key], id, { ...(await now()), values })),
          await tried(async () => store.remove(TYPE[key], id, await now())),
        ];
      };
      const seen: Record<string, Record<string, string[]>> = {};
      for (const place of PLACES) {
        seen[place] = {
          move: await triedOn('stock_move', place),
          line: await triedOn('stock_move_line', place),
          reorder: await triedOn('stock_reorder', place),
          post: [String(await store.allows(MOVE, 'post', draft[place]))],
        };
      }
      // `viewer` brings its wide read and nothing else: no write rule of `warehouse` leans on it.
      // `sales` reads no move, so what is outside does not exist for this member.
      const no = 'forbidden';
      const gone = 'not_found';
      const wide = other === 'viewer';
      const outside = wide ? ['shown', no, no, no] : [gone, no, gone, gone];
      expect(seen).toEqual({
        inside: {
          move: ['shown', 'done', 'done', 'done'],
          line: ['shown', 'done', 'done', 'done'],
          reorder: ['shown', 'done', 'done', no],
          post: ['true'],
        },
        outside: {
          move: outside,
          line: wide ? outside : [gone, 'document_parent', gone, gone],
          reorder: outside,
          post: ['false'],
        },
      });
      // Nor is a line put on a draft outside, or taken from one.
      const move = f('stock_move_line', 'move');
      const mine = await recordIn('stock_move_line', 'inside');
      const theirs = await recordIn('stock_move_line', 'outside');
      const moved = (line: { id: string; version: number }, to: Place) =>
        tried(() =>
          store.update(LINE, line.id, {
            expectedVersion: line.version,
            values: { [move]: draft[to] },
          }),
        );
      expect([await moved(mine, 'outside'), await moved(theirs, 'inside')]).toEqual(
        wide ? [no, no] : ['document_parent', gone],
      );
      expect((await sys().get(LINE, mine.id))?.values[move]).toBe(draft.inside);
      expect((await sys().get(LINE, theirs.id))?.values[move]).toBe(draft.outside);
      // Two roles that both hide the costs show none.
      for (const key of STOCK) {
        const costs = typeOf(TYPE[key]).fields.filter((field) => field.tags?.includes('financial'));
        const hidden = policy.types[TYPE[key]]?.hidden ?? [];
        expect([...hidden].sort(), key).toEqual(costs.map((field) => field.id).sort());
      }
    },
  );

  it('a transfer belongs to the warehouse it leaves: the one it enters does not see it', async () => {
    const transfer = async (from: Place, to: Place) =>
      (
        await sys().create(MOVE, {
          values: {
            [f('stock_move', 'kind')]: 'transfer',
            [f('stock_move', 'warehouse')]: warehouse[from],
            [f('stock_move', 'to_warehouse')]: warehouse[to],
          },
        })
      ).id;
    const store = as('warehouse');
    const [leaving, entering] = [
      await transfer('inside', 'outside'),
      await transfer('outside', 'inside'),
    ];
    expect(await readsOf(store, MOVE, leaving)).toBe('shown');
    expect(await store.allows(MOVE, 'post', leaving)).toBe(true);
    // The known limit of the design (4.6): the rule looks at `warehouse` alone.
    expect(await readsOf(store, MOVE, entering)).toBe('not_found');
    expect(await store.allows(MOVE, 'post', entering)).toBe(false);
  });

  it('`post` is a right on moves of admin everywhere and of warehouse in its units; no role has another', async () => {
    const recordsOf: Record<StockKey, Record<Place, string[]>> = {
      stock_move: {
        inside: [draft.inside, posted.inside],
        outside: [draft.outside, posted.outside],
      },
      stock_move_line: { inside: [draftLine.inside], outside: [draftLine.outside] },
      stock_entry: { inside: [entry.inside], outside: [entry.outside] },
      stock_balance: { inside: [balance.inside], outside: [balance.outside] },
      stock_reorder: {
        inside: [(await recordIn('stock_reorder', 'inside')).id],
        outside: [(await recordIn('stock_reorder', 'outside')).id],
      },
    };
    for (const role of EVERY_ROLE) {
      const store = as(role);
      const named = Object.entries(roleOf(role).rules).filter(([, rule]) => rule.actions);
      const posts = role === 'admin' || role === 'warehouse';
      expect(
        named.map(([id, rule]) => [id, Object.keys(rule.actions ?? {})]),
        role,
      ).toEqual(posts ? [[MOVE, ['post']]] : []);
      for (const key of STOCK) {
        const onType = key === 'stock_move' && posts;
        expect(await store.allows(TYPE[key], 'post'), `${role} posts ${key}`).toBe(onType);
        expect(await store.allows(TYPE[key], 'approve'), `${role} approves ${key}`).toBe(false);
        for (const place of PLACES) {
          const here = onType && (role === 'admin' || place === 'inside');
          for (const id of recordsOf[key][place]) {
            const at = `${role} ${key} ${place}`;
            expect(await store.allows(TYPE[key], 'post', id), `${at}: post`).toBe(here);
            // An action no role names is refused, also where the role posts.
            expect(await store.allows(TYPE[key], 'approve', id), `${at}: approve`).toBe(false);
            // No role names `export`: a file holds what the role reads.
            expect(await store.allows(TYPE[key], 'export', id), `${at}: export`).toBe(
              EXPECTED[role][key][place].read === 'shown',
            );
          }
        }
      }
      expect(await store.allows(PRODUCT, 'post'), `${role} posts products`).toBe(false);
      expect(await store.allows(PRODUCT, 'approve'), `${role} approves products`).toBe(false);
    }
  }, 60_000);

  it('hides every cost of stock from every role but admin, in the rules and in the rows', async () => {
    const shown: Record<StockKey, string> = {
      stock_move: posted.inside,
      stock_move_line: postedLine.inside,
      stock_entry: entry.inside,
      stock_balance: balance.inside,
      stock_reorder: (await recordIn('stock_reorder', 'inside')).id,
    };
    const costs = Object.fromEntries(
      STOCK.map((key) => [
        key,
        typeOf(TYPE[key])
          .fields.filter((field) => field.tags?.includes('financial'))
          .map((field) => field.id)
          .sort(),
      ]),
    ) as Record<StockKey, string[]>;
    expect(costs.stock_move_line).toContain(f('stock_move_line', 'given_value'));
    expect(Object.values(costs).flat()).toHaveLength(9);
    for (const role of EVERY_ROLE) {
      const policy = buildAccessPolicy([roleOf(role)], { ...attributes, id: USER });
      for (const key of STOCK) {
        if (EXPECTED[role][key].inside.read !== 'shown') continue;
        const at = `${role} ${key}`;
        // Exactly the costs: nothing else of stock is kept from a role that reads it.
        expect([...(policy.types[TYPE[key]]?.hidden ?? [])].sort(), at).toEqual(
          role === 'admin' ? [] : costs[key],
        );
        const row = await as(role).get(TYPE[key], shown[key]);
        const page = await as(role).list({ typeId: TYPE[key], filter: byId(shown[key]) });
        for (const values of [row?.values, page.rows[0]?.values]) {
          expect(values, at).toBeDefined();
          const told = costs[key].filter((id) => id in (values ?? {}));
          expect(told, at).toEqual(role === 'admin' ? costs[key] : []);
        }
      }
    }
  });

  it('roles held together, whichever, show no cost, bring no `post` and write nothing they would not alone', () => {
    const others = EVERY_ROLE.filter((role) => role !== 'admin');
    const sets: AnyRole[][] = [[]];
    for (const role of others) sets.push(...sets.map((held) => [...held, role]));
    expect(sets).toHaveLength(8);
    const policyOf = (held: readonly AnyRole[]) =>
      buildAccessPolicy(held.map(roleOf), { ...attributes, id: USER }).types;
    const alone = policyOf(['warehouse']);
    for (const held of sets.filter((roles) => roles.length > 0)) {
      const types = policyOf(held);
      for (const typeId of [PRODUCT, ...Object.values(TYPE)]) {
        const got = types[typeId];
        if (!got?.read.allow) continue;
        const at = `${held.join(' and ')}: ${typeOf(typeId).key}`;
        for (const field of typeOf(typeId).fields) {
          if (field.tags?.includes('financial')) expect(got.hidden, at).toContain(field.id);
        }
        const writes = held.includes('warehouse') ? alone[typeId] : undefined;
        for (const action of ['create', 'update', 'delete'] as const) {
          expect(got[action], `${at}.${action}`).toEqual(writes?.[action] ?? { allow: false });
        }
        const post = typeId === MOVE ? writes?.actions?.post : undefined;
        expect(got.actions?.post, `${at}.post`).toEqual(post);
      }
    }
  });

  it('a new line on a move outside is refused as on one that is not there, posted or not', async () => {
    const refused = async (move: string) => {
      const values = {
        ...valuesOf('stock_move_line', 'inside'),
        [f('stock_move_line', 'move')]: move,
      };
      const error = await as('warehouse')
        .create(LINE, { values })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ValidationError);
      return (error as ValidationError).issues;
    };
    const none = await refused(newId());
    expect(await refused(draft.outside)).toEqual(none);
    expect(await refused(posted.outside)).toEqual(none);
  });

  it('a cost that warehouse sends is dropped, and one another member entered stays', async () => {
    const COST = f('stock_move_line', 'unit_cost');
    const store = as('warehouse');
    const made = await store.create(LINE, {
      values: { ...valuesOf('stock_move_line', 'inside'), [COST]: EUR(1) },
    });
    expect(made.values).not.toHaveProperty(COST);
    // The known limit of the design: a receipt of this role has no cost until another enters it.
    expect((await sys().get(LINE, made.id))?.values[COST] ?? null).toBeNull();
    const priced = await as('admin').update(LINE, made.id, {
      expectedVersion: made.version,
      values: { [COST]: EUR(900) },
    });
    const saved = await store.update(LINE, made.id, {
      expectedVersion: priced.version,
      values: { [COST]: EUR(1), [f('stock_move_line', 'quantity')]: 3 },
    });
    expect(saved.values).not.toHaveProperty(COST);
    const kept = (await sys().get(LINE, made.id))?.values;
    expect(kept?.[COST]).toEqual(EUR(900));
    expect(kept?.[f('stock_move_line', 'quantity')]).toBe(3);
  });

  it('admin can give every role away; without `post` it could not give `warehouse`', () => {
    const admin = roleOf('admin');
    for (const role of EVERY_ROLE)
      expect(covers([admin], roleOf(role)), role).toEqual({ ok: true });
    const rules = structuredClone(admin.rules);
    const { actions: _post, ...withoutPost } = rules[MOVE] ?? {};
    rules[MOVE] = withoutPost;
    expect(covers([{ ...admin, rules }], roleOf('warehouse'))).toEqual({
      ok: false,
      reasons: [{ path: `rules.${MOVE}.actions.post`, code: 'exceeds_own_rights' }],
    });
    for (const role of ['sales', 'viewer'] as const) {
      expect(covers([roleOf(role)], roleOf('warehouse')).ok, role).toBe(false);
    }
    // Nor may whoever works in a warehouse hand out the right to see a cost.
    expect(covers([roleOf('warehouse')], admin).ok).toBe(false);
  });
});
