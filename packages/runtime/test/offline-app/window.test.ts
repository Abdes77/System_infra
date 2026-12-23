// The end of the offline window (T21CS12a, docs/design/part-21.md 2.5, 5.2 case T21C 8; permissions
// §5.5; Q21.51): past `until`, and with a clock set back more than 10 minutes behind the latest time
// this device has seen, a start shows nothing (`bootOffline` answers null) and no read is answered
// from the device: neither its copy nor its working sets, and neither for a page that starts then nor
// for one that was open before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listKey } from '../../src/data/keys.ts';
import { listOptions, recordOptions } from '../../src/data/queries.ts';
import { bootOffline } from '../../src/device/boot-offline.ts';
import {
  createRuntimeQueryClient,
  createWorkingSets,
  loadGrant,
  type RuntimeApi,
  unwrapDeviceKey,
} from '../../src/index.ts';
import {
  type OfflineApi,
  type OfflineBinding,
  startOffline,
} from '../../src/offline-app/binding.ts';
import { rawStores } from '../device/fake-idb.ts';
import { fakeConnection, idle, watchCrypto } from '../tabs-fakes.ts';
import {
  DAY,
  download,
  enrol,
  freshBrowser,
  MINUTE,
  meOf,
  NOW,
  nameOf,
  openCopy,
  type Profile,
  row,
  TYPE,
  until,
  VERSIONS,
} from './support.ts';

watchCrypto();

const A: Profile = { tenantId: 'ten', userId: 'user-a' };
const NAME = nameOf(A);
const UNTIL = NOW + 3 * DAY;
const QUERY = { typeId: TYPE };
const LIST = listKey(A.tenantId, QUERY);
const COPIED = row('r1', { name: 'in the copy' });
const KEPT = row('r2', { name: 'in the working set' });
/** The record type, as the configuration gives it. */
const DEAL = { id: TYPE, key: 'deal', storage: 'json', labelFieldId: 'name', fields: [] } as never;

let opened: OfflineBinding[];

/** What a past visit left: `me`, a list, the working set and the grant; the window opens at `NOW`. */
async function visited(): Promise<void> {
  const { deviceKey } = await enrol(A);
  const store = await openCopy(A, deviceKey);
  const plain = { ...VERSIONS, items: [], digest: null };
  await store.put(['me'], 'me', null, meOf(A), plain);
  const page = { pages: [{ rows: [COPIED], nextCursor: null }], pageParams: [null] };
  const items = [{ t: TYPE, i: COPIED.id, v: 1 }];
  await store.put(LIST, 'list', TYPE, page, { ...VERSIONS, items, digest: 'd1' });
  await store.writeLastScreen({ path: '/', keys: [['me'], [...LIST]] });
  await store.writeIndex();
  await download(A, deviceKey, [KEPT]);
}

const lost = async () => {
  throw new TypeError('Failed to fetch');
};

/** The page's offline use without a connection, as the app starts it. */
async function openPage(): Promise<OfflineBinding> {
  const deviceKey = (await unwrapDeviceKey(NAME)) as CryptoKey;
  const binding = await startOffline({
    api: { records: {}, me: { get: lost } } as unknown as OfflineApi,
    client: () => undefined,
    connection: fakeConnection('offline'),
    profile: A,
    offlineKey: (await loadGrant(NAME))?.key as CryptoKey,
    recordTypes: () => [DEAL],
    workingSets: createWorkingSets({
      api: { records: { list: lost as never } },
      profile: NAME,
      deviceKey,
      now: Date.now,
    }),
    onAuth: () => {},
    onRefresh: () => {},
  });
  opened.push(binding);
  return binding;
}

/** What the runtime's reads answer through `offline`: rows by name, or the code they fail with. */
async function shown(offline: OfflineBinding) {
  const api = { records: { list: lost, get: lost } } as unknown as RuntimeApi;
  const client = createRuntimeQueryClient();
  const read = async <T>(asked: Promise<T>) =>
    asked.catch((error: unknown) => (error as { code?: string }).code);
  const names = (value: unknown) => JSON.stringify(value)?.match(/in the (copy|working set)/g);
  const other = { ...QUERY, limit: 7 };
  const answers = {
    copy: await read(client.fetchInfiniteQuery(listOptions(api, A.tenantId, QUERY, offline))),
    set: await read(client.fetchInfiniteQuery(listOptions(api, A.tenantId, other, offline))),
    record: await read(client.fetchQuery(recordOptions(api, A.tenantId, TYPE, KEPT.id, offline))),
  };
  client.clear();
  const { source } = offline;
  return {
    open: source.open(),
    stored: names(await source.stored(LIST)) ?? null,
    workingSet: names(await source.workingSet(TYPE)) ?? null,
    list: names(answers.copy) ?? answers.copy,
    listOfSet: names(answers.set) ?? answers.set,
    record: names(answers.record) ?? answers.record,
  };
}

const EVERYTHING = {
  open: true,
  stored: ['in the copy'],
  workingSet: ['in the working set'],
  list: ['in the copy'],
  listOfSet: ['in the working set'],
  record: ['in the working set'],
};
const NOTHING = {
  open: false,
  stored: null,
  workingSet: null,
  list: 'OFFLINE',
  listOfSet: 'OFFLINE',
  record: 'OFFLINE',
};

const seenAt = async () => Date.parse((await loadGrant(NAME))?.stamp.seenAt ?? '');

beforeEach(async () => {
  await freshBrowser();
  opened = [];
});

afterEach(async () => {
  for (const binding of opened) await binding.stop();
  await idle();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the window by time', () => {
  it('T21C 8: past until a start answers null and nothing on the device is shown', async () => {
    await visited();
    // Control: one millisecond before the end everything is there.
    vi.setSystemTime(UNTIL - 1);
    expect(await bootOffline(Date.now())).toMatchObject({ offline: true });
    expect(await shown(await openPage())).toEqual(EVERYTHING);
    for (const late of [UNTIL, UNTIL + MINUTE, UNTIL + 400 * DAY]) {
      vi.setSystemTime(late);
      const before = await rawStores();
      expect(await bootOffline(Date.now())).toBeNull();
      expect(await shown(await openPage())).toEqual(NOTHING);
      // Kept for the next answer of the server, and a clock too late does not raise the guard.
      expect(await rawStores()).toEqual(before);
    }
  });

  it('T21C 8: a page that is open when the window ends shows nothing from then on, and is told', async () => {
    await visited();
    const page = await openPage();
    expect(await shown(page)).toEqual(EVERYTHING);
    const told = vi.fn();
    page.subscribe(told);
    await vi.advanceTimersByTimeAsync(UNTIL - Date.now());
    await until(() => told.mock.calls.length > 0, 'the end was told', 0);
    expect(await shown(page)).toEqual(NOTHING);
  });
});

describe('the window with the clock set back', () => {
  it('T21C 8: more than 10 minutes behind the last start, a start answers null and nothing is shown', async () => {
    await visited();
    const last = NOW + 2 * DAY;
    vi.setSystemTime(last);
    // This start raises the guard; its page is closed again.
    expect(await bootOffline(Date.now())).not.toBeNull();
    expect(await seenAt()).toBe(last);
    for (const back of [last - 10 * MINUTE - 1, NOW + DAY, NOW, NOW - DAY]) {
      vi.setSystemTime(back);
      expect(await bootOffline(Date.now())).toBeNull();
      expect(await shown(await openPage())).toEqual(NOTHING);
      // Being asked at the wrong time does not lower the guard.
      expect(await seenAt()).toBe(last);
    }
    // Control: 10 minutes exactly are allowed.
    vi.setSystemTime(last - 10 * MINUTE);
    expect(await bootOffline(Date.now())).not.toBeNull();
    expect(await shown(await openPage())).toEqual(EVERYTHING);
  });

  it('T21C 8: a page that stays open while the clock is set back shows nothing either', async () => {
    await visited();
    const page = await openPage();
    // Two days without a connection, in use.
    vi.setSystemTime(NOW + 2 * DAY);
    expect(await shown(page)).toEqual(EVERYTHING);
    // Set back to the time the page was opened at, to look for two days more.
    const told = vi.fn();
    page.subscribe(told);
    vi.setSystemTime(NOW);
    expect(await shown(page)).toEqual(NOTHING);
    // What is on screen is drawn again without it.
    await until(() => told.mock.calls.length > 0, 'the page was told', 0);
    expect(await shown(page)).toEqual(NOTHING);
    vi.setSystemTime(NOW + 2 * DAY + MINUTE);
    expect(await shown(page)).toEqual(EVERYTHING);
  });

  it('T21C 8: a time the open page saw counts before it is written to the device', async () => {
    await visited();
    const page = await openPage();
    // The device writes the guard at most once a minute.
    const last = NOW + MINUTE - 1;
    vi.setSystemTime(last);
    expect(await shown(page)).toEqual(EVERYTHING);
    expect(await seenAt()).toBe(NOW);
    const told = vi.fn();
    page.subscribe(told);
    vi.setSystemTime(last - 10 * MINUTE - 1);
    expect(await shown(page)).toEqual(NOTHING);
    // The grant was read from the device again, with the earlier time in it: the window stays closed.
    await until(() => told.mock.calls.length > 0, 'the page was told', 0);
    await idle();
    expect(await shown(page)).toEqual(NOTHING);
    expect(await seenAt()).toBe(NOW);
  });
});
