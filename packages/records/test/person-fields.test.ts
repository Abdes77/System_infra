// The fields an erasure of a person proposes (T12IS02, docs/design/part-12-t12i.md, section 5).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type RecordTypeDef,
  type SchemaView,
} from '../src/contract.ts';
import { withComputedTags } from '../src/formula/classify.ts';
import { proposedFields } from '../src/person-fields.ts';

const id = (n: number) => `0190f500-0000-7000-8000-${String(n).padStart(12, '0')}`;
const typeOf = (fields: FieldDef[]): RecordTypeDef => ({
  id: id(1),
  key: 'person',
  storage: 'json',
  fields,
});

/**
 * What the design answers for each field type, written out a second time: `no` means only with the
 * tag. A new type is red here until somebody says what an erasure does with it.
 */
const ANSWER: Record<string, 'proposed' | 'fixed' | 'no'> = {
  text: 'proposed',
  longText: 'proposed',
  number: 'no',
  money: 'no',
  date: 'no',
  dateTime: 'no',
  boolean: 'no',
  choice: 'no',
  multiChoice: 'no',
  reference: 'no',
  user: 'no',
  email: 'fixed',
  phone: 'fixed',
  url: 'proposed',
  multiReference: 'no',
  attachment: 'proposed',
  orgUnit: 'no',
  legalEntity: 'no',
};

describe('proposedFields by the type of a field', () => {
  it('has an answer for every field type there is, and for no other', () => {
    expect(Object.keys(ANSWER).sort()).toEqual(Object.keys(FIELD_TYPES).sort());
  });

  it.each(Object.keys(FIELD_TYPES) as FieldTypeKey[])('%s: without a tag and with it', (type) => {
    const field: FieldDef = { id: id(2), key: 'f', type };
    const fixed = ANSWER[type] === 'fixed';
    expect(proposedFields(typeOf([field]))).toEqual(
      ANSWER[type] === 'no' ? [] : [{ id: id(2), why: 'type', fixed }],
    );
    expect(proposedFields(typeOf([{ ...field, tags: ['financial'] }]))).toEqual(
      ANSWER[type] === 'no' ? [] : [{ id: id(2), why: 'type', fixed }],
    );
    expect(proposedFields(typeOf([{ ...field, tags: ['financial', 'personal'] }]))).toEqual([
      { id: id(2), why: 'tag', fixed },
    ]);
  });
});

describe('proposedFields of computed and numbered fields', () => {
  const schemaOf = (tags?: string[]): SchemaView => ({
    types: [
      typeOf([
        { id: id(2), key: 'first', type: 'text', ...(tags === undefined ? {} : { tags }) },
        { id: id(3), key: 'greeting', type: 'text', computed: { formula: 'UPPER(first)' } },
        { id: id(4), key: 'twice', type: 'text', computed: { formula: 'UPPER(greeting)' } },
        { id: id(5), key: 'fixed_word', type: 'text', computed: { formula: '"hello"' } },
        { id: id(6), key: 'number', type: 'text', autoNumber: { prefix: 'P-', digits: 4 } },
      ]),
    ],
  });
  const proposed = (schema: SchemaView) =>
    proposedFields(withComputedTags(schema).types[0] as RecordTypeDef);

  it('a computed field is proposed by the tag of what it reads, through others too', () => {
    expect(proposed(schemaOf(['personal']))).toEqual([
      { id: id(2), why: 'tag', fixed: false },
      { id: id(3), why: 'tag', fixed: false },
      { id: id(4), why: 'tag', fixed: false },
    ]);
  });

  it('without the tag neither a computed nor a numbered field is proposed', () => {
    expect(proposed(schemaOf())).toEqual([{ id: id(2), why: 'type', fixed: false }]);
  });

  it('a numbered field is proposed when somebody gave it the tag', () => {
    const field: FieldDef = {
      id: id(6),
      key: 'number',
      type: 'text',
      autoNumber: {},
      tags: ['personal'],
    };
    expect(proposedFields(typeOf([field]))).toEqual([{ id: id(6), why: 'tag', fixed: false }]);
  });
});

// ---------- the CRM template ----------

interface TemplateObject {
  id: string;
  kind: string;
  key: string;
  body: FieldDef & { typeId: string; order: number; storage: 'json' | 'table' };
}
const OBJECTS = fileURLToPath(new URL('../../../templates/crm/objects/', import.meta.url));
const objects = readdirSync(OBJECTS)
  .filter((file) => file.endsWith('.json'))
  .flatMap(
    (file) =>
      (JSON.parse(readFileSync(`${OBJECTS}${file}`, 'utf8')) as { objects: TemplateObject[] })
        .objects,
  );
/** The record types of the template as the configuration hands them to the store. */
const crm = withComputedTags({
  types: objects
    .filter((o) => o.kind === 'record_type')
    .map((type) => ({
      id: type.id,
      key: type.key,
      storage: type.body.storage,
      fields: objects
        .filter((o) => o.kind === 'field' && o.body.typeId === type.id)
        .sort((a, b) => a.body.order - b.body.order)
        .map(({ id: fieldId, key, body }) => ({ ...body, id: fieldId, key })),
    })),
});

/**
 * By type: the keys proposed, `!` behind those the admin cannot take away. A field added to the
 * template belongs here when the rule proposes it: read it once as what an erasure would empty.
 */
const CRM: Record<string, string[]> = {
  company: [
    'name',
    'website',
    'phone!',
    'email!',
    'address',
    'vat_number',
    'registration_number',
    'country',
    'billing_address',
    'billing_email!',
    'peppol_id',
  ],
  contact: ['first_name', 'last_name', 'email!', 'phone!', 'job_title'],
  deal: ['name', 'description'],
  inbox_conversation: [
    'subject',
    'customer_name',
    'customer_email!',
    'customer_phone!',
    'last_message_preview',
  ],
  inbox_message: [
    'body',
    'attachments',
    'preview',
    'email_subject',
    'template_name',
    'template_language',
    'template_params',
  ],
  interaction: ['subject', 'body'],
  invoice: [
    'currency',
    'buyer_reference',
    'order_reference',
    'note',
    'buyer_name',
    'buyer_vat_number',
    'buyer_registration_number',
    'buyer_country',
    'buyer_peppol_id',
    'buyer_address',
    'buyer_email!',
    'seller_name',
    'seller_vat_number',
    'seller_registration_number',
    'seller_country',
    'seller_peppol_id',
    'payment_account',
    'payment_reference',
    'seller_address',
  ],
  invoice_line: ['description', 'tax_code', 'tax_category', 'posted_tax_code'],
  invoice_tax: ['tax_code', 'category', 'exemption_code', 'exemption_text'],
  lead: [
    'name',
    'email!',
    'phone!',
    'last_message_preview',
    'address',
    'service',
    'reasons',
    'missing',
  ],
  note: ['body'],
  product: ['name', 'code', 'description', 'tax_code'],
  quote: ['notes'],
  quote_line: ['product', 'description'],
  schedule_booking: [
    'title',
    'customer_name',
    'customer_email!',
    'customer_phone!',
    'location',
    'notes',
  ],
  task: ['title'],
};

describe('proposedFields of the CRM template', () => {
  it('proposes these fields, all by their type', () => {
    const found = Object.fromEntries(
      crm.types.map((type) => [
        type.key,
        proposedFields(type).map(({ id: fieldId, why, fixed }) => {
          const key = type.fields.find((f) => f.id === fieldId)?.key;
          return `${key}${why === 'tag' ? ' (tag)' : ''}${fixed ? '!' : ''}`;
        }),
      ]),
    );
    expect(found).toEqual(CRM);
  });

  it('no field of the template has the tag `personal`: it would leave every offline device', () => {
    const tagged = crm.types.flatMap((t) => t.fields.filter((f) => f.tags?.includes('personal')));
    expect(tagged).toEqual([]);
  });
});
