// KS4: the cost of a save with indexed fields (T02BS19), recorded without a target. On the test
// databases (.env.test) it makes two tenants, one `legacy` and one `split`, each with a `json`
// record type of six indexable fields and 1,000 records written through the record store. For 0,
// 3 and 6 flagged fields (state rows ready, entries filled before timing) it times 200 updates of
// random records through `createRecordStore(...).update` as the client role, each changing every
// field, after 20 warm-up updates. It prints one line `KS4_RESULT {json}` and appends one row
// per layout to docs/KPI_LOG.md. The tenants are purged at the end, also after a failure.
// It reaches the test databases only: every database URL of the process environment is dropped
// and the variables of .env.test are set over the rest (`writesEnv`), so a URL left in the shell
// (another database, or a further tenant database `_<ID>`) is never written to.
// The step tag is `KS4_STEP`, else the current step of autobuild/state.json, else `manual`.
// Exit 0 when measured, 1 with the reason when not.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseEnv } from 'node:util';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import { setRecordStorage } from '../../packages/db/src/storage.ts';
import { createTestTenant, purgeTenant } from '../../packages/db/src/testing.ts';
import type {
  FieldDef,
  FieldTypeKey,
  RecordTypeDef,
  SchemaView,
  ValuesPatch,
} from '../../packages/records/src/contract.ts';
import {
  createRecordStore,
  ensureRecordIndexFields,
  fillRecordIndex,
} from '../../packages/records/src/index.ts';
import { systemPolicy } from '../../packages/records/src/system.ts';
import { logRow, stepTag } from '../kpi/k3.mjs';
import { isMain, repoRoot } from '../kpi/lib.mjs';
import { percentiles } from '../rehearse/load.mjs';

export const RECORDS = 1000;
export const WARMUP = 20;
export const RUNS = 200;
export const COUNTS = [0, 3, 6] as const;
export const LAYOUTS = ['legacy', 'split'] as const;
export type Layout = (typeof LAYOUTS)[number];
export interface Reading {
  p50: number;
  p95: number;
}
export type LayoutReadings = Record<string, Reading>;

const KEYS: [key: string, type: FieldTypeKey][] = [
  ['amount', 'number'],
  ['day', 'date'],
  ['moment', 'dateTime'],
  ['status', 'choice'],
  ['owner', 'user'],
  ['title', 'text'],
];
const OPTIONS = ['todo', 'doing', 'done'];

/**
 * p50 and p95 of timings in milliseconds, to a tenth of a millisecond, by the rank rule of
 * `percentiles` of tools/rehearse/load.mjs (the value at rank ceil(q × n)); that function rounds
 * to whole units, so the timings go in as tenths of a millisecond.
 */
export function readingOf(ms: number[]): Reading {
  const p = percentiles(ms.map((v) => v * 10));
  if (p.p50 === null || p.p95 === null) throw new Error('no timings to take a percentile of');
  return { p50: p.p50 / 10, p95: p.p95 / 10 };
}

/** The log text of one layout: `0 fields p50 1.2 / p95 3.4 ms; 3 fields ...`. */
export function readingText(layout: string, readings: LayoutReadings): string {
  const parts = COUNTS.map((n) => {
    const r = readings[String(n)];
    if (!r) throw new Error(`no reading for ${n} fields in the ${layout} layout`);
    return `${n} fields p50 ${r.p50} ms / p95 ${r.p95} ms`;
  });
  return `${layout}: ${parts.join('; ')}`;
}

/** The KPI_LOG.md row of one layout. */
export function ks4Row(
  date: string,
  tag: string,
  layout: string,
  readings: LayoutReadings,
): string {
  return `| ${date} | ${tag} | KS4 | ${readingText(layout, readings)} | recorded, no target |`;
}

const fieldIds = KEYS.map(() => newId());
const typeId = newId();
const typeWith = (indexed: number): RecordTypeDef => ({
  id: typeId,
  key: 'perf_writes',
  storage: 'json',
  labelFieldId: fieldIds[5] as string,
  fields: KEYS.map(
    ([key, type], i): FieldDef => ({
      id: fieldIds[i] as string,
      key,
      type,
      ...(i < indexed ? { indexed: true } : {}),
      ...(type === 'choice' ? { options: OPTIONS.map((id) => ({ id })) } : {}),
    }),
  ),
});
const viewWith = (indexed: number): SchemaView => ({ types: [typeWith(indexed)] });

/** Values for every field; `n` makes each call differ from the one before. */
function valuesFor(n: number, userId: string): ValuesPatch {
  const day = new Date(Date.UTC(2020, 0, 1) + (n % 3000) * 86_400_000);
  return {
    [fieldIds[0] as string]: n,
    [fieldIds[1] as string]: day.toISOString().slice(0, 10),
    [fieldIds[2] as string]: new Date(Date.UTC(2020, 0, 1) + n * 60_000).toISOString(),
    [fieldIds[3] as string]: OPTIONS[n % OPTIONS.length] as string,
    [fieldIds[4] as string]: userId,
    [fieldIds[5] as string]: `title ${n}`,
  };
}

const unlimited = { remainingMs: () => Number.POSITIVE_INFINITY, expired: () => false };

async function measureLayout(layout: Layout): Promise<LayoutReadings> {
  const tenant = await createTestTenant();
  try {
    await setRecordStorage(tenant.tenantId, layout);
    const db = getTenantDb(tenant.tenantId, 'client');
    const userId = newId();
    const actor = { userId, staffId: null, requestId: 'perf-writes' };
    const storeFor = (n: number) =>
      createRecordStore({ db, schema: viewWith(n), policy: systemPolicy(), actor });
    const ids: string[] = [];
    const seed = storeFor(0);
    for (let i = 0; i < RECORDS; i++) {
      ids.push((await seed.create(typeId, { values: valuesFor(i, userId) })).id);
    }
    let counter = RECORDS;
    const readings: LayoutReadings = {};
    for (const n of COUNTS) {
      const view = viewWith(n);
      if (n > 0) {
        await ensureRecordIndexFields(db, view);
        const done = await fillRecordIndex(db, view, unlimited, {
          now: () => new Date(Date.now() + 61_000),
        });
        if (!done.done) throw new Error(`the index fill of ${n} fields did not finish`);
      }
      const store = storeFor(n);
      const versions = new Map<string, number>();
      const save = async (): Promise<number> => {
        const id = ids[Math.floor(Math.random() * ids.length)] as string;
        const version = versions.get(id) ?? 1;
        const start = performance.now();
        const row = await store.update(typeId, id, {
          expectedVersion: version,
          values: valuesFor(counter++, userId),
        });
        const ms = performance.now() - start;
        versions.set(id, row.version);
        return ms;
      };
      // Versions grow across rounds: read the current ones once, outside the timing.
      for (const id of ids) {
        const row = await store.get(typeId, id);
        if (!row) throw new Error(`record ${id} is missing`);
        versions.set(id, row.version);
      }
      for (let i = 0; i < WARMUP; i++) await save();
      const times: number[] = [];
      for (let i = 0; i < RUNS; i++) times.push(await save());
      readings[String(n)] = readingOf(times);
    }
    return readings;
  } finally {
    await purgeTenant(tenant.tenantId);
  }
}

/** True for the name of a connection variable of packages/db/src/env.ts. */
const isDatabaseUrl = (name: string): boolean => name.includes('DATABASE_URL');

/**
 * The environment of a run: `env` without any database URL, with the variables of .env.test
 * (`file`) over it. The tool then connects to the databases .env.test names and to no other.
 */
export function writesEnv(
  env: Record<string, string | undefined>,
  file: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const kept = Object.entries(env).filter(([name]) => !isDatabaseUrl(name));
  return { ...Object.fromEntries(kept), ...file };
}

/** Replaces the process environment with `writesEnv` of .env.test, before any connection. */
export function useTestDatabases(): void {
  const envFile = join(repoRoot, '.env.test');
  if (!existsSync(envFile)) throw new Error('.env.test is missing: run on the test databases only');
  const next = writesEnv(process.env, parseEnv(readFileSync(envFile, 'utf8')));
  for (const name of Object.keys(process.env)) if (!(name in next)) delete process.env[name];
  Object.assign(process.env, next);
}

export async function main(): Promise<void> {
  useTestDatabases();
  const result: Record<string, LayoutReadings> = {};
  for (const layout of LAYOUTS) result[layout] = await measureLayout(layout);
  console.log(`KS4_RESULT ${JSON.stringify(result)}`);
  const date = new Date().toISOString().slice(0, 10);
  const tag = stepTag(repoRoot, { ...process.env, K3_STEP: process.env.KS4_STEP });
  for (const layout of LAYOUTS) {
    logRow(repoRoot, ks4Row(date, tag, layout, result[layout] as LayoutReadings));
  }
}

if (isMain(import.meta.url)) {
  try {
    await main();
    process.exit(0);
  } catch (e) {
    console.error(`ks4: not measured: ${(e as Error).message}`);
    process.exit(1);
  }
}
