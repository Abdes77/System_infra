// Purchasing arrives by an upgrade (step T17OS04): a tenant on the CRM version with the invoice types
// (track T15I), with changes of its own to what the new version changes too, is planned onto the
// full template with no issue; it gets the four types, the fields and the rule of a supplier, the
// role `purchasing` and the rules of the other roles, and keeps its own changes. "The version
// before" is the present template without the objects of `purchasing-objects.ts`.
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
  toSchemaView,
  type UpgradeCurrent,
} from '@erp/config';
import { newId } from '@erp/db/id';
import { typedTable } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { PURCHASING_TYPES, purchasingIds, withoutPurchasing } from './purchasing-objects.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const full = parseConfigDoc(crm.doc);
const before = withoutPurchasing(full);
const NEW = purchasingIds(full);
const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;
const idOf = (kind: ConfigObject['kind'], key: string, typeId?: string): string => {
  const found = full.objects.find(
    (o) => o.kind === kind && o.key === key && (typeId === undefined || typeIdOf(o) === typeId),
  );
  if (!found) throw new Error(`crm has no ${kind} ${key}`);
  return found.id;
};
const COMPANY = idOf('record_type', 'company');
const PRODUCT = idOf('record_type', 'product');
const INVOICE = idOf('record_type', 'invoice');
const PHONE = idOf('field', 'phone', COMPANY);
const CURRENCY = idOf('field', 'supplier_currency', COMPANY);
const PURCHASE_PRICE = idOf('field', 'purchase_price', PRODUCT);
const VIEWER = idOf('role', 'viewer');
const SALES = idOf('role', 'sales');

interface Rule {
  read?: unknown;
  create?: unknown;
  fields?: Record<string, string>;
}
interface Role {
  rules: Record<string, Rule>;
}
const bodyIn = <T>(objects: ConfigObject[], id: string): T => {
  const found = objects.find((o) => o.id === id);
  if (!found) throw new Error(`no object ${id}`);
  return found.body as T;
};

/** The objects of both versions whose body the new one changes. */
const changed = new Set(
  before.objects
    .filter((o) => JSON.stringify(bodyIn(full.objects, o.id)) !== JSON.stringify(o.body))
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
const [OWN_FIELD, OWN_ROLE] = [newId(), newId()];

/** A tenant that renamed `company`, gave it a field, hides the phone from `viewer` and has a role. */
function customer(): UpgradeCurrent {
  const company = bodyIn<Record<string, unknown>>(before.objects, COMPANY);
  const viewer = bodyIn<Role>(before.objects, VIEWER);
  const doc = applyOps(
    { owner: 'tenant', layers: [layer], base: empty, doc: empty, patches: true },
    [
      {
        op: 'add',
        object: {
          id: OWN_FIELD,
          kind: 'field',
          key: 'x_source',
          body: { typeId: COMPANY, type: 'text', name: { en: 'Source' }, order: 900 },
        },
      },
      { op: 'update', id: COMPANY, body: { ...company, name: { en: 'Client' } } as never },
      {
        op: 'update',
        id: VIEWER,
        body: {
          ...viewer,
          rules: {
            ...viewer.rules,
            [COMPANY]: { ...viewer.rules[COMPANY], fields: { [PHONE]: 'hidden' } },
          },
        } as never,
      },
      {
        op: 'add',
        object: {
          id: OWN_ROLE,
          kind: 'role',
          key: 'x_buyer',
          body: {
            name: { en: 'Buyer' },
            grants: {},
            rules: { [PRODUCT]: { read: { allow: true } } },
          },
        },
      },
    ],
  );
  return { layers: [layer], doc };
}

describe('the CRM upgrade that brings purchasing', () => {
  it('starts from a sound version with the invoices and nothing of purchasing', () => {
    expect(stackIssues({ layers: [layer], doc: empty })).toEqual([]);
    expect(before.objects.some((o) => o.id === INVOICE)).toBe(true);
    const text = JSON.stringify(before);
    for (const id of [...NEW.types, ...NEW.fields, NEW.role]) expect(text, id).not.toContain(id);
    // Four types with the fields of their tables, four fields and a role.
    const columns = PURCHASING_TYPES.flatMap((key) =>
      Object.keys(typedTable(`rt_${key}`)?.columns ?? {}),
    );
    expect(full.objects.length - before.objects.length).toBe(4 + columns.length + 4 + 1);
    // Only a company and the roles of the version before change; `sales` is not among them.
    expect([...changed].sort()).toEqual(
      [COMPANY, idOf('role', 'admin'), VIEWER, idOf('role', 'finance')].sort(),
    );
  });

  it('adds the types, the fields and the role without an issue or a choice to make', () => {
    const current = customer();
    expect(stackIssues(current)).toEqual([]);
    const plan = planUpgrade(current, target);
    expect(plan.issues).toEqual([]);
    const added = plan.items.filter((i) => i.change === 'added').map((i) => i.id);
    const known = new Set(before.objects.map((o) => o.id));
    expect(added.sort()).toEqual(
      full.objects
        .map((o) => o.id)
        .filter((id) => !known.has(id))
        .sort(),
    );
    expect(
      plan.items
        .filter((i) => i.change !== 'added')
        .map((i) => [i.key, i.change])
        .sort(),
    ).toEqual([
      ['admin', 'changed'],
      ['company', 'merged'],
      ['finance', 'changed'],
      ['viewer', 'merged'],
    ]);
  });

  it('keeps what the tenant changed beside what the version brings', () => {
    const plan = planUpgrade(customer(), target);
    const stack = { layers: [target], doc: plan.doc };
    expect(stackIssues(stack)).toEqual([]);
    const live = effectiveConfig(stack).objects;

    const company = bodyIn<{ name: unknown; rules: unknown[] }>(live, COMPANY);
    expect(company.name).toEqual({ en: 'Client' });
    expect(company.rules).toEqual(bodyIn<{ rules: unknown[] }>(full.objects, COMPANY).rules);
    expect(company.rules).toContainEqual(expect.objectContaining({ fieldId: CURRENCY }));
    expect(live.find((o) => o.id === OWN_FIELD)?.key).toBe('x_source');
    expect(bodyIn<Role>(live, OWN_ROLE).rules).toEqual({ [PRODUCT]: { read: { allow: true } } });

    // The viewer: the tenant's own rule stays, the money of the new version is hidden all the same.
    const viewer = bodyIn<Role>(live, VIEWER).rules;
    expect(viewer[COMPANY]?.fields).toEqual({ [PHONE]: 'hidden' });
    expect(viewer[PRODUCT]?.fields).toMatchObject({ [PURCHASE_PRICE]: 'hidden' });
    for (const id of [PRODUCT, ...NEW.types]) {
      expect(viewer[id], id).toEqual(bodyIn<Role>(full.objects, VIEWER).rules[id]);
    }
    expect(bodyIn<Role>(live, NEW.role)).toEqual(bodyIn<Role>(full.objects, NEW.role));
    expect(bodyIn<Role>(live, SALES)).toEqual(bodyIn<Role>(before.objects, SALES));

    const schema = toSchemaView(effectiveConfig(stack));
    for (const id of NEW.types)
      expect(
        schema.types.some((t) => t.id === id),
        id,
      ).toBe(true);
  });

  const UNIT_PRICE = idOf('field', 'unit_price', PRODUCT);
  const CODE = idOf('field', 'code', PRODUCT);
  const read = { allow: true };
  it.each<[string, Rule, Rule]>([
    [
      'hides one more field',
      { read, fields: { [UNIT_PRICE]: 'hidden', [CODE]: 'hidden' } },
      { read, fields: { [UNIT_PRICE]: 'hidden', [CODE]: 'hidden', [PURCHASE_PRICE]: 'hidden' } },
    ],
    [
      'lets a viewer create products',
      { read, create: { allow: true }, fields: { [UNIT_PRICE]: 'hidden' } },
      {
        read,
        create: { allow: true },
        fields: { [UNIT_PRICE]: 'hidden', [PURCHASE_PRICE]: 'hidden' },
      },
    ],
    ['shows a viewer the sales price', { read }, { read, fields: { [PURCHASE_PRICE]: 'hidden' } }],
  ])('a tenant that %s keeps that, and the viewer gets no purchase price', (_what, own, after) => {
    const viewer = bodyIn<Role>(before.objects, VIEWER);
    expect(viewer.rules[PRODUCT]).toEqual({ read, fields: { [UNIT_PRICE]: 'hidden' } });
    const doc = applyOps(
      { owner: 'tenant', layers: [layer], base: empty, doc: empty, patches: true },
      [
        {
          op: 'update',
          id: VIEWER,
          body: { ...viewer, rules: { ...viewer.rules, [PRODUCT]: own } } as never,
        },
      ],
    );
    const current: UpgradeCurrent = { layers: [layer], doc };
    expect(bodyIn<Role>(effectiveConfig(current).objects, VIEWER).rules[PRODUCT]).toEqual(own);
    const plan = planUpgrade(current, target);
    expect(plan.issues).toEqual([]);
    const stack = { layers: [target], doc: plan.doc };
    expect(stackIssues(stack)).toEqual([]);
    expect(bodyIn<Role>(effectiveConfig(stack).objects, VIEWER).rules[PRODUCT]).toEqual(after);
  });
});
