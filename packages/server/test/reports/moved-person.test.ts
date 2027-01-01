// The copy rule of a made file (permissions.md §5.2, §7.5) when only its person's units or groups
// change: a role over one's colleagues then reads other records, so a report file and a printed record
// made before are stale. A person who stays where they are keeps theirs.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, saveGroup, setGroupMembers, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import {
  accessOf,
  grantFeatures,
  type PrintWorkspace,
  printWorkspace,
  TEMPLATES,
} from '../print/support.ts';
import { answer } from '../procedures/support.ts';
import {
  DEAL,
  NAME,
  REPORT_FEATURES,
  REPORTS,
  reportEnv,
  reportObjects,
  STAGE,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
const stubEnv = reportEnv();
const actor = { userId: null, staffId: null, requestId: 'reports-moved-person' };
const COLLEAGUES = newId();
let ws: PrintWorkspace;
let app: ReturnType<typeof testApp>;
let teamId: string;
let dealId: string;

const call = <T>(path: string, input: unknown) =>
  answer<T>(app.as(ws.members.viewer.session, ws.host).call(path, input));
const place = async (...userIds: string[]) => {
  await setGroupMembers(ws.db, actor, teamId, userIds);
  // Units and groups are kept for 30 seconds per process (§7.5).
  resetLoaderCaches();
};
const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });

beforeAll(async () => {
  stubEnv();
  resetJobs();
  registerServerJobs();
  const right = [{ var: 'user.colleagues' }];
  const when = { v: 1, root: { op: 'in', left: { field: 'ownerId' }, right } };
  ws = await printWorkspace([
    ...reportObjects(),
    {
      id: COLLEAGUES,
      kind: 'role',
      key: 'x_colleagues',
      rev: 1,
      body: {
        name: { en: 'Colleagues' },
        grants: {},
        rules: { [DEAL]: { read: { allow: true, when } } },
      },
    } as ConfigObject,
  ]);
  await grantFeatures(ws.tenantId, REPORT_FEATURES);
  const { admin, viewer } = ws.members;
  const values = { [NAME]: 'Of a colleague', [STAGE]: 'lead' };
  dealId = (await (await accessOf(ws, admin.userId)).store.create(DEAL, { values })).id;
  teamId = (await saveGroup(ws.db, actor, { key: 'report_team', name: { en: 'Team' } })).id;
  await setUserRoles(ws.db, actor, viewer.userId, [COLLEAGUES]);
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
}, 240_000);
beforeEach(async () => {
  stubEnv();
  await place(ws.members.viewer.userId, ws.members.admin.userId);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeJobsHarness();
  resetJobs();
  await closeConnections();
  vi.resetModules();
});

describe('a made file follows the units and groups of its person', () => {
  it.each([
    ['reports.export', () => ({ pageId: REPORTS.main, vars: {}, format: 'xlsx' })],
    ['print.render', () => ({ pageId: TEMPLATES.deal, recordId: dealId })],
  ])('%s', async (procedure, input) => {
    const asked = await call<{ outputId: string }>(procedure, input());
    expect(asked.status, JSON.stringify(asked.data)).toBe(200);
    const { outputId } = asked.data;
    await run();
    const made = await readOutput(ws.db, outputId);
    expect(made?.state, made?.error ?? '').toBe('done');
    const download = () =>
      call<{ data?: { issues?: unknown } }>('print.outputDownload', { outputId });
    expect((await download()).status).toBe(200);

    // They keep every colleague and lose none of what they read: another group of the same people
    // is another place all the same.
    const other = await saveGroup(ws.db, actor, {
      key: `other_${newId().slice(-8)}`,
      name: { en: 'Other' },
    });
    const { admin, viewer } = ws.members;
    await setGroupMembers(ws.db, actor, other.id, [admin.userId, viewer.userId]);
    resetLoaderCaches();
    const stale = await download();
    expect(stale.status, JSON.stringify(stale.data)).toBe(422);
    expect(stale.data.data?.issues).toEqual([{ path: 'outputId', code: 'print_stale' }]);
  });
});
