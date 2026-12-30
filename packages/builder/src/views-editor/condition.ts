// What the shared condition editor is told for the filter of a view (QU05.54): the fields a view
// may be filtered by, what a line may compare them with, and what the words call both. Pure.
import { text } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { FIELD_TYPES, type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';
import type { ConditionField, ConditionNames, ConditionVariable } from '../condition/types.ts';
import type { PickerField, PickerRecordType } from '../forms/context.tsx';

type Translate = (key: string, values?: Record<string, unknown>) => string;

/** The system fields a filter offers; `version` is none a person means. */
const SYSTEM = ['id', 'ownerId', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy'] as const;

const optionsOf = (field: PickerField, lang: string): Record<string, string> =>
  Object.fromEntries(
    (field.options ?? []).map((o) => [o.id, (o.label && text(o.label, lang)) || o.id]),
  );

function systemFields(type: PickerRecordType, t: Translate): ConditionField[] {
  return SYSTEM.map((id) => ({
    id,
    type: SYSTEM_FIELDS[id].type,
    name: t(`records:list.system.${id}`),
    ...(id === 'id' ? { targetTypeId: type.id } : {}),
  }));
}

/**
 * The fields a line may name: the type's own, then the system fields. Left out: a field calculated
 * when shown, which no filter can read, and one of a type this build has no operators for (a
 * stored line on it keeps the filter as it is).
 */
export function viewFilterFields(
  type: PickerRecordType,
  t: Translate,
  lang: string,
): ConditionField[] {
  const own = type.fields
    .filter((f) => f.mode !== 'read' && Object.hasOwn(FIELD_TYPES, f.type))
    .map((f) => ({
      id: f.id,
      type: f.type,
      name: text(f.name, lang),
      ...(f.options ? { options: f.options } : {}),
    }));
  return [...own, ...systemFields(type, t)];
}

/** The page parameters a condition names, at any depth. */
export function pageParamsIn(node: unknown, found: string[] = [], depth = 0): string[] {
  if (typeof node !== 'object' || node === null || depth > 64) return found;
  const name = (node as { var?: unknown }).var;
  if (typeof name === 'string' && name.startsWith('page.')) found.push(name.slice(5));
  for (const member of Object.values(node)) pageParamsIn(member, found, depth + 1);
  return found;
}

const isUser = (type: FieldTypeKey) => type === 'user';

/**
 * What a line may compare with. A view gives no right, so nothing here counts as "may be empty":
 * "is not" stays offered. `pageParams` are those of the draft's pages; those the stored filter
 * names are added.
 */
export function viewFilterVariables(
  pageParams: readonly string[],
  stored: Expr | undefined,
  t: Translate,
): ConditionVariable[] {
  const variable = (
    name: string,
    label: string,
    fits: (type: FieldTypeKey) => boolean,
  ): ConditionVariable => ({
    name,
    kind: 'value',
    label,
    mayBeEmpty: false,
    fits: (field) => fits(field.type),
  });
  const params = [...new Set([...pageParams, ...pageParamsIn(stored)])].sort();
  return [
    variable('user.id', t('builder:forms.valueKind.user'), isUser),
    variable('today', t('builder:forms.valueKind.today'), (type) => type === 'date'),
    variable('now', t('builder:forms.valueKind.now'), (type) => type === 'dateTime'),
    ...params.map((name) =>
      variable(`page.${name}`, t('builder:forms.valueKind.pageNamed', { name }), (type) =>
        Boolean(FIELD_TYPES[type]?.ops.includes('eq')),
      ),
    ),
  ];
}

/** What the words call every field of the type (a `read` one too) and every variable. */
export function viewFilterNames(
  type: PickerRecordType,
  variables: readonly ConditionVariable[],
  t: Translate,
  lang: string,
): ConditionNames {
  const own = type.fields.map((f) => [
    f.id,
    { name: text(f.name, lang), type: f.type, options: optionsOf(f, lang) },
  ]);
  const system = systemFields(type, t).map(({ id, name, type: kind, targetTypeId }) => [
    id,
    { name: name as string, type: kind, ...(targetTypeId ? { targetTypeId } : {}) },
  ]);
  return {
    fields: Object.fromEntries([...own, ...system]),
    variables: Object.fromEntries(variables.map((v) => [v.name, v.label])),
  };
}
