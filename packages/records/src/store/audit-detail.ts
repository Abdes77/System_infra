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
//   none of its target. Every other member is written by the store and holds ids or counters;
// - a value that was erased (`eraseRecordValues`, §6.18) is no value: such a field of `changes` is
//   `[null, null]`, as in the history, and the stored mark is given to nobody.
//
// A row of another object kind whose detail repeats values of a record under names of its own (the
// booking hold `schedule.book`) is given with `copies`: it follows the same rule, `objectId` being
// the record and each named member kept only while the reader may see its field.
//
// A row about a record type and no single record (an export, an import, a recalculation, the build
// of an index or a unique field) names the type in its object or detail, or the caller names it
// (`typeId`); a row may also count records of other types (`counts`). It holds ids, codes and
// counts, and a count tells how many records there are (T12GS06b):
//
// - a type that is unknown now or that the reader cannot read gives `{}`;
// - under a read rule every number of the detail is cut (and `truncated`, which says a limit was
//   passed): the count may take in records the reader cannot read. So is it when the detail names
//   a field hidden from the reader. A reader of all records of the type sees the row as written.
//
// Every other row is returned as written. One read transaction per call, one statement per record
// type of the batch.
import type { Json, JsonObject } from '@erp/db';
import type {
  FieldChanges,
  RecordStoreDeps,
  RecordTypeDef,
  SchemaView,
  Values,
} from '../contract.ts';
import { effectivePolicy } from '../formula/classify.ts';
import {
  ofTenant,
  type ReadAccess,
  readAccessOrNull,
  readSettings,
  type StoreContext,
  tableOf,
  UUID,
} from './get.ts';
import { withoutMarks } from './history.ts';

/** The object kind of the audit rows of record writes. */
export const RECORD_AUDIT_KIND = 'record';

/** In `AuditDetailInput.counts`: the member counts records of every type. */
export const EVERY_TYPE = '*';

/** One audit row as the masking needs it. */
export interface AuditDetailInput {
  objectKind: string;
  objectId: string;
  detail: Json;
  /**
   * For a row of another kind than `record` whose detail repeats values of the record `objectId`
   * of the row's type: each such member of the detail and the id of the field it repeats, or null
   * when that field is not known (the member is then never shown).
   */
  copies?: Readonly<Record<string, string | null>>;
  /**
   * The id of the record type the row is about, when neither its object nor its detail names it;
   * null when it is not known (the detail is then `{}`).
   */
  typeId?: string | null;
  /**
   * The members that count records of another type than the row's: the type's id, null when it is
   * not known (the member is then never shown), or `EVERY_TYPE`. Each is kept only for a reader of
   * all records it may count.
   */
  counts?: Readonly<Record<string, string | null>>;
}

/** Whether the detail of `e` holds record values, so the reader's access decides what is left. */
const holdsRecord = (e: AuditDetailInput): boolean =>
  e.objectKind === RECORD_AUDIT_KIND || e.copies !== undefined;

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * The id of the record type the row is about: given by the caller, in the detail, the object of a
 * `type` row, or the type that has the field a `field` row names. Null when that type is not
 * known, undefined when the row names none.
 */
function typeIdOf(schema: SchemaView, e: AuditDetailInput): string | null | undefined {
  if (e.typeId !== undefined) return e.typeId;
  const named = isObject(e.detail) ? e.detail.typeId : undefined;
  if (named !== undefined && named !== null) return typeof named === 'string' ? named : null;
  if (e.objectKind === 'type') return e.objectId;
  if (e.objectKind === 'field') {
    return schema.types.find((t) => t.fields.some((f) => f.id === e.objectId))?.id ?? null;
  }
  return undefined;
}

/** `detail` without the members that count records: every number, and `truncated`. */
function withoutCounts<T>(detail: T): T | JsonObject {
  if (!isObject(detail)) return detail;
  return Object.fromEntries(
    Object.entries(detail).filter(([key, v]) => typeof v !== 'number' && key !== 'truncated'),
  ) as JsonObject;
}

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
      // What the reader may not see goes first, as in the history.
      out.changes = isObject(value)
        ? withoutMarks(read.values(value as Values) as unknown as FieldChanges).changes
        : {};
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

/** What the reader may read of a type: the access, and whether no rule leaves records out. */
interface TypeRead {
  type: RecordTypeDef;
  read: ReadAccess;
  whole: boolean;
}

/** The detail of a row about no single record (see the file comment). */
function aboutTypes(
  schema: SchemaView,
  e: AuditDetailInput,
  readOf: (typeId: string) => TypeRead | null,
): Json {
  let detail = e.detail;
  const typeId = typeIdOf(schema, e);
  if (typeId !== undefined) {
    const found = typeId === null ? null : readOf(typeId);
    if (!found) return {};
    const { type, read, whole } = found;
    const fieldId = isObject(detail) ? detail.fieldId : undefined;
    const hidden =
      type.fields.some((f) => f.id === fieldId) &&
      !read.visible.fields.some((f) => f.id === fieldId);
    if (!whole || hidden) detail = withoutCounts(detail);
  }
  if (e.counts && isObject(detail)) {
    const reads = (id: string | null): boolean =>
      id === EVERY_TYPE
        ? schema.types.every((t) => readOf(t.id)?.whole === true)
        : id !== null && readOf(id)?.whole === true;
    const cutAway = Object.entries(e.counts).filter(([member, id]) => {
      return Object.hasOwn(detail as object, member) && !reads(id);
    });
    if (cutAway.length > 0) {
      const gone = new Set(cutAway.map(([member]) => member));
      detail = Object.fromEntries(
        Object.entries(detail).filter(([member]) => !gone.has(member)),
      ) as JsonObject;
    }
  }
  return detail;
}

/**
 * The details of `entries` as the reader of `deps` (the deps of the reader's record store) may see
 * them now, in the order of `entries` (see the file comment).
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
  const reads = new Map<string, TypeRead | null>();
  const readOf = (typeId: string): TypeRead | null => {
    let found = reads.get(typeId);
    if (found === undefined) {
      const type = ctx.schema.types.find((t) => t.id === typeId);
      const read = type ? readAccessOrNull(ctx, type) : null;
      found = type && read ? { type, read, whole: read.conditions([]).length === 0 } : null;
      reads.set(typeId, found);
    }
    return found;
  };

  const out: Json[] = entries.map((e) => (holdsRecord(e) ? {} : aboutTypes(ctx.schema, e, readOf)));
  // The record rows a reader may read the type of, by type id: entry positions and record ids.
  const byType = new Map<string, TypeRead & { at: number[]; ids: Set<string> }>();
  entries.forEach((e, at) => {
    if (!holdsRecord(e) || !isObject(e.detail)) return;
    const typeId = typeIdOf(ctx.schema, e);
    if (typeof typeId !== 'string' || !UUID.test(typeId) || !UUID.test(e.objectId)) return;
    let group = byType.get(typeId);
    if (!group) {
      const found = readOf(typeId);
      if (!found) return;
      group = { ...found, at: [], ids: new Set() };
      byType.set(typeId, group);
    }
    group.at.push(at);
    group.ids.add(e.objectId.toLowerCase());
  });
  if (byType.size === 0) return out;

  const readable = await ctx.db.read(async (tx) => {
    await readSettings(tx);
    const found = new Map<string, Set<string>>();
    for (const [typeId, { type, read, ids }] of byType) {
      const params: unknown[] = [type.id, [...ids]];
      const where = [
        'r.type_id = $1::uuid',
        'r.id = any($2::uuid[])',
        'r.deleted_at is null',
        ofTenant(tx, params),
        ...read.conditions(params),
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
      const detail = cut(entry.detail as Record<string, unknown>, group.read, entry.copies);
      // The numbers of the store's own rows (`version`, `removed`) are about the record itself.
      const counts = entry.objectKind !== RECORD_AUDIT_KIND && !group.whole;
      out[at] = counts ? withoutCounts(detail) : detail;
    }
  }
  return out;
}
