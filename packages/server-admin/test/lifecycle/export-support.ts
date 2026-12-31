// Helpers of the export tests (T11FS07, docs/design/part-11.md 2.13 to 2.15, 4.6): an export run to
// its end through the tick's inline run on a fixed clock, its file read back (every gzip member,
// then the tar entries) and checked against the database table by table.
import { gunzipSync } from 'node:zlib';
import { getTenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { expect } from 'vitest';
import { rowCounts } from '../../../db/test/lifecycle/support.ts';
import { exportTableNames } from '../../src/lifecycle/export.ts';
import type { LifecycleRunner, OperationState } from '../../src/lifecycle/operations.ts';
import type { OpsStore } from '../../src/lifecycle/ops-store.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';

/** The entries of a tar archive in order: name and bytes; checks every header's checksum. */
export function untar(tar: Buffer): [string, Buffer][] {
  const out: [string, Buffer][] = [];
  let at = 0;
  while (at + 512 <= tar.length) {
    const header = tar.subarray(at, at + 512);
    if (header.every((b) => b === 0)) break;
    const text = (from: number, to: number) =>
      header.subarray(from, to).toString('utf8').replace(/\0.*$/s, '');
    const name = text(0, 100);
    const size = Number.parseInt(text(124, 136), 8);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (header[i] as number);
    expect(sum, `checksum of ${name}`).toBe(Number.parseInt(text(148, 154), 8));
    out.push([name, Buffer.from(tar.subarray(at + 512, at + 512 + size))]);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

export const lines = (entry: Buffer | undefined): Record<string, unknown>[] =>
  (entry?.toString('utf8') ?? '')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);

export interface Manifest {
  format: number;
  tenantId: string;
  exportedAt: string;
  snapshot: string;
  counts: Record<string, number>;
  entries: Record<string, number>;
  notClean: Record<string, number>;
  /** The record types with a table of their own; absent without one. */
  movedTypes?: { table: string; typeId: string }[];
  /** What the database has and the archive has not; `column` null for a whole table. */
  leftOut: { table: string; column: string | null }[];
  /** The columns whose values are not all as stored. */
  replaced: { table: string; column: string }[];
}

/** A file of the export read back: its entries by name (and in order) and its manifest. */
export interface Archive {
  bytes: Buffer;
  names: string[];
  entries: Map<string, Buffer>;
  manifest: Manifest;
}

/** Reads an export file: every gzip member (gunzip reads them as one stream), then the tar. */
export function readArchive(bytes: Buffer): Archive {
  const list = untar(gunzipSync(bytes));
  const entries = new Map(list);
  expect(entries.size, 'no entry name twice').toBe(list.length);
  const manifest = JSON.parse(entries.get('manifest.json')?.toString('utf8') ?? '{}') as Manifest;
  return { bytes, names: list.map(([n]) => n), entries, manifest };
}

/** The file of a `done` export operation, from the ops store. */
export async function exportedFile(operationId: string, store: OpsStore): Promise<Buffer> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ key: string }>(
      `select result->>'key' as key from platform.tenant_operations where id = $1::uuid`,
      [operationId],
    ),
  );
  const bytes = await store.read(String(row?.key));
  expect(bytes, 'the export file').toBeTruthy();
  return Buffer.from(bytes as Uint8Array);
}

export interface RunExportOptions {
  runner: LifecycleRunner;
  /** The tick's time of the first run; each further run is 61 s later (past a kept lease). */
  start: Date;
  /** Milliseconds of each inline run's budget. */
  budgetMs?: number;
  /** Milliseconds the fake clock moves at each reading (0: the budget never ends). */
  step?: number;
  maxRuns?: number;
}

/** Runs export `id` inline until it ends; answers its last state and the runs it took. */
export async function runExport(
  id: string,
  options: RunExportOptions,
): Promise<{ state: OperationState | null; runs: number }> {
  let state: OperationState | null = null;
  let runs = 0;
  while (runs < (options.maxRuns ?? 100)) {
    let t = 0;
    const step = options.step ?? 0;
    state = await runOperationInline(id, options.budgetMs ?? 60_000, {
      now: new Date(options.start.getTime() + runs * 61_000),
      clock: () => {
        t += step;
        return t;
      },
      seams: { runners: { export: options.runner } },
    });
    runs += 1;
    if (state === 'done' || state === 'failed' || state === 'cancelled') break;
  }
  return { state, runs };
}

/** The tenant tables the export holds (its own catalog walk) with their rows in the database. */
export async function exportedCounts(tenantId: string): Promise<Record<string, number>> {
  const tables = await getTenantDb(tenantId, 'admin').read((tx) => exportTableNames(tx));
  return rowCounts('tenant', tenantId, tables);
}

/**
 * Checks an archive against the database (read from `snapshot`, `live` by default): every table of the export with its count in the
 * manifest equal to the database's and to the lines of its entries, entries numbered from 00001
 * and none over `entryRows` rows, the manifest's entry counts equal to the entries. `held` is what
 * the database held when the export was done, for a caller that wrote to the tenant since.
 */
export async function checkTables(
  archive: Archive,
  tenantId: string,
  entryRows: number,
  snapshot: 'live' | 'branch' = 'live',
  held?: Record<string, number>,
): Promise<Record<string, number>> {
  const counts = held ?? (await exportedCounts(tenantId));
  const { manifest, names, entries } = archive;
  expect(manifest.format).toBe(2);
  expect(manifest.snapshot).toBe(snapshot);
  expect(manifest.tenantId).toBe(tenantId);
  const tenantKeys = Object.keys(manifest.counts).filter((k) => k.startsWith('tenant.'));
  expect(tenantKeys.sort()).toEqual(
    Object.keys(counts)
      .map((t) => `tenant.${t}`)
      .sort(),
  );
  for (const [table, n] of Object.entries(counts)) {
    expect(manifest.counts[`tenant.${table}`], table).toBe(n);
    const own = names.filter((name) => name.startsWith(`tenant/${table}/`));
    expect(own, table).toEqual(
      own.map((_, i) => `tenant/${table}/${String(i + 1).padStart(5, '0')}.jsonl`),
    );
    expect(own.length, table).toBe(Math.ceil(n / entryRows));
    expect(manifest.entries[`tenant.${table}`], table).toBe(own.length);
    let total = 0;
    for (const name of own) {
      const rows = lines(entries.get(name)).length;
      expect(rows, name).toBeGreaterThan(0);
      expect(rows, name).toBeLessThanOrEqual(entryRows);
      total += rows;
    }
    expect(total, table).toBe(n);
  }
  // Every entry is counted once: tables, files, platform and sign-in rows; then the manifest.
  const sum = Object.values(manifest.entries).reduce((x, y) => x + y, 0);
  expect(names.length).toBe(sum + 1);
  expect(names[names.length - 1]).toBe('manifest.json');
  for (const [key, n] of Object.entries(manifest.counts)) {
    if (key.startsWith('tenant.')) continue;
    const [schema, table] = key.split('.');
    expect(lines(entries.get(`${schema}/${table}.jsonl`)), key).toHaveLength(n);
  }
  return counts;
}
