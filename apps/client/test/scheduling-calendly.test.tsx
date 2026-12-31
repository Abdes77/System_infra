// The Calendly section of Settings, Scheduling (step TUI17S15b): when it is there, what it asks the
// server for, connecting with each refusal and a lost answer, disconnecting, and that none of it
// touches the hours being typed or their version. The app's API client is the real one and its link
// is a fake; the catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scheduleRulesSchema } from '@erp/api-contract/schedule';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '../src/api';
import { loadData, SchedulingPage } from '../src/views/settings/scheduling';

const stub = vi.hoisted(() => ({
  me: {
    features: [] as string[],
    grants: {} as Record<string, boolean>,
  },
  get: vi.fn(),
  set: vi.fn(),
  list: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
  /** The procedure path of every request that left the client. */
  requests: [] as string[],
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.');
      stub.requests.push(name);
      if (name === 'me.get') return stub.me;
      if (name === 'schedule.settings.get') return stub.get();
      if (name === 'schedule.settings.set') return stub.set(input);
      if (name === 'connections.list') return stub.list();
      if (name === 'schedule.calendly.connect') return stub.connect(input);
      if (name === 'schedule.calendly.disconnect') return stub.disconnect();
      throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    }
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const texts = en.meetings.settings;
const calendlyTexts = texts.calendly;
const i18n = await initI18n({
  lang: 'en',
  fetcher: async () => ({ ok: true, json: async () => en }),
  loadPath: '/locales/{{lng}}.json',
});

type Rules = ReturnType<typeof scheduleRulesSchema.parse>;
const rules = (over: Partial<Rules> = {}): Rules => ({
  ...scheduleRulesSchema.parse({ timeZone: 'Europe/Stockholm' }),
  ...over,
});

const unconnected = { connected: false, connectionId: null, syncedAt: null, errorCode: null };
const connected = (over: Record<string, unknown> = {}) => ({
  connected: true,
  connectionId: 'c1',
  syncedAt: null as string | null,
  errorCode: null as string | null,
  ...over,
});
const settings = (over: Record<string, unknown> = {}) => ({
  rules: rules(),
  version: 3,
  binding: { bound: true, issues: [] },
  calendly: unconnected,
  ...over,
});
const connection = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Account ${id}`,
  connector: 'calendly',
  status: 'active',
  ...over,
});
const refusal = (code: string, data?: unknown) => Object.assign(new Error(code), { code, data });
const invalid = (code: string) => refusal('VALIDATION', { issues: [{ path: 'calendly', code }] });

let host: HTMLElement;
let root: Root;

const everything = () => ({
  features: ['schedule.core', 'schedule.calendly', 'connectors.core'],
  grants: { customize: true, 'config.edit.workflows': true },
});

beforeEach(() => {
  window.history.replaceState(null, '', '/settings/scheduling');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  stub.me = everything();
  stub.get.mockReset();
  stub.get.mockResolvedValue(settings());
  stub.set.mockReset();
  stub.set.mockImplementation(async (input: { rules: Rules; expectedVersion: number }) =>
    settings({ rules: input.rules, version: input.expectedVersion + 1 }),
  );
  stub.list.mockReset();
  stub.list.mockResolvedValue({ items: [connection('c1')] });
  stub.connect.mockReset();
  stub.connect.mockResolvedValue(connected());
  stub.disconnect.mockReset();
  stub.disconnect.mockResolvedValue(unconnected);
  stub.requests.length = 0;
  queryClient.clear();
});

afterEach(() => {
  onlineManager.setOnline(true);
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

async function settle() {
  for (let i = 0; i < 8; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function render() {
  const rootRoute = createRootRoute({ component: Outlet });
  const page = createRoute({
    getParentRoute: () => rootRoute,
    path: '/settings/scheduling',
    component: SchedulingPage,
  });
  const connections = createRoute({
    getParentRoute: () => rootRoute,
    path: '/settings/connections',
    component: () => <p>The connections</p>,
  });
  const router = createRouter({ routeTree: rootRoute.addChildren([page, connections]) });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
}

const text = () => document.body.textContent ?? '';
const section = () =>
  host.querySelector<HTMLElement>(
    'section[aria-labelledby="scheduling-calendly-title"]',
  ) as HTMLElement;
const button = (label: string, within: ParentNode = document.body) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const state = () => document.getElementById('scheduling-calendly-state') as HTMLElement;
const alertText = () => document.getElementById('scheduling-calendly-notice')?.textContent;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const link = () => section().querySelector<HTMLAnchorElement>('a');
const calls = (name: string) => stub.requests.filter((r) => r === name).length;
const meetingMinutes = () =>
  document.querySelector<HTMLInputElement>('[id="scheduling-meetingMinutes"]') as HTMLInputElement;

async function click(target: HTMLElement) {
  await act(async () => target.click());
  await settle();
}
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function key(target: Element, name: string) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
  });
  await settle();
}
const goOnline = (online: boolean) =>
  act(async () => {
    onlineManager.setOnline(online);
  });
const connect = () => click(button(calendlyTexts.connect, section()));
async function disconnect() {
  await click(button(calendlyTexts.disconnect, section()));
  await click(button(calendlyTexts.disconnect, dialog() as HTMLElement));
}

describe('when the section is there', () => {
  it('is not without the feature, and asks for nothing of it', async () => {
    stub.me.features = ['schedule.core', 'connectors.core'];
    await render();
    expect(section()).toBeNull();
    expect(text()).not.toContain(calendlyTexts.intro);
    await act(async () => loadData(stub.me as never, queryClient));
    expect(calls('connections.list')).toBe(0);
  });

  it('loads the connections with the page’s data, only with connectors and their right', async () => {
    await loadData(stub.me as never, queryClient);
    expect(calls('connections.list')).toBe(1);
    for (const me of [
      { ...everything(), features: ['schedule.core', 'schedule.calendly'] },
      { ...everything(), grants: { customize: true } },
    ]) {
      queryClient.clear();
      stub.requests.length = 0;
      await loadData(me as never, queryClient);
      expect(calls('connections.list')).toBe(0);
    }
  });

  for (const [name, state] of [
    ['not connected', unconnected],
    ['connected', connected()],
  ] as const) {
    it(`without connectors says what is missing when ${name}, with no link and no list`, async () => {
      stub.me.features = ['schedule.core', 'schedule.calendly'];
      stub.get.mockResolvedValue(settings({ calendly: state }));
      await render();
      expect(link()).toBeNull();
      expect(calls('connections.list')).toBe(0);
      if (state.connected) {
        expect(text()).toContain(calendlyTexts.connected);
        expect(button(calendlyTexts.disconnect, section())).toBeDefined();
      } else {
        expect(section().textContent).toContain(calendlyTexts.connectorsOff);
        expect(button(calendlyTexts.connect, section())).toBeUndefined();
      }
    });
  }

  it('says so to a member who may not see the connections', async () => {
    stub.me.grants = { customize: true };
    await render();
    expect(section().textContent).toContain(calendlyTexts.noRight);
    expect(link()).toBeNull();
    expect(calls('connections.list')).toBe(0);
  });

  it('shows loading, then an error with "Try again" that reads again', async () => {
    let fail: (e: Error) => void = () => {};
    stub.list.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await render();
    expect(section().textContent).toContain(en.meetings.loading);
    await act(async () => fail(refusal('INTERNAL_SERVER_ERROR')));
    await settle();
    expect(section().textContent).toContain(en.meetings.loadFailed);
    const again = button(en.meetings.tryAgain, section());
    again.focus();
    await click(again);
    expect(button(calendlyTexts.connect, section())).toBeDefined();
    expect(document.activeElement?.id).toBe('scheduling-calendly');
  });
});

describe('choosing a connection', () => {
  it('leads to Connections when there is no Calendly connection', async () => {
    stub.list.mockResolvedValue({ items: [connection('o', { connector: 'slack' })] });
    await render();
    expect(section().textContent).toContain(calendlyTexts.none);
    expect(link()?.textContent).toBe(calendlyTexts.add);
    expect(link()?.getAttribute('href')).toBe('/settings/connections');
    expect(button(calendlyTexts.connect, section())).toBeUndefined();
    await click(link() as HTMLAnchorElement);
    expect(text()).toContain('The connections');
  });

  it('says when the only one is switched off', async () => {
    stub.list.mockResolvedValue({ items: [connection('c1', { status: 'disabled' })] });
    await render();
    expect(section().textContent).toContain(calendlyTexts.inactive);
    expect(link()?.textContent).toBe(calendlyTexts.open);
    expect(button(calendlyTexts.connect, section())).toBeUndefined();
  });

  it('offers the active Calendly ones and connects the chosen one', async () => {
    stub.list.mockResolvedValue({
      items: [
        connection('off', { status: 'disabled' }),
        connection('c1'),
        connection('c2'),
        connection('o', { connector: 'slack' }),
      ],
    });
    await render();
    const trigger = section().querySelector('[data-slot="select-trigger"]') as HTMLElement;
    expect(trigger.textContent).toBe('Account c1');
    expect(section().querySelector('label')?.getAttribute('for')).toBe(trigger.id);
    expect(trigger.className).toContain('max-md:data-[size=default]:h-11');
    await key(trigger, 'Enter');
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((o) => o.textContent)).toEqual(['Account c1', 'Account c2']);
    for (const option of options) expect(option.className).toContain('max-md:min-h-11');
    await key(options[1] as HTMLElement, 'Enter');
    await connect();
    expect(stub.connect).toHaveBeenCalledWith({ connectionId: 'c2' });
  });
});

describe('connecting', () => {
  it('shows it connected and leaves the typed hours and their version alone', async () => {
    await render();
    await type(meetingMinutes(), '45');
    stub.get.mockResolvedValue(settings({ calendly: connected(), version: 9 }));
    await connect();
    expect(stub.connect).toHaveBeenCalledWith({ connectionId: 'c1' });
    expect(state().textContent).toBe(calendlyTexts.connected);
    expect(document.activeElement).toBe(state());
    expect(section().textContent).toContain(calendlyTexts.neverChecked);
    expect(button(calendlyTexts.connect, section())).toBeUndefined();
    expect(calls('schedule.settings.get')).toBe(1);
    expect(meetingMinutes().value).toBe('45');
    await click(button(texts.save));
    expect(stub.set.mock.calls[0]?.[0]).toMatchObject({ expectedVersion: 3 });
    expect(text()).toContain(texts.saved);
    expect(text()).not.toContain(texts.conflict);
  });

  it('is busy while the call is out, and a second press does nothing', async () => {
    let done: (value: unknown) => void = () => {};
    stub.connect.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await render();
    const press = button(calendlyTexts.connect, section());
    await act(async () => {
      press.click();
      press.click();
    });
    await settle();
    expect(press.getAttribute('aria-busy')).toBe('true');
    expect(press.getAttribute('aria-disabled')).toBe('true');
    await click(press);
    expect(calls('schedule.calendly.connect')).toBe(1);
    await act(async () => done(connected()));
    await settle();
    expect(state().textContent).toBe(calendlyTexts.connected);
  });

  for (const [name, error, shown] of [
    ['a refused call', invalid('schedule_calendly_call_failed'), 'schedule_calendly_call_failed'],
    ['an unreadable key', invalid('secrets_unavailable'), 'secrets_unavailable'],
    [
      'the feature switched off',
      refusal('VALIDATION', { issues: [{ path: 'connectionId', code: 'feature_off' }] }),
      'feature_off',
    ],
    ['another refusal', invalid('invalid_format'), 'general'],
  ] as const) {
    it(`says why after ${name}, and reads nothing`, async () => {
      stub.connect.mockRejectedValue(error);
      await render();
      await connect();
      expect(alertText()).toBe(calendlyTexts.error[shown]);
      expect(document.activeElement?.id).toBe('scheduling-calendly-notice');
      expect(button(calendlyTexts.connect, section())).toBeDefined();
      expect(calls('schedule.settings.get')).toBe(1);
      expect(calls('connections.list')).toBe(1);
      // The next try takes the words away.
      stub.connect.mockResolvedValue(connected());
      await connect();
      expect(alertText()).toBeUndefined();
      expect(state().textContent).toBe(calendlyTexts.connected);
    });
  }

  it('shows the connection somebody else made', async () => {
    stub.connect.mockRejectedValue(refusal('CONFLICT', { reason: 'schedule_calendly_connected' }));
    await render();
    stub.get.mockResolvedValue(settings({ calendly: connected({ connectionId: 'c9' }) }));
    await connect();
    expect(alertText()).toBe(calendlyTexts.error.schedule_calendly_connected);
    expect(document.activeElement?.id).toBe('scheduling-calendly-notice');
    expect(state().textContent).toBe(calendlyTexts.connected);
    expect(button(calendlyTexts.disconnect, section())).toBeDefined();
  });

  it('is done when an earlier try without an answer had connected it', async () => {
    stub.connect.mockRejectedValue(refusal('CONFLICT', { reason: 'schedule_calendly_connected' }));
    await render();
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await connect();
    expect(alertText()).toBeUndefined();
    expect(state().textContent).toBe(calendlyTexts.connected);
  });

  it('does not say it is connected when it was disconnected again meanwhile', async () => {
    stub.connect.mockRejectedValue(refusal('CONFLICT', { reason: 'schedule_calendly_connected' }));
    await render();
    await connect();
    expect(alertText()).toBe(calendlyTexts.error.general);
    expect(button(calendlyTexts.connect, section())).toBeDefined();
  });

  it('after a lost answer does not take somebody else’s connection for its own', async () => {
    stub.connect.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    await render();
    stub.get.mockResolvedValue(settings({ calendly: connected({ connectionId: 'c9' }) }));
    await connect();
    expect(alertText()).toBe(calendlyTexts.error.schedule_calendly_connected);
    expect(state().textContent).toBe(calendlyTexts.connected);
  });

  it('says it is the plan, not the connection, when the connection is still there', async () => {
    stub.connect.mockRejectedValue(refusal('NOT_FOUND'));
    await render();
    await connect();
    expect(calls('connections.list')).toBe(2);
    expect(alertText()).toBe(calendlyTexts.error.feature_off);
  });

  it('reads the list again when the connection is gone', async () => {
    stub.connect.mockRejectedValue(refusal('NOT_FOUND'));
    await render();
    stub.list.mockResolvedValue({ items: [connection('c2')] });
    await connect();
    expect(alertText()).toBe(calendlyTexts.error.NOT_FOUND);
    expect(calls('connections.list')).toBe(2);
    expect(section().querySelector('[data-slot="select-trigger"]')?.textContent).toBe('Account c2');
  });

  it('says a refusal of the workspace in its words', async () => {
    stub.connect.mockRejectedValue(refusal('FORBIDDEN'));
    await render();
    await connect();
    expect(alertText()).toBe(texts.forbidden);
    expect(calls('schedule.settings.get')).toBe(1);
  });

  for (const [code, words] of [
    ['INTERNAL_SERVER_ERROR', en.meetings.error.no_answer],
    ['TENANT_BUSY', en.meetings.error.TENANT_BUSY.write],
    ['SERVICE_UNAVAILABLE', en.meetings.error.SERVICE_UNAVAILABLE.write],
  ] as const) {
    it(`after no answer (${code}) reads the state and says nothing when it is connected`, async () => {
      stub.connect.mockRejectedValue(refusal(code));
      await render();
      await type(meetingMinutes(), '45');
      stub.get.mockResolvedValue(settings({ calendly: connected(), version: 9 }));
      await connect();
      expect(calls('schedule.settings.get')).toBe(2);
      expect(state().textContent).toBe(calendlyTexts.connected);
      expect(alertText()).toBeUndefined();
      expect(meetingMinutes().value).toBe('45');
      await click(button(texts.save));
      expect(stub.set.mock.calls[0]?.[0]).toMatchObject({ expectedVersion: 3 });
    });

    it(`after no answer (${code}) says it is not known when it is not connected`, async () => {
      stub.connect.mockRejectedValue(refusal(code));
      await render();
      await connect();
      expect(calls('schedule.settings.get')).toBe(2);
      expect(alertText()).toBe(words);
      expect(button(calendlyTexts.connect, section())).toBeDefined();
    });
  }

  it('says it is not known when the state cannot be read either', async () => {
    stub.connect.mockRejectedValue(new Error('offline'));
    await render();
    stub.get.mockRejectedValue(new Error('offline'));
    await connect();
    expect(alertText()).toBe(en.meetings.error.no_answer);
    expect(button(calendlyTexts.connect, section())).toBeDefined();
    // A later read shows it did connect: the words are no longer true.
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await act(async () => queryClient.refetchQueries({ queryKey: ['schedule', 'settings'] }));
    await settle();
    expect(state().textContent).toBe(calendlyTexts.connected);
    expect(alertText()).toBeUndefined();
  });

  it('is tried at once offline, and nothing is sent later', async () => {
    stub.connect.mockRejectedValue(new Error('offline'));
    await render();
    stub.get.mockRejectedValue(new Error('offline'));
    await goOnline(false);
    await connect();
    expect(calls('schedule.calendly.connect')).toBe(1);
    expect(alertText()).toBe(en.meetings.error.no_answer);
    await goOnline(true);
    await settle();
    expect(calls('schedule.calendly.connect')).toBe(1);
  });

  it('leaves the keyboard with a member who went on typing the hours', async () => {
    let done: (value: unknown) => void = () => {};
    stub.connect.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await render();
    await connect();
    act(() => meetingMinutes().focus());
    await act(async () => done(connected()));
    await settle();
    expect(state().textContent).toBe(calendlyTexts.connected);
    expect(document.activeElement).toBe(meetingMinutes());
  });

  it('is still busy after leaving the page and coming back, and shows how it ended', async () => {
    let done: (value: unknown) => void = () => {};
    stub.connect.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await render();
    await connect();
    act(() => root.unmount());
    root = createRoot(host);
    await render();
    const press = button(calendlyTexts.connect, section());
    expect(press.getAttribute('aria-busy')).toBe('true');
    await click(press);
    expect(calls('schedule.calendly.connect')).toBe(1);
    await act(async () => done(connected()));
    await settle();
    expect(state().textContent).toBe(calendlyTexts.connected);
  });

  for (const [name, start] of [
    ['a save', () => click(button(texts.save))],
    [
      'a read',
      async () => {
        await act(async () => {
          void queryClient.refetchQueries({ queryKey: ['schedule', 'settings'] });
        });
      },
    ],
  ] as const) {
    it(`stays connected when ${name} that began before answers after it`, async () => {
      await render();
      let answer: (value: unknown) => void = () => {};
      const late = new Promise((resolve) => (answer = resolve));
      stub.set.mockReturnValue(late);
      stub.get.mockReturnValue(late);
      await start();
      await connect();
      expect(state().textContent).toBe(calendlyTexts.connected);
      await act(async () => answer(settings({ version: 4 })));
      await settle();
      expect(state().textContent).toBe(calendlyTexts.connected);
      // What a later read says counts again.
      stub.get.mockResolvedValue(settings({ version: 4 }));
      await act(async () => queryClient.refetchQueries({ queryKey: ['schedule', 'settings'] }));
      await settle();
      expect(button(calendlyTexts.connect, section())).toBeDefined();
    });
  }
});

describe('once somebody else is signed in', () => {
  const user = (id: string) => ({ ...everything(), user: { id }, tenant: { id: 't1' } });
  const secondSignsIn = () => act(async () => void queryClient.setQueryData(['me'], user('u2')));
  const cached = () =>
    queryClient.getQueryData<{ calendly: { connected: boolean } }>(['schedule', 'settings']);
  const late = () => {
    let answer!: (value: unknown) => void;
    let refuse!: (error: unknown) => void;
    const promise = new Promise((resolve, reject) => {
      [answer, refuse] = [resolve, reject];
    });
    return { promise, answer, refuse };
  };

  beforeEach(() => {
    stub.me = user('u1') as never;
  });

  it('puts no late answer into the cache', async () => {
    await render();
    const answer = late();
    stub.connect.mockReturnValueOnce(answer.promise);
    await connect();
    await secondSignsIn();
    await settle();
    answer.answer(connected());
    await settle();
    expect(cached()?.calendly.connected).toBe(false);
  });

  for (const code of ['NOT_FOUND', 'INTERNAL_SERVER_ERROR']) {
    it(`reads nothing after a late refusal (${code})`, async () => {
      await render();
      const answer = late();
      stub.connect.mockReturnValueOnce(answer.promise);
      await connect();
      await secondSignsIn();
      await settle();
      const asked = stub.requests.length;
      answer.refuse(refusal(code));
      await settle();
      expect(stub.requests.slice(asked)).toEqual([]);
    });
  }

  it('puts no late list of connections into the cache', async () => {
    await render();
    stub.connect.mockRejectedValueOnce(refusal('NOT_FOUND'));
    const list = late();
    stub.list.mockReturnValueOnce(list.promise);
    await connect();
    await secondSignsIn();
    await settle();
    list.answer({ items: [connection('of-the-first')] });
    await settle();
    expect(JSON.stringify(queryClient.getQueryData(['connections']))).not.toContain('of-the-first');
  });
});

describe('a connected account', () => {
  it('shows the last check and the last error in words', async () => {
    const syncedAt = '2026-12-20T10:30:00.000Z';
    stub.get.mockResolvedValue(
      settings({ calendly: connected({ syncedAt, errorCode: 'http_401' }) }),
    );
    await render();
    const time = new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(syncedAt));
    // `syncedAt` is the last check that found it working, not the one that failed.
    expect(section().textContent).toContain(`Last check that worked: ${time}`);
    expect(section().textContent).toContain(calendlyTexts.lastError);
    expect(section().textContent).not.toContain('http_401');
  });

  it('has no error line while the last check went well', async () => {
    const syncedAt = '2026-12-20T10:30:00.000Z';
    stub.get.mockResolvedValue(settings({ calendly: connected({ syncedAt }) }));
    await render();
    expect(section().textContent).toContain('Last check: Dec 20, 2026');
    expect(section().textContent).not.toContain(calendlyTexts.lastError);
  });

  it('does not call an account whose first check failed not checked', async () => {
    stub.get.mockResolvedValue(settings({ calendly: connected({ errorCode: 'http_401' }) }));
    await render();
    expect(section().textContent).toContain(calendlyTexts.lastError);
    expect(section().textContent).not.toContain(calendlyTexts.neverChecked);
  });

  it('asks before it disconnects, and keeps it when the answer is no', async () => {
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await render();
    await click(button(calendlyTexts.disconnect, section()));
    expect(dialog()?.textContent).toContain(calendlyTexts.disconnectTitle);
    expect(dialog()?.textContent).toContain(calendlyTexts.disconnectText);
    // On the screen also from right to left: `DialogContent` centres for the other.
    expect(dialog()?.className).toContain('rtl:translate-x-[50%]');
    await click(button(calendlyTexts.keep));
    expect(dialog()).toBeNull();
    expect(calls('schedule.calendly.disconnect')).toBe(0);
    expect(state().textContent).toBe(calendlyTexts.connected);
    expect(document.activeElement).toBe(button(calendlyTexts.disconnect, section()));
  });

  it('disconnects when confirmed, and leaves the typed hours alone', async () => {
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await render();
    await type(meetingMinutes(), '45');
    await disconnect();
    expect(calls('schedule.calendly.disconnect')).toBe(1);
    expect(state().textContent).toBe(calendlyTexts.disconnected);
    expect(document.activeElement).toBe(state());
    // Hidden while empty it could take no focus and would not be announced.
    expect(state().className).not.toContain('hidden');
    expect(button(calendlyTexts.connect, section())).toBeDefined();
    expect(meetingMinutes().value).toBe('45');
    await click(button(texts.save));
    expect(stub.set.mock.calls[0]?.[0]).toMatchObject({ expectedVersion: 3 });
  });

  it('is busy while the call is out, and asks nothing on a second press', async () => {
    stub.disconnect.mockReturnValue(new Promise(() => {}));
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await render();
    await disconnect();
    const press = button(calendlyTexts.disconnect, section());
    expect(press.getAttribute('aria-busy')).toBe('true');
    await click(press);
    expect(dialog()).toBeNull();
    expect(calls('schedule.calendly.disconnect')).toBe(1);
  });

  it('says why a disconnect was refused and stays connected', async () => {
    stub.disconnect.mockRejectedValue(invalid('schedule_calendly_call_failed'));
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await render();
    await disconnect();
    expect(alertText()).toBe(calendlyTexts.error.schedule_calendly_call_failed);
    expect(state().textContent).toBe(calendlyTexts.connected);
  });

  it('reads no list for a refused disconnect without connectors', async () => {
    stub.me.features = ['schedule.core', 'schedule.calendly'];
    stub.disconnect.mockRejectedValue(refusal('NOT_FOUND'));
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await render();
    await disconnect();
    // It names no connection, so none can be gone: the feature was switched off.
    expect(alertText()).toBe(calendlyTexts.error.feature_off);
    expect(calls('connections.list')).toBe(0);
  });

  it('after a lost answer is disconnected when the read says so', async () => {
    stub.disconnect.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await render();
    stub.get.mockResolvedValue(settings());
    await disconnect();
    expect(alertText()).toBeUndefined();
    expect(button(calendlyTexts.connect, section())).toBeDefined();
  });

  it('after a lost answer is not known when the read still has it', async () => {
    stub.disconnect.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await render();
    await disconnect();
    expect(alertText()).toBe(en.meetings.error.no_answer);
    expect(state().textContent).toBe(calendlyTexts.connected);
  });

  it('is tried at once offline, and nothing is sent later', async () => {
    stub.disconnect.mockRejectedValue(new Error('offline'));
    stub.get.mockResolvedValue(settings({ calendly: connected() }));
    await render();
    stub.get.mockRejectedValue(new Error('offline'));
    await goOnline(false);
    await disconnect();
    expect(calls('schedule.calendly.disconnect')).toBe(1);
    expect(alertText()).toBe(en.meetings.error.no_answer);
    await goOnline(true);
    await settle();
    expect(calls('schedule.calendly.disconnect')).toBe(1);
  });
});
