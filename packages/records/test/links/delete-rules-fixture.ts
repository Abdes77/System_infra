// What the tests of the delete rules share (step T03S07; design part 03, D9): the sample schema
// with link fields of every rule on both types, the owner's view of the tenant tables, and a loop
// that applies the rules after a delete the way the job `records.links.apply` does, following
// every `record.deleted` a cascade emits.

import { type Change, commitChange, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { testRecordTable } from '@erp/records/testing';
import {
  applyDeleteRules,
  type FieldDef,
  type RecordTypeDef,
  type SchemaView,
} from '../../src/index.ts';
import { sampleSchema } from '../../src/testing.ts';

export const STORAGES = ['json', 'table'] as const;
export type Storage = (typeof STORAGES)[number];

// Without `indexed` flags, also with `SAMPLE_FORCE_INDEXED=1` (`pnpm test:contract:indexed`): the
// tests flag the fields they need and count the index entries.
const base: SchemaView = {
  types: sampleSchema().types.map((t) => ({
    ...t,
    fields: t.fields.map(({ indexed: _indexed, ...f }) => f),
  })),
};
export const typeIn = (schema: SchemaView, storage: Storage): RecordTypeDef => {
  const found = schema.types.find((t) => t.storage === storage);
  if (!found) throw new Error(`no ${storage} sample type`);
  return found;
};
/** The target of the link fields `many`, `owner` and `owners`: the `json` sample type. */
export const TARGET_ID = typeIn(base, 'json').id;
const ADDED = {
  json: { many: newId(), owner: newId(), owners: newId(), guard: newId() },
  table: { many: newId(), owner: newId(), owners: newId(), guard: newId() },
};

/**
 * The sample schema with four link fields more on each type. Pointing at the `json` type:
 * `many` (`multiReference`, default rule `clear`), `owner` (`reference`, `cascade`) and `owners`
 * (`multiReference`, `cascade`); the sample field `reference` has the default rule `clear`.
 * `guard` (`reference`, `block`) points at the type itself.
 */
export function ruleSchema(): SchemaView {
  return {
    types: base.types.map((t) => {
      const ids = ADDED[t.storage];
      const extra: FieldDef[] = [
        { id: ids.many, key: 'many', type: 'multiReference', targetTypeId: TARGET_ID },
        {
          id: ids.owner,
          key: 'owner',
          type: 'reference',
          targetTypeId: TARGET_ID,
          onDelete: 'cascade',
        },
        {
          id: ids.owners,
          key: 'owners',
          type: 'multiReference',
          targetTypeId: TARGET_ID,
          onDelete: 'cascade',
        },
        { id: ids.guard, key: 'guard', type: 'reference', targetTypeId: t.id, onDelete: 'block' },
      ];
      return { ...t, fields: [...t.fields, ...extra] };
    }),
  };
}

export const fieldOf = (t: RecordTypeDef, key: string): string => {
  const field = t.fields.find((x) => x.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
/** Values keyed by field key, as values keyed by field id. */
export const byId = (t: RecordTypeDef, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(t, k), v])) as never;

/** Runs `sql` in the tenant as the table owner would, under its row security, and commits. */
export const asOwner = <T>(tenant: TestTenant, sql: string, params: unknown[] = []): Promise<T[]> =>
  withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/** The stored `deleted_at`, `version` and values of a record, whatever its state. */
export const storedRow = async (tenant: TestTenant, type: RecordTypeDef, id: string) => {
  const table = type.storage === 'json' ? testRecordTable() : `tenant."${type.table}"`;
  const [row] = await asOwner<{ deleted: boolean; version: number; updated_by: string | null }>(
    tenant,
    `select deleted_at is not null as deleted, version, updated_by::text as updated_by
     from ${table} where type_id = $1::uuid and id = $2::uuid`,
    [type.id, id],
  );
  return row;
};

export interface DrainResult {
  /** The calls of `applyDeleteRules`, over every deleted record. */
  calls: number;
  /** The pointing records the calls handled. */
  handled: number;
  /** The record ids deleted by a cascade, in order. */
  deleted: string[];
  /** The topics of every committed system write, in order. */
  topics: string[];
}

/**
 * Applies the delete rules after the delete of record `id` of `typeId` in pages of `limit`, then
 * after every delete a cascade made, as the job does for each `record.deleted`. `before` runs
 * before each commit (a test changes a record there).
 */
export async function drainRules(
  db: TenantDb,
  schema: SchemaView,
  start: { typeId: string; id: string },
  options: {
    limit?: number;
    requestId?: string;
    before?: (change: Change<unknown>) => Promise<void>;
  } = {},
): Promise<DrainResult> {
  const out: DrainResult = { calls: 0, handled: 0, deleted: [], topics: [] };
  const queue = [start];
  const commit = async <T>(change: Change<T>): Promise<T> => {
    await options.before?.(change as Change<unknown>);
    const result = await commitChange(db, change);
    for (const event of change.events(result)) {
      out.topics.push(event.topic);
      if (event.topic === 'record.deleted') {
        const p = event.payload as { typeId: string; id: string };
        out.deleted.push(p.id);
        queue.push({ typeId: p.typeId, id: p.id });
      }
    }
    return result;
  };
  for (let next = queue.shift(); next; next = queue.shift()) {
    for (;;) {
      const done = await applyDeleteRules(
        { db, schema, commit, ...(options.requestId ? { requestId: options.requestId } : {}) },
        { typeId: next.typeId, recordId: next.id, limit: options.limit ?? 200 },
      );
      out.calls++;
      out.handled += done.handled;
      if (!done.more) break;
      if (out.calls > 500) throw new Error('drainRules: the rules did not end');
    }
  }
  return out;
}
