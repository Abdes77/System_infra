// Writing a record back from a copy (docs/design/part-30.md 2.26; Q30.84). The platform's own staff
// tool restores a tenant's data into another database (the copy) and then puts single records of
// the live tenant back as the copy has them: a record changed since gets the copy's values, one
// deleted since is brought back with them. This is the only operation that brings a deleted record
// back (records.md §6.10), so it is no member of `RecordStore`: only `@erp/records/system` exports
// it, whose importers permissions.md §6.1 names.
//
// It is one `commitChange` through the steps every write of the store takes (`afterSave`), so
// links, unique keys, search, index, files, history, audit and change feed follow the row. Its
// event is `record.restored`, which starts no automation of the tenant.
import {
  type Change,
  commitChange,
  ForbiddenError,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import {
  type AccessPolicy,
  type AccessRule,
  GET_MANY_IDS_MAX,
  type RecordRow,
  type RecordStoreDeps,
  type RecordTypeDef,
  type Values,
  type ValuesPatch,
} from '../contract.ts';
import { effectivePolicy } from '../formula/classify.ts';
import { validateValues } from '../model/values.ts';
import { afterSave, type WriteChanges } from './after-write.ts';
import { filesKept } from './attachments.ts';
import {
  changedComputed,
  checkRules,
  computeStored,
  dropComputed,
  hasRules,
  hasStored,
  txTime,
} from './computed.ts';
import { rowColumns, type StoreContext, tableOf, toRow, typeOf, UUID } from './get.ts';
import { type CopyCause, callerVersion } from './history.ts';
import { sameValue } from './merge.ts';
import { dropNumbered } from './numbering.ts';
import { checkOrgUnitValues } from './org-units.ts';
import { totalsKeyPrefix } from './totals.ts';
import { asJson, patchSets, storedOf } from './write.ts';

/** The restored copy a value comes from: its id, the request, the moment (stored date-time form, UTC). */
export interface CopySource {
  copyId: string;
  requestId: string;
  at: string;
}

/** One record of a copy: its values in stored form, as `readCopied` answers. */
export interface CopiedRecord {
  id: string;
  values: Values;
}

/**
 * What became of one record. `updated`: it was live and has the copy's values now; `restored`: it
 * was deleted and is live again; `unchanged`: it was live and nothing differed; `purged`: the
 * tenant has no such row any more. `version`: the version the write gave it, for `unchanged` the
 * live one, null for `purged`. `missingFiles`: the ids left out of the attachment values because
 * the record no longer has those files.
 */
export interface WriteBackResult {
  outcome: 'updated' | 'restored' | 'unchanged' | 'purged';
  version: number | null;
  missingFiles: string[];
}

type RawRow = Parameters<typeof toRow>[1] & { deleted: boolean };
interface Written {
  version: number;
  changes: WriteChanges;
}

/** Thrown inside the transaction when there is nothing to write; never leaves this file. */
class Answered extends Error {
  constructor(readonly result: WriteBackResult) {
    super('nothing to write back');
    this.name = 'Answered';
  }
}

/**
 * The records of `type` among `ids` that are not deleted in the database `db` reads, in the order
 * in which their ids first occur, each with the values of the type's fields. At most
 * `GET_MANY_IDS_MAX` ids. The rows are read in the layout of that very transaction: the copy may
 * still be `legacy` while the live tenant is `split`.
 */
export async function readCopied(
  db: Pick<TenantDb, 'read'>,
  type: RecordTypeDef,
  ids: readonly string[],
): Promise<CopiedRecord[]> {
  if (!Array.isArray(ids) || ids.length > GET_MANY_IDS_MAX) {
    throw new ValidationError([{ path: 'ids', code: 'out_of_range' }]);
  }
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string' && UUID.test(id)))];
  if (wanted.length === 0) return [];
  const rows = await db.read((tx) => {
    const layout = tx.storage.records;
    return tx.query<{ id: string; vals: Values | null }>(
      `select ${rowColumns(type, layout)} from ${tableOf(type, layout)} r
       where r.tenant_id = $1::uuid and r.type_id = $2::uuid
         and r.id in (select jsonb_array_elements_text($3::jsonb)::uuid)
         and r.deleted_at is null`,
      [tx.tenantId, type.id, JSON.stringify(wanted)],
    );
  });
  const known = new Set(type.fields.map((f) => f.id));
  const byId = new Map(rows.map((r) => [r.id, r.vals ?? {}]));
  return wanted.flatMap((id) => {
    const vals = byId.get(id);
    if (vals === undefined) return [];
    return [{ id, values: Object.fromEntries(Object.entries(vals).filter(([f]) => known.has(f))) }];
  });
}

/**
 * True when `policy` allows everything on `type`: the four actions without a condition or a link
 * rule, no field hidden, none read-only but the computed ones. Half a policy would write half a
 * record.
 */
function allowsAll(policy: AccessPolicy, type: RecordTypeDef): boolean {
  const rule = policy.types[type.id] ?? policy.all;
  if (!rule || !Array.isArray(rule.hidden) || !Array.isArray(rule.readonly)) return false;
  const free = (r: AccessRule | undefined): boolean =>
    r?.allow === true && r.when === undefined && r.via === undefined;
  if (![rule.read, rule.create, rule.update, rule.delete].every(free)) return false;
  return type.fields.every(
    (f) =>
      !rule.hidden.includes(f.id) && (f.computed !== undefined || !rule.readonly.includes(f.id)),
  );
}

/** The row of record `id` of `type`, deleted or not, locked for this transaction. */
async function lockAny(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
): Promise<RawRow | undefined> {
  if (typeof id !== 'string' || !UUID.test(id)) return undefined;
  const [raw] = await tx.query<RawRow & Record<string, unknown>>(
    `select ${rowColumns(type)}, r.deleted_at is not null as deleted from ${tableOf(type)} r
     where r.type_id = $1::uuid and r.id = $2::uuid for update of r`,
    [type.id, id],
  );
  return raw;
}

/** What an earlier run of request `requestId` wrote to the record, or undefined. */
async function writtenBefore(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  requestId: string,
): Promise<{ version: number; restored: boolean } | undefined> {
  const [row] = await tx.query<{ version: number; restored: boolean }>(
    `select version, cause->'restored' = 'true'::jsonb as restored from tenant.record_versions
     where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
       and cause->>'kind' = 'copy' and cause->>'requestId' = $4::text
     order by version limit 1`,
    [tx.tenantId, type.id, id, requestId],
  );
  return row;
}

/**
 * The values the copy gives the record: for every field of `type` the copy's value, `null` where
 * it has none. Without the computed fields (computed again), the numbered ones (a number is never
 * given back or changed) and the fields that did not exist at the moment of the copy.
 */
function patchOf(
  type: RecordTypeDef,
  copied: Values,
  fieldsThen: ReadonlySet<string>,
): ValuesPatch {
  const patch: ValuesPatch = {};
  for (const f of type.fields) if (fieldsThen.has(f.id)) patch[f.id] = copied[f.id] ?? null;
  return dropComputed(type, dropNumbered(type, patch));
}

/**
 * `patch` without the file ids the record cannot hold again, and those ids. Of a deleted record
 * (`stored` given) the attachment values the patch leaves alone are looked at too: its files were
 * detached with it, so the sweep may have removed them.
 */
async function withFiles(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  patch: ValuesPatch,
  stored?: Values,
): Promise<{ patch: ValuesPatch; missingFiles: string[] }> {
  const out: ValuesPatch = { ...patch };
  const missing = new Set<string>();
  for (const field of type.fields) {
    if (field.type !== 'attachment') continue;
    const value = Object.hasOwn(patch, field.id) ? patch[field.id] : stored?.[field.id];
    if (!Array.isArray(value)) continue;
    const ids = value as string[];
    const kept = await filesKept(tx, type, id, field.id, ids);
    const left = ids.filter((f) => kept.has(f));
    if (left.length === ids.length) continue;
    for (const f of ids) if (!kept.has(f)) missing.add(f);
    out[field.id] = left.length > 0 ? left : null;
  }
  return { patch: out, missingFiles: [...missing] };
}

/** The part of `patch` that differs from the stored values. */
const differing = (patch: ValuesPatch, stored: Values): ValuesPatch =>
  Object.fromEntries(
    Object.entries(patch).filter(([f, value]) => !sameValue(stored[f] ?? null, value ?? null)),
  );

/**
 * Puts one record of the live tenant back as `record`, read from a copy, has it, in one
 * `commitChange` with the actor of `deps` (a staff id). `fieldsThen`: the ids of the fields the
 * type had at the moment of the copy; the value of any other field is newer data and stays.
 *
 * Refusals: `ForbiddenError` when the policy does not allow everything on the type,
 * `ValidationError` when a value no longer fits (as `update` refuses it), a rule does not hold or
 * another live record holds a unique value now; then nothing is written. A request that wrote the
 * record before is answered with that write's outcome and version and writes nothing, so running
 * it again never overwrites what a person saved after it.
 */
export async function writeBackRecord(
  deps: RecordStoreDeps,
  typeId: string,
  record: CopiedRecord,
  source: CopySource,
  fieldsThen: ReadonlySet<string>,
): Promise<WriteBackResult> {
  const ctx: StoreContext = {
    db: deps.db,
    schema: deps.schema,
    policy: effectivePolicy(deps.policy, deps.schema),
    actor: deps.actor,
    now: deps.now ?? (() => new Date()),
  };
  const type = typeOf(ctx, typeId);
  const { id } = record;
  const copied = patchOf(type, record.values, fieldsThen);
  let before = {} as RawRow;
  let stored: Values = {};
  let patch: ValuesPatch = {};
  let missingFiles: string[] = [];

  const change: Change<Written> = {
    actor: ctx.actor,
    // `record.restore` once the locked row turns out to be deleted.
    action: 'record.update',
    object: { kind: 'record', id },
    authorize: async (tx) => {
      if (!allowsAll(ctx.policy, type)) throw new ForbiddenError();
      const raw = await lockAny(tx, type, id);
      if (!raw) throw new Answered({ outcome: 'purged', version: null, missingFiles: [] });
      const earlier = await writtenBefore(tx, type, id, source.requestId);
      if (earlier) {
        throw new Answered({
          outcome: earlier.restored ? 'restored' : 'updated',
          version: Number(earlier.version),
          missingFiles: (await withFiles(tx, type, id, copied)).missingFiles,
        });
      }
      before = raw;
      stored = raw.vals ?? {};
      if (raw.deleted) change.action = 'record.restore';
    },
    validate: async (tx) => {
      const files = await withFiles(tx, type, id, copied, before.deleted ? stored : undefined);
      missingFiles = files.missingFiles;
      const unlessSame = (values: ValuesPatch): ValuesPatch => {
        const changed = differing(values, stored);
        if (!before.deleted && Object.keys(changed).length === 0) {
          const version = Number(before.version);
          throw new Answered({ outcome: 'unchanged', version, missingFiles });
        }
        return changed;
      };
      // A live record that is as the copy has it stays, whatever its values would be refused for.
      unlessSame(files.patch);
      const result = validateValues(type, files.patch, 'update');
      if (result.issues.length > 0) throw new ValidationError(result.issues);
      await checkOrgUnitValues(tx, type, result.values, stored);
      patch = unlessSame(result.values);
    },
    apply: async (tx) => {
      // As `update`: the `save` fields computed on the row as it is written, then the rules.
      const stores = hasStored(ctx.schema, type);
      const ruled = hasRules(ctx.schema, type);
      if (stores || ruled) {
        const at = await txTime(tx);
        const merged = (p: ValuesPatch): RecordRow => ({
          ...toRow(type, before, { values: (v) => v }),
          updatedAt: at,
          updatedBy: ctx.actor.userId,
          version: Number(before.version) + 1,
          values: storedOf(stored, p),
        });
        if (stores) {
          const computed = computeStored(ctx, type, merged(patch));
          patch = { ...patch, ...changedComputed(stored, computed) };
        }
        if (ruled) await checkRules(ctx, tx, type, merged(patch));
      }
      const params: unknown[] = [type.id, id, ctx.actor.userId];
      const sets = [
        'deleted_at = null',
        'updated_at = now()',
        'updated_by = $3::uuid',
        'version = r.version + 1',
        ...patchSets(type, patch, tx.storage.records === 'split', params),
      ];
      const [raw] = await tx.query<RawRow & Record<string, unknown>>(
        `update ${tableOf(type)} as r set ${sets.join(', ')}
         where r.type_id = $1::uuid and r.id = $2::uuid
         returning ${rowColumns(type)}`,
        params,
      );
      if (!raw) throw new Error('the locked record was not written');
      const version = Number(raw.version);
      const changes: WriteChanges = {};
      for (const [f, value] of Object.entries(patch)) changes[f] = [stored[f] ?? null, value];
      // The delete released the links, unique keys and files of every value of the record, so
      // every value is new to them; history and audit list only what differs from the row.
      let follow = changes;
      if (before.deleted) {
        follow = {};
        for (const f of type.fields) {
          const value = raw.vals?.[f.id] ?? null;
          if (value !== null) follow[f.id] = [null, value];
        }
      }
      const cause: CopyCause = {
        kind: 'copy',
        copyId: source.copyId,
        requestId: source.requestId,
        at: source.at,
        restored: before.deleted,
      };
      const row = { ...callerVersion(ctx, type, id, version, 'update', changes), cause };
      await afterSave(tx, type, id, raw, follow, row, undefined, { filesBack: true });
      return { version, changes };
    },
    audit: (w) => ({
      typeId: type.id,
      version: w.version,
      changes: asJson(w.changes),
      restoredFrom: source.copyId,
      at: source.at,
    }),
    events: (w) => [
      { topic: 'record.restored', payload: { typeId: type.id, id, version: w.version } },
    ],
  };
  try {
    const { version } = await commitChange(ctx.db, change);
    // As a write through the store: the tenant's kept totals are forgotten.
    deps.totals?.memory.forget(totalsKeyPrefix(ctx.db.tenantId));
    return { outcome: before.deleted ? 'restored' : 'updated', version, missingFiles };
  } catch (error) {
    if (error instanceof Answered) return error.result;
    throw error;
  }
}
