// The refusal of a field whose id holds old values of another type (review G of chain F, G9), shared
// by `builder.publish`, `builder.rollback` (`publishCheck`) and the template upgrades of
// `@erp/server-admin`.
import { type ConfigIssue, type EffectiveConfig, toSchemaView } from '@erp/config';
import { lastFieldTypesIn } from '@erp/config/server';
import { fieldsWithValues } from '@erp/records';

/**
 * The fields the write makes live with another type than their id had last on their record type,
 * while records of it, deleted ones too (they can be restored), still hold what was written under
 * that type: every sort, filter and save of such a record would fail. The last type is the published
 * one of a field that is live now on that record type, else the one of the newest version that held
 * it there; a field the id was on another record type in between left no value here. `changeIssues` (configuration.md §4.4) does not see them:
 * it compares neighbouring versions only, so not a field that was removed in between, and a rollback
 * does not run it at all. Removing a field keeps its values, so the same field can come back with
 * them; with no value left the id may take any type. The records are read only for a field whose
 * type differs.
 */
export async function reusedFieldIssues(
  tx: Parameters<typeof lastFieldTypesIn>[0],
  was: EffectiveConfig,
  now: EffectiveConfig,
): Promise<ConfigIssue[]> {
  const fields = now.objects.flatMap((o) => (o.kind === 'field' ? [o] : []));
  const typeOf = new Map(fields.map((f) => [f.id, f.body.typeId]));
  const last = new Map<string, string>(
    was.objects.flatMap((o) =>
      o.kind === 'field' && o.body.typeId === typeOf.get(o.id)
        ? [[o.id, o.body.type] as const]
        : [],
    ),
  );
  const added = new Map([...typeOf].filter(([id]) => !last.has(id)));
  if (added.size > 0) {
    for (const [id, type] of await lastFieldTypesIn(tx, added)) last.set(id, type);
  }
  const changed = fields.filter((f) => last.has(f.id) && last.get(f.id) !== f.body.type);
  if (changed.length === 0) return [];
  const issues: ConfigIssue[] = [];
  for (const type of toSchemaView(now).types) {
    const ids = changed.filter((f) => f.body.typeId === type.id).map((f) => f.id);
    for (const id of await fieldsWithValues(tx, type, ids)) {
      issues.push({
        path: `objects.${id}`,
        code: 'type_changed',
        message: `Records, deleted ones included, still hold values of the field with this id, whose type was ${last.get(id)}. Use a new field, or this one with that type.`,
      });
    }
  }
  return issues;
}
