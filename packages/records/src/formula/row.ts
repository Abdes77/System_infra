// The `EvalContext` of one record (docs/design/part-07.md 4.4). Browser-safe. The own fields come
// from the row; `via` and `rollup` are the loader's (T07BS12).
import type { EvalContext, FValue } from '@erp/formula';
import { fromJsNumber } from '@erp/formula/eval';
import { type FieldDef, type RecordRow, type RecordTypeDef, SYSTEM_FIELDS } from '../contract.ts';
import { toFValue } from './values.ts';

/** Everything of a context that is not read from records. */
export type FormulaBase = Omit<EvalContext, 'field' | 'via' | 'rollup'>;

function systemValue(row: RecordRow, name: string): FValue | null {
  switch (name) {
    case 'id':
      return row.id;
    case 'ownerId':
      return row.ownerId;
    case 'createdAt':
      return row.createdAt;
    case 'createdBy':
      return row.createdBy;
    case 'updatedAt':
      return row.updatedAt;
    case 'updatedBy':
      return row.updatedBy;
    case 'version': {
      const d = fromJsNumber(row.version);
      return typeof d === 'object' && 'error' in d ? null : d;
    }
    default:
      return null;
  }
}

/** The context of `row` of `type`: `field(id)` answers a system field name (records.md §2.5) or
 * a field id of the type; anything else is empty. */
export function rowContext(type: RecordTypeDef, row: RecordRow, base: FormulaBase): EvalContext {
  const fields = new Map<string, FieldDef>();
  for (const f of type.fields) fields.set(f.id, f);
  return {
    ...base,
    field(id: string): FValue | null {
      if (Object.hasOwn(SYSTEM_FIELDS, id)) return systemValue(row, id);
      const def = fields.get(id);
      if (def === undefined || !Object.hasOwn(row.values, id)) return null;
      return toFValue(def, row.values[id]);
    },
  };
}
