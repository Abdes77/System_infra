// The only place that turns a field into SQL (docs/contracts/records.md §5). Built by S016.
import type { FieldRef, FieldSql, RecordTypeDef } from '../contract.ts';
import { notBuilt } from '../pending.ts';

export function fieldSql(_type: RecordTypeDef, _ref: FieldRef): FieldSql {
  throw notBuilt('fieldSql', 'S016');
}
