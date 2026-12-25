// The imports that run on the server, as the runtime follows them (`CsvTransfer.jobs`, TUI06S07):
// the pace of reading, a hidden tab, cancelling, the refresh at the end, and that nothing of an
// import is left after a sign-out, another user or tenant, or a change of rights.
import { type CsvImportJob, type CsvImportJobs, type CsvTransfer, useCsv } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { act, type ReactNode, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isFresh } from '../../src/data/cache.ts';
import { loadImportJobs } from '../../src/data/use-import-jobs.ts';
import {
  bootWithoutCopy,
  clearRuntimeCache,
  createRuntimeQueryClient,
  type DeviceBoot,
  type DeviceOpenAnswer,
  PERSIST_INTERVAL_MS,
  type RuntimeApi,
  RuntimeDataProvider,
  wipeAllDeviceCopies,
} from '../../src/index.ts';
import { rawKey, rawRows } from '../device/fake-idb.ts';
import {
  type Deferred,
  deferred,
  FakeApiError,
  fakeApi,
  meOf,
  Probe as RecordsProbe,
  tick,
} from './helpers.tsx';

type Status = CsvImportJob['status'];
interface Progress {
  status: Status;
  rows: number;
  done: number;
  created: number;
  updated: number;
  failed: number;
  errors: CsvImportJob['errors'];
  finishedAt: string | null;
}
const progress = (over: Partial<Progress> = {}): Progress => ({
  status: 'running',
  rows: 1000,
  done: 0,
  created: 0,
  updated: 0,
  failed: 0,
  errors: [],
  finishedAt: null,
  ...over,
});
/** A row error quotes a cell: what must never be seen by another user or be stored. */
const SECRET = 'cell-of-user-a-7f31';
const secretError = { row: 2, field: 'title', message: SECRET };

const csvMe = (over: Parameters<typeof meOf>[0] = {}) => ({
  ...meOf(over),
  features: ['core', 'records.csv'],
});

function importApi() {
  const fake = fakeApi();
  fake.me.mockImplementation(async () => csvMe());
  let count = 0;
  const start = vi.fn(
    async (_input: { typeId: string; mode: string; csv: string }) =>
      ({ importId: `import-${++count}`, rows: 1000 }) as { importId: string; rows: number },
  );
  const status = vi.fn(async (_input: { importId: string }, _options?: { signal?: AbortSignal }) =>
    progress(),
  );
  const cancel = vi.fn(async (_input: { importId: string }) => ({
    status: 'cancelled' as Status,
  }));
  const importCsv = vi.fn(async () => ({
    dryRun: false,
    rows: 1,
    created: 1,
    updated: 0,
    failed: 0,
    errors: [],
  }));
  const api = {
    ...fake.api,
    records: {
      ...fake.api.records,
      importCsv,
      importStart: start,
      importStatus: status,
      importCancel: cancel,
    },
  } as unknown as RuntimeApi;
  return { ...fake, api, start, status, cancel, importCsv };
}

let csv: CsvTransfer | null = null;
/** Every import any render has seen, so a value shown for one render only is caught too. */
let shown: (CsvImportJob | null)[] = [];
function Probe() {
  csv = useCsv();
  shown.push(csv?.jobs?.current('task') ?? null);
  return null;
}
function jobs(): CsvImportJobs {
  if (!csv?.jobs) throw new Error('the runtime offers no jobs');
  return csv.jobs;
}

interface Page {
  client: QueryClient;
  render(api: RuntimeApi, node?: ReactNode): Promise<void>;
  unmount(): Promise<void>;
}
let pages: Page[] = [];

async function mount(
  api: RuntimeApi,
  {
    client = createRuntimeQueryClient(),
    node = <Probe />,
    device,
    strict = false,
  }: { client?: QueryClient; node?: ReactNode; device?: DeviceBoot; strict?: boolean } = {},
): Promise<Page> {
  const host = document.createElement('div');
  document.body.append(host);
  let root: Root | null = createRoot(host);
  const page: Page = {
    client,
    async render(given, inside = node) {
      const tree = (
        <RuntimeDataProvider api={given} queryClient={client} {...(device ? { device } : {})}>
          {inside}
        </RuntimeDataProvider>
      );
      await act(async () => root?.render(strict ? <StrictMode>{tree}</StrictMode> : tree));
      await tick(1);
    },
    async unmount() {
      if (!root) return;
      const leaving = root;
      root = null;
      await act(async () => leaving.unmount());
      host.remove();
    },
  };
  pages.push(page);
  await page.render(api);
  return page;
}

const startImport = (typeId = 'task') =>
  act(async () => jobs().start({ typeId, mode: 'create', csv: `title\n${SECRET}` }));

let visibility: DocumentVisibilityState = 'visible';
async function show(state: DocumentVisibilityState): Promise<void> {
  visibility = state;
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
}

/** `me.get` is read again and its answer drawn. */
async function readMe(page: Page): Promise<void> {
  await act(async () => page.client.refetchQueries({ queryKey: ['me'] }));
  await tick(1);
}

/** Everything the cache holds about imports, whoever's. */
const kept = (client: QueryClient) =>
  client
    .getQueryCache()
    .getAll()
    .filter((q) => q.queryKey[0] === 'importJobs');

const rereads = (client: QueryClient) => {
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  return () =>
    invalidate.mock.calls.filter(
      ([filters]) => JSON.stringify(filters?.queryKey) === '["records","t1","task"]',
    ).length;
};

beforeEach(() => {
  csv = null;
  shown = [];
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(async () => {
  for (const page of pages) await page.unmount();
  pages = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'visibilityState');
});

// As a list with its import button leaves it; `use-import-jobs.test.tsx` has the way there.
beforeAll(async () => {
  await loadImportJobs();
});

describe('starting and reading', () => {
  it('keeps the import as queued, reads at once, then every 2 seconds, after two minutes every 10', async () => {
    const fake = importApi();
    await mount(fake.api);
    const first = deferred<Progress>();
    fake.status.mockImplementationOnce(() => first.promise);
    const job = await startImport();
    const queued = {
      importId: 'import-1',
      typeId: 'task',
      status: 'queued',
      rows: 1000,
      done: 0,
      created: 0,
      updated: 0,
      failed: 0,
      errors: [],
    };
    expect(job).toEqual(queued);
    expect(jobs().current('task')).toEqual(queued);
    expect(fake.start).toHaveBeenCalledWith({
      typeId: 'task',
      mode: 'create',
      csv: `title\n${SECRET}`,
    });
    expect(fake.status).toHaveBeenCalledTimes(1);
    expect(fake.status.mock.calls[0]?.[0]).toEqual({ importId: 'import-1' });
    await act(async () => first.resolve(progress({ done: 412, failed: 3, errors: [secretError] })));
    expect(jobs().current('task')).toEqual({
      ...queued,
      status: 'running',
      done: 412,
      failed: 3,
      errors: [secretError],
    });

    await tick(1_990);
    expect(fake.status).toHaveBeenCalledTimes(1);
    await tick(10);
    expect(fake.status).toHaveBeenCalledTimes(2);
    await tick(2_000);
    expect(fake.status).toHaveBeenCalledTimes(3);
    // The reads at 0, 2, … 120 s; the one at 120 s plans the next for 130 s.
    await tick(116_000);
    expect(fake.status).toHaveBeenCalledTimes(61);
    await tick(9_900);
    expect(fake.status).toHaveBeenCalledTimes(61);
    await tick(100);
    expect(fake.status).toHaveBeenCalledTimes(62);
    await tick(10_000);
    expect(fake.status).toHaveBeenCalledTimes(63);
  });

  it('keeps no copy of the file', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const answer = deferred<{ importId: string; rows: number }>();
    fake.start.mockImplementationOnce(() => answer.promise);
    let starting: Promise<unknown> | undefined;
    await act(async () => {
      starting = jobs().start({ typeId: 'task', mode: 'create', csv: SECRET });
    });
    const held = () => JSON.stringify(kept(client).map((q) => q.state));
    expect(kept(client)).toHaveLength(1);
    expect(held()).not.toContain(SECRET);
    await act(async () => {
      answer.resolve({ importId: 'import-1', rows: 1000 });
      await starting;
    });
    expect(jobs().current('task')).not.toBeNull();
    expect(held()).not.toContain(SECRET);
  });

  it('reads nothing in a hidden tab, and at once when it is shown again', async () => {
    const fake = importApi();
    await mount(fake.api);
    await startImport();
    expect(fake.status).toHaveBeenCalledTimes(1);
    await tick(500);
    await show('hidden');
    await tick(300_000);
    expect(fake.status).toHaveBeenCalledTimes(1);
    await show('visible');
    expect(fake.status).toHaveBeenCalledTimes(2);
    // Five minutes after the start the pace is the slow one.
    await tick(9_000);
    expect(fake.status).toHaveBeenCalledTimes(2);
    await tick(1_000);
    expect(fake.status).toHaveBeenCalledTimes(3);
  });

  it('a read that ends in a hidden tab is kept and plans no other', async () => {
    const fake = importApi();
    await mount(fake.api);
    const read = deferred<Progress>();
    fake.status.mockImplementationOnce(() => read.promise);
    await startImport();
    await show('hidden');
    await act(async () => read.resolve(progress({ done: 7 })));
    expect(jobs().current('task')?.done).toBe(7);
    await tick(60_000);
    expect(fake.status).toHaveBeenCalledTimes(1);
  });

  it('an import started in a hidden tab is first read when the tab is shown', async () => {
    const fake = importApi();
    await mount(fake.api);
    await show('hidden');
    await startImport();
    await tick(10_000);
    expect(fake.status).not.toHaveBeenCalled();
    await show('visible');
    expect(fake.status).toHaveBeenCalledTimes(1);
  });

  it('has one request at a time, however long it takes and however often the tab is shown', async () => {
    const fake = importApi();
    await mount(fake.api);
    const slow = deferred<Progress>();
    fake.status.mockImplementationOnce(() => slow.promise);
    await startImport();
    await tick(30_000);
    await show('hidden');
    await show('visible');
    await show('hidden');
    await show('visible');
    expect(fake.status).toHaveBeenCalledTimes(1);
    // Shown again while it was on its way: one more read right after it, then the pace.
    await act(async () => slow.resolve(progress({ done: 1 })));
    expect(fake.status).toHaveBeenCalledTimes(2);
    await tick(1_900);
    expect(fake.status).toHaveBeenCalledTimes(2);
    await tick(100);
    expect(fake.status).toHaveBeenCalledTimes(3);
  });

  it('is not driven by the 30-second polling nor by an invalidation of everything', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    await show('hidden');
    await startImport();
    await act(async () => {
      await client.invalidateQueries();
      await client.refetchQueries();
    });
    await tick(120_000);
    expect(fake.status).not.toHaveBeenCalled();
    expect(jobs().current('task')?.status).toBe('queued');
  });
});

describe('failed reads', () => {
  it('a failed read says unreachable, keeps the numbers and goes on at the same pace', async () => {
    const fake = importApi();
    await mount(fake.api);
    fake.status.mockResolvedValueOnce(progress({ done: 412 }));
    await startImport();
    fake.status.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fake.status.mockRejectedValueOnce(new FakeApiError('INTERNAL'));
    await tick(2_000);
    const lost = jobs().current('task');
    expect(lost).toMatchObject({ status: 'running', done: 412, unreachable: true });
    await tick(2_000);
    expect(fake.status).toHaveBeenCalledTimes(3);
    // The second failure tells nothing new.
    expect(jobs().current('task')).toBe(lost);
    await tick(2_000);
    expect(fake.status).toHaveBeenCalledTimes(4);
    expect(jobs().current('task')).not.toHaveProperty('unreachable');
  });

  it('NOT_FOUND ends the import as failed, once, and refreshes the type', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const count = rereads(client);
    fake.status.mockResolvedValueOnce(progress({ done: 412 }));
    await startImport();
    fake.status.mockRejectedValueOnce(new FakeApiError('NOT_FOUND'));
    await tick(2_000);
    expect(jobs().current('task')).toMatchObject({ status: 'failed', done: 412 });
    expect(jobs().current('task')).not.toHaveProperty('unreachable');
    await tick(60_000);
    expect(fake.status).toHaveBeenCalledTimes(2);
    expect(count()).toBe(1);
  });

  it('NOT_FOUND while it cannot be read who is signed in says unreachable, and reading goes on', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const count = rereads(client);
    fake.status.mockResolvedValueOnce(progress({ done: 412 }));
    await startImport();
    fake.status.mockRejectedValueOnce(new FakeApiError('NOT_FOUND'));
    fake.me.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await tick(2_000);
    expect(jobs().current('task')).toMatchObject({ status: 'running', unreachable: true });
    expect(count()).toBe(0);
    await tick(2_000);
    expect(jobs().current('task')).not.toHaveProperty('unreachable');
  });

  it('RATE_LIMITED waits what the server names, also when the tab is shown or the import cancelled', async () => {
    const fake = importApi();
    await mount(fake.api);
    fake.status.mockRejectedValueOnce(
      new FakeApiError('RATE_LIMITED', { scope: 'user', retryAfterSeconds: 25 }),
    );
    await startImport();
    expect(jobs().current('task')).toMatchObject({ status: 'queued', unreachable: true });
    await tick(10_000);
    await show('hidden');
    await show('visible');
    await act(async () => jobs().cancel('task'));
    await tick(14_900);
    expect(fake.status).toHaveBeenCalledTimes(1);
    await tick(100);
    expect(fake.status).toHaveBeenCalledTimes(2);
    // A wait shorter than the pace does not make it faster.
    fake.status.mockRejectedValueOnce(
      new FakeApiError('RATE_LIMITED', { scope: 'user', retryAfterSeconds: 1 }),
    );
    await tick(2_000);
    expect(fake.status).toHaveBeenCalledTimes(3);
    await tick(1_900);
    expect(fake.status).toHaveBeenCalledTimes(3);
    await tick(100);
    expect(fake.status).toHaveBeenCalledTimes(4);
  });
});

describe('cancelling and forgetting', () => {
  it('goes on reading until the server says cancelled, right after the answer', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const count = rereads(client);
    await startImport();
    const answer = deferred<{ status: Status }>();
    fake.cancel.mockImplementationOnce(() => answer.promise);
    let cancelling: Promise<void> | undefined;
    await act(async () => {
      cancelling = jobs().cancel('task');
    });
    expect(fake.cancel).toHaveBeenCalledWith({ importId: 'import-1' });
    await tick(2_000);
    expect(jobs().current('task')?.status).toBe('running');
    fake.status.mockResolvedValue(progress({ status: 'cancelled', done: 600 }));
    const before = fake.status.mock.calls.length;
    await act(async () => {
      answer.resolve({ status: 'cancelled' });
      await cancelling;
    });
    expect(fake.status).toHaveBeenCalledTimes(before + 1);
    expect(jobs().current('task')).toMatchObject({
      status: 'cancelled',
      done: 600,
      created: 0,
      updated: 0,
    });
    expect(count()).toBe(1);
    await tick(60_000);
    expect(fake.status).toHaveBeenCalledTimes(before + 1);
  });

  it('ends as done when the import was faster than the cancel', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const count = rereads(client);
    await startImport();
    fake.cancel.mockResolvedValueOnce({ status: 'done' });
    fake.status.mockResolvedValue(progress({ status: 'done', done: 1000, created: 1000 }));
    await act(async () => jobs().cancel('task'));
    expect(jobs().current('task')).toMatchObject({ status: 'done', created: 1000 });
    expect(count()).toBe(1);
  });

  it('a read from before the cancel does not end the wait: one more follows it at once', async () => {
    const fake = importApi();
    await mount(fake.api);
    const older = deferred<Progress>();
    fake.status.mockImplementationOnce(() => older.promise);
    await startImport();
    fake.status.mockResolvedValue(progress({ status: 'cancelled', done: 200 }));
    await act(async () => jobs().cancel('task'));
    expect(fake.status).toHaveBeenCalledTimes(1);
    await act(async () => older.resolve(progress({ done: 100 })));
    expect(fake.status).toHaveBeenCalledTimes(2);
    expect(jobs().current('task')).toMatchObject({ status: 'cancelled', done: 200 });
  });

  it('a refused cancel reaches the caller with its code and reading goes on', async () => {
    const fake = importApi();
    await mount(fake.api);
    await startImport();
    fake.cancel.mockRejectedValueOnce(new FakeApiError('FORBIDDEN'));
    await act(async () => {
      await expect(jobs().cancel('task')).rejects.toMatchObject({
        name: 'RuntimeDataError',
        code: 'FORBIDDEN',
      });
    });
    expect(jobs().current('task')?.status).toBe('running');
    const before = fake.status.mock.calls.length;
    await tick(2_000);
    expect(fake.status).toHaveBeenCalledTimes(before + 1);
  });

  it('dismiss forgets a finished import, never a running one; cancel asks nothing for either', async () => {
    const fake = importApi();
    await mount(fake.api);
    await startImport();
    const running = jobs().current('task');
    jobs().dismiss('task');
    expect(jobs().current('task')).toBe(running);
    fake.status.mockResolvedValue(progress({ status: 'done', done: 1000 }));
    await tick(2_000);
    expect(jobs().current('task')?.status).toBe('done');
    await act(async () => jobs().cancel('task'));
    await act(async () => jobs().cancel('never-started'));
    expect(fake.cancel).not.toHaveBeenCalled();
    jobs().dismiss('task');
    expect(jobs().current('task')).toBeNull();
  });

  it('dismiss while the next start is on its way forgets the old result only', async () => {
    const fake = importApi();
    await mount(fake.api);
    fake.status.mockResolvedValueOnce(progress({ status: 'done', done: 1000 }));
    await startImport();
    const answer = deferred<{ importId: string; rows: number }>();
    fake.start.mockImplementationOnce(() => answer.promise);
    let starting: Promise<unknown> | undefined;
    await act(async () => {
      starting = jobs().start({ typeId: 'task', mode: 'create', csv: 'x' });
    });
    expect(jobs().current('task')?.status).toBe('done');
    jobs().dismiss('task');
    expect(jobs().current('task')).toBeNull();
    // The start still blocks a second one, and its import is taken and followed.
    await expect(jobs().start({ typeId: 'task', mode: 'create', csv: 'y' })).rejects.toMatchObject({
      code: 'IMPORT_RUNNING',
    });
    await act(async () => {
      answer.resolve({ importId: 'import-next', rows: 5 });
      await starting;
    });
    expect(jobs().current('task')).toMatchObject({ importId: 'import-next', status: 'running' });
  });
});

describe('the end', () => {
  it.each(['done', 'failed', 'cancelled'] as const)(
    '%s: the type is read again exactly once, its totals fresh, and reading stops',
    async (status) => {
      const fake = importApi();
      const { client } = await mount(fake.api, {
        node: (
          <>
            <Probe />
            <RecordsProbe />
          </>
        ),
      });
      const count = rereads(client);
      await startImport();
      const listed = fake.list.mock.calls.length;
      expect(count()).toBe(0);
      expect(isFresh(client, 't1', 'task')).toBe(false);
      fake.status.mockResolvedValue(
        progress({ status, done: 1000, created: 990, failed: 10, errors: [secretError] }),
      );
      await tick(2_000);
      // Counts are handed on as they come, whatever the status.
      expect(jobs().current('task')).toMatchObject({ status, created: 990, failed: 10 });
      expect(isFresh(client, 't1', 'task')).toBe(true);
      expect(fake.list).toHaveBeenCalledTimes(listed + 1);
      const reads = fake.status.mock.calls.length;
      await show('hidden');
      await show('visible');
      await tick(20_000);
      expect(fake.status).toHaveBeenCalledTimes(reads);
      expect(count()).toBe(1);
    },
  );

  it('a finished import is still known after hours, for a dialog that opens again', async () => {
    const fake = importApi();
    await mount(fake.api);
    fake.status.mockResolvedValue(progress({ status: 'done', done: 1000 }));
    await startImport();
    await tick(3 * 3_600_000);
    expect(jobs().current('task')?.status).toBe('done');
  });
});

describe('one import per type', () => {
  it('refuses a second start of a type whose import runs or is being started', async () => {
    const fake = importApi();
    await mount(fake.api);
    const answer = deferred<{ importId: string; rows: number }>();
    fake.start.mockImplementationOnce(() => answer.promise);
    let first: Promise<CsvImportJob> | undefined;
    await act(async () => {
      first = jobs().start({ typeId: 'task', mode: 'create', csv: 'a' });
    });
    expect(jobs().current('task')).toBeNull();
    const again = () => jobs().start({ typeId: 'task', mode: 'create', csv: 'b' });
    await expect(again()).rejects.toMatchObject({ code: 'IMPORT_RUNNING' });
    await act(async () => {
      answer.resolve({ importId: 'import-x', rows: 5 });
      await first;
    });
    await expect(again()).rejects.toMatchObject({ code: 'IMPORT_RUNNING' });
    expect(fake.start).toHaveBeenCalledTimes(1);
    expect(jobs().current('task')?.importId).toBe('import-x');
  });

  it('follows two types side by side, each with its own reads', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const count = rereads(client);
    fake.status.mockImplementation(async ({ importId }) =>
      importId === 'import-1' ? progress({ done: 10 }) : progress({ status: 'done', done: 20 }),
    );
    await startImport('task');
    await startImport('invoice');
    expect(jobs().current('task')).toMatchObject({ importId: 'import-1', done: 10 });
    expect(jobs().current('invoice')).toMatchObject({ importId: 'import-2', status: 'done' });
    expect(count()).toBe(0);
    await tick(2_000);
    expect(fake.status.mock.calls.map(([input]) => input.importId)).toEqual([
      'import-1',
      'import-2',
      'import-1',
    ]);
  });

  it('a refused start reaches the caller with its code and leaves what was there', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const issues = [{ path: 'csv', code: 'too_large' }];
    fake.start.mockRejectedValueOnce(new FakeApiError('VALIDATION', { issues }));
    await act(async () => {
      await expect(
        jobs().start({ typeId: 'task', mode: 'create', csv: 'x' }),
      ).rejects.toMatchObject({ name: 'RuntimeDataError', code: 'VALIDATION', issues });
    });
    expect(kept(client)).toHaveLength(0);
    expect(fake.status).not.toHaveBeenCalled();

    // After a finished import: its result stays until the next one is taken.
    fake.status.mockResolvedValue(progress({ status: 'done', done: 1000 }));
    await startImport();
    const finished = jobs().current('task');
    fake.start.mockRejectedValueOnce(new FakeApiError('FORBIDDEN'));
    await act(async () => {
      await expect(
        jobs().start({ typeId: 'task', mode: 'create', csv: 'x' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
    expect(jobs().current('task')).toBe(finished);
    await startImport();
    expect(jobs().current('task')?.importId).toBe('import-2');
  });
});

describe('the snapshot', () => {
  it('is the same object until something changed, and subscribers hear of every change', async () => {
    const fake = importApi();
    await mount(fake.api);
    const heard = vi.fn();
    const stop = jobs().subscribe(heard);
    const seen = (): (CsvImportJob | null)[] => {
      const value = jobs().current('task');
      expect(jobs().current('task')).toBe(value);
      return [value];
    };
    fake.status.mockResolvedValue(progress({ done: 5, failed: 1, errors: [secretError] }));
    await startImport();
    expect(heard).toHaveBeenCalled();
    const [first] = seen();
    heard.mockClear();
    // An equal answer, freshly parsed, is no change.
    fake.status.mockResolvedValue(progress({ done: 5, failed: 1, errors: [{ ...secretError }] }));
    await tick(2_000);
    expect(jobs().current('task')).toBe(first);
    expect(heard).not.toHaveBeenCalled();
    fake.status.mockResolvedValue(progress({ done: 6, failed: 1, errors: [secretError] }));
    await tick(2_000);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(jobs().current('task')).not.toBe(first);
    fake.status.mockResolvedValue(progress({ status: 'done', done: 1000 }));
    await tick(2_000);
    heard.mockClear();
    jobs().dismiss('task');
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    await startImport();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('a clear is a change too', async () => {
    const fake = importApi();
    await mount(fake.api);
    await startImport();
    const held = jobs();
    const heard = vi.fn(() => expect(held.current('task')).toBeNull());
    held.subscribe(heard);
    await act(async () => clearRuntimeCache());
    expect(heard).toHaveBeenCalled();
  });
});

describe('which client offers it', () => {
  it('keeps one csv object while the API object is the same, also for a proxy', async () => {
    const fake = importApi();
    /** Like an oRPC client: every member is there, and each access gives a new one. */
    const proxied = (target: object): object =>
      new Proxy(target, {
        get(from, key) {
          const value = Reflect.get(from, key) as unknown;
          if (typeof value === 'function') return (...args: unknown[]) => value(...args);
          return typeof value === 'object' && value !== null ? proxied(value) : value;
        },
      });
    const api = proxied(fake.api) as RuntimeApi;
    expect(api.records.importStart).not.toBe(api.records.importStart);
    const page = await mount(api);
    const before = csv;
    expect(before?.jobs).toBeDefined();
    await startImport();
    await page.render(api);
    await tick(30_000);
    expect(csv).toBe(before);
    expect(jobs().current('task')?.status).toBe('running');
  });

  it('is absent without the feature and with a client that lacks one of the three calls', async () => {
    const fake = importApi();
    const { importCancel: _left, ...records } = fake.api.records;
    const page = await mount({ ...fake.api, records } as RuntimeApi);
    expect(csv).not.toBeNull();
    expect(csv?.jobs).toBeUndefined();
    await page.unmount();
    fake.me.mockImplementation(async () => meOf());
    await mount(fake.api);
    expect(csv).toBeNull();
  });

  it('a refusal of a preview reaches the caller with its code', async () => {
    const fake = importApi();
    await mount(fake.api);
    fake.start.mockRejectedValueOnce(new FakeApiError('PREVIEW_READ_ONLY'));
    await act(async () => {
      await expect(
        jobs().start({ typeId: 'task', mode: 'create', csv: 'x' }),
      ).rejects.toMatchObject({ name: 'RuntimeDataError', code: 'PREVIEW_READ_ONLY' });
    });
  });
});

describe('the provider comes and goes', () => {
  it('unmounting stops every timer, and a late answer changes nothing', async () => {
    const fake = importApi();
    const page = await mount(fake.api);
    const late = deferred<Progress>();
    await startImport('task');
    fake.status.mockImplementationOnce(() => late.promise);
    await startImport('invoice');
    const held = jobs();
    await page.unmount();
    const reads = fake.status.mock.calls.length;
    await act(async () => late.resolve(progress({ done: 999 })));
    expect(held.current('invoice')?.done).toBe(0);
    await vi.advanceTimersByTimeAsync(300_000);
    await show('hidden');
    await show('visible');
    expect(fake.status).toHaveBeenCalledTimes(reads);
  });

  it('a new API object goes on with the running import; an answer of the old one is dropped', async () => {
    const fake = importApi();
    const page = await mount(fake.api);
    const late = deferred<Progress>();
    fake.status.mockImplementationOnce(() => late.promise);
    await startImport();
    const signal = fake.status.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    fake.status.mockResolvedValue(progress({ done: 500 }));
    await page.render({ ...fake.api });
    expect(signal?.aborted).toBe(true);
    expect(jobs().current('task')?.done).toBe(500);
    await act(async () => late.resolve(progress({ done: 300 })));
    expect(jobs().current('task')?.done).toBe(500);
    expect(fake.status).toHaveBeenCalledTimes(2);
    await tick(2_000);
    expect(fake.status).toHaveBeenCalledTimes(3);
  });

  it('a start answered after a new API object came is taken, and the type is not blocked', async () => {
    const fake = importApi();
    const page = await mount(fake.api);
    const answer = deferred<{ importId: string; rows: number }>();
    fake.start.mockImplementationOnce(() => answer.promise);
    let starting: Promise<unknown> | undefined;
    await act(async () => {
      starting = jobs().start({ typeId: 'task', mode: 'create', csv: 'x' });
    });
    await page.render({ ...fake.api });
    await act(async () => {
      answer.resolve({ importId: 'import-x', rows: 5 });
      await starting;
    });
    expect(jobs().current('task')).toMatchObject({ importId: 'import-x', status: 'running' });
    expect(fake.status).toHaveBeenCalledTimes(1);
  });

  it('works under a strict render, with one chain of reads', async () => {
    const fake = importApi();
    await mount(fake.api, { strict: true });
    await startImport();
    await tick(4_000);
    expect(fake.status).toHaveBeenCalledTimes(3);
  });
});

describe('emptying', () => {
  type Fake = ReturnType<typeof importApi>;
  const answerMe = (over: Parameters<typeof meOf>[0]) => async (fake: Fake, page: Page) => {
    fake.me.mockImplementation(async () => csvMe(over));
    await readMe(page);
  };
  const ways: [string, (fake: Fake, page: Page) => Promise<void>][] = [
    ['clearRuntimeCache()', async () => act(async () => clearRuntimeCache())],
    [
      'UNAUTHENTICATED',
      async (fake, page) => {
        fake.me.mockRejectedValue(new FakeApiError('UNAUTHENTICATED'));
        await readMe(page);
      },
    ],
    ['another tenant', answerMe({ tenant: 't2' })],
    ['another user', answerMe({ user: 'u2' })],
    ['a new permissionsVersion', answerMe({ version: 2 })],
  ];

  it.each(ways)(
    '%s: nothing is left, reading stops, a late answer writes nothing',
    async (_, empty) => {
      const fake = importApi();
      const page = await mount(fake.api);
      // Three types: a read on its way, a start on its way, and a finished import.
      fake.status.mockResolvedValueOnce(
        progress({ status: 'failed', failed: 1, errors: [secretError] }),
      );
      await startImport('finished');
      const read: Deferred<Progress> = deferred();
      fake.status.mockImplementationOnce(() => read.promise);
      await startImport('task');
      const started = deferred<{ importId: string; rows: number }>();
      fake.start.mockImplementationOnce(() => started.promise);
      let starting: Promise<CsvImportJob> | undefined;
      await act(async () => {
        starting = jobs().start({ typeId: 'invoice', mode: 'create', csv: 'x' });
      });
      expect(kept(page.client)).toHaveLength(3);
      const count = rereads(page.client);
      const old = jobs();
      const signal = fake.status.mock.calls.at(-1)?.[1]?.signal;

      await empty(fake, page);
      expect(kept(page.client)).toHaveLength(0);
      expect(signal?.aborted).toBe(true);
      const reads = fake.status.mock.calls.length;

      await act(async () => {
        read.resolve(progress({ status: 'done', done: 1000, errors: [secretError] }));
        started.resolve({ importId: 'import-late', rows: 5 });
        // The start itself still tells its caller that the server took the file.
        expect(await starting).toMatchObject({ importId: 'import-late' });
      });
      await show('hidden');
      await show('visible');
      await tick(130_000);
      expect(kept(page.client)).toHaveLength(0);
      for (const typeId of ['finished', 'task', 'invoice']) {
        expect(old.current(typeId)).toBeNull();
        expect(csv?.jobs?.current(typeId) ?? null).toBeNull();
      }
      expect(fake.status).toHaveBeenCalledTimes(reads);
      expect(count()).toBe(0);
    },
  );

  it('user B on the same page never sees the import of user A, in no render', async () => {
    const fake = importApi();
    const page = await mount(fake.api);
    fake.status.mockResolvedValue(progress({ failed: 1, errors: [secretError] }));
    await startImport();
    expect(jobs().current('task')?.errors).toEqual([secretError]);
    shown = [];
    await answerMe({ user: 'u2' })(fake, page);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((job) => job === null)).toBe(true);
    // B may import the same type, and has only that.
    fake.status.mockResolvedValue(progress({ done: 1 }));
    await startImport();
    expect(jobs().current('task')).toMatchObject({ importId: 'import-2', errors: [] });
    // Back to A: nothing of before.
    await answerMe({ user: 'u1' })(fake, page);
    expect(jobs().current('task')).toBeNull();
    expect(kept(page.client)).toHaveLength(0);
  });

  it('goes also when the next user has no CSV at all', async () => {
    const fake = importApi();
    const page = await mount(fake.api);
    await startImport();
    fake.me.mockImplementation(async () => meOf({ user: 'u2' }));
    await readMe(page);
    expect(csv).toBeNull();
    expect(kept(page.client)).toHaveLength(0);
  });

  it('the start of an emptied type is not taken for the one that came after it', async () => {
    const fake = importApi();
    await mount(fake.api);
    const older = deferred<{ importId: string; rows: number }>();
    fake.start.mockImplementationOnce(() => older.promise);
    let first: Promise<unknown> | undefined;
    await act(async () => {
      first = jobs().start({ typeId: 'task', mode: 'create', csv: 'x' });
    });
    await act(async () => clearRuntimeCache());
    await tick(1);
    await startImport();
    await act(async () => {
      older.resolve({ importId: 'import-late', rows: 5 });
      await first;
    });
    expect(jobs().current('task')?.importId).toBe('import-1');
  });
});

// As `owner.test.tsx`: `me` names somebody else, because they signed in in another tab. What the
// first held in their hands (a dialog's `jobs`, a request under way) goes on without them.
describe('the next user of the same page', () => {
  type Fake = ReturnType<typeof importApi>;
  const secondSignsIn = (fake: Fake) =>
    fake.me.mockImplementation(async () => csvMe({ user: 'u2' }));
  const name = (client: QueryClient, user: string) =>
    act(async () => {
      client.setQueryData(['me'], csvMe({ user }));
    });
  const file = { typeId: 'task', mode: 'create', csv: `title\n${SECRET}` } as const;
  const refusal = { code: 'IMPORT_NOT_STARTED' };

  it('a start of the first sends nothing, and says so', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const first = jobs();
    secondSignsIn(fake);
    await act(async () => {
      client.setQueryData(['me'], csvMe({ user: 'u2' }));
      // In the same tick already, before anything is drawn for the second.
      await expect(first.start(file)).rejects.toMatchObject(refusal);
    });
    await act(async () => expect(first.start(file)).rejects.toMatchObject(refusal));
    expect(fake.start).not.toHaveBeenCalled();
    expect(kept(client)).toHaveLength(0);
    // The second imports their own.
    await startImport();
    expect(fake.start).toHaveBeenCalledTimes(1);
  });

  it('nor when another client of the page learned of the second', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const first = jobs();
    secondSignsIn(fake);
    const shell = createRuntimeQueryClient();
    shell.setQueryData(['me'], csvMe());
    await act(async () => {
      shell.setQueryData(['me'], csvMe({ user: 'u2' }));
      await expect(first.start(file)).rejects.toMatchObject(refusal);
    });
    expect(fake.start).not.toHaveBeenCalled();
    expect(kept(client)).toHaveLength(0);
  });

  it('a start of the first that is answered late keeps nothing and reads nothing', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const answer = deferred<{ importId: string; rows: number }>();
    fake.start.mockImplementationOnce(() => answer.promise);
    let starting: Promise<unknown> | undefined;
    await act(async () => {
      starting = jobs().start(file);
    });
    secondSignsIn(fake);
    await name(client, 'u2');
    await act(async () => {
      answer.resolve({ importId: 'import-late', rows: 5 });
      await starting;
    });
    await tick(130_000);
    expect(kept(client)).toHaveLength(0);
    expect(jobs().current('task')).toBeNull();
    expect(fake.status).not.toHaveBeenCalled();
  });

  it('cancel, dismiss and current of the first find nothing, also once the first is back', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    await startImport();
    fake.status.mockResolvedValueOnce(progress({ status: 'done', done: 1000 }));
    await startImport('invoice');
    const first = jobs();
    const findsNothing = async () => {
      for (const typeId of ['task', 'invoice']) {
        expect(first.current(typeId)).toBeNull();
        await act(async () => first.cancel(typeId));
        first.dismiss(typeId);
      }
      expect(fake.cancel).not.toHaveBeenCalled();
    };
    secondSignsIn(fake);
    await name(client, 'u2');
    await findsNothing();
    // Signed in again, the first has imports of their own time: not for what is left of before.
    fake.me.mockImplementation(async () => csvMe());
    await name(client, 'u1');
    await startImport();
    fake.status.mockResolvedValueOnce(progress({ status: 'done', done: 1000 }));
    await startImport('invoice');
    await findsNothing();
    expect(jobs().current('task')?.status).toBe('running');
    expect(jobs().current('invoice')?.status).toBe('done');
  });

  it('reading stops in the tick in which the second is known', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const read = deferred<Progress>();
    fake.status.mockImplementationOnce(() => read.promise);
    await startImport();
    await startImport('invoice');
    const signal = fake.status.mock.calls[0]?.[1]?.signal;
    const reads = fake.status.mock.calls.length;
    secondSignsIn(fake);
    await act(async () => {
      expect(signal?.aborted).toBe(false);
      client.setQueryData(['me'], csvMe({ user: 'u2' }));
      expect(signal?.aborted).toBe(true);
    });
    await show('hidden');
    await show('visible');
    await tick(130_000);
    expect(fake.status).toHaveBeenCalledTimes(reads);
  });

  it('NOT_FOUND because the second signed in elsewhere is no end of the import, in no render', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    await startImport();
    const count = rereads(client);
    const asked: string[] = [];
    fake.me.mockImplementation(async () => {
      asked.push('me');
      return csvMe({ user: 'u2' });
    });
    fake.status.mockImplementation(async () => {
      asked.push('status');
      throw new FakeApiError('NOT_FOUND');
    });
    shown = [];
    await tick(2_000);
    await tick(10_000);
    // Who is signed in was asked right after the refusal, and the import never again.
    expect(asked.slice(0, 2)).toEqual(['status', 'me']);
    expect(asked.filter((name) => name === 'status')).toHaveLength(1);
    expect(shown.filter((job) => job?.status === 'failed')).toEqual([]);
    expect(count()).toBe(0);
    expect(kept(client)).toHaveLength(0);
  });

  it('an import that ends late refreshes nothing', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api, {
      node: [<Probe key="a" />, <RecordsProbe key="b" />],
    });
    const read = deferred<Progress>();
    fake.status.mockImplementationOnce(() => read.promise);
    await startImport();
    secondSignsIn(fake);
    await name(client, 'u2');
    await tick(1);
    const count = rereads(client);
    const lists = fake.list.mock.calls.length;
    await act(async () => read.resolve(progress({ status: 'done', done: 1000 })));
    await tick(1);
    expect(count()).toBe(0);
    expect(fake.list).toHaveBeenCalledTimes(lists);
    expect(isFresh(client, 't1', 'task')).toBe(false);
    expect(kept(client)).toHaveLength(0);
  });

  it('a direct import and a check of a file the first chose are not sent', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api);
    const first = csv as CsvTransfer;
    secondSignsIn(fake);
    await act(async () => {
      client.setQueryData(['me'], csvMe({ user: 'u2' }));
      for (const dryRun of [true, false]) {
        await expect(first.importCsv({ ...file, dryRun })).rejects.toMatchObject({
          code: 'UNAUTHENTICATED',
        });
      }
    });
    expect(fake.importCsv).not.toHaveBeenCalled();
    await act(async () => csv?.importCsv({ ...file, dryRun: false }));
    expect(fake.importCsv).toHaveBeenCalledTimes(1);
  });

  it('a direct import of the first that ends late refreshes nothing', async () => {
    const fake = importApi();
    const { client } = await mount(fake.api, {
      node: [<Probe key="a" />, <RecordsProbe key="b" />],
    });
    const answer = deferred<Awaited<ReturnType<typeof fake.importCsv>>>();
    fake.importCsv.mockImplementationOnce(() => answer.promise);
    let ended: Promise<unknown> | undefined;
    await act(async () => {
      ended = csv?.importCsv({ ...file, dryRun: false });
    });
    secondSignsIn(fake);
    await name(client, 'u2');
    await tick(1);
    const count = rereads(client);
    const lists = fake.list.mock.calls.length;
    await act(async () => {
      answer.resolve({ dryRun: false, rows: 1, created: 1, updated: 0, failed: 0, errors: [] });
      // The answer is the first user's: it is not handed to the page of the second.
      await expect(ended).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    });
    await tick(1);
    expect(count()).toBe(0);
    expect(fake.list).toHaveBeenCalledTimes(lists);
  });

  it('a direct import that had no answer is not sent a second time, for nobody', async () => {
    const fake = importApi();
    await mount(fake.api);
    fake.importCsv.mockRejectedValue(new TypeError('Failed to fetch'));
    const ended = vi.fn();
    await act(async () => {
      csv?.importCsv({ ...file, dryRun: false }).catch(ended);
    });
    await tick(60_000);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(fake.importCsv).toHaveBeenCalledTimes(1);
  });
});

describe('nothing is stored in the browser', () => {
  it('neither in localStorage nor sessionStorage nor indexedDB', async () => {
    localStorage.clear();
    sessionStorage.clear();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const opened = vi.spyOn(indexedDB, 'open');
    const href = window.location.href;
    const fake = importApi();
    const page = await mount(fake.api);
    fake.status.mockResolvedValue(progress({ failed: 1, errors: [secretError] }));
    await startImport();
    await tick(10_000);
    fake.status.mockResolvedValue(progress({ status: 'done', errors: [secretError] }));
    await tick(60_000);
    await page.unmount();
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(opened).not.toHaveBeenCalled();
    expect(window.location.href).toBe(href);
  });

  it('nor in the device copy, which goes on storing records', async () => {
    await wipeAllDeviceCopies();
    const me = { ...csvMe(), features: ['core', 'records.csv', 'device.copy'] };
    const boot = await bootWithoutCopy({
      mode: 'device',
      storeId: 'AAAAAAAAAAAAAAAAAAAAAA',
      key: rawKey().raw,
      fresh: true,
      me,
      types: [{ typeId: 'task', digest: 'digest-task-0001', offDevice: [] }],
      same: [],
      changed: [],
      checkedAt: '2026-12-08T00:00:00.000Z',
    } as unknown as DeviceOpenAnswer);
    if (!boot) throw new Error('no boot');
    const put = vi.spyOn(boot.store, 'put');
    const screen = vi.spyOn(boot.store, 'writeLastScreen');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const fake = importApi();
    fake.me.mockImplementation(async () => me);
    const page = await mount(fake.api, {
      device: boot,
      node: (
        <>
          <Probe />
          <RecordsProbe />
        </>
      ),
    });
    fake.status.mockResolvedValue(progress({ failed: 1, errors: [secretError] }));
    await startImport();
    await tick(2_000);
    fake.status.mockResolvedValue(progress({ status: 'failed', errors: [secretError] }));
    await tick(2 * PERSIST_INTERVAL_MS + 2_000);
    expect(jobs().current('task')?.status).toBe('failed');
    // Sealing runs outside the fake timers: real turns until the list is stored.
    const until = performance.now() + 10_000;
    while ((await rawRows()).entries.length === 0 && performance.now() < until) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    const roots = (await boot.store.load()).map((entry) => entry.queryKey[0]);
    expect(roots).toContain('records');
    expect(roots).not.toContain('importJobs');
    expect(put).toHaveBeenCalled();
    for (const calls of [put.mock.calls, screen.mock.calls]) {
      expect(JSON.stringify(calls)).not.toContain('importJobs');
      expect(JSON.stringify(calls)).not.toContain(SECRET);
    }
    expect(setItem).not.toHaveBeenCalled();
    await page.unmount();
    await wipeAllDeviceCopies();
  });
});

it('a direct import refreshes the type as before, a check does not', async () => {
  const fake = importApi();
  const { client } = await mount(fake.api);
  const count = rereads(client);
  const request = { typeId: 'task', mode: 'create', csv: 'x' } as const;
  await act(async () => csv?.importCsv({ ...request, dryRun: true }));
  expect(count()).toBe(0);
  await act(async () => csv?.importCsv({ ...request, dryRun: false }));
  expect(count()).toBe(1);
  // Without an answer rows may have been written all the same: the list is read again too.
  fake.api.records.importCsv = async () => {
    throw new TypeError('Failed to fetch');
  };
  await act(async () => {
    await expect(csv?.importCsv({ ...request, dryRun: false })).rejects.toMatchObject({
      code: 'UNKNOWN',
    });
  });
  expect(count()).toBe(2);
});
