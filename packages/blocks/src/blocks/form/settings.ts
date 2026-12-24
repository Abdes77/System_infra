// The settings of the form block, and the parts the detail block shares: fields grouped in
// sections and the operand that names the record. Each property carries the label of the
// generated settings form (`title`, `x-label`, `x-widget`), as in the list block.
import { z } from 'zod';

/** `title` and `x-label` of one setting: the catalog key is `records:<block>.settings.<key>`. */
export const labelOf =
  (block: string) =>
  (key: string, title: string, extra: Record<string, unknown> = {}) => ({
    title,
    'x-label': `records:${block}.settings.${key}`,
    ...extra,
  });

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A custom field id or a system field name (records.md §2.5). */
export const fieldRef = z.string().min(1).max(64);

const literal = z.union([z.string(), z.number(), z.boolean(), z.null()]);
/**
 * A value or a variable of the page: a block has no event payload, so `field` is not offered.
 * Each branch carries its label, so the generated settings form can offer both.
 */
export function recordOperandSchema(label: ReturnType<typeof labelOf>) {
  return z.union([
    z.strictObject({ value: literal.meta(label('recordValue', 'Record id')) }),
    z.strictObject({ var: z.string().min(1).max(100).meta(label('recordVar', 'Page variable')) }),
  ]);
}
export type RecordOperand = z.infer<ReturnType<typeof recordOperandSchema>>;

const languageMap = z.record(z.string().min(1).max(35), z.string().max(200));

/** The sections of a form or a detail view: a title (language map) and the fields in them. */
export function sectionsSchema(label: ReturnType<typeof labelOf>) {
  return z
    .array(
      z.object({
        title: languageMap.optional().meta(label('sectionTitle', 'Section title')),
        fields: z
          .array(fieldRef.meta(label('field', 'Field', { 'x-widget': 'field' })))
          .min(1)
          .max(60)
          .meta(label('fields', 'Fields')),
      }),
    )
    .min(1)
    .max(20)
    .refine((sections) => {
      const all = sections.flatMap((s) => s.fields);
      return new Set(all).size === all.length;
    }, 'a field is shown in two places')
    .meta(label('sections', 'Sections'));
}

export type Section = { title?: Record<string, string> | undefined; fields: string[] };

const label = labelOf('form');

export const FORM_MODES = ['create', 'edit'] as const;

/**
 * The value a form starts a new record with, as an operand: a literal, a variable of the page
 * (`page.<name>`, `vars.<name>`, `user.id`, `today`, `now`) or a member of the payload that opened
 * the page. Each branch is an object with one property, so the generated settings form offers
 * the three kinds.
 */
const defaultFrom = z
  .union([
    z.strictObject({
      value: z.union([z.string(), z.number(), z.boolean()]).meta(label('defaultValue', 'Value')),
    }),
    z.strictObject({
      var: z.string().min(1).max(100).meta(label('defaultVar', 'Page variable')),
    }),
    z.strictObject({
      field: z.string().min(1).max(100).meta(label('defaultPayload', 'Member of the payload')),
    }),
  ])
  .meta(label('defaultFrom', 'Value from', { 'x-widget': 'operand' }));

/** One default: a list, not a record by field id, so the settings form can edit it. */
const defaultEntry = z.object({
  field: z
    .string()
    .regex(UUID)
    .meta(label('defaultField', 'Field', { 'x-widget': 'field' })),
  from: defaultFrom,
});
export type FormDefault = z.infer<typeof defaultEntry>;

/** How many records a create form may copy values from: one `useRecord` slot each (copy.ts). */
export const COPY_SOURCES = 3;

/** One copied value: the field of the source record and the field of the new record. */
const copyField = z.object({
  from: z
    .string()
    .regex(UUID)
    .meta(label('copyFromField', 'Field of that record', { 'x-widget': 'field' })),
  // No `field` widget: inside a source the settings form knows the source's type only, so a
  // picker would offer the wrong fields.
  to: z.string().regex(UUID).meta(label('copyToField', 'Id of the field to fill')),
});

const copySource = z.object({
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('copyTypeId', 'Record type to copy from', { 'x-widget': 'recordType' })),
  recordId: recordOperandSchema(label).meta(
    label('copyRecordId', 'Record to copy from', { 'x-widget': 'operand' }),
  ),
  fields: z
    .array(copyField)
    .min(1)
    .max(30)
    .refine((list) => new Set(list.map((f) => f.to)).size === list.length, {
      message: 'a field is filled twice',
    })
    .meta(label('copyFields', 'Copied fields')),
});
export type CopySource = z.infer<typeof copySource>;

export const formSettings = z
  .object({
    typeId: z
      .string()
      .regex(UUID)
      .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
    mode: z.enum(FORM_MODES).default('edit').meta(label('mode', 'Mode')),
    recordId: recordOperandSchema(label)
      .optional()
      .meta(label('recordId', 'Record id', { 'x-widget': 'operand' })),
    sections: sectionsSchema(label),
    defaults: z
      .array(defaultEntry)
      .max(60)
      .refine((list) => new Set(list.map((d) => d.field)).size === list.length, {
        message: 'a field has two defaults',
      })
      .optional()
      .meta(label('defaults', 'Starting values')),
    copyFrom: z
      .array(copySource)
      .max(COPY_SOURCES)
      .optional()
      .meta(label('copyFrom', 'Values from other records')),
  })
  .refine((s) => s.mode === 'create' || s.recordId !== undefined, {
    message: 'a form in edit mode names the record id',
    path: ['recordId'],
  });

export type FormSettings = z.infer<typeof formSettings>;
