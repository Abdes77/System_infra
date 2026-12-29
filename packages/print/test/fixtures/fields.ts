// One field definition per field type, with sample values; shared by the format test and the
// sample documents of the HTML builder.
import type { FormatField } from '../../src/format.ts';

export interface FieldFixture {
  key: string;
  field: FormatField;
  values: unknown[];
}

const OPTIONS: { id: string; label?: Record<string, string> }[] = [
  { id: 'open', label: { en: 'Open', 'ar-XB': 'مفتوح' } },
  { id: 'done', label: { en: 'Done' } },
  { id: 'only', label: { fr: 'Seul' } },
];

export const FIELD_FIXTURES: FieldFixture[] = [
  { key: 'text', field: { type: 'text' }, values: ['Hello', '', null] },
  { key: 'longText', field: { type: 'longText' }, values: ['Line one\nLine two', null] },
  { key: 'number', field: { type: 'number' }, values: [1234567.891, -42, 0, null] },
  {
    key: 'money',
    field: { type: 'money' },
    values: [
      { amount: 1234, currency: 'EUR' },
      { amount: -5099, currency: 'EUR' },
      { amount: 5000, currency: 'JPY' },
      { amount: 12345, currency: 'KWD' },
      null,
    ],
  },
  { key: 'date', field: { type: 'date' }, values: ['2030-03-09', '2024-12-31', null] },
  {
    key: 'dateTime',
    field: { type: 'dateTime' },
    values: ['2030-01-01T00:00:00.000Z', '2030-06-15T13:45:00.000Z', null],
  },
  { key: 'boolean', field: { type: 'boolean' }, values: [true, false, null] },
  {
    key: 'choice',
    field: { type: 'choice', options: OPTIONS },
    values: ['open', 'only', 'gone-id', null],
  },
  {
    key: 'multiChoice',
    field: { type: 'multiChoice', options: OPTIONS },
    values: [['open', 'done'], ['gone-id'], []],
  },
  {
    key: 'reference',
    field: { type: 'reference', targetTypeId: 'type-customer' },
    values: ['rec-known', 'rec-unknown', null],
  },
  { key: 'user', field: { type: 'user' }, values: ['user-1', null] },
  { key: 'email', field: { type: 'email' }, values: ['a@example.com', null] },
  { key: 'phone', field: { type: 'phone' }, values: ['+49 30 1234567', null] },
  { key: 'url', field: { type: 'url' }, values: ['https://example.com/x', null] },
  {
    key: 'multiReference',
    field: { type: 'multiReference', targetTypeId: 'type-customer' },
    values: [['rec-known', 'rec-unknown'], ['rec-unknown'], ['rec-known'], [], null],
  },
  {
    key: 'attachment',
    field: { type: 'attachment' },
    values: [['file-1', 'file-2'], ['file-1'], [], null],
  },
  {
    key: 'orgUnit',
    field: { type: 'orgUnit' },
    values: ['0190a5e0-0000-7000-8000-0000000000aa', null],
  },
  {
    key: 'legalEntity',
    field: { type: 'legalEntity' },
    values: ['0190a5e0-0000-7000-8000-0000000000bb', null],
  },
];
