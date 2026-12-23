// One tenant in two databases, for the tests that compare a restored copy with the live tenant
// (track TS6E): the live side is the shared test database, the copy a scratch database made from
// the run's template. Every tenant is the caller's own; the live rows are purged and the scratch
// database is dropped after the file.
import type { Row, TenantDb, TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, testRecordLayout, withConn } from '@erp/db/testing';
import { afterAll, beforeAll } from 'vitest';
import { tenantDbFor } from '../../../db/src/tenant-db.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import type { RecordTypeDef, SchemaView, TenantReader, Values } from '../../src/index.ts';
import { insertRawRecord } from '../../src/testing.ts';

export type Layout = 'legacy' | 'split';
/** How a record is on one side; null: the side has no such row. */
export type State = {
  version?: number;
  /** ISO time, up to microseconds. */
  updatedAt?: string;
  deleted?: boolean;
  values?: Values;
  ownerId?: string;
} | null;

export const CHANGED_AT = '2026-12-01T08:30:00.000Z';

/** The tenant's data in one of the two databases. */
export interface Side {
  db: TenantDb;
  /** Runs one statement in the tenant as the admin role and commits; `$n` are sent as text. */
  run(sql: string, params?: string[]): Promise<void>;
  /** Writes the row of a record as `state` says. */
  put(type: RecordTypeDef, id: string, state: State): Promise<void>;
  setLayout(layout: Layout): Promise<void>;
}

export interface TwoSides {
  tenantId: string;
  copy: Side;
  live: Side;
  /** One record as it is in the copy and live; answers its id. */
  put(type: RecordTypeDef, copy: State, live: State, id?: string): Promise<string>;
}

export interface TwoDatabases {
  /** A new tenant in both databases, each in the layout given (default: the run's). */
  tenant(layouts?: { copy?: Layout; live?: Layout }): Promise<TwoSides>;
  /** Gives the planner statistics of the record tables of the copy, which has none before. */
  analyzeCopy(): void;
}

/** Call once at the top level of a test file. */
export function twoDatabases(prefix: string, schema: SchemaView): TwoDatabases {
  const scratches = scratchDatabases(prefix);
  const tenants: string[] = [];
  let scratch: ScratchDb;
  beforeAll(async () => {
    scratch = await scratches.createMigrated();
  }, SCRATCH_TIMEOUT_MS);
  afterAll(async () => {
    for (const id of tenants) await purgeTenant(id);
  });

  const side = (
    db: TenantDb,
    run: Side['run'],
    env?: Record<string, string | undefined>,
  ): Side => ({
    db,
    run,
    setLayout: (layout) => setRecordStorage(db.tenantId, layout, env),
    async put(type, id, state) {
      if (state === null) return;
      const { version, updatedAt = CHANGED_AT, deleted, values = {}, ownerId } = state;
      await insertRawRecord(db, type.id, values, {
        schema,
        id,
        createdAt: CHANGED_AT,
        updatedAt,
        ...(version === undefined ? {} : { version }),
        ...(ownerId === undefined ? {} : { ownerId, createdBy: ownerId, updatedBy: ownerId }),
        ...(deleted ? { deletedAt: CHANGED_AT } : {}),
      });
      // `insertRawRecord` keeps milliseconds.
      if (/\.\d{4,}/.test(updatedAt)) {
        const { records } = await db.read(async (tx) => tx.storage);
        const json = records === 'split' ? 'tenant.records_v2' : 'tenant.records';
        await run(
          `update ${type.storage === 'json' ? json : `tenant."${type.table}"`}
              set updated_at = $1::text::timestamptz where id = $2::text::uuid`,
          [updatedAt, id],
        );
      }
    },
  });

  return {
    analyzeCopy: () => {
      scratch.psql('analyze tenant.records, tenant.records_v2, tenant.rt_sample');
    },
    async tenant(layouts = {}) {
      const { tenantId, subdomain, target } = await createTestTenant();
      tenants.push(tenantId);
      const live = side(tenantDbFor(tenantId, 'client'), (sql, params = []) =>
        withConn('admin', target, async (c) => {
          await c.query('begin');
          await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
          await c.query(sql, params);
          await c.query('commit');
        }),
      );

      // The scratch database holds the platform schema too: the tenant's row there names `main`.
      const owner = scratch.connect('migrator');
      await owner.unsafe(
        `insert into platform.plans (key, name) values ('t_compare', 'Testing')
         on conflict (key) do nothing`,
      );
      await owner.unsafe(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         select $1::text::uuid, $2, $2, 'active', d.region, d.id, 't_compare'
           from platform.databases d where d.id = 'main'`,
        [tenantId, subdomain],
      );
      await owner.end({ timeout: 5 });
      const admin = scratch.connect('admin');
      const copy = side(
        tenantDbFor(tenantId, 'client', scratch.env),
        async (sql, params = []) => {
          await admin.begin(async (tx) => {
            await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
            await tx.unsafe(sql, params);
          });
        },
        scratch.env,
      );

      await copy.setLayout(layouts.copy ?? testRecordLayout());
      if (layouts.live) await live.setLayout(layouts.live);
      return {
        tenantId,
        copy,
        live,
        async put(type, inCopy, inLive, id = newId()) {
          await copy.put(type, id, inCopy);
          await live.put(type, id, inLive);
          return id;
        },
      };
    },
  };
}

/** One statement on a table a reader ran, with what it answered and, when asked for, its plan. */
export interface Seen {
  text: string;
  rows: Row[];
  plan?: unknown;
}

/**
 * `reader`, noting every statement on a table in `seen`; with `explain` its plan too, made in the
 * same transaction just before it, so under the same settings.
 */
export const watched = (reader: TenantReader, seen: Seen[], explain = false): TenantReader => ({
  tenantId: reader.tenantId,
  read: (fn) =>
    reader.read((tx) => {
      const query = async (text: string, params: readonly unknown[] = []) => {
        if (!/\bfrom\b/.test(text)) return tx.query(text, params);
        const [plan] = explain ? await tx.query(`explain (format json) ${text}`, params) : [];
        const rows = await tx.query(text, params);
        seen.push({ text, rows, ...(plan ? { plan: plan['QUERY PLAN'] } : {}) });
        return rows;
      };
      return fn({ ...tx, query } as TenantReadTx);
    }),
});
