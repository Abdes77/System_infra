// pnpm deletions:check (chain F, repairs 22): it names the workspaces of the list that stand in the
// database it is given, refuses to answer from an empty local folder by mistake, and only reads.
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

  it('answers only about a database it reached, also with an empty list', async () => {
    const empty = createLocalOpsStore({ dir: mkdtempSync(join(tmpdir(), 'erp-deletions-')) });
    const asked: string[] = [];
    const run = (answer: () => Promise<unknown[]>) =>
      runDeletionsCheck({
        argv: ['--local'],
        log: () => {},
        sql: {
          unsafe: (text: string) => {
            asked.push(text);
            return answer();
          },
        },
        store: empty,
      });
    expect((await run(async () => [])).listed).toBe(0);
    expect(asked[0]).toContain('platform.tenants');
    await expect(run(() => Promise.reject(new Error('no answer')))).rejects.toThrow('no answer');
  });

  it('ends with 1 when a workspace stands again, 0 when none does, 2 when it cannot say', async () => {
    const back = await createTestTenant();
    made.push(back.tenantId);
    const dir = mkdtempSync(join(tmpdir(), 'erp-deletions-'));
    const command = (args: string[] = []) => {
      const { status, stdout, stderr } = spawnSync(
        process.execPath,
        [
          '--import',
          'tsx',
          fileURLToPath(new URL('../deletions-check.mjs', import.meta.url)),
          '--local',
          ...args,
        ],
        { encoding: 'utf8', env: { ...process.env, OPS_DIR: dir, OPS_S3_BUCKET: '' } },
      );
      return { status, stdout, stderr };
    };
    expect(command()).toMatchObject({ status: 0, stderr: '' });
    const bad = command(['--url', 'secret-no-url']);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toMatch(/not a (valid|database) URL/);
    expect(bad.stderr).not.toContain('secret');
    expect(command(['--url', 'postgres://x:hidden@127.0.0.1:9/none']).status).toBe(2);
    await createLocalOpsStore({ dir }).putDeletion(
      { tenantId: back.tenantId, operationId: newId() },
      new Uint8Array([1]),
    );
    const found = command();
    expect(found.status).toBe(1);
    expect(found.stdout).toContain(back.tenantId);
  }, 60_000);

  it('refuses without a bucket, and an argument it does not know', async () => {
    await expect(runDeletionsCheck({ env: {} })).rejects.toThrow('OPS_S3_BUCKET is not set');
    expect(readArgs(['--', '--url', 'x', '--local'])).toEqual({ url: 'x', local: true });
    for (const bad of [['--delete'], ['--url'], ['x']]) {
      expect(() => readArgs(bad)).toThrow('usage:');
    }
  });
});
