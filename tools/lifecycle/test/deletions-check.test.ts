// pnpm deletions:check (chain F, repairs 22): it names the workspaces of the list that stand in the
// database it is given, refuses to answer from an empty local folder by mistake, and only reads.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { createTestTenant, purgeTenant, withConn } from '../../../packages/db/src/testing.ts';
import { createLocalOpsStore } from '../../../packages/server-admin/src/lifecycle/ops-store.ts';
import { readArgs, runDeletionsCheck } from '../deletions-check.mjs';

const store = createLocalOpsStore({ dir: mkdtempSync(join(tmpdir(), 'erp-deletions-')) });
const made: string[] = [];
afterAll(async () => {
  for (const id of made) await purgeTenant(id);
});

describe('deletions:check', () => {
  it('names a workspace that stands again, and no other', async () => {
    const back = await createTestTenant();
    const alive = await createTestTenant();
    made.push(back.tenantId, alive.tenantId);
    await store.putDeletion({ tenantId: back.tenantId, operationId: newId() }, new Uint8Array([1]));
    await store.putDeletion({ tenantId: newId(), operationId: newId() }, new Uint8Array([1]));
    const lines: string[] = [];
    const found = await withConn('admin', 'platform', (c) =>
      runDeletionsCheck({
        argv: ['--local'],
        log: (line: string) => lines.push(line),
        sql: { unsafe: (text: string, params: unknown[]) => c.query(text, params) },
        store,
      }),
    );
    expect(found.returned.map((t: { tenantId: string }) => t.tenantId)).toEqual([back.tenantId]);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain(back.tenantId);
    expect(lines[2]).toBe('deletions on the list: 2; workspaces that stand again: 1');
    expect(lines.join('\n')).not.toContain(alive.tenantId);
  });

  it('refuses without a bucket, and an argument it does not know', async () => {
    await expect(runDeletionsCheck({ env: {} })).rejects.toThrow('OPS_S3_BUCKET is not set');
    expect(readArgs(['--', '--url', 'x', '--local'])).toEqual({ url: 'x', local: true });
    for (const bad of [['--delete'], ['--url'], ['x']]) {
      expect(() => readArgs(bad)).toThrow('usage:');
    }
  });
});
