// The print button on the real runtime and the real oRPC client over a faked link: what a press
// sends, that the file is followed until it is ready and opened once, what a refusal of the server
// becomes, and that nothing is asked after the dialog was closed. A call that sends nothing would
// be seen here.
import {
  BlockBoundary,
  createRegistry,
  loadBlock,
  type PageScope,
  registerStandardBlocks,
} from '@erp/blocks';
import { I18nextProvider } from '@erp/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createORPCClient } from '../../../../apps/client/node_modules/@orpc/client/dist/index.mjs';
import { i18n } from '../../../blocks/test/contract/helpers.tsx';
import {
  browserTimeZone,
  createRuntimeQueryClient,
  type RuntimeApi,
  RuntimeDataProvider,
} from '../../src/index.ts';
import { FakeApiError, fakeApi, flush, meOf, printOutput, tick } from '../data/helpers.tsx';

// The members of `print` are loaded when something first uses one (`data/print.ts`), which takes the
// machine's time and not the test's clock: they are here before the first test begins.
await import('../../src/data/print/access.ts');

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const RECORD = '0190a2c4-0000-7000-8000-000000000007';
const TEMPLATE = '0190a2c4-0000-7000-8000-000000000011';
const scope: PageScope = {
  pageId: '0190a2c4-0000-7000-8000-0000000000aa',
  scope: {
    user: { id: 'u1' },
    now: '2026-12-11T00:00:00.000Z',
    page: { item: RECORD },
    vars: {},
  },
  recordTypes: [],
  setVariable: () => {},
};
const extension = { usePageScope: () => scope };

const registry = createRegistry();
registerStandardBlocks(registry);
beforeAll(async () => {
  const definition = registry.get('print.button');
  if (definition) await loadBlock(definition);
});

type State = Parameters<typeof printOutput>[1];
let host: HTMLElement;
let root: Root;
let assign: ReturnType<typeof vi.fn<(url: string | URL) => void>>;
/** Every call that reached the link, by its path. */
let sent: [string, unknown][];
/** What the server answers; a test changes it while the block is on the page. */
let server: { state: State; refuse: Partial<Record<string, FakeApiError>> };

beforeEach(() => {
  vi.useFakeTimers();
  assign = vi.fn<(url: string | URL) => void>();
  vi.spyOn(window.location, 'assign').mockImplementation(assign);
  sent = [];
  server = { state: 'queued', refuse: {} };
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const calls = (name: string) => sent.filter(([path]) => path === `print.${name}`);
const dialog = () => document.querySelector('[role="dialog"]');
const says = (role: 'status' | 'alert') => dialog()?.querySelector(`[role="${role}"]`)?.textContent;
const trigger = () =>
  host.querySelector<HTMLButtonElement>('[data-slot="print-button-block"] button');
const inDialog = (name: string) =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);

async function press(el: HTMLElement | null | undefined) {
  if (!el) throw new Error('press: no element');
  await act(async () => {
    el.focus();
    el.click();
  });
  await flush();
}

async function open() {
  let made = 0;
  const client = createORPCClient({
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.');
      sent.push([name, input]);
      const refused = server.refuse[name];
      if (refused) throw refused;
      const { outputId } = (input ?? {}) as { outputId: string };
      switch (name) {
        case 'print.templates':
          return { templates: [{ pageId: TEMPLATE, title: 'Offer' }] };
        case 'print.render':
          return { outputId: `o${++made}` };
        case 'print.outputGet':
          return printOutput(outputId, server.state);
        case 'print.outputDownload':
          return { url: `https://files.example.test/${outputId}.pdf` };
        default:
          throw new FakeApiError('NOT_FOUND');
      }
    },
  }) as unknown as { print: RuntimeApi['print'] };
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'print.templates'] }));
  const api = { ...fake.api, print: client.print } as unknown as RuntimeApi;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider
          api={api}
          queryClient={createRuntimeQueryClient()}
          extension={extension}
        >
          <BlockBoundary
            node={{
              id: '0190a2c4-0000-7000-8000-0000000000c1',
              type: 'print.button',
              v: 1,
              settings: { typeId: TYPE, recordId: { var: 'page.item' } },
            }}
            registry={registry}
            emit={() => {}}
          />
        </RuntimeDataProvider>
      </I18nextProvider>,
    );
  });
  for (let i = 0; i < 5; i++) await flush();
}

it('asks for the file of the record, follows it and opens it once', async () => {
  await open();
  expect(calls('templates')).toEqual([['print.templates', { typeId: TYPE }]]);
  await press(trigger());
  expect(calls('render')).toEqual([
    [
      'print.render',
      { pageId: TEMPLATE, recordId: RECORD, lang: 'en', timeZone: browserTimeZone() },
    ],
  ]);
  expect(says('status')).toBe('Waiting');
  server.state = 'running';
  await tick(1_000);
  expect(says('status')).toBe('Being made');
  expect(calls('outputDownload')).toEqual([]);
  server.state = 'done';
  await tick(1_000);
  expect(says('status')).toBe('Ready');
  expect(calls('outputDownload')).toEqual([['print.outputDownload', { outputId: 'o1' }]]);
  const asked = calls('outputGet').length;
  await tick(150_000);
  expect(says('status')).toBe('Ready');
  expect(calls('outputGet')).toHaveLength(asked);
  expect(assign).toHaveBeenCalledExactlyOnceWith('https://files.example.test/o1.pdf');
});

it('asks nothing more after it was closed, and a second press makes a second file', async () => {
  await open();
  await press(trigger());
  await tick(2_000);
  await press(inDialog('Close'));
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(trigger());
  const asked = calls('outputGet').length;
  server.state = 'done';
  await tick(150_000);
  expect(calls('outputGet')).toHaveLength(asked);
  expect(assign).not.toHaveBeenCalled();
  await press(trigger());
  expect(says('status')).toBe('Ready');
  expect(assign).toHaveBeenCalledExactlyOnceWith('https://files.example.test/o2.pdf');
});

it('gives up after two minutes, and "Try again" follows a new file', async () => {
  await open();
  server.state = 'running';
  await press(trigger());
  await tick(120_000);
  expect(says('alert')).toBe('Making the document took too long. Try again.');
  server.state = 'done';
  await press(inDialog('Try again'));
  expect(says('alert')).toBe('');
  expect(says('status')).toBe('Ready');
  expect(calls('render')).toHaveLength(2);
  expect(assign).toHaveBeenCalledExactlyOnceWith('https://files.example.test/o2.pdf');
});

it('says why the server refused the request or the download', async () => {
  server.refuse['print.render'] = new FakeApiError('VALIDATION', {
    issues: [{ path: 'pageId', code: 'too_many' }],
  });
  await open();
  await press(trigger());
  expect(says('alert')).toBe('Too many documents are waiting. Try again later.');
  expect(calls('outputGet')).toEqual([]);
  server.refuse = {
    'print.outputDownload': new FakeApiError('VALIDATION', {
      issues: [{ path: 'outputId', code: 'print_stale' }],
    }),
  };
  server.state = 'done';
  await press(inDialog('Try again'));
  expect(says('alert')).toBe('The record changed while the document was being made. Try again.');
  server.refuse = { 'print.render': new FakeApiError('FORBIDDEN') };
  await press(inDialog('Try again'));
  expect(says('alert')).toBe('You may not export this record.');
  expect(inDialog('Try again')).toBeUndefined();
  expect(assign).not.toHaveBeenCalled();
});
