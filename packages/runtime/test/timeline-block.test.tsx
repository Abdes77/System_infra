// The timeline block on the real runtime and the real oRPC client over a faked link: answering,
// changing and deleting a comment, whose optimistic change stands in the list before the server
// answers. What is sent, what shows meanwhile, and where the focus is afterwards.
import {
  BlockBoundary,
  createRegistry,
  loadBlock,
  type PageScope,
  registerStandardBlocks,
  type TimelineEntry,
} from '@erp/blocks';
import type { ResolvedRecordType } from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createORPCClient } from '../../../apps/client/node_modules/@orpc/client/dist/index.mjs';
import { i18n } from '../../blocks/test/contract/helpers.tsx';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../src/index.ts';
import {
  comment,
  type Deferred,
  deferred,
  FakeApiError,
  fakeApi,
  fakeComments,
  flush,
  meOf,
  tick,
} from './data/helpers.tsx';

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const RECORD = '0190a2c4-0000-7000-8000-000000000007';
const type = {
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  fields: [],
  access: {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
  },
} as unknown as ResolvedRecordType;
const scope: PageScope = {
  pageId: '0190a2c4-0000-7000-8000-0000000000aa',
  scope: {
    user: { id: 'u1' },
    now: '2026-12-11T00:00:00.000Z',
    page: { item: RECORD },
    vars: {},
  },
  recordTypes: [type],
  setVariable: () => {},
};
const extension = { usePageScope: () => scope };

const registry = createRegistry();
registerStandardBlocks(registry);
beforeAll(async () => {
  const definition = registry.get('timeline');
  if (definition) await loadBlock(definition);
  // Loaded when a timeline is first read, which takes the machine's time and not the test's clock.
  await import('../src/data/timeline/writes.ts');
});
let host: HTMLElement;
let root: Root;
beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const at = (hour: number) => `2026-12-10T0${hour}:00:00.000000Z`;
const mine = { mine: true, author: { id: 'u1', name: 'A' } };
const feed = (): TimelineEntry[] => [
  comment('mine', at(9), mine),
  comment('theirs', at(8)),
  comment('older', at(7)),
];

/** Mounts the block; `held` keeps the next answers to a write until it is resolved. */
async function open(entries = feed()) {
  const sent: [string, unknown][] = [];
  const served = fakeComments(entries).comments as unknown as Record<
    string,
    (input: unknown) => Promise<unknown>
  >;
  const wait: { held?: Deferred<void> } = {};
  const client = createORPCClient({
    async call([group, name]: readonly string[], input: unknown) {
      const serve = group === 'comments' && name ? served[name] : undefined;
      if (!serve) throw new FakeApiError('NOT_FOUND');
      if (name !== 'list') {
        sent.push([`${group}.${name}`, input]);
        await wait.held?.promise;
      }
      return serve(input);
    },
  }) as unknown as { comments: unknown };
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'records.comments'] }));
  const api = { ...fake.api, comments: client.comments } as unknown as RuntimeApi;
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
              id: '0190a2c4-0000-7000-8000-0000000000b9',
              type: 'timeline',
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
  return { sent, entries, wait };
}

const q = <E extends Element = HTMLElement>(selector: string) =>
  document.querySelector<E>(selector);
const entry = (id: string) => q(`[data-entry-id="${id}"]`);
const reply = (id: string) => q(`[data-slot="timeline-reply"][data-comment="${id}"]`);
const menu = (id: string) => q(`[data-slot="timeline-menu"][data-comment="${id}"]`);
const field = () => q<HTMLTextAreaElement>('[data-slot="timeline-editor"] textarea');
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent);
const button = (text: string) =>
  [...document.querySelectorAll('[data-slot="timeline-editor"] button, [role="dialog"] button')]
    // The last one: a dialog stands behind the block in the document.
    .findLast((b) => b.textContent === text) as HTMLButtonElement;

async function press(target: HTMLElement | null) {
  if (!target) throw new Error('press: no button');
  await act(async () => {
    target.focus();
    target.click();
  });
  await flush();
}
async function key(name: string, on: Element | null) {
  await act(async () => {
    on?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  });
  await flush();
}
async function choose(id: string, item: string) {
  act(() => menu(id)?.focus());
  await key('Enter', menu(id));
  const target = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (i) => i.textContent === item,
  );
  act(() => target?.focus());
  await key('Enter', target ?? null);
}
async function type_(value: string) {
  const area = field() as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(area, value);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

it('changes a comment: the editor stays while it runs, then the focus is on the menu', async () => {
  const { sent, wait } = await open();
  await choose('mine', 'Edit');
  await type_('Better');
  wait.held = deferred();
  await press(button('Save'));
  expect(sent).toEqual([['comments.edit', { id: 'mine', body: 'Better' }]]);
  expect(field()?.readOnly).toBe(true);
  await act(async () => wait.held?.resolve());
  await flush();
  expect(field()).toBeNull();
  expect(entry('mine')?.textContent).toContain('Better');
  expect(document.activeElement).toBe(menu('mine'));
});

it('answers a comment: the reply stands under it, then the focus is on "Reply"', async () => {
  const { sent } = await open();
  await press(reply('theirs'));
  await type_('Sure');
  await press(button('Post reply'));
  await flush();
  expect(sent).toEqual([
    [
      'comments.create',
      {
        typeId: TYPE,
        recordId: RECORD,
        body: 'Sure',
        parentId: 'theirs',
        commandId: expect.any(String),
      },
    ],
  ]);
  expect(entry('theirs')?.querySelector('[data-slot="timeline-replies"]')?.textContent).toContain(
    'Sure',
  );
  expect(field()).toBeNull();
  expect(document.activeElement).toBe(reply('theirs'));
});

it('deletes a comment, and takes a refused delete back with the reason in the dialog', async () => {
  const { sent, wait } = await open();
  await choose('mine', 'Delete');
  wait.held = deferred();
  await press(button('Delete'));
  // Gone at once; the question stays until the answer.
  expect(entry('mine')).toBeNull();
  expect(q('[role="dialog"]')).not.toBeNull();
  await act(async () => wait.held?.reject(new FakeApiError('INTERNAL')));
  await flush();
  expect(entry('mine')).not.toBeNull();
  expect(alerts()).toEqual(['The comment could not be deleted.']);
  delete wait.held;
  await press(button('Delete'));
  await flush();
  expect(sent).toEqual([
    ['comments.remove', { id: 'mine' }],
    ['comments.remove', { id: 'mine' }],
  ]);
  expect(q('[role="dialog"]')).toBeNull();
  expect(entry('mine')).toBeNull();
  expect(document.activeElement).toBe(entry('theirs'));
});

it('keeps what is typed when somebody else deletes the comment meanwhile', async () => {
  const { entries } = await open();
  await choose('mine', 'Edit');
  await type_('Still here');
  entries.shift();
  await tick(30_000);
  expect(entry('mine')?.textContent).toContain('This comment was deleted');
  await press(button('Save'));
  await flush();
  expect(alerts()).toEqual(['This comment no longer exists.']);
  expect(field()?.value).toBe('Still here');
  await press(button('Cancel'));
  expect(entry('mine')).toBeNull();
  expect(document.activeElement).toBe(entry('theirs'));
});
