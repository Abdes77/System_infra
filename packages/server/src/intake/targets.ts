// What a person may import into (docs/design/part-40-core.md 5.2, C18; autobuild/SPEC.md Q40.107):
// the workspace as `@erp/intake` takes it, from the rights of the person who asks. The rights are read
// with the helpers of the CSV import, so both take the same types and fields. Whatever is not in the
// answer is, for a plan, as unknown as a key that stands nowhere.
import type { ResolvedConfig } from '@erp/config';
import type { TargetField, TargetType } from '@erp/intake';
import type { AccessPolicy, FieldDef, FieldTypeKey, SchemaView } from '@erp/records';
import { isSystemField, typedTableOf } from '@erp/records/model';
import {
  isComputed,
  lockedFields,
  mayImport,
  policyOf,
  visibleFields,
} from '../procedures/csv-import.ts';

/** A member's access, as `accessFor` and the context of a request give it. */
export interface TargetAccess {
  schema: SchemaView;
  policy: AccessPolicy;
  /** What the member sees; only the labels are taken from it, which `schema` does not have. */
  config: Pick<ResolvedConfig, 'recordTypes'>;
}

/** Each type of field as a plan knows it; null: a plan cannot name such a field, so it is left out. */
const PLAN_TYPES: Readonly<Record<FieldTypeKey, TargetField['type'] | null>> = {
  text: 'text',
  longText: 'longText',
  number: 'number',
  money: 'money',
  date: 'date',
  dateTime: 'dateTime',
  boolean: 'boolean',
  choice: 'choice',
  multiChoice: 'multiChoice',
  reference: 'reference',
  user: 'user',
  email: 'email',
  phone: 'phone',
  url: 'url',
  multiReference: 'multiReference',
  attachment: 'attachment',
  orgUnit: 'orgUnit',
  legalEntity: null,
};

type Texts = Readonly<Record<string, string>> | undefined;
/** The texts of every language, each once. */
const labelsOf = (...texts: Texts[]): string[] => [
  ...new Set(texts.flatMap((text) => Object.values(text ?? {}))),
];

const isNumbered = ({ autoNumber }: FieldDef): boolean =>
  autoNumber !== undefined && autoNumber !== null;

/**
 * The record types the person may create or update, each with the fields they may see. `writable` is
 * false for a computed, a numbered and a read-only field, and for one the system alone writes.
 *
 * - A type whose rows only the system makes (the tax rows of an invoice) is none.
 * - A type the person may update but neither read nor create is none: the store answers every update of
 *   it as one of an unknown record (permissions.md 4.3), so a plan for it could not write a single row.
 * - Of a type the person may not read only the fields they may write are given: for such a type the
 *   policy calls a field its roles hide read-only (permissions.md 2.3, 2.4), so the two look alike.
 * - `referenceTo` is given only for a type that is a target itself and that the person may read.
 */
export function targetsFor({ schema, policy, config }: TargetAccess): TargetType[] {
  const reads = ({ id }: { id: string }) => policyOf(policy, id)?.read.allow === true;
  const types = schema.types.filter(
    (type) =>
      typedTableOf(type)?.rows !== 'system' &&
      mayImport(policyOf(policy, type.id), reads(type) ? 'upsert' : 'create'),
  );
  const referable = new Map(types.filter(reads).map(({ id, key }) => [id, key]));
  const shownTypes = new Map(config.recordTypes.map((type) => [type.id, type]));

  return types.map((type): TargetType => {
    const rule = policyOf(policy, type.id);
    const locked = lockedFields(rule);
    const shown = shownTypes.get(type.id);
    const shownFields = new Map(shown?.fields.map((field) => [field.id, field]));
    const seen = visibleFields(type, rule).filter(({ id }) => reads(type) || !locked.has(id));
    return {
      key: type.key,
      labels: labelsOf(shown?.name, shown?.pluralName),
      fields: seen.flatMap((field): TargetField[] => {
        const planType = PLAN_TYPES[field.type];
        if (planType === null) return [];
        const { name, options } = shownFields.get(field.id) ?? {};
        const optionLabels = new Map(options?.map(({ id, label }) => [id, label]));
        const referenceTo =
          field.targetTypeId === undefined ? undefined : referable.get(field.targetTypeId);
        return [
          {
            key: field.key,
            labels: labelsOf(name),
            type: planType,
            required: field.required === true,
            writable:
              !locked.has(field.id) &&
              !isComputed(field) &&
              !isNumbered(field) &&
              !isSystemField(type, field),
            indexed: field.indexed === true,
            ...(field.options !== undefined && {
              options: field.options.map(({ id }) => ({
                id,
                labels: labelsOf(optionLabels.get(id)),
              })),
            }),
            ...(referenceTo !== undefined && { referenceTo }),
            // TIMPP: `concepts` of the field, from the bindings of the template.
          },
        ];
      }),
    };
  });
}
