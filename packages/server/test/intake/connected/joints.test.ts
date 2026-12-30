// The joints of connected projects: a project made with its source (`createProject` of
// src/intake/store.ts), files refused by it (kind.ts), and who reads a connection now (reader.ts).
import { getTenantDb, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { refuseUnlessFiles } from '../../../src/intake/connected/kind.ts';
import { readerOf } from '../../../src/intake/connected/reader.ts';
import { jsonOf, stateOf } from '../../../src/intake/connected/state.ts';
import {
  createProject,
  IntakeConflictError,
  type NewRun,
  ownProject,
  type RunState,
  type SourceConfig,
} from '../../../src/intake/store.ts';
import type { Workspace } from '../../procedures/support.ts';
import { addRun, inChange, intakeWorkspace, sql } from '../support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let ws: Workspace;
let other: Workspace;
let userId: string;
beforeAll(async () => {
  [ws, other] = await Promise.all([intakeWorkspace(), intakeWorkspace()]);
  userId = ws.members.sales.session.userId;
}, 120_000);

const CONFIG: SourceConfig = {
  source: 'google_sheets',
  params: { spreadsheets: ['a', 'b'] },
  objects: ['s1:0'],
  account: null,
};
/** A project of the workspace that reads this connection. */
const project = (
  connectionId: string,
  {
    config = CONFIG,
    limit = 1_000,
    on = ws,
  }: { config?: SourceConfig; limit?: number; on?: Workspace } = {},
): Promise<string> => {
  const maker = on.members.sales.session.userId;
  return createProject(
    getTenantDb(on.tenantId),
    { userId: maker, staffId: null, requestId: `joints:${newId()}` },
    {
      userId: maker,
      name: 'Connected',
      limits: { 'intake.projects': limit },
      source: { connectionId, config },
    },
  );
};
const openProjects = async (): Promise<number> => {
  const [row] = await sql<{ n: number }>(
    ws,
    `select count(*)::int as n from tenant.intake_projects
      where tenant_id = $1::uuid and state = 'open'`,
  );
  return row?.n ?? 0;
};

describe('a project made with a source', () => {
  it('source: it is of the kind connector and holds its connection and the choice', async () => {
    const connectionId = newId();
    for (const account of [null, { id: null, label: null }, { id: '77', label: 'Acme' }]) {
      const config = { ...CONFIG, account };
      const id = await project(connectionId, { config });
      expect(await ownProject(getTenantDb(ws.tenantId), userId, id)).toMatchObject({
        sourceKind: 'connector',
        connectionId,
        sourceConfig: config,
        state: 'open',
        options: { setsOff: [], onChangedHere: 'skip' },
      });
    }
  });

  it('source: the limit of open projects counts it', async () => {
    const limit = (await openProjects()) + 1;
    await project(newId(), { limit });
    await expect(project(newId(), { limit })).rejects.toMatchObject({
      issues: [{ path: 'projects', code: 'too_many_projects' }],
    });
    expect(await openProjects()).toBe(limit);
  });
});

describe('refuseUnlessFiles', () => {
  it('files refused: by a project of a connection, not by one of files', () => {
    expect(() => refuseUnlessFiles({ sourceKind: 'files' })).not.toThrow();
    const refused = expect(() => refuseUnlessFiles({ sourceKind: 'connector' }));
    refused.toThrow(IntakeConflictError);
    refused.toThrow('not_a_files_project');
  });
});

describe('readerOf', () => {
  const T1 = '2026-12-30T08:00:00.000Z';
  const T2 = '2026-12-30T08:00:00.001Z';

  /** The place of a read, as it is saved. */
  function placeWith(claimedAt: string | null, notBefore: string | null = null): JsonObject {
    const { progress, place } = stateOf({}, {});
    return jsonOf({ progress, place: { ...place, claimedAt, notBefore } }).cursor;
  }
  /** A run in a project of its own over the connection; `idle`: how long it has not moved. */
  async function run(
    connectionId: string,
    claimedAt: string | null,
    more: {
      kind?: NewRun['kind'];
      state?: RunState;
      notBefore?: string;
      idle?: string;
      moved?: string;
      on?: Workspace;
    } = {},
  ): Promise<{ runId: string; projectId: string }> {
    const { kind = 'collect', state = 'running', on = ws, idle, moved } = more;
    const projectId = await project(connectionId, { on });
    const cursor = placeWith(claimedAt, more.notBefore);
    const runId = await addRun(on, { projectId, kind, state, cursor });
    if (idle !== undefined) {
      await sql(
        on,
        `update tenant.intake_runs
            set created_at = now() - $3::interval, started_at = now() - $3::interval,
                progress_at = now() - $4::interval
          where tenant_id = $1::uuid and id = $2::uuid`,
        [runId, idle, moved ?? idle],
      );
    }
    return { runId, projectId };
  }
  const reader = (connectionId: string, except?: string, on = ws) =>
    getTenantDb(on.tenantId).read((tx) => readerOf(tx, connectionId, except));

  it('reader: none for a connection nobody reads', async () => {
    const connectionId = newId();
    expect(await reader(connectionId)).toBeNull();
    await project(connectionId);
    for (const state of ['queued', 'paused', 'done', 'failed', 'cancelled'] as const) {
      await run(connectionId, T1, { state });
    }
    // At work, but not on the connection: no claim yet, or a run of another kind.
    await run(connectionId, null);
    await run(connectionId, T1, { kind: 'propose' });
    await run(connectionId, T1, { kind: 'preview' });
    // Another connection, and the same id in another workspace.
    await run(newId(), T1);
    await run(connectionId, T1, { on: other });
    expect(await reader(connectionId)).toBeNull();
  });

  it.each(['collect', 'changes'] as const)('reader: one run of the kind %s', async (kind) => {
    const connectionId = newId();
    const { runId, projectId } = await run(connectionId, T1, { kind });
    const found = { runId, projectId, claimedAt: T1, notBefore: null };
    expect(await reader(connectionId)).toEqual(found);
    expect(await inChange(ws, (tx) => readerOf(tx, connectionId))).toEqual(found);
    // Not itself, and nobody from another workspace.
    expect(await reader(connectionId, runId)).toBeNull();
    expect(await reader(connectionId, newId())).toEqual(found);
    expect(await reader(connectionId, undefined, other)).toBeNull();
  });

  it('reader: one that waits for the vendor says until when', async () => {
    const connectionId = newId();
    await run(connectionId, T1, { notBefore: T2 });
    expect(await reader(connectionId)).toMatchObject({ claimedAt: T1, notBefore: T2 });
  });

  it('reader: one that stood still for two hours counts no more', async () => {
    const connectionId = newId();
    await run(connectionId, T1, { idle: '121 minutes' });
    expect(await reader(connectionId)).toBeNull();
    // Old, but it moved.
    const { runId } = await run(connectionId, T2, { idle: '9 hours', moved: '118 minutes' });
    expect(await reader(connectionId)).toMatchObject({ runId });
  });

  it('reader: of two at once the earlier claim, then the lower id', async () => {
    const connectionId = newId();
    const late = await run(connectionId, T2);
    const early = await run(connectionId, T1);
    expect(await reader(connectionId)).toMatchObject({ runId: early.runId });
    expect(await reader(connectionId, early.runId)).toMatchObject({ runId: late.runId });
    const same = await run(connectionId, T1);
    const [lower, higher] = [early.runId, same.runId].sort() as [string, string];
    expect(await reader(connectionId)).toMatchObject({ runId: lower });
    expect(await reader(connectionId, lower)).toMatchObject({ runId: higher });
  });
});
