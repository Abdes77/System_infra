// The two guards of the swap over the `guard` tables, called by themselves (track T15D, finding
// T15Dmerge8-M4): in a whole run an earlier check may refuse first, so a fault in one of them would show
// nowhere. `lockedGuardPrints` holds every row of the tenant in those tables, taken by id;
// `guardTableRewound` names the first table that is not exactly as it was.
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  closedInvoice,
  draftInvoice,
  newEntity,
  setTenant,
} from '../../../db/test/documents/support.ts';
import { guardTableRewound, lockedGuardPrints } from '../../src/restore/replay.ts';

const TABLES = ['rt_invoice', 'legal_entities', 'document_renders'];
const ROWS = { rt_invoice: 5, legal_entities: 1, document_renders: 0 } as Record<string, number>;
let tenantId = '';
/** The ids of the drafts in the order of the ids; they were written the other way round. */
let drafts: string[] = [];

/** A transaction of the admin role, as the swap's, for the tenant; rolled back. */
const asAdmin = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await setTenant(c, tenantId);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
const printsOf = (c: SqlRunner) =>
  lockedGuardPrints((text, params) => c.query(text, params ?? []), TABLES, tenantId);
const rewound = (
  c: SqlRunner,
  before: ReadonlyMap<string, string>,
  deleted: Record<string, number | null> = ROWS,
) =>
  guardTableRewound(
    (text, params) => c.query(text, params ?? []),
    before,
    (table) => deleted[table] as number | null,
    tenantId,
  );
/** The drafts nobody holds, by id. */
const free = (c: SqlRunner) =>
  c.query<{ id: string }>(
    `select id::text as id from tenant.rt_invoice
      where id = any($1::uuid[]) order by id for update skip locked`,
    [drafts],
  );

beforeAll(async () => {
  tenantId = (await createTestTenant()).tenantId;
  drafts = Array.from({ length: 4 }, () => newId()).sort();
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await setTenant(c, tenantId);
    // A new tenant may have a company already: only the ones of this file count.
    await c.query('delete from tenant.legal_entities where tenant_id = $1::uuid', [tenantId]);
    const entity = await newEntity(c, tenantId);
    for (const id of [...drafts].reverse()) await draftInvoice(c, tenantId, entity, { id });
    await closedInvoice(c, tenantId, entity);
    await c.query('commit');
  });
}, 30_000);
afterAll(async () => {
  await purgeTenant(tenantId);
});

describe('lockedGuardPrints', () => {
  it('holds every row of a table the role may change until its transaction ends', async () => {
    await asAdmin(async (c) => {
      const prints = await printsOf(c);
      expect([...prints.keys()]).toEqual(TABLES);
      for (const [table, print] of prints) expect(print.split(':')[0]).toBe(String(ROWS[table]));
      await asAdmin(async (other) => {
        expect(await free(other)).toEqual([]);
        await expect(
          other.query(
            'select 1 from tenant.legal_entities where tenant_id = $1 for update nowait',
            [tenantId],
          ),
        ).rejects.toMatchObject({ code: '55P03' });
      });
    });
    await asAdmin(async (other) => expect(await free(other)).toHaveLength(4));
  });

  it('takes them by id: one that is held keeps only the later ones free', async () => {
    await asAdmin(async (holder) => {
      await holder.query('select 1 from tenant.rt_invoice where id = $1::uuid for update', [
        drafts[1],
      ]);
      await asAdmin(async (c) => {
        await c.query(`set local lock_timeout = '3s'`);
        const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
        const taking = printsOf(c).then(
          () => null,
          (error: unknown) => error,
        );
        await asAdmin(async (other) => {
          for (let waits = false; !waits; ) {
            const [seen] = await other.query<{ waits: boolean }>(
              `select exists (select 1 from pg_locks where pid = $1 and not granted) as waits`,
              [own?.pid],
            );
            waits = seen?.waits === true;
          }
          expect((await free(other)).map((r) => r.id)).toEqual([drafts[2], drafts[3]]);
        });
        expect(await taking).toMatchObject({ code: '55P03' });
      });
    });
  }, 20_000);
});

describe('guardTableRewound', () => {
  it('names no table when each has the rows it had, and all of them were replaced', async () => {
    await asAdmin(async (c) => expect(await rewound(c, await printsOf(c))).toBeNull());
  });

  it('names the table of which the swap deleted another number of rows than there were', async () => {
    await asAdmin(async (c) => {
      const before = await printsOf(c);
      expect(await rewound(c, before, { ...ROWS, rt_invoice: 6 })).toBe('rt_invoice');
      expect(await rewound(c, before, { ...ROWS, legal_entities: 0 })).toBe('legal_entities');
    });
  });

  it('a table the swap did not write is compared by its rows alone', async () => {
    await asAdmin(async (c) => {
      const before = await printsOf(c);
      const left = { ...ROWS, rt_invoice: null };
      expect(await rewound(c, before, left)).toBeNull();
      await c.query(
        'update tenant.rt_invoice set version = version + 1 where tenant_id = $1::uuid and id = $2::uuid',
        [tenantId, drafts[0]],
      );
      expect(await rewound(c, before, left)).toBe('rt_invoice');
    });
  });

  it('names the table whose rows are other ones, though their number is the same', async () => {
    await asAdmin(async (c) => {
      const before = await printsOf(c);
      await c.query(
        'update tenant.rt_invoice set version = version + 1 where tenant_id = $1::uuid and id = $2::uuid',
        [tenantId, drafts[0]],
      );
      expect(await rewound(c, before)).toBe('rt_invoice');
    });
  });
});
