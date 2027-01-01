// Deleting a record from its page. The test runtime does what the real one does: it takes the row
// out before the server answers and puts it back after a refusal. The call goes through the real
// API client over a faked link, so a call that sends nothing is seen.
import type { BlockNode } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { act, useSyncExternalStore } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createORPCClient } from '../../../../apps/client/node_modules/@orpc/client/dist/index.mjs';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  registerStandardBlocks,
} from '../../src';
import { detailBlock } from '../../src/blocks/detail/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, formRuntime, formType, row, TITLE, TYPE, wait } from '../form/helpers.tsx';

const NODE = '0190a2c4-0000-7000-8000-0000000000b5';
const ITEM = row(7);
const settings = {
  typeId: TYPE,
  recordId: { var: 'page.item' },
  sections: [{ fields: [TITLE] }],
  showDelete: true,
};

class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly data?: { reason?: string; current?: RecordRow },
  ) {
    super(code);
  }
}

let view: Mounted;
let registry: BlockRegistry;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;
let removes: unknown[];
/** What the link does with the pending `records.remove`. */
let answer: { done(): void; fail(error: unknown): void };
/** What the block's record query holds. */
let cache: { status: 'success' | 'error'; row: RecordRow | null };
const listeners = new Set<() => void>();
/** The ids `useRecord` was asked for. */
let reads: (string | null)[];
let reread: ReturnType<typeof vi.fn<() => void>>;

function put(next: typeof cache) {
  cache = next;
  for (const listener of listeners) listener();
}

interface Client {
  records: { remove(input: unknown): Promise<unknown> };
}
const client = createORPCClient({
  async call(path: readonly string[], input: unknown) {
    if (path.join('.') !== 'records.remove') throw new Error(`no fake for ${path.join('.')}`);
    removes.push(input);
    return new Promise((resolve, reject) => {
      answer = { done: () => resolve({ id: ITEM.id }), fail: reject };
    });
  },
}) as unknown as Client;

beforeAll(async () => {
  await detailBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  emit = vi.fn();
  removes = [];
  reads = [];
  reread = vi.fn();
  cache = { status: 'success', row: ITEM };
});
afterEach(() => {
  view.unmount();
  listeners.clear();
  vi.restoreAllMocks();
});

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const block = () => q('[data-slot="detail-block"]');
const dialog = () => q('[data-slot="detail-delete-dialog"]');
const opener = () => q<HTMLButtonElement>('[data-slot="detail-delete"]');
const confirm = () => q<HTMLButtonElement>('[data-slot="detail-delete-confirm"]');
const cancel = () => q<HTMLButtonElement>('[data-slot="detail-delete-cancel"]');
const refusal = () => q('[data-slot="detail-delete-refused"]')?.textContent;

async function until(check: () => unknown) {
  for (let i = 0; i < 300 && !check(); i++) await act(() => wait(10));
  expect(check()).toBeTruthy();
}

async function show(options: { allow?: boolean; settings?: Record<string, unknown> } = {}) {
  const base = formType();
  const type = { ...base, access: { ...base.access, delete: { allow: options.allow ?? true } } };
  const { runtime } = formRuntime({ type });
  const actions = runtime.useAction();
  runtime.useRecord = (_typeId, id) => {
    reads.push(id);
    const held = useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () => cache,
    );
    return { ...held, row: id ? held.row : null, error: null, refetch: reread };
  };
  const removing = {
    ...actions,
    async removeRecord(typeId: string, id: string, expectedVersion: number) {
      const before = cache;
      put({ status: 'success', row: null });
      try {
        await client.records.remove({ typeId, id, expectedVersion });
      } catch (error) {
        const { code = 'UNKNOWN', data } = error as Partial<ApiError>;
        // As the runtime: the row comes back (or the newer one of a conflict); without a
        // connection the re-read fails too.
        put({
          status: code === 'UNKNOWN' ? 'error' : 'success',
          row: data?.current ?? before.row,
        });
        throw Object.assign(new Error(code), { code, reason: data?.reason });
      }
    },
  };
  runtime.useAction = () => removing;
  const node = { id: NODE, type: 'detail', v: 1, settings: options.settings ?? settings };
  await view.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary registry={registry} node={node as BlockNode} emit={emit} />
    </BlockRuntimeContext.Provider>,
  );
  await until(() => block()?.textContent?.includes('Item 7'));
}

/** Opens the dialog and presses its "Delete"; the server has not answered yet. */
async function start() {
  await click(opener());
  await click(confirm());
  await until(() => removes.length === 1);
}

describe('detail block: delete', () => {
  it('offers nothing without the right or without the setting', async () => {
    await show({ allow: false });
    expect(opener()).toBeNull();
    view.unmount();
    view = mount();
    const { showDelete: _, ...without } = settings;
    await show({ settings: without });
    expect(opener()).toBeNull();
  });

  it('asks first; cancel sends nothing and gives the focus back to the button', async () => {
    await show();
    opener()?.focus();
    await click(opener());
    expect(dialog()?.textContent).toContain('Delete Item 7?');
    expect(dialog()?.textContent).toContain('This cannot be undone here.');
    await click(cancel());
    await until(() => !dialog() && document.activeElement === opener());
    expect(removes).toEqual([]);
  });

  it('sends the version shown, shows no "not found" while it runs, then says it is deleted', async () => {
    await show();
    await start();
    expect(removes).toEqual([
      expect.objectContaining({ typeId: TYPE, id: ITEM.id, expectedVersion: 3 }),
    ]);
    await act(() => wait(50));
    expect(block()?.textContent).toContain('Item 7');
    expect(document.body.textContent).not.toContain('does not exist');
    expect(confirm()?.disabled).toBe(true);
    expect(confirm()?.textContent).toBe('Deleting…');
    expect(cancel()?.disabled).toBe(true);
    // Both buttons are off: the focus is on the dialog, so Tab does not leave it.
    expect(document.activeElement).toBe(dialog());
    expect(emit).not.toHaveBeenCalled();

    await act(async () => answer.done());
    await until(() => block()?.textContent === 'Deleted.');
    expect(q('[role="status"]')?.textContent).toBe('Deleted.');
    expect(document.activeElement).toBe(q('[role="status"]'));
    expect(dialog()).toBeNull();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'deleted',
      expect.objectContaining({ id: ITEM.id, version: 3, [TITLE]: 'Item 7' }),
    );
    // The record is asked for no more.
    expect(reads.at(-1)).toBeNull();
    expect(document.body.textContent).not.toContain('does not exist');
  });

  it('keeps the dialog open when other records point at this one', async () => {
    await show();
    await start();
    await act(async () => answer.fail(new ApiError('CONFLICT', { reason: 'referenced' })));
    await until(refusal);
    expect(refusal()).toBe('Other records still point at this one, so it cannot be deleted.');
    expect(confirm()?.disabled).toBe(true);
    expect(document.activeElement).toBe(cancel());
    expect(block()?.textContent).toContain('Item 7');
    expect(emit).not.toHaveBeenCalled();
    expect(reread).not.toHaveBeenCalled();
  });

  it('says that the record changed, reads it again and deletes the new one next time', async () => {
    await show();
    await start();
    const newer = { ...ITEM, version: 4, values: { ...ITEM.values, [TITLE]: 'Item 7 changed' } };
    await act(async () => answer.fail(new ApiError('CONFLICT', { current: newer })));
    await until(refusal);
    expect(refusal()).toBe('The record changed. Look at it again before you delete it.');
    expect(reread).toHaveBeenCalledTimes(1);
    expect(confirm()?.disabled).toBe(true);
    await click(cancel());
    await until(() => !dialog() && block()?.textContent?.includes('Item 7 changed'));
    await click(opener());
    await click(confirm());
    await until(() => removes.length === 2);
    expect(removes[1]).toMatchObject({ expectedVersion: 4 });
  });

  it.each([
    ['FORBIDDEN', 'You may not delete this record.', true],
    ['NOT_FOUND', 'This record does not exist any more, or you may not see it.', true],
    ['INTERNAL_SERVER_ERROR', 'The record could not be deleted. Try again.', false],
  ])('keeps the dialog open after %s with its own text', async (code, text, off) => {
    await show();
    await start();
    await act(async () => answer.fail(new ApiError(code)));
    await until(refusal);
    expect(refusal()).toBe(text);
    expect(dialog()).not.toBeNull();
    expect(confirm()?.disabled).toBe(off);
    expect(block()?.textContent).toContain('Item 7');
  });

  it('keeps the dialog open after a lost connection, and a second try is possible', async () => {
    await show();
    await start();
    // What `fetch` throws on a network failure.
    await act(async () => answer.fail(new TypeError('Failed to fetch')));
    await until(refusal);
    expect(refusal()).toBe('No answer from the server. Check the connection and try again.');
    expect(confirm()?.disabled).toBe(false);
    expect(block()?.textContent).toContain('Item 7');
    await click(confirm());
    await until(() => removes.length === 2);
    await act(async () => answer.done());
    await until(() => block()?.textContent === 'Deleted.');
  });

  it('says that the delete waits when the connection goes while it runs', async () => {
    await show();
    await start();
    const waiting = () => q('[data-slot="detail-delete-waiting"]')?.textContent;
    expect(waiting()).toBeUndefined();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await act(async () => window.dispatchEvent(new Event('offline')));
    expect(waiting()).toBe(
      'No connection. The record is deleted as soon as the connection is back.',
    );
    online.mockReturnValue(true);
    await act(async () => window.dispatchEvent(new Event('online')));
    expect(waiting()).toBeUndefined();
    await act(async () => answer.done());
    await until(() => block()?.textContent === 'Deleted.');
  });

  it('says at once that there is no connection when the device is offline', async () => {
    await show();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await click(opener());
    await click(confirm());
    expect(refusal()).toBe('No answer from the server. Check the connection and try again.');
    expect(removes).toEqual([]);
  });
});
