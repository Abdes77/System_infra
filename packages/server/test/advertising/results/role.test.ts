// Which role results are read as, and what the store cut for them can reach (Q41.1704).
import {
  type ConfigDoc,
  type EffectiveConfig,
  effectiveConfig,
  rolesOf,
  toSchemaView,
} from '@erp/config';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { buildServicePolicy, GRANT_KEYS, OWN_RECORDS } from '@erp/permissions';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { describe, expect, it } from 'vitest';
import {
  bindingFits,
  findSale,
  type LeadShape,
  type ResultBinding,
} from '../../../src/advertising/results/binding.ts';
import {
  ResultTypeNotBoundError,
  resultLister,
  resultReader,
  roleFits,
  roleFor,
} from '../../../src/advertising/results/role.ts';
import { principalOf, publishedConfig } from '../../../src/workflows/principal.ts';
import { actor, scheduleTenant } from '../../schedule/support.ts';
import { factsOf, resultAttack } from './attacks/cases.ts';
import {
  configOf,
  countingStore,
  crm,
  crmTemplate,
  LEAD,
  type ShortRole,
  STORE_METHODS,
} from './support.ts';

const BINDING: ResultBinding = {
  typeId: 't-sale',
  fieldId: 's-stage',
  wonOptionId: 'won',
  qualified: { fieldId: 's-good', optionIds: ['yes'] },
  valueFieldId: 's-amount',
  way: 'person',
  referenceFieldId: 's-person',
  personTypeId: 't-person',
  emailFieldId: 'p-email',
  phoneFieldId: 'p-phone',
};
const TOO_WIDE = { ok: false, code: 'role_too_wide' };
const CANNOT_READ = { ok: false, code: 'role_cannot_read' };

const role = (over: Partial<ShortRole> = {}): ShortRole => ({
  id: 'r-one',
  live: true,
  grants: [],
  read: { 't-lead': {}, 't-person': {}, 't-sale': {} },
  hidden: [],
  ...over,
});
const fits = (over: Partial<ShortRole>, binding = BINDING) =>
  roleFits(configOf([role(over)]), 'r-one', binding, LEAD);
const all = { 't-lead': {}, 't-person': {}, 't-sale': {} };

describe('roleFits', () => {
  it('takes a role without grants that reads the three types and sees the bound fields', () => {
    expect(fits({})).toEqual({ ok: true });
    expect(fits({ hidden: ['s-note', 'p-note'] })).toEqual({ ok: true });
  });

  it.each(GRANT_KEYS)('refuses one with the grant %s', (grant) => {
    expect(fits({ grants: [grant] })).toEqual(TOO_WIDE);
  });

  it('takes a grant that is written down as not given for none', () => {
    const config = configOf([role()]);
    const [one] = config.objects as [{ body: { grants: object } }];
    one.body.grants = { customize: false };
    expect(roleFits(config, 'r-one', BINDING, LEAD)).toEqual({ ok: true });
  });

  it.each(['t-lead', 't-person', 't-sale'])('refuses one that reads %s only in part', (typeId) => {
    const { [typeId as 't-lead']: _gone, ...others } = all;
    expect(fits({ read: others })).toEqual(CANNOT_READ);
    expect(fits({ read: { ...all, [typeId]: { when: OWN_RECORDS } } })).toEqual(CANNOT_READ);
    expect(fits({ read: { ...all, [typeId]: { via: 's-person' } } })).toEqual(CANNOT_READ);
    // A condition that cannot be read never allows; it does not count as none.
    expect(fits({ read: { ...all, [typeId]: { when: { v: 9 } } } })).toEqual(CANNOT_READ);
  });

  it.each([
    's-stage',
    's-good',
    's-amount',
    's-person',
    'p-email',
    'p-phone',
    'l-email',
    'l-phone',
  ])('refuses one that does not see %s', (id) => {
    expect(fits({ hidden: [id] })).toEqual(CANNOT_READ);
  });

  it('asks for the person type only when the binding has one', () => {
    const own: ResultBinding = {
      ...BINDING,
      way: 'own',
      referenceFieldId: null,
      personTypeId: null,
      emailFieldId: 's-email',
      phoneFieldId: null,
    };
    const read = { 't-lead': {}, 't-sale': {} };
    expect(fits({ read }, own)).toEqual({ ok: true });
    expect(fits({ read, hidden: ['s-email'] }, own)).toEqual(CANNOT_READ);
    expect(fits({ read: { 't-sale': {} } }, own)).toEqual(CANNOT_READ);
  });

  it('knows a role that is gone, and takes no other object for a role', () => {
    const gone = { ok: false, code: 'role_gone' };
    expect(fits({ live: false })).toEqual(gone);
    expect(roleFits({ objects: [] }, 'r-one', BINDING, LEAD)).toEqual(gone);
    const { config, binding, lead } = crmTemplate();
    expect(roleFits(config, binding.typeId, binding, lead)).toEqual(gone);
  });
});

/**
 * The CRM template with what a tenant added: a value of the sale that is computed from its amount
 * and its probability, and a role, listed first, that reads the three types and sees the value but
 * not the probability. The record store hides such a value from that role (permissions.md §3.10).
 */
function withComputedValue() {
  const base = crmTemplate();
  const saleType = toSchemaView(base.config).types.find((t) => t.id === base.binding.typeId);
  const idOf = (key: string) => saleType?.fields.find((f) => f.key === key)?.id as string;
  const valueId = newId();
  const blindId = newId();
  const read = { read: { allow: true } };
  const doc = {
    schemaVersion: crm.doc.schemaVersion,
    objects: [
      {
        id: valueId,
        kind: 'field',
        key: 'x_weighted',
        rev: 1,
        body: {
          typeId: base.binding.typeId,
          type: 'money',
          name: { en: 'Weighted' },
          order: 95,
          computed: { formula: 'ROUND(amount * probability / 100)' },
        },
      },
      {
        id: blindId,
        kind: 'role',
        key: 'x_blind',
        rev: 1,
        body: {
          name: { en: 'Blind' },
          order: -1,
          grants: {},
          rules: {
            [base.binding.typeId]: { ...read, fields: { [idOf('probability')]: 'hidden' } },
            [base.binding.personTypeId as string]: read,
            [base.lead.typeId]: read,
          },
        },
      },
    ],
  } as unknown as ConfigDoc;
  const config = effectiveConfig({
    layers: [{ templateId: crm.id, version: 1, doc: crm.doc }],
    doc,
  });
  const binding: ResultBinding = { ...base.binding, valueFieldId: valueId };
  const inputs = { amountId: idOf('amount'), probabilityId: idOf('probability') };
  return { ...base, config, binding, valueId, blindId, ...inputs };
}

describe('a bound field the store hides although the role does not', () => {
  it('refuses a role that does not see an input of the computed value, and takes the next', () => {
    const { config, binding, lead, blindId, roleId } = withComputedValue();
    expect(roleFits(config, blindId, binding, lead)).toEqual(CANNOT_READ);
    expect(roleFits(config, roleId as string, binding, lead)).toEqual({ ok: true });
    // The blind role is listed first; it fits a binding whose value it sees, and only that one.
    expect(roleFor(config, { ...binding, valueFieldId: null }, lead)).toBe(blindId);
    expect(roleFor(config, binding, lead)).toBe(roleId);
  });
});

describe('roleFor', () => {
  const pick = (...roles: ShortRole[]) => roleFor(configOf(roles), BINDING, LEAD);

  it('takes the first of two that fit, as the configuration lists them', () => {
    expect(pick(role({ id: 'r-a' }), role({ id: 'r-b' }))).toBe('r-a');
    expect(pick(role({ id: 'r-a', order: 20 }), role({ id: 'r-b', order: 10 }))).toBe('r-b');
    expect(pick(role({ id: 'r-a', order: 20 }), role({ id: 'r-b' }))).toBe('r-b');
  });

  it('passes over one that does not fit, and answers null when none does', () => {
    const wide = role({ id: 'r-a', grants: ['manageMembers'] });
    const blind = role({ id: 'r-b', hidden: ['s-amount'] });
    expect(pick(wide, blind, role({ id: 'r-c' }))).toBe('r-c');
    expect(pick(wide, blind)).toBeNull();
    expect(pick()).toBeNull();
  });

  it('finds in the CRM template the role results.json names', () => {
    const { config, binding, lead, roleId } = crmTemplate();
    expect(roleId).toBeTypeOf('string');
    expect(roleFor(config, binding, lead)).toBe(roleId);
  });
});

describe('the store cut to the binding', () => {
  it('reads the three types with the three methods, and passes nothing else on', async () => {
    const { store, calls } = countingStore();
    const reader = resultReader(store, BINDING, LEAD);
    for (const typeId of ['t-sale', 't-person', 't-lead']) {
      await reader.get(typeId, 'x');
      await reader.getMany(typeId, ['x']);
      await reader.history(typeId, 'x');
    }
    expect(calls).toHaveLength(9);
    for (const ask of [
      () => reader.get('t-firm', 'x'),
      () => reader.getMany('t-firm', ['x']),
      () => reader.history('t-firm', 'x'),
    ]) {
      await expect(ask()).rejects.toThrow(ResultTypeNotBoundError);
    }
    expect(calls).toHaveLength(9);
    expect(new Set(calls.map((c) => c.split(' ')[0]))).toEqual(
      new Set(['get', 'getMany', 'history']),
    );
  });

  it('lists the sale type alone', async () => {
    const { store, calls } = countingStore();
    const lister = resultLister(store, BINDING);
    await lister.list({ typeId: 't-sale' });
    for (const typeId of ['t-lead', 't-person', 't-firm']) {
      await expect(lister.list({ typeId })).rejects.toThrow(ResultTypeNotBoundError);
    }
    expect(calls).toEqual(['list t-sale']);
    expect(Reflect.ownKeys(lister)).toEqual(['list']);
    expect(Object.getPrototypeOf(lister)).toBeNull();
  });

  it('says in its refusal neither the type nor the record that was asked for', async () => {
    const reader = resultReader(countingStore().store, BINDING, LEAD);
    const error: Error = await reader.get('t-firm', 'x-1').then(
      () => new Error('it was read'),
      (e) => e,
    );
    expect(error).toMatchObject({ code: 'result_type_not_bound' });
    expect(error.message).not.toMatch(/t-firm|x-1/);
  });
});

describe('a tenant on the CRM template', () => {
  it('is bound from its published configuration and read as that role', async () => {
    const t = await scheduleTenant('results', { bind: false });
    try {
      const published = await publishedConfig(t.tenantId);
      const { effective } = published as { effective: EffectiveConfig };
      const { lead, binding, roleId, firmTypeId } = crmTemplate();
      const found = findSale(t.schema, lead);
      expect(found).toEqual({ ok: true, binding });
      expect(bindingFits(t.schema, lead, binding)).toBe(true);
      expect(roleFor(effective, binding, lead)).toBe(roleId);

      const writer = createRecordStore({
        db: t.db,
        schema: t.schema,
        policy: systemPolicy(),
        actor,
      });
      const titleId = t.schema.types.find((x) => x.id === binding.typeId)?.labelFieldId as string;
      const made = await writer.create(binding.typeId, {
        id: newId(),
        values: { [titleId]: 'One', [binding.fieldId]: 'won' },
      });

      const run = await principalOf(
        t.db,
        { kind: 'role', userId: null, roleId: roleId as string },
        'results-test',
      );
      const reader = resultReader(run.store, binding, lead);
      expect((await reader.get(binding.typeId, made.id))?.values[binding.fieldId]).toBe('won');
      const { rows } = await resultLister(run.store, binding).list({ typeId: binding.typeId });
      expect(rows.map((r) => r.id)).toEqual([made.id]);
      // The role may read firms; the cut store may not.
      expect(await run.store.getMany(firmTypeId, [newId()])).toEqual([]);
      await expect(reader.getMany(firmTypeId, [newId()])).rejects.toThrow(ResultTypeNotBoundError);
    } finally {
      await purgeTenant(t.tenantId);
    }
  });

  it('judges a computed value as the store of that role shows it', async () => {
    const t = await scheduleTenant('results', { bind: false });
    try {
      const { config, binding, lead, blindId, roleId, valueId, ...inputs } = withComputedValue();
      const schema = toSchemaView(config);
      const storeAs = (id: string | null) =>
        createRecordStore({
          db: t.db,
          schema,
          policy: id === null ? systemPolicy() : buildServicePolicy(rolesOf(config, [id])),
          actor,
        });
      const titleId = schema.types.find((x) => x.id === binding.typeId)?.labelFieldId as string;
      const made = await storeAs(null).create(binding.typeId, {
        id: newId(),
        values: {
          [titleId]: 'One',
          [binding.fieldId]: 'won',
          [inputs.amountId]: { amount: 5000, currency: 'USD' },
          [inputs.probabilityId]: 50,
        },
      });
      const valueAs = async (id: string) => {
        const reader = resultReader(storeAs(id), binding, lead);
        const row = await reader.get(binding.typeId, made.id);
        return row && Object.hasOwn(row.values, valueId);
      };
      // What `roleFits` says of each role is what its store does.
      expect(await valueAs(roleId as string)).toBe(true);
      expect(roleFits(config, roleId as string, binding, lead)).toEqual({ ok: true });
      expect(await valueAs(blindId)).toBe(false);
      expect(roleFits(config, blindId, binding, lead)).toEqual(CANNOT_READ);
    } finally {
      await purgeTenant(t.tenantId);
    }
  });
});

describe('attack cases', () => {
  const inputOf = (attack: ReturnType<typeof resultAttack>, name: string) => {
    const facts = factsOf(attack, name) as {
      config: { roles: ShortRole[] };
      roleId: string;
      binding: ResultBinding;
      lead: LeadShape;
    };
    return { ...facts, config: configOf(facts.config.roles) };
  };
  const ask = (attack: ReturnType<typeof resultAttack>) => {
    const { config, roleId, binding, lead } = inputOf(attack, 'roleFits');
    return roleFits(config, roleId, binding, lead);
  };

  it('shape-12, shape-13: a grant makes the role too wide', () => {
    // `export` is a grant this version does not know: it counts all the same.
    expect(ask(resultAttack('shape-12'))).toEqual(TOO_WIDE);
    expect(ask(resultAttack('shape-13'))).toEqual(TOO_WIDE);
  });

  it('shape-14, shape-15, shape-16: a condition, a way by another record, a hidden field', () => {
    expect(ask(resultAttack('shape-14'))).toEqual(CANNOT_READ);
    expect(ask(resultAttack('shape-15'))).toEqual(CANNOT_READ);
    expect(ask(resultAttack('shape-16'))).toEqual(CANNOT_READ);
  });

  it('shape-17: the role is gone', () => {
    expect(ask(resultAttack('shape-17'))).toEqual({ ok: false, code: 'role_gone' });
  });

  it('shape-18: the first role that fits, not the first role', () => {
    const { config, binding, lead } = inputOf(resultAttack('shape-18'), 'roleFor');
    expect(roleFor(config, binding, lead)).toBe('r-sales');
  });

  it('shape-23: only the three reads can be reached, for the three types', async () => {
    const { binding, lead } = factsOf(resultAttack('shape-23'), 'resultReader') as {
      binding: ResultBinding;
      lead: LeadShape;
    };
    const { store, calls } = countingStore();
    const reader = resultReader(store, binding, lead);
    expect(Reflect.ownKeys(reader).sort()).toEqual(['get', 'getMany', 'history']);
    expect(Object.getPrototypeOf(reader)).toBeNull();
    expect(Object.isFrozen(reader)).toBe(true);
    const reached = STORE_METHODS.filter(
      (name) => (reader as unknown as Record<string, unknown>)[name] !== undefined,
    );
    expect(reached.sort()).toEqual(['get', 'getMany', 'history']);
    await expect(reader.get('t-firm', 'x')).rejects.toThrow(ResultTypeNotBoundError);
    expect(calls).toEqual([]);
  });
});
