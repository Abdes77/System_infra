// What is loaded when it is first needed (TUI23S10b): the members of `print` (`print/access.ts`), the
// writes of a record's timeline (`timeline/writes.ts`) and the invoices (`invoicing.ts`, T15I).
// When each is asked for, and what a call gets when the code does not come, or comes when somebody
// else has signed in.
import type { BlockRuntime, TimelineState } from '@erp/blocks';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../../src/index.ts';
import {
  comment,
  type Deferred,
  deferred,
  fakeApi,
  fakeComments,
  fakePrintApi,
  meOf,
  tick,
} from './helpers.tsx';

const PRINT = '../../src/data/print/access.ts';
const WRITES = '../../src/data/timeline/writes.ts';
const INVOICING = '../../src/data/invoicing.ts';
const loading = vi.hoisted(() => ({
  print: 0,
  writes: 0,
  invoicing: 0,
  gate: undefined as Promise<void> | undefined,
}));

let root: Root | undefined;
let runtime: BlockRuntime | undefined;
let timeline: TimelineState | null;

const FEATURES = ['core', 'print.templates', 'records.comments', 'invoicing.core'];
const meWith = (user = 'u1') => ({ ...meOf({ user }), features: FEATURES });
const lost = () => new Error('Failed to fetch dynamically imported module');

/** The provider of a page that has just been opened: nothing of this is loaded yet. */
async function open(recordId?: string | null) {
  vi.resetModules();
  const { RuntimeDataProvider, createRuntimeQueryClient } = await import('../../src/index.ts');
  const { useBlockRuntime, useTimeline } = await import('@erp/blocks');
  const fake = fakeApi();
  fake.me.mockImplementation(async () => meWith());
  const print = fakePrintApi();
  const comments = fakeComments([comment('c1', '2026-01-01T00:00:00.000000Z', { mine: true })]);
  const invoicing = {
    documents: { calculate: vi.fn(), post: vi.fn(), credit: vi.fn() },
    payments: {
      list: vi.fn(async () => ({ payments: [] })),
      record: vi.fn(async (_input: { commandId: string }) => ({ id: 'p1' })),
      void: vi.fn(async () => ({ id: 'p1' })),
    },
    settings: { get: vi.fn() },
  };
  const api = {
    ...fake.api,
    print: print.print,
    comments: comments.comments,
    invoicing,
  } as unknown as RuntimeApi;
  const client = createRuntimeQueryClient();
  function Timeline({ id }: { id: string | null }): ReactNode {
    timeline = useTimeline('task', id) as unknown as typeof timeline;
    return null;
  }
  function Probe() {
    runtime = useBlockRuntime();
    return null;
  }
  root = createRoot(document.createElement('div'));
  await act(async () =>
    root?.render(
      <RuntimeDataProvider api={api} queryClient={client}>
        <Probe />
        {recordId === undefined ? null : <Timeline id={recordId} />}
      </RuntimeDataProvider>,
    ),
  );
  await tick(1);
  await settle();
  return { print, comments, invoicing, client, fake };
}

/** Lets a module that is on its way arrive. */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  });

const printer = () => {
  if (!runtime?.print) throw new Error('the runtime offers no printing');
  return runtime.print;
};
const writes = () => {
  if (!timeline) throw new Error('no timeline');
  return timeline as unknown as {
    post(input: { typeId: string; recordId: string; body: string }): Promise<unknown>;
    edit(id: string, body: string): Promise<unknown>;
  };
};
const POST = { typeId: 'task', recordId: 'a', body: 'Hello' };
const INVOICE = { pageId: 'invoice', recordId: 'r1' };

async function signInAnother(client: Awaited<ReturnType<typeof open>>['client']) {
  await act(async () => {
    client.setQueryData(['me'], meWith('u2'));
  });
  await tick(1);
}

beforeEach(() => {
  runtime = undefined;
  timeline = null;
  Object.assign(loading, { print: 0, writes: 0, invoicing: 0, gate: undefined });
  vi.doMock(PRINT, async (original) => {
    loading.print++;
    await loading.gate;
    return original();
  });
  vi.doMock(WRITES, async (original) => {
    loading.writes++;
    await loading.gate;
    return original();
  });
  vi.doMock(INVOICING, async (original) => {
    loading.invoicing++;
    await loading.gate;
    return original();
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  vi.useRealTimers();
  vi.doUnmock(PRINT);
  vi.doUnmock(WRITES);
  vi.doUnmock(INVOICING);
  vi.resetModules();
});

describe('the members of print', () => {
  it('are not loaded by a page, but by the first call, and then once only', async () => {
    const { print } = await open();
    expect(printer()).toBeDefined();
    expect(loading.print).toBe(0);
    await act(async () => {
      expect(await printer().render(INVOICE)).toEqual({ outputId: 'o1' });
    });
    await act(async () => printer().render(INVOICE));
    expect(loading.print).toBe(1);
    expect(print.render).toHaveBeenCalledTimes(2);
  });

  it('reject as a call without an answer when they cannot be loaded; a later call tries again', async () => {
    const broken: Deferred<void> = deferred();
    loading.gate = broken.promise;
    const { print } = await open();
    await act(async () => {
      const refused = expect(printer().download('o1')).rejects.toMatchObject({ code: 'UNKNOWN' });
      broken.reject(lost());
      await refused;
    });
    expect(print.outputDownload).not.toHaveBeenCalled();
    loading.gate = undefined;
    await tick(5_000);
    await act(async () => printer().render(INVOICE));
    expect(loading.print).toBe(2);
    expect(print.render).toHaveBeenCalledTimes(1);
  });

  it('send nothing for somebody who is gone when they come', async () => {
    const gate: Deferred<void> = deferred();
    loading.gate = gate.promise;
    const { print, client, fake } = await open();
    let refused: Promise<unknown> | undefined;
    await act(async () => {
      refused = expect(printer().render(INVOICE)).rejects.toMatchObject({ code: 'UNKNOWN' });
    });
    fake.me.mockImplementation(async () => meWith('u2'));
    await signInAnother(client);
    await act(async () => {
      gate.resolve();
      await refused;
    });
    expect(print.render).not.toHaveBeenCalled();
    // Who is here now may print.
    await act(async () => printer().render(INVOICE));
    expect(print.render).toHaveBeenCalledTimes(1);
  });

  it('ask for no link and open no file for somebody who is gone when they come', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const gate: Deferred<void> = deferred();
    loading.gate = gate.promise;
    const { print, client, fake } = await open();
    const outputs = () => {
      if (!runtime?.outputs) throw new Error('the runtime offers no files');
      return runtime.outputs;
    };
    let refused: Promise<unknown> | undefined;
    await act(async () => {
      refused = expect(outputs().download('o1')).rejects.toMatchObject({ code: 'UNKNOWN' });
    });
    fake.me.mockImplementation(async () => meWith('u2'));
    await signInAnother(client);
    await act(async () => {
      gate.resolve();
      await refused;
    });
    expect(print.outputDownload).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    // Who is here now gets their own.
    await act(async () => outputs().download('o2'));
    expect(print.outputDownload.mock.calls).toEqual([[{ outputId: 'o2' }]]);
    expect(assign.mock.calls).toEqual([['https://files.example.test/o2.pdf']]);
    assign.mockRestore();
  });
});

describe('the invoices', () => {
  const invoices = () => {
    if (!runtime?.invoicing) throw new Error('the runtime offers no invoices');
    return runtime.invoicing;
  };
  const PAID = {
    documentId: 'inv',
    paidOn: '2026-06-20',
    amount: { amount: 100, currency: 'SEK' },
    method: 'bank' as const,
  };

  it('pressed twice while they are loaded, a payment is sent once', async () => {
    const gate: Deferred<void> = deferred();
    loading.gate = gate.promise;
    const { invoicing } = await open();
    expect(loading.invoicing).toBe(0);
    await act(async () => {
      const both = [invoices().recordPayment(PAID), invoices().recordPayment({ ...PAID })];
      gate.resolve();
      expect(await Promise.all(both)).toEqual([{ id: 'p1' }, { id: 'p1' }]);
    });
    expect(invoicing.payments.record).toHaveBeenCalledTimes(1);
    expect(loading.invoicing).toBe(1);
  });

  it('send no change for somebody who is gone when they come', async () => {
    const gate: Deferred<void> = deferred();
    loading.gate = gate.promise;
    const { invoicing, client, fake } = await open();
    let refused: Promise<unknown> | undefined;
    await act(async () => {
      const changes = [
        invoices().recordPayment(PAID),
        invoices().voidPayment({ id: 'p1', reason: 'x' }),
        invoices().post({ id: 'inv', expectedVersion: 1 }),
        invoices().credit({ id: 'inv' }),
      ];
      refused = Promise.all(
        changes.map((one) => expect(one).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })),
      );
    });
    fake.me.mockImplementation(async () => meWith('u2'));
    await signInAnother(client);
    await act(async () => {
      gate.resolve();
      await refused;
    });
    const { documents, payments } = invoicing;
    for (const call of [payments.record, payments.void, documents.post, documents.credit]) {
      expect(call).not.toHaveBeenCalled();
    }
  });

  it('say that nothing was sent when they cannot be loaded; a later payment tries again', async () => {
    const broken: Deferred<void> = deferred();
    loading.gate = broken.promise;
    const { invoicing } = await open();
    await act(async () => {
      const refused = expect(invoices().recordPayment(PAID)).rejects.toMatchObject({
        code: 'UNKNOWN',
        noAnswer: false,
      });
      broken.reject(lost());
      await refused;
    });
    expect(invoicing.payments.record).not.toHaveBeenCalled();
    loading.gate = undefined;
    await tick(5_000);
    await act(async () => invoices().recordPayment(PAID));
    expect(invoicing.payments.record).toHaveBeenCalledTimes(1);
  });
});

describe('the writes of a timeline', () => {
  it('are not loaded by a page or a timeline of no record', async () => {
    await open(null);
    expect(timeline).not.toBeNull();
    expect(loading.writes).toBe(0);
  });

  it('are loaded once when the timeline of a record is read, before anything is pressed', async () => {
    const { comments } = await open('a');
    expect(loading.writes).toBe(1);
    await act(async () => writes().post(POST));
    await act(async () => writes().edit('c1', 'Changed'));
    expect(loading.writes).toBe(1);
    expect(comments.create).toHaveBeenCalledTimes(1);
    expect(comments.edit).toHaveBeenCalledTimes(1);
  });

  it('reject as a call without an answer when they cannot be loaded; a later press tries again', async () => {
    const broken: Deferred<void> = deferred();
    loading.gate = broken.promise;
    const { comments } = await open('a');
    await act(async () => {
      const refused = expect(writes().post(POST)).rejects.toMatchObject({ code: 'UNKNOWN' });
      broken.reject(lost());
      await refused;
    });
    expect(comments.create).not.toHaveBeenCalled();
    loading.gate = undefined;
    await tick(5_000);
    await act(async () => writes().post(POST));
    expect(loading.writes).toBe(2);
    expect(comments.create).toHaveBeenCalledTimes(1);
  });

  it('send nothing for somebody who is gone when they come', async () => {
    const gate: Deferred<void> = deferred();
    loading.gate = gate.promise;
    const { comments, client, fake } = await open('a');
    let refused: Promise<unknown> | undefined;
    await act(async () => {
      refused = expect(writes().post(POST)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    });
    fake.me.mockImplementation(async () => meWith('u2'));
    await signInAnother(client);
    await act(async () => {
      gate.resolve();
      await refused;
    });
    expect(comments.create).not.toHaveBeenCalled();
  });
});
