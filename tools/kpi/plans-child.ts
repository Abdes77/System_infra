// TOF1S07b: the child process of `tools/kpi/plans-offer.mjs`: `node --import tsx tools/kpi/plans-child.ts
// KOF1|KOF2`, with the environment of the tests pointed at the measurement's own database. It prints
// `KOF_RESULT {json}`, the raw times and numbers; the verdict is taken in offer-cost.mjs. The requests run
// in this process against the real app, so its caches are those of an API process.
import { performance } from 'node:perf_hooks';
import { getTenantDb, platformApi } from '../../packages/db/src/index.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { insertRawRecords, testRecordTable } from '../../packages/records/src/testing.ts';
import { publishedSchema } from '../../packages/server/src/binding/by-keys.ts';
import { liveRecordsOf } from '../../packages/server/src/limits/record-count.ts';
import { testApp } from '../../packages/server/src/testing.ts';
import { onKinds } from '../../packages/server/test/offers/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  STAGE,
  type Workspace,
} from '../../packages/server/test/procedures/support.ts';
import {
  KOF1_COMPANIES,
  KOF2_AT_ONCE,
  KOF2_LIMIT,
  KOF2_RECORDS,
  MIN_SAMPLES,
} from './offer-cost.mjs';

const WARM_UP = 100;

/** How long `work` takes, in milliseconds. */
async function timed(work: () => Promise<unknown>): Promise<number> {
  const from = performance.now();
  await work();
  return performance.now() - from;
}

/** Fills the company up to `n` live records with empty deals. */
async function fillTo(ws: Workspace, n: number): Promise<void> {
  const missing = n - (await liveRecordsOf(ws.tenantId)(n));
  const items = Array.from({ length: missing }, () => ({ values: {} }));
  await insertRawRecords(ws.db, DEAL, items, await publishedSchema(ws.tenantId));
}

const setLimits = (tenantId: string, limits: Record<string, number>) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set limits = excluded.limits`,
      [tenantId, JSON.stringify(limits)],
    ),
  );

async function kinds() {
  const offered = await crmWorkspace();
  const plain = await crmWorkspace();
  for (const ws of [offered, plain]) await fillTo(ws, 200);
  const offer = await onKinds(offered.tenantId, ['contact', 'task']);

  // The other companies: each on the running trial of that offer.
  const ids = await withConn('migrator', 'platform', async (c) => {
    const rows = await c.query<{ id: string }>(
      `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
       select gen_random_uuid(), 'Company ' || n, 'kof-' || n, t.region, t.database_id, t.plan_key
         from generate_series(1, $2::int) n, platform.tenants t where t.id = $1::uuid
       returning id::text as id`,
      [offered.tenantId, KOF1_COMPANIES - 2],
    );
    await c.query(
      `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id)
       select id, now() + interval '10 days', $2::uuid from platform.tenants
        where id = any($1::uuid[])`,
      [rows.map((row) => row.id), offer],
    );
    await c.query('analyze platform.tenants');
    await c.query('analyze platform.tenant_billing');
    return rows.map((row) => row.id);
  });

  const app = testApp();
  let notOk = 0;
  const list = (ws: Workspace) =>
    timed(async () => {
      const api = app.as(ws.members.admin.session, ws.host);
      const res = await api.call('records.list', { typeId: DEAL, limit: 50 });
      if (res.status !== 200) notOk += 1;
    });
  const withMs: number[] = [];
  const withoutMs: number[] = [];
  for (let n = 0; n < MIN_SAMPLES + WARM_UP; n++) {
    // Which of the two comes first changes, so neither always follows the other.
    const pair = n % 2 === 0 ? [offered, plain] : [plain, offered];
    for (const ws of pair) {
      const ms = await list(ws);
      if (n >= WARM_UP) (ws === offered ? withMs : withoutMs).push(ms);
    }
  }

  const api = platformApi();
  const readMs: number[] = [];
  for (let n = 0; n < MIN_SAMPLES + WARM_UP; n++) {
    const id = ids[(n * 7) % ids.length] as string;
    const ms = await timed(() => api.tenant_offer_kinds(id));
    if (n >= WARM_UP) readMs.push(ms);
  }
  return { withMs, withoutMs, readMs, notOk, companies: ids.length + 2 };
}

async function count() {
  const large = await crmWorkspace();
  await fillTo(large, KOF2_RECORDS);
  await getTenantDb(large.tenantId).read((tx) => tx.query('select 1'));
  await withConn('migrator', 'tenant', (c) => c.query(`analyze ${testRecordTable()}`));
  const live = liveRecordsOf(large.tenantId);
  let counted = 0;
  const countMs: number[] = [];
  for (let n = 0; n < MIN_SAMPLES + WARM_UP; n++) {
    const ms = await timed(async () => {
      counted = await live(KOF2_RECORDS + 1);
    });
    if (n >= WARM_UP) countMs.push(ms);
  }

  const small = await crmWorkspace();
  await setLimits(small.tenantId, { 'records.count': KOF2_LIMIT, 'limits.enforce_quotas': 1 });
  await fillTo(small, KOF2_LIMIT - 1);
  const app = testApp();
  const api = app.as(small.members.admin.session, small.host);
  const create = () =>
    api.call('records.create', { typeId: DEAL, values: { [NAME]: 'At once', [STAGE]: 'lead' } });
  const sent = await Promise.all(Array.from({ length: KOF2_AT_ONCE }, create));
  return {
    countMs,
    counted,
    made: sent.filter((res) => res.status === 200).length,
    refused: sent.filter((res) => res.status === 402).length,
    live: await liveRecordsOf(small.tenantId)(10_000),
    nextRefused: (await create()).status === 402,
  };
}

const log = console.log.bind(console);
// What the product logs for a limit it only counts is not this tool's output.
console.log = () => {};
try {
  const kpi = process.argv[2];
  if (kpi !== 'KOF1' && kpi !== 'KOF2') throw new Error(`unknown KPI "${kpi}"`);
  log(`KOF_RESULT ${JSON.stringify(await (kpi === 'KOF1' ? kinds() : count()))}`);
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
