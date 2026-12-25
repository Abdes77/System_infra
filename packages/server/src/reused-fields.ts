// The refusal of a field that comes back under a removed field's id with another type (review G of
// chain F, G9), shared by `builder.publish`, `builder.rollback` (`publishCheck`) and the template
// upgrades of `@erp/server-admin`.
import { type ConfigIssue, type EffectiveConfig, toSchemaView } from '@erp/config';
import { lastFieldTypesIn } from '@erp/config/server';
import { fieldsWithValues } from '@erp/records';

/**
 * The fields the write makes live under the id of a field that was removed, with another type, while
 * records still hold what was written under the old one. `changeIssues` (configuration.md §4.4)
 * compares neighbouring versions only, so it does not see them; every sort, filter and save of such a
 * record would fail. Removing a field keeps its values, so the same field can come back with them;
 * with no value left the id may take any type. The records are read only for a field added with a
 * type its id did not have last.
 */
export async function reusedFieldIssues(
  tx: Parameters<typeof lastFieldTypesIn>[0],
  was: EffectiveConfig,
  now: EffectiveConfig,
): Promise<ConfigIssue[]> {
  const known = new Set(was.objects.map((o) => o.id));
  const added = now.objects.flatMap((o) => (o.kind === 'field' && !known.has(o.id) ? [o] : []));
  if (added.length === 0) return [];
  const last = await lastFieldTypesIn(
    tx,
    added.map((f) => f.id),
  );
  const changed = added.filter((f) => last.has(f.id) && last.get(f.id) !== f.body.type);
  if (changed.length === 0) return [];
  const issues: ConfigIssue[] = [];
  for (const type of toSchemaView(now).types) {
    const ids = changed.filter((f) => f.body.typeId === type.id).map((f) => f.id);
    for (const id of await fieldsWithValues(tx, type, ids)) {
      issues.push({
        path: `objects.${id}`,
        code: 'type_changed',
        message: `Records still hold the values of the removed field with this id, whose type was ${last.get(id)}. Add the field as a new one, or bring it back with its old type.`,
      });
    }
  }
  return issues;
}
