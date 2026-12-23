// The lead binding (TINB4S02, QINB.62; docs/design/part-36.md D15): the CRM template's own map
// (`templates/crm/inbox/lead-map.json`) resolves on the inbox's bound lead type, each issue names
// its key, a refusal writes nothing, a bind writes the ids once with an audit row of ids only, and
// a binding that no longer fits the configuration or the inbox's lead type reads as stale.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigObject,
  effectiveConfig,
  type Pin,
  toSchemaView,
} from '@erp/config';
import { applyDraftOps, commitVersion, getDraft, publish } from '@erp/config/server';
import { getTenantDb, type TenantDb, ValidationError } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { SchemaView } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../../tools/seed/templates.mjs';
import {
  bindInbox,
  type InboxBindings,
  publishedSchema,
  resolveBinding,
} from '../../../src/inbox/binding.ts';
import {
  bindLeads,
  LEAD_ASSESSMENT_KEYS,
  type LeadBinding,
  type LeadMap,
  leadMapSchema,
  readLeadBinding,
  resolveLeadBinding,
} from '../../../src/inbox/leads/binding.ts';
import { seedTenant } from '../../../src/testing.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;

const P = '0190f200-0000-7000-8000-';
const LEAD = `${P}000000036003`;
const DEAL = `${P}000000000103`;
const STATUS = `${P}000000036315`;
const SCORE = `${P}000000036313`;
const REASONS = `${P}000000036316`;
const actor = { userId: null, staffId: null, requestId: 'inbox-leads-binding-test' };

const EXPECTED: LeadBinding = {
  typeId: LEAD,
  fields: {
    name: `${P}000000036301`,
    email: `${P}000000036302`,
    phone: `${P}000000036303`,
    address: `${P}000000036309`,
    service: `${P}000000036310`,
    urgency: `${P}000000036311`,
    budget: `${P}000000036312`,
    score: SCORE,
    qualified: `${P}000000036314`,
    reasons: REASONS,
    missing: `${P}000000036317`,
    assessedAt: `${P}000000036318`,
    mergedInto: `${P}000000036319`,
  },
  statusFieldId: STATUS,
  values: {
    qualified: 'qualified',
    notAFit: 'not_a_fit',
    merged: 'merged',
    closed: ['won', 'lost'],
  },
};

const crmSchema = (): SchemaView =>
  toSchemaView(
    effectiveConfig({
      layers: [{ templateId: crm.id, version: 1, doc: crm.doc }],
      doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
    }),
  );
/** The CRM schema with `change` applied to its lead type. */
const withLead = (change: (lead: SchemaView['types'][number], schema: SchemaView) => void) => {
  const schema = structuredClone(crmSchema());
  change(leadOf(schema), schema);
  return schema;
};
const leadOf = (schema: SchemaView) => {
  const lead = schema.types.find((t) => t.id === LEAD);
  if (!lead) throw new Error('no lead type');
  return lead;
};
const fieldOf = (lead: SchemaView['types'][number], key: string) => {
  const field = lead.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field;
};
const mapWith = (change: (map: LeadMap) => void): LeadMap => {
  const map = structuredClone(leadMap);
  change(map);
  return map;
};
const inbox = resolveBinding(crmSchema()).bindings as InboxBindings;
const issuesOf = (map: unknown, schema = crmSchema(), bound: InboxBindings | null = inbox) => {
  const { binding, issues } = resolveLeadBinding(map, schema, bound);
  expect(binding === null).toBe(issues.length > 0);
  return issues.map((i) => `${i.key}: ${i.code}`);
};

describe('resolveLeadBinding', () => {
  it("binds the CRM template's map to the fields and options of its lead type", () => {
    expect(Object.keys(leadMap.fields)).toEqual(Object.keys(LEAD_ASSESSMENT_KEYS));
    expect(resolveLeadBinding(leadMap, crmSchema(), inbox)).toEqual({
      binding: EXPECTED,
      issues: [],
    });
  });

  it('leaves a key out of the binding that the map leaves out', () => {
    const map = mapWith((m) => {
      m.fields = {
        score: 'score',
        qualified: 'qualified',
        assessedAt: 'assessed_at',
        mergedInto: 'merged_into',
      };
      m.closedValues = [];
    });
    const { binding } = resolveLeadBinding(map, crmSchema(), inbox);
    expect(Object.keys(binding?.fields ?? {})).toEqual([
      'score',
      'qualified',
      'assessedAt',
      'mergedInto',
    ]);
    expect(binding?.values.closed).toEqual([]);
  });

  it('refuses an unbound inbox, also one bound to a type that is gone', () => {
    expect(issuesOf(leadMap, crmSchema(), null)).toEqual(['lead: inbox_not_bound']);
    const gone = withLead((_, s) => {
      s.types = s.types.filter((t) => t.id !== LEAD);
    });
    expect(issuesOf(leadMap, gone)).toEqual(['lead: inbox_not_bound']);
  });

  it('looks only at the bound type, never at a type found by its key', () => {
    // The bound type lost its key, and another type now has the key `lead` with the same fields.
    const schema = withLead((lead, s) => {
      const other = structuredClone(lead);
      lead.key = 'x_person';
      other.id = `${P}000000036999`;
      for (const field of other.fields) field.id = field.id.replace('0000000363', '0000000369');
      s.types.unshift(other);
    });
    expect(resolveLeadBinding(leadMap, schema, inbox).binding).toEqual(EXPECTED);
    const deals = { ...inbox, lead: { ...inbox.lead, typeId: DEAL } };
    expect(issuesOf(leadMap, crmSchema(), deals)).toContain('score: inbox_leads_field_missing');
  });

  it('names a missing field: inbox_leads_field_missing', () => {
    const map = mapWith((m) => {
      m.fields.score = 'points';
      m.statusField = 'phase';
    });
    expect(issuesOf(map)).toEqual([
      'score: inbox_leads_field_missing',
      'statusField: inbox_leads_field_missing',
    ]);
  });

  it('a computed field takes no value, so it is missing', () => {
    const schema = withLead((lead) => {
      fieldOf(lead, 'score').computed = { formula: '1' };
    });
    expect(issuesOf(leadMap, schema)).toEqual(['score: inbox_leads_field_missing']);
  });

  it('a numbered field drops what is sent, so it is missing', () => {
    const schema = withLead((lead) => {
      fieldOf(lead, 'service').autoNumber = { prefix: 'S-' };
    });
    expect(issuesOf(leadMap, schema)).toEqual(['service: inbox_leads_field_missing']);
  });

  it('names a field of another type: inbox_leads_field_type', () => {
    const map = mapWith((m) => {
      m.fields.budget = 'score';
      m.fields.score = 'budget';
      m.statusField = 'channels';
    });
    expect(issuesOf(map)).toEqual([
      'budget: inbox_leads_field_type',
      'score: inbox_leads_field_type',
      'statusField: inbox_leads_field_type',
    ]);
  });

  it('refuses a reference to another type or to none', () => {
    for (const target of [DEAL, undefined]) {
      const schema = withLead((lead) => {
        fieldOf(lead, 'merged_into').targetTypeId = target;
      });
      expect(issuesOf(leadMap, schema)).toEqual(['mergedInto: inbox_leads_field_type']);
    }
  });

  it('names a status value that is no option: inbox_leads_value_missing', () => {
    const map = mapWith((m) => {
      m.qualifiedValue = 'ready';
      m.closedValues = ['won', 'gone'];
    });
    expect(issuesOf(map)).toEqual([
      'qualifiedValue: inbox_leads_value_missing',
      'closedValues.1: inbox_leads_value_missing',
    ]);
  });

  it('refuses a map of another shape: inbox_leads_map_invalid', () => {
    const invalid = (change: (m: Record<string, unknown> & LeadMap) => void) =>
      issuesOf(mapWith(change as (m: LeadMap) => void)).map((i) => {
        expect(i).toMatch(/: inbox_leads_map_invalid$/);
        return i.split(':')[0];
      });
    for (const map of [null, 'map', []]) {
      expect(issuesOf(map)).toEqual(['map: inbox_leads_map_invalid']);
    }
    expect(invalid((m) => Object.assign(m, { extra: 1 }))).toEqual(['map']);
    expect(invalid((m) => Object.assign(m.fields, { job: 'x' }))).toEqual(['fields']);
    expect(invalid((m) => Object.assign(m.fields, { score: 'Bad key' }))).toEqual(['score']);
    expect(invalid((m) => Object.assign(m.fields, { name: 'n'.repeat(41) }))).toEqual(['name']);
    expect(invalid((m) => Object.assign(m, { mergedValue: 'v'.repeat(65) }))).toEqual([
      'mergedValue',
    ]);
    expect(
      invalid((m) =>
        Object.assign(m, { closedValues: Array.from({ length: 13 }, (_, i) => `v${i}`) }),
      ),
    ).toEqual(['closedValues']);
    // Two keys on one field, and one status that means two things.
    expect(invalid((m) => Object.assign(m.fields, { missing: 'reasons' }))).toEqual(['missing']);
    expect(invalid((m) => Object.assign(m, { mergedValue: 'qualified' }))).toEqual(['mergedValue']);
    expect(invalid((m) => Object.assign(m, { closedValues: ['won', 'won'] }))).toEqual([
      'closedValues.1',
    ]);
  });

  it('needs score, qualified, assessedAt, mergedInto and the status field, no other key', () => {
    const optional = Object.keys(LEAD_ASSESSMENT_KEYS).filter((key) => {
      const map = structuredClone(leadMap) as { fields: Record<string, string> };
      delete map.fields[key];
      return leadMapSchema.safeParse(map).success;
    });
    expect(Object.keys(LEAD_ASSESSMENT_KEYS).filter((k) => !optional.includes(k))).toEqual([
      'score',
      'qualified',
      'assessedAt',
      'mergedInto',
    ]);
    const { statusField: _, ...without } = leadMap;
    expect(issuesOf(without)).toEqual(['statusField: inbox_leads_map_invalid']);
  });
});

// ---------- in the database ----------

let db: TenantDb;

/** The refusal of `run` as `<path>: <code>` lines. */
const refusalOf = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).issues.map((i) => `${i.path}: ${i.code}`);
};
/** Rows of the tenant's tables as the migrator reads them (audit and outbox are not the app's). */
const asMigrator = <T>(text: string, params: unknown[] = []): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const rows = (await c.query(text, [db.tenantId, ...params])) as T[];
    await c.query('commit');
    return rows;
  });
const settingsRow = async () =>
  (
    await asMigrator<{ lead_binding: unknown; bindings: unknown; version: number }>(
      'select lead_binding, bindings, version from tenant.inbox_settings where tenant_id = $1::uuid',
    )
  )[0];
const setColumn = (column: 'lead_binding' | 'bindings', value: unknown) =>
  asMigrator(`update tenant.inbox_settings set ${column} = $2::jsonb where tenant_id = $1::uuid`, [
    JSON.stringify(value),
  ]);
const audits = () =>
  asMigrator<{ detail: unknown }>(
    `select detail from tenant.audit_log
      where tenant_id = $1::uuid and action = 'inbox.settings.bindLeads'`,
  );
const events = () =>
  asMigrator<{ payload: unknown }>(
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'inbox.settings.bindLeads'`,
  );
const staleKeys = async (schema?: SchemaView) => {
  const state = await readLeadBinding(db, schema);
  expect(state.binding === null).toBe(state.issues.length > 0);
  for (const i of state.issues) expect(i.code).toBe('inbox_leads_binding_stale');
  return state.issues.map((i) => i.key);
};

describe('bindLeads and readLeadBinding', () => {
  beforeAll(async () => {
    const seeded = await withConn('admin', 'platform', (conn) =>
      seedTemplate(conn, actor, join(templatesDir, 'crm')),
    );
    const pin: Pin = { templateId: crm.id, version: seeded.version };
    const unique = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;
    const tenant = await seedTenant({
      subdomain: unique('inleads'),
      plan: 'standard',
      users: [`${unique('o')}@inbox-leads-binding.test`],
    });
    db = getTenantDb(tenant.tenantId);
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [pin],
      doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
    });
  }, 60_000);

  it('refuses while the inbox is not bound and writes nothing', async () => {
    const schema = await publishedSchema(db.tenantId);
    expect(await refusalOf(bindLeads(db, actor, schema, leadMap))).toEqual([
      'lead: inbox_not_bound',
    ]);
    expect(await settingsRow()).toBeUndefined();
    expect(await readLeadBinding(db)).toEqual({ binding: null, stored: null, issues: [] });
  });

  it('refuses a map with issues, each at its key, and writes nothing', async () => {
    const schema = await publishedSchema(db.tenantId);
    await bindInbox(db, actor, schema);
    const before = await settingsRow();
    expect(before).toMatchObject({ lead_binding: {}, version: 1 });
    const map = mapWith((m) => {
      m.fields.score = 'points';
      m.fields.address = 'phone';
      m.fields.phone = 'address';
      m.mergedValue = 'joined';
    });
    expect(await refusalOf(bindLeads(db, actor, schema, map))).toEqual([
      'phone: inbox_leads_field_type',
      'address: inbox_leads_field_type',
      'score: inbox_leads_field_missing',
      'mergedValue: inbox_leads_value_missing',
    ]);
    expect(await refusalOf(bindLeads(db, actor, schema, {}))).toContain(
      'statusField: inbox_leads_map_invalid',
    );
    expect(await settingsRow()).toEqual(before);
    expect(await audits()).toEqual([]);
    expect(await events()).toEqual([]);
    expect(await readLeadBinding(db)).toEqual({ binding: null, stored: null, issues: [] });
  });

  it('stores the ids in one change: version up by one, audit and event with ids only', async () => {
    const before = await settingsRow();
    const schema = await publishedSchema(db.tenantId);
    expect(await bindLeads(db, actor, schema, leadMap)).toEqual(EXPECTED);
    expect(await settingsRow()).toEqual({
      lead_binding: EXPECTED,
      bindings: before?.bindings,
      version: 2,
    });
    const ids = { typeId: LEAD, fields: EXPECTED.fields, statusFieldId: STATUS };
    expect(await audits()).toEqual([{ detail: ids }]);
    expect(await events()).toEqual([{ payload: ids }]);
    expect(await readLeadBinding(db)).toEqual({ binding: EXPECTED, stored: EXPECTED, issues: [] });
  });

  it('is stale at lead when the inbox is bound to another type or not at all', async () => {
    const bindings = (await settingsRow())?.bindings as InboxBindings;
    // The inbox binding now names a type that carries the lead's fields but is not this one.
    const other = `${P}000000036999`;
    const schema = withLead((lead, s) => {
      s.types.push({ ...structuredClone(lead), id: other, key: 'x_other' });
      for (const type of s.types) {
        for (const field of type.fields) {
          if (type.key === 'inbox_conversation' && field.key === 'lead') field.targetTypeId = other;
        }
      }
    });
    await setColumn('bindings', { ...bindings, lead: { ...bindings.lead, typeId: other } });
    expect(await staleKeys(schema)).toEqual(['lead']);
    await setColumn('bindings', {});
    expect(await staleKeys()).toEqual(['lead']);
    await setColumn('bindings', bindings);
    expect(await staleKeys()).toEqual([]);
  });

  it('a stored binding edited to another type or with parts missing is stale', async () => {
    await setColumn('lead_binding', { ...EXPECTED, typeId: DEAL });
    expect(await staleKeys()).toEqual(['lead']);
    await setColumn('lead_binding', { typeId: LEAD });
    expect(await staleKeys()).toEqual([
      'score',
      'qualified',
      'assessedAt',
      'mergedInto',
      'statusField',
    ]);
    await setColumn('lead_binding', { ...EXPECTED, values: { qualified: 'qualified' } });
    expect(await staleKeys()).toEqual(['notAFitValue', 'mergedValue', 'closedValues']);
    await setColumn('lead_binding', EXPECTED);
  });

  it('names each stored id that no longer fits: a retyped field, a moved reference, an option', async () => {
    const schema = withLead((lead) => {
      fieldOf(lead, 'budget').type = 'number';
      fieldOf(lead, 'merged_into').targetTypeId = DEAL;
      const status = fieldOf(lead, 'status');
      status.options = status.options?.filter((o) => o.id !== 'lost');
    });
    expect(await staleKeys(schema)).toEqual(['budget', 'mergedInto', 'closedValues.1']);
    const unwritable = withLead((lead) => {
      fieldOf(lead, 'score').computed = { formula: '1' };
      fieldOf(lead, 'service').autoNumber = { prefix: 'S-' };
    });
    expect((await staleKeys(unwritable)).sort()).toEqual(['score', 'service']);
    const renamed = withLead((lead) => {
      for (const field of lead.fields) field.key = `x_${field.key}`;
    });
    expect(await staleKeys(renamed)).toEqual([]);
  });

  it('a field removed from the published configuration makes the binding stale', async () => {
    const draft = await getDraft(db);
    if (!draft) throw new Error('the tenant has no configuration');
    const inUse = crm.doc.objects.filter(
      (o: ConfigObject) => o.id !== REASONS && JSON.stringify(o).includes(REASONS),
    );
    expect(inUse).toEqual([]);
    const next = await applyDraftOps(db, actor, {
      expectedRev: draft.rev,
      ops: [{ op: 'remove', id: REASONS }],
    });
    await publish(db, actor, { baseVersion: next.baseVersion, expectedRev: next.rev });

    const state = await readLeadBinding(db);
    expect(state).toEqual({
      binding: null,
      stored: EXPECTED,
      issues: [{ code: 'inbox_leads_binding_stale', key: 'reasons' }],
    });
    // A map without the key binds again.
    const map = mapWith((m) => {
      delete m.fields.reasons;
    });
    const schema = await publishedSchema(db.tenantId);
    const { reasons: _, ...fields } = EXPECTED.fields;
    expect(await bindLeads(db, actor, schema, map)).toEqual({ ...EXPECTED, fields });
    expect((await settingsRow())?.version).toBe(3);
    expect((await readLeadBinding(db)).issues).toEqual([]);
  });
});
