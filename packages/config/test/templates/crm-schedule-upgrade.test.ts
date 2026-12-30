// The CRM template's booking type arrives by an upgrade (step TSCHS02, Q37.31): a tenant on the CRM
// version before `schedule_booking`, with a field of its own on `deal`, is planned onto the full
// template. The plan has no issue and adds the type; each role has on it the rights it has on `task`.
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  parseConfigDoc,
  planUpgrade,
  stackIssues,
  type UpgradeCurrent,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const full = parseConfigDoc(crm.doc);
const typeOf = (key: string): ConfigObject => {
  const found = full.objects.find((o) => o.kind === 'record_type' && o.key === key);
  if (!found) throw new Error(`crm has no record type ${key}`);
  return found;
};
const BOOKING = typeOf('schedule_booking').id;
const TASK = typeOf('task').id;
const DEAL = typeOf('deal').id;
const OWN_FIELD = '0190f300-0000-7000-8000-000000037901';
const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;

function withoutBooking(doc: ConfigDoc): ConfigDoc {
  const objects = doc.objects
    .filter((o) => o.id !== BOOKING && typeIdOf(o) !== BOOKING)
    .map((o) => {
      if (o.kind !== 'role') return o;
      const body = o.body as { rules: Record<string, unknown> };
      const rules = Object.fromEntries(Object.entries(body.rules).filter(([id]) => id !== BOOKING));
      return { ...o, body: { ...body, rules } } as ConfigObject;
    });
  return { ...doc, objects };
}

const before = withoutBooking(full);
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
const ownField = {
  id: OWN_FIELD,
  kind: 'field',
  key: 'x_source',
  rev: 1,
  body: { typeId: DEAL, type: 'text', name: { en: 'Source' }, order: 900 },
} as ConfigObject;
const current: UpgradeCurrent = {
  layers: [{ templateId: crm.id, version: 1, doc: before }],
  doc: { schemaVersion: full.schemaVersion, objects: [ownField] },
};

describe('the CRM upgrade that brings the booking type', () => {
  it('plans without an issue and adds the type and its fields', () => {
    expect(stackIssues(current)).toEqual([]);
    const plan = planUpgrade(current, target);
    expect(plan.issues).toEqual([]);
    const added = plan.items.filter((i) => i.change === 'added');
    expect(added.filter((i) => i.kind === 'record_type').map((i) => i.key)).toEqual([
      'schedule_booking',
    ]);
    expect(added.filter((i) => i.kind === 'field')).toHaveLength(11);
    expect(plan.doc.objects).toEqual([ownField]);
  });

  it('gives each role on bookings exactly its rights on tasks, without a fields map', () => {
    const every = full.objects.filter((o) => o.kind === 'role');
    expect(every.map((o) => o.key).sort()).toEqual(['admin', 'sales', 'viewer', 'warehouse']);
    // `warehouse` (T16CS15) works on stock alone: no rule on tasks, so none on bookings.
    const roles = every.filter((o) => o.key !== 'warehouse');
    const stockOnly = every.find((o) => o.key === 'warehouse')?.body as {
      rules: Record<string, unknown>;
    };
    for (const id of [TASK, BOOKING]) expect(Object.keys(stockOnly.rules)).not.toContain(id);
    for (const role of roles) {
      const rules = (role.body as { rules: Record<string, Record<string, unknown>> }).rules;
      expect(rules[BOOKING], role.key).toEqual(rules[TASK]);
      expect(rules[BOOKING], role.key).not.toHaveProperty('fields');
    }
  });
});
