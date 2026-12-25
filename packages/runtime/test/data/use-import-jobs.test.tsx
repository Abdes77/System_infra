// The module that starts and follows the imports of the server (`import-jobs.ts`) is loaded once
// something shows imports (TUI06S15c): what is offered before it is here, and what a start does
// when it comes late, never, or for somebody who is gone.
import type { CsvTransfer } from '@erp/blocks';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../../src/index.ts';
import { type Deferred, deferred, fakeApi, meOf, tick } from './helpers.tsx';

const MODULE = '../../src/data/import-jobs.ts';
const importing = vi.hoisted(() => ({ asked: 0, gate: undefined as Promise<void> | undefined }));

let root: Root | undefined;
let csv: CsvTransfer | null = null;
const jobs = () => {
  if (!csv?.jobs) throw new Error('the runtime offers no jobs');
  return csv.jobs;
};

const csvMe = (user = 'u1') => ({ ...meOf({ user }), features: ['core', 'records.csv'] });
function importApi() {
  const fake = fakeApi();
  fake.me.mockImplementation(async () => csvMe());
  const start = vi.fn(async (_input: unknown) => ({ importId: 'import-1', rows: 1000 }));
  const status = vi.fn(async () => ({
    status: 'running',
    rows: 1000,
    done: 412,
    created: 0,
    updated: 0,
    failed: 0,
    errors: [],
    finishedAt: null,
  }));
  const records = { ...fake.api.records, importStart: start, importStatus: status };
  const cancel = vi.fn(async () => ({ status: 'cancelled' }));
  Object.assign(records, { importCancel: cancel });
  return { ...fake, start, status, cancel, api: { ...fake.api, records } as unknown as RuntimeApi };
}

/** The provider of a page that has just been opened: nothing is loaded yet. */
async function open(api: RuntimeApi) {
  vi.resetModules();
  const { RuntimeDataProvider, createRuntimeQueryClient } = await import('../../src/index.ts');
  const { useCsv } = await import('@erp/blocks');
  const client = createRuntimeQueryClient();
  const Probe = () => {
    csv = useCsv();
    return null;
  };
  const host = document.createElement('div');
  root = createRoot(host);
  const render = async (given: RuntimeApi) => {
    await act(async () =>
      root?.render(
        <RuntimeDataProvider api={given} queryClient={client}>
          <Probe />
        </RuntimeDataProvider>,
      ),
    );
    await tick(1);
  };
  await render(api);
  return { client, render };
}
const request = { typeId: 'task', mode: 'create', csv: 'title\nA' } as const;
/** Lets a module that is on its way arrive. */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  });

beforeEach(() => {
  csv = null;
  importing.asked = 0;
  importing.gate = undefined;
  vi.doMock(MODULE, async (original) => {
    importing.asked++;
    await importing.gate;
    return original();
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  vi.useRealTimers();
  vi.doUnmock(MODULE);
  vi.resetModules();
});

describe('the module that follows imports', () => {
  it('is not loaded by a page, but once something shows imports, and then once only', async () => {
    const fake = importApi();
    await open(fake.api);
    await settle();
    expect(csv?.jobs).toBeDefined();
    expect(jobs().current('task')).toBeNull();
    expect(importing.asked).toBe(0);
    const heard = vi.fn();
    const stop = jobs().subscribe(heard);
    jobs().subscribe(() => {});
    await settle();
    expect(importing.asked).toBe(1);
    await act(async () => jobs().start(request));
    expect(importing.asked).toBe(1);
    expect(heard).toHaveBeenCalled();
    stop();
  });

  it('a start that is faster than the module waits for it, then is followed', async () => {
    const fake = importApi();
    const gate: Deferred<void> = deferred();
    importing.gate = gate.promise;
    await open(fake.api);
    let started: Promise<unknown> | undefined;
    await act(async () => {
      started = jobs().start(request);
    });
    await settle();
    expect(fake.start).not.toHaveBeenCalled();
    await act(async () => {
      gate.resolve();
      expect(await started).toMatchObject({ importId: 'import-1', status: 'queued' });
    });
    expect(fake.start).toHaveBeenCalledTimes(1);
    expect(jobs().current('task')).toMatchObject({ status: 'running', done: 412 });
    await tick(2_000);
    expect(fake.status).toHaveBeenCalledTimes(2);
  });

  it('says that nothing was started when it cannot be loaded; the next start tries again', async () => {
    const fake = importApi();
    const broken: Deferred<void> = deferred();
    importing.gate = broken.promise;
    await open(fake.api);
    await act(async () => {
      const started = jobs().start(request);
      broken.reject(new Error('Failed to fetch dynamically imported module'));
      await expect(started).rejects.toMatchObject({ code: 'IMPORT_NOT_STARTED' });
    });
    expect(fake.start).not.toHaveBeenCalled();
    expect(jobs().current('task')).toBeNull();
    importing.gate = undefined;
    await act(async () => jobs().start(request));
    expect(fake.start).toHaveBeenCalledTimes(1);
    expect(jobs().current('task')).toMatchObject({ importId: 'import-1' });
  });

  it('sends no file of somebody who is gone when it comes', async () => {
    const fake = importApi();
    const gate: Deferred<void> = deferred();
    importing.gate = gate.promise;
    const { client } = await open(fake.api);
    let refused: Promise<unknown> | undefined;
    await act(async () => {
      refused = expect(jobs().start(request)).rejects.toMatchObject({ code: 'IMPORT_NOT_STARTED' });
    });
    fake.me.mockImplementation(async () => csvMe('u2'));
    await act(async () => client.refetchQueries({ queryKey: ['me'] }));
    await tick(1);
    await act(async () => {
      gate.resolve();
      await refused;
    });
    expect(fake.start).not.toHaveBeenCalled();
    expect(client.getQueryCache().findAll({ queryKey: ['importJobs'] })).toHaveLength(0);
    // Who is here now may import.
    await act(async () => jobs().start(request));
    expect(fake.start).toHaveBeenCalledTimes(1);
  });

  it('sends no file of the first when it comes before the page is drawn for the second', async () => {
    vi.resetModules();
    const { createRuntimeQueryClient, ownCache } = await import('../../src/index.ts');
    const { importJobsOf } = await import('../../src/data/use-import-jobs.ts');
    const fake = importApi();
    const gate: Deferred<void> = deferred();
    importing.gate = gate.promise;
    const client = createRuntimeQueryClient({ owner: csvMe() });
    const records = fake.api.records as Parameters<typeof importJobsOf>[0]['records'];
    const cache = ownCache(client);
    // Without a page: the imports of the first are followed to the end of the test.
    const first = importJobsOf({ records, client, cache, tenantId: 't1', userId: 'u1' });
    const stop = first.follow();
    const refused = expect(first.jobs.start(request)).rejects.toMatchObject({
      code: 'IMPORT_NOT_STARTED',
    });
    client.setQueryData(['me'], csvMe('u2'));
    gate.resolve();
    await refused;
    expect(fake.start).not.toHaveBeenCalled();
    expect(client.getQueryCache().findAll({ queryKey: ['importJobs'] })).toHaveLength(0);
    stop();
  });

  it('first used by what is left of the user before, still works for that user only', async () => {
    const fake = importApi();
    const { client } = await open(fake.api);
    // The module comes, and the first has not used it when the second signs in.
    const first = jobs();
    const { loadImportJobs } = await import('../../src/data/use-import-jobs.ts');
    await loadImportJobs();
    expect(importing.asked).toBe(1);
    fake.me.mockImplementation(async () => csvMe('u2'));
    await act(async () => {
      client.setQueryData(['me'], csvMe('u2'));
    });
    await act(async () =>
      expect(first.start(request)).rejects.toMatchObject({ code: 'IMPORT_NOT_STARTED' }),
    );
    expect(fake.start).not.toHaveBeenCalled();
    // The first signs in again and imports: what was left of before has no part in it.
    fake.me.mockImplementation(async () => csvMe());
    await act(async () => {
      client.setQueryData(['me'], csvMe());
    });
    await act(async () => jobs().start(request));
    expect(jobs().current('task')).toMatchObject({ status: 'running' });
    await act(async () => first.cancel('task'));
    expect(first.current('task')).toBeNull();
    expect(fake.cancel).not.toHaveBeenCalled();
  });

  it('has nothing to cancel or forget before it is there', async () => {
    const fake = importApi();
    await open(fake.api);
    await act(async () => jobs().cancel('task'));
    jobs().dismiss('task');
    await settle();
    expect(importing.asked).toBe(0);
  });
});
