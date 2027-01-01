// T11FS08: exports from a Neon branch (docs/design/part-11.md 2.13), through the Neon stand-in
// `tools/neon-mock` (started once for the file) and TRST1's Neon source and snapshot reads: a
// branch that stays `init` for several reads is waited for across slices without being deleted,
// and the export then reads back with `snapshot: 'branch'` and counts equal to the database's; a
// failure in the `tables` phase, a cancel inside it and a cancel while the branch is not ready
// each leave no branch; the hourly sweep deletes only `erp-export-*` branches older than 24 hours;
// the key is in no cursor, result, error or log line; without the key the export is `live`. The
// additions to `neonSource`: the prefix, an open without a moment, the stand-in host refused in
// production and behind a non-loopback API.
import * as erpDb from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, type MockInstance, vi } from 'vitest';
import { type NeonMock, startNeonMock } from '../../../../tools/neon-mock/server.mjs';
import { mainTenantAt } from '../../../db/test/registry/scratch.ts';
import {
  createExportBranchSweep,
  createExportSource,
  EXPORT_BRANCH_PREFIX,
  type ExportBranchOptions,
  exportBranches,
  exportSourceFor,
} from '../../src/lifecycle/branch.ts';
import { createExportRunner, type ExportSource } from '../../src/lifecycle/export.ts';
import { LIFECYCLE_HOURLY } from '../../src/lifecycle/index.ts';
import { cancelOperation, createOperation } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import { fakeSource } from '../../src/restore/fake.ts';
import { neonSource } from '../../src/restore/neon.ts';
import { RestoreSourceError, RestoreSourceNotReadyError } from '../../src/restore/source.ts';
import { newTenant, operationRow, stubStores } from './delete-support.ts';
import { checkTables, exportedFile, readArchive, runExport } from './export-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

// TRST1's snapshot reads, wrapped (not replaced) so the tests see that the tenant rows of a branch
// export are read through `snapshotTenantDb` with the branch's override and its pools are closed.
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  return {
    ...real,
    snapshotTenantDb: vi.fn(real.snapshotTenantDb),
    closeSnapshot: vi.fn(real.closeSnapshot),
  };
});

const KEY = 'neon-export-test-key-SECRET-9876543210';
const PROJECT = 'export-project-1234';
const START = new Date('2026-12-22T09:00:00.000Z');
const DAY_MS = 86_400_000;

let mock: NeonMock;
let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
const operations: string[] = [];
const logged: unknown[][] = [];
const spies: MockInstance[] = [];

/** A JSON call to the stand-in's control routes. */
async function control(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${mock.url}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  expect(response.ok, path).toBe(true);
  return (await response.json()) as Record<string, unknown>;
}

const branchNames = async (): Promise<string[]> =>
  ((await control('GET', '/_mock/branches')).branches as { name: string }[]).map((x) => x.name);
const calls = async (): Promise<string[]> =>
  (await control('GET', '/_mock/calls')).calls as string[];

/** The waits of the Neon source on a clock of their own: a sleep moves it, nothing waits. */
function neonClock(): Pick<ExportBranchOptions, 'now' | 'sleep' | 'pollMs'> {
  let t = Date.now();
  return {
    now: () => new Date(t),
    sleep: async (ms) => {
      t += ms;
    },
    pollMs: 1_000,
  };
}

const branchSource = (): ExportSource => createExportSource(neonClock());

async function newExport(tenantId: string): Promise<string> {
  const op = await createOperation(tenantId, 'export', { notBefore: START });
  operations.push(op.id);
  return op.id;
}

async function codeOf(p: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await p;
    return { code: 'accepted', message: '' };
  } catch (error) {
    if (error instanceof RestoreSourceError) return { code: error.code, message: error.message };
    return { code: 'other', message: String(error) };
  }
}

beforeAll(async () => {
  stubStores();
  mock = await startNeonMock({ port: 0 });
  vi.stubEnv('NEON_API_KEY', KEY);
  vi.stubEnv('NEON_API_URL', mock.apiUrl);
  vi.stubEnv('NEON_PROJECT_ID', PROJECT);
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    spies.push(
      vi.spyOn(console, name).mockImplementation((...args: unknown[]) => {
        logged.push(args);
      }),
    );
  }
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  [a, b] = await Promise.all([newTenant('nba', 'active'), newTenant('nbb', 'active')]);
}, 60_000);

afterAll(async () => {
  for (const spy of spies) spy.mockRestore();
  vi.unstubAllEnvs();
  await mock?.close();
});

describe('exports from a Neon branch (T11FS08)', () => {
  it('waits across slices for a branch that stays init, keeps it, then exports from it', async () => {
    await control('POST', '/_mock/config', { readyAfter: 5 });
    try {
      const id = await newExport(a.tenantId);
      vi.mocked(erpDb.snapshotTenantDb).mockClear();
      vi.mocked(erpDb.closeSnapshot).mockClear();
      // A slice of 2.6 s (the clock never moves): each open may wait 0.6 s, two reads of the
      // branch on the source's clock, so reads 1-2 and 3-4 answer `more` and read 5 is ready.
      const state = await runOperationInline(id, 2_600, {
        now: START,
        clock: () => 0,
        seams: { runners: { export: createExportRunner({ source: branchSource() }) } },
      });
      expect(state).toBe('done');
      const row = await operationRow(id);
      const source = row?.cursor.source as { ref: { ids: Record<string, string> } };
      expect(source).toMatchObject({ kind: 'branch', databaseId: 'main', ready: true, waits: 2 });
      expect(source.ref.ids).toEqual({
        [`branch:${PROJECT}`]: expect.stringMatching(/^br-/),
        [`endpoint:${PROJECT}`]: expect.stringMatching(/^ep-/),
      });
      // One branch made and found again by its name; deleted once, at the end.
      const made = (await calls()).filter(
        (c) => c.includes(`erp-export-${id}`) || c.startsWith('POST') || c.startsWith('DELETE'),
      );
      expect(made.filter((c) => c === `POST /api/v2/projects/${PROJECT}/branches`)).toHaveLength(1);
      expect(made.filter((c) => c.startsWith('GET') && c.includes('search='))).toHaveLength(3);
      expect(made.filter((c) => c.startsWith('DELETE'))).toHaveLength(1);
      expect(made.at(-1)).toMatch(/^DELETE /);
      expect(await branchNames()).not.toContain(`${EXPORT_BRANCH_PREFIX}${id}`);
      // The tenant rows came from the branch's endpoint through the snapshot reads, whose pools
      // were ended before the branch was deleted.
      const snapshotReads = vi.mocked(erpDb.snapshotTenantDb).mock.calls;
      expect(snapshotReads.length).toBeGreaterThan(5);
      for (const [tenantId, override] of snapshotReads) {
        expect(tenantId).toBe(a.tenantId);
        expect(override).toEqual({ host: mock.endpointHost });
      }
      expect(vi.mocked(erpDb.closeSnapshot)).toHaveBeenCalledWith({ host: mock.endpointHost });

      const store = opsStore();
      if (!store) throw new Error('no ops store');
      const archive = readArchive(await exportedFile(id, store));
      const counts = await checkTables(archive, a.tenantId, 10_000, 'branch');
      expect(Object.keys(counts).length).toBeGreaterThan(5);
      expect(archive.manifest.counts['platform.tenants']).toBe(1);
    } finally {
      await control('POST', '/_mock/config', { readyAfter: 2 });
    }
  });

  it('leaves no branch after a failure in the tables phase, a cancel in it, or a cancel while waiting', async () => {
    // A failure: every slice throws after its first table entry, until the attempts are spent.
    const failing = await newExport(b.tenantId);
    const failed = await runExport(failing, {
      runner: createExportRunner({
        source: branchSource(),
        afterAppend: (phase) => {
          if (phase === 'tables') throw new Error('tables_broke');
        },
      }),
      start: START,
      maxRuns: 20,
    });
    expect(failed.state).toBe('failed');
    expect((await operationRow(failing))?.cursor.phase).toBe('tables');
    expect((await operationRow(failing))?.cursor.source).toMatchObject({
      kind: 'branch',
      ready: true,
    });

    const cancelled = await newExport(b.tenantId);
    const ran = await runExport(cancelled, {
      runner: createExportRunner({
        source: branchSource(),
        afterAppend: async (phase, _unit, id) => {
          if (phase === 'tables') await cancelOperation(id, 'cancelled');
        },
      }),
      start: START,
    });
    expect(ran.state).toBe('cancelled');
    expect((await operationRow(cancelled))?.cursor.source).toMatchObject({
      kind: 'branch',
      ready: true,
    });

    // A cancel that comes while the branch is not ready, before the phase kept its ref.
    await control('POST', '/_mock/config', { readyAfter: 1_000 });
    let waitingId = '';
    try {
      const waiting = await newExport(b.tenantId);
      waitingId = waiting;
      const inner = branchSource();
      const cancelling: ExportSource = {
        snapshot: inner.snapshot,
        tenantDb: (...args) => inner.tenantDb(...args),
        close: (tenantId, state, id) => inner.close(tenantId, state, id),
        async open(operation, ctx, state) {
          const answer = await inner.open(operation, ctx, state);
          if ('more' in answer) await cancelOperation(operation.id, 'cancelled');
          return answer;
        },
      };
      const stopped = await runExport(waiting, {
        runner: createExportRunner({ source: cancelling }),
        start: START,
        budgetMs: 2_600,
      });
      expect(stopped.state).toBe('cancelled');
    } finally {
      await control('POST', '/_mock/config', { readyAfter: 2 });
    }
    // Each of the three made its branch (looked up by name, then created), and each was deleted.
    const log = await calls();
    for (const id of [failing, cancelled, waitingId]) {
      expect(log.some((c) => c.includes(`search=${EXPORT_BRANCH_PREFIX}${id}`))).toBe(true);
    }
    expect(log.filter((c) => c === `POST /api/v2/projects/${PROJECT}/branches`).length).toBe(
      log.filter((c) => c.startsWith(`DELETE /api/v2/projects/${PROJECT}/branches/`)).length,
    );
    const names = await branchNames();
    for (const id of operations) expect(names).not.toContain(`${EXPORT_BRANCH_PREFIX}${id}`);
    expect(names.filter((n) => n.startsWith(EXPORT_BRANCH_PREFIX))).toEqual([]);
  });

  it('deletes the branch in another process when the cursor names none, or not every one', async () => {
    const plant = async (project: string, id: string) =>
      control('POST', '/_mock/branches', { project, name: `${EXPORT_BRANCH_PREFIX}${id}` });
    const other = 'export-project-5678';
    vi.stubEnv('NEON_PROJECT_ID_B', other);
    try {
      // A holder that died inside `open`: Neon has the branch, the cursor is still empty. Another
      // process (a new source, which remembers nothing) runs the owed cleanup of the cancel.
      const died = await newExport(b.tenantId);
      const neighbour = newId();
      await plant(PROJECT, died);
      await plant(PROJECT, neighbour);
      const cancelled = await cancelOperation(died, 'cancelled');
      await createExportRunner({ source: branchSource() }).cleanup(cancelled);
      expect(await branchNames()).not.toContain(`${EXPORT_BRANCH_PREFIX}${died}`);
      expect(await branchNames()).toContain(`${EXPORT_BRANCH_PREFIX}${neighbour}`);

      // Two projects: the cursor of a slice that waited names the first project's branch only.
      const waited = newId();
      const first = (await plant(PROJECT, waited)).branch as { id: string };
      await plant(other, waited);
      const state = {
        kind: 'branch',
        databaseId: 'b',
        waits: 1,
        ref: {
          kind: 'neon',
          runId: waited,
          databases: {},
          ids: { [`branch:${PROJECT}`]: first.id },
        },
      };
      await branchSource().close(b.tenantId, state, waited);
      expect(await branchNames()).not.toContain(`${EXPORT_BRANCH_PREFIX}${waited}`);
      await branchSource().close(b.tenantId, {}, neighbour);
      expect(await branchNames()).not.toContain(`${EXPORT_BRANCH_PREFIX}${neighbour}`);
    } finally {
      // Empty is unset for the Neon project names.
      vi.stubEnv('NEON_PROJECT_ID_B', '');
    }
  });

  it('does not delete the branch of another export that a stored cursor names', async () => {
    const [own, other] = [newId(), newId()];
    const { branch } = (await control('POST', '/_mock/branches', {
      project: PROJECT,
      name: `${EXPORT_BRANCH_PREFIX}${other}`,
    })) as { branch: { id: string } };
    const ids = { [`branch:${PROJECT}`]: branch.id };
    for (const runId of [other, own]) {
      const ref = { kind: 'neon', runId, databases: {}, ids };
      const state = { kind: 'branch', databaseId: 'main', ready: true, ref };
      await expect(branchSource().close(b.tenantId, state, own)).rejects.toMatchObject({
        code: 'source_refused',
      });
    }
    // Nor is it read from: the copy and its endpoint are good ones, of another export.
    const opened = await neonSource({
      apiUrl: mock.apiUrl,
      apiKey: KEY,
      projectIdFor: () => PROJECT,
      sleep: async () => undefined,
      branchPrefix: EXPORT_BRANCH_PREFIX,
    }).open({ runId: other, databaseIds: ['main'] });
    const state = { kind: 'branch', databaseId: 'main', ready: true, ref: opened.ref };
    const read = (operationId: string) =>
      branchSource()
        .tenantDb(b.tenantId, state as unknown as Record<string, unknown>, operationId)
        .read((tx) => tx.query('select 1 as one'));
    expect(await read(other)).toEqual([{ one: 1 }]);
    await expect(read(own)).rejects.toMatchObject({ code: 'source_refused' });
    // Nor in the process that has that copy open, when the cursor gives it the export's own id.
    const holding = branchSource();
    const row = (tenantDb: ReturnType<ExportSource['tenantDb']>) =>
      tenantDb.read((tx) => tx.query('select 1 as one'));
    expect(
      await row(holding.tenantDb(b.tenantId, state as unknown as Record<string, unknown>, other)),
    ).toEqual([{ one: 1 }]);
    const renamed = { ...state, ref: { ...opened.ref, runId: own } };
    await expect(
      row(holding.tenantDb(b.tenantId, renamed as unknown as Record<string, unknown>, own)),
    ).rejects.toMatchObject({ code: 'source_refused' });
    expect(await branchNames()).toContain(`${EXPORT_BRANCH_PREFIX}${other}`);
    await branchSource().close(b.tenantId, {}, other);
  });

  it('deletes the branch of a failed export also when the object store fails in the cleanup', async () => {
    const id = await newExport(b.tenantId);
    await control('POST', '/_mock/branches', {
      project: PROJECT,
      name: `${EXPORT_BRANCH_PREFIX}${id}`,
    });
    const cancelled = await cancelOperation(id, 'cancelled');
    const runner = createExportRunner({
      source: branchSource(),
      store: () => {
        throw new Error('store_down');
      },
    });
    await expect(runner.cleanup(cancelled)).rejects.toThrow('store_down');
    expect(await branchNames()).not.toContain(`${EXPORT_BRANCH_PREFIX}${id}`);
  });

  it('sweeps only erp-export branches older than 24 hours', async () => {
    const now = new Date();
    const at = (ms: number) => new Date(now.getTime() - ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const old = `${EXPORT_BRANCH_PREFIX}${newId()}`;
    const young = `${EXPORT_BRANCH_PREFIX}${newId()}`;
    const restore = `erp-restore-${newId()}`;
    for (const [name, created] of [
      [old, at(2 * DAY_MS)],
      [young, at(3_600_000)],
      [restore, at(2 * DAY_MS)],
    ] as const) {
      await control('POST', '/_mock/branches', { project: PROJECT, name, created_at: created });
    }
    expect(LIFECYCLE_HOURLY.exportBranches).toBe(exportBranches);
    const report = await createExportBranchSweep()({
      now,
      left: () => 10_000,
      cursorPrefix: 'test',
    });
    expect(report).toEqual({ ran: true, units: 1 });
    const names = await branchNames();
    expect(names).not.toContain(old);
    expect(names).toEqual(expect.arrayContaining([young, restore, 'main']));

    vi.stubEnv('NEON_API_KEY', '');
    try {
      expect(
        await createExportBranchSweep()({ now, left: () => 10_000, cursorPrefix: 'test' }),
      ).toEqual({ ran: false, units: 0, detail: { skipped: 'no_key' } });
    } finally {
      vi.stubEnv('NEON_API_KEY', KEY);
    }
  });

  it('extends the Neon source: its prefix, an open from the head, the stand-in host rule', async () => {
    const bodies: unknown[] = [];
    const recording = (async (input: string | URL | Request, init?: RequestInit) => {
      if (typeof init?.body === 'string') bodies.push(JSON.parse(init.body));
      return fetch(input, init);
    }) as typeof fetch;
    const base = {
      apiUrl: mock.apiUrl,
      apiKey: KEY,
      projectIdFor: () => PROJECT,
      sleep: async () => undefined,
    };
    expect(() => neonSource({ ...base, branchPrefix: 'Bad Prefix' })).toThrow(RestoreSourceError);

    // From the head: no `parent_timestamp`; an expiry, a read-only endpoint, the export's name.
    const run = newId();
    const source = neonSource({ ...base, fetch: recording, branchPrefix: EXPORT_BRANCH_PREFIX });
    const { ref, overrides } = await source.open({ runId: run, databaseIds: ['main'] });
    expect(overrides).toEqual({
      platform: { host: mock.endpointHost },
      main: { host: mock.endpointHost },
    });
    expect(JSON.stringify(ref)).not.toContain(mock.endpointHost);
    const branch = (bodies[0] as { branch: Record<string, unknown> }).branch;
    expect(branch.name).toBe(`${EXPORT_BRANCH_PREFIX}${run}`);
    expect(branch).not.toHaveProperty('parent_timestamp');
    expect(branch).toHaveProperty('expires_at');
    // A restore source's sweep leaves export branches alone.
    const restoreSource = neonSource({ ...base });
    expect(await restoreSource.sweep(new Date(Date.now() + DAY_MS))).toBeGreaterThanOrEqual(0);
    expect(await branchNames()).toContain(`${EXPORT_BRANCH_PREFIX}${run}`);
    await source.close(ref);
    expect(await branchNames()).not.toContain(`${EXPORT_BRANCH_PREFIX}${run}`);

    // A limit that passes first keeps the branch and names it in the error.
    await control('POST', '/_mock/config', { readyAfter: 1_000 });
    try {
      const kept = newId();
      const error = await source
        .open({ runId: kept, databaseIds: [], readyWithinMs: 0 })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RestoreSourceNotReadyError);
      expect(await branchNames()).toContain(`${EXPORT_BRANCH_PREFIX}${kept}`);
      await source.close((error as RestoreSourceNotReadyError).ref);
      expect(await branchNames()).not.toContain(`${EXPORT_BRANCH_PREFIX}${kept}`);
    } finally {
      await control('POST', '/_mock/config', { readyAfter: 2 });
    }

    // The stand-in's host is refused in production, and behind an API that is not loopback; the
    // half-made branch is deleted as before.
    vi.stubEnv('APP_ENV', 'production');
    try {
      const refused = newId();
      const result = await codeOf(source.open({ runId: refused, databaseIds: [] }));
      expect(result.code).toBe('source_failed');
      expect(result.message).toContain('not a Neon host');
      expect(await branchNames()).not.toContain(`${EXPORT_BRANCH_PREFIX}${refused}`);
    } finally {
      vi.stubEnv('APP_ENV', 'test');
    }
    const forwarded = (async (input: string | URL | Request, init?: RequestInit) =>
      fetch(
        String(input).replace('https://console.neon.tech/api/v2', mock.apiUrl),
        init,
      )) as typeof fetch;
    const hosted = neonSource({
      ...base,
      apiUrl: 'https://console.neon.tech/api/v2',
      fetch: forwarded,
      branchPrefix: EXPORT_BRANCH_PREFIX,
    });
    const other = newId();
    expect((await codeOf(hosted.open({ runId: other, databaseIds: [] }))).message).toContain(
      'not a Neon host',
    );
    expect(await branchNames()).not.toContain(`${EXPORT_BRANCH_PREFIX}${other}`);

    // The fake restore source still refuses an open without a moment.
    expect(
      (
        await codeOf(
          fakeSource({ tag: 'branchtest' }).open({ runId: newId(), databaseIds: ['main'] }),
        )
      ).code,
    ).toBe('source_failed');
  });

  it('reads live without the key, and chooses per database', async () => {
    expect(exportSourceFor('main', { NEON_API_KEY: 'k', NEON_PROJECT_ID: 'p-1' })).toBe('branch');
    // NEON_PROJECT_ID is the platform's and main's project, not that of another database.
    expect(exportSourceFor('b', { NEON_API_KEY: 'k', NEON_PROJECT_ID: 'p-1' })).toBe('live');
    expect(
      exportSourceFor('b', { NEON_API_KEY: 'k', NEON_PROJECT_ID: 'p-1', NEON_PROJECT_ID_B: 'p-2' }),
    ).toBe('branch');
    // The branch holds the platform database too: without its project the export reads live.
    expect(exportSourceFor('b', { NEON_API_KEY: 'k', NEON_PROJECT_ID_B: 'p-2' })).toBe('live');
    expect(exportSourceFor('main', { NEON_PROJECT_ID: 'p-1' })).toBe('live');
    expect(exportSourceFor('main', { NEON_API_KEY: ' ', NEON_PROJECT_ID: 'p-1' })).toBe('live');

    vi.stubEnv('NEON_API_KEY', '');
    try {
      const before = (await calls()).length;
      const id = await newExport(b.tenantId);
      const ran = await runExport(id, {
        runner: createExportRunner({ source: branchSource() }),
        start: START,
      });
      expect(ran.state).toBe('done');
      const store = opsStore();
      if (!store) throw new Error('no ops store');
      const archive = readArchive(await exportedFile(id, store));
      await checkTables(archive, b.tenantId, 10_000, 'live');
      expect((await operationRow(id))?.cursor.source).toEqual({ kind: 'live' });
      expect((await calls()).length).toBe(before);
    } finally {
      vi.stubEnv('NEON_API_KEY', KEY);
    }
  });

  // A second database of the environment (TS6BS09a): its admin variable names the test database
  // itself, so what is looked at is which project is asked, not a second set of rows.
  describe('a tenant on another database of the environment', () => {
    const other = `ts6b9a_${newId().replaceAll('-', '').slice(-10)}`;
    const project = 'export-project-own';
    const projectName = `NEON_PROJECT_ID_${other.toUpperCase()}`;
    const [[mainName, url]] = Object.entries(mainTenantAt('erp_test', ['admin'])) as [
      [string, string],
    ];
    const urlVariable = `${mainName}_${other.toUpperCase()}`;
    let tenantId = '';

    /** What `open` answers for `of`, and the calls to Neon it made; its branch is deleted. */
    async function opened(of: string) {
      const source = branchSource();
      const id = newId();
      const before = (await calls()).length;
      const operation = { id, tenantId: of } as Parameters<ExportSource['open']>[0];
      const ctx = { left: () => 60_000 } as Parameters<ExportSource['open']>[1];
      const answer = await source.open(operation, ctx, {});
      const made = (await calls()).slice(before);
      if (!('ready' in answer)) throw new Error('the branch was not ready');
      await source.close(of, answer.ready, id);
      return { answer, made };
    }
    const projectsOf = (made: string[]): string[] =>
      [...new Set(made.map((c) => c.split('/projects/')[1]?.split(/[/?]/)[0] ?? c))].sort();

    beforeAll(async () => {
      tenantId = (await createTestTenant({ database: other })).tenantId;
    });

    afterAll(async () => {
      await purgeTenant(tenantId);
      await withConn('migrator', 'platform', async (c) => {
        await c.query(
          `update platform.tenants set database_id = 'main', status = 'closed', closed_at = now()
            where id = $1::uuid`,
          [tenantId],
        );
        await c.query('delete from platform.databases where id = $1', [other]);
      });
    });

    it('reads live without a project of its own, and when the environment does not name the database', async () => {
      const live = { ready: { kind: 'live' }, snapshot: 'live' };
      vi.stubEnv(urlVariable, url);
      try {
        expect(await opened(tenantId)).toEqual({ answer: live, made: [] });
        vi.stubEnv(projectName, project);
        vi.stubEnv(urlVariable, '');
        expect(await opened(tenantId)).toEqual({ answer: live, made: [] });
      } finally {
        vi.stubEnv(urlVariable, '');
        vi.stubEnv(projectName, '');
      }
    });

    it('with a project, asks it for the rows and the platform project for the platform only; main as before', async () => {
      vi.stubEnv(urlVariable, url);
      vi.stubEnv(projectName, project);
      try {
        const { answer, made } = await opened(tenantId);
        expect(answer).toMatchObject({ snapshot: 'branch' });
        const { ref } = (answer as { ready: unknown }).ready as {
          ref: { ids: Record<string, string>; databases: Record<string, { hostId: string }> };
        };
        expect(projectsOf(made)).toEqual([PROJECT, project].sort());
        expect(ref.databases).toEqual({
          platform: { hostId: ref.ids[`endpoint:${PROJECT}`] },
          [other]: { hostId: ref.ids[`endpoint:${project}`] },
        });
        expect(ref.ids[`endpoint:${project}`]).not.toBe(ref.ids[`endpoint:${PROJECT}`]);

        const ofMain = await opened(a.tenantId);
        expect(ofMain.answer).toMatchObject({ snapshot: 'branch' });
        expect(projectsOf(ofMain.made)).toEqual([PROJECT]);
      } finally {
        vi.stubEnv(urlVariable, '');
        vi.stubEnv(projectName, '');
      }
    });
  });

  it('keeps the key, hosts and passwords out of every cursor, result, error and log line', async () => {
    expect(operations.length).toBeGreaterThanOrEqual(5);
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ cursor: unknown; result: unknown; error_code: string | null; progress: unknown }>(
        `select cursor, result, error_code, progress from platform.tenant_operations
          where id = any ($1::uuid[])`,
        [operations],
      ),
    );
    expect(rows).toHaveLength(operations.length);
    const text = JSON.stringify(rows);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain('neon-mock-role-password');
    expect(text).not.toContain('"host"');
    expect(text).not.toContain(mock.url);
    const lines = JSON.stringify(
      logged.map((args) =>
        args.map((x) => (x instanceof Error ? `${x.name}: ${x.message} ${x.stack}` : x)),
      ),
    );
    expect(lines).not.toContain(KEY);
    expect(lines).not.toContain('neon-mock-role-password');
  });
});
