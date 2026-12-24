// What the KOF2 and KOF5 harnesses share (T21CS14a: `replay-kv2.ts`, `workset-kv5.ts`): a CRM
// tenant with offline use and one working set of deals, and an enrolled device of one member, whose
// tab is the runtime's own binding, queue, replayer and working sets on fake-indexeddb against the
// real server (`runtime-api.ts`), as in `replay.test.ts`.
import { setUserRoles } from '@erp/permissions/server';
import type { RecordRow, Values } from '@erp/records/model';
import { expect } from 'vitest';
import '../../../runtime/test/device/fake-idb.ts';
import { createRuntimeQueryClient } from '../../../runtime/src/data/cache.ts';
import { ME_KEY } from '../../../runtime/src/data/keys.ts';
import { startOffline } from '../../../runtime/src/offline-app/binding.ts';
import {
  enrollDevice,
  loadGrant,
  unwrapDeviceKey,
} from '../../../runtime/src/offline-app/grant.ts';
import { createWorkingSets, type WorkingSets } from '../../../runtime/src/offline-app/workset.ts';
import { rawKey } from '../../../runtime/test/device/fake-idb.ts';
import { FakeChannel, FakeLocks, fakeConnection } from '../../../runtime/test/tabs-fakes.ts';
import { testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  ROLE_IDS,
  STAGE,
} from '../procedures/support.ts';
import { runtimeApi } from './runtime-api.ts';
import { DEVICE_COPY_FEATURE, grantOffline, OFFLINE_FEATURE, rpc } from './support.ts';

/** Records made, changed or read at the same time: the transactions one tenant may have at once. */
const PARALLEL = 4;

export const deal = (name: string, amount = 1000): Values => ({
  [NAME]: name,
  [STAGE]: 'lead',
  [AMOUNT]: { amount, currency: 'EUR' },
});

/** `work` for each of `items`, `PARALLEL` at a time; the answers in the order of the items. */
export async function inBatches<T, R>(
  items: readonly T[],
  work: (item: T, at: number) => Promise<R>,
): Promise<R[]> {
  const done: R[] = [];
  for (let at = 0; at < items.length; at += PARALLEL) {
    const part = items.slice(at, at + PARALLEL);
    done.push(...(await Promise.all(part.map((item, n) => work(item, at + n)))));
  }
  return done;
}

/** The tenant: its worker, who has the device, and a colleague; both may do all with deals. */
export async function offlineTenant(maxRows: number) {
  const app = testApp();
  const w = await crmWorkspace();
  const worker: Member = w.mover;
  const colleague: Member = w.members.admin;
  const actor = { userId: null, staffId: null, requestId: 'kpi-offline' };
  await setUserRoles(w.db, actor, worker.userId, [ROLE_IDS.admin]);
  await grantOffline(w.tenantId, [OFFLINE_FEATURE, DEVICE_COPY_FEATURE, 'changes.feed']);

  /** A call of the colleague, straight to the server. */
  async function byColleague<T = RecordRow>(procedure: string, input: object): Promise<T> {
    const { status, data } = await rpc<T>(app, colleague.session, w.host, procedure, input);
    expect(status, JSON.stringify(data)).toBe(200);
    return data;
  }
  await byColleague('offline.settingsSet', { allowed: true, maxDays: 3, roleIds: null });
  await byColleague('offline.workingSetSet', { typeId: DEAL, filter: null, maxRows });
  return { app, w, worker, colleague, byColleague };
}
type Tenant = Awaited<ReturnType<typeof offlineTenant>>;

/** The worker's device, enrolled through the server, with nothing downloaded yet. */
export async function enrolledDevice({ app, w, worker }: Tenant) {
  const wire = runtimeApi(app, { host: w.host, session: worker.session });
  const { api } = wire;
  const me = (await api.me.get()) as { user: { id: string }; tenant: { id: string } };
  const profile = { tenantId: me.tenant.id, userId: me.user.id };
  const name = `${profile.tenantId}:${profile.userId}`;
  await enrollDevice(api, 'Test phone', me as never, rawKey().raw);
  const deviceKey = (await unwrapDeviceKey(name)) as CryptoKey;
  const offlineKey = (await loadGrant(name))?.key as CryptoKey;
  const workingSets = createWorkingSets({ api, profile: name, deviceKey, now: Date.now });

  /** The one tab of the device, online; `sets` stands in for its working sets to watch them. */
  async function openTab(sets: WorkingSets = workingSets) {
    const connection = fakeConnection('online');
    const client = createRuntimeQueryClient();
    client.setQueryData(ME_KEY, me);
    const binding = await startOffline({
      api,
      client: () => client,
      connection,
      profile,
      offlineKey,
      workingSets: sets,
      policy: () => api.offline.policy(),
      locks: new FakeLocks(),
      channel: new FakeChannel(`erp.offline.${name}`),
      onAuth: () => {
        throw new Error('The session of the device ended.');
      },
      onRefresh: () => {},
    });
    const stop = async () => {
      await binding.stop();
      client.clear();
    };
    return { binding, connection, client, stop };
  }
  return { wire, api, workingSets, openTab };
}
