// Running an export operation to its end and reading its archive in the tests: moved unchanged from
// `export-delete.test.ts`, which `voice-recordings.test.ts` shares it with (TAS3S05).
import { gunzipSync } from 'node:zlib';
import { withConn } from '@erp/db/testing';
import { expect } from 'vitest';
import type { createExportRunner } from '../../src/lifecycle/export.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';

/**
 * The file of an export operation run to its end through the tick's inline run with `runner`
 * (default: the tick's own), read from the ops store.
 */
export async function exportFile(
  operationId: string,
  runner?: ReturnType<typeof createExportRunner>,
): Promise<Buffer> {
  let state: string | null = null;
  for (let i = 0; i < 20 && state !== 'done'; i++) {
    state = await runOperationInline(
      operationId,
      20_000,
      runner ? { seams: { runners: { export: runner } } } : {},
    );
    expect(state, 'the export ends done').not.toMatch(/failed|cancelled/);
  }
  expect(state).toBe('done');
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ key: string }>(
      `select result->>'key' as key from platform.tenant_operations where id = $1::uuid`,
      [operationId],
    ),
  );
  const bytes = await opsStore()?.read(row?.key as string);
  expect(bytes, 'the file of the export').toBeTruthy();
  return Buffer.from(bytes as Uint8Array);
}

/** The entries of a gzip-compressed tar archive: name to bytes. */
export function untar(archive: Buffer): Map<string, Buffer> {
  const tar = gunzipSync(archive);
  const entries = new Map<string, Buffer>();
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
    entries.set(name, Buffer.from(tar.subarray(at + 512, at + 512 + size)));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return entries;
}

export const lines = (entry: Buffer | undefined): Record<string, unknown>[] =>
  (entry?.toString('utf8') ?? '')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);

/** The entries of a tenant table (`tenant/<table>/<00001>.jsonl`, …), in order. */
export const tableEntries = (entries: Map<string, Buffer>, table: string): string[] =>
  [...entries.keys()].filter((k) => k.startsWith(`tenant/${table}/`)).sort();

/** The lines of every entry of a tenant table, in order. */
export const tableLines = (
  entries: Map<string, Buffer>,
  table: string,
): Record<string, unknown>[] =>
  tableEntries(entries, table).flatMap((name) => lines(entries.get(name)));
