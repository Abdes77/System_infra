// The qualification fields of the CRM template's lead arrive by an upgrade (step TINB4S01,
// QINB.60): a tenant on the CRM version of TINB, whose `lead` has eight fields, is planned onto
// the full template. The plan has no issue, adds the eleven fields and changes nothing else. The
// assessment map `templates/crm/inbox/lead-map.json` (QINB.61) names fields and options the
// template has, and is no part of the template's document.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type ConfigDoc,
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
const P = '0190f200-0000-7000-8000-0000000';
const LEAD = `${P}36003`;
/** What this step added, as `[key, type]`: the ids `...036309` to `...036319`, in this order. */
const ADDED = [
  ['address', 'text'],
  ['service', 'text'],
  ['urgency', 'choice'],
  ['budget', 'money'],
  ['score', 'number'],
  ['qualified', 'boolean'],
  ['status', 'choice'],
  ['reasons', 'longText'],
  ['missing', 'longText'],
  ['assessed_at', 'dateTime'],
  ['merged_into', 'reference'],
] as const;
const ADDED_IDS = ADDED.map((_, i) => `${P}${36309 + i}`);
const OWN_FIELD = '0190f300-0000-7000-8000-000000036911';

type Body = Record<string, unknown> & {
  type: string;
  name: Record<string, string>;
  options?: { id: string; label: Record<string, string> }[];
};
const leadFields = full.objects.filter(
  (o) => o.kind === 'field' && (o.body as { typeId?: string }).typeId === LEAD,
);
const bodyOf = (key: string): Body => {
  const found = leadFields.find((o) => o.key === key);
  if (!found) throw new Error(`lead has no field ${key}`);
  return found.body as Body;
};

const before: ConfigDoc = {
  ...full,
  objects: full.objects.filter((o) => !ADDED_IDS.includes(o.id)),
};
const ownField = {
  id: OWN_FIELD,
  kind: 'field',
  key: 'x_source',
  rev: 1,
  body: { typeId: LEAD, type: 'text', name: { en: 'Source' }, order: 900 },
} as ConfigObject;
const current: UpgradeCurrent = {
  layers: [{ templateId: crm.id, version: 1, doc: before }],
  doc: { schemaVersion: full.schemaVersion, objects: [ownField] },
};
const target = { templateId: crm.id, version: 2, doc: full };

describe('the CRM upgrade that brings the qualification fields of a lead', () => {
  it("the version before is TINB's lead with eight fields, sound with a field of the tenant", () => {
    expect(before.objects).toHaveLength(full.objects.length - ADDED.length);
    const schema = toSchemaView(effectiveConfig(current));
    expect(schema.types.find((t) => t.id === LEAD)?.fields.map((f) => f.key)).toEqual([
      'name',
      'email',
      'phone',
      'channels',
      'last_message_at',
      'last_message_preview',
      'last_channel',
      'assignee',
      'x_source',
    ]);
    expect(stackIssues(current)).toEqual([]);
  });

  it('plans without an issue, adds exactly the eleven fields and keeps the own field', () => {
    const plan = planUpgrade(current, target);
    expect(plan.issues).toEqual([]);
    expect(plan.items.map((i) => [i.change, i.kind, i.id, i.key])).toHaveLength(ADDED.length);
    expect(
      plan.items
        .map((i) => [i.change, i.kind, i.id, i.key])
        .sort((a, b) => (String(a[2]) < String(b[2]) ? -1 : 1)),
    ).toEqual(ADDED.map(([key], i) => ['added', 'field', ADDED_IDS[i], key]));
    expect(plan.doc.objects).toEqual([ownField]);

    const stack = { layers: [target], doc: plan.doc };
    expect(stackIssues(stack)).toEqual([]);
    const lead = toSchemaView(effectiveConfig(stack)).types.find((t) => t.id === LEAD);
    expect(lead?.fields).toHaveLength(8 + ADDED.length + 1);
    expect(lead?.fields.map((f) => f.id)).toEqual(
      expect.arrayContaining([...ADDED_IDS, OWN_FIELD]),
    );
  });
});

describe('the qualification fields', () => {
  it('have the fixed ids, keys, types and options, with labels as language maps', () => {
    const added = leadFields.filter((o) => ADDED_IDS.includes(o.id));
    expect(added.map((o) => [o.id, o.key, (o.body as Body).type])).toEqual(
      ADDED.map(([key, type], i) => [ADDED_IDS[i], key, type]),
    );
    for (const o of added) {
      const body = o.body as Body;
      expect(body.name.en, o.key).toBeTruthy();
      for (const option of body.options ?? []) expect(option.label.en, o.key).toBeTruthy();
    }
    const options = (key: string) => bodyOf(key).options?.map((o) => o.id);
    expect(options('urgency')).toEqual(['low', 'normal', 'high', 'emergency']);
    expect(options('status')).toEqual(['new', 'qualified', 'not_a_fit', 'won', 'lost', 'merged']);
  });

  it('status is required, indexed and new by default; merged_into is cleared with its lead', () => {
    expect(bodyOf('status')).toMatchObject({
      required: true,
      indexed: true,
      defaultValue: { formula: '"new"' },
    });
    expect(bodyOf('assessed_at')).toMatchObject({ indexed: true });
    expect(bodyOf('merged_into')).toMatchObject({ targetTypeId: LEAD, onDelete: 'clear' });
    // Only `status` is required: a lead the ingest creates knows none of the other ten.
    const required = ADDED.map(([key]) => key).filter((key) => bodyOf(key).required);
    expect(required).toEqual(['status']);
  });
});

describe('templates/crm/inbox/lead-map.json', () => {
  const map = JSON.parse(readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'));

  it('names a field of the lead for every assessment key, with the type the key needs', () => {
    const types = Object.entries(map.fields as Record<string, string>).map(([key, field]) => [
      key,
      bodyOf(field).type,
    ]);
    expect(Object.fromEntries(types)).toEqual({
      name: 'text',
      email: 'email',
      phone: 'phone',
      address: 'text',
      service: 'text',
      urgency: 'choice',
      budget: 'money',
      score: 'number',
      qualified: 'boolean',
      reasons: 'longText',
      missing: 'longText',
      assessedAt: 'dateTime',
      mergedInto: 'reference',
    });
  });

  it('names the status field and values that are its options', () => {
    const { fields: _fields, ...rest } = map;
    expect(rest).toEqual({
      statusField: 'status',
      qualifiedValue: 'qualified',
      notAFitValue: 'not_a_fit',
      mergedValue: 'merged',
      closedValues: ['won', 'lost'],
    });
    const options = bodyOf(map.statusField).options?.map((o) => o.id);
    expect(options).toEqual(
      expect.arrayContaining([
        map.qualifiedValue,
        map.notAFitValue,
        map.mergedValue,
        ...map.closedValues,
      ]),
    );
  });
});
