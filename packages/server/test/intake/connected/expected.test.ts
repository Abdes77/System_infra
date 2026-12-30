// The lists of what an import must fill (`expected/`), and `compare`, which holds a plan against one.
import { closeConnections } from '@erp/db/testing';
import type { IntakePlan, PlanField, PlanObject } from '@erp/intake';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { crmTargets } from '../../../../../tools/seed/crm-exports-run.ts';
import { NEW_FIELDS, NEW_REFERENCES } from '../../../../../tools/seed/crm-new-fields.ts';
import { getIntakeSource } from '../../../src/intake/sources/index.ts';
import { googleContactsFake } from '../sources/fakes/google-contacts.ts';
import { jobberFake } from '../sources/fakes/jobber.ts';
import { microsoftFake } from '../sources/fakes/microsoft.ts';
import { pipedriveFake } from '../sources/fakes/pipedrive.ts';
import { prepareKit, type SourceFake, startSource } from '../sources/kit.ts';
import { compare, type Expected, expectedOf, LISTED } from './expected.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// ---------- compare ----------

const field = (
  to: string | PlanField['to'],
  from: string | PlanField['from'],
  transform: PlanField['transform'] = { kind: 'text' },
): PlanField => ({
  to: typeof to === 'string' ? { fieldKey: to } : to,
  from: typeof from === 'string' ? { column: from } : from,
  transform,
  onError: 'skip_value',
});
const planOf = (
  source: string,
  fields: PlanField[],
  target: PlanObject['target'] = { typeKey: 'deal' },
): IntakePlan => ({
  version: 1,
  objects: [{ source, target, sourceId: 'id', match: { by: 'link' }, fields }],
});
const LIST: Expected = {
  deals: {
    id: { none: 'the id of the old system' },
    title: { field: 'deal.name' },
    value: { field: 'deal.amount', as: 'money' },
    currency: { field: 'deal.amount', as: 'currency' },
    firm_id: { field: 'deal.company', as: 'reference to firms by id' },
    owner_id: { field: 'deal.owner', as: 'person by id' },
    street: { field: 'deal.address' },
    city: { field: 'deal.address' },
    birthday: { none: 'a private matter' },
  },
  notes: { text: { field: 'note.body' } },
};
const money = (column: string): PlanField['transform'] => ({
  kind: 'money',
  decimal: '.',
  currency: { column },
});
const BY_ID: PlanField['transform'] = { kind: 'reference', object: 'firms', by: 'sourceId' };
const RIGHT = [
  field('name', 'title'),
  field('amount', 'value', money('currency')),
  field('company', 'firm_id', BY_ID),
  field('owner', 'owner_id', { kind: 'user', by: 'sourceId' }),
  field({ system: 'ownerId' }, 'owner_id', { kind: 'user', by: 'sourceId' }),
  field('address', { columns: ['street', 'city'], join: ', ' }),
];

describe('compare:', () => {
  it('right: each column that reaches its place counts, the parts of one text and the currency too', () => {
    expect(compare(LIST, planOf('deals', RIGHT))).toEqual({
      standard: 10,
      withPlace: 8,
      mapped: 7,
      wrong: [],
    });
  });

  it('missing: a column or a table that reaches nothing is not mapped, and not wrong', () => {
    const none = { standard: 10, withPlace: 8, mapped: 0, wrong: [] };
    expect(compare(LIST, { version: 1, objects: [] })).toEqual(none);
    expect(compare(LIST, planOf('deals', []))).toEqual(none);
    expect(compare(LIST, planOf('deals', RIGHT.slice(1))).mapped).toBe(6);
    // Tables and columns of the customer's own are nobody's business here.
    expect(compare(LIST, planOf('boats', RIGHT))).toEqual(none);
    expect(compare(LIST, planOf('deals', [field('name', 'my own')]))).toEqual(none);
  });

  it.each([
    ['another field', field('description', 'title'), 'title', 'deal.name', 'deal.description'],
    [
      'a new field',
      field({ newField: { key: 'name', label: 'Name', type: 'text' } } as PlanField['to'], 'title'),
      'title',
      'deal.name',
      'deal.name (new text)',
    ],
    [
      'the owner of the record alone',
      field({ system: 'ownerId' }, 'owner_id', { kind: 'user', by: 'sourceId' }),
      'owner_id',
      'deal.owner (person by id)',
      'ownerId (person by id)',
    ],
    [
      'a person by e-mail',
      field('owner', 'owner_id', { kind: 'user', by: 'email' } as PlanField['transform']),
      'owner_id',
      'deal.owner (person by id)',
      'deal.owner (person by e-mail)',
    ],
    [
      'an id as text',
      field('company', 'firm_id'),
      'firm_id',
      'deal.company (reference to firms by id)',
      'deal.company',
    ],
    [
      'the id of another table',
      field('company', 'firm_id', { ...BY_ID, object: 'people' } as PlanField['transform']),
      'firm_id',
      'deal.company (reference to firms by id)',
      'deal.company (reference to people by id)',
    ],
    [
      'the currency as the amount',
      field('amount', 'currency', { kind: 'number', decimal: '.' }),
      'currency',
      'deal.amount (currency)',
      'deal.amount',
    ],
  ])('wrong place: %s', (_, planned, column, expected, got) => {
    const answer = compare(LIST, planOf('deals', [planned]));
    expect(answer).toMatchObject({ mapped: 0 });
    expect(answer.wrong).toEqual([{ object: 'deals', column, expected, got }]);
  });

  it('wrong place: the owner of the record by e-mail beside the right field', () => {
    const owner = field('owner', 'owner_id', { kind: 'user', by: 'sourceId' });
    const record = field({ system: 'ownerId' }, 'owner_id', { kind: 'user', by: 'email' });
    expect(compare(LIST, planOf('deals', [owner, record]))).toMatchObject({
      mapped: 0,
      wrong: [
        {
          column: 'owner_id',
          got: 'deal.owner (person by id) and ownerId (person by e-mail)',
        },
      ],
    });
  });

  it('wrong place: its place and another one besides, and a record of another type', () => {
    const both = [field('name', 'title'), field('description', 'title')];
    expect(compare(LIST, planOf('deals', both))).toMatchObject({
      mapped: 0,
      wrong: [{ column: 'title', got: 'deal.name and deal.description' }],
    });
    expect(compare(LIST, planOf('deals', both.slice(0, 1), { typeKey: 'lead' }))).toMatchObject({
      mapped: 0,
      wrong: [{ column: 'title', got: 'lead.name' }],
    });
  });

  describe('a field the import makes', () => {
    const NEW: Expected = {
      people: {
        firm: { field: 'contact.company_name', new: 'text' },
        debt: { field: 'contact.account_balance', new: 'money', as: 'money' },
      },
    };
    const made = (key: string, type: string) =>
      ({ newField: { key, type, label: 'Made' } }) as PlanField['to'];
    const dollars: PlanField['transform'] = {
      kind: 'money',
      decimal: '.',
      currency: { fixed: 'USD' },
    };
    const people = (fields: PlanField[], target: PlanObject['target'] = { typeKey: 'contact' }) =>
      compare(NEW, planOf('people', fields, target));

    it('right: made by the plan, or there from an earlier import', () => {
      const all = { standard: 2, withPlace: 2, mapped: 2, wrong: [] };
      const debt = field(made('account_balance', 'money'), 'debt', dollars);
      expect(people([field(made('company_name', 'text'), 'firm'), debt])).toEqual(all);
      expect(people([field('company_name', 'firm'), debt])).toEqual(all);
    });

    it.each([
      [
        'another new field',
        field(made('employer', 'text'), 'firm'),
        'contact.employer (new text)',
        undefined,
      ],
      [
        'of another type',
        field(made('company_name', 'choice'), 'firm'),
        'contact.company_name (new choice)',
        undefined,
      ],
      [
        'a link in its place',
        field('company', 'firm', { kind: 'reference', object: 'firms', by: { column: 'name' } }),
        'contact.company (reference by name)',
        undefined,
      ],
      [
        'of a type the plan makes',
        field(made('company_name', 'text'), 'firm'),
        'new type contact.company_name (new text)',
        { newType: { key: 'contact', label: 'Contact' } },
      ],
    ])('wrong place: %s', (_, planned, got, target) => {
      expect(people([planned], target)).toEqual({
        standard: 2,
        withPlace: 2,
        mapped: 0,
        wrong: [
          { object: 'people', column: 'firm', expected: 'contact.company_name (new text)', got },
        ],
      });
    });
  });

  it('mapped though "none": wrong, wherever it goes', () => {
    const planned = [
      field('description', 'birthday'),
      field('name', { columns: ['title', 'id'], join: ' ' }),
    ];
    expect(compare(LIST, planOf('deals', planned))).toMatchObject({
      mapped: 1,
      wrong: [
        { object: 'deals', column: 'id', expected: 'none', got: 'deal.name' },
        { object: 'deals', column: 'birthday', expected: 'none', got: 'deal.description' },
      ],
    });
    const owned = field({ system: 'ownerId' }, 'birthday', { kind: 'user', by: 'sourceId' });
    expect(compare(LIST, planOf('deals', [owned])).wrong).toHaveLength(1);
  });
});

// ---------- the lists ----------

const FAKES: Record<(typeof LISTED)[number], SourceFake> = {
  pipedrive: pipedriveFake,
  jobber: jobberFake,
  google_contacts: googleContactsFake,
  microsoft_contacts: microsoftFake,
};
beforeAll(prepareKit, 60_000);

describe('lists:', () => {
  it.each(LISTED)(
    '%s: an entry for each standard column of the source, and for no other',
    async (key) => {
      const source = getIntakeSource(key);
      if (!source) throw new Error(`the source ${key} is not registered`);
      const s = await startSource(source, FAKES[key]);
      try {
        const columns: Record<string, string[]> = {};
        for (const { key: object } of FAKES[key].objects) {
          const fields = await s.fields(object);
          columns[object] = fields
            .filter(({ custom }) => !custom)
            .map((one) => one.column)
            .sort();
        }
        const listed = Object.entries(expectedOf(key)).map(([object, entries]) => [
          object,
          Object.keys(entries).sort(),
        ]);
        expect(Object.fromEntries(listed)).toEqual(columns);
      } finally {
        await s.close();
      }
    },
  );

  it.each(LISTED)('%s: each field named is one an import may write or make', (key) => {
    const expected = expectedOf(key);
    /** The type the records of an object get: one for each object. */
    const typeOf = (object: string): string | undefined => {
      const types = Object.values(expected[object] ?? {}).flatMap((entry) =>
        'field' in entry ? [entry.field.split('.')[0]] : [],
      );
      expect(new Set(types).size, object).toBeLessThanOrEqual(1);
      return types[0];
    };
    for (const [object, entries] of Object.entries(expected)) {
      for (const [column, entry] of Object.entries(entries)) {
        const where = `${object}.${column}`;
        if ('none' in entry) {
          expect(Object.keys(entry), where).toEqual(['none']);
          expect(entry.none.length, where).toBeGreaterThan(20);
          continue;
        }
        const [type, name] = entry.field.split('.');
        const type_ = crmTargets().find((one) => one.key === type);
        const existing = type_?.fields.find((one) => one.key === name);
        const { as, new: made } = entry;
        if (made !== undefined) {
          // Only what the template lacks and the profiles of files make, of the same type.
          expect(type_, where).toBeDefined();
          expect(existing, `${where}: ${entry.field} is in the template`).toBeUndefined();
          expect(NEW_FIELDS[type ?? '']?.[name ?? ''], `${where}: ${entry.field}`).toBe(made);
        }
        const field_ =
          made === undefined
            ? existing
            : { type: made, writable: true, referenceTo: NEW_REFERENCES[type ?? '']?.[name ?? ''] };
        expect(field_, `${where}: ${entry.field}`).toMatchObject({ writable: true });
        const byId = as?.match(/^reference to (\w+) by id$/)?.[1];
        // An amount, a person and a link have to say how they are read; nothing else has to.
        const kinds: Record<string, unknown> = {
          money: ['money', 'currency'].includes(as ?? ''),
          user: as === 'person by id',
          reference: as === 'reference by name' || byId !== undefined,
        };
        expect(kinds[field_?.type ?? ''] ?? as === undefined, `${where}: ${as}`).toBe(true);
        if (byId !== undefined) {
          expect(field_, where).toMatchObject({ referenceTo: typeOf(byId) });
        }
      }
      typeOf(object);
    }
  });
});
