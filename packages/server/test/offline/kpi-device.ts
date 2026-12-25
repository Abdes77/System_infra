// What the KOF2 and KOF5 harnesses share (T21CS14a; replay-kv2.ts, workset-kv5.ts): a CRM tenant
// with offline use, a working set of deals and the change feed on; a worker who enrolled a device,
// and a colleague who works on the server; and one browser tab of the worker with the runtime's own
// binding, queue, replayer and working sets on fake-indexeddb, sending to the real server through
// `runtime-api.ts`. The way of replay.test.ts, without its cases.
import type { ConfigObject } from '@erp/config';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordRow, Values } from '@erp/records/model';
import { expect } from 'vitest';
import { createRuntimeQueryClient } from '../../../runtime/src/data/cache.ts';
import { ME_KEY } from '../../../runtime/src/data/keys.ts';
import { startOffline } from '../../../runtime/src/offline-app/binding.ts';
import {
  enrollDevice,
  loadGrant,
  unwrapDeviceKey,
} from '../../../runtime/src/offline-app/grant.ts';
import { createWorkingSets } from '../../../runtime/src/offline-app/workset.ts';
import { rawKey } from '../../../runtime/test/device/fake-idb.ts';
import { FakeChannel, FakeLocks, fakeConnection } from '../../../runtime/test/tabs-fakes.ts';
import { testApp } from '../../src/testing.ts';
import { AMOUNT, crmWorkspace, DEAL, NAME, STAGE } from '../procedures/support.ts';
import { runtimeApi } from './runtime-api.ts';
import { DEVICE_COPY_FEATURE, grantOffline, OFFLINE_FEATURE, rpc } from './support.ts';

const FIELD_WORK = '0190f300-0000-7000-8000-000000002141';
const all = { allow: true };
const fieldWork = {
  id: FIELD_WORK,
  kind: 'role',
  key: 'x_kof_field_work',
  rev: 1,
  body: {
    name: { en: 'Field work' },
    grants: {},
    rules: { [DEAL]: { read: all, create: all, update: all, delete: all } },
  },
} as unknown as ConfigObject;

/** Records made at the same time while seeding. */
const PARALLEL = 20;

export const deal = (name: string, amount = 1000): Values => ({
  [NAME]: name,
  [STAGE]: 'lead',
  [AMOUNT]: { amount, currency: 'EUR' },
});

/** `work` for each item, `PARALLEL` at a time, the answers in the order of the items. */
export async function each<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const done: R[] = [];
  for (let at = 0; at < items.length; at += PARALLEL) {
    done.push(...(await Promise.all(items.slice(at, at + PARALLEL).map(work))));
  }
  return done;
}

/** The tenant; its deals are a working set of at most `maxRows` rows. */
export async function offlineWorkspace(maxRows: number) {
  const app = testApp();
  const w = await crmWorkspace('standard', [fieldWork]);
  const worker = w.mover;
  const colleague = w.members.admin;
  const actor = { userId: null, staffId: null, requestId: 'kpi-offline' };
  await setUserRoles(w.db, actor, worker.userId, [FIELD_WORK]);
  await grantOffline(w.tenantId, [OFFLINE_FEATURE, DEVICE_COPY_FEATURE, 'changes.feed']);

  /** A call of the colleague, straight to the server. */
  async function byColleague<T = RecordRow>(procedure: string, input: object): Promise<T> {
    const { status, data } = await rpc<T>(app, colleague.session, w.host, procedure, input);
    expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
    return data;
  }
  await byColleague('offline.settingsSet', { allowed: true, maxDays: 3, roleIds: null });
  await byColleague('offline.workingSetSet', { typeId: DEAL, filter: null, maxRows });
  /** Deals of the names, made by the colleague. */
  const seedDeals = (names: readonly string[]) =>
    each(names, (name) => byColleague('records.create', { typeId: DEAL, values: deal(name) }));

  return { app, w, worker, byColleague, seedDeals };
}
export type OfflineWorkspace = Awaited<ReturnType<typeof offlineWorkspace>>;

/** Enrols the worker's device through the server and opens one tab on it, without a connection. */
export async function openDevice({ app, w, worker }: OfflineWorkspace) {
  const wire = runtimeApi(app, { host: w.host, session: worker.session });
  const { api } = wire;
  const me = (await api.me.get()) as { user: { id: string }; tenant: { id: string } };
  const profile = { tenantId: me.tenant.id, userId: me.user.id };
  const name = `${profile.tenantId}:${profile.userId}`;
  await enrollDevice(api, 'KPI phone', me as never, rawKey().raw);
  const config = await rpc<{ config: { recordTypes: { id: string }[] } }>(
    app,
    worker.session,
    w.host,
    'config.resolved',
  );
  const { recordTypes } = config.data.config;
  const deviceKey = (await unwrapDeviceKey(name)) as CryptoKey;
  const sets = createWorkingSets({ api, profile: name, deviceKey, now: Date.now });
  const connection = fakeConnection('offline');
  const client = createRuntimeQueryClient();
  client.setQueryData(ME_KEY, me);
  const refusals: string[] = [];
  const binding = await startOffline({
    api,
    client: () => client,
    connection,
    profile,
    offlineKey: (await loadGrant(name))?.key as CryptoKey,
    recordTypes: () => recordTypes as never,
    workingSets: sets,
    policy: () => api.offline.policy(),
    locks: new FakeLocks(),
    channel: new FakeChannel(`erp.offline.${name}`),
    onAuth: () => refusals.push('auth'),
    onRefresh: () => refusals.push('refresh'),
  });
  return {
    wire,
    sets,
    connection,
    client,
    binding,
    /** What ended the sending: a refused session or an old build. */
    refusals,
    async close() {
      await binding.stop();
      client.clear();
    },
  };
}
