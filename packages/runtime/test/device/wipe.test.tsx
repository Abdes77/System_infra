// The wipes while the app runs (T13AS08, docs/design/part-13.md 2.9; Q13.12): `DeviceBoot.follow`
// with a `me` without `device.copy`, of a support session, under new versions, of the same
// versions and of another user; and `RuntimeDataProvider`, which hands it every new `me`. Over a
// store on an in-memory IndexedDB (fake-indexeddb). Timers are fake except `setImmediate`, which
// fake-indexeddb schedules with.
import type { RecordRow } from '@erp/records/model';
import { QueryClient } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME_KEY, recordKey } from '../../src/data/keys.ts';
import {
  bootWithoutCopy,
  createRuntimeQueryClient,
  DEVICE_INDEX_AAD,
  type DeviceBoot,
  type DeviceEntryRow,
  type DeviceMe,
  type DeviceOpenAnswer,
  type DeviceProfileRow,
  importDeviceKey,
  PERSIST_INTERVAL_MS,
  POLL_MS,
  RuntimeDataProvider,
  unseal,
  wipeAllDeviceCopies,
} from '../../src/index.ts';
import { fakeApi, meOf, Probe, row } from '../data/helpers.tsx';
import { rawKey, rawRows } from './fake-idb.ts';

const TENANT = 't1';
const PROFILE = 't1:u1';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const TASK = 'task';
const DIGEST = 'digest-task-0001';
const V1 = { permissionsVersion: 1, configVersion: 1 };
const ME: DeviceMe = {
  ...meOf(),
  grants: {
    customize: false,
    manageMembers: false,
    'config.edit.pages': false,
    'config.edit.data': false,
    'config.edit.workflows': false,
    'config.edit.roles': false,
    'config.publish': false,
  },
  features: ['core', 'device.copy'],
};
const meWith = (over: Partial<DeviceMe>): DeviceMe => ({ ...ME, ...over });
const SUPPORT = { staffId: 's1', expiresAt: '2026-12-09T00:00:00.000Z' };

function answer(raw: string): DeviceOpenAnswer {
  return {
    mode: 'device',
    storeId: STORE_ID,
    key: raw,
    fresh: true,
    me: ME,
    types: [{ typeId: TASK, digest: DIGEST, offDevice: [] }],
    same: [],
    changed: [],
    checkedAt: '2026-12-08T00:00:00.000Z',
  } as DeviceOpenAnswer;
}

/** A few real `setImmediate` turns, for IndexedDB work already under way. */
async function turns(n = 20): Promise<void> {
  for (let k = 0; k < n; k++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Repeats `check` (an async read) until it holds or real time runs out. */
async function eventually(check: () => Promise<boolean>, ms = 10_000): Promise<void> {
  const end = performance.now() + ms;
  while (!(await check()) && performance.now() < end) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

const entries = async () => (await rawRows()).entries as DeviceEntryRow[];
const profiles = async () => (await rawRows()).profiles as DeviceProfileRow[];

/** A boot of `t1:u1` with an empty profile, and its raw key. */
async function startBoot(): Promise<{ boot: DeviceBoot; raw: string }> {
  const { raw } = rawKey();
  const boot = await bootWithoutCopy(answer(raw));
  if (!boot) throw new Error('no boot');
  return { boot, raw };
}

/** Stores one record entry of `id` under `versions`, as an earlier write did. */
async function store(
  boot: DeviceBoot,
  id: string,
  versions: { permissionsVersion: number; configVersion: number },
): Promise<void> {
  const r = { ...row(id, { title: id.toUpperCase() }), typeId: TASK } as RecordRow;
  const wrote = await boot.store.put(recordKey(TENANT, TASK, id), 'record', TASK, r, {
    ...versions,
    items: [{ t: TASK, i: id, v: r.version }],
    digest: DIGEST,
  });
  expect(wrote).toBe(true);
}

/** The ids the sealed index of the profile lists. */
async function indexIds(raw: string): Promise<string[]> {
  const profile = (await profiles())[0];
  if (!profile?.index) return [];
  const opened = (await unseal(await importDeviceKey(raw), profile.index, DEVICE_INDEX_AAD)) as {
    items: { i: string }[];
  } | null;
  return (opened?.items ?? []).map((item) => item.i).sort();
}

let mounted: { root: Root; host: HTMLElement } | null;

beforeEach(async () => {
  await wipeAllDeviceCopies();
  mounted = null;
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});

afterEach(async () => {
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
  await turns();
});

describe('DeviceBoot.follow', () => {
  it('wipes the profile and stops writing when me lacks device.copy', async () => {
    const { boot } = await startBoot();
    await store(boot, 'a', V1);
    const client = new QueryClient();
    client.setQueryData(ME_KEY, ME);
    const stop = boot.attach(client);

    await boot.follow(meWith({ features: ['core'] }));
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });

    // Nothing is written any more, even with the feature back in the client.
    await client.fetchQuery({
      queryKey: recordKey(TENANT, TASK, 'b'),
      queryFn: async () => ({ ...row('b'), typeId: TASK }),
    });
    await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS * 2);
    await turns();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
    stop();
  });

  it('wipes the profile in a support session', async () => {
    const { boot } = await startBoot();
    await store(boot, 'a', V1);
    await boot.follow(meWith({ support: SUPPORT }));
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('drops only the entries of the old versions under a new version, and rewrites the index', async () => {
    const { boot, raw } = await startBoot();
    const V2 = { permissionsVersion: 2, configVersion: 1 };
    await store(boot, 'a', V1);
    await store(boot, 'b', V1);
    await store(boot, 'c', V2);
    await boot.store.writeIndex();
    expect(await indexIds(raw)).toEqual(['a', 'b', 'c']);

    await boot.follow(meWith(V2));
    const left = await entries();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject(V2);
    expect(await indexIds(raw)).toEqual(['c']);
    expect(await profiles()).toHaveLength(1);

    // A new configuration version drops the rest the same way.
    const V3 = { permissionsVersion: 2, configVersion: 3 };
    await boot.follow(meWith(V3));
    expect(await entries()).toEqual([]);
    expect(await indexIds(raw)).toEqual([]);
  });

  it('keeps everything for the same versions and features', async () => {
    const { boot } = await startBoot();
    await store(boot, 'a', V1);
    await boot.follow(meWith({}));
    await boot.follow(meWith({ features: ['device.copy', 'core', 'core'] }));
    expect(await entries()).toHaveLength(1);
    expect((await profiles()).map((p) => p.profile)).toEqual([PROFILE]);
    expect(boot.wiped).toBe(false);
  });

  // T13AS11 (review of T13AS08, open point 1): the profile of the page's user is not this
  // address's one any more once a `me` of someone else arrives (another tab signed in).
  for (const [who, other] of [
    ['user', meWith({ user: { ...ME.user, id: 'u2' } })],
    ['tenant', meWith({ tenant: { ...ME.tenant, id: 't2' } })],
  ] as const) {
    it(`wipes the profile and stops writing for a me of another ${who}`, async () => {
      const { boot } = await startBoot();
      await store(boot, 'a', V1);
      const client = new QueryClient();
      client.setQueryData(ME_KEY, ME);
      const stop = boot.attach(client);

      await boot.follow(other);
      expect(boot.wiped).toBe(true);
      expect(await rawRows()).toEqual({ profiles: [], entries: [] });
      await client.fetchQuery({
        queryKey: recordKey(TENANT, TASK, 'b'),
        queryFn: async () => ({ ...row('b'), typeId: TASK }),
      });
      await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS * 2);
      await turns();
      expect(await rawRows()).toEqual({ profiles: [], entries: [] });
      stop();
    });
  }

  // T13AS11 (review of T13AS06): the stored configuration was resolved under the features of its
  // time; a change of features moves neither version, so the configuration is dropped.
  it('drops the stored configuration, and nothing else, when the features change', async () => {
    const { boot } = await startBoot();
    await store(boot, 'a', V1);
    const stored = { ...V1, items: [], digest: null };
    expect(await boot.store.put(['config'], 'config', null, { pages: [] }, stored)).toBe(true);
    expect(await boot.store.put(ME_KEY, 'me', null, ME, stored)).toBe(true);
    const kinds = async () => (await entries()).map((e) => e.kind).sort();
    expect(await kinds()).toEqual(['config', 'me', 'record']);

    await boot.follow(meWith({ features: ['core', 'device.copy', 'reports'] }));
    expect(await kinds()).toEqual(['me', 'record']);
    expect(boot.wiped).toBe(false);
  });

  it('writes after new versions only from a client whose me carries them', async () => {
    const { boot } = await startBoot();
    const V2 = { permissionsVersion: 2, configVersion: 1 };
    const behind = new QueryClient();
    behind.setQueryData(ME_KEY, ME);
    const ahead = new QueryClient();
    ahead.setQueryData(ME_KEY, meWith(V2));
    const stops = [boot.attach(behind), boot.attach(ahead)];
    await boot.follow(meWith(V2));

    for (const [client, id] of [
      [behind, 'old'],
      [ahead, 'new'],
    ] as const) {
      await client.fetchQuery({
        queryKey: recordKey(TENANT, TASK, id),
        queryFn: async () => ({ ...row(id), typeId: TASK }),
      });
    }
    await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
    await eventually(async () => (await entries()).length > 0);
    await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
    await turns();
    const left = await entries();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject(V2);
    for (const stop of stops) stop();
  });
});

describe('RuntimeDataProvider hands every new me to the boot', () => {
  async function mount(node: ReactNode): Promise<void> {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    mounted = { root, host };
    await act(async () => root.render(node));
  }

  /** Mounts the provider with `boot`; `me.get` answers what `answers` holds at each call. */
  async function mountWith(boot: DeviceBoot, answers: { me: DeviceMe }) {
    const a = { ...row('a', { title: 'A' }), typeId: TASK } as RecordRow;
    const fake = fakeApi([a]);
    fake.me.mockImplementation(async () => answers.me as unknown as ReturnType<typeof meOf>);
    await mount(
      <RuntimeDataProvider
        api={fake.api}
        queryClient={createRuntimeQueryClient()}
        device={boot}
        fallback={<p>loading me</p>}
      >
        <Probe />
      </RuntimeDataProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    return fake;
  }

  /** Runs the 30-second poll of `me` once. */
  const poll = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });

  it('drops the old entries when me answers under a new permissionsVersion', async () => {
    const { boot } = await startBoot();
    await store(boot, 'old', V1);
    const answers = { me: ME };
    await mountWith(boot, answers);
    await turns();
    expect(await entries()).toHaveLength(1);

    answers.me = meWith({ permissionsVersion: 2 });
    await poll();
    await eventually(async () => !(await entries()).some((e) => e.permissionsVersion === 1));
    expect((await entries()).filter((e) => e.permissionsVersion === 1)).toEqual([]);
    expect(await profiles()).toHaveLength(1);
  });

  it('wipes the profile when me answers without device.copy', async () => {
    const { boot } = await startBoot();
    await store(boot, 'old', V1);
    const answers = { me: ME };
    await mountWith(boot, answers);
    await turns();
    expect(await profiles()).toHaveLength(1);

    answers.me = meWith({ features: ['core'] });
    await poll();
    await eventually(async () => (await profiles()).length === 0);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('wipes the profile when me answers a support session', async () => {
    const { boot } = await startBoot();
    await store(boot, 'old', V1);
    const answers = { me: ME };
    await mountWith(boot, answers);
    answers.me = meWith({ support: SUPPORT });
    await poll();
    await eventually(async () => (await profiles()).length === 0);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('keeps writing under the versions it follows', async () => {
    const { boot } = await startBoot();
    const answers = { me: ME };
    await mountWith(boot, answers);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
    });
    await eventually(async () =>
      (await entries()).some((e) => e.kind === 'list' && e.typeId === TASK),
    );
    const list = (await entries()).find((e) => e.kind === 'list');
    expect(list).toMatchObject(V1);
  });
});
