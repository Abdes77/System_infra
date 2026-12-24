// The field type `legalEntity` in the write path (docs/design/part-14.md 4.5; records.md §6.8,
// §6.9). A value names a legal entity of the write's tenant: the store checks it against
// `tenant.legal_entities` in the write's own transaction (`entitiesIn`: bound to the tenant by row
// security and by the explicit `tenant_id`), so an entity of another tenant is no entity here and
// is answered like a random id. Only a value that is new or differs from the stored one is
// checked: a record keeps an entity that was archived after it was set. On `create` a `required`
// field without a value gets the tenant's default entity, also a field the creator may not write
// or see: the value is the store's, never the caller's.
import { ForbiddenError, type TenantWriteTx, ValidationError, type ValidationIssue } from '@erp/db';
import type { FieldDef, RecordTypeDef, Values, ValuesPatch } from '../contract.ts';
import { defaultEntityIn, entitiesIn, type LegalEntity } from './entities.ts';

const entityFields = (type: RecordTypeDef): FieldDef[] =>
  type.fields.filter((f) => f.type === 'legalEntity');

/**
 * A `required` field the store itself can give on `create` when the creator may not write it
 * (records.md §6.8, the one exemption from permissions.md §4.2 besides numbers): a `legalEntity`
 * field without a `defaultValue`. A field with one is not exempt: its formula reads the values the
 * caller sent, so the caller could choose the entity.
 */
export const givenByDefaultEntity = (field: FieldDef): boolean =>
  field.type === 'legalEntity' && field.required === true && field.defaultValue === undefined;

/** No value for the fill: absent, `null` or a blank string (which is stored as no value). */
const isEmpty = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/**
 * The values of a `create` with every empty `required` `legalEntity` field set to the tenant's
 * default entity. Called on the values after the locked keys were dropped and the defaults
 * applied, before validation. `known` is the default entity when `authorize` already read it;
 * else it is read in this transaction, once and only when such a field is empty. Without a default
 * entity nothing is filled, and validation reports the field as `required`. Values that are no
 * plain object are passed on for validation to refuse.
 */
export async function fillDefaultEntity<T>(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  values: T,
  known?: LegalEntity,
): Promise<T> {
  if (values === null || typeof values !== 'object' || Array.isArray(values)) return values;
  const sent = values as Record<string, unknown>;
  const empty = entityFields(type).filter((f) => f.required && isEmpty(sent[f.id]));
  if (empty.length === 0) return values;
  const entity = known ?? (await defaultEntityIn(tx));
  if (entity === null) return values;
  return { ...sent, ...Object.fromEntries(empty.map((f) => [f.id, entity.id])) } as T;
}

/**
 * The issues of the validation of a `create`, without those of an optional `legalEntity` field the
 * creator may not write (`locked`): its value can only come from its default formula, which may give
 * text that is no id. Validation leaves such a value out, so the field stays empty, as after an
 * evaluation error, and no issue names a field the creator may not see.
 */
export function withoutLockedEntityIssues(
  type: RecordTypeDef,
  issues: readonly ValidationIssue[],
  locked: ReadonlySet<string>,
): ValidationIssue[] {
  const silent = new Set(
    entityFields(type)
      .filter((f) => !f.required && locked.has(f.id))
      .map((f) => f.id),
  );
  return issues.filter((issue) => !silent.has(issue.path));
}

/**
 * Checks the `legalEntity` values of a save (`values`, the validated values of a create or patch of
 * an update) against the entities of the write's tenant and returns the values to write: a value
 * that is new, or differs from `stored`, must name an entity of the tenant (`unknown_entity`) that
 * is not archived (`archived_entity`). One issue per field, `ValidationError` with every issue. A
 * value equal to the stored one and a cleared value are not checked; a type without a
 * `legalEntity` field, or a save that sets none, sends no statement.
 *
 * `locked` (a create): the fields the creator may not write. Their values are never the caller's,
 * and an issue would name a field the creator may not see. So a refused value of one, which its
 * default formula gave, is dropped: no default, no issue. A refused value of a `required` one is
 * the default entity, archived by another transaction since this one read it: the store can no
 * longer give the field, which is the `ForbiddenError` of a tenant without a default entity.
 */
export async function checkEntityValues(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  values: ValuesPatch,
  stored?: Values,
  locked?: ReadonlySet<string>,
): Promise<ValuesPatch> {
  const wanted: { field: FieldDef; entity: string }[] = [];
  for (const field of entityFields(type)) {
    const value = values[field.id];
    if (value === null || value === undefined) continue;
    if (stored !== undefined && stored[field.id] === value) continue;
    wanted.push({ field, entity: String(value) });
  }
  if (wanted.length === 0) return values;
  const found = await entitiesIn(
    tx,
    wanted.map((w) => w.entity),
  );
  const issues: ValidationIssue[] = [];
  const dropped = new Set<string>();
  for (const { field, entity } of wanted) {
    const row = found.get(entity);
    if (row !== undefined && row.archivedAt === null) continue;
    if (locked?.has(field.id)) {
      if (field.required) throw new ForbiddenError();
      dropped.add(field.id);
    } else {
      issues.push({ path: field.id, code: row ? 'archived_entity' : 'unknown_entity' });
    }
  }
  if (issues.length > 0) throw new ValidationError(issues);
  if (dropped.size === 0) return values;
  return Object.fromEntries(Object.entries(values).filter(([id]) => !dropped.has(id)));
}
