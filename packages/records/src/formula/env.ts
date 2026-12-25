// The `TypeEnv` of a record type: the names a formula may use (docs/design/part-07.md 2.19, 4.4;
// docs/FORMULAS.md "Names", "Collisions", "Unusable fields"). Browser-safe. Every lookup by a
// name from a formula goes through a `Map` or `Object.hasOwn`, never `obj[name]`.
import type { FieldInfo, FType, TypeEnv } from '@erp/formula';
import {
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeInfo,
  type RecordTypeDef,
  type SchemaView,
  SYSTEM_FIELDS,
  type SystemFieldName,
} from '../contract.ts';

/** A variable of the formula: a value of a type, or a record of a type (`{ record: typeId }`). */
export type FormulaVar = FType | { record: string };

export interface FormulaEnvOptions {
  /** Variables of the own formula only; related types (paths, rollups) have none. */
  vars?: Record<string, FormulaVar>;
  /** True for a field the reader may not see: it does not exist for the formula. */
  hidden?: (typeId: string, fieldId: string) => boolean;
  /** The labels of an option in every language, the `en` label first. Without it options carry
   * no labels (the `SchemaView` holds option ids only). */
  optionLabels?: (typeId: string, fieldId: string, optionId: string) => string[];
}

/** The system names of a formula and the `SYSTEM_FIELDS` name each gives as its field id. */
export const FORMULA_SYSTEM_NAMES: ReadonlyMap<string, SystemFieldName> = new Map<
  string,
  SystemFieldName
>([
  ['id', 'id'],
  ['owner', 'ownerId'],
  ['created_at', 'createdAt'],
  ['created_by', 'createdBy'],
  ['updated_at', 'updatedAt'],
  ['updated_by', 'updatedBy'],
]);

/** The condition operators of a stored field type (records.md §2.1) plus `empty`; undefined for
 * a type that is not in the table (a later field type, an unknown one). */
function filterOpsOf(type: string): readonly string[] | undefined {
  if (!Object.hasOwn(FIELD_TYPES, type)) return undefined;
  const info = (FIELD_TYPES as Readonly<Record<string, FieldTypeInfo>>)[type] as FieldTypeInfo;
  return [...info.ops, 'empty'];
}

/** The formula type of a field, or undefined for a field the language cannot use. Mapped by the
 * type's string, so a field type added later is unusable until it is named here. */
function formulaTypeOf(field: FieldDef): FType | undefined {
  switch (field.type as string) {
    case 'text':
    case 'longText':
    case 'email':
    case 'phone':
    case 'url':
      return 'text';
    case 'number':
      return 'number';
    case 'money':
      return 'money';
    case 'boolean':
      return 'boolean';
    case 'date':
      return 'date';
    case 'dateTime':
      return 'dateTime';
    case 'choice':
      return { choice: field.id };
    case 'multiChoice':
      return { list: { choice: field.id } };
    case 'reference':
      return field.targetTypeId === undefined ? undefined : { record: field.targetTypeId };
    case 'user':
    case 'orgUnit':
    case 'legalEntity':
      return 'user';
    case 'multiReference':
      return field.targetTypeId === undefined
        ? undefined
        : { list: { record: field.targetTypeId } };
    case 'attachment':
      return undefined;
    default:
      return undefined;
  }
}

type Reverse = { typeId: string; fieldId: string };

/** Builds the envs of one `formulaEnv` call; envs of related types are shared, so paths that
 * lead back (`task.deal`) reach the same env. */
class EnvBuilder {
  private readonly types = new Map<string, RecordTypeDef>();
  private readonly related = new Map<string, TypeEnv>();

  constructor(
    schema: SchemaView,
    private readonly opts: FormulaEnvOptions,
  ) {
    for (const t of schema.types) if (!this.types.has(t.id)) this.types.set(t.id, t);
  }

  typeOf(typeId: string): RecordTypeDef {
    const type = this.types.get(typeId);
    if (type === undefined) throw new Error(`formulaEnv: no record type ${typeId}`);
    return type;
  }

  private isHidden(typeId: string, fieldId: string): boolean {
    return this.opts.hidden?.(typeId, fieldId) === true;
  }

  /** The env of a related type: the same names, no variables. */
  relatedEnv(typeId: string): TypeEnv | undefined {
    const cached = this.related.get(typeId);
    if (cached !== undefined) return cached;
    if (!this.types.has(typeId)) return undefined;
    const env = this.envOf(typeId, new Map());
    this.related.set(typeId, env);
    return env;
  }

  envOf(typeId: string, vars: ReadonlyMap<string, FormulaVar>): TypeEnv {
    const type = this.typeOf(typeId);
    const byKey = new Map<string, FieldDef>();
    for (const f of type.fields) if (!byKey.has(f.key)) byKey.set(f.key, f);
    let reverses: Map<string, Reverse> | undefined;

    const field = (name: string): FieldInfo | undefined => {
      const def = byKey.get(name);
      // A hidden field does not exist, so the next name in the collision order (a system name)
      // answers, as a variable does for any other hidden key.
      if (def !== undefined && !this.isHidden(typeId, def.id)) return this.fieldInfo(type, def);
      const system = FORMULA_SYSTEM_NAMES.get(name);
      if (system === undefined || this.isHidden(typeId, system)) return undefined;
      return this.systemInfo(typeId, system);
    };
    const variable = (name: string): FType | { record: TypeEnv } | undefined => {
      if (field(name) !== undefined) return undefined;
      const v = vars.get(name);
      if (v === undefined) return undefined;
      if (typeof v === 'object' && 'record' in v) {
        const env = this.relatedEnv(v.record);
        return env === undefined ? undefined : { record: env };
      }
      return v;
    };
    const reverse = (
      name: string,
    ): { typeId: string; fieldId: string; env: TypeEnv } | undefined => {
      if (field(name) !== undefined || variable(name) !== undefined) return undefined;
      reverses ??= this.reversesOf(typeId);
      const r = reverses.get(name);
      if (r === undefined) return undefined;
      const env = this.relatedEnv(r.typeId);
      return env === undefined ? undefined : { typeId: r.typeId, fieldId: r.fieldId, env };
    };
    return { field, variable, reverse };
  }

  private fieldInfo(type: RecordTypeDef, def: FieldDef): FieldInfo {
    const ftype = formulaTypeOf(def);
    // An unusable field is still a name (`not_allowed_here`, not `unknown_name`); its type is
    // never read.
    if (ftype === undefined) return { id: def.id, type: 'text', unusable: true };
    const info: FieldInfo = { id: def.id, type: ftype };
    if (def.type === 'reference' && def.targetTypeId !== undefined) {
      const target = this.relatedEnv(def.targetTypeId);
      if (target !== undefined) info.target = target;
    }
    if ((def.type === 'choice' || def.type === 'multiChoice') && def.options !== undefined) {
      const labels = this.opts.optionLabels;
      info.options = def.options.map((o) => ({
        id: o.id,
        labels: labels === undefined ? [] : [...labels(type.id, def.id, o.id)],
      }));
    }
    const ops = filterOpsOf(def.type);
    if (ops !== undefined) info.filterOps = ops;
    return info;
  }

  private systemInfo(typeId: string, name: SystemFieldName): FieldInfo {
    const behaves = SYSTEM_FIELDS[name].type;
    const type: FType =
      name === 'id' ? { record: typeId } : behaves === 'user' ? 'user' : 'dateTime';
    const info: FieldInfo = { id: name, type };
    const ops = filterOpsOf(behaves);
    if (ops !== undefined) info.filterOps = ops;
    return info;
  }

  /** The reverse names of `typeId`: per type with references to it, its key for one reference,
   * `<type key>_by_<field key>` for each of several. Names are counted over every reference, so
   * a hidden one does not rename the others; a hidden reference is no name. The first of two
   * equal names wins. */
  private reversesOf(typeId: string): Map<string, Reverse> {
    const out = new Map<string, Reverse>();
    for (const t of this.types.values()) {
      const refs = t.fields.filter((f) => f.type === 'reference' && f.targetTypeId === typeId);
      for (const f of refs) {
        if (this.isHidden(t.id, f.id)) continue;
        const name = refs.length === 1 ? t.key : `${t.key}_by_${f.key}`;
        if (!out.has(name)) out.set(name, { typeId: t.id, fieldId: f.id });
      }
    }
    return out;
  }
}

/**
 * The names a formula on record type `typeId` may use: fields by key, the system names, the
 * variables of `opts.vars`, and the reverse relations; one-segment names collide in the order
 * field key, system name, variable, reverse type key. Throws for a type, or a record variable's
 * type, that is not in the schema.
 */
export function formulaEnv(
  schema: SchemaView,
  typeId: string,
  opts: FormulaEnvOptions = {},
): TypeEnv {
  const builder = new EnvBuilder(schema, opts);
  const vars = new Map<string, FormulaVar>();
  if (opts.vars !== undefined) {
    for (const [name, v] of Object.entries(opts.vars)) {
      if (typeof v === 'object' && 'record' in v) builder.typeOf(v.record);
      vars.set(name, v);
    }
  }
  return builder.envOf(typeId, vars);
}
