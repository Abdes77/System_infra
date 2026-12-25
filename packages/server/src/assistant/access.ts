// A save that can change who may see or change a record (docs/contracts/permissions.md 1.3 and 5.7):
// a role's rule can compare a field of the record with the user ("the owner is me") or follow a
// link field (`via`), so a new value there moves the record into or out of somebody's sight. The
// rule of a named action (who may export it) counts in the same way.
// Changing access is always asked, so such an update is not saved unasked. A new record itself is
// no change of access, for nobody saw it before; but it changes what is computed of others from it
// ("customers with open orders"), and with that who may see those.
import type { RoleRules } from '@erp/permissions';
import { publishedConfig } from '../workflows/principal.ts';
import { registerRecordReaction } from './reactions.ts';

/** Every `{ field }` of a condition, however deep. */
function fieldsOf(node: unknown, out: Set<string>): void {
  if (typeof node !== 'object' || node === null) return;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'field' && typeof value === 'string') out.add(value);
    else fieldsOf(value, out);
  }
}

/** The fields of a type by which a role's rules for it tell one record from another. */
function decidingFields(roles: readonly RoleRules[], typeId: string): Set<string> {
  const out = new Set<string>();
  for (const rules of roles) {
    const ofType = rules[typeId];
    // What `create` asks is judged on a new record only. A named action (`export`) is a right of
    // its own on a record that is there, so its condition tells records apart as the others do.
    const named: unknown = ofType?.actions;
    const actions = typeof named === 'object' && named !== null ? Object.values(named) : [];
    for (const rule of [ofType?.read, ofType?.update, ofType?.delete, ...actions]) {
      if (typeof rule !== 'object' || rule === null) continue;
      const { allow, when, via } = rule as { allow?: unknown; when?: unknown; via?: unknown };
      if (allow === true) fieldsOf([when, via], out);
    }
  }
  return out;
}

registerRecordReaction('access', async (ctx, typeId, event, fieldIds) => {
  const published = await publishedConfig(ctx.tenant.id);
  if (published === null) return false;
  const roles = published.effective.objects.flatMap((object) =>
    object.kind === 'role' ? [(object.body as { rules: RoleRules }).rules] : [],
  );
  for (const type of ctx.schema.types) {
    const deciding = decidingFields(roles, type.id);
    // A computed field can take its value from any field, also of a record of another type, and
    // from how many records there are.
    if (type.fields.some((f) => f.computed && deciding.has(f.id))) return true;
    if (type.id !== typeId || event === 'created') continue;
    // A field of the system (`ownerId`) is in no save.
    const own = type.fields.filter((f) => deciding.has(f.id)).map((f) => f.id);
    if (own.some((id) => fieldIds === undefined || fieldIds.includes(id))) return true;
  }
  return false;
});
