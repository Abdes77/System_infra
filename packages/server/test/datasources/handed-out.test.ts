// A role that a data source names, down to the rows (permissions.md §2.16): whoever only manages
// members can neither take it nor read by it. The doors are in ../procedures/delegation-doors.test.ts.
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createRoleCache, getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { rowsCache, setSourceRows } from '../../src/datasources/index.ts';
import { testApp } from '../../src/testing.ts';
import { answer, ROLE_IDS } from '../procedures/support.ts';
import { type OutsideServer, startServer, tag } from './support.ts';
import {
  actor,
  roleObject,
  type SourceWorkspace,
  sourceObject,
  sourceWorkspace,
} from './workspace.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const BOARD = newId();
const LEAD = newId();
const SOURCE = newId();
let out: OutsideServer;
let w: SourceWorkspace;
const wasCache = setSourceRows(rowsCache());

beforeAll(async () => {
  out = await startServer();
  w = await sourceWorkspace([
    roleObject(BOARD),
    roleObject(LEAD, { manageMembers: true }),
    sourceObject(SOURCE, { cacheSeconds: 0, roles: [BOARD] }),
  ]);
  await w.connect({ secrets: { token: `tok-${tag()}` } });
}, 180_000);
afterAll(async () => {
  setSourceRows(wasCache);
  resetLoaderCaches();
  await out?.close();
  await closeConnections();
  vi.resetModules();
});

it('only who is given the data source hands out the role that opens it', async () => {
  out.json({ items: [{ number: 'BOARD-ONLY-1' }] });
  const app = w.app();
  const { mover: lead, db } = w.ws;
  const rpc = testApp({ now: () => 0, roles: createRoleCache({ ttlMs: 0 }) });
  const setRoles = (userId: string, ...roleIds: string[]) =>
    answer<{ data?: { issues?: unknown } }>(
      rpc.as(lead.session, w.ws.host).call('members.setRoles', { userId, roleIds }),
    );
  await setUserRoles(db, actor, lead.userId, [LEAD]);

  for (const id of [ROLE_IDS.admin, BOARD]) {
    const refused = await setRoles(lead.userId, LEAD, id);
    expect(refused.status).toBe(422);
    expect(refused.data.data?.issues).toEqual([
      { path: `roleIds.${id}`, code: 'exceeds_own_rights' },
    ]);
  }
  expect(await getUserRoleIds(db, lead.userId)).toEqual([LEAD]);
  expect(await app.given(lead)).toEqual([]);
  expect((await app.rows(lead, SOURCE)).status).toBe(404);

  // Given the role by somebody who may, they read the rows and hand it on.
  await setUserRoles(db, actor, lead.userId, [LEAD, BOARD]);
  expect((await app.rows(lead, SOURCE)).data.rows).toEqual([['BOARD-ONLY-1']]);
  const handedOn = await setRoles(w.ws.members.viewer.userId, ROLE_IDS.viewer, BOARD);
  expect(handedOn.status, JSON.stringify(handedOn.data)).toBe(200);
});
