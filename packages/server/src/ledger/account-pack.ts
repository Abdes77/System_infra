// Which country pack an account saved by a person belongs to (docs/design/part-18.md L3; SPEC Q18.36):
// that of the legal entity named in the save, else the only pack applied in the workspace. The hook
// `systemValues` of every store a person or a role writes through; `pack` is a system field, so what a
// caller sends for it was dropped before. It reads in the transaction of the save and writes nothing.
// `context.ts` imports this file: it imports nothing of the request path.
import { type TenantReadTx, ValidationError } from '@erp/db';
import type { RecordStoreDeps } from '@erp/records';
import { entitiesIn } from '@erp/records/entities';
import { fieldOfColumn } from '@erp/records/model';
import { appliedPackIn, appliedPacksIn } from '../packs/applied.ts';

const TABLE = 'rt_ledger_account';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const refused = (code: string) => new ValidationError([{ path: 'legalEntityId', code }]);

/** The pack applied to the entity; an id that names none of this tenant's is `unknown_entity`. */
async function packOfEntity(tx: TenantReadTx, id: unknown): Promise<string> {
  if (typeof id !== 'string' || !UUID.test(id)) throw refused('unknown_entity');
  const applied = await appliedPackIn(tx, id);
  if (applied) return applied.packId;
  const known = (await entitiesIn(tx, [id])).has(id);
  throw refused(known ? 'pack_not_applied' : 'unknown_entity');
}

/** The one pack applied in the tenant; with none or several the save must name an entity. */
async function onlyPack(tx: TenantReadTx): Promise<string> {
  const [pack, ...others] = new Set((await appliedPacksIn(tx)).map((row) => row.packId));
  if (pack === undefined || others.length > 0) throw refused('pack_required');
  return pack;
}

/** `RecordStoreDeps.systemValues`: the pack of a new account; null for every other type. */
export const accountPackValues: NonNullable<RecordStoreDeps['systemValues']> = async (
  tx,
  type,
  input,
) => {
  const field = type.table === TABLE ? fieldOfColumn(type, 'pack_id') : null;
  if (field === null) return null;
  const { legalEntityId } = input;
  const named = legalEntityId !== undefined;
  return { [field.id]: await (named ? packOfEntity(tx, legalEntityId) : onlyPack(tx)) };
};
