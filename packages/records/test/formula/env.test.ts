// The names of a formula on a record type (docs/design/part-07.md 2.19, 4.4; docs/FORMULAS.md
// "Names", "Collisions", "Unusable fields"): every field type's formula type and condition
// operators, system names, reverse relations, collisions and hidden fields.
import type { FieldInfo, TypeEnv } from '@erp/formula';
import { describe, expect, it } from 'vitest';
import { FIELD_TYPES, type FieldDef, type SchemaView } from '../../src/contract.ts';
import { formulaEnv } from '../../src/formula/index.ts';
import { sampleSchema } from '../../src/testing.ts';

const DEAL = 'type-deal';
const COMPANY = 'type-company';

const f = (id: string, key: string, type: string, more: Partial<FieldDef> = {}): FieldDef =>
  ({ id, key, type, ...more }) as FieldDef;

const schema: SchemaView = {
  types: [
    {
      id: DEAL,
      key: 'deal',
      storage: 'json',
      fields: [
        f('f-title', 'title', 'text'),
        f('f-notes', 'notes', 'longText'),
        f('f-email', 'email', 'email'),
        f('f-phone', 'phone', 'phone'),
        f('f-site', 'site', 'url'),
        f('f-quantity', 'quantity', 'number'),
        f('f-price', 'unit_price', 'money'),
        f('f-won', 'won', 'boolean'),
        f('f-close', 'close_date', 'date'),
        f('f-met', 'met_at', 'dateTime'),
        f('f-stage', 'stage', 'choice', { options: [{ id: 'open' }, { id: 'won' }] }),
        f('f-tags', 'tags', 'multiChoice', { options: [{ id: 'red' }, { id: 'blue' }] }),
        f('f-customer', 'customer', 'reference', { targetTypeId: COMPANY }),
        f('f-rep', 'rep', 'user'),
        f('f-contacts', 'contacts', 'multiReference', { targetTypeId: COMPANY }),
        f('f-files', 'files', 'attachment'),
        f('f-geo', 'geo', 'geoPoint'),
        f('f-secret', 'secret', 'text'),
      ],
    },
    {
      id: COMPANY,
      key: 'company',
      storage: 'json',
      fields: [f('c-name', 'name', 'text'), f('c-hidden', 'margin', 'number')],
    },
    {
      id: 'type-task',
      key: 'task',
      storage: 'json',
      fields: [f('t-deal', 'deal', 'reference', { targetTypeId: DEAL })],
    },
    {
      id: 'type-handover',
      key: 'handover',
      storage: 'json',
      fields: [
        f('h-from', 'from_deal', 'reference', { targetTypeId: DEAL }),
        f('h-to', 'to_deal', 'reference', { targetTypeId: DEAL }),
        f('h-other', 'company', 'reference', { targetTypeId: COMPANY }),
      ],
    },
    {
      id: 'type-note',
      key: 'note',
      storage: 'json',
      fields: [f('n-deal', 'deal', 'reference', { targetTypeId: DEAL })],
    },
    {
      id: 'type-won',
      key: 'won',
      storage: 'json',
      fields: [f('w-deal', 'deal', 'reference', { targetTypeId: DEAL })],
    },
    {
      id: 'type-audit',
      key: 'audit',
      storage: 'json',
      fields: [
        f('a-deal', 'deal', 'reference', { targetTypeId: DEAL }),
        f('a-backup', 'backup', 'reference', { targetTypeId: DEAL }),
      ],
    },
    {
      id: 'type-item',
      key: 'item',
      storage: 'json',
      fields: [
        f('i-owner', 'owner', 'text'),
        f('i-self', 'parent', 'reference', { targetTypeId: 'type-item' }),
      ],
    },
  ],
};

const hidden = (typeId: string, fieldId: string) =>
  fieldId === 'f-secret' ||
  fieldId === 'c-hidden' ||
  fieldId === 'a-backup' ||
  (typeId === COMPANY && fieldId === 'ownerId');

const field = (env: TypeEnv, name: string): FieldInfo => {
  const info = env.field(name);
  if (info === undefined) throw new Error(`no field ${name}`);
  return info;
};

const ops = (type: keyof typeof FIELD_TYPES) => [...FIELD_TYPES[type].ops, 'empty'];

describe('formulaEnv: fields by key', () => {
  const env = formulaEnv(schema, DEAL);

  it.each([
    ['title', 'f-title', 'text', 'text'],
    ['notes', 'f-notes', 'text', 'longText'],
    ['email', 'f-email', 'text', 'email'],
    ['phone', 'f-phone', 'text', 'phone'],
    ['site', 'f-site', 'text', 'url'],
    ['quantity', 'f-quantity', 'number', 'number'],
    ['unit_price', 'f-price', 'money', 'money'],
    ['won', 'f-won', 'boolean', 'boolean'],
    ['close_date', 'f-close', 'date', 'date'],
    ['met_at', 'f-met', 'dateTime', 'dateTime'],
    ['stage', 'f-stage', { choice: 'f-stage' }, 'choice'],
    ['tags', 'f-tags', { list: { choice: 'f-tags' } }, 'multiChoice'],
    ['customer', 'f-customer', { record: COMPANY }, 'reference'],
    ['rep', 'f-rep', 'user', 'user'],
  ] as const)('%s is field %s of type %j with the operators of %s', (key, id, type, stored) => {
    const info = field(env, key);
    expect(info.id).toBe(id);
    expect(info.type).toEqual(type);
    expect(info.filterOps).toEqual(ops(stored));
    expect(info.unusable).toBeUndefined();
  });

  it('gives every sample field the operators of its stored type plus empty', () => {
    const sample = sampleSchema();
    for (const type of sample.types) {
      const sampleEnv = formulaEnv(sample, type.id);
      for (const def of type.fields) {
        const info = field(sampleEnv, def.key);
        expect(info.id).toBe(def.id);
        expect(info.filterOps).toEqual(ops(def.type));
        expect(info.unusable).toBeUndefined();
      }
    }
  });

  it('a reference leads to the env of its target type', () => {
    const customer = field(env, 'customer');
    expect(field(customer.target as TypeEnv, 'name').id).toBe('c-name');
    expect(customer.target?.field('title')).toBeUndefined();
  });

  it('paths that lead back reach the same env', () => {
    const item = formulaEnv(schema, 'type-item');
    const parent = field(item, 'parent').target as TypeEnv;
    expect(field(parent, 'parent').target).toBe(parent);
  });

  it('a multiReference is a list of records, without a target to walk', () => {
    const info = field(env, 'contacts');
    expect(info.type).toEqual({ list: { record: COMPANY } });
    expect(info.target).toBeUndefined();
    expect(info.unusable).toBeUndefined();
    // records.md §2.1 lists the type since T03S02: its condition operators are those of the table.
    expect(info.filterOps).toEqual(['hasAny', 'hasAll', 'empty']);
  });

  it('an attachment and an unknown field type are names the language cannot use', () => {
    for (const [key, id] of [
      ['files', 'f-files'],
      ['geo', 'f-geo'],
    ]) {
      const info = field(env, key as string);
      expect(info.id).toBe(id);
      expect(info.unusable).toBe(true);
      expect(info.filterOps).toBeUndefined();
    }
  });

  it('options carry the labels optionLabels gives, else none', () => {
    expect(field(env, 'stage').options).toEqual([
      { id: 'open', labels: [] },
      { id: 'won', labels: [] },
    ]);
    const labelled = formulaEnv(schema, DEAL, {
      optionLabels: (typeId, fieldId, optionId) =>
        typeId === DEAL && fieldId === 'f-tags' ? [optionId.toUpperCase(), `fr-${optionId}`] : [],
    });
    expect(field(labelled, 'tags').options).toEqual([
      { id: 'red', labels: ['RED', 'fr-red'] },
      { id: 'blue', labels: ['BLUE', 'fr-blue'] },
    ]);
    expect(field(labelled, 'title').options).toBeUndefined();
  });

  it('a name that is no key, or a key of another type, does not exist', () => {
    for (const name of [
      'nope',
      'name',
      'f-title',
      'version',
      'ownerId',
      'deleted_at',
      '__proto__',
      'constructor',
    ]) {
      expect(env.field(name)).toBeUndefined();
    }
  });
});

describe('formulaEnv: system names', () => {
  const env = formulaEnv(schema, DEAL);

  it.each([
    ['id', 'id', { record: DEAL }, 'reference'],
    ['owner', 'ownerId', 'user', 'user'],
    ['created_by', 'createdBy', 'user', 'user'],
    ['updated_by', 'updatedBy', 'user', 'user'],
    ['created_at', 'createdAt', 'dateTime', 'dateTime'],
    ['updated_at', 'updatedAt', 'dateTime', 'dateTime'],
  ] as const)('%s is system field %s of type %j', (name, id, type, behaves) => {
    const info = field(env, name);
    expect(info.id).toBe(id);
    expect(info.type).toEqual(type);
    expect(info.filterOps).toEqual(ops(behaves));
  });

  it('id is a record of the own type in every env', () => {
    expect(field(field(env, 'customer').target as TypeEnv, 'id').type).toEqual({
      record: COMPANY,
    });
  });
});

describe('formulaEnv: reverse relations', () => {
  const env = formulaEnv(schema, DEAL);

  it('a type with one reference to this type is its key', () => {
    const task = env.reverse('task');
    expect(task).toMatchObject({ typeId: 'type-task', fieldId: 't-deal' });
    expect(task?.env.field('deal')?.id).toBe('t-deal');
  });

  it('a type with more than one is <type key>_by_<field key>, and the bare key is no name', () => {
    expect(env.reverse('handover_by_from_deal')).toMatchObject({
      typeId: 'type-handover',
      fieldId: 'h-from',
    });
    expect(env.reverse('handover_by_to_deal')).toMatchObject({
      typeId: 'type-handover',
      fieldId: 'h-to',
    });
    expect(env.reverse('handover')).toBeUndefined();
    // A reference of that type to another type does not count.
    expect(formulaEnv(schema, COMPANY).reverse('handover')).toMatchObject({ fieldId: 'h-other' });
  });

  it('a self reference is a reverse relation of the type itself', () => {
    expect(formulaEnv(schema, 'type-item').reverse('item')).toMatchObject({
      typeId: 'type-item',
      fieldId: 'i-self',
    });
  });

  it('a reverse name is no field and no variable', () => {
    expect(env.field('task')).toBeUndefined();
    expect(env.variable('task')).toBeUndefined();
    expect(env.reverse('deal')).toBeUndefined();
    expect(env.reverse('__proto__')).toBeUndefined();
  });
});

describe('formulaEnv: collisions', () => {
  const env = formulaEnv(schema, DEAL, {
    vars: {
      title: 'number',
      threshold: 'number',
      note: 'text',
      old: { record: DEAL },
      created_at: 'date',
      picked: { list: { choice: 'f-tags' } },
    },
  });

  it('a field key wins over a system name', () => {
    const item = formulaEnv(schema, 'type-item');
    expect(field(item, 'owner')).toMatchObject({ id: 'i-owner', type: 'text' });
  });

  it('a field key and a system name win over a variable', () => {
    expect(field(env, 'title').id).toBe('f-title');
    expect(env.variable('title')).toBeUndefined();
    expect(field(env, 'created_at').id).toBe('createdAt');
    expect(env.variable('created_at')).toBeUndefined();
  });

  it('a variable wins over a reverse type key', () => {
    expect(env.variable('note')).toBe('text');
    expect(env.reverse('note')).toBeUndefined();
    expect(formulaEnv(schema, DEAL).reverse('note')).toMatchObject({ typeId: 'type-note' });
  });

  it('a field key wins over a reverse type key', () => {
    expect(field(env, 'won').id).toBe('f-won');
    expect(env.reverse('won')).toBeUndefined();
  });

  it('value variables give their type, record variables the env of their type', () => {
    expect(env.variable('threshold')).toBe('number');
    expect(env.variable('picked')).toEqual({ list: { choice: 'f-tags' } });
    const old = env.variable('old');
    expect(typeof old === 'object' && 'record' in old && typeof old.record === 'object').toBe(true);
    const oldEnv = (old as { record: TypeEnv }).record;
    expect(field(oldEnv, 'stage').id).toBe('f-stage');
    // Variables belong to the own formula only.
    expect(oldEnv.variable('threshold')).toBeUndefined();
    expect(env.variable('nope')).toBeUndefined();
  });

  it('refuses a type or a record variable type that is not in the schema', () => {
    expect(() => formulaEnv(schema, 'type-nope')).toThrow(/no record type/);
    expect(() => formulaEnv(schema, DEAL, { vars: { old: { record: 'type-nope' } } })).toThrow(
      /no record type/,
    );
  });
});

describe('formulaEnv: hidden fields do not exist', () => {
  const env = formulaEnv(schema, DEAL, { hidden, vars: { secret: 'number' } });

  it('a hidden field is no name, also through a path', () => {
    expect(formulaEnv(schema, DEAL).field('secret')?.id).toBe('f-secret');
    expect(env.field('secret')).toBeUndefined();
    const company = field(env, 'customer').target as TypeEnv;
    expect(company.field('margin')).toBeUndefined();
    expect(field(company, 'name').id).toBe('c-name');
  });

  it('a hidden system field is no name', () => {
    const company = field(env, 'customer').target as TypeEnv;
    expect(company.field('owner')).toBeUndefined();
    expect(field(env, 'owner').id).toBe('ownerId');
  });

  it('a variable named like a hidden field answers', () => {
    expect(env.variable('secret')).toBe('number');
  });

  it('a system name answers for a hidden field of the same key', () => {
    const item = formulaEnv(schema, 'type-item', {
      hidden: (typeId, fieldId) => typeId === 'type-item' && fieldId === 'i-owner',
    });
    expect(field(item, 'owner')).toMatchObject({ id: 'ownerId', type: 'user' });
  });

  it('a hidden reference is no reverse relation and keeps the names of the others', () => {
    expect(env.reverse('audit_by_deal')).toMatchObject({ fieldId: 'a-deal' });
    expect(env.reverse('audit_by_backup')).toBeUndefined();
    expect(env.reverse('audit')).toBeUndefined();
  });
});
