// The setup pages when somebody else signs in in the same browser while a call of the person before
// is on its way (order 387; TUI18's merge of main): the late answer puts nothing into what the next
// person reads, neither beside their list nor where none is yet, and stops no reading of theirs.
// The shell takes the page away in that moment, as `leave` does. The API is faked at the client's
// link; everything above it is real, the app's own query client too.
import { onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultAiSettings } from '../../../../packages/server/src/inbox/ai/settings.ts';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { AiPage, loadData as loadAi } from '../../src/views/settings/inbox-setup/ai/ai-page';
import {
  ChannelsPage,
  loadData as loadChannels,
} from '../../src/views/settings/inbox-setup/channels-page';
import {
  KnowledgePage,
  loadData as loadKnowledge,
} from '../../src/views/settings/inbox-setup/knowledge/knowledge-page';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  en,
  FEATURES,
  fake,
  held,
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
const WHEN = '2026-12-01T10:00:00.000Z';

const CHANNEL = {
  id: 'c1',
  kind: 'test',
  name: 'Try-out',
  status: 'active',
  externalId: 'try-out',
  connectionId: null,
  settings: {},
  secretNames: [],
  lastOkAt: null,
  lastErrorCode: null,
  aiMode: 'off',
  version: 3,
  createdAt: WHEN,
  updatedAt: WHEN,
};
const fact = (id: string, position: number) => ({
  id,
  sourceId: null,
  origin: 'manual',
  category: 'faq',
  title: `Fact ${id}`,
  content: 'What we know.',
  quote: null,
  pageUrl: null,
  pinned: false,
  archived: false,
  edited: false,
  audience: 'public',
  takenAt: null,
  position,
  version: 1,
  createdAt: WHEN,
  updatedAt: WHEN,
});
const FACTS = [fact('f1', 1), fact('f2', 2)];
const SOURCE = {
  id: 's1',
  kind: 'website',
  url: 'https://www.example.com/',
  host: 'www.example.com',
  status: 'ready',
  lastCrawlAt: WHEN,
  lastErrorCode: null,
  pagesFound: 12,
  version: 3,
  createdAt: WHEN,
  updatedAt: WHEN,
};
const AI = { settings: defaultAiSettings(), version: 4, issues: [] };

const ALL = [...FEATURES, 'inbox.test', 'knowledge.crawl', 'inbox.whatsapp', 'connectors.core'];
const person = (id: string) =>
  meOf({ user: { id, email: `${id}@acme.test`, name: id }, features: ALL }) as unknown as PageMe;

const one = <E extends Element = HTMLElement>(selector: string): E => {
  const found = document.querySelectorAll<E>(selector);
  if (found.length !== 1) throw new Error(`${found.length} of ${selector}`);
  return found[0] as E;
};
const pressOn = async (selector: string) => {
  await press(one<HTMLButtonElement>(selector));
  await settle();
};

type Loader = typeof loadAi;
async function open(load: Loader, Page: typeof AiPage, at: number) {
  const me = person('first');
  queryClient.setQueryData(['me'], me);
  await load(me, queryClient, SETUP_PAGES[at]);
  await mount(<Page entry={SETUP_PAGES[at]} pages={SETUP_PAGES} />);
}
const openChannels = () => open(loadChannels, ChannelsPage, 0);
const openAi = () => open(loadAi, AiPage, 1);
const openKnowledge = () => open(loadKnowledge, KnowledgePage, 2);

/**
 * The page goes, as the shell draws everything anew for another person, and `me` names the second
 * one: the app's client is emptied in that tick. The page goes first here, so that nothing on
 * screen reads again: what is in the client afterwards was put there by a late answer or the test.
 */
async function leave() {
  const { answers, calls } = fake;
  await unmount();
  fake.answers = answers;
  fake.calls = calls;
  queryClient.setQueryData(['me'], person('second'));
}

interface Place {
  /** What the first person did. */
  what: string;
  /** Opens the page and presses; the call `name` is then on its way. */
  start: () => Promise<void>;
  name: string;
  answer: unknown;
  /** What the late answer was written to, and what the second person reads there. */
  key: string[];
  second: unknown;
}

const SETTINGS = ['inbox', 'settings'];
const CHANNELS = ['inbox', 'channels'];
const AI_SETTINGS = ['inbox', 'ai-settings'];
const ITEMS = ['knowledge', 'items'];
const SOURCES = ['knowledge', 'sources'];
const secondChannels = { items: [{ ...CHANNEL, name: 'As the second reads it' }] };
const secondFacts = { items: [{ ...fact('f1', 1), title: 'As the second reads it' }] };
const secondSources = { sources: [{ ...SOURCE, url: 'https://second.example.com/' }] };
const secondAi = { ...AI, version: 77 };

const changeAi = async () => {
  await openAi();
  await press(one<HTMLButtonElement>('[data-setting="enabled"] [role="switch"]'));
  await pressOn('[data-action="save"]');
};

const PLACES: Place[] = [
  {
    what: 'connecting the inbox',
    start: async () => {
      fake.answers['inbox.settings.get'] = () => ({ bound: false, bindings: null, issues: [] });
      await openChannels();
      await pressOn('[data-slot="bind"]');
    },
    name: 'inbox.settings.bind',
    answer: { bindings: { of: 'the first' } },
    key: SETTINGS,
    second: { bound: false, bindings: null, issues: [], origin: 'as the second reads it' },
  },
  {
    what: 'pausing a channel',
    start: async () => {
      await openChannels();
      await pressOn('[data-channel="c1"] [data-action="pause"]');
    },
    name: 'inbox.channels.update',
    answer: { ...CHANNEL, status: 'paused', version: 4 },
    key: CHANNELS,
    second: secondChannels,
  },
  {
    what: 'removing a channel',
    start: async () => {
      await openChannels();
      await pressOn('[data-channel="c1"] [data-action="remove"]');
      await pressOn('[data-action="confirm-remove"]');
    },
    name: 'inbox.channels.remove',
    answer: { removed: true },
    key: CHANNELS,
    second: secondChannels,
  },
  {
    what: 'the AI mode of a channel',
    start: async () => {
      await openAi();
      await pressOn('[data-channel="c1"] [data-mode="draft"]');
    },
    name: 'inbox.channels.update',
    answer: { ...CHANNEL, aiMode: 'draft', version: 4 },
    key: CHANNELS,
    second: secondChannels,
  },
  {
    what: 'saving the AI settings',
    start: changeAi,
    name: 'inbox.ai.settings.set',
    answer: { settings: AI.settings, version: 5 },
    key: AI_SETTINGS,
    second: secondAi,
  },
  {
    what: 'reading the AI settings again after a conflict',
    start: async () => {
      fake.answers['inbox.ai.settings.set'] = () => {
        throw refusal('CONFLICT');
      };
      await openAi();
      await press(one<HTMLButtonElement>('[data-setting="enabled"] [role="switch"]'));
      fake.answers['inbox.ai.settings.get'] = holding;
      await pressOn('[data-action="save"]');
    },
    name: 'inbox.ai.settings.get',
    answer: { ...AI, version: 9 },
    key: AI_SETTINGS,
    second: secondAi,
  },
  {
    what: 'reading the AI settings again after an answer that got lost',
    start: async () => {
      fake.answers['inbox.ai.settings.set'] = () => {
        throw refusal();
      };
      await openAi();
      await press(one<HTMLButtonElement>('[data-setting="enabled"] [role="switch"]'));
      fake.answers['inbox.ai.settings.get'] = holding;
      await pressOn('[data-action="save"]');
    },
    name: 'inbox.ai.settings.get',
    answer: { ...AI, version: 9 },
    key: AI_SETTINGS,
    second: secondAi,
  },
  {
    what: 'adding a fact',
    start: async () => {
      await openKnowledge();
      await press(button(words.knowledge.add));
      const [title, content] = ['input:not([type="checkbox"])', 'textarea'].map((field) =>
        one<HTMLInputElement>(`[role="dialog"] ${field}`),
      ) as [HTMLInputElement, HTMLInputElement];
      await type(title, 'New');
      await type(content, 'Known');
      await pressOn('[role="dialog"] button[type="submit"]');
    },
    name: 'knowledge.items.create',
    answer: fact('f9', 9),
    key: ITEMS,
    second: secondFacts,
  },
  {
    what: 'pinning a fact',
    start: async () => {
      await openKnowledge();
      await pressOn('[data-fact="f1"] [data-action="pin"]');
    },
    name: 'knowledge.items.pin',
    answer: { ...fact('f1', 1), pinned: true, version: 2 },
    key: ITEMS,
    second: secondFacts,
  },
  {
    what: 'archiving a fact',
    start: async () => {
      await openKnowledge();
      await pressOn('[data-fact="f1"] [data-action="archive"]');
    },
    name: 'knowledge.items.archive',
    answer: { ...fact('f1', 1), archived: true, version: 2 },
    key: ITEMS,
    second: secondFacts,
  },
  {
    what: 'moving a fact',
    start: async () => {
      await openKnowledge();
      await pressOn('[data-fact="f1"] [data-action="down"]');
    },
    name: 'knowledge.items.update',
    answer: { ...fact('f1', 3), version: 2 },
    key: ITEMS,
    second: secondFacts,
  },
  {
    what: 'adding the website',
    start: async () => {
      fake.answers['knowledge.sources.list'] = () => ({ sources: [] });
      await openKnowledge();
      await type(one<HTMLInputElement>('[data-slot="website-source"] input'), 'example.com');
      await pressOn('[data-action="add-source"]');
    },
    name: 'knowledge.sources.add',
    answer: { ...SOURCE, status: 'queued' },
    key: SOURCES,
    second: secondSources,
  },
  {
    what: 'reading the website again',
    start: async () => {
      await openKnowledge();
      await press(button(words.website_source.readNow));
      await settle();
    },
    name: 'knowledge.sources.crawl',
    answer: { ...SOURCE, status: 'queued', version: 4 },
    key: SOURCES,
    second: secondSources,
  },
  {
    what: 'removing the website',
    start: async () => {
      await openKnowledge();
      await press(button(words.website_source.remove));
      await settle();
      await pressOn('[data-action="confirm-remove"]');
    },
    name: 'knowledge.sources.remove',
    answer: { removed: true },
    key: SOURCES,
    second: secondSources,
  },
];

let late: ReturnType<typeof held<unknown>>;
const holding = () => late.promise;

beforeEach(() => {
  queryClient.clear();
  late = held();
  fake.answers = {
    'me.get': () => person('second'),
    'inbox.settings.get': () => ({ bound: true, bindings: {}, issues: [], origin: '' }),
    'inbox.channels.list': () => ({ items: [CHANNEL] }),
    'inbox.ai.settings.get': () => AI,
    'knowledge.items.list': () => ({ items: FACTS }),
    'knowledge.sources.list': () => ({ sources: [SOURCE] }),
  };
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
});

describe('an answer that comes after somebody else signed in', () => {
  describe.each(PLACES)('$what', ({ start, name, answer, key, second }) => {
    /** The first person's call is on its way and the second person is signed in. */
    const left = async () => {
      // The reading after a conflict has the name of the page's own first reading: one more call.
      const again = name === 'inbox.ai.settings.get';
      if (!again) fake.answers[name] = holding;
      await start();
      expect(callsOf(name).length).toBeGreaterThan(again ? 1 : 0);
      await leave();
      expect(queryClient.getQueryData(key)).toBeUndefined();
    };
    const comes = async () => {
      late.release(answer);
      await settle();
    };

    it('leaves what the second person reads as it is', async () => {
      await left();
      queryClient.setQueryData(key, second);
      await comes();
      expect(queryClient.getQueryData(key)).toEqual(second);
    });

    it('puts nothing where the second person has read nothing yet', async () => {
      await left();
      await comes();
      expect(queryClient.getQueryData(key)).toBeUndefined();
    });

    it('stops no reading of the second person', async () => {
      await left();
      const theirs = held<unknown>();
      const reading = queryClient.fetchQuery({ queryKey: key, queryFn: () => theirs.promise });
      reading.catch(() => {});
      await comes();
      theirs.release(second);
      await settle();
      expect(queryClient.getQueryData(key)).toEqual(second);
    });
  });

  // An answer that got lost has the list read again; not under the session of the next person.
  it.each([
    ['the AI mode of a channel', 'inbox.channels.list'],
    ['pausing a channel', 'inbox.channels.list'],
    ['pinning a fact', 'knowledge.items.list'],
    ['archiving a fact', 'knowledge.items.list'],
    ['moving a fact', 'knowledge.items.list'],
    ['adding a fact', 'knowledge.items.list'],
    ['adding the website', 'knowledge.sources.list'],
    ['reading the website again', 'knowledge.sources.list'],
    ['removing the website', 'knowledge.sources.list'],
  ])('reads nothing for the second person when it is an error: %s', async (what, list) => {
    const place = PLACES.find((p) => p.what === what) as Place;
    fake.answers[place.name] = async () => {
      await late.promise;
      throw refusal();
    };
    await place.start();
    expect(callsOf(place.name)).toHaveLength(1);
    await leave();
    // The second person has read their list by now, so one more reading would show here.
    const reading = vi.fn(async () => place.second);
    await queryClient.fetchQuery({ queryKey: place.key, queryFn: reading });
    const read = callsOf(list).length;
    late.release(undefined);
    await settle();
    expect(reading).toHaveBeenCalledTimes(1);
    expect(callsOf(list)).toHaveLength(read);
  });

  it('sends no fact again under the session of the second person', async () => {
    const adding = PLACES.find((p) => p.what === 'adding a fact') as Place;
    fake.answers[adding.name] = () => {
      fake.answers['knowledge.items.list'] = () => {
        throw refusal();
      };
      throw refusal();
    };
    await adding.start();
    expect(callsOf(adding.name)).toHaveLength(1);
    // Before it is sent again the list is read: the next person signs in during that reading.
    fake.answers['knowledge.items.list'] = holding;
    const read = callsOf('knowledge.items.list').length;
    await pressOn('[role="dialog"] button[type="submit"]');
    expect(callsOf('knowledge.items.list')).toHaveLength(read + 1);
    await leave();
    late.release({ items: FACTS });
    await settle();
    expect(callsOf(adding.name)).toHaveLength(1);
  });

  it('sends no further step of a move under the session of the second person', async () => {
    // Between these places no other one is free: the two swap theirs, which are two writes.
    const three = [fact('f1', 0), fact('f2', 1), fact('f0', 2)];
    fake.answers['knowledge.items.list'] = () => ({ items: three });
    const { answers } = fake;
    fake.answers['knowledge.items.update'] = (input) => ({ ...three[0], ...(input as object) });
    await openKnowledge();
    await pressOn('[data-fact="f1"] [data-action="down"]');
    expect(callsOf('knowledge.items.update')).toHaveLength(2);
    await unmount();

    queryClient.clear();
    fake.answers = { ...answers, 'knowledge.items.update': holding };
    await openKnowledge();
    await pressOn('[data-fact="f1"] [data-action="down"]');
    await leave();
    late.release({ ...fact('f1', 1), version: 2 });
    await settle();
    expect(callsOf('knowledge.items.update')).toHaveLength(1);
  });
});

describe('connecting WhatsApp, which takes several calls, when somebody else signs in between them', () => {
  const CREATE = 'connections.create';
  const REMOVE = 'connections.remove';
  const ADD = 'inbox.channels.create';
  const LIST = 'inbox.channels.list';
  const TOKEN = 'fixture-token-typed-by-hand';
  const second = person('second');

  /** The form is filled in and sent; the call `name` is on its way. */
  async function sending(name: string) {
    fake.answers['connections.list'] = () => ({ items: [] });
    fake.answers[CREATE] = () => ({ id: 'con-new', version: 1 });
    fake.answers[REMOVE] = () => ({});
    fake.answers[ADD] = () => ({ ...CHANNEL, id: 'c2' });
    fake.answers[name] = holding;
    await openChannels();
    await press(button(words.list.add));
    await settle();
    await pressOn('[role="dialog"] [data-kind="whatsapp"]');
    for (const [field, value] of Object.entries({
      name: 'Shop line',
      phoneNumberId: '111',
      businessAccountId: '222',
      token: TOKEN,
    })) {
      await type(one<HTMLInputElement>(`[role="dialog"] [data-field="${field}"]`), value);
    }
    await press(button(words.meta.add));
    await settle();
    expect(callsOf(name)).toHaveLength(1);
  }
  /** The two ways the first person goes: the shell takes the page away, or it has not yet. */
  const GOES: [string, () => Promise<void>][] = [
    ['the page is gone', leave],
    [
      'the page still stands',
      async () => {
        await act(async () => void queryClient.setQueryData(['me'], second));
      },
    ],
  ];

  describe.each(GOES)('%s', (_what, goes) => {
    it('after the connection: no channel is added and nothing is removed as the second person', async () => {
      await sending(CREATE);
      await goes();
      late.release({ id: 'con-new', version: 1 });
      await settle();
      expect(callsOf(ADD)).toHaveLength(0);
      expect(callsOf(REMOVE)).toHaveLength(0);
    });

    it('a key that was taken: the first person’s token goes out once, not again as the second', async () => {
      await sending(CREATE);
      await goes();
      late.fail(refusal('VALIDATION', { issues: [{ path: 'key', code: 'key_taken' }] }));
      await settle();
      expect(callsOf(CREATE)).toHaveLength(1);
      expect(callsOf('connections.list').length).toBeLessThan(2);
    });

    it('the channel’s answer lost: neither looked up nor its connection removed as the second person', async () => {
      await sending(ADD);
      const read = callsOf(LIST).length;
      fake.answers['me.get'] = () => second;
      await goes();
      const between = callsOf(LIST).length;
      late.fail(refusal('SERVICE_UNAVAILABLE'));
      await settle();
      // The page itself may read its list again; the flow asks for none.
      expect(callsOf(REMOVE)).toHaveLength(0);
      expect(callsOf(ADD)).toHaveLength(1);
      expect(callsOf(LIST).length - between).toBeLessThanOrEqual(goes === leave ? 0 : 1);
      expect(between).toBeGreaterThanOrEqual(read);
    });
  });

  it('as the same person all of it goes on: a channel, and on giving up the connection removed', async () => {
    await sending(CREATE);
    late.release({ id: 'con-new', version: 1 });
    await settle();
    expect(callsOf(ADD)).toHaveLength(1);
    await unmount();
    late = held();
    await sending(CREATE);
    const { answers, calls } = fake;
    await unmount();
    Object.assign(fake, { answers, calls });
    late.release({ id: 'con-new', version: 1 });
    await settle();
    expect(callsOf(REMOVE)).toHaveLength(1);
  });
});

describe('a save without a connection', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('fails at once in the setup pages, as everywhere in the app, and is not sent later', async () => {
    const send = vi.fn(() => {
      throw refusal();
    });
    fake.answers['inbox.settings.get'] = () => ({ bound: false, bindings: null, issues: [] });
    fake.answers['inbox.settings.bind'] = send;
    await openChannels();
    onlineManager.setOnline(false);
    await pressOn('[data-slot="bind"]');
    expect(send).toHaveBeenCalledTimes(1);
    expect(one('[data-slot="bind"]').getAttribute('aria-disabled')).toBeNull();
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
