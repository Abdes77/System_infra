// The reads that are no records and that a page starts before it opens (`BlockDefinition.ahead`,
// `data/ahead.ts`): the first ones of the inbox and of the meetings, from `loadPage` to the block
// that is drawn over the same client.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { offerAhead, readAhead } from '../../src/data/ahead.ts';
import { clearClient, ownCache } from '../../src/data/cache.ts';
import { createInboxMembers } from '../../src/data/inbox/access.ts';
import { ME_KEY, meetingsUpcomingKey } from '../../src/data/keys.ts';
import { createMeetingsMembers } from '../../src/data/meetings/access.ts';
import {
  createRuntimeQueryClient,
  loadPage,
  openablePages,
  type PageSource,
  prefetchPage,
  type RuntimeApi,
} from '../../src/index.ts';
import { meOf } from '../data/helpers.tsx';
import * as inbox from '../inbox/stand-in.ts';
import * as meetings from '../meetings/stand-in.ts';
import { type MountedBlock, mountBlock } from '../mount-block.tsx';
import { config, nav, node, page } from '../render/helpers.tsx';

const HOUR = 3_600_000;
const one = '0190a2c4-0000-7000-8000-0000000000f1';
const NEVER = { v: 1, root: { op: 'eq', left: { value: 1 }, right: { value: 2 } } } as const;
const cfg = config(
  [
    page('leads', 'Inbox', node('inboxLeads')),
    page('lead', 'Conversation', node('inboxConversation', { leadId: { value: one } })),
    page('meetings', 'Meetings', node('meetings')),
    page('booking', 'Booking', node('meetings', { bookingId: { value: one } })),
    page('hidden', 'Hidden', node('inboxLeads')),
    page(
      'parts',
      'Parts',
      node('tabs', {}, { visibleWhen: NEVER, slots: { a: [node('inboxLeads')] } }),
    ),
    page(
      'subject',
      'Subject',
      node('inboxConversation', {}, { slots: { subject: [node('meetings')] } }),
    ),
  ],
  // `hidden` is in the configuration, but nothing the member sees opens it.
  ['leads', 'lead', 'meetings', 'booking', 'parts', 'subject'].map((id) => nav(`i-${id}`, id, id)),
);
const sourceOf = (api: RuntimeApi): PageSource => {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  return { config: cfg, registry, api, openable: openablePages(cfg) };
};
const as = (features: readonly string[], user = 'u1') => ({
  ...meOf({ user }),
  features: [...features],
});

let block: MountedBlock | undefined;
const clients: QueryClient[] = [];
const newClient = (): QueryClient => {
  const client = createRuntimeQueryClient();
  clients.push(client);
  return client;
};
afterEach(async () => {
  await block?.unmount();
  block = undefined;
  for (const client of clients.splice(0)) client.clear();
  onlineManager.setOnline(true);
});

const quiet = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const withLeads = () => {
  const s = inbox.createStandIn();
  s.addMessage(s.addConversation(s.addLead('Ada'), 'whatsapp'));
  return s;
};
const withMeetings = () => {
  const s = meetings.createStandIn();
  s.add({ startsAt: new Date(Date.now() + 24 * HOUR).toISOString(), title: 'Demo' });
  return s;
};

describe('the inbox', () => {
  it('asks once what the list asks, and the list is drawn from it at its first drawing', async () => {
    const s = withLeads();
    const client = newClient();
    await loadPage(sourceOf(s.api), client, '/p/leads', as(s.features));
    const ahead = s.calls.map(({ procedure, input }) => ({ procedure, input }));
    expect(ahead).toEqual([{ procedure: 'inbox.leads.list', input: { filter: {}, limit: 25 } }]);

    // The list reads the same again, held: what is drawn is the answer of before.
    s.forget();
    const answer = s.holdNext('inbox.leads.list');
    block = await mountBlock({ ...s, type: 'inboxLeads', settings: {}, client });
    expect(block.host.textContent).toContain('Ada');
    expect(s.calls.map(({ procedure, input }) => ({ procedure, input }))).toEqual(ahead);
    answer();
    await quiet();
  });

  it('reads the list as the member left it', async () => {
    const s = withLeads();
    const client = newClient();
    block = await mountBlock({ ...s, type: 'inboxLeads', settings: {}, client });
    const unread = [...block.host.querySelectorAll<HTMLElement>('fieldset button')].find((b) =>
      b.textContent?.includes('Unread'),
    );
    await act(async () => unread?.click());
    await quiet();
    await block.unmount();
    s.forget();
    await client.invalidateQueries({ refetchType: 'none' });
    await loadPage(sourceOf(s.api), client, '/p/leads', as(s.features));
    await quiet();
    expect(s.calls.map((c) => c.input)).toEqual([{ filter: { unreadOnly: true }, limit: 25 }]);
  });

  it('shows nothing that was read ahead for one member to the next', async () => {
    const s = withLeads();
    const client = newClient();
    await loadPage(sourceOf(s.api), client, '/p/leads', as(s.features, 'u2'));
    expect(s.count('inbox.leads.list')).toBe(1);
    // `u1` is signed in, with the same `permissionsVersion`: the client keeps its entries.
    const answer = s.holdNext('inbox.leads.list');
    block = await mountBlock({ ...s, type: 'inboxLeads', settings: {}, client });
    expect(block.host.textContent).not.toContain('Ada');
    answer();
    await quiet();
    expect(block.host.textContent).toContain('Ada');
  });

  it.each([
    ['refused', (s: inbox.StandIn) => s.refuseNext('inbox.leads.list', 'FORBIDDEN')],
    ['failed', (s: inbox.StandIn) => s.failNext('inbox.leads.list')],
    ['lost', (s: inbox.StandIn) => s.loseNext('inbox.leads.list')],
  ])('says nothing about a read that is %s: the list asks again', async (_, lever) => {
    const s = withLeads();
    const client = newClient();
    const said = vi.spyOn(console, 'error');
    lever(s);
    await expect(
      loadPage(sourceOf(s.api), client, '/p/leads', as(s.features)),
    ).resolves.toBeUndefined();
    expect(said).not.toHaveBeenCalled();
    said.mockRestore();
    block = await mountBlock({ ...s, type: 'inboxLeads', settings: {}, client });
    expect(block.host.textContent).toContain('Ada');
  });

  it('asks nothing for a lead that is not known yet', async () => {
    const s = withLeads();
    await loadPage(sourceOf(s.api), newClient(), '/p/lead', as(s.features));
    expect(s.count()).toBe(0);
  });
});

describe('the meetings', () => {
  it('asks once what the block asks, and the block is drawn from it at its first drawing', async () => {
    const s = withMeetings();
    const client = newClient();
    await loadPage(sourceOf(s.api), client, '/p/meetings', as(s.features));
    expect(s.counts()).toEqual({ 'schedule.slots': 1, 'schedule.bookings.upcoming': 1 });
    expect(s.inputs('schedule.slots')).toEqual([{ days: 1 }]);
    const [asked] = s.inputs('schedule.bookings.upcoming');

    s.forget();
    const answer = s.holdNext('schedule.bookings.upcoming');
    block = await mountBlock({ ...s, type: 'meetings', settings: {}, client });
    expect(block.host.textContent).toContain('Demo');
    // The zone is asked once; the meetings as ever.
    expect(s.counts()).toEqual({ 'schedule.bookings.upcoming': 1 });
    expect(s.inputs('schedule.bookings.upcoming')).toEqual([asked]);
    answer();
    await quiet();
  });

  it('shows nothing that was read ahead for one member to the next', async () => {
    const s = withMeetings();
    const client = newClient();
    await loadPage(sourceOf(s.api), client, '/p/meetings', as(s.features, 'u2'));
    const answer = s.holdNext('schedule.bookings.upcoming');
    block = await mountBlock({ ...s, type: 'meetings', settings: {}, client });
    expect(block.host.textContent).not.toContain('Demo');
    answer();
    await quiet();
    expect(block.host.textContent).toContain('Demo');
  });

  it('leaves the zone and the meetings to the block when neither was answered', async () => {
    const s = withMeetings();
    const client = newClient();
    s.failNext('schedule.slots');
    s.refuseNext('schedule.bookings.upcoming', 'FORBIDDEN');
    await loadPage(sourceOf(s.api), client, '/p/meetings', as(s.features));
    block = await mountBlock({ ...s, type: 'meetings', settings: {}, client });
    await quiet();
    expect(block.host.textContent).toContain('Demo');
    expect(s.counts()).toEqual({ 'schedule.slots': 2, 'schedule.bookings.upcoming': 2 });
  });

  it('asks nothing for the block of one booking', async () => {
    const s = withMeetings();
    await loadPage(sourceOf(s.api), newClient(), '/p/booking', as(s.features));
    expect(s.count()).toBe(0);
  });
});

describe('what starts them', () => {
  it('nothing for a page that does not open, without the feature, or without a user', async () => {
    const s = withLeads();
    const rt = sourceOf(s.api);
    await loadPage(rt, newClient(), '/p/hidden', as(s.features));
    await loadPage(rt, newClient(), '/p/missing', as(s.features));
    await loadPage(rt, newClient(), '/p/leads', as(['core']));
    await loadPage(rt, newClient(), '/p/leads');
    expect(s.count()).toBe(0);
    const m = withMeetings();
    await loadPage(sourceOf(m.api), newClient(), '/p/meetings', as(['core', 'inbox.core']));
    expect(m.count()).toBe(0);
  });

  it('a pointer on the menu, but not the warm-up of every page after the start', async () => {
    const s = withLeads();
    const client = newClient();
    client.setQueryData(ME_KEY, as(s.features));
    prefetchPage(sourceOf(s.api), client, '/p/leads', true);
    await quiet();
    expect(s.count()).toBe(0);
    prefetchPage(sourceOf(s.api), client, '/p/leads');
    await vi.waitFor(() => expect(s.count('inbox.leads.list')).toBe(1));
    // Again at once, or by the click that follows: the answer is fresh.
    await quiet();
    await loadPage(sourceOf(s.api), client, '/p/leads');
    expect(s.count()).toBe(1);
  });

  it('nothing for an unknown name, and one that throws is not heard of', async () => {
    const s = withLeads();
    const input = { api: s.api, client: newClient(), tenantId: 't1', userId: 'u1', features: [] };
    await expect(readAhead('nobody.offers', input, 0)).resolves.toBeUndefined();
    offerAhead('test.throws', () => {
      throw new Error('at once');
    });
    await expect(readAhead('test.throws', input, 0)).resolves.toBeUndefined();
  });
});

/** Whether `work` has ended by now, the timers of the test aside. */
const hasEnded = async (work: Promise<unknown>): Promise<boolean> => {
  let ended = false;
  void work.then(() => {
    ended = true;
  });
  await quiet();
  return ended;
};
/** The next call of `of[name]` is answered at once by the server, but the answer is on its way. */
const slowNext = <K extends string>(of: Record<K, (input: never) => Promise<unknown>>, name: K) => {
  const call = of[name];
  let arrive: () => void = () => {};
  const way = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  let read = 0;
  of[name] = async (input: never) => {
    of[name] = call;
    const answer = await call(input);
    read += 1;
    await way;
    return answer;
  };
  return { arrive, answered: () => vi.waitFor(() => expect(read).toBe(1)) };
};
const inputOf = (api: RuntimeApi, client: QueryClient, userId = 'u1') => ({
  api,
  client,
  cache: ownCache(client),
  tenantId: 't1',
  userId,
  features: [],
});

describe('on a device that cannot hover', () => {
  it('a tap reads what only passing over the link leaves out', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(hover: none)' }));
    try {
      const s = withLeads();
      const client = newClient();
      prefetchPage(sourceOf(s.api), client, '/p/leads');
      await quiet();
      expect(s.count('inbox.leads.list')).toBe(0);
      await loadPage(sourceOf(s.api), client, '/p/leads', as(s.features));
      expect(s.count('inbox.leads.list')).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('what a block does not draw', () => {
  it('is not read: neither inside a hidden block nor inside one whose feature is off', async () => {
    const s = withLeads();
    await loadPage(sourceOf(s.api), newClient(), '/p/parts', as(s.features));
    expect(s.count()).toBe(0);
    const m = withMeetings();
    await loadPage(sourceOf(m.api), newClient(), '/p/subject', as(['core', 'schedule.core']));
    expect(m.count()).toBe(0);
  });
});

describe('a read that is under way', () => {
  it('is given up when the member marks a lead read: the list does not show it unread again', async () => {
    const s = inbox.createStandIn();
    const lead = s.addLead('Ada');
    s.addMessage(s.addConversation(lead, 'whatsapp'));
    const client = newClient();
    const list = slowNext(s.api.inbox?.leads as never, 'list');
    const opening = loadPage(sourceOf(s.api), client, '/p/leads', as(s.features));
    await list.answered();
    const members = createInboxMembers({
      ...inputOf(s.api, client),
      inbox: s.api.inbox as NonNullable<RuntimeApi['inbox']>,
    });
    await members.markRead(lead);
    expect(await hasEnded(opening)).toBe(true);
    block = await mountBlock({ ...s, type: 'inboxLeads', settings: {}, client });
    list.arrive();
    await quiet();
    const unread = client
      .getQueriesData<{ items: { unreadCount: number }[] }>({ queryKey: ['inbox'] })
      .flatMap(([, data]) => data?.items.map((i) => i.unreadCount) ?? []);
    expect(unread).toEqual([0, 0]);
  });

  it('is given up when a meeting is cancelled', async () => {
    const s = meetings.createStandIn();
    const { id } = s.add({
      startsAt: new Date(Date.now() + 24 * HOUR).toISOString(),
      title: 'Demo',
    });
    const client = newClient();
    const schedule = s.api.schedule as NonNullable<RuntimeApi['schedule']>;
    const upcoming = slowNext(schedule.bookings as never, 'upcoming');
    const opening = loadPage(sourceOf(s.api), client, '/p/meetings', as(s.features));
    await upcoming.answered();
    await createMeetingsMembers({ ...inputOf(s.api, client), schedule }).cancel(id);
    expect(await hasEnded(opening)).toBe(true);
    block = await mountBlock({ ...s, type: 'meetings', settings: {}, client });
    upcoming.arrive();
    await quiet();
    expect(client.getQueryData<{ values: object }[]>(meetingsUpcomingKey('t1', 'u1'))).toEqual(
      ((await schedule.bookings.upcoming({ limit: 100 })) as { rows: unknown[] }).rows,
    );
  });

  it.each(['leads', 'meetings'])('leaves nothing of the rights before: %s', async (to) => {
    const s = to === 'leads' ? withLeads() : withMeetings();
    const client = newClient();
    const answer =
      to === 'leads'
        ? slowNext(s.api.inbox?.leads as never, 'list')
        : slowNext(s.api.schedule?.bookings as never, 'upcoming');
    const opening = loadPage(sourceOf(s.api), client, `/p/${to}`, as(s.features));
    await answer.answered();
    // As the provider does at another `permissionsVersion`.
    clearClient(client, true);
    answer.arrive();
    await opening;
    await quiet();
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('is of the member before: the next one waits for an own answer', async () => {
    const s = withLeads();
    const client = newClient();
    const list = slowNext(s.api.inbox?.leads as never, 'list');
    const before = loadPage(sourceOf(s.api), client, '/p/leads', as(s.features, 'u2'));
    await list.answered();
    const own = s.holdNext('inbox.leads.list');
    block = await mountBlock({ ...s, type: 'inboxLeads', settings: {}, client });
    list.arrive();
    await before;
    await quiet();
    expect(block.host.textContent).not.toContain('Ada');
    own();
    await quiet();
    expect(block.host.textContent).toContain('Ada');
  });

  it('is awaited by the click also for the zone the pointer asked for', async () => {
    const s = withMeetings();
    const client = newClient();
    client.setQueryData(ME_KEY, as(s.features));
    const zone = s.holdNext('schedule.slots');
    prefetchPage(sourceOf(s.api), client, '/p/meetings');
    await vi.waitFor(() => expect(s.count()).toBe(2));
    await quiet();
    const opening = loadPage(sourceOf(s.api), client, '/p/meetings');
    expect(await hasEnded(opening)).toBe(false);
    zone();
    await opening;
    expect(s.count('schedule.slots')).toBe(1);
  });
});

describe('without a connection', () => {
  it.each(['leads', 'meetings'])('the page opens as before: %s', async (to) => {
    const s = to === 'leads' ? withLeads() : withMeetings();
    const client = newClient();
    for (const name of ['inbox.leads.list', 'schedule.bookings.upcoming', 'schedule.slots']) {
      s.loseNext(name as never);
    }
    client.setQueryData(ME_KEY, as(s.features));
    onlineManager.setOnline(false);
    const opening = loadPage(sourceOf(s.api), client, `/p/${to}`, as(s.features));
    expect(await hasEnded(opening)).toBe(true);
    // The block then waits for the connection by itself.
    block = await mountBlock({
      ...s,
      type: to === 'leads' ? 'inboxLeads' : to,
      settings: {},
      client,
    });
    await act(async () => onlineManager.setOnline(true));
    await quiet();
    expect(block.host.textContent).toContain(to === 'leads' ? 'Ada' : 'Demo');
  });
});

describe('two members in one client', () => {
  it('every entry of the inbox names the member it was read for', async () => {
    const s = inbox.createStandIn();
    const lead = s.addLead('Ada');
    const file = { id: one, name: 'a.pdf', mime: 'application/pdf', size: 1, status: 'clean' };
    s.addMessage(s.addConversation(lead, 'whatsapp'), { files: [file as never] });
    const client = newClient();
    const api = {
      ...s.api,
      me: { get: async () => as(s.features, 'u2') },
    } as unknown as RuntimeApi;
    await loadPage(sourceOf(s.api), client, '/p/leads', as(s.features, 'u2'));
    block = await mountBlock({
      type: 'inboxConversation',
      settings: { leadId: { value: lead } },
      api,
      features: s.features,
      client,
    });
    await quiet();
    const keys = client
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey)
      .filter((key) => key[0] === 'inbox');
    expect(new Set(keys.map((key) => key[3]))).toEqual(
      new Set(['leads', 'timeline', 'lead', 'reply', 'files']),
    );
    for (const key of keys) expect(key.slice(1, 3)).toEqual(['t1', 'u2']);
  });

  it('a press of the next one is not taken for the press of the one before', async () => {
    const s = inbox.createStandIn();
    const message = s.addMessage(s.addConversation(s.addLead('Ada'), 'whatsapp'), {
      direction: 'out',
      state: 'failed',
    });
    const client = newClient();
    const api = s.api.inbox as NonNullable<RuntimeApi['inbox']>;
    const of = (user: string) =>
      createInboxMembers({ ...inputOf(s.api, client, user), inbox: api });
    const answer = s.holdNext('inbox.messages.retry');
    const first = of('u2').retry('lead', message);
    const second = of('u1').retry('lead', message);
    answer();
    await Promise.allSettled([first, second]);
    expect(s.count('inbox.messages.retry')).toBe(2);
  });
});
