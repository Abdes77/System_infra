// One good plan with the tables and the types it is made for: three objects that refer to one
// another, every transform kind, every form of `to` and `from`, and no issue at all. Each call
// gives a fresh copy, so that a test may change what it gets.
import type { IntakePlan, SourceTable, TargetField, TargetType } from '../src/index.ts';

type Extra = Partial<Omit<TargetField, 'key' | 'type'>>;

function field(key: string, type: TargetField['type'], extra: Extra = {}): TargetField {
  return { key, labels: [key], type, required: false, writable: true, indexed: false, ...extra };
}

const options = (...ids: string[]) => ids.map((id) => ({ id, labels: [id] }));

export function goodTargets(): TargetType[] {
  return [
    {
      key: 'organisation',
      labels: ['Organisation'],
      fields: [
        field('name', 'text', { required: true, indexed: true }),
        field('website', 'url', { indexed: true }),
        field('email', 'email', { indexed: true }),
        field('phone', 'phone', { indexed: true }),
        field('employees', 'number'),
        field('tags', 'multiChoice', { options: options('partner', 'priority') }),
        field('turnover', 'money'),
        field('contact', 'reference', { referenceTo: 'person' }),
        field('first_sale', 'reference', { referenceTo: 'sale' }),
        field('parent', 'reference', { referenceTo: 'organisation' }),
      ],
    },
    {
      key: 'person',
      labels: ['Person'],
      fields: [
        field('first_name', 'text', { required: true }),
        field('last_name', 'text', { required: true }),
        field('email', 'email', { indexed: true }),
        field('organisation', 'reference', { referenceTo: 'organisation' }),
        field('birthday', 'date'),
        field('newsletter', 'boolean'),
        field('language', 'choice', { options: options('en', 'sv') }),
        field('score', 'number', { writable: false }),
        field('manager', 'reference', { referenceTo: 'person' }),
      ],
    },
    {
      key: 'sale',
      labels: ['Sale'],
      fields: [
        field('name', 'longText', { required: true }),
        field('amount', 'money'),
        field('stage', 'choice', { options: options('new', 'won') }),
        field('person', 'reference', { referenceTo: 'person' }),
        field('organisation', 'reference', { referenceTo: 'organisation' }),
        field('close_date', 'date'),
        field('owner', 'user'),
        // Required, but nobody can write it: no plan has to fill it.
        field('number', 'text', { required: true, writable: false, indexed: true }),
      ],
    },
  ];
}

export function goodTables(): Pick<SourceTable, 'name' | 'columns'>[] {
  return [
    {
      name: 'companies',
      columns: ['ID', 'Name', 'Website', 'Email', 'Phone', 'Employees', 'Tags'],
    },
    {
      name: 'people',
      columns: ['ID', 'Full name', 'Email', 'Company', 'Born', 'Newsletter', 'Language'],
    },
    {
      name: 'deals',
      columns: [
        'Title',
        'Code',
        'Amount',
        'Currency',
        'Stage',
        'Contact',
        'Company ID',
        'Closes',
        'Last call',
        'Owner',
        'Seller',
      ],
    },
  ];
}

export function goodPlan(): IntakePlan {
  return {
    version: 1,
    objects: [
      {
        source: 'companies',
        target: { typeKey: 'organisation' },
        sourceId: 'ID',
        match: { by: 'field', fieldKey: 'name' },
        fields: [
          {
            to: { fieldKey: 'name' },
            from: { column: 'Name' },
            transform: { kind: 'text', maxLength: 200 },
            onError: 'skip_row',
          },
          {
            to: { fieldKey: 'website' },
            from: { column: 'Website' },
            transform: { kind: 'url' },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'email' },
            from: { column: 'Email' },
            transform: { kind: 'email' },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'phone' },
            from: { column: 'Phone' },
            transform: { kind: 'phone', defaultCountry: 'SE' },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'employees' },
            from: { column: 'Employees' },
            transform: { kind: 'number', decimal: ',', thousands: ' ' },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'tags' },
            from: { column: 'Tags' },
            transform: {
              kind: 'multiChoice',
              separator: ';',
              map: { partner: { optionId: 'partner' }, vip: { newOption: 'VIP' } },
              other: 'new',
            },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'turnover' },
            from: { constant: '0' },
            transform: { kind: 'money', decimal: '.', currency: { fixed: 'SEK' } },
            onError: 'skip_value',
          },
        ],
      },
      {
        source: 'people',
        target: { typeKey: 'person' },
        sourceId: 'ID',
        match: { by: 'link' },
        fields: [
          {
            to: { fieldKey: 'first_name' },
            from: { column: 'Full name' },
            transform: { kind: 'name_part', part: 'first' },
            onError: 'skip_row',
          },
          {
            to: { fieldKey: 'last_name' },
            from: { column: 'Full name' },
            transform: { kind: 'name_part', part: 'last' },
            onError: 'skip_row',
          },
          {
            to: { fieldKey: 'email' },
            from: { column: 'Email' },
            transform: { kind: 'email' },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'organisation' },
            from: { column: 'Company' },
            transform: { kind: 'reference', object: 'companies', by: 'sourceId' },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'birthday' },
            from: { column: 'Born' },
            transform: { kind: 'date', format: 'yyyy-MM-dd' },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'newsletter' },
            from: { column: 'Newsletter' },
            transform: { kind: 'boolean', trueValues: ['yes'], falseValues: ['no'] },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'language' },
            from: { column: 'Language' },
            transform: {
              kind: 'choice',
              map: { english: { optionId: 'en' }, swedish: { optionId: 'sv' } },
              other: 'empty',
            },
            onError: 'skip_value',
          },
        ],
      },
      {
        source: 'deals',
        target: { typeKey: 'sale' },
        match: { by: 'link' },
        fields: [
          {
            to: { fieldKey: 'name' },
            from: { columns: ['Title', 'Code'], join: ' - ' },
            transform: { kind: 'text' },
            onError: 'skip_row',
          },
          {
            to: { fieldKey: 'amount' },
            from: { column: 'Amount' },
            transform: {
              kind: 'money',
              decimal: ',',
              thousands: '.',
              currency: { column: 'Currency' },
            },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'stage' },
            from: { column: 'Stage' },
            transform: {
              kind: 'choice',
              map: { open: { optionId: 'new' }, closed: { optionId: 'won' } },
              other: 'error',
            },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'person' },
            from: { column: 'Contact' },
            transform: { kind: 'reference', object: 'people', by: { column: 'Email' } },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'organisation' },
            from: { column: 'Company ID' },
            transform: { kind: 'reference', object: 'companies', by: 'sourceId' },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'close_date' },
            from: { column: 'Closes' },
            transform: { kind: 'date', format: 'd MMM yyyy' },
            onError: 'skip_value',
          },
          {
            to: { newField: { key: 'last_call', type: 'dateTime', label: 'Last call' } },
            from: { column: 'Last call' },
            transform: { kind: 'dateTime', format: 'dd/MM/yyyy HH:mm', zone: 'Europe/Stockholm' },
            onError: 'skip_value',
          },
          {
            to: { system: 'ownerId' },
            from: { column: 'Owner' },
            transform: { kind: 'user', by: 'email' },
            onError: 'skip_value',
          },
          {
            to: { fieldKey: 'owner' },
            from: { column: 'Seller' },
            transform: { kind: 'user', by: 'sourceId' },
            onError: 'skip_value',
          },
        ],
      },
    ],
  };
}
