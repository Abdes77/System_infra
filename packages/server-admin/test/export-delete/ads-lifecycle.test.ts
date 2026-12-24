// The automatic deletion of a tenant with managed advertising accounts (track TADM, migrations
// tenant/4120 and platform/4121 to 4123), by the lifecycle runner in all its phases: stopped after
// each one, in the last one by a failure at the end of its transaction, and run again to the end. The tenant's own rows
// go in the batches of the phase `purge` (the deposits too, which no app role may delete), its
// places, tasks and invoice lines in the phase `platform`, all of them or none; the ids of its
// accounts stay blocked and watched, and nothing of a second tenant changes. The accounts are at
// meta, where no other file looks over a whole platform.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import { fingerprint, rowCounts, tenantTables } from '../../../db/test/lifecycle/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import {
  AUTOMATIC_REASON,
  createDeleteRunner,
  type DeletePhase,
} from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  runToEnd,
  stubStores,
} from '../lifecycle/delete-support.ts';

const RUN = newId().slice(-12);
/** Long ago, so that no file that counts who waits or what was charged meets these rows. */
const T0 = '2020-02-01T10:00:00.000Z';
const ADS_ROWS = {
  ads_account_requests: 3,
  ads_advertisers: 1,
  ads_balances: 2,
  ads_deposits: 5,
};
const ADS_TABLES = Object.keys(ADS_ROWS);

const made: string[] = [];
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

beforeAll(() => {
  stubStores();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  // A slot with an account id is never deleted, and the test database lives on.
  await sql(
    `with s as (delete from platform.ads_slots
                 where external_id like '%-' || $1 or tenant_id = any($2::uuid[])),
          t as (delete from platform.ads_tasks where subject like '%-' || $1)
     delete from platform.ads_invoice_lines where external_id like '%-' || $1`,
    [RUN, made],
  );
});

interface Customer {
  tenantId: string;
  /** The platform's ids of the account it has and of the one it gave back. */
  used: string;
  freed: string;
}

/** A tenant closed 40 days ago with rows in every table of managed advertising. */
async function customer(label: string): Promise<Customer> {
  const { tenantId } = await newTenant(`adl${label}`);
  made.push(tenantId);
  await sql(
    `update platform.tenants set closed_at = now() - interval '40 days' where id = $1::uuid`,
    [tenantId],
  );
  await inTenant(tenantId, async (q) => {
    for (const [table, n] of Object.entries(ADS_ROWS)) {
      for (let i = 0; i < n; i++) {
        const row = tenantRows[table]?.(tenantId).row ?? {};
        if ('platform' in row) row.platform = ['google', 'meta', 'tiktok'][i] ?? null;
        const { text, params } = insertSql(table, row);
        await q(text, params);
      }
    }
  });
  const c = { tenantId, used: `used${label}-${RUN}`, freed: `freed${label}-${RUN}` };
  await sql(
    `insert into platform.ads_slots
       (id, platform, tenant_id, state, asked_at, seen_at, taken_at, freed_at, closed_at, external_id)
     values ($2::uuid, 'microsoft', $1::uuid, 'waiting', $6, $6, null, null, null, null),
            ($3::uuid, 'google', $1::uuid, 'held', $6, $6, $6, null, null, null),
            ($4::uuid, 'meta', $1::uuid, 'used', $6, $6, $6, null, null, $7),
            ($5::uuid, 'meta', $1::uuid, 'freed', $6, $6, $6, $6, $6, $8)`,
    [tenantId, newId(), newId(), newId(), newId(), T0, c.used, c.freed],
  );
  await sql(
    `insert into platform.ads_tasks
       (id, tenant_id, platform, "for", code, subject, state, opened_at, last_at, done_at)
     values ($2::uuid, $1::uuid, 'meta', 'staff', 'close_by_hand', $4, 'open', $5, $5, null),
            ($3::uuid, $1::uuid, 'meta', 'tenant', 'verification', $4, 'done', $5, $5, $5)`,
    [tenantId, newId(), newId(), c.used, T0],
  );
  await sql(
    `insert into platform.ads_invoice_lines
       (platform, month, external_id, tenant_id, invoiced_minor, tax_minor, currency, set_by)
     values ('meta', '2020-02', $2, $1::uuid, 100, 20, 'EUR', $3::uuid)`,
    [tenantId, c.used, newId()],
  );
  return c;
}

/** The platform's rows about the customer, by its tenant id and by its accounts. */
const platformRows = async (c: Customer) =>
  Object.fromEntries(
    await Promise.all(
      [
        ['slots', 'ads_slots', 'external_id'],
        ['tasks', 'ads_tasks', 'subject'],
        ['lines', 'ads_invoice_lines', 'external_id'],
      ].map(async ([name, table, id]) => [
        name,
        (
          await sql(
            `select x::text as r from platform.${table} x
              where x.tenant_id = $1::uuid or x.${id} = any($2::text[]) order by 1`,
            [c.tenantId, [c.used, c.freed]],
          )
        ).map((r) => String(r.r)),
      ]),
    ),
  ) as Record<'slots' | 'tasks' | 'lines', string[]>;

it('an automatic deletion, stopped after every phase and inside the last transaction, removes the rows of managed advertising and keeps only the ids of the accounts', async () => {
  const [a, b] = [await customer('a'), await customer('b')];
  const tables = (await tenantTables('tenant')).filter((t) => ADS_TABLES.includes(t.name));
  expect(tables).toHaveLength(ADS_TABLES.length);
  const ofB = async () => [await fingerprint('tenant', b.tenantId, tables), await platformRows(b)];
  const [bBefore, aBefore] = [await ofB(), await platformRows(a)];
  expect([aBefore.slots.length, aBefore.tasks.length, aBefore.lines.length]).toEqual([4, 2, 1]);

  const op = await createOperation(a.tenantId, 'delete', { reason: AUTOMATIC_REASON });
  await sql(
    `update platform.tenant_operations set notice_sent_at = now() - interval '8 days'
      where id = $1::uuid`,
    [op.id],
  );
  const stops: DeletePhase[] = [];
  const seen: { phase: unknown; rows: number; platform: unknown }[] = [];
  const runner = createDeleteRunner({
    batchSize: 2,
    onlyTables: ADS_TABLES,
    async afterPhase(next) {
      if (stops.includes(next)) return;
      stops.push(next);
      // The last stop is inside the last transaction: the certificate cannot be written, at its end.
      // (Five throws in a row would end the operation as failed.)
      if (next === 'platform') {
        await sql(
          `insert into platform.deletion_certificates
             (tenant_id, operation_id, name, subdomain, deleted_at, rows, files_removed, retained)
           values ($1::uuid, $2::uuid, 'planted', 'planted', now(), '{}', 0, '[]')`,
          [a.tenantId, op.id],
        );
        return;
      }
      throw new Error(`test stop before ${next}`);
    },
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { state } = await runToEnd(op.id, {
    runner,
    async between() {
      const counts = await rowCounts('tenant', a.tenantId, ADS_TABLES);
      const phase = (await operationRow(op.id))?.progress.phase;
      seen.push({
        phase,
        rows: Object.values(counts).reduce((x, y) => x + y, 0),
        platform: await platformRows(a),
      });
      if (phase === 'platform') {
        await sql('delete from platform.deletion_certificates where tenant_id = $1::uuid', [
          a.tenantId,
        ]);
      }
    },
  });
  vi.mocked(console.error).mockRestore();
  expect(state).toBe('done');
  expect(stops).toEqual(['retain', 'objects', 'purge', 'platform']);
  // Nothing goes before `purge`, only the tenant's own rows in it, and what the platform holds goes
  // with the last transaction or not at all.
  expect(seen).toEqual(
    [
      ['retain', 11],
      ['objects', 11],
      ['purge', 11],
      ['platform', 0],
    ].map(([phase, rows]) => ({ phase, rows, platform: aBefore })),
  );

  const [certificate] = await sql(
    'select rows from platform.deletion_certificates where tenant_id = $1::uuid',
    [a.tenantId],
  );
  expect(certificate?.rows).toMatchObject(ADS_ROWS);
  expect(await sql('select 1 from platform.tenants where id = $1::uuid', [a.tenantId])).toEqual([]);
  const left = await platformRows(a);
  expect([left.tasks, left.lines]).toEqual([[], []]);
  expect(
    await sql(
      `select s.external_id, s.tenant_id, s.state, s.closed_at is not null as closed,
              exists (select 1 from platform.ads_slots_watched w where w.slot_id = s.id) as watched
         from platform.ads_slots s
        where s.tenant_id = $1::uuid or s.external_id = any($2::text[]) order by 1`,
      [a.tenantId, [a.used, a.freed]],
    ),
  ).toEqual([
    { external_id: a.freed, tenant_id: null, state: 'freed', closed: true, watched: true },
    { external_id: a.used, tenant_id: null, state: 'used', closed: true, watched: true },
  ]);
  expect(await ofB()).toEqual(bBefore);
}, 30_000);
