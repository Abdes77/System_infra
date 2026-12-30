// The CRM template's `product` type, the company's invoicing fields and the country rule arrive by
// an upgrade (step T15IS01a, Q15.60): a tenant on the CRM version before, with a field of its own
// on `company` and its own change to a role, is planned onto the full template with no issue, and
// its own changes stay. A second tenant has its own "country" and "vat_number": a tenant's keys
// start with `x_` (`reserved_key` otherwise), so those stand beside the template's. A document
// that holds the bare keys all the same is a `duplicate_key` until the keys are renamed or the
// fields removed.
import { join } from 'node:path';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  effectiveConfig,
  parseConfigDoc,
  planUpgrade,
  stackIssues,
  type UpgradeCurrent,
} from '@erp/config';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const full = parseConfigDoc(crm.doc);
const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;
const find = (kind: ConfigObject['kind'], key: string, typeId?: string): ConfigObject => {
  const found = full.objects.find(
    (o) => o.kind === kind && o.key === key && (typeId === undefined || typeIdOf(o) === typeId),
  );
  if (!found) throw new Error(`crm has no ${kind} ${key}`);
  return found;
};
const PRODUCT = find('record_type', 'product').id;
const COMPANY = find('record_type', 'company').id;
/** The stock types (step T16CS03) refer to products, so a CRM without products has none of them. */
const STOCK_FIELDS = {
  stock_balance: 10,
  stock_entry: 15,
  stock_move: 18,
  stock_move_line: 13,
  stock_reorder: 5,
};
const STOCK = Object.keys(STOCK_FIELDS).map((key) => find('record_type', key).id);
const NEW_TYPES = [PRODUCT, ...STOCK];
const VIEWER = find('role', 'viewer').id;
/** The role of the stock types (T16CS15), which arrived after them: no CRM before had it. */
const WAREHOUSE = find('role', 'warehouse');
const MOVE = find('record_type', 'stock_move').id;
const BALANCE = find('record_type', 'stock_balance').id;
const PHONE = find('field', 'phone', COMPANY).id;
const UNIT_PRICE = find('field', 'unit_price', PRODUCT).id;
const STANDARD_COST = find('field', 'standard_cost', PRODUCT).id;
const COMPANY_FIELDS = [
  'vat_number',
  'registration_number',
  'country',
  'billing_address',
  'billing_email',
  'peppol_id',
  'payment_terms_days',
];
const NEW_FIELDS = COMPANY_FIELDS.map((key) => find('field', key, COMPANY).id);

interface Rules {
  rules: Record<string, { read?: unknown; fields?: Record<string, string> }>;
}

/** The CRM document as it was before this step, and so before the stock types too. */
function withoutProduct(doc: ConfigDoc): ConfigDoc {
  const objects = doc.objects
    .filter(
      (o) =>
        !NEW_TYPES.includes(o.id) &&
        !NEW_TYPES.includes(typeIdOf(o) ?? '') &&
        o.id !== WAREHOUSE.id &&
        !NEW_FIELDS.includes(o.id),
    )
    .map((o) => {
      if (o.id === COMPANY) {
        const { rules: _rules, ...body } = o.body as Record<string, unknown>;
        return { ...o, body } as ConfigObject;
      }
      if (o.kind !== 'role') return o;
      const body = o.body as Rules;
      const rules = Object.fromEntries(
        Object.entries(body.rules).filter(([id]) => !NEW_TYPES.includes(id)),
      );
      return { ...o, body: { ...body, rules } } as ConfigObject;
    });
  return { ...doc, objects };
}

const before = withoutProduct(full);
const changed = new Set(
  before.objects
    .filter(
      (o) =>
        JSON.stringify(full.objects.find((x) => x.id === o.id)?.body) !== JSON.stringify(o.body),
    )
    .map((o) => o.id),
);
const target: ConfigLayer = {
  templateId: crm.id,
  version: 2,
  doc: {
    ...full,
    objects: full.objects.map((o) => (changed.has(o.id) ? { ...o, rev: o.rev + 1 } : o)),
  },
};
const layer: ConfigLayer = { templateId: crm.id, version: 1, doc: before };
const empty: ConfigDoc = { schemaVersion: full.schemaVersion, objects: [] };
/** A tenant's document as its builder writes it. */
const tenantDoc = (ops: Parameters<typeof applyOps>[1], doc: ConfigDoc = empty): ConfigDoc =>
  applyOps({ owner: 'tenant', layers: [layer], base: empty, doc, patches: true }, ops);
const tenant = (doc: ConfigDoc): UpgradeCurrent => ({ layers: [layer], doc });
const ownField = (id: string, key: string, name: string) => ({
  op: 'add' as const,
  object: {
    id,
    kind: 'field' as const,
    key,
    body: { typeId: COMPANY, type: 'text' as const, name: { en: name }, order: 900 },
  },
});
const upgraded = (doc: ConfigDoc) => effectiveConfig({ layers: [target], doc }).objects;

describe('the CRM upgrade that brings products and the invoicing fields of a company', () => {
  it('knows which objects of the template it changes', () => {
    expect([...changed].sort()).toEqual(
      [COMPANY, find('role', 'admin').id, find('role', 'sales').id, VIEWER].sort(),
    );
  });

  it('adds the type, the fields and the rule, and keeps the tenant changes', () => {
    const viewer = before.objects.find((o) => o.id === VIEWER) as ConfigObject;
    const body = viewer.body as Rules;
    const source = newId();
    const current = tenant(
      tenantDoc([
        ownField(source, 'x_source', 'Source'),
        {
          op: 'update',
          id: VIEWER,
          body: {
            ...body,
            rules: {
              ...body.rules,
              [COMPANY]: { ...body.rules[COMPANY], fields: { [PHONE]: 'hidden' } },
            },
          } as never,
        },
      ]),
    );
    expect(stackIssues(current)).toEqual([]);
    const plan = planUpgrade(current, target);
    expect(plan.issues).toEqual([]);
    const added = plan.items.filter((i) => i.change === 'added');
    expect(
      added
        .filter((i) => i.kind === 'record_type')
        .map((i) => i.key)
        .sort(),
    ).toEqual(['product', ...Object.keys(STOCK_FIELDS)]);
    expect(added.filter((i) => i.kind === 'field').map((i) => i.key)).toEqual(
      expect.arrayContaining(COMPANY_FIELDS),
    );
    expect(added.filter((i) => i.kind === 'role').map((i) => i.key)).toEqual(['warehouse']);
    // Nine fields of `product`, seven of `company`, those of the five stock types and their role.
    expect(added).toHaveLength(1 + 9 + 7 + 5 + (10 + 15 + 18 + 13 + 5) + 1);
    expect(
      plan.items
        .filter((i) => i.change !== 'added')
        .map((i) => [i.key, i.change])
        .sort(),
    ).toEqual([
      ['admin', 'changed'],
      ['company', 'changed'],
      ['sales', 'changed'],
      ['viewer', 'merged'],
    ]);

    const live = upgraded(plan.doc);
    const company = live.find((o) => o.id === COMPANY)?.body as { rules?: unknown[] };
    expect(company.rules).toHaveLength(1);
    expect(company.rules).toEqual(
      (find('record_type', 'company').body as { rules?: unknown[] }).rules,
    );
    expect(live.filter((o) => o.kind === 'field' && typeIdOf(o) === PRODUCT)).toHaveLength(9);
    for (const [key, count] of Object.entries(STOCK_FIELDS)) {
      const { id } = find('record_type', key);
      expect(
        live.filter((o) => o.kind === 'field' && typeIdOf(o) === id),
        key,
      ).toHaveLength(count);
    }
    expect(live.find((o) => o.id === source)?.key).toBe('x_source');
    const { rules } = (live.find((o) => o.id === VIEWER) as ConfigObject).body as Rules;
    expect(rules[COMPANY]?.fields).toEqual({ [PHONE]: 'hidden' });
    expect(rules[PRODUCT]).toEqual({
      read: { allow: true },
      fields: { [UNIT_PRICE]: 'hidden', [STANDARD_COST]: 'hidden' },
    });
    // The cost of a product and every cost of stock come hidden for every role but `admin`.
    const rulesOf = (key: string) =>
      (live.find((o) => o.id === find('role', key).id) as ConfigObject).body as Rules;
    expect(rulesOf('sales').rules[PRODUCT]).toEqual({
      read: { allow: true },
      fields: { [STANDARD_COST]: 'hidden' },
    });
    const allow = { allow: true };
    const readOf = (id: string) => {
      const costs = full.objects.filter(
        (o) =>
          typeIdOf(o) === id &&
          (o.body as { tags?: string[] }).tags?.includes('financial') === true,
      );
      return {
        read: allow,
        ...(costs.length > 0
          ? { fields: Object.fromEntries(costs.map((o) => [o.id, 'hidden'])) }
          : {}),
      };
    };
    for (const id of STOCK) {
      expect(rulesOf('admin').rules[id]).toEqual({
        ...{ read: allow, create: allow, update: allow, delete: allow },
        ...(id === MOVE ? { actions: { post: allow } } : {}),
      });
      expect(rulesOf('sales').rules[id]).toEqual(id === BALANCE ? readOf(id) : undefined);
      expect(rules[id]).toEqual(readOf(id));
    }
    expect(live.find((o) => o.id === WAREHOUSE.id)?.body).toEqual(WAREHOUSE.body);
  });

  it('brings the roles of stock to a tenant that changed its roles while admin only read the stock types', () => {
    // The CRM of T16CS03: the stock types are there, `admin` reads them and no other role has a rule.
    const ADMIN = find('role', 'admin').id;
    const SALES = find('role', 'sales').id;
    const read = { allow: true };
    const rulesIn = (o: ConfigObject) => (o.body as Rules).rules;
    const readOnly: ConfigDoc = {
      ...full,
      objects: full.objects
        .filter((o) => o.id !== WAREHOUSE.id)
        .map((o) => {
          if (o.kind !== 'role') return o;
          const rules = Object.fromEntries(
            Object.entries(rulesIn(o)).flatMap(([id, rule]): [string, unknown][] => {
              if (!STOCK.includes(id)) return [[id, rule]];
              return o.id === ADMIN ? [[id, { read }]] : [];
            }),
          );
          return { ...o, body: { ...o.body, rules } } as ConfigObject;
        }),
    };
    const from: ConfigLayer = { templateId: crm.id, version: 1, doc: readOnly };
    const roles = [ADMIN, SALES, VIEWER];
    const to: ConfigLayer = {
      templateId: crm.id,
      version: 2,
      doc: {
        ...full,
        objects: full.objects.map((o) => (roles.includes(o.id) ? { ...o, rev: o.rev + 1 } : o)),
      },
    };
    // The tenant hides a phone number from each role, and let `sales` read balances with their costs.
    const doc = applyOps(
      { owner: 'tenant', layers: [from], base: empty, doc: empty, patches: true },
      roles.map((id) => {
        const { body } = readOnly.objects.find((o) => o.id === id) as ConfigObject;
        const { rules } = body as Rules;
        const own = {
          ...rules,
          [COMPANY]: { ...rules[COMPANY], fields: { [PHONE]: 'hidden' } },
          ...(id === SALES ? { [BALANCE]: { read } } : {}),
        };
        return { op: 'update' as const, id, body: { ...body, rules: own } as never };
      }),
    );
    const plan = planUpgrade({ layers: [from], doc }, to);
    expect(plan.issues).toEqual([]);
    const sales = plan.items.find((i) => i.id === SALES);
    expect(sales?.units).toContainEqual(
      expect.objectContaining({ unit: `/rules/${BALANCE}`, status: 'both', take: 'tenant' }),
    );
    const live = effectiveConfig({ layers: [to], doc: plan.doc }).objects;
    expect(live.find((o) => o.id === WAREHOUSE.id)?.body).toEqual(WAREHOUSE.body);
    for (const id of roles) {
      const got = rulesIn(live.find((o) => o.id === id) as ConfigObject);
      const template = rulesIn(full.objects.find((o) => o.id === id) as ConfigObject);
      expect(got[COMPANY]?.fields).toEqual({ [PHONE]: 'hidden' });
      // Exactly the template's rights on stock: `post` arrives, and every cost comes hidden.
      for (const type of STOCK) {
        // But for the one the tenant gave itself, which stays and is shown to staff as a choice.
        const own = id === SALES && type === BALANCE;
        expect(got[type], `${id} ${type}`).toEqual(own ? { read } : template[type]);
      }
    }
  });

  it('refuses a tenant the bare keys, so its own country and VAT number stand beside', () => {
    expect(() => tenantDoc([ownField(newId(), 'country', 'Country')])).toThrow(
      expect.objectContaining({ issues: [expect.objectContaining({ code: 'reserved_key' })] }),
    );
    const [country, vat] = [newId(), newId()];
    const current = tenant(
      tenantDoc([
        ownField(country, 'x_country', 'Country'),
        ownField(vat, 'x_vat_number', 'VAT number'),
      ]),
    );
    const plan = planUpgrade(current, target);
    expect(plan.issues).toEqual([]);
    expect(plan.items.filter((i) => i.id === country || i.id === vat)).toEqual([]);
    expect(plan.doc).toEqual(current.doc);
    const live = upgraded(plan.doc);
    expect(
      live
        .filter((o) => o.kind === 'field' && typeIdOf(o) === COMPANY)
        .map((o) => o.key)
        .filter((k) => k.endsWith('country') || k.endsWith('vat_number'))
        .sort(),
    ).toEqual(['country', 'vat_number', 'x_country', 'x_vat_number']);
  });

  it('answers duplicate_key for bare keys held all the same, until renamed or removed', () => {
    // No builder writes such a document; ids made now sort after the template's.
    const [country, vat] = [newId(), newId()];
    const holding = (keys: [string, string]): ConfigDoc => ({
      ...empty,
      objects: [
        { ...ownField(country, keys[0], 'Country').object, rev: 1 },
        { ...ownField(vat, keys[1], 'VAT number').object, rev: 1 },
      ],
    });
    const clash = planUpgrade(tenant(holding(['country', 'vat_number'])), target);
    expect(clash.issues).toEqual(
      [country, vat].sort().flatMap((id) => [
        { path: `objects.${id}`, code: 'duplicate_key' },
        { path: `objects.${id}`, code: 'reserved_key' },
      ]),
    );

    // Renamed: no issue, and the fields keep their ids, under which the records hold the values.
    const renamed = planUpgrade(tenant(holding(['x_country', 'x_vat_number'])), target);
    expect(renamed.issues).toEqual([]);
    expect(renamed.doc.objects.map((o) => [o.id, o.key])).toEqual(
      [
        [country, 'x_country'],
        [vat, 'x_vat_number'],
      ].sort(),
    );

    const removed = planUpgrade(tenant(empty), target);
    expect(removed.issues).toEqual([]);
  });
});
