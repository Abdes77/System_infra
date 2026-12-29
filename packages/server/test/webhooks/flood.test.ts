// A bulk import of 1,000 records in a workspace with two endpoints: the import sends the database as
// many statements as without endpoints and leaves one event per record, nothing else; a
// fan-out is a short run of one event, however large the import was, that adds one delivery with its
// job per endpoint. Of the 1,000 events the last 100 are fanned out here: each run is alike.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature } from '@erp/db/testing';
import { jobByName } from '@erp/jobs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RECORDS_IMPORT_JOB, runImport } from '../../src/jobs/records-import.ts';
import { testApp } from '../../src/testing.ts';
import { WEBHOOKS_FANOUT_JOB } from '../../src/webhooks/events.ts';
import { DEAL } from '../procedures/support.ts';
import { ownerRows } from '../procedures/webhooks-support.ts';
import { countStatements } from '../support/statements.ts';
import {
  clearEndpoints,
  type DeliverBench,
  deliverBench,
  jobContext,
  runDirectly,
} from './support.ts';

const ROWS = 1000;
/** The imports they come in, run side by side to save time. */
const IMPORTS = 4;
/** The events that are fanned out. */
const FANNED_OUT = 100;
/** The rows of the two imports whose statements are compared. */
const COMPARED = 25;
/** Runs side by side; a workspace may use four database places at once. */
const SIDE_BY_SIDE = 4;
let b: DeliverBench;

beforeAll(async () => {
  b = await deliverBench();
  await grantTenantFeature(b.ws.tenantId, 'records.csv');
}, 60_000);

afterAll(async () => {
  await b?.close();
}, 30_000);

/** Stores an import of `rows` deals, as a person starts one; answers its id. */
async function start(rows: number): Promise<string> {
  const lines = Array.from({ length: rows }, (_, i) => `Flood ${i},lead\r\n`).join('');
  const res = await testApp()
    .as(b.ws.members.admin.session, b.ws.host)
    .call('records.importStart', { typeId: DEAL, mode: 'create', csv: `name,stage\r\n${lines}` });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { importId: string }).importId;
}
/** One run of the import's job. */
const importRun = (importId: string) => {
  const event = {
    id: newId(),
    topic: `job.${RECORDS_IMPORT_JOB}`,
    payload: { importId },
    createdAt: new Date(),
  };
  // The time a slice may take is not what is tested: the clock stands still.
  return runImport(jobContext(getTenantDb(b.ws.tenantId), RECORDS_IMPORT_JOB, event), {
    clock: () => 0,
  });
};
/** Runs `work` for every item, `SIDE_BY_SIDE` at a time; answers the longest one in ms. */
async function each<T>(items: readonly T[], work: (item: T) => Promise<unknown>): Promise<number> {
  let next = 0;
  let longest = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next] as T;
      next += 1;
      const began = performance.now();
      await work(item);
      longest = Math.max(longest, performance.now() - began);
    }
  };
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, worker));
  return longest;
}

it('leaves the saves as they are, and each run short', async () => {
  const counted = async () => {
    const importId = await start(COMPARED);
    return countStatements(async () => {
      expect(await importRun(importId)).toBeUndefined();
    });
  };
  await counted();
  const without = await counted();
  const endpoints = [await b.endpoint(), await b.endpoint({ typeIds: [DEAL] })];
  const withTwo = await counted();
  process.stdout.write(`webhooks import statements=${withTwo} without=${without}\n`);
  expect(without).toBeGreaterThan(COMPARED);
  expect(withTwo).toBe(without);

  const since = new Date();
  const imports: string[] = [];
  for (let i = 0; i < IMPORTS; i += 1) imports.push(await start(ROWS / IMPORTS));
  await each(imports, async (importId) => expect(await importRun(importId)).toBeUndefined());
  const events = await ownerRows(
    b.db,
    `select id::text as id, payload, created_at from
       (select * from tenant.outbox union all select * from tenant.outbox_v2) o
      where tenant_id = $1::uuid and topic = 'record.created' and created_at >= $2::timestamptz
      order by created_at, id`,
    [since],
  );
  expect(events).toHaveLength(ROWS);
  const none = await ownerRows(
    b.db,
    'select 1 from tenant.webhook_deliveries where tenant_id = $1::uuid',
  );
  expect(none).toEqual([]);

  const fanout = jobByName(WEBHOOKS_FANOUT_JOB);
  const longest = await each(events.slice(-FANNED_OUT), async (e) => {
    const event = {
      id: e.id as string,
      topic: 'record.created',
      payload: e.payload as { id: string },
      createdAt: new Date(e.created_at as string),
    };
    await fanout?.handler(jobContext(b.db, WEBHOOKS_FANOUT_JOB, event));
  });
  // A run may take 20 seconds; one event is two rows and two jobs however large the import was.
  expect(longest).toBeLessThan(2_000);
  const made = await ownerRows(
    b.db,
    `select d.id::text as id, d.outbox_id::text as job, d.endpoint_id::text as endpoint_id,
            d.status, d.next_at is not null as timed,
            exists (select 1 from
              (select * from tenant.outbox union all select * from tenant.outbox_v2) o
               where o.tenant_id = d.tenant_id and o.id = d.outbox_id
                 and o.payload->>'deliveryId' = d.id::text) as has_job
       from tenant.webhook_deliveries d where d.tenant_id = $1::uuid`,
  );
  expect(made).toHaveLength(2 * FANNED_OUT);
  for (const id of endpoints) {
    expect(made.filter((d) => d.endpoint_id === id)).toHaveLength(FANNED_OUT);
  }
  expect(made.every((d) => d.status === 'queued' && d.timed && d.has_job)).toBe(true);

  // The first of the backlog go out, one call each.
  const some = made.slice(0, 20);
  await each(some, (d) => runDirectly(b.db, d.job as string, { deliveryId: d.id as string }));
  expect(b.receiver.received).toHaveLength(some.length);
  expect(b.receiver.received.every((r) => r.verified)).toBe(true);
  await clearEndpoints(b.db);
}, 20_000);
