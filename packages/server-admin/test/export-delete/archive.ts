// Reading the archive of `exportTenant` in the tests: moved unchanged from `export-delete.test.ts`,
// which `voice-recordings.test.ts` shares it with (TAS3S05).
import { PassThrough } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { getTenantDb } from '@erp/db';
import { expect } from 'vitest';
import { exportTenant } from '../../src/procedures/export.ts';

/** The whole archive `exportTenant` writes, collected in memory. */
export async function exportBytes(tenantId: string): Promise<Buffer> {
  const sink = new PassThrough();
  const chunks: Buffer[] = [];
  sink.on('data', (chunk: Buffer) => chunks.push(chunk));
  const ended = new Promise((resolve) => sink.on('end', resolve));
  await exportTenant(tenantId, sink, getTenantDb(tenantId, 'admin'));
  await ended;
  return Buffer.concat(chunks);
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

/** The rows of a table's entry. */
export const lines = (entry: Buffer | undefined): Record<string, unknown>[] =>
  (entry?.toString('utf8') ?? '')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
