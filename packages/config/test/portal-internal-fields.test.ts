// The fields for the company alone in the customer portal (permissions.md §3.12; finding T15U-F3,
// step T15US12): a column of a typed table that is `internal` is hidden from every role of the portal,
// whatever the role says, in the policy (`portalPolicy`) and in the configuration (`resolveConfig`),
// and what reads it with it. For members nothing changes. Pure: the document types are those the
// invoicing module maps; the portal and its links over HTTP are packages/server/test/isolation.
import { buildAccessPolicy, type RoleDef } from '@erp/permissions';
import { effectivePolicy, isInternalField, TYPED_TABLES, typedTable } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  fieldOf,
  invoiceDoc,
  invoiceSchema,
  typeByKey,
  withUsTax,
} from '../../records/test/documents/support.ts';
import { type ConfigDoc, resolveConfig } from '../src/index.ts';
import { portalPolicy } from '../src/portal-policy.ts';

const INTERNAL = ['tax_state', 'tax_calculation_ref', 'tax_account_ref', 'tax_transaction_ref'];
/** A formula of the workspace over one of them, and one over a field beside it. */
const [SPILLS, PLAIN] = [
  '0190a5e0-0000-7000-8000-0000000c0001',
  '0190a5e0-0000-7000-8000-0000000c0002',
];
const schema = withUsTax(invoiceSchema());
const invoice = typeByKey(schema, 'invoice');
for (const [id, key, reads] of [
  [SPILLS, 'x_account', 'tax_account_ref'],
  [PLAIN, 'x_buyer', 'buyer_city'],
] as const) {
  invoice.fields.push({ id, key, type: 'text', computed: { formula: `UPPER(${reads})` } });
}
const internal = INTERNAL.map((key) => fieldOf(invoice, key).id);
const shown = ['total', 'buyer_city', 'number'].map((key) => fieldOf(invoice, key).id);

const role = (fields: Record<string, 'readonly'> = {}): RoleDef => ({
  id: '0190a5e0-0000-7000-8000-0000000c0003',
  grants: {},
  rules: { [invoice.id]: { read: { allow: true }, update: { allow: true }, fields } },
});
const hiddenFor = (of: RoleDef) =>
  effectivePolicy(portalPolicy(buildAccessPolicy([of], { id: 'somebody' }), schema), schema).types[
    invoice.id
  ]?.hidden ?? [];

describe('a field for the company alone', () => {
  it('is one of the four columns between the company and its tax provider, and no other', () => {
    const declared = TYPED_TABLES.flatMap(({ table, columns }) =>
      Object.entries(columns).flatMap(([column, of]) =>
        of.internal ? [`${table}.${column}`] : [],
      ),
    );
    expect(declared.sort()).toEqual(INTERNAL.map((column) => `rt_invoice.${column}`).sort());
    // A person never writes one, so hiding it takes no write away.
    for (const column of INTERNAL) {
      expect(typedTable('rt_invoice')?.columns[column]?.system, column).toBe(true);
    }
    const type = typeByKey(schema, 'invoice_line');
    expect(type.fields.some((field) => isInternalField(type, field))).toBe(false);
  });

  it('is hidden from a role of the portal that says nothing of it, and what reads it too', () => {
    const hidden = hiddenFor(role());
    for (const id of [...internal, SPILLS]) expect(hidden).toContain(id);
    for (const id of [...shown, PLAIN]) expect(hidden).not.toContain(id);
  });

  it('is hidden whatever the role says of it, and by a policy for every type alike', () => {
    const said = Object.fromEntries(internal.map((id) => [id, 'readonly' as const]));
    expect(hiddenFor(role(said))).toEqual(expect.arrayContaining(internal));
    const all = buildAccessPolicy([role()], { id: 'somebody' }).types[invoice.id];
    const policy = portalPolicy({ types: {}, all } as never, schema);
    expect(policy.all?.hidden).toEqual(expect.arrayContaining(internal));
  });

  it('changes neither the policy it was given nor a schema without such a field', () => {
    const built = buildAccessPolicy([role()], { id: 'somebody' });
    const before = structuredClone(built);
    portalPolicy(built, schema);
    expect(built).toEqual(before);
    expect(portalPolicy(built, invoiceSchema())).toBe(built);
  });

  it('is in no configuration of the portal; a member sees it as before', () => {
    const { id, ...body } = role();
    const resolved = (audience: 'members' | 'portal') => {
      const said = audience === 'portal' ? { audience } : {};
      const objects = [
        ...invoiceDoc({}, schema),
        {
          id,
          kind: 'role',
          key: 'x_reader',
          rev: 1,
          body: { name: { en: 'R' }, ...body, ...said },
        },
      ];
      const doc = { schemaVersion: 2, objects } as unknown as ConfigDoc;
      const input = { layers: [], doc, features: ['core', 'portal'] };
      return JSON.stringify(resolveConfig(input, [id], { id: 'somebody' }, { audience }));
    };
    const [portal, members] = [resolved('portal'), resolved('members')];
    for (const field of [...internal, SPILLS]) {
      expect(portal).not.toContain(field);
      expect(members).toContain(field);
    }
    for (const field of [...shown, PLAIN]) expect(portal).toContain(field);
  });
});
