// The details of audit rows about records, as a reader may see them now (docs/design/part-12.md
// 2.28, T12GS03b; CLAUDE.md, Data: a copy of record data is returned only after the record store
// re-checked the ids and removed hidden fields). The store's writes (`write.ts`, `links.ts`,
// `numbering.ts`) record `{ typeId, version, changes }` with object kind `record`; `changes` holds
// field values. The rule is the one of the history (records.md §6.13, design part 03 D4):
//
// - a row whose type is unknown now, or that the reader cannot read (`readAccessOrNull`), or whose
//   record the reader cannot read now (deleted, or outside the read rule), gives `{}`;
// - otherwise `changes` keeps only the fields the reader may see now that are still fields of the
//   type (the filter `values` of the read access, as `entryOf` of history.ts), and `fields` (the
//   link fields of a pruned link) only the visible ones; a pruned link of no visible field keeps
//   none of its target. Every other member is written by the store and holds ids or counters.
//
// A row of another object kind whose detail repeats values of a record under names of its own (the
// booking hold `schedule.book`) is given with `copies`: it follows the same rule, `objectId` being
// the record and each named member kept only while the reader may see its field.
//
// Rows of other object kinds without `copies` are returned as written. One read transaction per call, one statement
// per record type of the batch.
import type { Json, JsonObject } from '@erp/db';
import type { RecordStoreDeps, Values } from '../contract.ts';
import { effectivePolicy } from '../formula/classify.ts';
import {
  type ReadAccess,
  readAccessOrNull,
  readSettings,
  type StoreContext,
  tableOf,
  UUID,
} from './get.ts';

/** The object kind of the audit rows of record writes. */
export const RECORD_AUDIT_KIND = 'record';

/** One audit row as the masking needs it. */
export interface AuditDetailInput {
  objectKind: string;
  objectId: string;
  detail: Json;
  /**
   * For a row of another kind than `record` whose detail repeats values of the record `objectId`
   * of the type `detail.typeId`: each such member of the detail and the id of the field it
   * repeats, or null when that field is not known (the member is then never shown).
   */
  copies?: Readonly<Record<string, string | null>>;
}

/** Whether the detail of `e` holds record values, so the reader's access decides what is left. */
const holdsRecord = (e: AuditDetailInput): boolean =>
  e.objectKind === RECORD_AUDIT_KIND || e.copies !== undefined;

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** The detail of a readable record's row, cut to what `read` lets the reader see. */
function cut(
  detail: Record<string, unknown>,
  read: ReadAccess,
  copies: AuditDetailInput['copies'],
): JsonObject {
  const out: Record<string, unknown> = {};
  const shown = new Set(read.visible.fields.map((f) => f.id));
  let prunedFields: number | null = null;
  for (const [key, value] of Object.entries(detail)) {
    if (key === 'changes') {
      out.changes = isObject(value) ? read.values(value as Values) : {};
    } else if (key === 'fields') {
      const kept = Array.isArray(value)
        ? value.filter((id) => typeof id === 'string' && shown.has(id))
        : [];
      out.fields = kept;
      prunedFields = kept.length;
    } else {
      out[key] = value;
    }
  }
  // A pruned link (`records.link.prune`) none of whose fields is visible tells nothing of its target.
  if (prunedFields === 0) {
    delete out.targetTypeId;
    delete out.targetId;
    delete out.removed;
  }
  for (const [member, fieldId] of Object.entries(copies ?? {})) {
    if (fieldId === null || !shown.has(fieldId)) delete out[member];
  }
  return out as JsonObject;
}

/**
 * The details of `entries` as the reader of `deps` (the deps of the reader's record store) may see
 * them now, in the order of `entries` (see the file comment). Rows of another object kind than
 * `record` without `copies` are returned unchanged.
 */
export async function auditDetailsFor(
  deps: RecordStoreDeps,
  entries: readonly AuditDetailInput[],
): Promise<Json[]> {
  const ctx: StoreContext = {
    db: deps.db,
    schema: deps.schema,
    // As `createRecordStore`: a computed field that reads a hidden field is hidden too.
    policy: effectivePolicy(deps.policy, deps.schema),
    actor: deps.actor,
    now: deps.now ?? (() => new Date()),
    ...(deps.actorOrgUnitId !== undefined ? { actorOrgUnitId: deps.actorOrgUnitId } : {}),
  };
  const out: Json[] = entries.map((e) => (holdsRecord(e) ? {} : e.detail));
  // The record rows a reader may read the type of, by type id: entry positions and record ids.
  const byType = new Map<string, { read: ReadAccess; at: number[]; ids: Set<string> }>();
  entries.forEach((e, at) => {
    if (!holdsRecord(e) || !isObject(e.detail)) return;
    const typeId = e.detail.typeId;
    if (typeof typeId !== 'string' || !UUID.test(typeId) || !UUID.test(e.objectId)) return;
    let group = byType.get(typeId);
    if (!group) {
      const type = ctx.schema.types.find((t) => t.id === typeId);
      const read = type ? readAccessOrNull(ctx, type) : null;
      if (!read) return;
      group = { read, at: [], ids: new Set() };
      byType.set(typeId, group);
    }
    group.at.push(at);
    group.ids.add(e.objectId.toLowerCase());
  });
  if (byType.size === 0) return out;

  const readable = await ctx.db.read(async (tx) => {
    await readSettings(tx);
    const found = new Map<string, Set<string>>();
    for (const [typeId, group] of byType) {
      const type = ctx.schema.types.find((t) => t.id === typeId);
      if (!type) continue;
      const params: unknown[] = [type.id, [...group.ids]];
      const where = [
        'r.type_id = $1::uuid',
        'r.id = any($2::uuid[])',
        'r.deleted_at is null',
        ...group.read.conditions(params),
      ];
      const rows = await tx.query<{ id: string }>(
        `select r.id::text as id from ${tableOf(type)} r where ${where.join(' and ')}`,
        params,
      );
      found.set(typeId, new Set(rows.map((r) => r.id.toLowerCase())));
    }
    return found;
  });

  for (const [typeId, group] of byType) {
    const ids = readable.get(typeId);
    if (!ids) continue;
    for (const at of group.at) {
      const entry = entries[at] as AuditDetailInput;
      if (!ids.has(entry.objectId.toLowerCase())) continue;
      out[at] = cut(entry.detail as Record<string, unknown>, group.read, entry.copies);
    }
  }
  return out;
}
