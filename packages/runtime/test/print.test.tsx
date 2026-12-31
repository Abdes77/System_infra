// `BlockRuntime.print` (step T10AS09, docs/design/part-10.md 4.2 "Client"): the member exists
// only with the feature `print.templates` and a client that has `print.*`; `useEmailPreview` also
// needs `print.emails`. Builds send the i18n language and the browser's time zone; a preview
// without a record asks nothing; `useOutput` polls each second while the file is queued or
// running and gives `print_timeout` after two minutes; `download` opens the link; refusals reach
// the block as `BlockDataError` with their code and issues. The hand-written types of
// `@erp/blocks` match the contract's outputs.
import {
  type BlockRuntime,
  type EmailPreviewDoc,
  type PreviewDoc,
  type PrintOutputInfo,
  type PrintRuntime,
  useBlockRuntime,
  usePrint,
} from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  browserTimeZone,
  createRuntimeQueryClient,
  type PrintApi,
  type RuntimeApi,
  RuntimeDataError,
  RuntimeDataProvider,
} from '../src/index.ts';
import {
  FakeApiError,
  fakeApi,
  fakePrintApi,
  flush,
  meOf,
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
  return { api, ...printFake };
}

async function mount(api: RuntimeApi, node: ReactNode) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider api={api} queryClient={createRuntimeQueryClient()}>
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

describe('useEmailPreview', () => {
  let emailSeen: ReturnType<NonNullable<PrintRuntime['useEmailPreview']>> | undefined;
  function EmailProbe({ recordId }: { recordId: string | null }) {
    const print = usePrint();
    emailSeen = print?.useEmailPreview?.({ pageId: 'welcome', recordId });
    return null;
  }
  beforeEach(() => {
    emailSeen = undefined;
  });

  it('is absent without print.emails, even with the client', async () => {
    const { api, emailPreview } = setup(PRINT);
    await mount(api, <EmailProbe recordId="r1" />);
    expect(emailSeen).toBeUndefined();
    expect(emailPreview).not.toHaveBeenCalled();
  });

  it('builds the e-mail of a record, and asks nothing without one', async () => {
    const { api, emailPreview } = setup([...PRINT, 'print.emails']);
    await mount(api, <EmailProbe recordId={null} />);
    expect(emailSeen).toEqual({ status: 'success', email: null });
    expect(emailPreview).not.toHaveBeenCalled();
    await unmount?.();
    await mount(api, <EmailProbe recordId="r1" />);
    await flush();
    expect(emailPreview).toHaveBeenCalledWith({ pageId: 'welcome', recordId: 'r1' });
    expect(emailSeen).toEqual({
      status: 'success',
      email: { subject: 'Your invoice', html: '<p>Hello</p>', text: 'Hello' },
    });
  });
});
