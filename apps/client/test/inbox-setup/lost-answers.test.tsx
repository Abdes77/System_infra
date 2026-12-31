// A change whose answer got lost (TUI18S22): the server may have stored it. No setup page then says
// "nothing changed", "off" or "saved" on the strength of what it had read before: it reads again and
// judges by that, and while it cannot read it says that it does not know. Nor is a save without a
// connection sent later. The API is faked at the client's link and keeps what it is sent, as the
// server does: a stale version is a conflict.
import { createRuntimeQueryClient } from '@erp/runtime';
import { onlineManager } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultAiSettings } from '../../../../packages/server/src/inbox/ai/settings.ts';
import type { PageMe } from '../../src/page-chunk';
import {
  button,
  callsOf,
  describedBy,
  en,
  FEATURES,
  fake,
  held,
  invalid,
  meOf,
  mount,
  press,
  refusal,
  settle,
  stubBuild,
  type,
  unmount,
} from './harness';

vi.mock('@orpc/client/fetch', () => import('./harness'));

stubBuild();
vi.stubGlobal(
  'fetch',
  vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
);
const { queryClient } = await import('../../src/api');
const { router } = await import('../../src/router');
const { SETUP_PAGES } = await import('../../src/views/settings/inbox-setup/routes');
const aiPage = await import('../../src/views/settings/inbox-setup/ai/ai-page');
const channelsPage = await import('../../src/views/settings/inbox-setup/channels-page');
const factsPage = await import('../../src/views/settings/inbox-setup/knowledge/knowledge-page');

const words = en.channels;
const { ai, knowledge, list } = words;
const WHEN = '2026-12-01T10:00:00.000Z';
const GATEWAY = () => Object.assign(refusal('GATEWAY_TIMEOUT'), { status: 504 });

type Settings = Record<string, never> & {
  enabled: boolean;
  persona: Record<string, string>;
};
interface Row {
  id: string;
  version: number;
  [key: string]: unknown;
}

// ---------- what the server holds ----------

let settings: { settings: Settings; version: number; issues: unknown[] };
let channels: Row[];
let facts: Row[];
/** How the next answer of a change is lost: after it was stored, or on the way to the server. */
let loses: { stored: boolean; error?: () => Error } | null;
/** No list and no setting can be read while this is false. */
let readable: boolean;

/** Makes a change unless its request is the one that gets lost, and loses its answer when told. */
function through<T>(change: () => T): T {
  const lost = loses;
  loses = null;
  const answer = lost === null || lost.stored ? change() : undefined;
  if (lost !== null) throw (lost.error ?? refusal)();
  return answer as T;
}
const read = <T,>(what: () => T): T => {
  if (!readable) throw refusal();
  return what();
};
function changed(rows: Row[], input: unknown): { rows: Row[]; row: Row } {
  const { id, expectedVersion, ...change } = input as Row & { expectedVersion: number };
  const now = rows.find((r) => r.id === id);
  if (now === undefined) throw refusal('NOT_FOUND');
  if (now.version !== expectedVersion) throw refusal('CONFLICT');
  const row = { ...now, ...change, version: now.version + 1 };
  return { rows: rows.map((r) => (r.id === id ? row : r)), row };
}
const changeChannel = (input: unknown) => {
  const { rows, row } = changed(channels, input);
  channels = rows;
  return row;
};
const changeFact = (input: unknown) => {
  const { rows, row } = changed(facts, input);
  facts = rows;
  return row;
};

const fact = (id: string, position: number, over: object = {}): Row => ({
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
  ...over,
});

const ME = meOf({ features: [...FEATURES, 'inbox.test'] }) as unknown as PageMe;

beforeEach(() => {
  queryClient.clear();
  loses = null;
  readable = true;
  settings = { settings: defaultAiSettings() as unknown as Settings, version: 4, issues: [] };
  channels = [
    {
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
    },
  ];
  facts = [fact('f1', 1), fact('f2', 2)];
  fake.answers = {
    'me.get': () => ME,
    'inbox.settings.get': () => ({ bound: true, bindings: {}, issues: [], origin: '' }),
    'inbox.ai.settings.get': () => read(() => settings),
    'inbox.ai.settings.set': (input) =>
      through(() => {
        const sent = input as { expectedVersion: number; settings: Settings };
        if (sent.expectedVersion !== settings.version) throw refusal('CONFLICT');
        settings = { settings: sent.settings, version: settings.version + 1, issues: [] };
        return { settings: settings.settings, version: settings.version };
      }),
    'inbox.channels.list': () => read(() => ({ items: channels })),
    'inbox.channels.update': (input) => through(() => changeChannel(input)),
    'inbox.channels.remove': () =>
      through(() => {
        channels = [];
        return { removed: true };
      }),
    'knowledge.items.list': () => read(() => ({ items: facts })),
    'knowledge.items.create': (input) =>
      through(() => {
        const made = fact('f9', 9, { pinned: false, ...(input as object) });
        // The server tidies the white space of a text.
        made.title = String(made.title).trim();
        facts = [...facts, made];
        return made;
      }),
    'knowledge.items.update': (input) => through(() => changeFact(input)),
    'knowledge.items.pin': (input) => through(() => changeFact(input)),
    'knowledge.items.archive': (input) => through(() => changeFact(input)),
  };
});
afterEach(async () => {
  onlineManager.setOnline(true);
  await unmount();
  queryClient.clear();
});

// ---------- the page ----------

type SetupModule = Pick<typeof aiPage, 'loadData'> & { Page: typeof aiPage.AiPage };
async function open({ loadData, Page }: SetupModule, at: number) {
  queryClient.setQueryData(['me'], ME);
  await loadData(ME, queryClient, SETUP_PAGES[at]);
  // The client the pages have in the app for their saves.
  const runtime = createRuntimeQueryClient();
  await mount(<Page entry={SETUP_PAGES[at]} pages={SETUP_PAGES} />, runtime);
}
const openAi = () => open({ ...aiPage, Page: aiPage.AiPage }, 1);
const openChannels = () => open({ ...channelsPage, Page: channelsPage.ChannelsPage }, 0);
const openKnowledge = () => open({ ...factsPage, Page: factsPage.KnowledgePage }, 2);

const one = <E extends Element = HTMLElement>(selector: string): E => {
  const found = document.querySelectorAll<E>(selector);
  if (found.length !== 1) throw new Error(`${found.length} of ${selector}`);
  return found[0] as E;
};
const has = (selector: string) => document.querySelector(selector) !== null;
const textOf = (slot: string) => document.querySelector(`[data-slot="${slot}"]`)?.textContent;
const pressOn = async (selector: string) => {
  await press(one<HTMLButtonElement>(selector));
  await settle();
};
const isOff = (selector: string) => one(selector).getAttribute('aria-disabled') === 'true';
const lose = (stored: boolean, error?: () => Error) => {
  loses = error === undefined ? { stored } : { stored, error };
};

// ---------- the AI settings ----------

const SAVE = '[data-action="save"]';
const DISCARD = '[data-action="discard"]';
const SWITCH = '[data-setting="enabled"] [role="switch"]';
const NAME = '[data-setting="persona.botName"] input';
const shownOn = () => one(SWITCH).getAttribute('aria-checked') === 'true';
const state = () => textOf('save-state');
const sets = () =>
  callsOf('inbox.ai.settings.set').map(
    ({ input }) => input as { expectedVersion: number; settings: Settings },
  );

describe('the AI settings after a save whose answer got lost', () => {
  it.each([
    ['no answer', undefined],
    ['a time limit of the gateway', GATEWAY],
  ])('says "Saved" once they were read and hold it: %s', async (_, error) => {
    await openAi();
    await pressOn(SWITCH);
    lose(true, error);
    await pressOn(SAVE);
    expect(callsOf('inbox.ai.settings.get')).toHaveLength(2);
    expect([shownOn(), state()]).toEqual([true, ai.state.saved]);
    expect([has('[data-slot="failed-call"]'), has('[data-slot="lost-note"]')]).toEqual([
      false,
      false,
    ]);
    expect([isOff(SAVE), isOff(DISCARD)]).toEqual([true, true]);
    expect(document.activeElement).toBe(one(SAVE));
    // The next save names the version just read, and the next reader finds these settings.
    expect(queryClient.getQueryData(['inbox', 'ai-settings'])).toEqual(settings);
    await pressOn(SWITCH);
    await pressOn(SAVE);
    expect(sets()[1]?.expectedVersion).toBe(5);
    expect(settings.settings.enabled).toBe(false);
  });

  it('says that nothing was saved when it was not, and keeps what was changed', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(false);
    await pressOn(SAVE);
    expect(textOf('failed-call')).toBe(words.noAnswer);
    expect(textOf('lost-said')).toBe(ai.lost.notStored);
    expect([shownOn(), state(), isOff(SAVE)]).toEqual([true, ai.state.unsaved, false]);
    expect(has('[data-kept]')).toBe(false);
    // Put back, the page is as the server is: now "nothing changed" is certain.
    await pressOn(SWITCH);
    expect([shownOn(), state(), isOff(SAVE)]).toEqual([false, ai.state.clean, true]);
    await pressOn(SWITCH);
    await pressOn(SAVE);
    expect(state()).toBe(ai.state.saved);
    expect(has('[data-slot="lost-said"]')).toBe(false);
  });

  it('never calls the old value unchanged when it is put back before they could be read', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(true);
    readable = false;
    await pressOn(SAVE);
    expect(textOf('lost-note')).toContain(ai.lost.unknown);
    expect(state()).toBe(ai.state.unsaved);
    await pressOn(SWITCH);
    // The server has the AI on, and this page shows it off: it says that it does not know.
    expect([shownOn(), settings.settings.enabled]).toEqual([false, true]);
    expect([state(), isOff(SAVE)]).toEqual([ai.state.unsure, false]);

    readable = true;
    await pressOn(SAVE);
    expect(textOf('conflict-note')).toBe(ai.conflict);
    expect([shownOn(), state()]).toEqual([false, ai.state.unsaved]);
    await pressOn(SAVE);
    expect(settings).toMatchObject({ settings: { enabled: false }, version: 6 });
    expect([state(), isOff(SAVE)]).toEqual([ai.state.saved, true]);
  });

  it('reads them on "Try again", keeps the value put back as a change, and keeps the focus', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(true);
    readable = false;
    await pressOn(SAVE);
    await pressOn(SWITCH);
    readable = true;
    const again = held<void>();
    const answer = fake.answers['inbox.ai.settings.get'];
    fake.answers['inbox.ai.settings.get'] = async (input) => {
      await again.promise;
      return answer?.(input);
    };
    await pressOn('[data-slot="lost-note"] button');
    expect(one('[data-slot="lost-note"]').dataset.state).toBe('reading');
    expect(isOff(SAVE)).toBe(false);
    again.release();
    await settle();
    expect(has('[data-slot="lost-note"]')).toBe(false);
    expect([shownOn(), state(), isOff(SAVE)]).toEqual([false, ai.state.unsaved, false]);
    expect(document.activeElement).toBe(one('[data-slot="save-state"]'));
    await pressOn(SAVE);
    expect(sets()[1]).toMatchObject({ expectedVersion: 5, settings: { enabled: false } });
    expect(settings.settings.enabled).toBe(false);
  });

  it('shows what is stored after "Discard", not what the page had read before', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(true);
    readable = false;
    await pressOn(SAVE);
    // Not readable yet: the page goes back to what it knows and does not call it discarded.
    await pressOn(DISCARD);
    expect([shownOn(), state(), isOff(SAVE)]).toEqual([false, ai.state.unsure, false]);
    readable = true;
    await pressOn('[data-slot="lost-note"] button');
    expect([shownOn(), state(), isOff(SAVE)]).toEqual([true, ai.state.saved, true]);
    expect(sets()).toHaveLength(1);
  });

  it('says "discarded" after "Discard" once it is certain that nothing was stored', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(false);
    readable = false;
    await pressOn(SAVE);
    readable = true;
    await pressOn(DISCARD);
    expect([shownOn(), state(), isOff(SAVE)]).toEqual([false, ai.state.discarded, true]);
    expect(has('[data-slot="failed-call"]')).toBe(false);
  });

  it('takes the words of a later refusal away with what was discarded', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(false);
    readable = false;
    await pressOn(SAVE);
    fake.answers['inbox.ai.settings.set'] = () => {
      throw invalid({ path: 'settings', code: 'too_large' });
    };
    await pressOn(SAVE);
    expect(textOf('failed-call')).toBe(words.errors.too_large);
    readable = true;
    await pressOn(DISCARD);
    expect([shownOn(), state(), isOff(SAVE)]).toEqual([false, ai.state.discarded, true]);
    expect(has('[data-slot="failed-call"]')).toBe(false);
  });

  it('takes what somebody else stored, marks what it kept, and says so', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(false);
    const { persona, ...rest } = settings.settings;
    settings = {
      settings: { ...rest, persona: { ...persona, botName: 'Kim' } } as unknown as Settings,
      version: 9,
      issues: [],
    };
    await pressOn(SAVE);
    expect(textOf('lost-said')).toBe(ai.lost.changed);
    expect(one<HTMLInputElement>(NAME).value).toBe('Kim');
    expect([shownOn(), state()]).toEqual([true, ai.state.unsaved]);
    expect(one('[data-setting="enabled"] [data-kept]').dataset.kept).toBe('yours');
    await pressOn(SAVE);
    expect(settings).toMatchObject({ settings: { enabled: true, persona: { botName: 'Kim' } } });
  });

  it('claims no save when what is stored cannot be understood', async () => {
    settings.settings.enabled = true;
    await openAi();
    await pressOn(SWITCH);
    lose(false);
    // The server then answers its defaults, which are just what was sent: they are not stored.
    settings = {
      settings: defaultAiSettings() as unknown as Settings,
      version: 9,
      issues: [{ path: '', code: 'invalid_type' }],
    };
    await pressOn(SAVE);
    expect(has('[data-slot="unreadable"]')).toBe(true);
    expect(textOf('lost-said')).toBe(ai.lost.changed);
    expect(state()).not.toBe(ai.state.saved);
    expect(isOff(SAVE)).toBe(false);
  });

  it('stays unsure through a refusal of the next save, whose words stay too', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(true);
    readable = false;
    await pressOn(SAVE);
    const set = fake.answers['inbox.ai.settings.set'];
    fake.answers['inbox.ai.settings.set'] = () => {
      throw invalid({ path: 'settings', code: 'too_large' });
    };
    await pressOn(SAVE);
    expect(textOf('failed-call')).toBe(words.errors.too_large);
    expect(textOf('lost-note')).toContain(ai.lost.unknown);
    await pressOn(SWITCH);
    expect([state(), isOff(SAVE)]).toEqual([ai.state.unsure, false]);
    fake.answers['inbox.ai.settings.set'] = set as () => unknown;
    readable = true;
    await pressOn('[data-slot="lost-note"] button');
    // Put back, and on in truth: a change to save. The refusal was of another press.
    expect([shownOn(), state()]).toEqual([false, ai.state.unsaved]);
    expect(textOf('failed-call')).toBe(words.errors.too_large);
  });

  it('two times in a row still counts the value put back as a change', async () => {
    await openAi();
    await pressOn(SWITCH);
    readable = false;
    lose(true);
    await pressOn(SAVE);
    await pressOn(SWITCH);
    // This one is a conflict at the server, whose answer is lost as well.
    lose(false);
    readable = true;
    await pressOn(SAVE);
    expect([shownOn(), state(), isOff(SAVE)]).toEqual([false, ai.state.unsaved, false]);
    await pressOn(SAVE);
    expect(settings.settings.enabled).toBe(false);
  });

  it('puts no older settings in the place of a later save', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(false);
    const slow = held<unknown>();
    const old = settings;
    fake.answers['inbox.ai.settings.get'] = () => slow.promise;
    await pressOn(SAVE);
    expect(textOf('lost-note')).toBe(ai.lost.reading);
    await pressOn(SAVE);
    expect(state()).toBe(ai.state.saved);
    expect(has('[data-slot="lost-note"]')).toBe(false);
    slow.release(old);
    await settle();
    expect([shownOn(), state()]).toEqual([true, ai.state.saved]);
    expect(queryClient.getQueryData(['inbox', 'ai-settings'])).toEqual(settings);
  });

  it('takes newer settings read for another reason for no answer to the question', async () => {
    await openAi();
    await pressOn(SWITCH);
    lose(true);
    readable = false;
    await pressOn(SAVE);
    await pressOn(SWITCH);
    readable = true;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['inbox'] });
    });
    await settle();
    // The value put back is the person's: it is not replaced unseen.
    expect([shownOn(), state()]).toEqual([false, ai.state.unsure]);
  });

  it('asks before the page is left while it is not known what is stored', async () => {
    fake.answers['config.resolved'] = () => ({
      version: 1,
      config: {
        recordTypes: [],
        navigation: [],
        pages: [],
        roles: [],
        heldRoleIds: [],
        grants: {},
      },
    });
    fake.answers['branding.get'] = () => ({ name: 'Acme', logoUrl: null });
    const go = async (to: string) => {
      await act(async () => void router.navigate({ to }));
      await settle();
    };
    await mount(<RouterProvider router={router} />, queryClient);
    await go(SETUP_PAGES[1].path);
    await vi.waitFor(async () => {
      await settle();
      expect(has(SAVE)).toBe(true);
    });
    await pressOn(SWITCH);
    lose(true);
    readable = false;
    await pressOn(SAVE);
    await pressOn(SWITCH);
    expect(state()).toBe(ai.state.unsure);
    await go(SETUP_PAGES[0].path);
    expect(one('[role="dialog"]').textContent).toContain(ai.leave.unsure);
    await pressOn('[data-action="go"]');
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(SETUP_PAGES[0].path));
    readable = true;
    await go('/');
  });
});

// ---------- a channel ----------

const MODE = (mode: string) => `[data-channel="c1"] [data-mode="${mode}"]`;
const chosen = () => one('[data-channel="c1"] [aria-pressed="true"]').dataset.mode;
const modeSaid = () => textOf('mode-said');
const ACTION = (action: string) => `[data-channel="c1"] [data-action="${action}"]`;
const channelSaid = () => textOf('channel-said');

describe('a channel after an action whose answer got lost', () => {
  it('shows the AI mode as it is stored, and says "Saved" only when it is', async () => {
    await openAi();
    lose(true);
    await pressOn(MODE('auto'));
    expect([chosen(), modeSaid()]).toEqual(['auto', ai.channels.saved]);
    lose(false);
    await pressOn(MODE('off'));
    expect([chosen(), modeSaid()]).toEqual(['auto', words.noAnswer]);
    expect(one('[data-slot="mode-said"]').dataset.failed).toBe('true');
  });

  it('says that it does not know the AI mode, and then takes a press on the one it shows', async () => {
    await openAi();
    lose(true);
    readable = false;
    await pressOn(MODE('auto'));
    expect([chosen(), channels[0]?.aiMode]).toEqual(['off', 'auto']);
    expect(modeSaid()).toBe(`${words.noAnswer} ${words.notKnown}`);
    // Another refusal of the next press does not make it certain.
    const update = fake.answers['inbox.channels.update'];
    fake.answers['inbox.channels.update'] = () => {
      throw refusal('RATE_LIMITED');
    };
    await pressOn(MODE('off'));
    expect(modeSaid()).toBe(`${words.errors.RATE_LIMITED} ${words.notKnown}`);
    fake.answers['inbox.channels.update'] = update as () => unknown;
    readable = true;
    await pressOn(MODE('off'));
    expect([chosen(), modeSaid()]).toEqual(['auto', list.conflictRead]);
    await pressOn(MODE('off'));
    expect([chosen(), channels[0]?.aiMode, modeSaid()]).toEqual(['off', 'off', ai.channels.saved]);
    // Certain again: the chosen mode sends nothing.
    const calls = callsOf('inbox.channels.update').length;
    await pressOn(MODE('off'));
    expect(callsOf('inbox.channels.update')).toHaveLength(calls);
  });

  it.each([
    ['pause', 'active', list.done.pause, 'resume'],
    ['resume', 'paused', list.done.resume, 'pause'],
    ['off', 'active', list.done.off, 'resume'],
  ])('that went through is shown and said as done: %s', async (action, was, said, next) => {
    channels = channels.map((c) => ({ ...c, status: was }));
    await openChannels();
    lose(true);
    await pressOn(ACTION(action));
    expect(channelSaid()).toBe(said);
    expect(one('[data-slot="channel-said"]').dataset.failed).toBeUndefined();
    expect(has(ACTION(next))).toBe(true);
  });

  it('that did not go through, or cannot be looked up, is said as such', async () => {
    await openChannels();
    lose(false);
    await pressOn(ACTION('pause'));
    expect(channelSaid()).toBe(words.noAnswer);
    lose(true, GATEWAY);
    readable = false;
    await pressOn(ACTION('pause'));
    expect(channelSaid()).toContain(words.notKnown);
    expect(one('[data-slot="channel-said"]').dataset.failed).toBe('true');
  });

  it('is gone from the list when it was the removal', async () => {
    await openChannels();
    lose(true);
    await pressOn(ACTION('remove'));
    await pressOn('[data-action="confirm-remove"]');
    expect(has('[data-channel]')).toBe(false);
    expect(document.body.textContent).toContain(list.removed.replace('{{name}}', 'Try-out'));
    expect(document.body.textContent).not.toContain(words.noAnswer);
  });

  it.each([['pause'], ['remove']])('has the rest of the inbox read again: %s', async (action) => {
    await openChannels();
    queryClient.setQueryData(['inbox', 'ai-settings'], settings);
    lose(true);
    await pressOn(ACTION(action));
    if (action === 'remove') await pressOn('[data-action="confirm-remove"]');
    expect(queryClient.getQueryState(['inbox', 'ai-settings'])?.isInvalidated).toBe(true);
  });

  it('is saved again as it was, although the form got another refusal in between', async () => {
    await openChannels();
    await pressOn(ACTION('edit'));
    const save = async (name: string) => {
      await type(one<HTMLInputElement>('[data-field="name"]'), name);
      await pressOn('form [type="submit"]');
    };
    lose(true);
    await save('Other');
    const update = fake.answers['inbox.channels.update'];
    fake.answers['inbox.channels.update'] = () => {
      throw invalid({ path: 'name', code: 'invalid_name' });
    };
    await save('');
    fake.answers['inbox.channels.update'] = update as () => unknown;
    // Back to the name the form opened with, which is not the stored one.
    await save('Try-out');
    expect(has('form')).toBe(true);
    await save('Try-out');
    expect(has('form')).toBe(false);
    expect(channels[0]?.name).toBe('Try-out');
  });

  it.each([
    ['a conflict had it read again', '[type="submit"]'],
    ['a later change was answered', '[data-slot="renew-secret"]'],
  ])('is not sent as it is once %s', async (_, then) => {
    await openChannels();
    await pressOn(ACTION('edit'));
    await type(one<HTMLInputElement>('[data-field="name"]'), 'Other');
    lose(false);
    await pressOn('form [type="submit"]');
    // Somebody else changed it: the next save is a conflict. "Renew" is answered.
    if (then === '[type="submit"]') channels = channels.map((c) => ({ ...c, version: 8 }));
    await pressOn(`form ${then}`);
    expect(has('[data-slot="conflict-note"]')).toBe(then === '[type="submit"]');
    const sent = callsOf('inbox.channels.update').length;
    expect(sent).toBe(2);
    await type(one<HTMLInputElement>('[data-field="name"]'), 'Try-out');
    await pressOn('form [type="submit"]');
    expect(has('form')).toBe(false);
    expect(callsOf('inbox.channels.update')).toHaveLength(sent);
  });
});

// ---------- the facts ----------

const FACT = (action: string, id = 'f1') => `[data-fact="${id}"] [data-action="${action}"]`;
const factSaid = (id = 'f1') => one(`[data-fact="${id}"] [data-slot="fact-said"]`).textContent;
const factsSaid = () => textOf('facts-said');
const inForm = (label: string) => {
  const found = [...document.querySelectorAll('[role="dialog"] label')].find(
    (l) => l.textContent?.replace('*', '') === label,
  );
  return document.getElementById(found?.getAttribute('for') ?? '') as HTMLInputElement;
};
const submit = () => pressOn('[role="dialog"] button[type="submit"]');
const updates = () => callsOf('knowledge.items.update').map(({ input }) => input);

describe('a fact after a change whose answer got lost', () => {
  it.each([
    ['pin', knowledge.pinnedSaid],
    ['archive', knowledge.archivedSaid],
    ['down', 'Fact f1 is now 2 of 2 in Common questions.'],
  ])('that went through is said as done: %s', async (action, said) => {
    if (action === 'down') facts = [fact('f1', 1), fact('f2', 1)];
    await openKnowledge();
    lose(true);
    await pressOn(FACT(action));
    expect(factsSaid()).toBe(said.replace('{{title}}', 'Fact f1'));
    expect(document.body.textContent).not.toContain(words.noAnswer);
  });

  it.each([
    ['pin', words.noAnswer],
    ['archive', words.noAnswer],
    [
      'down',
      knowledge.moveStopped.replace('{{title}}', 'Fact f1').replace('{{reason}}', words.noAnswer),
    ],
  ])('that did not go through is said as failed: %s', async (action, said) => {
    await openKnowledge();
    lose(false);
    await pressOn(FACT(action));
    expect([factSaid(), factsSaid()]).toEqual([said, '']);
  });

  it.each([
    ['pin', `${words.noAnswer} ${words.notKnown}`],
    ['archive', `${words.noAnswer} ${words.notKnown}`],
    [
      'down',
      knowledge.moveUnknown.replace('{{title}}', 'Fact f1').replace('{{reason}}', words.noAnswer),
    ],
  ])('says that it is not known while the list cannot be read: %s', async (action, said) => {
    await openKnowledge();
    lose(true);
    readable = false;
    await pressOn(FACT(action));
    expect(factSaid()).toBe(said);
  });

  it('says so without a connection too, where the query library only holds the reading back', async () => {
    await openKnowledge();
    onlineManager.setOnline(false);
    lose(true);
    await pressOn(FACT('pin'));
    expect(factSaid()).toBe(`${words.noAnswer} ${words.notKnown}`);
  });

  it('closes the form as saved when the change is in the list', async () => {
    await openKnowledge();
    await pressOn(FACT('edit'));
    await type(inForm(knowledge.form.title), ' New  title ');
    lose(true);
    const store = fake.answers['knowledge.items.update'];
    fake.answers['knowledge.items.update'] = (input) =>
      store?.({ ...(input as object), title: 'New title' });
    await submit();
    expect(has('[role="dialog"]')).toBe(false);
    expect(factsSaid()).toBe(knowledge.savedSaid);
    expect(updates()).toHaveLength(1);
  });

  it('does not add a fact twice: the one in the list is the one that was sent', async () => {
    await openKnowledge();
    await press(button(knowledge.add));
    await type(inForm(knowledge.form.title), 'Fact f1 ');
    await type(inForm(knowledge.form.content), 'What we know.');
    lose(true);
    await submit();
    expect(has('[role="dialog"]')).toBe(false);
    expect(factsSaid()).toBe(knowledge.addedSaid);
    expect(facts).toHaveLength(3);
  });

  it('keeps the form when the fact was not added, although an older one is alike', async () => {
    facts = [fact('f1', 1, { category: 'services' })];
    await openKnowledge();
    await press(button(knowledge.add));
    await type(inForm(knowledge.form.title), 'Fact f1');
    await type(inForm(knowledge.form.content), 'What we know.');
    lose(false);
    await submit();
    expect(textOf('failed-call')).toBe(words.noAnswer);
    await submit();
    expect(has('[role="dialog"]')).toBe(false);
    expect(facts).toHaveLength(2);
  });

  it('looks for the fact before it is sent again, when the list could not be read at first', async () => {
    await openKnowledge();
    await press(button(knowledge.add));
    await type(inForm(knowledge.form.title), 'New');
    await type(inForm(knowledge.form.content), 'Known');
    lose(true);
    readable = false;
    await submit();
    // The page behind says that its list could not be read; this is the form's own refusal.
    expect(one('[role="dialog"] [data-slot="failed-call"]').textContent).toBe(words.noAnswer);
    // Still not to be read: nothing is sent, for it may be the second one.
    await submit();
    expect(has('[role="dialog"]')).toBe(true);
    expect(callsOf('knowledge.items.create')).toHaveLength(1);
    readable = true;
    await submit();
    expect(has('[role="dialog"]')).toBe(false);
    expect(callsOf('knowledge.items.create')).toHaveLength(1);
    expect(facts.map((f) => f.title)).toEqual(['Fact f1', 'Fact f2', 'New']);
  });

  it('does not send it again while the query library only holds the reading back', async () => {
    await openKnowledge();
    await press(button(knowledge.add));
    await type(inForm(knowledge.form.title), 'New');
    await type(inForm(knowledge.form.content), 'Known');
    // The browser calls itself offline, which it may do while the server can be reached.
    onlineManager.setOnline(false);
    lose(true);
    await submit();
    await submit();
    expect(one('[role="dialog"] [data-slot="failed-call"]').textContent).toBe(words.noAnswer);
    expect(callsOf('knowledge.items.create')).toHaveLength(1);
    expect(facts).toHaveLength(3);
  });

  it('takes no fact for its own that is pinned otherwise', async () => {
    await openKnowledge();
    await press(button(knowledge.add));
    await type(inForm(knowledge.form.title), 'New');
    await type(inForm(knowledge.form.content), 'Known');
    await pressOn('[role="dialog"] [role="checkbox"]');
    lose(false);
    // Somebody else adds the same words meanwhile, not pinned.
    facts = [...facts, fact('f8', 8, { category: 'services', title: 'New', content: 'Known' })];
    await submit();
    expect(one('[role="dialog"] [data-slot="failed-call"]').textContent).toBe(words.noAnswer);
    expect(factsSaid()).toBe('');
  });

  it('does not call a conflict read while the query library only holds the reading back', async () => {
    await openKnowledge();
    await pressOn(FACT('edit'));
    await type(inForm(knowledge.form.title), 'New title');
    facts = [fact('f1', 1, { version: 5 }), fact('f2', 2)];
    onlineManager.setOnline(false);
    await submit();
    expect(one('[data-slot="conflict-note"]').dataset.state).toBe('failed');
  });

  it('sends the old title once it is put back while the list could not be read', async () => {
    await openKnowledge();
    await pressOn(FACT('edit'));
    await type(inForm(knowledge.form.title), 'New title');
    lose(true);
    readable = false;
    await submit();
    expect(textOf('failed-call')).toContain(words.noAnswer);
    await type(inForm(knowledge.form.title), 'Fact f1');
    readable = true;
    await submit();
    // A conflict with the save nobody heard of: what was put back is still what was entered.
    expect(has('[data-slot="conflict-note"]')).toBe(true);
    expect(inForm(knowledge.form.title).value).toBe('Fact f1');
    await submit();
    expect(has('[role="dialog"]')).toBe(false);
    expect(updates().slice(1)).toEqual([
      { id: 'f1', expectedVersion: 1, title: 'Fact f1' },
      { id: 'f1', expectedVersion: 2, title: 'Fact f1' },
    ]);
    expect(facts[0]).toMatchObject({ title: 'Fact f1', version: 3 });
  });

  it('sends nothing for a title put back when the list says that nothing was stored', async () => {
    facts = [fact('f1', 1, { origin: 'website' }), fact('f2', 2)];
    await openKnowledge();
    await pressOn(FACT('edit'));
    await type(inForm(knowledge.form.title), 'New title');
    lose(false);
    await submit();
    expect(inForm(knowledge.form.title).value).toBe('New title');
    await type(inForm(knowledge.form.title), 'Fact f1');
    await submit();
    expect(has('[role="dialog"]')).toBe(false);
    expect(updates()).toHaveLength(1);
  });

  it('takes what somebody else stored meanwhile into the fields nobody touched', async () => {
    await openKnowledge();
    await pressOn(FACT('edit'));
    await type(inForm(knowledge.form.title), 'New title');
    lose(false);
    facts = [fact('f1', 1, { content: 'Theirs.', version: 5 }), fact('f2', 2)];
    await submit();
    expect(inForm(knowledge.form.title).value).toBe('New title');
    expect(inForm(knowledge.form.content).value).toBe('Theirs.');
    await submit();
    expect(updates()[1]).toEqual({ id: 'f1', expectedVersion: 5, title: 'New title' });
  });
});

// ---------- no connection ----------

describe('a save without a connection', () => {
  const back = async () => {
    await act(async () => onlineManager.setOnline(true));
    await settle();
  };

  it('of the AI settings is refused on the screen and never sent later', async () => {
    await openAi();
    await pressOn(SWITCH);
    onlineManager.setOnline(false);
    readable = false;
    lose(false);
    await pressOn(SAVE);
    expect(sets()).toHaveLength(1);
    expect(textOf('failed-call')).toBe(words.noAnswer);
    expect([state(), isOff(SAVE)]).toEqual([ai.state.unsaved, false]);
    readable = true;
    await back();
    expect(sets()).toHaveLength(1);
    expect(settings.version).toBe(4);
  });

  it('of a form is refused on the screen and never sent later', async () => {
    await openChannels();
    await pressOn(ACTION('edit'));
    await type(one<HTMLInputElement>('[data-field="name"]'), 'Other');
    onlineManager.setOnline(false);
    lose(false);
    await pressOn('form [type="submit"]');
    expect(callsOf('inbox.channels.update')).toHaveLength(1);
    expect(one('form [data-slot="failed-call"]').textContent).toBe(words.noAnswer);
    expect(describedBy(one('form [type="submit"]'))).toBe('');
    await back();
    expect(callsOf('inbox.channels.update')).toHaveLength(1);
    expect(channels[0]?.version).toBe(3);
  });
});
