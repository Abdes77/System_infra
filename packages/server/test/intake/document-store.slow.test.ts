// The largest answers a reader may give (TIMPUS01a): 5,000,000 characters on 500,000 lines, bare as
// of a text and with a box for each line. Every commit must end within 2 s, less than half of the 5 s
// of a tenant transaction, and so must the read of all lines, which `readPieces` needs in each call.
// `[measure]` prints the times. A slow test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts).
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import type { DocLine } from '@erp/intake-docs';
import { expect, it } from 'vitest';
import {
  addPart,
  beginDocument,
  type DocumentPart,
  deleteDocuments,
  documentWithParts,
  PART_LINES,
  partsOf,
} from '../../src/intake/document-store.ts';
import { inChange, sql } from './support.ts';

const LINES = 500_000;
const LIMIT_MS = 2_000;

async function timed<T>(fn: () => Promise<T>): Promise<[number, T]> {
  const started = performance.now();
  const value = await fn();
  return [Math.round(performance.now() - started), value];
}

it.each([
  ['of a text', false],
  ['with a box for each line', true],
])(
  'the largest answer %s: each part, the read and the deletion',
  async (what, boxes) => {
    const ws = await createTestTenant();
    const at = { projectId: newId(), sourceId: newId() };
    await sql(
      ws,
      `insert into tenant.intake_sources (tenant_id, id, project_id, file_id, name, size)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'long.txt', 1)`,
      [at.sourceId, at.projectId, newId()],
    );
    const lines = Array.from({ length: LINES }, (_, i): DocLine => {
      // Digits that do not repeat: the database packs them as badly as real text.
      const text = Math.sin(i + 1)
        .toFixed(12)
        .slice(-10);
      const [x0, y0, x1, y1] = [1, 2, 3, 4].map((n) => Math.abs(Math.sin(i * n + n)));
      const box = { x0, y0, x1, y1 } as NonNullable<DocLine['box']>;
      return { line: i + 1, page: 1, text, role: 'text', ...(boxes ? { box } : {}) };
    });
    expect(lines.reduce((sum, { text }) => sum + text.length, 0)).toBe(5_000_000);
    await inChange(ws, (tx) =>
      beginDocument(tx, { ...at, sha256: 'a'.repeat(64), format: 'text' }),
    );

    const write = async (from: number, parts: DocumentPart[]) => {
      const times: number[] = [];
      for (const [i, part] of parts.entries())
        times.push((await timed(() => inChange(ws, (tx) => addPart(tx, at, from + i, part))))[0]);
      return times;
    };
    // What it would be in one row, for comparison only.
    const [whole] = await write(1, [{ pages: [], lines, tables: [], notices: [] }]);
    await inChange(ws, (tx) =>
      tx.query('delete from tenant.intake_document_parts where tenant_id = $1::uuid', [
        tx.tenantId,
      ]),
    );
    const parts = partsOf({ pages: [], lines, tables: [], notices: [] });
    expect(parts).toHaveLength(LINES / PART_LINES);
    const written = await write(1, parts);
    const [read, document] = await timed(() =>
      getTenantDb(ws.tenantId).read((tx) => documentWithParts(tx, at)),
    );
    expect(document?.parts.flatMap((p) => p.lines)).toEqual(lines);
    const [deleted] = await timed(() => inChange(ws, (tx) => deleteDocuments(tx, at)));
    console.log(
      `[measure] ${what}: in one row ${whole} ms; in parts ${written.join(', ')} ms; read ${read} ms; deleted ${deleted} ms`,
    );
    for (const ms of [...written, read, deleted]) expect(ms).toBeLessThan(LIMIT_MS);
  },
  120_000,
);
