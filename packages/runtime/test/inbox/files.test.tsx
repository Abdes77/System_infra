// The files of a message (spec QU17.13): asked for once per message, and a fresh link at each press.
import type { InboxFile, InboxFilesState } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flush, tick } from '../data/helpers.tsx';
import { fieldIdOf } from '../mount-block.tsx';
import { mountInbox } from './mount-inbox.tsx';
import { createStandIn, MESSAGE_TYPE } from './stand-in.ts';

let mounted: { unmount(): Promise<void> } | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T09:00:00.000Z') });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

const file = (id: string, over: Partial<InboxFile> = {}): InboxFile => ({
  id,
  name: `${id}.png`,
  size: 10,
  contentType: 'image/png',
  status: 'clean',
  createdAt: '2026-12-23T08:00:00.000Z',
  ...over,
});

function setUp(...files: InboxFile[]) {
  const s = createStandIn();
  const conversation = s.addConversation(s.addLead('Ada'), 'email');
  const message = s.addMessage(conversation, { files });
  const open = async (
    options: Parameters<typeof mountInbox>[2] = {},
    id: string | null = message,
  ) => {
    const m = await mountInbox(
      s,
      (inbox) => ({ inbox, state: inbox.useFiles?.(id) as InboxFilesState }),
      options,
    );
    mounted = m;
    return m;
  };
  return { s, message, open };
}
const WHERE = { typeId: MESSAGE_TYPE, fieldId: fieldIdOf('inbox_message', 'attachments') };

it('the files of a message are asked for once, also after leaving and coming back', async () => {
  const { s, message, open } = setUp(file('a'), file('b', { status: 'infected' }));
  let second: InboxFilesState | undefined;
  const m = await open({
    beside: (inbox) => {
      second = inbox.useFiles?.(message);
    },
  });
  expect(m.now().state).toMatchObject({ status: 'success', error: null });
  expect(m.now().state.files.map((f) => f.id)).toEqual(['a', 'b']);
  expect(second?.files).toBe(m.now().state.files);
  await tick(65_000);
  await m.unmount();
  await open({ client: m.client });
  expect(s.calls).toMatchObject([
    { procedure: 'files.info', input: { ...WHERE, recordId: message } },
  ]);
});

it('one that is still being checked is asked for again on the next opening and by `refetch`', async () => {
  const { s, message, open } = setUp(file('a', { status: 'scanning' }));
  const m = await open();
  const stored = s.message(message) as { files: InboxFile[] };
  stored.files = [file('a')];
  m.now().state.refetch();
  await flush();
  expect(m.now().state.files[0]?.status).toBe('clean');
  stored.files = [file('a', { status: 'scanning' })];
  m.now().state.refetch();
  await flush();
  await m.unmount();
  await open({ client: m.client });
  expect(s.count('files.info')).toBe(4);
});

it('no message and a hidden field ask nothing', async () => {
  const { s, open } = setUp(file('a'));
  const none = await open({}, null);
  expect(none.now().state).toMatchObject({ status: 'success', files: [] });
  await none.unmount();
  const hidden = await open({ access: { inbox_message: { hide: ['attachments'] } } });
  expect(hidden.now().state.files).toEqual([]);
  await expect(hidden.now().inbox.fileLink?.('m', 'a')).rejects.toMatchObject({
    refusal: 'NOT_FOUND',
  });
  expect(s.count()).toBe(0);
});

it('a failed read says so and can be asked for again', async () => {
  const { s, open } = setUp(file('a'));
  s.refuseNext('files.info', 'SERVICE_UNAVAILABLE');
  const m = await open();
  expect(m.now().state).toMatchObject({
    status: 'error',
    files: [],
    error: { refusal: 'SERVICE_UNAVAILABLE' },
  });
  m.now().state.refetch();
  await flush();
  expect(m.now().state.files).toHaveLength(1);
});

it('a link is a new one each time, and none is kept', async () => {
  const { s, message, open } = setUp(file('a'), file('s', { status: 'scanning' }));
  const m = await open();
  s.forget();
  const link = (id: string, inline?: boolean) => m.now().inbox.fileLink?.(message, id, inline);
  const [first, second] = [await link('a'), await link('a', true)];
  expect(first).toEqual({ url: expect.stringContaining('/a?') });
  expect(second?.url).not.toBe(first?.url);
  expect(s.calls.map((c) => c.input)).toEqual([
    { ...WHERE, recordId: message, fileId: 'a' },
    { ...WHERE, recordId: message, fileId: 'a', inline: true },
  ]);
  const cached = JSON.stringify(
    m.client
      .getQueryCache()
      .getAll()
      .map((q) => q.state.data),
  );
  expect(cached).not.toContain('files.example.test');
  await expect(link('s')).rejects.toMatchObject({ code: 'CONFLICT', refusal: 'file_not_ready' });
});
