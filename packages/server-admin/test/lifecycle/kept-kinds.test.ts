// The four plain tables a deletion keeps, in one deletion (docs/DECISIONS.md, "T18L merge of main 4"): the
// chart of accounts (its columns by name, its years from the deletion) and the three books of prepaid
// advertising money (whole rows, their years as those of a posted document). Each is written, counted, named by the
// certificate and compared at the line; and a deletion that the release without the chart began to write
// ends with all four. What is special to each: ledger-accounts.test.ts and advertising.test.ts.
import { rmSync } from 'node:fs';
import { authDb, type SqlRunner, tenantIsOpen } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newAccount } from '../../../db/test/ledger/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import '../../src/index.ts';
import {
  createDeleteRunner,
  type DeleteRunnerOptions,
  removalBegun,
} from '../../src/lifecycle/delete.ts';
import { KEPT_ROWS_PASSES } from '../../src/lifecycle/kept-tables.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import {
  RETAINED_ON_DELETION,
  type RetainedTable,
  tableRowSource,
} from '../../src/lifecycle/retained.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  stubStores,
} from './delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
let stores: ReturnType<typeof stubStores>;
beforeAll(() => {
  stores = stubStores();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  for (const dir of [stores.objectsDir, stores.opsDir]) rmSync(dir, { recursive: true });
  await closeConnections();
  vi.resetModules();
});

type Row = Record<string, unknown>;
const TABLES = RETAINED_ON_DELETION.map((t) => t.table);
/** What main's release keeps: every table but the chart. */
const BEFORE = RETAINED_ON_DELETION.filter((t) => t.yearsFrom === 'books');

/** A closed tenant with `n` rows in each kept table, the money settled. */
async function withRows(label: string, n = 1): Promise<string> {
  const { tenantId } = await newTenant(label);
  await inTenant(tenantId, async (query) => {
    for (let i = 0; i < n; i += 1) {
      await newAccount({ query } as SqlRunner, tenantId, {});
      for (const table of ['ads_funds', 'ads_charges', 'ads_refunds']) {
        const row = { ...(tenantRows[table]?.(tenantId).row as Row) };
        // One first charge, then renewals of later months.
        if (row.period && i > 0) {
          Object.assign(row, { purpose: 'renewal', period: `2030-0${i + 1}` });
          row.through_month = row.period;
        }
        const names = Object.keys(row);
        await query(
          `insert into tenant.${table} (${names.join(', ')})
           values (${names.map((_, at) => `$${at + 1}`).join(', ')})`,
          Object.values(row),
        );
      }
    }
  });
  return tenantId;
}
const ask = async (tenantId: string) =>
  (await createOperation(tenantId, 'delete', { requestedBy: newId() })).id;
const runnerOf = (options: DeleteRunnerOptions = {}) =>
  createDeleteRunner({
    onlyTables: ['file_objects', ...TABLES],
    cancelSubscriptions: false,
    ...options,
  });

/** The rows of `entry` as the database holds them, of the columns that are kept. */
const heldOf = (tenantId: string, entry: RetainedTable): Promise<Map<string, Row>> =>
  inTenant(tenantId, async (query) => {
    const rows = await query(
      `select to_jsonb(a)::text as line from ${tableRowSource(entry).relation} a
        where a.tenant_id = $1::uuid`,
      [tenantId],
    );
    return new Map(
      rows.map(({ line }) => {
        const row = JSON.parse(String(line)) as Row;
        return [String(row.id), row];
      }),
    );
  });
const allHeld = async (tenantId: string) => {
  const out: Record<string, Map<string, Row>> = {};
  for (const entry of RETAINED_ON_DELETION) out[entry.kind] = await heldOf(tenantId, entry);
  return out;
};

/** The registered files of the kept tables: the rows of `pass` by kind and id, and the files. */
async function keptOf(tenantId: string, pass: number) {
  const kinds = new Set(RETAINED_ON_DELETION.map((t) => t.kind));
  const files = (await registered(tenantId)).filter((f) => kinds.has(f.kind));
  const rows: Record<string, Map<string, Row>> = {};
  for (const f of files.filter((one) => one.object_key.includes(`-rows-${pass}.`))) {
    const of = rows[f.kind] ?? new Map<string, Row>();
    rows[f.kind] = of;
    const lines = await retainedLines(f.object_key);
    expect(lines).toHaveLength(Number(f.rows));
    for (const line of lines) {
      expect(of.has(String(line.id)), `${f.kind} ${line.id} kept twice`).toBe(false);
      of.set(String(line.id), line);
    }
  }
  return { files, rows };
}

/** Every file of a kept table is in the certificate, with its rows and its hash. */
async function expectCertified(tenantId: string, files: Awaited<ReturnType<typeof registered>>) {
  const [certificate] = await withConn('migrator', 'platform', (c) =>
    c.query<{ retained: { key: string; rows: number; sha256: string }[] }>(
      'select retained from platform.deletion_certificates where tenant_id = $1::uuid',
      [tenantId],
    ),
  );
  for (const f of files) {
    expect(certificate?.retained.filter((r) => r.key === f.object_key)).toMatchObject([
      { rows: Number(f.rows), sha256: f.sha256 },
    ]);
  }
}

describe('the plain tables a deletion keeps, together', () => {
  it('are the four, each with a kind of its own that the database takes', async () => {
    expect(RETAINED_ON_DELETION.map((t) => [t.kind, t.yearsFrom, t.columns !== undefined])).toEqual(
      [
        ['ledgeraccounts', 'deletion', true],
        ['adsfunds', 'books', false],
        ['adscharges', 'books', false],
        ['adsrefunds', 'books', false],
      ],
    );
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query<{ def: string }>(
        `select pg_get_constraintdef(oid) as def from pg_constraint
          where conname = 'retained_archives_kind_check'`,
      ),
    );
    const taken = [...String(row?.def).matchAll(/'([a-z]+)'/g)].map((m) => String(m[1]));
    expect(taken.sort()).toEqual(
      ['audit', 'documents', 'documentfiles', ...RETAINED_ON_DELETION.map((t) => t.kind)].sort(),
    );
  });

  it('are written, counted and certified in one deletion, each with the years of its own kind', async () => {
    const tenantId = await withRows('kka', 2);
    const held = await allHeld(tenantId);
    const id = await ask(tenantId);
    const { state } = await quietly(() => runToEnd(id, { runner: runnerOf({ pageSize: 1 }) }));
    expect(state).toBe('done');
    const { files, rows } = await keptOf(tenantId, 1);
    expect(rows).toEqual(held);
    expect(Object.values(rows).map((r) => r.size)).toEqual([2, 2, 2, 2]);
    await expectCertified(tenantId, files);
    // The audit files besides: what the result counts is every line that is kept.
    const all = await registered(tenantId);
    expect((await operationRow(id))?.result).toMatchObject({
      retainedRows: all.reduce((n, f) => n + Number(f.rows), 0),
    });
    const year = new Date().getUTCFullYear();
    expect(new Set(files.map((f) => `${f.kind} ${f.expires_at}`))).toEqual(
      new Set([
        `ledgeraccounts ${year + 10}-01-01T00:00:00Z`,
        ...BEFORE.map((t) => `${t.kind} ${year + 9}-01-01T00:00:00Z`),
      ]),
    );
    expect(await allHeld(tenantId)).toEqual(
      Object.fromEntries(RETAINED_ON_DELETION.map((t) => [t.kind, new Map()])),
    );
  }, 60_000);

  it.each(TABLES.filter((t) => t !== 'ads_funds'))(
    'a row of %s that changes at the line has all four written again',
    async (table) => {
      const tenantId = await withRows('kkb');
      const first = await allHeld(tenantId);
      let last = first;
      let times = 0;
      const { state } = await quietly(async () =>
        runToEnd(await ask(tenantId), {
          runner: runnerOf({
            afterLine: async () => {
              times += 1;
              if (times > 1) return;
              await inTenant(tenantId, (query) =>
                query(
                  `update tenant.${table} set updated_at = now() + interval '1 second' where tenant_id = $1::uuid`,
                  [tenantId],
                ),
              );
              last = await allHeld(tenantId);
            },
          }),
        }),
      );
      expect([state, times]).toEqual(['done', 2]);
      expect(last).not.toEqual(first);
      expect((await keptOf(tenantId, 1)).rows).toEqual(first);
      const { rows, files } = await keptOf(tenantId, 2);
      expect(rows).toEqual(last);
      await expectCertified(tenantId, files);
    },
    60_000,
  );

  it.each([
    ['in the middle of a file', 1],
    ['between two files', 3],
  ])(
    'a deletion of the release without the chart, stopped %s, ends with all four',
    async (_where, saves) => {
      const tenantId = await withRows('kkc', 3);
      const held = await allHeld(tenantId);
      const id = await ask(tenantId);
      // It wrote its three tables, one row a page, and died at one of its saves.
      const old = runnerOf({ retainedTables: BEFORE, pageSize: 1 });
      const stopping = {
        ...old,
        run: ((operation, ctx) => {
          let left = saves;
          return old.run(operation, {
            ...ctx,
            checkpoint: async (cursor, progress) => {
              await ctx.checkpoint(cursor, progress);
              const run = (cursor.keep as { run?: { file?: { rows: number } | null } } | null)?.run;
              if (run?.file && run.file.rows > 0) left -= 1;
              if (left === 0 && (saves === 1 || run?.file === null)) throw new Error('test stop');
              if (left < 0) left = 0;
            },
          });
        }) as typeof old.run,
      };
      await quietly(() => runToEnd(id, { runner: stopping, maxRuns: 1 }));
      const stopped = (await operationRow(id))?.cursor as { phase: string; keep: Row };
      expect(stopped).toMatchObject({ phase: 'retain', keep: { pass: 1 } });
      expect((stopped.keep.run as { file: unknown }).file === null).toBe(saves !== 1);
      // That release did not note when it began.
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_operations set cursor = cursor #- '{keep,began}' where id = $1::uuid`,
          [id],
        ),
      );
      const { state } = await quietly(() => runToEnd(id, { runner: runnerOf() }));
      expect(state).toBe('done');
      expect((await keptOf(tenantId, 2)).rows).toEqual(held);
      await expectCertified(tenantId, (await keptOf(tenantId, 1)).files);
    },
    60_000,
  );

  it.each([1, KEPT_ROWS_PASSES])(
    'a deletion of the release without the chart that closed the tenant and died, after %s passes, writes all four and stays past its line',
    async (tries) => {
      const tenantId = await withRows('kkd', 2);
      const held = await allHeld(tenantId);
      const id = await ask(tenantId);
      // It died after the closing was committed and before it could note anything after it.
      const old = runnerOf({ retainedTables: BEFORE });
      const dying: typeof old = {
        ...old,
        run: (operation, ctx) =>
          old.run(operation, {
            ...ctx,
            checkpoint: async (cursor, progress) => {
              if (cursor.filesRemoved !== null) throw new Error('test stop');
              await ctx.checkpoint(cursor, progress);
            },
          }),
      };
      await quietly(() => runToEnd(id, { runner: dying, maxRuns: 1 }));
      expect(await tenantIsOpen(tenantId)).toBe(false);
      expect((await operationRow(id))?.cursor).toMatchObject({ phase: 'objects' });
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_operations
              set cursor = jsonb_set(cursor #- '{keep,began}', '{keep,tries}', to_jsonb($2::int))
            where id = $1::uuid`,
          [id, tries],
        ),
      );
      // Reopened now, the tenant could never be written again: staff must go on being refused.
      const begun: boolean[] = [];
      const { state } = await quietly(() =>
        runToEnd(id, {
          runner: runnerOf({
            afterPhase: async (next) => {
              if (next === 'documents') begun.push(await removalBegun(tenantId, authDb('admin')));
            },
          }),
        }),
      );
      expect([state, begun]).toEqual(['done', [true]]);
      const { rows, files } = await keptOf(tenantId, 2);
      expect(rows).toEqual(held);
      await expectCertified(tenantId, files);
    },
    60_000,
  );

  it('a tenant with rows of one kind only has files of that kind only, the others none', async () => {
    const { tenantId } = await newTenant('kke');
    await inTenant(tenantId, (query) => newAccount({ query } as SqlRunner, tenantId, {}));
    const id = await ask(tenantId);
    const { state } = await quietly(() => runToEnd(id, { runner: runnerOf() }));
    expect(state).toBe('done');
    const { files } = await keptOf(tenantId, 1);
    expect(files.map((f) => [f.kind, Number(f.rows)])).toEqual([['ledgeraccounts', 1]]);
    await expectCertified(tenantId, files);
  }, 60_000);

  it('an entry whose years count from something else is a TypeError', () => {
    const [entry] = RETAINED_ON_DELETION as [RetainedTable];
    for (const yearsFrom of ['book', '', null, true, ['books', 'deletion']]) {
      expect(() => tableRowSource({ ...entry, yearsFrom } as unknown as RetainedTable)).toThrow(
        TypeError,
      );
    }
  });
});
