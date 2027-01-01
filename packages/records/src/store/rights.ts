// Whether a caller may write a stored record now, without writing it (docs/contracts/permissions.md
// §4.2, §4.3): the same decision `update` and `remove` take before they write, on the row as it is
// stored. Added for procedures that change state kept beside a record and must hold the caller's
// update right on it (TINB3S08: a member's takeover, release and drafts of an inbox conversation),
// so they need not write the record to learn the answer, nor decide the policy a second way.
// `mayAllLinked` asks the same of every record that points at one, in one statement (TINB4: a member's
// merge of two leads moves the conversations of one and joins them with those of the other).
// `checkWrite` (T13BS02A) answers the same for a whole create or update, its values included.
// `holdReadable` is the read half for a write kept beside a record (a comment): asked in the
// transaction of that write, so the record cannot go between the answer and the commit.
import { ForbiddenError, type TenantWriteTx, ValidationError, type ValidationIssue } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  NotFoundError,
  type RecordRow,
  type RecordStoreDeps,
  type RecordTypeDef,
  type Values,
  type ValuesPatch,
} from '../contract.ts';
import { effectivePolicy } from '../formula/classify.ts';
import { typedTableOf } from '../model/typed-tables.ts';
import { validateValues } from '../model/values.ts';
import { dropLocked, type WriteAccess, writeAccessOrNull } from './access.ts';
import { applyDefaults, dropComputed } from './computed.ts';
import { type LockedRow, stateColumns } from './document-locks.ts';
import { defaultEntityIn, type LegalEntity } from './entities.ts';
import {
  checkEntityValues,
  fillDefaultEntity,
  givenByDefaultEntity,
  withoutLockedEntityIssues,
} from './entity-values.ts';
import {
  get,
  ofTenant,
  readAccessOrNull,
  type StoreContext,
  tableOf,
  typeOf,
  UUID,
} from './get.ts';
import { checkNumbers, dropNumbered, withoutNumberedRequired } from './numbering.ts';
import { checkOrgUnitValues } from './org-units.ts';
import {
  checkParents,
  dropSystem,
  firstSent,
  parentIn,
  parentStates,
  refusePosted,
  refuseSystemRows,
  withoutSystemFields,
} from './system-fields.ts';

/** What the reads of this module need of the store of `deps`. */
const contextOf = (deps: RecordStoreDeps): StoreContext => ({
  db: deps.db,
  schema: deps.schema,
  policy: deps.policy,
  actor: deps.actor,
  now: deps.now ?? (() => new Date()),
  ...(deps.actorOrgUnitId !== undefined ? { actorOrgUnitId: deps.actorOrgUnitId } : {}),
});

function typeOrNull(ctx: StoreContext, typeId: string): RecordTypeDef | null {
  try {
    return typeOf(ctx, typeId);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

/**
 * True when the store of `deps` would let its caller `action` (`update` or `delete`) the record
 * `id` of `typeId` as it is stored now: the record is one the caller may read (§4.4) and the
 * action's rule (its `when` or a link-rule branch) holds on the stored row. False for an unknown
 * type, a record that does not exist or is deleted, one the caller may not read, and an action
 * the policy does not allow. Writes nothing; a write that follows still decides again. It answers
 * the right alone: that a document is no longer a draft is no question of rights (`checkWrite`).
 */
export async function mayWrite(
  deps: RecordStoreDeps,
  typeId: string,
  id: string,
  action: 'update' | 'delete',
): Promise<boolean> {
  const ctx = contextOf(deps);
  const type = typeOrNull(ctx, typeId);
  if (!type) return false;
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
      ofTenant(tx, params),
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

/**
 * True when the store of `deps` would let its caller read (`action` `read`), or `action`, every live
 * record of `typeId` that points at the record `link.to` through its reference field `link.fieldId`: one
 * statement asks for one that is not allowed, however many there are, by the read rule and the action's
 * as `mayWrite` puts them together. The records are found by their link rows (`links.ts`). False for an
 * unknown type and for a rule that never allows, also when no record points there. For server code only:
 * the field may be one hidden from the caller, and nothing but the answer may reach them.
 */
export async function mayAllLinked(
  deps: RecordStoreDeps,
  typeId: string,
  link: { fieldId: string; to: string },
  action: 'read' | 'update' | 'delete',
): Promise<boolean> {
  const ctx = contextOf(deps);
  const type = typeOrNull(ctx, typeId);
  if (!type) return false;
  const read = readAccessOrNull(ctx, type);
  const write = action === 'read' ? null : writeAccessOrNull(ctx, type, action);
  if (!read || (action !== 'read' && !write)) return false;
  return ctx.db.read(async (tx) => {
    const params: unknown[] = [type.id, tx.tenantId, link.fieldId, link.to];
    const allowed = [
      ...read.conditions(params),
      ...(write?.condition ? [write.condition(params)] : []),
    ];
    if (allowed.length === 0) return true;
    // A condition that is null on a row does not allow it.
    const rows = await tx.query(
      `select 1 from ${tableOf(type)} r
        where r.tenant_id = $2::uuid and r.type_id = $1::uuid and r.deleted_at is null
          and r.id in (select l.from_record_id from tenant.record_links l
                        where l.tenant_id = $2::uuid and l.field_id = $3::uuid
                          and l.to_record_id = $4::uuid)
          and not coalesce(${allowed.join(' and ')}, false)
        limit 1`,
      params,
    );
    return rows.length === 0;
  });
}

/**
 * True when the caller of `deps` may read the record `id` of `typeId` in the write transaction
 * `tx`: the condition of `get`, evaluated there. The row is then held `for key share` until `tx`
 * ends: every write of the store takes it `for update` first, so none removes or changes the
 * record before `tx` commits, and a caller that waited for one judges the row it committed. False
 * for an unknown type, one the caller may not read, and a record `get` would not answer.
 */
export async function holdReadable(
  tx: TenantWriteTx,
  deps: Pick<RecordStoreDeps, 'db' | 'schema' | 'policy' | 'actor' | 'now'>,
  typeId: string,
  id: string,
): Promise<boolean> {
  const ctx: StoreContext = {
    db: deps.db,
    schema: deps.schema,
    policy: deps.policy,
    actor: deps.actor,
    now: deps.now ?? (() => new Date()),
  };
  const type = ctx.schema.types.find((t) => t.id === typeId);
  if (!type || typeof id !== 'string' || !UUID.test(id)) return false;
  const read = readAccessOrNull(ctx, type);
  if (!read) return false;
  const params: unknown[] = [type.id, id];
  const where = [
    'r.type_id = $1::uuid',
    'r.id = $2::uuid',
    'r.deleted_at is null',
    ofTenant(tx, params),
    ...read.conditions(params),
  ];
  const rows = await tx.query(
    `select 1 from ${tableOf(type)} r where ${where.join(' and ')} for key share of r`,
    params,
  );
  return rows.length > 0;
}

/** A create or an update as the store would be asked for it. */
export type DryWrite =
  | { action: 'create'; typeId: string; values: ValuesPatch }
  | {
      action: 'update';
      typeId: string;
      id: string;
      values: ValuesPatch;
      /**
       * The version the write will send. With one that is not the stored one, `document_posted` is
       * left to the write, which judges the version first (records.md §6.9); the caller compares it.
       */
      expectedVersion?: number | undefined;
    };

/** The sent values without those the store drops: locked, numbered, computed and system ones. */
const freeValues = <T>(type: RecordTypeDef, access: WriteAccess, values: T) =>
  dropSystem(
    type,
    dropComputed(type, dropNumbered(type, dropLocked(values as Values, access.locked))),
  );

/**
 * Refuses an update of the stored row `id` as `update` does before it looks at the values
 * (records.md §6.9): a document that is not a draft, a line of one, and a line moved into a
 * document that is no draft the caller may read. With an `expectedVersion` that is not the stored
 * one only `document_parent` is refused: the write judges the version before it tells the state.
 * Nothing is locked, so the write decides again. A type on no table of documents sends no statement.
 */
async function refuseFixedRow(
  ctx: StoreContext,
  type: RecordTypeDef,
  id: string,
  access: WriteAccess,
  { values, expectedVersion }: { values: unknown; expectedVersion?: number | undefined },
): Promise<void> {
  const state = stateColumns(type);
  if (state === '') return;
  const path = firstSent(values);
  await ctx.db.read(async (tx) => {
    const [row] = await tx.query<Pick<LockedRow, 'version' | 'doc_status' | 'doc_parent'>>(
      `select r.version${state} from ${tableOf(type)} r
        where r.type_id = $1::uuid and r.id = $2::uuid and r.deleted_at is null
          and r.tenant_id = $3::uuid`,
      [type.id, id, tx.tenantId],
    );
    if (!row) throw new NotFoundError('record not found');
    const to = parentIn(type, freeValues(type, access, values));
    const parents = [row.doc_parent, ...(typeof to === 'string' ? [to] : [])];
    const states =
      row.doc_parent === undefined ? [row.doc_status] : await parentStates(ctx, tx, type, parents);
    if (expectedVersion !== undefined && expectedVersion !== Number(row.version)) return;
    for (const status of states) refusePosted(status, path);
  });
}

/**
 * The sent values split as the store takes them: `sent` holds the keys the caller may set, the
 * others are issues. The store drops a value the caller may not set; here it is refused, so that
 * what is checked equals what is written. Unknown and hidden keys take one path, in the order in
 * which they were sent, so neither the issue nor its place tells a hidden field from none.
 */
function settable(type: RecordTypeDef, access: WriteAccess, values: Record<string, unknown>) {
  const fieldIds = new Set(type.fields.map((f) => f.id));
  const shown = access.values(values as Values);
  const free = freeValues(type, access, values);
  const sent: Record<string, unknown> = {};
  const issues: ValidationIssue[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (!fieldIds.has(key) || !Object.hasOwn(shown, key)) {
      issues.push({ path: key, code: 'unknown_field' });
    } else if (!Object.hasOwn(free, key)) {
      issues.push({ path: key, code: 'read_only_field' });
    } else {
      sent[key] = value;
    }
  }
  return { sent, issues };
}

/**
 * What the store of `deps` would refuse `write` for, without writing: it throws what `create` and
 * `update` throw, in their order (`NotFoundError`, `ForbiddenError`, one `ValidationError` with
 * every issue of the values), and opens only short reads. The policy is the effective one, as in
 * `createRecordStore`, so a computed field that reads a hidden field is hidden here too.
 *
 * `values`: the sent keys only, normalised (a default the store will add is not in it; a key sent
 * without a value is `null`, so it still counts as sent when the values are given to `create`). A
 * `required` `legalEntity` field sent without a value holds the tenant's default entity of now, as
 * the store fills it: a `null` says that the record gets no value.
 * `row`: the stored record of an update, as the caller sees it; `null` for a create.
 *
 * An update with an `expectedVersion` that is not the stored one is not refused for the state of its
 * document: the caller compares the version, or the write does.
 *
 * What is decided on the written row stays with the real write: the create condition, the update
 * condition on the new row, the rules of the type, unique values, files and the version.
 */
export async function checkWrite(
  deps: RecordStoreDeps,
  write: DryWrite,
): Promise<{ values: ValuesPatch; row: RecordRow | null }> {
  const policy = effectivePolicy(deps.policy, deps.schema);
  const ctx: StoreContext = {
    db: deps.db,
    schema: deps.schema,
    policy,
    actor: deps.actor,
    now: deps.now ?? (() => new Date()),
    ...(deps.actorOrgUnitId !== undefined ? { actorOrgUnitId: deps.actorOrgUnitId } : {}),
  };
  const type = typeOf(ctx, write.typeId);
  refuseSystemRows(type);
  const access = writeAccessOrNull(ctx, type, write.action);
  let row: RecordRow | null = null;
  if (write.action === 'update') {
    // A record the caller may not read does not exist for them, on an unreadable type too.
    row = readAccessOrNull(ctx, type) ? await get(ctx, type.id, write.id) : null;
    if (!row) throw new NotFoundError('record not found');
    if (!(await mayWrite({ ...deps, policy }, type.id, write.id, 'update'))) {
      throw new ForbiddenError();
    }
  }
  if (!access) throw new ForbiddenError();
  // As `create` sees the type: a numbered field is never required of the caller, and neither is a
  // `legalEntity` field without a default formula while the tenant has a default entity.
  // Nor is a field only the system writes (records.md §6.8).
  const open = write.action === 'create' ? withoutSystemFields(type) : type;
  const asked = write.action === 'create' ? withoutNumberedRequired(open) : type;
  let entity: LegalEntity | undefined;
  const cannotGive =
    write.action === 'create'
      ? asked.fields.filter((f) => f.required && access.locked.has(f.id))
      : [];
  if (cannotGive.length > 0) {
    if (!cannotGive.every(givenByDefaultEntity)) throw new ForbiddenError();
    entity = (await ctx.db.read((tx) => defaultEntityIn(tx))) ?? undefined;
    if (entity === undefined) throw new ForbiddenError();
  }

  const given: unknown = write.values;
  if (write.action === 'update') await refuseFixedRow(ctx, type, write.id, access, write);
  if (given === null || typeof given !== 'object' || Array.isArray(given)) {
    throw new ValidationError([{ path: 'values', code: 'invalid_type' }]);
  }
  if (write.action === 'update' && Object.keys(given).length === 0) {
    throw new ValidationError([{ path: 'values', code: 'required' }]);
  }
  const { sent, issues } = settable(type, access, given as Record<string, unknown>);
  const hasEntity = open.fields.some((f) => f.type === 'legalEntity');
  // The defaults fill the fields without a sent value first: a required one is not missing. Then
  // the default entity fills an empty required `legalEntity` field, a locked one too.
  let full = sent;
  if (write.action === 'create') {
    const defaulted = applyDefaults(ctx, type, sent, { id: newId() });
    full = hasEntity
      ? await ctx.db.read((tx) => fillDefaultEntity(tx, open, defaulted, entity))
      : defaulted;
  }
  const result = validateValues(asked, full, write.action);
  issues.push(
    ...(write.action === 'create'
      ? withoutLockedEntityIssues(open, result.issues, access.locked)
      : result.issues),
  );
  if (issues.length > 0) throw new ValidationError(issues);
  // A line cannot be left without its document.
  const parent = parentIn(type, result.values);
  if (write.action === 'update' && parent === null) {
    await ctx.db.read((tx) => checkParents(ctx, tx, type, [null], 'id'));
  }
  // Each org unit given must be a live unit of this tenant; one that stays is kept.
  if (open.fields.some((f) => f.type === 'orgUnit' && Object.hasOwn(result.values, f.id))) {
    await ctx.db.read((tx) => checkOrgUnitValues(tx, open, result.values, row?.values));
  }
  // So must each legal entity; a refused value of a field the creator may not write is the store's.
  if (hasEntity) {
    const locked = write.action === 'create' ? access.locked : undefined;
    await ctx.db.read((tx) => checkEntityValues(tx, open, result.values, row?.values, locked));
  }
  // A line is made only in a draft its maker may read.
  if (write.action === 'create' && typedTableOf(type)?.parent) {
    await ctx.db.read((tx) => checkParents(ctx, tx, type, [parent], firstSent(given)));
  }
  // A create takes a number for every numbered field: a day no number can be taken for is refused.
  if (write.action === 'create') checkNumbers(type, result.values);
  const values: ValuesPatch = {};
  for (const key of Object.keys(sent)) values[key] = result.values[key] ?? null;
  return { values, row };
}
