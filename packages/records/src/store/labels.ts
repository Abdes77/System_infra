// `labels` (docs/contracts/records.md §6.6, permissions.md §3.7): the label of each existing record
// among the ids that the caller may read; `''` when the label field is hidden.
import { ValidationError } from '@erp/db';
import { ExprError, LABEL_IDS_MAX } from '../contract.ts';
import {
  ofTenant,
  readAccessOrNull,
  readSettings,
  type StoreContext,
  tableOf,
  typeOf,
  UUID,
} from './get.ts';

export async function labels(
  ctx: StoreContext,
  typeId: string,
  ids: string[],
): Promise<Record<string, string>> {
  const type = typeOf(ctx, typeId);
  // Through the policy of this type, the target of a reference (permissions.md §3.7).
  const access = readAccessOrNull(ctx, type);
  if (!access) return {};
  if (!Array.isArray(ids) || ids.length > LABEL_IDS_MAX) {
    throw new ValidationError([{ path: 'ids', code: 'out_of_range' }]);
  }
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string' && UUID.test(id)))];
  if (wanted.length === 0) return {};

  // The statement, label SQL included, is built inside the transaction that runs it.
  const rows = await ctx.db.read(async (tx) => {
    await readSettings(tx);
    let label = `''`;
    if (type.labelFieldId !== undefined) {
      try {
        label = `coalesce((${access.resolve(type.labelFieldId).sql})::text, '')`;
      } catch (e) {
        // A label field the type does not have (or the caller may not see) gives no label.
        if (!(e instanceof ExprError)) throw e;
      }
    }
    const params: unknown[] = [type.id, JSON.stringify(wanted)];
    const where = [
      'r.type_id = $1::uuid',
      'r.id in (select jsonb_array_elements_text($2::jsonb)::uuid)',
      'r.deleted_at is null',
      ofTenant(tx, params),
      ...access.conditions(params),
    ];
    const text = `select r.id::text as id, ${label} as label from ${tableOf(type)} r where ${where.join(' and ')}`;
    return tx.query<{ id: string; label: string }>(text, params);
  });
  return Object.fromEntries(rows.map((r) => [r.id, r.label]));
}
