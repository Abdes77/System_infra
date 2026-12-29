// Two made-up systems, the tables their exports hold and the types they are made for. Between them
// they use every part of the format: references, a joined column, a currency column, a choice with
// two overrides, alternatives for one field, a new field, a group without a field, a table left
// out, open values. Each call gives a fresh copy, so that a test may change what it gets.
import type {
  PlanField,
  Profile,
  ProfileTable,
  SourceTable,
  TargetType,
  Transform,
} from '../src/index.ts';
import { goodTargets } from './plan-samples.ts';

/** A table of a profile that becomes records. */
export type RecordTable = Extract<ProfileTable, { object: unknown }>;

/** A field filled from one alias group, or from several joined; a cell it cannot read is skipped. */
export function fill(
  to: string | PlanField['to'],
  from: string | { columns: string[]; join: string },
  transform: Transform,
): PlanField {
  return {
    to: typeof to === 'string' ? { fieldKey: to } : to,
    from: typeof from === 'string' ? { column: from } : from,
    transform,
    onError: 'skip_value',
  };
}
const text = (): Transform => ({ kind: 'text' });
const linkTo = (object: string, column?: string): Transform => ({
  kind: 'reference',
  object,
  by: column === undefined ? 'sourceId' : { column },
});

/** A table of a profile that only says what it is known by. */
export function leftOut(id: string, required: string[][], optional: string[][] = []): ProfileTable {
  return { id, recognise: { required, optional }, leaveOut: true, reason: 'Not imported.' };
}

export function profileOf(id: string, ...tables: ProfileTable[]): Profile {
  return { id, version: 1, system: { name: id, kind: 'sheet' }, tables };
}

/** Three linked tables with ids, and a list of staff that must not become persons. */
export function ledgerProfile(): Profile {
  return {
    id: 'ledger',
    version: 1,
    system: { name: 'Example Ledger', kind: 'crm' },
    tables: [
      {
        id: 'people',
        recognise: {
          required: [
            ['person id'],
            ['first name', 'given name'],
            ['last name', 'family name', 'surname'],
          ],
          optional: [
            ['email', 'e mail', 'email address'],
            ['mobile phone', 'mobile'],
            ['organisation id'],
            ['organisation', 'organisation name'],
            ['newsletter'],
            ['owner email'],
            ['last changed'], // the old system's own bookkeeping: no field uses it
          ],
          fileNames: ['people', 'persons'],
        },
        object: {
          source: 'people',
          target: { typeKey: 'person' },
          sourceId: 'person id',
          match: { by: 'link' },
          fields: [
            fill('first_name', 'first name', text()),
            fill('last_name', 'last name', text()),
            fill('email', 'email', { kind: 'email' }),
            fill(
              { newField: { key: 'mobile_phone', type: 'phone', label: 'Mobile phone' } },
              'mobile phone',
              { kind: 'phone' },
            ),
            // Two alternatives: by the id when the file has that column, else by the name.
            fill('organisation', 'organisation id', linkTo('organisations')),
            fill('organisation', 'organisation', linkTo('organisations', 'name')),
            fill('newsletter', 'newsletter', {
              kind: 'boolean',
              trueValues: ['yes'],
              falseValues: ['no'],
            }),
            fill({ system: 'ownerId' }, 'owner email', { kind: 'user', by: 'email' }),
          ],
        },
      },
      {
        id: 'organisations',
        recognise: {
          required: [['organisation id'], ['name', 'organisation name']],
          optional: [
            ['website', 'web site'],
            ['phone', 'phone number'],
            ['employees'],
            ['labels', 'tags'],
            ['parent organisation id'],
          ],
          fileNames: ['organisations'],
        },
        object: {
          source: 'organisations',
          target: { typeKey: 'organisation' },
          sourceId: 'organisation id',
          match: { by: 'link' },
          fields: [
            fill('name', 'name', text()),
            fill('website', 'website', { kind: 'url' }),
            fill('phone', 'phone', { kind: 'phone' }),
            fill('employees', 'employees', { kind: 'number', decimal: '.' }),
            fill('tags', 'labels', {
              kind: 'multiChoice',
              separator: ';',
              map: { partner: { optionId: 'partner' } },
              other: 'new',
            }),
            fill('parent', 'parent organisation id', linkTo('organisations')),
          ],
        },
      },
      {
        id: 'sales',
        recognise: {
          required: [['sale id'], ['title', 'sale name'], ['stage', 'sale stage']],
          optional: [
            ['reference code'],
            ['amount', 'value'],
            ['currency', 'currency code'],
            ['is won'],
            ['is closed'],
            ['person id'],
            ['organisation id'],
            ['close date'],
            ['owner email'],
          ],
        },
        object: {
          source: 'sales',
          target: { typeKey: 'sale' },
          sourceId: 'sale id',
          match: { by: 'link' },
          fields: [
            fill('name', { columns: ['title', 'reference code'], join: ' - ' }, text()),
            fill('amount', 'amount', {
              kind: 'money',
              decimal: '.',
              thousands: ',',
              currency: { column: 'currency' },
            }),
            fill('stage', 'stage', {
              kind: 'choice',
              map: { new: { optionId: 'new' }, won: { optionId: 'won' } },
              other: 'new',
            }),
            fill('person', 'person id', linkTo('people')),
            fill('organisation', 'organisation id', linkTo('organisations')),
            fill('close_date', 'close date', { kind: 'date', format: 'yyyy-MM-dd' }),
            fill('owner', 'owner email', { kind: 'user', by: 'email' }),
            fill({ system: 'ownerId' }, 'owner email', { kind: 'user', by: 'email' }),
          ],
        },
        // Won is read first: a sale that is won is closed too.
        override: [
          { to: 'stage', by: 'is won', map: { yes: 'won' } },
          { to: 'stage', by: 'is closed', map: { yes: 'lost' } },
        ],
      },
      {
        id: 'staff',
        recognise: { required: [['staff id'], ['staff name']], optional: [['role']] },
        leaveOut: true,
        reason: 'The users of the old system are invited, not imported as persons.',
      },
    ],
    notes: {
      en: 'Export each list from its own page.',
      sv: 'Exportera varje lista från dess egen sida.',
    },
  };
}

/** Links by name, one column for a whole name, the workspace's own currency and time zone. */
export function fieldbookProfile(): Profile {
  return {
    id: 'fieldbook',
    version: 1,
    system: { name: 'Example Fieldbook', kind: 'field_service' },
    tables: [
      {
        id: 'clients',
        recognise: {
          required: [['client no'], ['full name', 'client name']],
          optional: [['main email', 'email'], ['street'], ['city', 'town'], ['site', 'site name']],
          fileNames: ['clients'],
        },
        object: {
          source: 'clients',
          target: { typeKey: 'person' },
          sourceId: 'client no',
          match: { by: 'link' },
          fields: [
            fill('first_name', 'full name', { kind: 'name_part', part: 'first' }),
            fill('last_name', 'full name', { kind: 'name_part', part: 'last' }),
            fill('email', 'main email', { kind: 'email' }),
            fill(
              { newField: { key: 'address', type: 'longText', label: 'Address' } },
              { columns: ['street', 'city'], join: ', ' },
              text(),
            ),
            fill('organisation', 'site', linkTo('sites', 'site name')),
          ],
        },
      },
      {
        id: 'sites',
        recognise: {
          required: [['site no'], ['site name']],
          optional: [['site phone', 'phone']],
          fileNames: ['sites'],
        },
        object: {
          source: 'sites',
          target: { typeKey: 'organisation' },
          sourceId: 'site no',
          match: { by: 'link' },
          fields: [
            fill('name', 'site name', text()),
            fill('phone', 'site phone', { kind: 'phone' }),
          ],
        },
      },
      {
        id: 'jobs',
        recognise: {
          required: [['job no'], ['job title']],
          optional: [['total'], ['job status', 'status'], ['client no'], ['starts', 'start time']],
          fileNames: ['jobs', 'work orders'],
        },
        object: {
          source: 'jobs',
          target: { typeKey: 'sale' },
          sourceId: 'job no',
          match: { by: 'link' },
          fields: [
            fill('name', 'job title', text()),
            fill('amount', 'total', { kind: 'money', decimal: '.', currency: { fixed: '' } }),
            fill('stage', 'job status', { kind: 'choice', map: {}, other: 'new' }),
            fill('person', 'client no', linkTo('clients')),
            fill({ newField: { key: 'starts', type: 'dateTime', label: 'Starts' } }, 'starts', {
              kind: 'dateTime',
              format: 'yyyy-MM-dd HH:mm',
              zone: '',
            }),
          ],
        },
      },
      {
        id: 'visits',
        recognise: { required: [['visit no'], ['job no']], optional: [['visited by']] },
        leaveOut: true,
        reason: 'A visit is a time slot of a job, not a sale of its own.',
      },
    ],
  };
}

/** The tables of one export of the ledger, one for each table of its profile. */
export function ledgerTables(): SourceTable[] {
  return [
    {
      name: 'people',
      columns: [
        'Person ID',
        'First name',
        'Surname',
        'E-mail',
        'Mobile',
        'Organisation ID',
        'Organisation',
        'Newsletter',
        'Owner email',
        'Last changed',
      ],
      rows: [
        [
          'p1',
          'Åsa',
          "O'Hara",
          'asa@example.com',
          '070-174 06 05',
          'o1',
          'Norrsken Test',
          'yes',
          'mia@example.org',
          '2026-01-05',
        ],
        [
          'p2',
          'Per-Erik',
          'Öman',
          'per@example.com',
          '',
          'o2',
          'Exempel Bygg',
          'no',
          'mia@example.org',
          '2026-01-06',
        ],
        ['p3', 'Ida', 'Test', null, null, null, null, 'no', null, '2026-01-07'],
      ],
    },
    {
      name: 'organisations',
      columns: [
        'Organisation ID',
        'Name',
        'Website',
        'Phone',
        'Employees',
        'Labels',
        'Parent organisation ID',
      ],
      rows: [
        ['o1', 'Norrsken Test', 'norrsken.example', '08-465 004 00', '12', 'Partner;North', null],
        ['o2', 'Exempel Bygg', 'https://bygg.example', '08-465 004 01', '140', '', 'o1'],
      ],
    },
    {
      name: 'sales',
      columns: [
        'Sale ID',
        'Title',
        'Reference code',
        'Amount',
        'Currency',
        'Stage',
        'Is won',
        'Is closed',
        'Person ID',
        'Organisation ID',
        'Close date',
        'Owner email',
      ],
      rows: [
        [
          's1',
          'Roof',
          'R-1',
          '1,200.50',
          'SEK',
          'New',
          'no',
          'no',
          'p1',
          'o1',
          '2026-02-01',
          'mia@example.org',
        ],
        [
          's2',
          'Fence',
          'F-2',
          '900',
          'EUR',
          'Offer sent',
          'yes',
          'yes',
          'p2',
          'o2',
          '2026-02-14',
          'mia@example.org',
        ],
        ['s3', 'Gate', null, null, null, 'Offer sent', 'no', 'yes', null, 'o2', null, null],
      ],
    },
    {
      name: 'staff',
      columns: ['Staff ID', 'Staff name', 'Role'],
      rows: [['u1', 'Mia Test', 'Administrator']],
    },
  ];
}

/** The tables of one export of the fieldbook, one for each table of its profile. */
export function fieldbookTables(): SourceTable[] {
  return [
    {
      name: 'clients',
      columns: ['Client no', 'Full name', 'Main email', 'Street', 'City', 'Site'],
      rows: [
        ['1', 'Eva Test', 'eva@example.net', 'Testgatan 1', 'Umeå', 'North yard'],
        ['2', 'Jon Berg-Test', null, null, 'Luleå', null],
      ],
    },
    {
      name: 'sites',
      columns: ['Site no', 'Site name', 'Site phone'],
      rows: [['11', 'North yard', '031-390 06 00']],
    },
    {
      name: 'jobs',
      columns: ['Job no', 'Job title', 'Total', 'Job status', 'Client no', 'Starts'],
      rows: [
        ['21', 'Mow the lawn', '450.00', 'Planned', '1', '2026-03-02 08:00'],
        ['22', 'Clear snow', '300', 'Done', '2', '2026-01-10 06:30'],
      ],
    },
    {
      name: 'visits',
      columns: ['Visit no', 'Job no', 'Visited by'],
      rows: [['31', '21', 'Mia Test']],
    },
  ];
}

/** The types both profiles are made for: those of the plan samples, where a sale may be lost. */
export function profileTargets(): TargetType[] {
  const targets = goodTargets();
  for (const { fields } of targets) {
    const stage = fields.find((field) => field.key === 'stage');
    stage?.options?.push({ id: 'lost', labels: ['lost'] });
  }
  return targets;
}
