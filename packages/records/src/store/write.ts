// The write side of the record store (docs/contracts/records.md §6.8 to §6.12). Every method is
// one `Change` passed to `commitChange`: `authorize` asks the policy, `validate` checks the input,
// `apply` writes the row, `audit` lists the changed field ids with old and new values and
// `events` emits the record event. A refusal at any stage leaves no row, audit entry or event.
import {
  type Change,
  commitChange,
  ForbiddenError,
  type Json,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  ConflictError,
  type CreateInput,
  FIELD_TYPES,
  type FieldDef,
  type FieldValue,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  type RemoveInput,
  type TypePolicy,
  type UpdateInput,
  type Values,
  type ValuesPatch,
} from '../contract.ts';
import { validateValues } from '../model/values.ts';
import { readAccess, rowColumns, type StoreContext, tableOf, toRow, typeOf, UUID } from './get.ts';

const VERSION_MAX = 2_147_483_647;
const IDENT = /^[a-z][a-z0-9_]{0,62}$/;
const CASTS = {
  text: 'text',
  numeric: 'numeric',
  date: 'date',
  timestamptz: 'timestamptz',
  boolean: 'boolean',
  jsonb: 'jsonb',
  uuid: 'uuid',
} as const;

type Action = 'create' | 'update' | 'delete';
type Changes = Record<string, [FieldValue | null, FieldValue | null]>;
interface Written {
  row: RecordRow;
  changes: Changes;
}
type RawRow = Parameters<typeof toRow>[1];

/**
 * Where the access policy meets a write: the type must allow the action. Conditions on a rule and
 * hidden or read-only fields are applied by step S023; until then the store refuses a policy that
 * has them instead of writing more than it allows. A read condition counts: `update` and `remove`
 * do not yet look for the stored row as `get` would (permissions.md §4.3), so with one they
 * would change, and return, a record the caller may not read.
 */
function checkPolicy(ctx: StoreContext, type: RecordTypeDef, action: Action): void {
  const rule: TypePolicy | undefined = ctx.policy.types[type.id] ?? ctx.policy.all;
  const grant = rule?.[action];
  if (!rule || !grant?.allow) throw new ForbiddenError();
  if (
    grant.when !== undefined ||
    rule.read?.when !== undefined ||
    rule.hidden.length > 0 ||
    rule.readonly.length > 0
  ) {
    throw new Error('@erp/records: restricting write policies are applied from step S023');
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return (
    ka.length === kb.length &&
    ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/** The stored column text and cast of a field kind. */
function columnOf(field: FieldDef): string | null {
  if (field.column === undefined) return null;
  if (!IDENT.test(field.column)) throw new Error(`field ${field.key} names no valid column`);
  return field.column;
}

/**
 * A values patch as writes on the row: `cols` (column, SQL cast, parameter) for typed columns,
 * `json` for what lives in `data` or `extra` (a `null` clears a key).
 */
function splitValues(type: RecordTypeDef, values: ValuesPatch) {
  const cols: { column: string; cast: string; value: unknown }[] = [];
  const json: Record<string, unknown> = {};
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  for (const [id, value] of Object.entries(values)) {
    const field = fields.get(id);
    if (!field) throw new Error(`type ${type.key} has no field ${id}`);
    const column = type.storage === 'table' ? columnOf(field) : null;
    if (column === null) {
      json[id] = value;
    } else if (field.type === 'money') {
      const money = value as { amount: number; currency: string } | null;
      cols.push({ column, cast: 'bigint', value: money ? money.amount : null });
      cols.push({
        column: `${column}_currency`,
        cast: 'text',
        value: money ? money.currency : null,
      });
    } else {
      const kind = FIELD_TYPES[field.type].kind;
      const cast = CASTS[kind as keyof typeof CASTS];
      cols.push({
        column,
        cast,
        value: kind === 'jsonb' && value !== null ? JSON.stringify(value) : value,
      });
    }
  }
  return { cols, json, jsonColumn: type.storage === 'json' ? 'data' : 'extra' };
}

const asJson = (changes: Changes): Json => changes as unknown as Json;

/** The row of a record that exists, locked for this transaction; null when there is none. */
async function lockRow(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: unknown,
): Promise<RawRow | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const [raw] = await tx.query<RawRow & Record<string, unknown>>(
    `select ${rowColumns(type)} from ${tableOf(type)} r
     where r.type_id = $1::uuid and r.id = $2::uuid and r.deleted_at is null for update of r`,
    [type.id, id],
  );
  return raw ?? null;
}

function expectedVersionIssues(expected: unknown): ValidationIssue[] {
  const ok =
    typeof expected === 'number' &&
    Number.isInteger(expected) &&
    expected >= 1 &&
    expected <= VERSION_MAX;
  return ok ? [] : [{ path: 'expectedVersion', code: 'out_of_range' }];
}

/** records.md §6.8. */
export async function create(
  ctx: StoreContext,
  typeId: string,
  input: CreateInput,
): Promise<RecordRow> {
  const type = typeOf(ctx, typeId);
  const access = readAccess(ctx, type);
  const hasId = input.id !== undefined;
  const id = hasId ? (input.id as string) : newId();
  let values: ValuesPatch = {};

  const change: Change<Written> = {
    actor: ctx.actor,
    action: 'record.create',
    object: { kind: 'record', id },
    authorize: async () => checkPolicy(ctx, type, 'create'),
    validate: async (tx) => {
      const issues: ValidationIssue[] = [];
      if (hasId && (typeof id !== 'string' || !UUID.test(id))) {
        issues.push({ path: 'id', code: 'invalid_id' });
      } else if (hasId) {
        const taken = await tx.query(`select 1 from ${tableOf(type)} where id = $1::uuid`, [id]);
        if (taken.length > 0) issues.push({ path: 'id', code: 'id_taken' });
      }
      const result = validateValues(type, input.values ?? {}, 'create');
      issues.push(...result.issues);
      if (issues.length > 0) throw new ValidationError(issues);
      values = result.values;
    },
    apply: async (tx) => {
      const { cols, json, jsonColumn } = splitValues(type, values);
      const names = [
        'tenant_id',
        'id',
        'type_id',
        'owner_id',
        'created_at',
        'created_by',
        'updated_at',
        'updated_by',
        'version',
        jsonColumn,
      ];
      const marks = [
        '$1::uuid',
        '$2::uuid',
        '$3::uuid',
        '$4::uuid',
        'now()',
        '$4::uuid',
        'now()',
        '$4::uuid',
        '1',
        '$5::jsonb',
      ];
      const params: unknown[] = [tx.tenantId, id, type.id, ctx.actor.userId, JSON.stringify(json)];
      for (const c of cols) {
        params.push(c.value);
        names.push(c.column);
        marks.push(`$${params.length}::${c.cast}`);
      }
      let raw: (RawRow & Record<string, unknown>) | undefined;
      try {
        [raw] = await tx.query<RawRow & Record<string, unknown>>(
          `insert into ${tableOf(type)} as r (${names.join(', ')}) values (${marks.join(', ')})
           returning ${rowColumns(type)}`,
          params,
        );
      } catch (e) {
        if ((e as { code?: string }).code === '23505') {
          throw new ValidationError([{ path: 'id', code: 'id_taken' }]);
        }
        throw e;
      }
      if (!raw) throw new Error('record insert returned no row');
      const changes: Changes = {};
      for (const [field, value] of Object.entries(values)) changes[field] = [null, value];
      const row = toRow(type, raw, access);
      // The changes are listed in stored form; the row is what the caller may see.
      return { row, changes };
    },
    audit: (w) => ({ typeId: type.id, version: w.row.version, changes: asJson(w.changes) }),
    events: (w) => [
      {
        topic: 'record.created',
        payload: { typeId: type.id, id: w.row.id, version: w.row.version },
      },
    ],
  };
  return (await commitChange(ctx.db, change)).row;
}

/** Shared by `update` and `remove`: lock the record, ask the policy, check `expectedVersion`. */
function locked(ctx: StoreContext, type: RecordTypeDef, id: string, action: Action) {
  const state: { raw?: RawRow } = {};
  return {
    state,
    async authorize(tx: TenantWriteTx): Promise<void> {
      const raw = await lockRow(tx, type, id);
      if (!raw) throw new NotFoundError('record not found');
      state.raw = raw;
      checkPolicy(ctx, type, action);
    },
    /** The write that needs the stored version to be `expected`; conflict when it is not. */
    async write(
      tx: TenantWriteTx,
      expected: number,
      sets: string[],
      params: unknown[],
    ): Promise<RawRow> {
      const access = readAccess(ctx, type);
      const base = params.length;
      const [raw] = await tx.query<RawRow & Record<string, unknown>>(
        `update ${tableOf(type)} as r set ${sets.join(', ')}
         where r.type_id = $${base + 1}::uuid and r.id = $${base + 2}::uuid
           and r.deleted_at is null and r.version = $${base + 3}::int
         returning ${rowColumns(type)}`,
        [...params, type.id, id, expected],
      );
      if (!raw) {
        const current = state.raw as RawRow;
        throw new ConflictError(toRow(type, current, access));
      }
      return raw;
    },
  };
}

/** records.md §6.9. */
export async function update(
  ctx: StoreContext,
  typeId: string,
  id: string,
  input: UpdateInput,
): Promise<RecordRow> {
  const type = typeOf(ctx, typeId);
  const access = readAccess(ctx, type);
  const step = locked(ctx, type, id, 'update');
  let values: ValuesPatch = {};

  const change: Change<Written> = {
    actor: ctx.actor,
    action: 'record.update',
    object: { kind: 'record', id },
    authorize: (tx) => step.authorize(tx),
    validate: async () => {
      const issues = expectedVersionIssues(input.expectedVersion);
      const result = validateValues(type, input.values ?? {}, 'update');
      if (issues.length + result.issues.length > 0) {
        throw new ValidationError([...issues, ...result.issues]);
      }
      values = result.values;
    },
    apply: async (tx) => {
      const before = step.state.raw as RawRow;
      const { cols, json, jsonColumn } = splitValues(type, values);
      const params: unknown[] = [ctx.actor.userId];
      const sets = ['updated_at = now()', 'updated_by = $1::uuid', 'version = r.version + 1'];
      for (const c of cols) {
        params.push(c.value);
        sets.push(`${c.column} = $${params.length}::${c.cast}`);
      }
      if (Object.keys(json).length > 0) {
        params.push(JSON.stringify(json));
        sets.push(`${jsonColumn} = jsonb_strip_nulls(r.${jsonColumn} || $${params.length}::jsonb)`);
      }
      const raw = await step.write(tx, input.expectedVersion, sets, params);
      const old: Values = before.vals ?? {};
      const changes: Changes = {};
      for (const [field, value] of Object.entries(values)) {
        const was = old[field] ?? null;
        if (!sameValue(was, value)) changes[field] = [was, value];
      }
      return { row: toRow(type, raw, access), changes };
    },
    audit: (w) => ({ typeId: type.id, version: w.row.version, changes: asJson(w.changes) }),
    events: (w) => [
      {
        topic: 'record.updated',
        payload: { typeId: type.id, id: w.row.id, version: w.row.version },
      },
    ],
  };
  return (await commitChange(ctx.db, change)).row;
}

/** records.md §6.10: a soft delete under the version rule of `update`. */
export async function remove(
  ctx: StoreContext,
  typeId: string,
  id: string,
  input: RemoveInput,
): Promise<void> {
  const type = typeOf(ctx, typeId);
  const access = readAccess(ctx, type);
  const step = locked(ctx, type, id, 'delete');

  const change: Change<Written> = {
    actor: ctx.actor,
    action: 'record.delete',
    object: { kind: 'record', id },
    authorize: (tx) => step.authorize(tx),
    validate: async () => {
      const issues = expectedVersionIssues(input.expectedVersion);
      if (issues.length > 0) throw new ValidationError(issues);
    },
    apply: async (tx) => {
      const raw = await step.write(
        tx,
        input.expectedVersion,
        [
          'deleted_at = now()',
          'updated_at = now()',
          'updated_by = $1::uuid',
          'version = r.version + 1',
        ],
        [ctx.actor.userId],
      );
      return { row: toRow(type, raw, access), changes: {} };
    },
    audit: (w) => ({ typeId: type.id, version: w.row.version, changes: {} }),
    events: (w) => [
      {
        topic: 'record.deleted',
        payload: { typeId: type.id, id: w.row.id, version: w.row.version },
      },
    ],
  };
  await commitChange(ctx.db, change);
}
