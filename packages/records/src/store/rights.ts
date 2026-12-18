// Whether a caller may write a stored record now, without writing it (docs/contracts/permissions.md
// §4.2, §4.3): the same decision `update` and `remove` take before they write, on the row as it is
// stored. Added for procedures that change state kept beside a record and must hold the caller's
// update right on it (TINB3S08: a member's takeover, release and drafts of an inbox conversation),
// so they need not write the record to learn the answer, nor decide the policy a second way.
import { NotFoundError, type RecordStoreDeps, type RecordTypeDef } from '../contract.ts';
import { writeAccessOrNull } from './access.ts';
import { readAccessOrNull, type StoreContext, tableOf, typeOf, UUID } from './get.ts';

/**
 * True when the store of `deps` would let its caller `action` (`update` or `delete`) the record
 * `id` of `typeId` as it is stored now: the record is one the caller may read (§4.4) and the
 * action's rule (its `when` or a link-rule branch) holds on the stored row. False for an unknown
 * type, a record that does not exist or is deleted, one the caller may not read, and an action
 * the policy does not allow. Writes nothing; a write that follows still decides again.
 */
export async function mayWrite(
  deps: RecordStoreDeps,
  typeId: string,
  id: string,
  action: 'update' | 'delete',
): Promise<boolean> {
  const ctx: StoreContext = {
    db: deps.db,
    schema: deps.schema,
    policy: deps.policy,
    actor: deps.actor,
    now: deps.now ?? (() => new Date()),
    ...(deps.actorOrgUnitId !== undefined ? { actorOrgUnitId: deps.actorOrgUnitId } : {}),
  };
  let type: RecordTypeDef;
  try {
    type = typeOf(ctx, typeId);
  } catch (error) {
    if (error instanceof NotFoundError) return false;
    throw error;
  }
  if (typeof id !== 'string' || !UUID.test(id)) return false;
  const read = readAccessOrNull(ctx, type);
  const write = writeAccessOrNull(ctx, type, action);
  if (!read || !write) return false;
  return ctx.db.read(async (tx) => {
    const params: unknown[] = [type.id, id];
    const where = [
      'r.type_id = $1::uuid',
      'r.id = $2::uuid',
      'r.deleted_at is null',
      ...read.conditions(params),
      ...(write.condition ? [write.condition(params)] : []),
    ];
    const rows = await tx.query(
      `select 1 from ${tableOf(type)} r where ${where.join(' and ')}`,
      params,
    );
    return rows.length > 0;
  });
}
