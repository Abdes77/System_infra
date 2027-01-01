// The test channel of the Channels page (TUI18S05): the form that adds one and makes its signing
// secret, and the console that writes to the company as a customer would and shows the answer.
// The API is faked at the client's link; everything above it is real.
import { readFileSync } from 'node:fs';
import { beginRest, endRest } from '@erp/runtime';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, onAppEvent, queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { ChannelsPage, loadData } from '../../src/views/settings/inbox-setup/channels-page';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  describedBy,
  en,
  fake,
  hasButton,
  held,
  invalid,
  meOf,
  mount,
  press,
  refusal,
  settle,
  type,
  unmount,
} from './harness';

vi.mock('@orpc/client/fetch', () => import('./harness'));

const words = en.channels;
const form = words.test.form;
const talk = words.test.console;
const FEATURES = ['core', 'inbox.core', 'inbox.test'];

const channel = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  kind: 'test',
  name: 'Demo',
  status: 'active',
  externalId: 'demo',
  connectionId: null,
  settings: {},
  secretNames: ['secret'],
  lastOkAt: null,
  lastErrorCode: null as string | null,
  aiMode: 'off',
  version: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});

const BINDINGS = {
  inbox_conversation: { typeId: 't-conversation', fields: {} },
  inbox_message: {
    typeId: 't-message',
    fields: { conversation: 'f-conv', author: 'f-author', body: 'f-body', sent_at: 'f-sent' },
  },
  lead: { typeId: 't-lead', fields: {} },
};
const readable = (...ids: string[]) => ({
  version: 1,
  config: { recordTypes: ids.map((id) => ({ id, access: { read: { allow: true } } })) },
});
const ALL_TYPES = ['t-conversation', 't-message', 't-lead'];

const record = (id: string, values: Record<string, unknown>) => ({ id, values });
const message = (id: string, author: string, body: string, state = 'stored') => ({
  row: record(id, { 'f-author': author, 'f-body': body, 'f-sent': '2026-12-02T09:30:00.000Z' }),
  conversationId: 'conv-1',
  channel: 'test',
  deliveryState: { state },
});

let channels: ReturnType<typeof channel>[];
let runtime: Awaited<ReturnType<typeof mount>>['runtime'];
let visibility: DocumentVisibilityState;
/** How many reads of the record find nothing before it is there. */
let missing: number;
let messages: ReturnType<typeof message>[];

async function open(me: Record<string, unknown> = {}) {
  const who = meOf({ features: FEATURES, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, SETUP_PAGES[0]);
  const page = await mount(<ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />);
  runtime = page.runtime;
  return page.host;
}

const drawer = () => document.querySelector<HTMLElement>('[role="dialog"]');
const inDrawer = <T extends Element = HTMLInputElement>(selector: string): T => {
  const found = drawer()?.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector} in the drawer`);
  return found;
};
const slot = (name: string) =>
  drawer()?.querySelector<HTMLElement>(`[data-slot="${name}"]`) ?? null;
const field = (name: string) => inDrawer(`[data-field="${name}"]`);
const textArea = () => inDrawer<HTMLTextAreaElement>('[data-field="text"]');
const typeText = async (value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(textArea(), value);
    textArea().dispatchEvent(new Event('input', { bubbles: true }));
  });
};
async function pressAndSettle(target: HTMLButtonElement, times = 1) {
  await press(target, times);
  await settle();
}
const openAdd = async () => {
  await pressAndSettle(button(words.list.add));
  await pressAndSettle(inDrawer<HTMLButtonElement>('[data-kind="test"]'));
};
const openEdit = async () => pressAndSettle(button(`${words.list.actions.edit}: Demo`));
const openConsole = async () => pressAndSettle(button(`${words.list.actions.console}: Demo`));
const fillNew = async () => {
  await type(field('name'), 'Demo');
  await type(field('label'), 'demo');
};
const sent = (name: string) => callsOf(name).map((c) => c.input as Record<string, unknown>);
const secretOf = (input: Record<string, unknown> | undefined) =>
  (input as { secrets: { secret: string } }).secrets.secret;
const cachedMutations = () =>
  JSON.stringify(
    [queryClient, runtime].flatMap((c) =>
      c
        .getMutationCache()
        .getAll()
        .map((m) => m.state.variables),
    ),
  );
const write = async (from = 'Kim', text = 'Hello there') => {
  await type(field('from'), from);
  await typeText(text);
};
/** Lets the fake clock run, with everything that falls due in it. */
const wait = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
/** Lets what is on its way be answered, and what the answer asks for in turn. */
const answered = async () => {
  await wait(20);
  await wait(20);
};
/** Sends what is written, on the fake clock. */
const send = async () => {
  vi.useFakeTimers();
  await press(button(talk.send));
  await answered();
};
const show = async (state: DocumentVisibilityState) => {
  visibility = state;
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
};
const reads = () => callsOf('records.get').length;
const lists = () => callsOf('inbox.messages.list').length;
const lines = () =>
  [...(drawer()?.querySelectorAll('[data-message]') ?? [])].map((li) => [
    li.querySelector('[data-slot="message-who"]')?.textContent,
    li.querySelector('p:last-child')?.textContent,
  ]);

beforeEach(() => {
  queryClient.clear();
  channels = [channel()];
  visibility = 'visible';
  missing = 0;
  messages = [message('m1', 'customer', 'Hello there')];
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  fake.answers['me.get'] = () => meOf();
  fake.answers['config.resolved'] = () => readable(...ALL_TYPES);
  fake.answers['inbox.settings.get'] = () => ({ bound: true, bindings: BINDINGS, issues: [] });
  fake.answers['inbox.channels.list'] = () => ({ items: channels });
  fake.answers['inbox.channels.create'] = () => {
    const made = channel();
    channels = [made];
    return made;
  };
  fake.answers['inbox.channels.update'] = () => {
    channels = [channel({ version: (channels[0]?.version ?? 0) + 1 })];
    return channels[0];
  };
  fake.answers['inbox.test.receive'] = () => ({ messageId: 'm1' });
  fake.answers['records.get'] = () => {
    if (missing > 0) {
      missing -= 1;
      return null;
    }
    return record('m1', { 'f-conv': 'conv-1' });
  };
  // Newest first, as the server lists them.
  fake.answers['inbox.messages.list'] = () => ({
    items: [...messages].reverse(),
    nextCursor: null,
  });
});
afterEach(async () => {
  vi.useRealTimers();
  await unmount();
  queryClient.clear();
  vi.restoreAllMocks();
});

describe('adding a test channel', () => {
  const bytes = Uint8Array.from({ length: 32 }, (_, i) => i * 8 + 3);
  const expected = Buffer.from(bytes).toString('base64url');

  it('sends a secret of 32 random bytes, shows it once and drops it on closing', async () => {
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((into) => {
      (into as Uint8Array).set(bytes);
      return into;
    });
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
    channels = [];
    await open();
    await openAdd();
    await fillNew();
    expect(document.body.textContent).not.toContain(expected);
    await pressAndSettle(button(form.add), 2);

    expect(new Set(random.mock.calls.map(([into]) => (into as Uint8Array).length))).toEqual(
      new Set([32]),
    );
    expect(sent('inbox.channels.create')).toStrictEqual([
      { kind: 'test', name: 'Demo', externalId: 'demo', secrets: { secret: expected } },
    ]);
    expect(slot('secret-value')?.textContent).toBe(expected);
    expect(drawer()?.textContent).toContain(form.secretOnce);
    expect(document.activeElement).toBe(slot('new-secret'));
    expect(hasButton(en.common.cancel)).toBe(false);

    await pressAndSettle(button(form.copySecret));
    expect(copied).toEqual([expected]);

    await pressAndSettle(button(form.done));
    expect(drawer()).toBeNull();
    expect(sent('inbox.channels.create')).toHaveLength(1);
    expect(sent('inbox.channels.update')).toEqual([]);
    expect(document.body.innerHTML).not.toContain(expected);
    expect(cachedMutations()).not.toContain(expected);
    expect(document.activeElement).toBe(button(words.list.add));
    await openEdit();
    expect(document.body.innerHTML).not.toContain(expected);
  });

  it('sends the name and the label without the spaces around them', async () => {
    channels = [];
    await open();
    await openAdd();
    await type(field('name'), ' Demo ');
    await type(field('label'), ' demo ');
    await pressAndSettle(button(form.add));
    expect(sent('inbox.channels.create')[0]).toMatchObject({ name: 'Demo', externalId: 'demo' });
  });

  it('names the longest channel name the server takes', () => {
    const store = readFileSync('packages/server/src/inbox/channels/store.ts', 'utf8');
    const max = /MAX_NAME_LENGTH = (\d+);/.exec(store)?.[1];
    expect(max).toBeDefined();
    expect(words.errors.invalid_name).toContain(`at most ${max} characters`);
  });

  it('makes another secret each time, in the letters of base64url', async () => {
    channels = [];
    await open();
    for (let i = 0; i < 2; i++) {
      await openAdd();
      await fillNew();
      await pressAndSettle(button(form.add));
      await pressAndSettle(button(form.done));
    }
    const [first, second] = sent('inbox.channels.create').map(secretOf);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
  });

  it('shows no secret when the channel was not made', async () => {
    channels = [];
    fake.answers['inbox.channels.create'] = () => {
      throw refusal();
    };
    await open();
    await openAdd();
    await fillNew();
    await pressAndSettle(button(form.add));
    expect(slot('new-secret')).toBeNull();
    expect(drawer()?.textContent).toContain(words.noAnswer);
    expect(document.body.innerHTML).not.toContain(secretOf(sent('inbox.channels.create')[0]));
    await pressAndSettle(button(en.common.cancel));
    expect(cachedMutations()).not.toContain('secrets');
  });

  it.each([
    ['name', 'invalid_name', words.errors.invalid_name],
    ['externalId', 'invalid_external_id', words.errorsAt.test_externalId.invalid_external_id],
    ['externalId', 'inbox_route_taken', words.errorsAt.test_externalId.inbox_route_taken],
    ['secrets.secret', 'secret_required', words.errorsAt.secrets_secret.secret_required],
    ['secrets.secret', 'secret_invalid', words.errorsAt.secrets_secret.secret_invalid],
    ['secrets', 'secrets_unavailable', words.errors.secrets_unavailable],
    ['kind', 'inbox_channel_limit', words.errors.inbox_channel_limit],
    ['kind', 'feature_off', words.errors.feature_off],
    ['inbox', 'inbox_not_bound', words.errors.inbox_not_bound],
  ])('says the refusal %s %s in words and keeps what was typed', async (path, code, text) => {
    channels = [];
    fake.answers['inbox.channels.create'] = () => {
      throw invalid({ path, code });
    };
    await open();
    await openAdd();
    await fillNew();
    await pressAndSettle(button(form.add));
    expect(drawer()?.textContent).toContain(text);
    expect(drawer()?.textContent).not.toContain('server text');
    expect(field('name').value).toBe('Demo');
    expect(field('label').value).toBe('demo');
  });
});

describe('editing a test channel', () => {
  it('saves the name alone', async () => {
    await open();
    await openEdit();
    expect(drawer()?.textContent).toContain(form.labelFixed);
    await type(field('name'), 'Trial');
    await pressAndSettle(button(form.save));
    expect(sent('inbox.channels.update')).toStrictEqual([
      { id: 'c1', expectedVersion: 3, name: 'Trial' },
    ]);
    expect(drawer()).toBeNull();
  });

  it.each(['Demo', ' Demo '])('sends nothing and closes when nothing changed: "%s"', async (as) => {
    await open();
    await openEdit();
    await type(field('name'), as);
    await pressAndSettle(button(form.save));
    expect(sent('inbox.channels.update')).toEqual([]);
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(button(`${words.list.actions.edit}: Demo`));
  });

  it('counts the name it opened with as a change once a conflict read another', async () => {
    fake.answers['inbox.channels.update'] = () => {
      channels = [channel({ version: 9, name: 'Theirs' })];
      throw refusal('CONFLICT');
    };
    await open();
    await openEdit();
    await type(field('name'), 'Mine');
    await pressAndSettle(button(form.save));
    await type(field('name'), 'Demo');
    await pressAndSettle(button(form.save));
    expect(sent('inbox.channels.update')[1]).toEqual({
      id: 'c1',
      expectedVersion: 9,
      name: 'Demo',
    });
  });

  it('sends nothing more after a new secret when the name is the same', async () => {
    await open();
    await openEdit();
    await pressAndSettle(button(form.renew));
    await pressAndSettle(button(form.save));
    expect(sent('inbox.channels.update')).toHaveLength(1);
    expect(sent('inbox.channels.update')[0]).not.toHaveProperty('name');
    expect(drawer()).toBeNull();
  });

  it('makes a new secret, keeps what was typed and saves against the new version', async () => {
    await open();
    await openEdit();
    await type(field('name'), 'Trial');
    await pressAndSettle(button(form.renew), 2);
    const [renewed] = sent('inbox.channels.update');
    const secret = secretOf(renewed);
    expect(sent('inbox.channels.update')).toStrictEqual([
      { id: 'c1', expectedVersion: 3, secrets: { secret } },
    ]);
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(slot('secret-value')?.textContent).toBe(secret);
    expect(field('name').value).toBe('Trial');
    await pressAndSettle(button(form.save));
    expect(sent('inbox.channels.update')[1]).toStrictEqual({
      id: 'c1',
      expectedVersion: 4,
      name: 'Trial',
    });
    expect(document.body.innerHTML).not.toContain(secret);
    expect(cachedMutations()).not.toContain(secret);
  });

  it('turns "Save" off while a new secret is on its way', async () => {
    const answer = held<ReturnType<typeof channel>>();
    await open();
    await openEdit();
    await type(field('name'), 'Trial');
    fake.answers['inbox.channels.update'] = () => answer.promise;
    await pressAndSettle(button(form.renew));
    expect(button(form.save).getAttribute('aria-disabled')).toBe('true');
    await pressAndSettle(button(form.save));
    expect(sent('inbox.channels.update')).toHaveLength(1);
    await act(async () => answer.release(channel({ version: 4 })));
    await settle();
    expect(button(form.save).getAttribute('aria-disabled')).toBeNull();
    expect(field('name').value).toBe('Trial');
  });

  it('does not call a second new secret copied because the first one was', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => undefined },
    });
    await open();
    await openEdit();
    await pressAndSettle(button(form.renew));
    await pressAndSettle(button(form.copySecret));
    expect(slot('copy-status')?.textContent).not.toBe('');
    const first = slot('secret-value')?.textContent;
    await pressAndSettle(button(form.renew));
    expect(slot('secret-value')?.textContent).not.toBe(first);
    expect(slot('copy-status')?.textContent).toBe('');
    expect(document.activeElement).toBe(slot('new-secret'));
  });

  it('after a conflict reads again, keeps what was typed and names the new version', async () => {
    let refused = true;
    fake.answers['inbox.channels.update'] = () => {
      if (refused) {
        refused = false;
        channels = [channel({ version: 9 })];
        throw refusal('CONFLICT');
      }
      return channels[0];
    };
    await open();
    await openEdit();
    await type(field('name'), 'Trial');
    await pressAndSettle(button(form.renew));
    expect(drawer()?.textContent).toContain(words.conflict.read);
    expect(slot('new-secret')).toBeNull();
    expect(field('name').value).toBe('Trial');
    await pressAndSettle(button(form.save));
    expect(sent('inbox.channels.update')[1]).toMatchObject({ expectedVersion: 9, name: 'Trial' });
  });

  it('turns "New secret" off and says why until the channel could be read after a conflict', async () => {
    const list = fake.answers['inbox.channels.list'] as () => unknown;
    const update = fake.answers['inbox.channels.update'] as () => unknown;
    const reading = held<void>();
    await open();
    await openEdit();
    fake.answers['inbox.channels.update'] = () => {
      throw refusal('CONFLICT');
    };
    let reads = 0;
    fake.answers['inbox.channels.list'] = async () => {
      // The list is read after every change; the second reading is the one for the conflict.
      reads += 1;
      if (reads > 1) await reading.promise;
      throw refusal('SERVICE_UNAVAILABLE');
    };
    const why = () => [
      button(form.renew).getAttribute('aria-disabled'),
      describedBy(button(form.renew)),
    ];
    await pressAndSettle(button(form.renew));
    expect(why()).toEqual(['true', words.conflict.reading]);
    reading.release();
    await settle();
    expect(why()).toEqual(['true', words.conflict.failed]);
    await pressAndSettle(button(form.renew));
    expect(sent('inbox.channels.update')).toHaveLength(1);

    channels = [channel({ version: 9 })];
    fake.answers['inbox.channels.list'] = list;
    fake.answers['inbox.channels.update'] = update;
    const again = [...(drawer()?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === words.tryAgain,
    );
    await pressAndSettle(again as HTMLButtonElement);
    expect(why()).toEqual([null, '']);
    await pressAndSettle(button(form.renew));
    expect(sent('inbox.channels.update')[1]?.expectedVersion).toBe(9);
  });

  it('changes nothing in a read-only workspace, and says why', async () => {
    await open({ stage: 'restricted' });
    await openEdit();
    await type(field('name'), 'Trial');
    await pressAndSettle(button(form.renew));
    await pressAndSettle(button(form.save));
    expect(sent('inbox.channels.update')).toEqual([]);
    expect(drawer()?.textContent).toContain(words.readOnly);
  });
});

describe('the console', () => {
  it('is offered for a test channel only, warns of real leads and gives the focus back', async () => {
    channels = [channel(), channel({ id: 'c2', kind: 'email', name: 'Mail' })];
    await open({ features: [...FEATURES, 'inbox.email'] });
    expect(document.querySelectorAll('[data-action="console"]')).toHaveLength(1);
    await openConsole();
    expect(drawer()?.textContent).toContain(talk.leads);
    expect(slot('console-empty')?.textContent).toBe(talk.empty);
    expect(field('from').getAttribute('maxlength')).toBe('200');
    expect(textArea().getAttribute('maxlength')).toBe('20000');
    await pressAndSettle(button(en.common.close));
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(button(`${words.list.actions.console}: Demo`));
  });

  it('finds the record on the third read, then lists the conversation every 3 seconds', async () => {
    missing = 2;
    await open();
    await openConsole();
    await write();
    await send();
    expect(sent('inbox.test.receive')).toStrictEqual([
      { channelId: 'c1', from: 'Kim', text: 'Hello there' },
    ]);
    expect(textArea().value).toBe('');
    expect(field('from').value).toBe('Kim');
    expect(slot('console-said')?.textContent).toBe(talk.waiting);
    expect([reads(), lists()]).toEqual([1, 0]);
    await wait(1_010);
    expect([reads(), lists()]).toEqual([2, 0]);
    await wait(1_010);
    await wait(20);
    expect([reads(), lists()]).toEqual([3, 1]);
    expect(sent('records.get')[2]).toStrictEqual({ typeId: 't-message', id: 'm1' });
    expect(sent('inbox.messages.list')[0]).toStrictEqual({ conversationId: 'conv-1' });
    expect(slot('console-said')?.textContent).toBe(talk.sent);
    expect(lines()).toEqual([[talk.who.customer, 'Hello there']]);

    // What arrives later is added, oldest first; a draft is no line.
    messages = [
      ...messages,
      message('m2', 'ai', 'How can we help?', 'sent'),
      message('m3', 'member', 'Good morning', 'queued'),
      message('m4', 'ai', 'not yet sent', 'draft'),
    ];
    textArea().focus();
    await wait(3_010);
    expect([reads(), lists()]).toEqual([3, 2]);
    expect(lines()).toEqual([
      [talk.who.customer, 'Hello there'],
      [talk.who.assistant, 'How can we help?'],
      [talk.who.team, 'Good morning'],
    ]);
    // Announced politely, and the focus stays where the writer is.
    const log = inDrawer('[role="log"]');
    expect(log.getAttribute('aria-live')).toBe('polite');
    expect(log.querySelectorAll('[data-message]')).toHaveLength(3);
    expect(document.activeElement).toBe(textArea());
  });

  it('reads the record no longer after 60 seconds, and looks again when asked', async () => {
    missing = Number.POSITIVE_INFINITY;
    await open();
    await openConsole();
    await write();
    await send();
    await wait(58_000);
    expect(slot('console-late')).toBeNull();
    await wait(2_000);
    expect(slot('console-late')?.textContent).toContain(talk.late);
    const stopped = reads();
    expect(stopped).toBeGreaterThanOrEqual(58);
    expect(stopped).toBeLessThanOrEqual(61);
    await wait(30_000);
    expect(reads()).toBe(stopped);
    expect(lists()).toBe(0);

    missing = 0;
    await press(button(talk.lookAgain));
    await wait(20);
    expect(reads()).toBe(stopped + 1);
    expect(lists()).toBe(1);
    expect(slot('console-late')).toBeNull();
    expect(document.activeElement).toBe(slot('console-said'));
  });

  it('takes NOT_FOUND for "not here yet" and names another failure after the wait', async () => {
    fake.answers['records.get'] = () => {
      throw refusal('NOT_FOUND');
    };
    await open();
    await openConsole();
    await write();
    await send();
    await wait(61_000);
    expect(slot('console-late')?.textContent).toContain(talk.late);
    expect(slot('console-late')?.querySelector('[data-slot="failed-call"]')).toBeNull();
    fake.answers['records.get'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await press(button(talk.lookAgain));
    await wait(61_000);
    expect(slot('console-late')?.textContent).toContain(words.errors.SERVICE_UNAVAILABLE);
  });

  it('names no failure after the wait when the last reading went well', async () => {
    missing = Number.POSITIVE_INFINITY;
    const get = fake.answers['records.get'] as () => unknown;
    fake.answers['records.get'] = () => {
      if (reads() < 3) throw refusal('SERVICE_UNAVAILABLE');
      return get();
    };
    await open();
    await openConsole();
    await write();
    await send();
    await wait(61_000);
    expect(reads()).toBeGreaterThan(3);
    expect(slot('console-late')?.textContent).toContain(talk.late);
    expect(slot('console-late')?.querySelector('[data-slot="failed-call"]')).toBeNull();
  });

  it('says that the member may not see it when the record hides its conversation', async () => {
    fake.answers['records.get'] = () => record('m1', {});
    await open();
    await openConsole();
    await write();
    await send();
    expect(slot('console-no-rights')?.textContent).toBe(talk.noRights);
    await wait(61_000);
    expect(slot('console-late')).toBeNull();
    expect([reads(), lists()]).toEqual([1, 0]);
  });

  it('keeps what was typed while the message was on its way', async () => {
    const answer = held<{ messageId: string }>();
    fake.answers['inbox.test.receive'] = () => answer.promise;
    await open();
    await openConsole();
    await write();
    await pressAndSettle(button(talk.send));
    await typeText('And another thing');
    await act(async () => answer.release({ messageId: 'm1' }));
    await settle();
    expect(slot('console-said')?.textContent).toBe(talk.sent);
    expect(textArea().value).toBe('And another thing');
  });

  it('has a word for an author it does not know', async () => {
    messages = [message('m1', 'toString', 'Hello there')];
    await open();
    await openConsole();
    await write();
    await send();
    expect(lines()).toEqual([[talk.who.other, 'Hello there']]);
  });

  it('reads neither the record nor the list while the page is hidden', async () => {
    missing = 2;
    await open();
    await openConsole();
    await write();
    await send();
    await show('hidden');
    await wait(10_000);
    expect(reads()).toBe(1);
    await show('visible');
    await wait(20);
    expect(reads()).toBe(2);
    await wait(1_010);
    expect([reads(), lists()]).toEqual([3, 1]);
    await show('hidden');
    await wait(30_000);
    expect(lists()).toBe(1);
    await show('visible');
    await wait(20);
    expect(lists()).toBe(2);
    await wait(3_010);
    expect(lists()).toBe(3);
  });

  it.each(['record', 'list'])(
    'reads no %s between the two factors of a sign-in, and goes on after it',
    async (at) => {
      const events = [vi.fn(), vi.fn()];
      const stops = [
        onAppEvent('between-factors', events[0] as () => void),
        onAppEvent('unauthenticated', events[1] as () => void),
      ];
      // With the app's own interceptors, which raise those events: the fake link alone raises none.
      fake.intercepted = true;
      missing = at === 'record' ? Number.POSITIVE_INFINITY : 0;
      await open();
      await openConsole();
      await write();
      await send();
      const counted = () => (at === 'record' ? reads() : lists());
      const name = at === 'record' ? 'records.get' : 'inbox.messages.list';
      const given = fake.answers[name];
      const before = counted();
      try {
        // The read on its way when the first factor ends the session: refused, and no press.
        fake.answers[name] = async () => {
          beginRest();
          throw refusal('UNAUTHENTICATED');
        };
        fake.answers['inbox.test.receive'] = () => {
          throw refusal('UNAUTHENTICATED');
        };
        await wait(3_010);
        await wait(10_000);
        expect(counted()).toBe(before + 1);
        for (const told of events) expect(told).not.toHaveBeenCalled();
        // The same refusal of a call somebody pressed for is told, and still ends no session.
        const pressed = api.inbox.test.receive({ channelId: 'c1', from: 'Kim', text: 'Again' });
        const refused = pressed.catch((error: unknown) => error);
        await answered();
        expect(await refused).toMatchObject({ code: 'UNAUTHENTICATED' });
        expect(events.map((told) => told.mock.calls.length)).toEqual([1, 0]);
        if (given) fake.answers[name] = given;
        missing = 0;
        await act(async () => endRest(async () => true));
        await answered();
        expect(counted()).toBe(before + 2);
        expect(lines()).toEqual([[talk.who.customer, 'Hello there']]);
        expect(drawer()?.textContent).not.toContain(words.errors.UNAUTHENTICATED);
        // What the poll read by itself raised neither: the one event is that of the press.
        expect(events.map((told) => told.mock.calls.length)).toEqual([1, 0]);
      } finally {
        await endRest(async () => true);
        for (const stop of stops) stop();
      }
    },
  );

  it.each(['record', 'list'])(
    'reads no %s that waited for the second factor once the console is closed',
    async (at) => {
      missing = at === 'record' ? Number.POSITIVE_INFINITY : 0;
      await open();
      await openConsole();
      await write();
      await send();
      const counted = () => (at === 'record' ? reads() : lists());
      try {
        await act(async () => beginRest());
        // The next read falls due, and waits.
        await wait(3_010);
        const before = counted();
        await press(button(en.common.close));
        await act(async () => endRest(async () => true));
        await wait(5_000);
        expect(counted()).toBe(before);
      } finally {
        await endRest(async () => true);
      }
    },
  );

  it.each(['record', 'list'])('reads no %s after it is closed', async (at) => {
    missing = at === 'record' ? Number.POSITIVE_INFINITY : 0;
    await open();
    await openConsole();
    await write();
    await send();
    await wait(3_010);
    const counted = [reads(), lists()];
    expect(at === 'record' ? counted[0] : counted[1]).toBeGreaterThan(1);
    await press(button(en.common.close));
    await wait(70_000);
    await show('hidden');
    await show('visible');
    await wait(5_000);
    expect([reads(), lists()]).toEqual(counted);
  });

  it('shows a failed list with "Try again" and keeps reading', async () => {
    let down = true;
    fake.answers['inbox.messages.list'] = () => {
      if (down) throw refusal('SERVICE_UNAVAILABLE');
      return { items: messages, nextCursor: null };
    };
    await open();
    await openConsole();
    await write();
    await send();
    expect(drawer()?.textContent).toContain(words.errors.SERVICE_UNAVAILABLE);
    down = false;
    await press(button(words.tryAgain));
    await wait(20);
    expect(lines()).toHaveLength(1);
    expect(drawer()?.textContent).not.toContain(words.errors.SERVICE_UNAVAILABLE);
  });

  it.each(ALL_TYPES)('says at once that a role without %s sees no conversation', async (type_) => {
    fake.answers['config.resolved'] = () => readable(...ALL_TYPES.filter((id) => id !== type_));
    await open();
    await openConsole();
    expect(slot('console-no-rights')?.textContent).toBe(talk.noRights);
    await write();
    await send();
    await wait(70_000);
    expect(sent('inbox.test.receive')).toHaveLength(1);
    expect(slot('console-said')?.textContent).toBe(talk.sent);
    expect([reads(), lists()]).toEqual([0, 0]);
    expect(drawer()?.querySelector('[role="alert"]')).toBeNull();
  });

  it.each(['records.get', 'inbox.messages.list'])(
    'says the same when %s is FORBIDDEN',
    async (name) => {
      fake.answers[name] = () => {
        throw refusal('FORBIDDEN');
      };
      await open();
      await openConsole();
      await write();
      await send();
      await wait(20);
      expect(slot('console-no-rights')?.textContent).toBe(talk.noRights);
      const counted = [reads(), lists()];
      await wait(70_000);
      expect([reads(), lists()]).toEqual(counted);
      expect(slot('console-late')).toBeNull();
    },
  );

  it.each([
    ['from', 'invalid_from', words.errorsAt.from.invalid_from],
    ['text', 'invalid_text', words.errorsAt.text.invalid_text],
    ['channelId', 'not_test_channel', words.errors.not_test_channel],
    ['channelId', 'feature_off', words.errors.feature_off],
    ['channelId', 'channel_inactive', words.errors.channel_inactive],
    ['inbox', 'inbox_not_bound', words.errors.inbox_not_bound],
  ])('says the refusal %s %s in words and keeps what was typed', async (path, code, text) => {
    fake.answers['inbox.test.receive'] = () => {
      throw invalid({ path, code });
    };
    await open();
    await openConsole();
    await write();
    await pressAndSettle(button(talk.send));
    expect(drawer()?.textContent).toContain(text);
    expect(drawer()?.textContent).not.toContain('server text');
    expect(field('from').value).toBe('Kim');
    expect(textArea().value).toBe('Hello there');
    if (path === 'from' || path === 'text') {
      const input = path === 'from' ? field('from') : textArea();
      expect(input.getAttribute('aria-invalid')).toBe('true');
    }
    expect(hasButton(talk.resume)).toBe(code === 'channel_inactive');
  });

  it('keeps the form when the settings then read "not connected"', async () => {
    fake.answers['inbox.test.receive'] = () => {
      fake.answers['inbox.settings.get'] = () => ({ bound: false, bindings: null, issues: [] });
      throw invalid({ path: 'inbox', code: 'inbox_not_bound' });
    };
    await open();
    await openConsole();
    await write();
    await pressAndSettle(button(talk.send));
    expect(slot('console-not-connected')?.textContent).toBe(talk.notConnected);
    expect(textArea().value).toBe('Hello there');
  });

  it('waits for nothing once the inbox is no longer connected', async () => {
    missing = Number.POSITIVE_INFINITY;
    await open();
    await openConsole();
    await write();
    await send();
    expect(slot('console-said')?.textContent).toBe(talk.waiting);
    fake.answers['inbox.test.receive'] = () => {
      fake.answers['inbox.settings.get'] = () => ({ bound: false, bindings: null, issues: [] });
      throw invalid({ path: 'inbox', code: 'inbox_not_bound' });
    };
    await typeText('Still there?');
    await press(button(talk.send));
    await answered();
    expect(slot('console-not-connected')?.textContent).toBe(talk.notConnected);
    expect(slot('console-said')?.textContent).toBe('');
    const stopped = reads();
    await wait(70_000);
    expect(reads()).toBe(stopped);
    expect(slot('console-late')).toBeNull();
  });

  it('says at once that a stale binding holds the message back', async () => {
    fake.answers['inbox.settings.get'] = () => ({
      bound: false,
      bindings: BINDINGS,
      issues: [{ code: 'inbox_binding_stale', key: 'lead' }],
    });
    await open();
    await openConsole();
    expect(slot('console-not-connected')?.textContent).toBe(words.errors.inbox_binding_stale);
    expect(slot('console-empty')).toBeNull();
    await write();
    await send();
    await wait(70_000);
    expect(slot('console-said')?.textContent).toBe(talk.sent);
    expect([reads(), lists()]).toEqual([0, 0]);
    expect(slot('console-late')).toBeNull();
  });

  it('resumes a paused channel after channel_inactive', async () => {
    channels = [channel({ status: 'paused', version: 7 })];
    fake.answers['inbox.test.receive'] = () => {
      throw invalid({ path: 'channelId', code: 'channel_inactive' });
    };
    await open();
    await openConsole();
    await write();
    await pressAndSettle(button(talk.send));
    await pressAndSettle(button(talk.resume), 2);
    expect(sent('inbox.channels.update')).toStrictEqual([
      { id: 'c1', expectedVersion: 7, status: 'active' },
    ]);
    expect(slot('console-said')?.textContent).toBe(talk.resumed);
    expect(hasButton(talk.resume)).toBe(false);
    expect(document.activeElement).toBe(button(talk.send));
    expect(textArea().value).toBe('Hello there');
  });

  it('resumes at the version the list has now', async () => {
    channels = [channel({ version: 7 })];
    fake.answers['inbox.test.receive'] = () => {
      // Paused by someone else since the console was opened; the refusal has the list read again.
      channels = [channel({ status: 'paused', version: 8 })];
      throw invalid({ path: 'channelId', code: 'channel_inactive' });
    };
    await open();
    await openConsole();
    await write();
    await pressAndSettle(button(talk.send));
    await pressAndSettle(button(talk.resume));
    expect(sent('inbox.channels.update')).toMatchObject([{ expectedVersion: 8 }]);
  });

  it('says why resuming failed', async () => {
    fake.answers['inbox.test.receive'] = () => {
      throw invalid({ path: 'channelId', code: 'channel_inactive' });
    };
    fake.answers['inbox.channels.update'] = () => {
      throw refusal('CONFLICT');
    };
    await open();
    await openConsole();
    await write();
    await pressAndSettle(button(talk.send));
    await pressAndSettle(button(talk.resume));
    expect(drawer()?.textContent).toContain(words.errors.CONFLICT);
    expect(hasButton(talk.resume)).toBe(true);
  });

  it('sends once on a double press', async () => {
    const answer = held<{ messageId: string }>();
    fake.answers['inbox.test.receive'] = () => answer.promise;
    await open();
    await openConsole();
    await write();
    await pressAndSettle(button(talk.send), 2);
    expect(button(talk.sending).getAttribute('aria-disabled')).toBe('true');
    await pressAndSettle(button(talk.sending));
    expect(sent('inbox.test.receive')).toHaveLength(1);
    await act(async () => answer.release({ messageId: 'm1' }));
    await settle();
    expect(hasButton(talk.send)).toBe(true);
  });

  it('sends nothing in a read-only workspace, and says why', async () => {
    await open({ stage: 'restricted' });
    await openConsole();
    await write();
    await pressAndSettle(button(talk.send));
    expect(sent('inbox.test.receive')).toEqual([]);
    expect(drawer()?.textContent).toContain(words.readOnly);
  });

  it('shows loading, then a failed reading with "Try again"', async () => {
    let down = true;
    const answer = held<unknown>();
    fake.answers['config.resolved'] = () => answer.promise;
    await open();
    await openConsole();
    expect(slot('setup-loading')).not.toBeNull();
    fake.answers['config.resolved'] = () => {
      if (down) throw refusal('SERVICE_UNAVAILABLE');
      return readable(...ALL_TYPES);
    };
    await act(async () => answer.fail(refusal('SERVICE_UNAVAILABLE')));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1_100));
    });
    await settle();
    expect(drawer()?.textContent).toContain(words.errors.SERVICE_UNAVAILABLE);
    down = false;
    await pressAndSettle(button(words.tryAgain));
    expect(field('from')).not.toBeNull();
  });
});
