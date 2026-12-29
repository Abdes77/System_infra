// The KL3 and KL4 harness (docs/design/part-11.md section 9; track T11F) on database `erp_perf`,
// run by `pnpm kpi:lifecycle` (tools/kpi/lifecycle.mjs), which seeds and removes the tenants and
// judges the result lines. Started with the hook that times the database driver:
//   node --import tsx --import ./tools/perf/lifecycle-hooks.mjs tools/perf/lifecycle-run.ts <mode>
//
// kl3 <subdomain>  closes that tenant and deletes it through its `delete` operation: ticks of 20 s
//     (`runLifecycleTick`, which leaves the operation 15 s) one after the other, while the K3 list
//     page (page 1 and page 21 in turn, as tools/perf/k3-run.ts reads them) is read on the K3
//     tenant without pause, by one reader in this same process. Every transaction and statement
//     the deletion sends is timed in the driver. Then checks that nothing of the tenant is left
//     and that its certificate counts its records. Prints `KL3_RESULT {json}`.
// kl4 [<subdomain>]  exports the K3 tenant (or that one) through its `export` operation, each slice
//     in a tick of 20 s of its own (15 s for the slice) and in a child process of its own, as the
//     cron route may run it, so a slice's peak memory is its own: the highest resident memory from
//     its start to its end, less what the process held when the slice began. Then reads the file
//     back: the manifest's counts and the lines of the entries against the rows in the database.
//     Prints `KL4_RESULT {json}` and removes the file.
// kl4-slice <operation id> <tenant id>  one such slice; prints `KL4_SLICE {json}`.
//
// The ticks run the operation's slice only (no hourly part, no archive slice): those would write
// rows of other tenants into the K3 data set. Files go to the folder `OPS_DIR` names, never to a
// bucket. Exits 1 with the reason and without a result line when it could not measure.
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import { newId } from '../../packages/db/src/id.ts';
import { authDb, getTenantDb, TRANSIENT_TABLES } from '../../packages/db/src/index.ts';
import { buildAccessPolicy } from '../../packages/permissions/src/index.ts';
import { createRecordStore } from '../../packages/records/src/index.ts';
import { exportAuthRows } from '../../packages/server-admin/src/auth/tenant-data.ts';
import {
  createDeleteRunner,
  type DeletePhase,
} from '../../packages/server-admin/src/lifecycle/delete.ts';
import {
  DERIVED_TABLES,
  exportKeyOf,
  exportRunner,
  PLATFORM_TABLES,
} from '../../packages/server-admin/src/lifecycle/export.ts';
import {
  createOperation,
  getOperation,
  type LifecycleRunner,
  type OperationKind,
} from '../../packages/server-admin/src/lifecycle/operations.ts';
import { runLifecycleTick } from '../../packages/server-admin/src/lifecycle/tick.ts';
import { literal, psql } from '../db/lib.mjs';
import { isMain } from '../kpi/lib.mjs';
import { OPERATION_REASON } from '../kpi/lifecycle.mjs';
import { takeTimings } from './lifecycle-postgres.mjs';
import {
  INDEXED_KEYS,
  indexReadiness,
  K3_CURSORS,
  K3_PAGE_SIZE,
  k3ListQuery,
  k3ReadCondition,
  type PerfState,
  perfEnv,
  readMarker,
  schemaOf,
  usePerfEnv,
  warmDataSet,
} from './model.ts';

/** The budget of a tick: the operation's slice gets three quarters of it, 15 s. */
export const TICK_BUDGET_MS = 20_000;
/** More slices than any of these operations takes: a run that goes on for ever stops here. */
const MAX_SLICES = 500;
/** List pages read before the deletion begins: the reading to compare with. */
const ALONE_RUNS = 100;
const WARMUP = 5;
const SAMPLE_MS = 20;

const DB = 'erp_perf';
const root = join(fileURLToPath(import.meta.url), '..', '..', '..');
const round = (n: number): number => Math.round(n * 10) / 10;
const mb = (bytes: number): number => round(bytes / 1024 / 1024);

/** Variables that would send the operations to an outside service: this harness reaches none. */
const OUTSIDE = /^(OPS_S3_|FILES_S3_|NEON_|STRIPE_|VANYRE_AWS_|SENTRY_)/;

async function perfState(): Promise<PerfState> {
  for (const name of Object.keys(process.env)) if (OUTSIDE.test(name)) delete process.env[name];
  usePerfEnv();
  if (!process.env.OPS_DIR || !process.env.FILES_DIR) {
    throw new Error('OPS_DIR and FILES_DIR must name the folders of this run');
  }
  const state = await readMarker();
  if (!state) throw new Error('the K3 data set is not seeded (no marker row in erp_perf)');
  return state;
}

function tenantIdOf(subdomain: string): string {
  const id = psql(`select id::text from platform.tenants where subdomain = ${literal(subdomain)}`, {
    db: DB,
  });
  if (!id) throw new Error(`no tenant ${subdomain} in ${DB}: seed it first`);
  return id;
}

/** One tick of the operation of `tenantId` alone, with `runner` for its kind; throws on an error. */
async function tick(tenantId: string, kind: OperationKind, runner: LifecycleRunner) {
  const summary = await runLifecycleTick({
    budgetMs: TICK_BUDGET_MS,
    seams: { tenantIds: [tenantId], runners: { [kind]: runner }, hourly: {}, perTick: [] },
  });
  const outcome = summary.operation?.outcome;
  if (Object.keys(summary.errors).length > 0) {
    throw new Error(`a tick failed: ${JSON.stringify(summary.errors)}`);
  }
  if (outcome !== 'more' && outcome !== 'done') {
    throw new Error(`the ${kind} operation answered ${outcome ?? 'nothing'}`);
  }
  return { outcome, elapsedMs: summary.elapsedMs };
}

// ---------- KL3 ----------

interface Times {
  p95Ms: number;
  maxMs: number;
  runs: number;
}

function timesOf(ms: number[]): Times {
  const sorted = [...ms].sort((a, b) => a - b);
  const p95 = sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? Number.NaN;
  return { p95Ms: round(p95), maxMs: round(sorted.at(-1) ?? Number.NaN), runs: ms.length };
}

/** The reader of the K3 list pages, as K3 reads them; `read` answers the time of the next page. */
async function listReader(state: PerfState) {
  const userId = state.userIds[0] as string;
  const policy = buildAccessPolicy(
    [
      {
        id: newId(),
        grants: {},
        rules: { [state.typeId]: { read: { allow: true, when: k3ReadCondition(state) } } },
      },
    ],
    { id: userId },
  );
  const store = createRecordStore({
    db: getTenantDb(state.bigTenantId, 'client'),
    schema: schemaOf(state),
    policy,
    actor: { userId, staffId: null, requestId: 'kl3' },
  });
  const base = k3ListQuery(state);
  let cursor = (await store.list(base)).nextCursor;
  for (let i = 0; i < K3_CURSORS && cursor; i++) {
    cursor = (await store.list({ ...base, cursor })).nextCursor;
  }
  if (!cursor) throw new Error(`the filtered list has fewer than ${K3_CURSORS + 1} pages`);
  const pages = [
    ['page 1', base],
    [`page ${K3_CURSORS + 1}`, { ...base, cursor }],
  ] as const;
  let turn = 0;
  return {
    async read(into: Record<string, number[]>): Promise<void> {
      const [name, query] = pages[turn++ % pages.length] as (typeof pages)[number];
      const from = performance.now();
      const { rows } = await store.list(query);
      const ms = performance.now() - from;
      if (rows.length !== K3_PAGE_SIZE) {
        throw new Error(`${name} returned ${rows.length} rows, not ${K3_PAGE_SIZE}`);
      }
      into[name] = [...(into[name] ?? []), ms];
    },
  };
}

const eachTimes = (ms: Record<string, number[]>): Record<string, Times> =>
  Object.fromEntries(Object.entries(ms).map(([name, list]) => [name, timesOf(list)]));

interface PhaseTimes {
  ms: number;
  /** Transactions and statements sent outside one (each a transaction of its own). */
  transactions: number;
  maxMs: number;
}

/** The rows of the tenant left in the split tables, its state row and its platform row. */
function leftOf(tenantId: string): number {
  const id = literal(tenantId);
  return Number(
    psql(
      `select (select count(*) from tenant.records_v2 where tenant_id = ${id})
            + (select count(*) from tenant.record_index_v2 where tenant_id = ${id})
            + (select count(*) from tenant.record_index_fields where tenant_id = ${id})
            + (select count(*) from tenant.storage_state where tenant_id = ${id})
            + (select count(*) from platform.tenants where id = ${id})`,
      { db: DB },
    ),
  );
}

async function kl3(subdomain: string): Promise<void> {
  const state = await perfState();
  const tenantId = tenantIdOf(subdomain);
  const id = literal(tenantId);
  const records = Number(
    psql(`select count(*) from tenant.records_v2 where tenant_id = ${id}`, { db: DB }),
  );
  const readiness = await indexReadiness(state);
  await warmDataSet(readiness.tables, state.bigTenantId);
  const reader = await listReader(state);
  const alone: Record<string, number[]> = {};
  for (let i = 0; i < WARMUP; i++) await reader.read({});
  for (let i = 0; i < 2 * ALONE_RUNS; i++) await reader.read(alone);

  // Closed as `tenants.close` leaves a tenant, then the operation staff would create.
  await authDb('admin').query(
    `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
    [tenantId],
  );
  const operation = await createOperation(tenantId, 'delete', { reason: OPERATION_REASON });

  // The deletion works as these two: the platform as erp_admin, the tenant by the reach of its database
  // (T12H). The reader beside it is erp_client.
  const users = [perfEnv.ADMIN_PLATFORM_DATABASE_URL, perfEnv.OPS_PLATFORM_DATABASE_URL].map(
    (url) => new URL(url as string).username,
  );
  const phases: Partial<Record<DeletePhase, PhaseTimes>> = {};
  const batches: number[] = [];
  let phase: DeletePhase = 'check';
  let phaseFrom = performance.now();
  /** Ends `phase`: its time, and what the driver noted for the deletion's roles meanwhile. */
  const endPhase = (next: DeletePhase | null): void => {
    const timings = takeTimings(...users);
    for (const t of timings) if (t.text.includes('purge_tenant_batch(')) batches.push(t.ms);
    phases[phase] = {
      ms: Math.round(performance.now() - phaseFrom),
      transactions: timings.length,
      maxMs: round(Math.max(0, ...timings.map((t) => t.ms))),
    };
    phaseFrom = performance.now();
    if (next) phase = next;
  };
  const runner = createDeleteRunner({ afterPhase: (next) => endPhase(next) });

  const during: Record<string, number[]> = {};
  let deleting = true;
  const reading = (async () => {
    while (deleting) await reader.read(during);
  })();
  // A failed page ends the reader; it is thrown below, once the ticks have ended.
  reading.catch(() => {});
  takeTimings(...users);
  const slices: number[] = [];
  const from = performance.now();
  phaseFrom = from;
  try {
    for (;;) {
      const { outcome, elapsedMs } = await tick(tenantId, 'delete', runner);
      slices.push(Math.round(elapsedMs));
      if (outcome === 'done') break;
      if (slices.length >= MAX_SLICES) throw new Error(`not deleted after ${MAX_SLICES} ticks`);
    }
  } finally {
    deleting = false;
  }
  const durationMs = Math.round(performance.now() - from);
  endPhase(null);
  await reading;

  const certificate = JSON.parse(
    psql(
      `select rows from platform.deletion_certificates where operation_id = ${literal(operation.id)}`,
      { db: DB },
    ) || '{}',
  ) as Record<string, number>;
  const list = eachTimes(during);
  console.log(
    `KL3_RESULT ${JSON.stringify({
      records,
      indexedFields: INDEXED_KEYS.length,
      deleted: {
        records: certificate.records_v2 ?? 0,
        entries: certificate.record_index_v2 ?? 0,
        left: leftOf(tenantId),
      },
      durationMs,
      ticks: slices.length,
      tickMs: slices,
      phases,
      batches: { count: batches.length, ...timesOf(batches) },
      maxTransactionMs: Math.max(...Object.values(phases).map((p) => p.maxMs)),
      transactions: Object.values(phases).reduce((n, p) => n + p.transactions, 0),
      listP95Ms: Math.max(...Object.values(list).map((l) => l.p95Ms)),
      list,
      alone: eachTimes(alone),
    })}`,
  );
}

// ---------- KL4 ----------

/** One slice of the export, in this process alone. */
async function kl4Slice(operationId: string, tenantId: string): Promise<void> {
  await perfState();
  const highest = (): number => process.resourceUsage().maxRSS * 1024;
  let sliceMs = Number.NaN;
  let startRss = 0;
  let peakRss = 0;
  const runner: LifecycleRunner = {
    cleanup: (operation) => exportRunner.cleanup(operation),
    async run(operation, ctx) {
      if (operation.id !== operationId) throw new Error('another export was claimed');
      const highestBefore = highest();
      startRss = process.memoryUsage.rss();
      peakRss = startRss;
      const sample = (): void => {
        peakRss = Math.max(peakRss, process.memoryUsage.rss());
      };
      const timer = setInterval(sample, SAMPLE_MS);
      const from = performance.now();
      try {
        return await exportRunner.run(operation, ctx);
      } finally {
        sliceMs = performance.now() - from;
        clearInterval(timer);
        sample();
        // The kernel's own high-water mark, when the slice raised it: no peak between two samples
        // is missed.
        if (highest() > highestBefore) peakRss = Math.max(peakRss, highest());
      }
    },
  };
  const { outcome } = await tick(tenantId, 'export', runner);
  console.log(
    `KL4_SLICE ${JSON.stringify({
      outcome,
      ms: Math.round(sliceMs),
      startMb: mb(startRss),
      peakMb: mb(peakRss - startRss),
    })}`,
  );
}

interface Slice {
  outcome: 'more' | 'done';
  ms: number;
  startMb: number;
  peakMb: number;
}

function runSliceProcess(operationId: string, tenantId: string): Promise<Slice> {
  return new Promise((done, reject) => {
    const child = spawn(
      process.execPath,
      // Without the hook that times the driver: a slice's memory is the product's alone.
      ['--import', 'tsx', fileURLToPath(import.meta.url), 'kl4-slice', operationId, tenantId],
      { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.on('error', reject);
    child.on('close', (status) => {
      const line = out.split('\n').find((l) => l.startsWith('KL4_SLICE '));
      if (status !== 0 || !line) reject(new Error(`a slice's process failed (${status})`));
      else done(JSON.parse(line.slice('KL4_SLICE '.length)) as Slice);
    });
  });
}

type Counts = Record<string, number>;

/** What the archive holds: the counts its manifest names, and the lines of its entries per table. */
export async function readArchive(
  source: AsyncIterable<Buffer>,
): Promise<{ manifest: { tenantId?: string; snapshot?: string; counts?: Counts }; lines: Counts }> {
  const lines: Counts = {};
  const manifest: Buffer[] = [];
  let head = Buffer.alloc(0);
  let name = '';
  /** Bytes of the entry, then of its padding, still to come. */
  let body = 0;
  let padding = 0;
  let ended = false;
  for await (const chunk of source) {
    let at = 0;
    while (at < chunk.length && !ended) {
      if (body > 0) {
        const part = chunk.subarray(at, at + body);
        const key = /^(tenant|platform|auth)\/([^/.]+)(\/\d+)?\.jsonl$/.exec(name);
        if (key) {
          const table = `${key[1]}.${key[2]}`;
          let n = 0;
          for (let i = part.indexOf(10); i >= 0; i = part.indexOf(10, i + 1)) n++;
          lines[table] = (lines[table] ?? 0) + n;
        } else if (name === 'manifest.json') manifest.push(Buffer.from(part));
        body -= part.length;
        at += part.length;
      } else if (padding > 0) {
        const skipped = Math.min(padding, chunk.length - at);
        padding -= skipped;
        at += skipped;
      } else {
        const part = chunk.subarray(at, at + 512 - head.length);
        head = Buffer.concat([head, part]);
        at += part.length;
        if (head.length < 512) continue;
        if (head.every((b) => b === 0)) ended = true;
        name = head.toString('utf8', 0, 100).replace(/\0.*$/s, '');
        body = Number.parseInt(head.toString('ascii', 124, 135), 8) || 0;
        padding = (512 - (body % 512)) % 512;
        head = Buffer.alloc(0);
      }
    }
  }
  if (!ended) throw new Error('the archive has no end');
  if (manifest.length === 0) throw new Error('the archive has no manifest');
  return { manifest: JSON.parse(Buffer.concat(manifest).toString('utf8')), lines };
}

/**
 * Every table whose manifest count is not the database's or not the lines of its entries, and
 * every table that holds rows of the tenant and is not in the manifest.
 */
export function countDifferences(manifest: Counts, lines: Counts, live: Counts): string[] {
  const names = [...new Set([...Object.keys(manifest), ...Object.keys(lines)])];
  for (const [name, n] of Object.entries(live)) if (n > 0) names.push(name);
  return [...new Set(names)]
    .filter((t) => manifest[t] !== (live[t] ?? 0) || manifest[t] !== (lines[t] ?? 0))
    .sort()
    .map((t) => `${t}: manifest ${manifest[t]}, database ${live[t]}, lines ${lines[t] ?? 0}`);
}

/** The rows of the tenant in the database, by the names of the manifest. */
async function liveCounts(tenantId: string): Promise<Counts> {
  const id = literal(tenantId);
  // `records` holds the rows of before the split, which the tenant no longer uses.
  const left = [...DERIVED_TABLES, ...TRANSIENT_TABLES, 'records'];
  const tables = psql(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    { db: DB },
  )
    .split('\n')
    .filter((t) => !left.includes(t));
  const selects = [
    ...tables.map((t) => [`tenant.${t}`, `tenant."${t}" where tenant_id = ${id}`]),
    ...PLATFORM_TABLES.map((t) => [
      `platform.${t.table}`,
      `platform.${t.table} where ${t.column} = ${id}`,
    ]),
  ].map(([name, from]) => `select '${name}|' || count(*) from ${from}`);
  const counts: Counts = {};
  for (const line of psql(selects.join(' union all '), { db: DB }).split('\n')) {
    const [name, n] = line.split('|') as [string, string];
    counts[name] = Number(n);
  }
  for (const [name, rows] of Object.entries(await exportAuthRows(authDb('admin'), tenantId))) {
    counts[`auth.${name}`] = rows.length;
  }
  return counts;
}

async function kl4(subdomain: string | undefined): Promise<void> {
  const state = await perfState();
  const tenantId = subdomain ? tenantIdOf(subdomain) : state.bigTenantId;
  const operation = await createOperation(tenantId, 'export', { reason: OPERATION_REASON });
  const file = resolve(root, process.env.OPS_DIR as string, exportKeyOf(operation));
  try {
    const slices: Slice[] = [];
    const from = performance.now();
    for (;;) {
      const slice = await runSliceProcess(operation.id, tenantId);
      slices.push(slice);
      console.error(
        `kl4: slice ${slices.length}: ${slice.ms} ms, ${slice.peakMb} MB above ${slice.startMb} MB`,
      );
      if (slice.outcome === 'done') break;
      if (slices.length >= MAX_SLICES) throw new Error(`not exported after ${MAX_SLICES} slices`);
    }
    const wallMs = Math.round(performance.now() - from);
    const result = (await getOperation(operation.id))?.result ?? {};
    const { manifest, lines } = await readArchive(createReadStream(file).pipe(createGunzip()));
    if (manifest.tenantId !== tenantId) throw new Error('the manifest names another tenant');
    const counts = manifest.counts ?? {};
    const differences = countDifferences(counts, lines, await liveCounts(tenantId));
    console.log(
      `KL4_RESULT ${JSON.stringify({
        records: counts['tenant.records_v2'] ?? 0,
        snapshot: manifest.snapshot,
        slices: slices.length,
        budgetMs: TICK_BUDGET_MS,
        maxSliceMs: Math.max(...slices.map((s) => s.ms)),
        maxPeakMb: Math.max(...slices.map((s) => s.peakMb)),
        startMb: Math.max(...slices.map((s) => s.startMb)),
        durationMs: slices.reduce((n, s) => n + s.ms, 0),
        wallMs,
        bytes: Number(result.bytes ?? 0),
        tables: Object.keys(counts).length,
        differences,
        sliceMs: slices.map((s) => s.ms),
        peakMb: slices.map((s) => s.peakMb),
      })}`,
    );
  } finally {
    await rm(file, { force: true });
    await rm(`${file}.pending`, { force: true });
  }
}

if (isMain(import.meta.url)) {
  const [mode, a, b] = process.argv.slice(2);
  try {
    if (mode === 'kl3' && a) await kl3(a);
    else if (mode === 'kl4') await kl4(a);
    else if (mode === 'kl4-slice' && a && b) await kl4Slice(a, b);
    else throw new Error('usage: lifecycle-run.ts kl3 <subdomain> | kl4 [<subdomain>]');
    process.exit(0);
  } catch (e) {
    console.error(`lifecycle-run: ${(e as Error).message}`);
    process.exit(1);
  }
}
