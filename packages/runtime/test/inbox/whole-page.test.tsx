// The pages Inbox, Conversation and Meetings of `templates/crm` as a whole (TUI17, KU17.1): every
// call of a quiet minute with and without the change feed, on the screen and hidden; which calls and
// which words there are without a feature or a right; what goes from one page to the next; and two
// members at once in one lead. The app's runtime over both stand-ins, on fake time.
import { readdirSync, readFileSync } from 'node:fs';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { type ConfigDoc, type ConfigObject, type ResolvedConfig, resolveConfig } from '@erp/config';
import { type Expr, evaluate } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// The layers are chunks of their own: loaded here, so that no test waits for the transform.
import '../../src/data/inbox/access.ts';
import '../../src/data/meetings/access.ts';
import type { RuntimeApi } from '../../src/index.ts';
import * as schedule from '../meetings/stand-in.ts';
import { typeIdOf } from '../mount-block.tsx';
import { type MountedApp, mountApp } from '../render/helpers.tsx';
import * as inbox from './stand-in.ts';

const P = '0190f200-0000-7000-8000-';
const INBOX = `/p/${P}000000003040`;
const CONVERSATION = `/p/${P}000000003041`;
const MEETINGS = `/p/${P}000000003042`;
const MEETING = `${P}000000003043`;
const ROLES = {
  admin: `${P}000000002001`,
  sales: `${P}000000002002`,
  viewer: `${P}000000002003`,
} as const;
type Role = keyof typeof ROLES;
const ALL = [...inbox.ALL_FEATURES, 'schedule.core', 'calendar.view'];
const FEED = 'changes.feed';
const NOW = Date.parse('2027-01-04T08:00:00.000Z');
const MINUTE = 60_000;
const EARLIER = 'Earlier messages';

const FOLDER = 'templates/crm/objects';
const crm: ConfigDoc = {
  schemaVersion: 1,
  objects: readdirSync(FOLDER)
    .sort()
    .flatMap(
      (file) =>
        (JSON.parse(readFileSync(`${FOLDER}/${file}`, 'utf8')) as { objects: ConfigObject[] })
          .objects,
    ),
};
const registry = createRegistry();
registerStandardBlocks(registry);
// The blocks are chunks too.
beforeAll(async () => {
  const types = ['inboxLeads', 'inboxConversation', 'meetings', 'calendar', 'text'];
  await Promise.all(types.map((type) => registry.get(type)?.component()));
}, 60_000);

// ---------- the workspace ----------

/** Both stand-ins as one server, whose list filters as the record store does. */
function workspace(features: readonly string[] = ALL) {
  const i = inbox.createStandIn({ features });
  const m = schedule.createStandIn({ features });
  return { i, m, features };
}
type Workspace = ReturnType<typeof workspace>;

type Calls = string[];
/** The same client, with the name of every call written into `calls`. */
function counted<T extends object>(api: T, calls: Calls, path = ''): T {
  return Object.fromEntries(
    Object.entries(api).map(([key, value]) => [
      key,
      typeof value === 'function'
        ? (...args: unknown[]) => {
            calls.push(`${path}${key}`);
            return (value as (...a: unknown[]) => unknown)(...args);
          }
        : counted(value as object, calls, `${path}${key}.`),
    ]),
  ) as T;
}

interface Member {
  role?: Role;
  user?: string;
  /** May change the workspace's set-up. */
  customizes?: boolean;
  /** Types of the template the member has no right on. */
  no?: readonly string[];
  /** What the change feed answers this member next. */
  changes?: () => ReturnType<typeof inbox.feedAnswer>;
}

const apps: MountedApp[] = [];
/** Opens `href` as a member; `calls` is every call since. */
async function open(w: Workspace, href: string, member: Member = {}) {
  const { role = 'admin', user = inbox.MEMBER, no = [] } = member;
  const config: ResolvedConfig = resolveConfig(
    {
      layers: [{ templateId: `${P}00000000a001`, version: 1, doc: crm }],
      doc: { schemaVersion: 1, objects: [] },
      features: w.features,
    },
    [ROLES[role]],
    { id: user },
  );
  const hidden = no.map(typeIdOf);
  config.recordTypes = config.recordTypes.filter((t) => !hidden.includes(t.id));
  const booking = config.recordTypes.find((t) => t.id === schedule.BOOKING_TYPE);
  const list = async (input: { typeId: string; filter?: Expr }) => ({
    rows:
      input.typeId !== schedule.BOOKING_TYPE || !booking
        ? []
        : w.m
            .bookings()
            .filter(
              (row: RecordRow) =>
                !input.filter ||
                evaluate(
                  input.filter,
                  { type: booking, row },
                  { user: { id: user }, now: '', page: {}, vars: {} },
                ),
            ),
    nextCursor: null,
  });
  const get = (input: { typeId: string; id: string }) =>
    (input.typeId === schedule.BOOKING_TYPE ? w.m : w.i).api.records.get(input);
  const me = async () => {
    const answer = await w.i.api.me.get();
    const grants = member.customizes ? { customize: true } : answer.grants;
    return { ...answer, grants, user: { ...answer.user, id: user } };
  };
  const calls: Calls = [];
  const api = counted(
    {
      ...w.i.api,
      me: { ...w.i.api.me, get: me },
      records: { ...w.i.api.records, get, list },
      schedule: w.m.api.schedule,
      ...(member.changes ? { changes: { since: async () => member.changes?.() } } : {}),
    },
    calls,
  ) as unknown as RuntimeApi;
  const app = await pump(mountApp(config, href, { api, registry }));
  apps.push(app);
  const slot = (name: string, within: ParentNode = app.host) =>
    within.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  for (let n = 0; n < 200 && slot('block-loading'); n += 1) await pass(1);
  await pass(5);
  const button = (name: string, within: ParentNode | null = app.host) =>
    [...(within?.querySelectorAll('button') ?? [])].find((b) => wordsOf(b) === name);
  const names = () => [...new Set(calls)].sort();
  return { app, calls, slot, button, names };
}
type Opened = Awaited<ReturnType<typeof open>>;

/** Lets work that waits for a timer or a chunk run to its end. */
async function pump<T>(work: Promise<T>): Promise<T> {
  let isOver = false;
  const done = work.finally(() => {
    isOver = true;
  });
  done.catch(() => {});
  while (!isOver) await vi.advanceTimersByTimeAsync(1);
  return done;
}
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const press = async (el: HTMLElement | null | undefined) => {
  if (!el) throw new Error('there is nothing to press');
  await act(async () => {
    // The change feed asks often while somebody is at the screen.
    el.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    el.focus();
    el.click();
  });
  for (let n = 0; n < 10; n += 1) await pass(1);
};
const write = (el: HTMLInputElement | HTMLTextAreaElement | null | undefined, text: string) =>
  act(async () => {
    if (!el) throw new Error('there is no such field');
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const wordsOf = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const box = (o: Opened) => o.slot('inbox-reply')?.querySelector('textarea') ?? null;
const log = (o: Opened) => wordsOf(o.app.host.querySelector('[role="log"]'));
const drawer = () => document.querySelector<HTMLElement>('[data-slot="booking-drawer"]');

function expectNoError() {
  expect(document.querySelector('[data-slot="block-placeholder"]')).toBeNull();
  // The calendar keeps an empty one, for a move that is refused.
  expect([...document.querySelectorAll('[role="alert"]')].map(wordsOf).join('')).toBe('');
}
/** How often each was called, in the order of the names. */
const tally = (calls: Calls): Record<string, number> => {
  const found: Record<string, number> = {};
  for (const name of [...calls].sort()) found[name] = (found[name] ?? 0) + 1;
  return found;
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  focusManager.setFocused(true);
});
afterEach(async () => {
  for (const app of apps.splice(0)) await act(async () => app.unmount());
  document.body.innerHTML = '';
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A lead who wrote by e-mail, the last message a minute ago. */
function ada(w: Workspace, messages = 1) {
  const leadId = w.i.addLead('Ada Lovelace');
  const mail = w.i.addConversation(leadId, 'email');
  for (let n = messages; n > 0; n -= 1) {
    w.i.addMessage(mail, { body: `m${n}`, at: Date.now() - n * MINUTE });
  }
  return { leadId, mail, href: `${CONVERSATION}?item=${leadId}` };
}

// ---------- the reads of a quiet minute ----------

describe('a quiet minute', () => {
  /** What the provider reads for every page of the app, with or without these blocks. */
  const APP = ['me.get', 'changes.since'];
  /** The block `calendar`, which stands on the page Meetings, reads its records by itself. */
  const CALENDAR = 'records.list';
  async function quiet(o: Opened) {
    // What opening the page began has ended.
    await pass(6_000);
    o.calls.splice(0);
    await pass(MINUTE);
    const { [CALENDAR]: calendar, ...own } = tally(o.calls.filter((name) => !APP.includes(name)));
    if (!o.slot('calendar-block')) expect(calendar).toBeUndefined();
    return own;
  }
  const cases = [
    ['the list', () => INBOX, 'inbox.leads.list'],
    ['the conversation', (w: Workspace) => ada(w).href, 'inbox.leads.timeline'],
    [
      'the conversation with 500 messages',
      (w: Workspace) => ada(w, 500).href,
      'inbox.leads.timeline',
    ],
    ['the meetings', () => MEETINGS, 'schedule.bookings.upcoming'],
  ] as const;

  it.each(cases)(
    '%s: 2 reads without the feed, 1 with it, 0 hidden',
    async (_name, page, read) => {
      for (const [features, expected] of [
        [ALL, 2],
        [[...ALL, FEED], 1],
      ] as const) {
        const w = workspace(features);
        const href = page(w);
        w.m.add({ startsAt: '2027-01-12T09:00:00.000Z', title: 'Site visit' });
        const o = await open(w, href);
        for (let n = 0; n < 20 && o.button(EARLIER); n += 1) await press(o.button(EARLIER));
        const leadId = new URL(href, 'http://app.test').searchParams.get('item') ?? '';
        expect(o.app.host.querySelectorAll('li[data-message-id]')).toHaveLength(
          w.i.messagesOf(leadId).length,
        );
        expect(await quiet(o), String(expected)).toEqual({ [read]: expected });
        await act(async () => focusManager.setFocused(false));
        expect(await quiet(o), 'hidden').toEqual({});
        await act(async () => focusManager.setFocused(true));
        await act(async () => o.app.unmount());
        apps.splice(0);
      }
    },
    60_000,
  );

  it('a page without these blocks reads nothing of theirs', async () => {
    const o = await open(workspace(), `/p/${P}000000003014`);
    expect(o.app.host.querySelector('h1')?.textContent).toBe('Notes');
    await pass(MINUTE);
    expect(o.names().filter((name) => /^(inbox|schedule)\./.test(name))).toEqual([]);
  });
});

// ---------- features and rights ----------

describe('without a feature or a right', () => {
  /** The calls that open a lead. */
  const LEAD = [
    'inbox.conversations.list',
    'inbox.conversations.replyOptions',
    'inbox.leads.markRead',
    'inbox.leads.timeline',
    'me.get',
    'records.get',
  ];
  /** Opens the three pages, one after the other; every call of each, and what each shows. */
  async function three(w: Workspace, member: Member = {}) {
    const { href } = ada(w);
    w.m.add({ startsAt: '2027-01-12T09:00:00.000Z', title: 'Site visit' });
    const list = await open(w, INBOX, member);
    const conversation = await open(w, href, member);
    const meetings = await open(w, MEETINGS, member);
    return { list, conversation, meetings };
  }
  const states = (o: Awaited<ReturnType<typeof three>>) => [
    o.list.slot('inbox-leads-block')?.dataset.state,
    o.conversation.slot('inbox-conversation-block')?.dataset.state,
    o.meetings.slot('meetings-block')?.dataset.state,
  ];

  it('all: every part is there', async () => {
    const o = await three(workspace());
    expect(states(o)).toEqual(['list', 'ready', 'ready']);
    expectNoError();
    expect(o.list.names()).toEqual(['inbox.leads.list', 'me.get']);
    expect(o.conversation.names()).toEqual(LEAD);
    // The names of those responsible, the calendar's own records, and the zone of the free times.
    expect(o.meetings.names()).toEqual([
      'me.get',
      'people.list',
      'records.list',
      'schedule.bookings.upcoming',
      'schedule.slots',
    ]);
    expect(o.conversation.slot('inbox-ai')).not.toBeNull();
    expect(o.conversation.button('Book a meeting')).toBeDefined();
  });

  it('`inbox.core` alone: read and answer, no AI, no meeting, no call for either', async () => {
    const w = workspace(['core', 'inbox.core']);
    const { href } = ada(w);
    const list = await open(w, INBOX);
    const o = await open(w, href);
    expect(list.names()).toEqual(['inbox.leads.list', 'me.get']);
    expect(o.names()).toEqual(LEAD);
    expect(log(o)).toContain('m1');
    expect(box(o)).not.toBeNull();
    expect(o.slot('inbox-ai')).toBeNull();
    expect(o.button('Book a meeting')).toBeUndefined();
    expectNoError();
  });

  it.each(['inbox.ai.reply', 'files.attachments', 'calendar.view', 'schedule.core'])(
    'without `%s`: no error and nothing read for it',
    async (feature) => {
      const w = workspace(ALL.filter((key) => key !== feature));
      const { href } = ada(w);
      w.m.add({ startsAt: '2027-01-12T09:00:00.000Z', title: 'Site visit' });
      const o = await open(w, href);
      expectNoError();
      const m = await open(w, MEETINGS);
      // Without meetings there is no such page; its menu entry is not there either.
      if (feature === 'schedule.core') expect(m.slot('page-not-found')).not.toBeNull();
      else expectNoError();
      expect(o.slot('inbox-conversation-block')?.dataset.state).toBe('ready');
      expect(o.slot('inbox-ai') === null).toBe(feature === 'inbox.ai.reply');
      expect(o.button('Book a meeting') === undefined).toBe(feature === 'schedule.core');
      expect(m.slot('meetings-block') === null).toBe(feature === 'schedule.core');
      expect(m.slot('calendar-block') === null).toBe(
        feature === 'calendar.view' || feature === 'schedule.core',
      );
      expect(o.names().filter((name) => name.startsWith('files.'))).toEqual([]);
      if (feature === 'calendar.view') expect(m.names()).not.toContain('records.list');
      if (feature === 'schedule.core') {
        expect(m.names().filter((name) => name !== 'me.get')).toEqual([]);
      }
    },
  );

  it('nothing set up: each page says so and what to do', async () => {
    const w = workspace(ALL.filter((key) => key !== 'calendar.view'));
    w.m.unbind();
    for (const name of ['inbox.leads.list', 'inbox.leads.timeline'] as const) {
      for (let n = 0; n < 9; n += 1) w.i.invalidNext(name, 'inbox', 'inbox_not_bound');
    }
    const o = await three(w, { role: 'sales' });
    expect(states(o)).toEqual(['notSetUp', 'notSetUp', 'notSetUp']);
    for (const page of [o.list, o.conversation]) {
      expect(wordsOf(page.app.host)).toContain(
        'The inbox is not set up yet. Ask an administrator.',
      );
    }
    expect(wordsOf(o.meetings.app.host)).toContain(
      'Meetings are not set up yet. Ask an administrator.',
    );
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(o.conversation.names()).not.toContain('inbox.conversations.replyOptions');
  });

  it('a member who sees no messages: the list stays, the conversation says why', async () => {
    const o = await three(workspace(), { no: ['inbox_message'] });
    expect(states(o)).toEqual(['list', 'missingFields', 'ready']);
    expect(o.conversation.calls.filter((name) => name !== 'me.get')).toEqual([]);
    expect(o.conversation.app.host.querySelector('[role="alert"]')).toBeNull();
  });

  it('a member without any right on leads: one sentence and no call', async () => {
    const o = await three(workspace(), { no: ['lead'] });
    expect(states(o)).toEqual(['missingFields', 'missingFields', 'ready']);
    for (const page of [o.list, o.conversation]) {
      expect(page.calls.filter((name) => name !== 'me.get')).toEqual([]);
      expect(wordsOf(page.app.host.querySelector('[data-state="missingFields"]'))).toBe(
        'Something this view needs is not there. You may not see it, or it was changed: ask an administrator.',
      );
    }
  });

  it('the role Sales: answers and books, and is told once what it may not change', async () => {
    const o = await three(workspace(), { role: 'sales' });
    expect(states(o)).toEqual(['list', 'ready', 'ready']);
    expectNoError();
    expect(o.conversation.names()).toEqual(LEAD);
    expect(box(o.conversation)).not.toBeNull();
    expect(o.conversation.button('Book a meeting')).toBeDefined();
    expect(o.conversation.slot('inbox-header')?.querySelectorAll('p[tabindex="0"]')).toHaveLength(
      1,
    );
    expect(o.conversation.button('Take over')).toBeUndefined();
  });

  it('the viewer: reads, and is offered nothing the server refuses', async () => {
    const o = await three(workspace(), { role: 'viewer' });
    expect(states(o)).toEqual(['list', 'ready', 'ready']);
    expectNoError();
    expect(box(o.conversation)).toBeNull();
    expect(o.conversation.button('Book a meeting')).toBeUndefined();
    expect(o.meetings.button('Book a meeting')).toBeUndefined();
  });
});

// ---------- from one page to the next ----------

describe('from one page to the next', () => {
  const until = async (is: () => unknown) => {
    for (let n = 0; n < 200 && !is(); n += 1) await pass(1);
    expect(is()).toBeTruthy();
  };

  it('the filter of the list is kept from the list to the conversation and back', async () => {
    const w = workspace();
    ada(w);
    const o = await open(w, INBOX);
    await press(o.button('Unread only'));
    expect(o.button('Unread only')?.getAttribute('aria-pressed')).toBe('true');
    await press(o.button('Ada Lovelace'));
    await until(() => o.slot('inbox-header'));
    expect(o.app.href()).toContain(CONVERSATION);
    await pump(o.app.go(INBOX));
    await until(() => o.button('Unread only'));
    expect(o.button('Unread only')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('the focus goes from the pressed lead to its messages, and the page does not move', async () => {
    const w = workspace();
    const { href } = ada(w);
    const o = await open(w, INBOX);
    const scrolls = vi.spyOn(HTMLElement.prototype, 'focus');
    await press(o.button('Ada Lovelace'));
    const messages = () => o.app.host.querySelector('[role="log"]');
    await until(messages);
    expect(document.activeElement).toBe(messages());
    expect(scrolls.mock.calls.at(-1)).toEqual([{ preventScroll: true }]);

    // A lead that is opened another way takes no focus.
    await pump(o.app.go(INBOX));
    await until(() => o.button('Ada Lovelace'));
    await pump(o.app.go(href));
    await until(messages);
    await pass(5);
    expect(document.activeElement).toBe(document.body);
  });

  it('a draft stays over new rights and another page, and is not the next user’s', async () => {
    const w = workspace();
    const { href } = ada(w);
    const o = await open(w, href);
    await write(box(o), 'Half a sentence');
    w.i.newRights();
    await act(async () => focusManager.setFocused(false));
    await act(async () => focusManager.setFocused(true));
    await pass(MINUTE);
    expect(box(o)?.value).toBe('Half a sentence');
    await pump(o.app.go(INBOX));
    await pump(o.app.go(href));
    await until(() => box(o));
    expect(box(o)?.value).toBe('Half a sentence');

    await act(async () => o.app.unmount());
    apps.splice(0);
    const next = await open(w, href, { user: inbox.COLLEAGUE });
    expect(box(next)?.value).toBe('');
    // Nothing of the first user is left that would ask before the tab is closed.
    const closing = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(false);
  });

  it('the page says where the hours are set, to who may set them', async () => {
    const w = workspace();
    w.m.unbind();
    const o = await open(w, MEETINGS, { customizes: true });
    const link = o.slot('meetings-block')?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/settings/scheduling');
  });

  it('a meeting booked from a lead is in the list, the calendar and the drawer page', async () => {
    const w = workspace();
    const { href } = ada(w);
    const o = await open(w, href);
    await press(o.button('Book a meeting'));
    await until(() => drawer()?.querySelector('[data-day="2027-01-05"] button'));
    await press(drawer()?.querySelector<HTMLElement>('[data-day="2027-01-05"] button'));
    await press(drawer()?.querySelector<HTMLElement>('[type="radio"]'));
    await press(drawer()?.querySelector<HTMLElement>('[type="submit"]'));
    await until(() => !drawer());
    const title = 'Meeting with Ada Lovelace';
    await pump(o.app.go(MEETINGS));
    await until(() => o.slot('calendar-entry'));
    expect(wordsOf(o.slot('meetings-block'))).toContain(title);
    expect(wordsOf(o.slot('calendar-entry'))).toContain(title);
    await press(o.slot('calendar-entry'));
    const page = () => document.querySelector('[data-slot="drawer-page"]');
    await until(() => page()?.querySelector('[data-slot="meetings-block"][data-state="ready"]'));
    const [booked] = w.m.bookings();
    expect(o.app.href()).toBe(`${MEETINGS}?drawer=${MEETING}&drawer.item=${booked?.id}`);
    expect(wordsOf(page())).toContain(title);
  });
});

// ---------- two members at once ----------

describe('two members in one lead', () => {
  /** What the change feed tells each member next: a change since they last asked, or nothing. */
  function feeds(leadId: string, mail: string) {
    const pending = new Set<string>();
    const types = [
      inbox.changed(inbox.LEAD_TYPE, leadId),
      inbox.changed(inbox.CONVERSATION_TYPE, mail),
    ];
    return {
      changed: () => void [inbox.MEMBER, inbox.COLLEAGUE].map((user) => pending.add(user)),
      of: (user: string) => () => inbox.feedAnswer(pending.delete(user) ? { types } : {}),
    };
  }

  it.each([
    ['without the feed, in its 30 seconds', ALL, 30_500],
    ['with the feed, in its 15 seconds', [...ALL, FEED], 15_500],
  ] as [string, string[], number][])(
    'each sees what the other wrote, assigned and took over (%s)',
    async (_, keys, ms) => {
      const w = workspace(keys);
      const { leadId, mail, href } = ada(w);
      const feed = feeds(leadId, mail);
      const a = await open(w, href, { changes: feed.of(inbox.MEMBER) });
      const b = await open(w, href, { user: inbox.COLLEAGUE, changes: feed.of(inbox.COLLEAGUE) });

      // Both write at the same time: neither text is the other's, and none is lost.
      await write(box(a), 'from A');
      await write(box(b), 'from B');
      expect(box(a)?.value).toBe('from A');
      await press(a.button('Send', a.slot('inbox-reply')));
      await press(b.button('Send', b.slot('inbox-reply')));
      feed.changed();
      await pass(ms);
      await pass(10);
      for (const o of [a, b]) {
        expect(log(o).match(/from A/g)).toHaveLength(1);
        expect(log(o).match(/from B/g)).toHaveLength(1);
      }

      // One assigns the lead, the other takes over from the AI, which their answers paused for a time.
      const person = (o: Opened) =>
        [...o.app.host.querySelectorAll<HTMLElement>('[data-slot="inbox-person"]')].find((el) =>
          wordsOf(el).startsWith('Lead assigned to'),
        );
      await press(person(a)?.querySelector('button'));
      await press(a.button('Me', a.slot('inbox-person-choices')));
      await press(b.button('Take over until I give it back'));
      feed.changed();
      // Neither is a message: without the feed both are seen with the next one (QU17.3).
      if (!keys.includes(FEED)) w.i.customerWrites(mail, 'one more');
      await pass(ms);
      await pass(10);
      expect(wordsOf(person(b))).toBe('Lead assigned to A');
      expect(wordsOf(a.slot('inbox-ai'))).toContain(
        'The AI is paused for this lead until someone gives it back.',
      );
      expect(a.button('Give back')).toBeDefined();
      expectNoError();
    },
  );
});
