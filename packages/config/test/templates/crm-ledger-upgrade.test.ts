// The CRM template's ledger types arrive by an upgrade (step T18LS06; docs/design/part-18.md 3.4):
// a tenant on the CRM version before them, with a field of its own on `company`, is planned onto the
// full template. The plan has no issue and adds the five types with their fields and the role
// `finance` (T18LS17). Apart from the rules on the new types nothing of the tenant changes.
import { join } from 'node:path';
import {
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
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const full = parseConfigDoc(crm.doc);
const LEDGER_KEYS = [
  'ledger_account',
  'ledger_cost_center',
  'ledger_entry',
  'ledger_line',
  'ledger_project',
];
const typeOf = (key: string): ConfigObject => {
  const found = full.objects.find((o) => o.kind === 'record_type' && o.key === key);
  if (!found) throw new Error(`crm has no record type ${key}`);
  return found;
};
const LEDGER = new Set(LEDGER_KEYS.map((key) => typeOf(key).id));
const COMPANY = typeOf('company').id;
const OWN_FIELD = '0190f300-0000-7000-8000-000000018901';
const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;
const isLedger = (o: ConfigObject) => LEDGER.has(o.id) || LEDGER.has(typeIdOf(o) ?? '');

/** The role that arrived with the ledger's rules (T18LS17). */
const isFinance = (o: ConfigObject) => o.kind === 'role' && o.key === 'finance';

/** The CRM document as it was before: without the five types, their fields, rules and `finance`. */
const before: ConfigDoc = {
  ...full,
  objects: full.objects
    .filter((o) => !isLedger(o) && !isFinance(o))
    .map((o) => {
      if (o.kind !== 'role') return o;
      const body = o.body as { rules: Record<string, unknown> };
      const rules = Object.fromEntries(
        Object.entries(body.rules).filter(([typeId]) => !LEDGER.has(typeId)),
      );
      return { ...o, body: { ...body, rules } } as ConfigObject;
    }),
};
// configuration.md §6.6: an object a new template version changes has a greater `rev`.
const changed = before.objects
  .filter((o) => {
    const now = full.objects.find((x) => x.id === o.id);
    return JSON.stringify(now?.body) !== JSON.stringify(o.body);
  })
  .map((o) => o.id);
const target: ConfigLayer = {
  templateId: crm.id,
  version: 2,
  doc: {
    ...full,
    objects: full.objects.map((o) => (changed.includes(o.id) ? { ...o, rev: o.rev + 1 } : o)),
  },
};
const ownField = {
  id: OWN_FIELD,
  kind: 'field',
  key: 'x_region',
  rev: 1,
  body: { typeId: COMPANY, type: 'text', name: { en: 'Region' }, order: 900 },
} as ConfigObject;
const current: UpgradeCurrent = {
  layers: [{ templateId: crm.id, version: 1, doc: before }],
  doc: { schemaVersion: full.schemaVersion, objects: [ownField] },
};

describe('the CRM upgrade that brings the ledger types', () => {
  it('the version before is sound on its own and names nothing of the ledger', () => {
    expect(stackIssues(current)).toEqual([]);
    const text = JSON.stringify(before);
    for (const o of full.objects.filter(isLedger)) expect(text, o.key).not.toContain(o.id);
  });

  it('plans without an issue: five types with their fields added, only roles changed besides', () => {
    const plan = planUpgrade(current, target);
    expect(plan.issues).toEqual([]);
    const added = plan.items.filter((i) => i.change === 'added');
    expect(
      added
        .filter((i) => i.kind === 'record_type')
        .map((i) => i.key)
        .sort(),
    ).toEqual(LEDGER_KEYS);
    expect(added.map((i) => i.id).sort()).toEqual(
      full.objects
        .filter((o) => isLedger(o) || isFinance(o))
        .map((o) => o.id)
        .sort(),
    );
    const others = plan.items.filter((i) => i.change !== 'added');
    expect(others.map((i) => i.id).sort()).toEqual([...changed].sort());
    for (const i of others) expect([i.kind, i.change], i.key).toEqual(['role', 'changed']);
    expect(plan.doc.objects).toEqual([ownField]);
  });

  it('the upgraded stack is sound and holds the types and the own field', () => {
    const stack = { layers: [target], doc: planUpgrade(current, target).doc };
    expect(stackIssues(stack)).toEqual([]);
    const { types } = toSchemaView(effectiveConfig(stack));
    for (const key of LEDGER_KEYS) expect(types.map((t) => t.key)).toContain(key);
    const company = types.find((t) => t.id === COMPANY);
    expect(company?.fields.map((f) => f.id)).toContain(OWN_FIELD);
  });
});
