// The rule that finds record type, fields and role of a lead (step TADIS07a; Q41.1610): on the CRM
// template it finds what `templates/crm/ads/leads.json` holds; a table of roles; stale bindings; and
// in the database a fitting role reads back what it writes, through a store of the lead type alone.
// `config` and `configWith` are pure configurations of the CRM template, published by nobody.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type ConfigObject,
  type EffectiveConfig,
  effectiveConfig,
  type LiveObject,
  toSchemaView,
} from '@erp/config';
import { newId } from '@erp/db/id';
import { GRANT_KEYS, type TypeRule } from '@erp/permissions';
import type { FieldDef, RecordStore, SchemaView } from '@erp/records';
import { describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import {
  chooseLeadRole,
  LEAD_OPTIONAL_KEYS,
  LEAD_REQUIRED_KEYS,
  LEAD_SPEC,
  type LeadBinding,
  LeadTypeNotBoundError,
  leadRoleFits,
  leadStore,
  resolveLeadBinding,
  sourceOption,
} from '../../../src/advertising/leads/binding.ts';
import {
  parseStored,
  staleKeysByKeys,
  withoutGoneOptionalByKeys,
} from '../../../src/binding/by-keys.ts';
import { principalOf } from '../../../src/workflows/principal.ts';
import { DEAL } from '../../schedule/support.ts';
import { leadAttack } from './attacks/cases.ts';
import {
  ADMIN,
  actor,
  changedRole,
  crm,
  LEAD,
  LEAD_EMAIL,
  LEAD_NAME,
  LEAD_PHONE,
  leadTenant,
  ownRole,
  publishObjects,
  removed,
  SALES,
  VIEWER,
} from './support.ts';

const configWith = (...objects: ConfigObject[]): EffectiveConfig =>
  effectiveConfig({
    layers: [{ templateId: crm.id, version: 1, doc: crm.doc }],
    doc: { schemaVersion: crm.doc.schemaVersion, objects },
  });
const config = configWith();
const binding: LeadBinding = {
  typeId: LEAD,
  fields: { name: LEAD_NAME, email: LEAD_EMAIL, phone: LEAD_PHONE },
};

/** The CRM schema with `change` applied to the lead type of a copy. */
const schemaWith = (change: (fields: FieldDef[]) => void): SchemaView => {
  const schema = structuredClone(toSchemaView(config));
  const lead = schema.types.find((t) => t.id === LEAD);
  if (!lead) throw new Error('no lead type');
  change(lead.fields);
  return schema;
};
const take = (fields: FieldDef[], id: string): FieldDef => {
  const field = fields.find((f) => f.id === id);
  if (!field) throw new Error(`no field ${id}`);
  return field;
};
const resolvedField = (key: string): string => {
  const id = schemaWith(() => {})
    .types.find((t) => t.id === LEAD)
    ?.fields.find((f) => f.key === key)?.id;
  if (!id) throw new Error(`no field ${key}`);
  return id;
};
const drop = (fields: FieldDef[], id: string) => {
  fields.splice(fields.indexOf(take(fields, id)), 1);
};

const all = { allow: true };
const isMe = {
  v: 1 as const,
  root: { op: 'eq' as const, left: { field: 'ownerId' }, right: { var: 'user.id' as const } },
};
const writer: TypeRule = { read: all, create: all };
/** Low and high ids around those of the template's roles. */
const LOW = '0190f200-0000-7000-8000-000000001001';
const LOWER = '0190f200-0000-7000-8000-000000001000';
const HIGH = '0190f200-0000-7000-8000-000000009001';

const OK = { ok: true };
const no = (code: string) => ({ ok: false, code });

describe('on the CRM template', () => {
  it('type, fields and role are those of leads.json', () => {
    const file = JSON.parse(readFileSync(join(templatesDir, 'crm', 'ads', 'leads.json'), 'utf8'));
    const { binding: found, issues } = resolveLeadBinding(toSchemaView(config));
    expect(issues).toEqual([]);
    expect(found).toEqual(binding);
    if (!found) return;
    const keyOf = (id: string | null) => config.objects.find((o) => o.id === id)?.key;
    expect({
      typeKey: keyOf(found.typeId),
      fieldKeys: Object.values(found.fields).map(keyOf),
      roleKey: keyOf(chooseLeadRole(config, found)),
    }).toEqual(file);
    expect(chooseLeadRole(config, found)).toBe(SALES);
  });

  it('the admin is too wide, the viewer may not create', () => {
    expect(leadRoleFits(config, ADMIN, binding)).toEqual(no('role_too_wide'));
    expect(leadRoleFits(config, VIEWER, binding)).toEqual(no('role_cannot_create'));
    expect(leadRoleFits(config, SALES, binding)).toEqual(OK);
  });
});

describe('resolveLeadBinding', () => {
  it('names the type when it is missing, and each required field that is missing or of another type', () => {
    expect(resolveLeadBinding({ types: [] })).toEqual({
      binding: null,
      issues: [{ code: 'leads_type_missing', key: 'lead' }],
    });
    const schema = schemaWith((fields) => {
      drop(fields, LEAD_EMAIL);
      take(fields, LEAD_PHONE).type = 'text';
    });
    expect(resolveLeadBinding(schema)).toEqual({
      binding: null,
      issues: [
        { code: 'leads_field_missing', key: 'lead.email' },
        { code: 'leads_field_type', key: 'lead.phone' },
      ],
    });
  });

  it('binds an optional field of the right type and passes over one of another', () => {
    const ids = { source: newId(), message: newId(), city: newId(), postal_code: newId() };
    const schema = schemaWith((fields) => {
      fields.push(
        { id: ids.source, key: 'source', type: 'choice', options: [] },
        { id: ids.message, key: 'message', type: 'longText' },
        { id: ids.city, key: 'city', type: 'text' },
        { id: ids.postal_code, key: 'postal_code', type: 'number' },
        { id: newId(), key: 'status', type: 'choice', options: [] },
        { id: newId(), key: 'owner', type: 'user' },
      );
    });
    const { source, message, city } = ids;
    expect(resolveLeadBinding(schema)).toEqual({
      binding: { typeId: LEAD, fields: { ...binding.fields, source, message, city } },
      issues: [],
    });
    expect(Object.keys(LEAD_SPEC.rules.lead)).toEqual([
      ...LEAD_REQUIRED_KEYS,
      ...LEAD_OPTIONAL_KEYS,
    ]);
  });
});

describe('sourceOption', () => {
  const source = newId();
  const bound: LeadBinding = { ...binding, fields: { ...binding.fields, source } };
  const withField = (field: Partial<FieldDef>) =>
    schemaWith((fields) => {
      fields.push({ id: source, key: 'source', type: 'choice', ...field });
    });

  it('is the option advertising of the bound field, else null', () => {
    const options = [{ id: 'website' }, { id: 'advertising' }];
    expect(sourceOption(withField({ options }), bound)).toBe('advertising');
    expect(sourceOption(withField({ options: [{ id: 'website' }] }), bound)).toBeNull();
    expect(sourceOption(withField({}), bound)).toBeNull();
    expect(sourceOption(withField({ options }), binding)).toBeNull();
    expect(sourceOption(withField({ type: 'multiChoice', options }), bound)).toBeNull();
    expect(sourceOption(toSchemaView(config), bound)).toBeNull();
    expect(sourceOption({ types: [] }, bound)).toBeNull();
  });
});

describe('a stored binding', () => {
  const city = newId();
  const stored = { lead: { typeId: LEAD, fields: { ...binding.fields, city } } };
  const withCity = (change: (fields: FieldDef[]) => void = () => {}) =>
    schemaWith((fields) => {
      fields.push({ id: city, key: 'city', type: 'text' });
      change(fields);
    });

  it('is what resolveLeadBinding answers, and is read back as it is', () => {
    const { binding: found } = resolveLeadBinding(withCity());
    expect({ lead: found }).toEqual(stored);
    expect(parseStored(LEAD_SPEC, JSON.parse(JSON.stringify({ lead: found })))).toEqual({
      bindings: stored,
      missing: [],
    });
  });

  it('is stale when the type or a required field is gone or has another type', () => {
    const stale = (schema: SchemaView) => staleKeysByKeys(LEAD_SPEC, stored, schema);
    expect(stale(withCity())).toEqual([]);
    expect(stale({ types: [] })).toEqual(['lead']);
    expect(stale(withCity((f) => drop(f, LEAD_NAME)))).toEqual(['lead.name']);
    expect(
      stale(
        withCity((f) => {
          take(f, LEAD_EMAIL).type = 'text';
        }),
      ),
    ).toEqual(['lead.email']);
  });

  it('keeps its ids when keys are renamed, and its role still fits', () => {
    const renamed = structuredClone(config);
    for (const o of renamed.objects) {
      if ([LEAD, LEAD_NAME, LEAD_EMAIL, SALES].includes(o.id)) o.key = `x_${o.key}`;
    }
    const schema = toSchemaView(renamed);
    expect(resolveLeadBinding(schema).binding).toBeNull();
    expect(staleKeysByKeys(LEAD_SPEC, { lead: binding }, schema)).toEqual([]);
    expect(leadRoleFits(renamed, SALES, binding)).toEqual(OK);
    expect(chooseLeadRole(renamed, binding)).toBe(SALES);
  });

  it('only loses an optional field that is gone or changed its type', () => {
    for (const schema of [
      withCity((f) => drop(f, city)),
      withCity((f) => {
        take(f, city).type = 'number';
      }),
    ]) {
      expect(staleKeysByKeys(LEAD_SPEC, stored, schema)).toEqual([]);
      expect(withoutGoneOptionalByKeys(LEAD_SPEC, stored, schema)).toEqual({ lead: binding });
    }
    expect(withoutGoneOptionalByKeys(LEAD_SPEC, stored, withCity())).toEqual(stored);
  });

  it('fits no role once its type is gone from the configuration', () => {
    const gone = { ...binding, typeId: newId() };
    expect(leadRoleFits(config, SALES, gone)).toEqual(no('role_cannot_create'));
    expect(chooseLeadRole(config, gone)).toBeNull();
  });
});

describe('leadRoleFits and chooseLeadRole', () => {
  const viaCompany = { allow: true, via: [{ field: LEAD_NAME }] };
  const table: [string, TypeRule, object][] = [
    ['reads and creates every record', writer, OK],
    ['also updates and deletes only its own', { ...writer, update: { ...all, when: isMe } }, OK],
    [
      'reads under a condition',
      { read: { ...all, when: isMe }, create: all },
      no('role_cannot_create'),
    ],
    [
      'creates under a condition',
      { read: all, create: { ...all, when: isMe } },
      no('role_cannot_create'),
    ],
    ['reads through another record', { read: viaCompany, create: all }, no('role_cannot_create')],
    ['creates through another record', { read: all, create: viaCompany }, no('role_cannot_create')],
    ['does not read', { create: all }, no('role_cannot_create')],
    ['does not create', { read: all, update: all, delete: all }, no('role_cannot_create')],
    ['has no right at all', {}, no('role_cannot_create')],
    ...[LEAD_NAME, LEAD_EMAIL, LEAD_PHONE].flatMap((id): [string, TypeRule, object][] => [
      [`a hidden ${id}`, { ...writer, fields: { [id]: 'hidden' } }, no('role_cannot_create')],
      [`a readonly ${id}`, { ...writer, fields: { [id]: 'readonly' } }, no('role_cannot_create')],
    ]),
  ];
  it.each(table)('%s', (_title, rule, fit) => {
    const only = configWith(removed(SALES), ownRole(HIGH, 'only', { [LEAD]: rule }));
    expect(leadRoleFits(only, HIGH, binding)).toEqual(fit);
    expect(chooseLeadRole(only, binding)).toBe(fit === OK ? HIGH : null);
  });

  it.each(GRANT_KEYS)('the grant %s alone makes a role too wide', (grant) => {
    const wide = configWith(
      ownRole(LOW, 'wide', { [LEAD]: writer }, { grants: { [grant]: true } }),
    );
    expect(leadRoleFits(wide, LOW, binding)).toEqual(no('role_too_wide'));
    expect(chooseLeadRole(wide, binding)).toBe(SALES);
    const off = configWith(ownRole(LOW, 'off', { [LEAD]: writer }, { grants: { [grant]: false } }));
    expect(leadRoleFits(off, LOW, binding)).toEqual(OK);
  });

  it('takes the role that may change the fewest types, whatever right that is, then the lowest id', () => {
    const choose = (...roles: ConfigObject[]) => chooseLeadRole(configWith(...roles), binding);
    const two = (extra: TypeRule) => ({ [LEAD]: writer, [DEAL]: extra });
    // Reading another type is no change: the narrow role wins although its id is the highest.
    expect(choose(ownRole(HIGH, 'reader', two({ read: all })))).toBe(HIGH);
    for (const extra of [
      { create: all },
      { update: all },
      { delete: all },
      { read: all, update: { ...all, when: isMe } },
    ]) {
      expect(
        choose(ownRole(LOW, 'wider', two(extra)), ownRole(HIGH, 'narrow', { [LEAD]: writer })),
      ).toBe(HIGH);
    }
    const equals = [LOW, HIGH, LOWER].map((id, i) => ownRole(id, `r${i}`, { [LEAD]: writer }));
    expect(choose(...equals)).toBe(LOWER);
  });

  it('answers null when no role fits', () => {
    expect(chooseLeadRole(configWith(removed(SALES)), binding)).toBeNull();
    expect(chooseLeadRole({ objects: [] }, binding)).toBeNull();
  });

  it('changes nothing in the configuration it is given', () => {
    const before = structuredClone(config);
    chooseLeadRole(config, binding);
    leadRoleFits(config, SALES, binding);
    expect(config).toEqual(before);
  });
});

describe('leadStore', () => {
  it('refuses every other type before the store is called, and passes the bound one on', async () => {
    const calls: string[] = [];
    const inner = new Proxy({} as RecordStore, {
      get: (_t, method) => async () => {
        calls.push(String(method));
      },
    });
    const store = leadStore(inner, binding);
    const id = newId();
    const each = (typeId: string): [keyof RecordStore, () => Promise<unknown>][] => [
      ['list', () => store.list({ typeId })],
      ['get', () => store.get(typeId, id)],
      ['totals', () => store.totals({ typeId, measures: [{ fn: 'count' }] })],
      ['labels', () => store.labels(typeId, [id])],
      ['getMany', () => store.getMany(typeId, [id])],
      ['create', () => store.create(typeId, { values: {} })],
      ['update', () => store.update(typeId, id, { expectedVersion: 1, values: {} })],
      ['remove', () => store.remove(typeId, id, { expectedVersion: 1 })],
      ['history', () => store.history(typeId, id)],
      ['allows', () => store.allows(typeId, 'update', id)],
      ['computed', () => store.computed(typeId, [id], [])],
      ['recompute', () => store.recompute(typeId, [id])],
    ];
    expect(
      each(DEAL)
        .map(([method]) => method)
        .sort(),
    ).toEqual(Object.keys(store).sort());
    for (const [method, call] of each(DEAL)) {
      await expect(call(), method).rejects.toThrow(LeadTypeNotBoundError);
    }
    expect(calls).toEqual([]);
    for (const [, call] of each(LEAD)) await call();
    expect(calls).toEqual(each(LEAD).map(([method]) => method));
  });
});

describe('in the database', () => {
  it('a fitting role finds what it wrote, reaches no other type, and stops fitting when published so', async () => {
    const t = await leadTenant('leadbind');
    expect(t.binding).toEqual(binding);
    expect(t.roleId).toBe(SALES);

    const principal = await principalOf(
      t.db,
      { kind: 'role', userId: null, roleId: t.roleId },
      actor.requestId,
    );
    const store = leadStore(principal.store, t.binding);
    const id = newId();
    const { name, email } = t.binding.fields;
    const values = { [name]: 'Test Person', [email]: 'person@example.com' };
    await store.create(t.binding.typeId, { id, commandId: newId(), values });
    expect((await store.get(LEAD, id))?.values).toMatchObject(values);
    const filter = {
      v: 1 as const,
      root: {
        op: 'eq' as const,
        left: { field: email },
        right: { value: 'person@example.com' },
      },
    };
    expect((await store.list({ typeId: LEAD, filter })).rows.map((r) => r.id)).toEqual([id]);
    // The role itself may create this type; the store of the leads may not.
    await expect(store.create(DEAL, { values: {} })).rejects.toThrow(LeadTypeNotBoundError);
    await expect(store.list({ typeId: DEAL })).rejects.toThrow(LeadTypeNotBoundError);

    const wide = await publishObjects(t, [
      changedRole(SALES, { grants: { 'config.edit.workflows': true } }),
    ]);
    expect(leadRoleFits(wide.config, SALES, wide.binding)).toEqual(no('role_too_wide'));
    expect(wide.roleId).toBeNull();
    // A narrower role of the tenant's own is taken, and is gone once it is not published any more.
    const own = newId();
    const narrow = await publishObjects(wide, [ownRole(own, 'leads', { [LEAD]: writer })]);
    expect(narrow.roleId).toBe(own);
    const gone = await publishObjects(narrow, []);
    expect(leadRoleFits(gone.config, own, gone.binding)).toEqual(no('role_gone'));
    expect(gone.roleId).toBe(SALES);
  }, 60_000);
});

describe('attack cases', () => {
  const role1 = leadAttack('role-1');
  it(`${role1.id}: ${role1.title}`, () => {
    for (const grants of [{ 'config.edit.workflows': true }, { customize: true }]) {
      const now = configWith(changedRole(SALES, { grants }));
      expect(leadRoleFits(now, SALES, binding)).toEqual(no('role_too_wide'));
      expect(chooseLeadRole(now, binding)).toBeNull();
      const other = configWith(
        changedRole(SALES, { grants }),
        ownRole(HIGH, 'other', { [LEAD]: writer }),
      );
      expect(chooseLeadRole(other, binding)).toBe(HIGH);
    }
  });

  const role2 = leadAttack('role-2');
  it(`${role2.id}: ${role2.title}`, () => {
    const assignee = resolvedField('assignee');
    const mine = {
      v: 1 as const,
      root: {
        op: 'eq' as const,
        left: { field: assignee },
        right: { var: 'user.id' as const },
      },
    };
    for (const lead of [
      { read: { ...all, when: mine }, create: all },
      { read: all, create: { ...all, when: mine } },
      { read: { ...all, via: [{ field: newId() }] }, create: all },
    ]) {
      const now = configWith(changedRole(SALES, { lead }));
      expect(leadRoleFits(now, SALES, binding)).toEqual(no('role_cannot_create'));
      expect(chooseLeadRole(now, binding)).toBeNull();
    }
  });

  const role3 = leadAttack('role-3');
  it(`${role3.id}: ${role3.title}`, () => {
    const message: LiveObject<'field'> = {
      id: newId(),
      kind: 'field',
      key: 'message',
      rev: 1,
      body: { typeId: LEAD, type: 'longText', name: { en: 'Message' }, order: 200 },
    };
    const answers = [
      { [LEAD_EMAIL]: 'hidden' as const },
      { [LEAD_EMAIL]: 'readonly' as const },
      { [message.id]: 'hidden' as const },
    ].map((fields) => {
      const now = configWith(message, changedRole(SALES, { lead: { ...writer, fields } }));
      const { binding: bound } = resolveLeadBinding(toSchemaView(now));
      expect(bound?.fields.message).toBe(message.id);
      return bound && leadRoleFits(now, SALES, bound);
    });
    expect(answers).toEqual([no('role_cannot_create'), no('role_cannot_create'), OK]);
  });

  const role4 = leadAttack('role-4');
  it(`${role4.id}: ${role4.title}`, () => {
    const now = configWith(removed(SALES));
    expect(leadRoleFits(now, SALES, binding)).toEqual(no('role_gone'));
    expect(chooseLeadRole(now, binding)).toBeNull();
  });

  const role5 = leadAttack('role-5');
  it(`${role5.id}: ${role5.title}`, () => {
    const now = configWith(
      ownRole(LOWER, 'lead', { [LEAD]: writer }, { name: 'Lead', grants: { manageMembers: true } }),
      ownRole(HIGH, 'second', { [LEAD]: writer }),
      ownRole(LOW, 'first', { [LEAD]: writer }),
    );
    expect(chooseLeadRole(now, binding)).toBe(LOW);
    for (const o of now.objects) if (o.kind === 'role') o.body.name = { en: 'x' };
    expect(chooseLeadRole(now, binding)).toBe(LOW);
  });

  const foreign16 = leadAttack('foreign-ids-16');
  it(`${foreign16.id}: ${foreign16.title}`, () => {
    const theirs = configWith(ownRole(LOW, 'theirs', { [LEAD]: writer }));
    expect(chooseLeadRole(theirs, binding)).toBe(LOW);
    expect(leadRoleFits(config, LOW, binding)).toEqual(no('role_gone'));
    expect(chooseLeadRole(config, binding)).toBe(SALES);
  });
});
