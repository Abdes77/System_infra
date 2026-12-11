// The field type `orgUnit` in the write path (docs/design/part-12.md 2.6; records.md §6.8, §6.9).
// A value names an org unit of the write's tenant: the store checks it against
// `tenant.org_units` in the write's own transaction, bound to the tenant by row security and by
// the explicit `tenant_id`, so a unit of another tenant is no unit here. Only a value that is new
// or differs from the stored one is checked: a record keeps a unit that was archived after it was
// set. The option `orgUnitDefault: 'creator'` fills an empty value on `create` with the creator's
// primary unit, used only while it is a live unit of the tenant; otherwise the field stays empty,
// since the caller never gave that value. `@erp/records` reads these tables itself: it must not
// import `@erp/permissions`, which owns them.
import { type TenantWriteTx, ValidationError, type ValidationIssue } from '@erp/db';
import type { FieldDef, RecordTypeDef, Values, ValuesPatch } from '../contract.ts';
import { UUID } from './get.ts';

const orgUnitFields = (type: RecordTypeDef): FieldDef[] =>
  type.fields.filter((f) => f.type === 'orgUnit');

/**
 * Checks the `orgUnit` values of a save (`values`, a validated patch or the values of a create)
 * against the units of the write's tenant: a value that is new, or differs from `stored`, must
 * name a unit of the tenant (`unknown_org_unit`) that is not archived (`archived_org_unit`).
 * One issue per field, `ValidationError` with every issue. A value equal to the stored one and a
 * cleared value are not checked; a type without an `orgUnit` field, or a save that sets none,
 * sends no statement.
 */
export async function checkOrgUnitValues(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  values: ValuesPatch,
  stored?: Values,
): Promise<void> {
  const wanted: { field: string; unit: string }[] = [];
  for (const field of orgUnitFields(type)) {
    if (!Object.hasOwn(values, field.id)) continue;
    const value = values[field.id];
    if (value === null || value === undefined) continue;
    if (stored !== undefined && stored[field.id] === value) continue;
    wanted.push({ field: field.id, unit: String(value) });
  }
  if (wanted.length === 0) return;
  // A value that is no UUID never reaches the cast: `validateValues` refused it already, and
  // here it is simply no unit.
  const ids = [...new Set(wanted.map((w) => w.unit).filter((u) => UUID.test(u)))];
  const rows =
    ids.length === 0
      ? []
      : await tx.query<{ id: string; archived: boolean }>(
          `select id::text as id, archived_at is not null as archived
             from tenant.org_units
            where tenant_id = $1::uuid and id = any($2::uuid[])`,
          [tx.tenantId, ids],
        );
  const found = new Map(rows.map((r) => [r.id, r.archived]));
  const issues: ValidationIssue[] = [];
  for (const { field, unit } of wanted) {
    const archived = found.get(unit);
    if (archived === undefined) issues.push({ path: field, code: 'unknown_org_unit' });
    else if (archived) issues.push({ path: field, code: 'archived_org_unit' });
  }
  if (issues.length > 0) throw new ValidationError(issues);
}

/**
 * The values of a `create` with every empty `orgUnit` field that has `orgUnitDefault: 'creator'`
 * filled with the creator's primary unit, also a field the caller may not write (the store gives
 * the value, like a number). `actorOrgUnitId` is that unit as the caller loaded it, `null` for
 * none; when it is absent and such a field is empty, it is read from `tenant.user_org_units` in
 * this transaction. The unit is used only when it is a live unit of the write's tenant; otherwise,
 * for `null` and for a write without a user (`userId` null), the fields stay empty. Never refuses.
 */
export async function fillDefaultOrgUnit(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  values: ValuesPatch,
  actorOrgUnitId: string | null | undefined,
  userId: string | null,
): Promise<ValuesPatch> {
  const empty = orgUnitFields(type).filter(
    (f) => f.orgUnitDefault === 'creator' && (values[f.id] === undefined || values[f.id] === null),
  );
  if (empty.length === 0 || userId === null || actorOrgUnitId === null) return values;
  let unit: string | undefined;
  if (actorOrgUnitId === undefined) {
    // The creator's primary unit, only while it is a live unit of this tenant.
    const [row] = await tx.query<{ id: string }>(
      `select u.org_unit_id::text as id
         from tenant.user_org_units u
         join tenant.org_units o on o.tenant_id = u.tenant_id and o.id = u.org_unit_id
        where u.tenant_id = $1::uuid and u.user_id = $2::uuid and u.is_primary
          and o.archived_at is null`,
      [tx.tenantId, userId],
    );
    unit = row?.id;
  } else {
    const given = actorOrgUnitId.toLowerCase();
    if (!UUID.test(given)) return values;
    const [row] = await tx.query<{ id: string }>(
      `select id::text as id from tenant.org_units
        where tenant_id = $1::uuid and id = $2::uuid and archived_at is null`,
      [tx.tenantId, given],
    );
    unit = row?.id;
  }
  if (unit === undefined) return values;
  const filled: ValuesPatch = { ...values };
  for (const field of empty) filled[field.id] = unit;
  return filled;
}
