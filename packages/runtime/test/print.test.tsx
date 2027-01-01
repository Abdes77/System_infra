// `BlockRuntime.print` (step T10AS09, docs/design/part-10.md 4.2 "Client"): the member exists
// only with the feature `print.templates` and a client that has `print.*`. Its files are also
// `BlockRuntime.outputs`, there with `reports.export` too, and the e-mail preview is
// `BlockRuntime.emails`, there with `print.emails` alone: every combination of the three. Builds send the i18n language and the browser's time zone; a preview
// without a record asks nothing; `useOutput` polls each second while the file is queued or
// running and gives `print_timeout` after two minutes; `download` opens the link; refusals reach
// the block as `BlockDataError` with their code and issues. The hand-written types of
// `@erp/blocks` match the contract's outputs.
import {
  type BlockRuntime,
  type EmailPreviewDoc,
  type EmailTemplatesRuntime,
  type OutputsRuntime,
  type PreviewDoc,
  type PrintOutputInfo,
  type PrintRuntime,
  useBlockRuntime,
  useEmailTemplates,
  useOutputs,
  usePrint,
} from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { printEmailKey } from '../src/data/keys.ts';
import {
  browserTimeZone,
  createRuntimeQueryClient,
  type PrintApi,
  type RuntimeApi,
  RuntimeDataError,
  RuntimeDataProvider,
} from '../src/index.ts';
import {
  deferred,
  FakeApiError,
  fakeApi,
  fakePrintApi,
  flush,
  meOf,
  previewDoc,
  printOutput,
  tick,
} from './data/helpers.tsx';

// ---------- the hand-written types match the contract ----------

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Out<K extends keyof PrintApi> = Awaited<ReturnType<PrintApi[K]>>;
const typesMatch: [
  Equal<Out<'preview'>, PreviewDoc>,
  Equal<Out<'outputGet'>, PrintOutputInfo>,
  Equal<Out<'emailPreview'>, EmailPreviewDoc>,
  Equal<Out<'templates'>['templates'], ReturnType<PrintRuntime['useTemplates']>['templates']>,
  Equal<Out<'render'>, Awaited<ReturnType<PrintRuntime['render']>>>,
] = [true, true, true, true, true];

// ---------- mounting ----------

// The members of `print` are loaded when something first uses one (`data/print.ts`), which takes the
// machine's time and not the test's clock: they are here before the first test begins.
await import('../src/data/print/access.ts');

const i18n = await initI18n({
  lang: 'ar-XB',
  fetcher: async () => ({ ok: true, json: async () => ({}) }),
});

let unmount: (() => Promise<void>) | undefined;
const seen: { runtime?: BlockRuntime; print?: PrintRuntime | null } = {};

beforeEach(() => {
  vi.useFakeTimers();
  for (const key of Object.keys(seen)) delete seen[key as keyof typeof seen];
});
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(features: string[], withClient = true) {
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({ ...meOf(), features }));
  const printFake = fakePrintApi();
  const api = (withClient ? { ...fake.api, print: printFake.print } : fake.api) as RuntimeApi;
  return { api, me: fake.me, ...printFake };
}

async function mount(
  api: RuntimeApi,
  node: ReactNode,
  queryClient: QueryClient = createRuntimeQueryClient(),
) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider api={api} queryClient={queryClient}>
          {node}
        </RuntimeDataProvider>
      </I18nextProvider>,
    );
  });
  await flush();
  unmount = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
}

function RuntimeProbe() {
  seen.runtime = useBlockRuntime();
  seen.print = usePrint();
  return null;
}

/** The print member the probe saw; fails the test when there is none. */
function printer(): PrintRuntime {
  if (!seen.print) throw new Error('no print member');
  return seen.print;
}

const PRINT = ['core', 'print.templates'];
type Sent = { lang?: string; timeZone?: string };

/** The browser in another time zone, until the end of the test (the fake timers have their own `Intl`). */
function inZone(timeZone: string) {
  const Real = Intl.DateTimeFormat;
  return vi
    .spyOn(Intl, 'DateTimeFormat')
    .mockImplementation((...args: ConstructorParameters<typeof Intl.DateTimeFormat>) => {
      const format = new Real(...args);
      const options = format.resolvedOptions();
      format.resolvedOptions = () => ({ ...options, timeZone });
      return format;
    });
}

describe('the hand-written print types', () => {
  it('match the outputs of the contract', () => {
    expect(typesMatch).toEqual([true, true, true, true, true]);
  });
});

describe('BlockRuntime.print', () => {
  it('is absent without the feature print.templates', async () => {
    const { api } = setup(['core']);
    await mount(api, <RuntimeProbe />);
    expect(seen.runtime).toBeDefined();
    expect(seen.runtime?.print).toBeUndefined();
    expect(seen.print).toBeNull();
  });

  it('is absent when the client has no print procedures', async () => {
    const { api } = setup(PRINT, false);
    await mount(api, <RuntimeProbe />);
    expect(seen.runtime?.print).toBeUndefined();
    expect(seen.print).toBeNull();
  });

  it('exists with the feature and the client; useEmailPreview only with print.emails', async () => {
    const { api } = setup(PRINT);
    await mount(api, <RuntimeProbe />);
    expect(printer().useEmailPreview).toBeUndefined();
    await unmount?.();
    const withEmails = setup([...PRINT, 'print.emails']);
    await mount(withEmails.api, <RuntimeProbe />);
    expect(printer().useEmailPreview).toBeTypeOf('function');
  });

  it('keeps one member across renders when the client makes a new print proxy per read', async () => {
    // An oRPC client answers each property read with a new proxy (review of T10AS09).
    const { api: plain } = setup(PRINT);
    const printPart = plain.print;
    const api = new Proxy(plain, {
      get(target, key, receiver) {
        return key === 'print' ? { ...printPart } : Reflect.get(target, key, receiver);
      },
    }) as RuntimeApi;
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const queryClient = createRuntimeQueryClient();
    const draw = (n: number) =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <RuntimeDataProvider api={api} queryClient={queryClient}>
            <RuntimeProbe key="probe" />
            <span>{n}</span>
          </RuntimeDataProvider>
        </I18nextProvider>,
      );
    unmount = async () => {
      await act(async () => root.unmount());
      host.remove();
    };
    await act(async () => draw(1));
    await flush();
    const first = seen.print;
    expect(first).toBeTruthy();
    await act(async () => draw(2));
    await flush();
    expect(host.textContent).toBe('2');
    expect(seen.print).toBe(first);
  });

  it('lists the templates of a record type', async () => {
    const { api, templates } = setup(PRINT);
    let state: ReturnType<PrintRuntime['useTemplates']> | undefined;
    function Probe() {
      state = usePrint()?.useTemplates('invoice');
      return null;
    }
    await mount(api, <Probe />);
    // The code that asks is loaded at the first need (TUI23S10b), so the call may come some turns later.
    await vi.waitFor(async () => {
      await flush();
      expect(templates).toHaveBeenCalledWith({ typeId: 'invoice' });
      expect(state?.status).toBe('success');
    });
    expect(state).toEqual({
      status: 'success',
      templates: [{ pageId: 'invoice', title: 'Invoice' }],
    });
  });
});

describe('usePreview', () => {
  function PreviewProbe({ recordId }: { recordId: string | null }) {
    const print = usePrint();
    previewSeen = print?.usePreview({ pageId: 'invoice', recordId });
    return null;
  }
  let previewSeen: ReturnType<PrintRuntime['usePreview']> | undefined;
  beforeEach(() => {
    previewSeen = undefined;
  });

  it('does not call without a record', async () => {
    const { api, preview } = setup(PRINT);
    await mount(api, <PreviewProbe recordId={null} />);
    await tick(1_000);
    expect(preview).not.toHaveBeenCalled();
    expect(previewSeen).toEqual({ status: 'success', doc: null, error: null });
  });

  it('sends the i18n language and the browser time zone', async () => {
    const { api, preview } = setup(PRINT);
    await mount(api, <PreviewProbe recordId="r1" />);
    await flush();
    const timeZone = browserTimeZone();
    expect(timeZone).toBeTruthy();
    expect(preview).toHaveBeenCalledWith({
      pageId: 'invoice',
      recordId: 'r1',
      lang: 'ar-XB',
      timeZone,
    });
    expect(previewSeen?.status).toBe('success');
    expect(previewSeen?.doc?.title).toBe('Invoice A');
    expect(previewSeen?.error).toBeNull();
  });

  it('gives a refusal as a BlockDataError with its code', async () => {
    const { api, preview } = setup(PRINT);
    preview.mockRejectedValue(new FakeApiError('NOT_FOUND'));
    await mount(api, <PreviewProbe recordId="r1" />);
    await flush();
    expect(previewSeen?.status).toBe('error');
    expect(previewSeen?.doc).toBeNull();
    expect(previewSeen?.error).toBeInstanceOf(RuntimeDataError);
    expect(previewSeen?.error?.code).toBe('NOT_FOUND');
  });
});

describe('slow answers and two tabs', () => {
  const sheet = (id: string) => ({ ...previewDoc(), title: `Sheet of ${id}` });

  it('an answer that arrives after a newer one is not shown: the record chosen last stands', async () => {
    const { api, preview } = setup(PRINT);
    type Doc = ReturnType<typeof previewDoc>;
    const slow = Object.fromEntries(['r1', 'r2'].map((id) => [id, deferred<Doc>()]));
    preview.mockImplementation(({ recordId }) => slow[recordId]?.promise as Promise<Doc>);
    let titles: (string | undefined)[] = [];
    let choose: (id: string | null) => void = () => {};
    function Chooser() {
      const [id, setId] = useState<string | null>('r1');
      choose = setId;
      titles.push(usePrint()?.usePreview({ pageId: 'sheet', recordId: id }).doc?.title);
      return null;
    }
    await mount(api, <Chooser />);
    await act(async () => choose('r2'));
    titles = [];
    await act(async () => slow.r2?.resolve(sheet('r2')));
    await flush();
    await act(async () => slow.r1?.resolve(sheet('r1')));
    await flush();
    expect(titles.at(-1)).toBe('Sheet of r2');
    expect(titles).not.toContain('Sheet of r1');
    // Nothing chosen: nothing is shown, whatever came.
    await act(async () => choose(null));
    expect(titles.at(-1)).toBeUndefined();
  });

  it('two tabs with different rights share no answer, and leave none in the browser', async () => {
    const titles: Record<string, string | undefined> = {};
    function Tab({ name }: { name: string }) {
      titles[name] = usePrint()?.usePreview({ pageId: 'sheet', recordId: 'r1' }).doc?.title;
      usePrint()?.useOutput('o1');
      return null;
    }
    const ends: (() => Promise<void>)[] = [];
    for (const name of ['full', 'narrow']) {
      const { api, preview } = setup(PRINT);
      if (name === 'narrow') {
        preview.mockImplementation(async () => {
          throw new FakeApiError('NOT_FOUND');
        });
      } else preview.mockImplementation(async () => sheet('the full tab'));
      await mount(api, <Tab name={name} />);
      if (unmount) ends.push(unmount);
    }
    await tick(5_000);
    expect(titles).toEqual({ full: 'Sheet of the full tab', narrow: undefined });
    for (const store of [localStorage, sessionStorage]) {
      expect(JSON.stringify({ ...store })).not.toMatch(/Sheet of|print|o1/);
    }
    await ends[0]?.();
  });
});

describe('render and download', () => {
  it('render sends the language and the time zone and answers the output id', async () => {
    const { api, render } = setup(PRINT);
    await mount(api, <RuntimeProbe />);
    let answer: { outputId: string } | undefined;
    await act(async () => {
      answer = await printer().render({ pageId: 'invoice', recordId: 'r1' });
    });
    expect(answer).toEqual({ outputId: 'o1' });
    expect(render).toHaveBeenCalledWith({
      pageId: 'invoice',
      recordId: 'r1',
      lang: 'ar-XB',
      timeZone: browserTimeZone(),
    });
  });

  it('render rejects a refusal as a BlockDataError with its code and issue', async () => {
    const { api, render } = setup(PRINT);
    render.mockRejectedValue(
      new FakeApiError('VALIDATION', { issues: [{ path: 'pageId', code: 'too_many' }] }),
    );
    await mount(api, <RuntimeProbe />);
    const failure = await printer()
      .render({ pageId: 'invoice', recordId: 'r1' })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RuntimeDataError);
    expect(failure).toMatchObject({
      code: 'VALIDATION',
      issues: [{ path: 'pageId', code: 'too_many' }],
    });
  });

  it('download asks for the link and navigates the window to it', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const { api, outputDownload } = setup(PRINT);
    await mount(api, <RuntimeProbe />);
    await act(async () => {
      await printer().download('o1');
    });
    expect(outputDownload).toHaveBeenCalledWith({ outputId: 'o1' });
    expect(assign).toHaveBeenCalledWith('https://files.example.test/o1.pdf');
  });

  it('download of a stale file rejects with print_stale and navigates nowhere', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const { api, outputDownload } = setup(PRINT);
    outputDownload.mockRejectedValue(
      new FakeApiError('VALIDATION', { issues: [{ path: 'outputId', code: 'print_stale' }] }),
    );
    await mount(api, <RuntimeProbe />);
    const failure = await printer()
      .download('o1')
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({
      code: 'VALIDATION',
      issues: [{ path: 'outputId', code: 'print_stale' }],
    });
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('useOutput', () => {
  let outputSeen: ReturnType<PrintRuntime['useOutput']> | undefined;
  function OutputProbe({ outputId }: { outputId: string | null }) {
    outputSeen = usePrint()?.useOutput(outputId);
    return null;
  }
  beforeEach(() => {
    outputSeen = undefined;
  });

  it('asks nothing without an id', async () => {
    const { api, outputGet } = setup(PRINT);
    await mount(api, <OutputProbe outputId={null} />);
    await tick(5_000);
    expect(outputGet).not.toHaveBeenCalled();
    expect(outputSeen).toEqual({ status: 'success', output: null, error: null });
  });

  it('polls once a second while queued or running and stops when done', async () => {
    const { api, outputGet } = setup(PRINT);
    const states = ['queued', 'running', 'running', 'done'] as const;
    let call = 0;
    outputGet.mockImplementation(async (input: { outputId: string }) =>
      printOutput(input.outputId, states[Math.min(call++, states.length - 1)] ?? 'done'),
    );
    await mount(api, <OutputProbe outputId="o1" />);
    expect(outputGet).toHaveBeenCalledTimes(1);
    expect(outputSeen?.output?.state).toBe('queued');
    await tick(1_000);
    expect(outputGet).toHaveBeenCalledTimes(2);
    expect(outputSeen?.output?.state).toBe('running');
    await tick(1_000);
    expect(outputGet).toHaveBeenCalledTimes(3);
    await tick(1_000);
    expect(outputGet).toHaveBeenCalledTimes(4);
    expect(outputSeen).toMatchObject({ status: 'success', error: null });
    expect(outputSeen?.output?.state).toBe('done');
    await tick(10_000);
    expect(outputGet).toHaveBeenCalledTimes(4);
    await tick(120_000);
    expect(outputSeen?.status).toBe('success');
  });

  it('stops at failed', async () => {
    const { api, outputGet } = setup(PRINT);
    const states = ['running', 'failed'] as const;
    let call = 0;
    outputGet.mockImplementation(async (input: { outputId: string }) =>
      printOutput(input.outputId, states[Math.min(call++, states.length - 1)] ?? 'failed'),
    );
    await mount(api, <OutputProbe outputId="o1" />);
    await tick(1_000);
    expect(outputGet).toHaveBeenCalledTimes(2);
    expect(outputSeen?.output).toMatchObject({ state: 'failed', error: 'renderer_failed' });
    await tick(10_000);
    expect(outputGet).toHaveBeenCalledTimes(2);
  });

  it('gives print_timeout after two minutes and stops polling', async () => {
    const { api, outputGet } = setup(PRINT);
    outputGet.mockImplementation(async (input: { outputId: string }) =>
      printOutput(input.outputId, 'running'),
    );
    await mount(api, <OutputProbe outputId="o1" />);
    await tick(60_000);
    expect(outputSeen?.status).toBe('success');
    expect(outputGet.mock.calls.length).toBeGreaterThanOrEqual(60);
    await tick(60_000);
    expect(outputSeen?.status).toBe('error');
    expect(outputSeen?.error).toBeInstanceOf(RuntimeDataError);
    expect(outputSeen?.error?.code).toBe('print_timeout');
    expect(outputSeen?.output?.state).toBe('running');
    const calls = outputGet.mock.calls.length;
    expect(calls).toBeLessThanOrEqual(122);
    await tick(10_000);
    expect(outputGet).toHaveBeenCalledTimes(calls);
  });

  it('waits two minutes anew for an id that timed out before and is shown again', async () => {
    const { api, outputGet } = setup(PRINT);
    outputGet.mockImplementation(async (input: { outputId: string }) =>
      printOutput(input.outputId, 'running'),
    );
    let show: (id: string) => void = () => {};
    function Switcher() {
      const [id, setId] = useState('o1');
      show = setId;
      return <OutputProbe outputId={id} />;
    }
    await mount(api, <Switcher />);
    await tick(120_000);
    expect(outputSeen?.error?.code).toBe('print_timeout');
    await act(async () => show('o2'));
    await flush();
    expect(outputSeen?.status).toBe('success');
    await act(async () => show('o1'));
    await flush();
    expect(outputSeen?.status).toBe('success');
    expect(outputSeen?.error).toBeNull();
    const before = outputGet.mock.calls.filter(([input]) => input.outputId === 'o1').length;
    await tick(3_000);
    const after = outputGet.mock.calls.filter(([input]) => input.outputId === 'o1').length;
    expect(after).toBeGreaterThan(before);
  });

  const network = () => new TypeError('Failed to fetch');
  const fault = () => new FakeApiError('INTERNAL_SERVER_ERROR');

  it.each([
    ['no network', network],
    ['a fault of the server', fault],
  ])('goes on after %s, without a word, and finds the file', async (_name, failure) => {
    const { api, outputGet } = setup(PRINT);
    // The first question fails too: nothing is known of the file then.
    outputGet.mockRejectedValueOnce(failure());
    outputGet.mockImplementation(async ({ outputId }) => printOutput(outputId, 'running'));
    await mount(api, <OutputProbe outputId="o1" />);
    expect(outputSeen).toEqual({ status: 'pending', output: null, error: null });
    await tick(1_000);
    expect(outputSeen?.output?.state).toBe('running');
    outputGet.mockImplementation(async () => {
      throw failure();
    });
    await tick(5_000);
    expect(outputGet.mock.calls.length).toBeGreaterThanOrEqual(6);
    expect(outputSeen).toMatchObject({ status: 'success', error: null });
    expect(outputSeen?.output?.state).toBe('running');
    outputGet.mockImplementation(async ({ outputId }) => printOutput(outputId, 'done'));
    await tick(1_000);
    expect(outputSeen).toMatchObject({ status: 'success', error: null });
    expect(outputSeen?.output?.state).toBe('done');
    const calls = outputGet.mock.calls.length;
    await tick(10_000);
    expect(outputGet).toHaveBeenCalledTimes(calls);
  });

  it('gives print_timeout when two minutes of questions fail, and stops', async () => {
    const { api, outputGet } = setup(PRINT);
    outputGet.mockImplementation(async () => {
      throw network();
    });
    await mount(api, <OutputProbe outputId="o1" />);
    await tick(119_000);
    expect(outputSeen?.error).toBeNull();
    await tick(1_000);
    expect(outputSeen?.status).toBe('error');
    expect(outputSeen?.error?.code).toBe('print_timeout');
    const calls = outputGet.mock.calls.length;
    await tick(10_000);
    expect(outputGet).toHaveBeenCalledTimes(calls);
  });

  it('asks nothing while the browser is offline and finds the file once it is back', async () => {
    const { api, outputGet } = setup(PRINT);
    outputGet.mockImplementation(async ({ outputId }) => printOutput(outputId, 'running'));
    await mount(api, <OutputProbe outputId="o1" />);
    try {
      await act(async () => onlineManager.setOnline(false));
      const calls = outputGet.mock.calls.length;
      await tick(30_000);
      expect(outputGet).toHaveBeenCalledTimes(calls);
      expect(outputSeen).toMatchObject({ status: 'success', error: null });
      outputGet.mockImplementation(async ({ outputId }) => printOutput(outputId, 'done'));
    } finally {
      await act(async () => onlineManager.setOnline(true));
    }
    await tick(1_000);
    expect(outputSeen?.output?.state).toBe('done');
  });

  // 402 the workspace is locked, 403 the feature was switched off, 401 the session ended.
  it.each(['TENANT_LOCKED', 'FORBIDDEN', 'UNAUTHENTICATED'])(
    'ends at %s in the middle, with nothing left of the file',
    async (code) => {
      const { api, outputGet } = setup(PRINT);
      outputGet.mockImplementation(async ({ outputId }) => printOutput(outputId, 'running'));
      await mount(api, <OutputProbe outputId="o1" />);
      outputGet.mockImplementation(async () => {
        throw new FakeApiError(code);
      });
      await tick(1_000);
      expect(outputSeen).toMatchObject({ status: 'error', output: null, error: { code } });
      const calls = outputGet.mock.calls.length;
      await tick(10_000);
      expect(outputGet).toHaveBeenCalledTimes(calls);
    },
  );

  it('gives a refusal of outputGet as a BlockDataError and stops polling', async () => {
    const { api, outputGet } = setup(PRINT);
    outputGet.mockRejectedValue(new FakeApiError('NOT_FOUND'));
    await mount(api, <OutputProbe outputId="o1" />);
    expect(outputSeen?.status).toBe('error');
    expect(outputSeen?.error?.code).toBe('NOT_FOUND');
    await tick(5_000);
    expect(outputGet).toHaveBeenCalledTimes(1);
  });
});

describe('the e-mail preview', () => {
  let emailSeen: ReturnType<EmailTemplatesRuntime['useEmailPreview']> | undefined;
  let oldSeen: ReturnType<NonNullable<PrintRuntime['useEmailPreview']>> | undefined;
  type Input = Parameters<EmailTemplatesRuntime['useEmailPreview']>[0];
  function EmailProbe(input: Omit<Input, 'pageId'>) {
    emailSeen = useEmailTemplates()?.useEmailPreview({ pageId: 'welcome', ...input });
    return null;
  }
  function OldProbe({ recordId }: { recordId: string | null }) {
    oldSeen = usePrint()?.useEmailPreview?.({ pageId: 'welcome', recordId });
    return null;
  }
  const EMAIL = { subject: 'Your invoice', html: '<p>Hello</p>', text: 'Hello' };
  /** The page's language and the browser's zone, which every call sends. */
  const sent = () => ({ lang: 'ar-XB', timeZone: browserTimeZone() });
  beforeEach(() => {
    emailSeen = undefined;
    oldSeen = undefined;
  });

  it('is absent without print.emails, even with the client', async () => {
    const { api, emailPreview } = setup(PRINT);
    await mount(
      api,
      <>
        <EmailProbe recordId="r1" />
        <OldProbe recordId="r1" />
      </>,
    );
    expect(emailSeen).toBeUndefined();
    expect(oldSeen).toBeUndefined();
    expect(emailPreview).not.toHaveBeenCalled();
  });

  it('builds the e-mail of a record with print.emails alone, in the page language and the browser zone', async () => {
    const { api, emailPreview } = setup(['core', 'print.emails']);
    await mount(api, <EmailProbe recordId="r1" />);
    await flush();
    expect(sent().timeZone).toBeTruthy();
    expect(emailPreview.mock.calls).toEqual([[{ pageId: 'welcome', recordId: 'r1', ...sent() }]]);
    expect(emailSeen).toEqual({ status: 'success', email: EMAIL, error: null });
  });

  it('keeps the language and the zone in its key: another zone is another e-mail', async () => {
    const { api, emailPreview } = setup(['core', 'print.emails']);
    const client = createRuntimeQueryClient();
    const zone = inZone('Asia/Tokyo');
    await mount(api, <EmailProbe recordId="r1" />, client);
    await flush();
    const key = (timeZone: string) =>
      printEmailKey('t1', { pageId: 'welcome', recordId: 'r1', lang: 'ar-XB', timeZone });
    expect(client.getQueryData(key('Asia/Tokyo'))).toEqual(EMAIL);
    await unmount?.();
    zone.mockRestore();
    inZone('America/New_York');
    await mount(api, <EmailProbe recordId="r1" />, client);
    await flush();
    expect(client.getQueryData(key('America/New_York'))).toEqual(EMAIL);
    expect(emailPreview.mock.calls.map(([input]) => (input as Input & Sent).timeZone)).toEqual([
      'Asia/Tokyo',
      'America/New_York',
    ]);
  });

  it('asks nothing without a record, unless the template has no record type', async () => {
    const { api, emailPreview } = setup(['core', 'print.emails']);
    await mount(api, <EmailProbe recordId={null} />);
    await tick(1_000);
    expect(emailSeen).toEqual({ status: 'success', email: null, error: null });
    expect(emailPreview).not.toHaveBeenCalled();
    await unmount?.();
    await mount(api, <EmailProbe recordId={null} withoutRecord />);
    await flush();
    // No `recordId` at all, not a null the contract would refuse.
    expect(emailPreview.mock.calls).toEqual([[{ pageId: 'welcome', ...sent() }]]);
    expect(emailSeen).toEqual({ status: 'success', email: EMAIL, error: null });
  });

  it('gives a refusal as a BlockDataError with its code', async () => {
    const { api, emailPreview } = setup(['core', 'print.emails']);
    emailPreview.mockRejectedValue(new FakeApiError('NOT_FOUND'));
    await mount(api, <EmailProbe recordId="r1" />);
    await flush();
    expect(emailSeen?.status).toBe('error');
    expect(emailSeen?.email).toBeNull();
    expect(emailSeen?.error).toBeInstanceOf(RuntimeDataError);
    expect(emailSeen?.error?.code).toBe('NOT_FOUND');
  });

  it('print.useEmailPreview is the same read without the error, and asks nothing without a record', async () => {
    const { api, emailPreview } = setup([...PRINT, 'print.emails']);
    await mount(api, <OldProbe recordId={null} />);
    expect(oldSeen).toEqual({ status: 'success', email: null });
    expect(emailPreview).not.toHaveBeenCalled();
    await unmount?.();
    await mount(
      api,
      <>
        <OldProbe recordId="r1" />
        <EmailProbe recordId="r1" />
      </>,
    );
    await flush();
    // One key, so one call for both.
    expect(emailPreview.mock.calls).toEqual([[{ pageId: 'welcome', recordId: 'r1', ...sent() }]]);
    expect(oldSeen).toEqual({ status: 'success', email: EMAIL });
  });
});

describe('the members of each combination of features', () => {
  const ALL = ['print.templates', 'print.emails', 'reports.export'] as const;
  const COMBINATIONS = Array.from({ length: 8 }, (_, n) => ALL.filter((_f, i) => n & (1 << i)));
  const HOOKS: { outputs?: unknown; emails?: unknown; print?: unknown } = {};
  function HooksProbe() {
    seen.runtime = useBlockRuntime();
    HOOKS.outputs = useOutputs();
    HOOKS.emails = useEmailTemplates();
    HOOKS.print = usePrint();
    return null;
  }
  const withExport = (api: RuntimeApi) =>
    ({ ...api, reports: { export: vi.fn(async () => ({ outputId: 'o1' })) } }) as RuntimeApi;

  it.each(COMBINATIONS.map((on) => [on.join(' + ') || 'none', on] as const))(
    '%s',
    async (_name, on) => {
      const [templates, emails, exports] = ALL.map((f) => on.includes(f));
      const { api } = setup(['core', ...on]);
      await mount(withExport(api), <HooksProbe />);
      const runtime = seen.runtime;
      expect(runtime).toBeDefined();
      expect({
        print: runtime?.print !== undefined,
        outputs: runtime?.outputs !== undefined,
        emails: runtime?.emails !== undefined,
        reports: runtime?.reports !== undefined,
        emailOfPrint: runtime?.print?.useEmailPreview !== undefined,
      }).toEqual({
        print: templates,
        outputs: templates || exports,
        emails,
        reports: exports,
        emailOfPrint: templates && emails,
      });
      expect(HOOKS).toEqual({
        print: runtime?.print ?? null,
        outputs: runtime?.outputs ?? null,
        emails: runtime?.emails ?? null,
      });
      if (runtime?.print) {
        expect(runtime.print.useOutput).toBe(runtime.outputs?.useOutput);
        expect(runtime.print.download).toBe(runtime.outputs?.download);
      }
    },
  );

  it('with every feature but a client without print.*: exports only', async () => {
    const { api } = setup(['core', ...ALL], false);
    await mount(withExport(api), <HooksProbe />);
    expect(HOOKS).toEqual({ print: null, outputs: null, emails: null });
    expect(seen.runtime?.reports).toBeDefined();
  });

  it('with reports.export alone a file is followed to its end and downloaded', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const { api, outputGet, outputDownload } = setup(['core', 'reports.export']);
    const states = ['queued', 'done'] as const;
    let call = 0;
    outputGet.mockImplementation(async (input: { outputId: string }) =>
      printOutput(input.outputId, states[Math.min(call++, 1)] ?? 'done'),
    );
    let state: string | undefined;
    function Follow() {
      const outputs = useOutputs();
      HOOKS.outputs = outputs;
      state = outputs?.useOutput('o1').output?.state;
      return null;
    }
    await mount(withExport(api), <Follow />);
    await flush();
    expect(state).toBe('queued');
    await tick(1_000);
    expect(state).toBe('done');
    await act(async () => {
      await (HOOKS.outputs as OutputsRuntime).download('o1');
    });
    expect(outputDownload).toHaveBeenCalledWith({ outputId: 'o1' });
    expect(assign).toHaveBeenCalledWith('https://files.example.test/o1.pdf');
  });

  it('keeps `outputs` while the company loses one of its two features', async () => {
    const { api, me } = setup(['core', ...ALL]);
    await mount(withExport(api), <HooksProbe />);
    const first = HOOKS.outputs;
    expect(first).toBeTruthy();
    me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'reports.export'] }));
    // `me.get` is read every 30 s.
    await tick(31_000);
    expect(HOOKS.print).toBeNull();
    expect(HOOKS.emails).toBeNull();
    expect(HOOKS.outputs).toBe(first);
  });
});
