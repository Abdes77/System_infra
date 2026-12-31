// The names a formula on a record type may use, as the formula editor offers them: the names
// `formulaEnv` of `@erp/records/formula` resolves (docs/FORMULAS.md "Names"), with their labels.
import { type LocalizedText, text } from '@erp/i18n';
import { FIELD_TYPES, type SystemFieldName } from '@erp/records/model';
import type { TypeView } from '../schema-editor/model.ts';
import type { FormulaName } from './LazyFormulaEditor.tsx';

type Field = TypeView['fields'][number];

/** A system name of a formula and the system field it stands for. */
export const SYSTEM_NAMES: readonly (readonly [string, SystemFieldName])[] = [
  ['id', 'id'],
  ['owner', 'ownerId'],
  ['created_at', 'createdAt'],
  ['created_by', 'createdBy'],
  ['updated_at', 'updatedAt'],
  ['updated_by', 'updatedBy'],
];

export interface FormulaNamesOptions {
  /**
   * Whether the formula may read other records: true for a computed field and a rule, false for a
   * default and a show-when condition. Without it a reference is a value, not a way to its record.
   */
  cross: boolean;
  /** The language of the labels. */
  lang: string;
  /** The label of a system field, from the catalog; without it the name itself. */
  systemLabel?(field: SystemFieldName): string;
}

/** Whether the language has a type for the field; one this build does not know has none. */
const usable = ({ body }: Field): boolean =>
  Object.hasOwn(FIELD_TYPES, body.type) &&
  body.type !== 'attachment' &&
  ((body.type !== 'reference' && body.type !== 'multiReference') ||
    body.targetTypeId !== undefined);

/**
 * The names a formula on record type `typeId` may use: its fields by key, the system names, and with
 * `cross` its relations and the records that point to it. Where two names are the same the field
 * wins over the system name, and both over a reverse name. An unknown type has none. `types` are
 * those the person may be offered (`useShownTypes`): the draft itself holds hidden fields too.
 */
export function formulaNames(
  types: readonly TypeView[],
  typeId: string,
  options: FormulaNamesOptions,
): FormulaName[] {
  const label = (map: LocalizedText, key: string) => text(map, options.lang) || key;

  const fieldName = ({ key, body }: Field): FormulaName => {
    const name = { name: key, label: label(body.name, key) };
    const target =
      options.cross && body.type === 'reference'
        ? types.find((t) => t.id === body.targetTypeId)
        : undefined;
    if (target) return { ...name, kind: 'relation', children: () => ownNames(target) };
    const choices = body.type === 'choice' || body.type === 'multiChoice' ? body.options : [];
    if (!choices?.length) return { ...name, kind: 'field' };
    return {
      ...name,
      kind: 'field',
      options: choices.map((o) => ({ id: o.id, label: label(o.label, o.id) })),
    };
  };

  function ownNames(type: TypeView): FormulaName[] {
    const keys = new Set(type.fields.map((f) => f.key));
    return [
      ...type.fields.filter(usable).map(fieldName),
      ...SYSTEM_NAMES.filter(([name]) => !keys.has(name)).map(
        ([name, field]): FormulaName => ({
          name,
          label: options.systemLabel?.(field) ?? name,
          kind: 'system',
        }),
      ),
    ];
  }

  function reverseNames(type: TypeView): FormulaName[] {
    // Every key counts as taken, that of a field without a formula type too.
    const taken = new Set([...type.fields.map((f) => f.key), ...SYSTEM_NAMES.map(([n]) => n)]);
    const out: FormulaName[] = [];
    for (const other of types) {
      const refs = other.fields.filter(
        (f) => f.body.type === 'reference' && f.body.targetTypeId === type.id,
      );
      for (const ref of refs) {
        const single = refs.length === 1;
        const name = single ? other.key : `${other.key}_by_${ref.key}`;
        if (taken.has(name)) continue;
        taken.add(name);
        const plural = label(other.body.pluralName, other.key);
        out.push({
          name,
          label: single ? plural : `${plural} (${label(ref.body.name, ref.key)})`,
          kind: 'reverse',
          children: () => ownNames(other),
        });
      }
    }
    return out;
  }

  const type = types.find((t) => t.id === typeId);
  if (!type) return [];
  return options.cross ? [...ownNames(type), ...reverseNames(type)] : ownNames(type);
}
