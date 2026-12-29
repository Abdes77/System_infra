// Whether a caller may write a stored record now, without writing it (docs/contracts/permissions.md
// §4.2, §4.3): the same decision `update` and `remove` take before they write, on the row as it is
// stored. Added for procedures that change state kept beside a record and must hold the caller's
// update right on it (TINB3S08: a member's takeover, release and drafts of an inbox conversation),
// so they need not write the record to learn the answer, nor decide the policy a second way.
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
import { validateValues } from '../model/values.ts';
import { dropLocked, type WriteAccess, writeAccessOrNull } from './access.ts';
import { applyDefaults, dropComputed } from './computed.ts';
import { defaultEntityIn, type LegalEntity } from './entities.ts';
import {
  checkEntityValues,
  fillDefaultEntity,
  givenByDefaultEntity,
  withoutLockedEntityIssues,
} from './entity-values.ts';
import { get, readAccessOrNull, type StoreContext, tableOf, typeOf, UUID } from './get.ts';
import { checkNumbers, dropNumbered, withoutNumberedRequired } from './numbering.ts';
import { checkOrgUnitValues } from './org-units.ts';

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
  | { action: 'update'; typeId: string; id: string; values: ValuesPatch };

/**
 * The sent values split as the store takes them: `sent` holds the keys the caller may set, the
 * others are issues. The store drops a value the caller may not set; here it is refused, so that
 * what is checked equals what is written. Unknown and hidden keys take one path, in the order in
 * which they were sent, so neither the issue nor its place tells a hidden field from none.
 */
function settable(type: RecordTypeDef, access: WriteAccess, values: Record<string, unknown>) {
  const fieldIds = new Set(type.fields.map((f) => f.id));
  const shown = access.values(values as Values);
  const free = dropComputed(type, dropNumbered(type, dropLocked(values, access.locked)));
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
  const asked = write.action === 'create' ? withoutNumberedRequired(type) : type;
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
  if (given === null || typeof given !== 'object' || Array.isArray(given)) {
    throw new ValidationError([{ path: 'values', code: 'invalid_type' }]);
  }
  if (write.action === 'update' && Object.keys(given).length === 0) {
    throw new ValidationError([{ path: 'values', code: 'required' }]);
  }
  const { sent, issues } = settable(type, access, given as Record<string, unknown>);
  const hasEntity = type.fields.some((f) => f.type === 'legalEntity');
  // The defaults fill the fields without a sent value first: a required one is not missing. Then
  // the default entity fills an empty required `legalEntity` field, a locked one too.
  let full = sent;
  if (write.action === 'create') {
    const defaulted = applyDefaults(ctx, type, sent, { id: newId() });
    full = hasEntity
      ? await ctx.db.read((tx) => fillDefaultEntity(tx, type, defaulted, entity))
      : defaulted;
  }
  const result = validateValues(asked, full, write.action);
  issues.push(
    ...(write.action === 'create'
      ? withoutLockedEntityIssues(type, result.issues, access.locked)
      : result.issues),
  );
  if (issues.length > 0) throw new ValidationError(issues);
  // Each org unit given must be a live unit of this tenant; one that stays is kept.
  if (type.fields.some((f) => f.type === 'orgUnit' && Object.hasOwn(result.values, f.id))) {
    await ctx.db.read((tx) => checkOrgUnitValues(tx, type, result.values, row?.values));
  }
  // So must each legal entity; a refused value of a field the creator may not write is the store's.
  if (hasEntity) {
    const locked = write.action === 'create' ? access.locked : undefined;
    await ctx.db.read((tx) => checkEntityValues(tx, type, result.values, row?.values, locked));
  }
  // A create takes a number for every numbered field: a day no number can be taken for is refused.
  if (write.action === 'create') checkNumbers(type, result.values);
  const values: ValuesPatch = {};
  for (const key of Object.keys(sent)) values[key] = result.values[key] ?? null;
  return { values, row };
}
