// The fields of US sales tax arrive by an upgrade (step T15US05, Q15.131): a tenant on the CRM
// version before, whose invoice types do not map the columns of migration 1540, still has a sound
// configuration, so it goes on publishing. It is planned onto the full template with no issue; the
// plan only adds the fields, and what the tenant changed or added itself stays.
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
/** The fields of this step, by type. */
const NEW: Record<string, string[]> = {
  company: ['address_line1', 'city', 'region', 'postal_code', 'tax_exempt'],
  product: ['tax_class'],
  invoice: [
    ...['buyer_line1', 'buyer_city', 'buyer_region', 'buyer_postal_code', 'tax_state'],
    ...['tax_calculation_ref', 'tax_account_ref', 'tax_transaction_ref'],
  ],
  invoice_line: ['credits_line'],
  invoice_tax: [
    ...['line', 'jurisdiction_level', 'jurisdiction_region', 'jurisdiction_name'],
    ...['jurisdiction_code', 'taxability_reason'],
  ],
};
const COMPANY = find('record_type', 'company').id;
const INVOICE = find('record_type', 'invoice').id;
const VIEWER = find('role', 'viewer').id;
const NOTE = find('field', 'note', INVOICE).id;
const NEW_IDS = Object.entries(NEW)
  .flatMap(([type, keys]) => keys.map((k) => find('field', k, find('record_type', type).id).id))
  .sort();

const layer: ConfigLayer = {
  templateId: crm.id,
  version: 1,
  doc: { ...full, objects: full.objects.filter((o) => !NEW_IDS.includes(o.id)) },
};
const target: ConfigLayer = { templateId: crm.id, version: 2, doc: full };
const empty: ConfigDoc = { schemaVersion: full.schemaVersion, objects: [] };
/** A tenant's document as its builder writes it, on the version before. */
const tenantDoc = (ops: Parameters<typeof applyOps>[1]): ConfigDoc =>
  applyOps({ owner: 'tenant', layers: [layer], base: empty, doc: empty, patches: true }, ops);
const ownField = (id: string, typeId: string, key: string) => ({
  op: 'add' as const,
  object: {
    id,
    kind: 'field' as const,
    key,
    body: { typeId, type: 'text' as const, name: { en: 'Own' }, order: 900 },
  },
});

describe('the CRM upgrade that brings the fields of US sales tax', () => {
  it('a tenant on the version before is sound and may change its configuration', () => {
    expect(NEW_IDS).toHaveLength(21);
    const text = JSON.stringify(layer.doc);
    for (const id of NEW_IDS) expect(text).not.toContain(id);
    expect(stackIssues({ layers: [layer], doc: empty })).toEqual([]);
    const doc = tenantDoc([ownField(newId(), INVOICE, 'x_project')]);
    expect(stackIssues({ layers: [layer], doc })).toEqual([]);
  });

  it('only adds the fields, and keeps the changes of the tenant', () => {
    const [city, project] = [newId(), newId()];
    const viewer = find('role', 'viewer').body as {
      rules: Record<string, { fields?: Record<string, string> }>;
    };
    const rule = viewer.rules[INVOICE];
    const fields = { ...rule?.fields, [NOTE]: 'hidden' };
    const note = find('field', 'note', INVOICE).body as Record<string, unknown>;
    const doc = tenantDoc([
      // Its own city stands beside the one of the template.
      ownField(city, COMPANY, 'x_city'),
      ownField(project, INVOICE, 'x_project'),
      { op: 'update', id: NOTE, body: { ...note, name: { en: 'Message' } } as never },
      {
        op: 'update',
        id: VIEWER,
        body: {
          ...viewer,
          rules: {
            ...viewer.rules,
            [INVOICE]: { ...rule, fields },
          },
        } as never,
      },
    ]);
    const current: UpgradeCurrent = { layers: [layer], doc };
    expect(stackIssues(current)).toEqual([]);

    const plan = planUpgrade(current, target);
    expect(plan.issues).toEqual([]);
    expect(plan.items.map((i) => i.change).filter((c) => c !== 'added')).toEqual([]);
    expect(plan.items.map((i) => i.id).sort()).toEqual(NEW_IDS);
    expect(plan.doc).toEqual(doc);

    const upgraded = { layers: [target], doc: plan.doc };
    expect(stackIssues(upgraded)).toEqual([]);
    const live = new Map(effectiveConfig(upgraded).objects.map((o) => [o.id, o]));
    for (const id of NEW_IDS) {
      expect(live.get(id)?.body).toEqual(full.objects.find((o) => o.id === id)?.body);
    }
    expect([live.get(city)?.key, live.get(project)?.key]).toEqual(['x_city', 'x_project']);
    expect(live.get(NOTE)?.body).toMatchObject({ name: { en: 'Message' } });
    expect(live.get(VIEWER)?.body).toMatchObject({ rules: { [INVOICE]: { ...rule, fields } } });
  });
});
