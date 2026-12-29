// The page Settings, Scheduling (step TUI17S15a): the right and the feature, the hours and rules
// with their problems, saving with the version, the conflict, a lost answer, leaving with unsaved
// changes and setting up. The app's API client is the real one and its link is a fake; the catalog
// is the real English one; the page runs in a router of its own with the browser history, so leaving
// is the app's own navigation.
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
import { SchedulingPage } from '../src/views/settings/scheduling';

const stub = vi.hoisted(() => ({
  me: {
    features: [] as string[],
    grants: {} as Record<string, boolean>,
  },
  get: vi.fn(),
  set: vi.fn(),
  bind: vi.fn(),
  /** The procedure path of every request that left the client. */
  requests: [] as string[],
}));

// The fake is the link, under the real client of `src/api.ts`: a call the client keeps to itself
// (a procedure whose name is one of JavaScript's, as `bind`) never gets here.
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.');
      stub.requests.push(name);
      if (name === 'me.get') return stub.me;
      if (name === 'schedule.settings.get') return stub.get();
      if (name === 'schedule.settings.set') return stub.set(input);
      if (name === 'schedule.settings.bind') return stub.bind();
      throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    }
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const texts = en.meetings.settings;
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
const settings = (over: Record<string, unknown> = {}) => ({
  rules: rules(),
  version: 3,
  binding: { bound: true, issues: [] as { code: string; key: string }[] },
  calendly: { connected: false, connectionId: null, syncedAt: null, errorCode: null },
  ...over,
});
const refusal = (code: string, data?: unknown) => Object.assign(new Error(code), { code, data });

let host: HTMLElement;
let root: Root;
let router: { history: { push(to: string): void; location: { pathname: string } } };

beforeEach(() => {
  window.history.replaceState(null, '', '/settings/scheduling');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  stub.me = { features: ['schedule.core'], grants: { customize: true } };
  stub.get.mockReset();
  stub.get.mockResolvedValue(settings());
  stub.set.mockReset();
  stub.set.mockImplementation(async (input: { rules: Rules; expectedVersion: number }) =>
    settings({ rules: input.rules, version: input.expectedVersion + 1 }),
  );
  stub.bind.mockReset();
  stub.requests.length = 0;
  queryClient.clear();
});

afterEach(() => {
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
  const elsewhere = createRoute({
    getParentRoute: () => rootRoute,
    path: '/elsewhere',
    component: () => <p>Elsewhere</p>,
  });
  const made = createRouter({ routeTree: rootRoute.addChildren([page, elsewhere]) });
  router = made;
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={made as never} />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
}

const text = () => document.body.textContent ?? '';
const el = <E extends HTMLElement = HTMLInputElement>(id: string) =>
  document.querySelector<E>(`[id="scheduling-${id}"]`) as E;
const errorOf = (path: string) => el<HTMLElement>(`${path}-error`)?.textContent;
const day = (name: string) => host.querySelector(`fieldset[data-day="${name}"]`) as HTMLElement;
const times = (name: string) =>
  [...day(name).querySelectorAll<HTMLInputElement>('input[type="time"]')].map((i) => i.value);
const button = (label: string, within: ParentNode = document.body) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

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
const press = () => click(button(texts.save));
const sent = () => stub.set.mock.calls.at(-1)?.[0] as { rules: Rules; expectedVersion: number };
const closed = (name: string) => el<HTMLButtonElement>(`weekly.${name}-closed`);

describe('who gets the page', () => {
  for (const [name, me] of [
    ['no feature', { features: ['core'], grants: { customize: true } }],
    ['no right', { features: ['schedule.core'], grants: { customize: false } }],
  ] as const) {
    it(`shows not found and reads nothing with ${name}`, async () => {
      stub.me = { features: [...me.features], grants: { ...me.grants } };
      await render();
      expect(host.querySelector('h1')?.textContent).toBe('Page not found');
      expect(host.querySelector('form')).toBeNull();
      expect(stub.get).not.toHaveBeenCalled();
    });
  }
});

describe('loading', () => {
  it('shows the stored rules', async () => {
    await render();
    expect(host.querySelector('h1')?.textContent).toBe(texts.title);
    expect(times('monday')).toEqual(['09:00', '16:00']);
    expect(times('saturday')).toEqual([]);
    expect(closed('saturday').getAttribute('aria-checked')).toBe('true');
    expect(closed('monday').getAttribute('aria-checked')).toBe('false');
    expect(el('meetingMinutes').value).toBe('60');
    expect(el('maxPerDay').disabled).toBe(true);
    expect(el<HTMLElement>('timeZone').textContent).toBe('Europe/Stockholm');
    expect(host.querySelector('[data-slot="set-up"]')).toBeNull();
    expect(stub.get).toHaveBeenCalledTimes(1);
  });

  it('shows loading, then an error with "Try again" that reads again', async () => {
    let fail: (e: Error) => void = () => {};
    stub.get.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await render();
    expect(text()).toContain(en.meetings.loading);
    await act(async () => fail(refusal('INTERNAL_SERVER_ERROR')));
    await settle();
    expect(text()).toContain(en.meetings.loadFailed);
    await click(button(en.meetings.tryAgain));
    expect(el('meetingMinutes').value).toBe('60');
  });
});

describe('field problems', () => {
  it('stands each at its field, focuses the first and sends nothing', async () => {
    await render();
    await type(el('weekly.monday.0.close'), '08:00');
    await type(el('meetingMinutes'), '32');
    await type(el('maxDaysAhead'), '181');
    await press();
    expect(errorOf('weekly.monday.0.close')).toBe(texts.problem.closeBeforeOpen);
    expect(errorOf('meetingMinutes')).toBe('Use steps of 5.');
    expect(errorOf('maxDaysAhead')).toBe('Use at most 180.');
    const close = el('weekly.monday.0.close');
    expect(close.getAttribute('aria-invalid')).toBe('true');
    expect(close.getAttribute('aria-describedby')).toBe('scheduling-weekly.monday.0.close-error');
    expect(document.activeElement).toBe(close);
    expect(stub.set).not.toHaveBeenCalled();
    // Corrected, the problem goes.
    await type(close, '17:00');
    expect(errorOf('weekly.monday.0.close')).toBeUndefined();
    expect(close.getAttribute('aria-invalid')).toBe('false');
  });

  it('names overlapping hours', async () => {
    await render();
    await click(button(texts.hours.add, day('monday')));
    expect(document.activeElement).toBe(el('weekly.monday.1.open'));
    await type(el('weekly.monday.1.open'), '15:00');
    await type(el('weekly.monday.1.close'), '18:00');
    await press();
    expect(errorOf('weekly.monday.1.open')).toBe(texts.problem.overlap);
  });

  it('offers no fifth span', async () => {
    await render();
    for (let i = 0; i < 3; i++) await click(button(texts.hours.add, day('monday')));
    expect(times('monday')).toHaveLength(8);
    expect(button(texts.hours.add, day('monday'))).toBeUndefined();
  });

  it('asks for what is empty instead of saving a default', async () => {
    await render();
    await type(el('minLeadHours'), '');
    await press();
    expect(errorOf('minLeadHours')).toBe(texts.problem.required);
    expect(stub.set).not.toHaveBeenCalled();
  });

  it('shows the server’s VALIDATION issues at their fields', async () => {
    stub.set.mockRejectedValueOnce(
      refusal('VALIDATION', {
        issues: [
          { path: 'maxDaysAhead', code: 'too_big' },
          { path: 'weekly.monday.0.open', code: 'overlap' },
        ],
      }),
    );
    await render();
    await press();
    expect(errorOf('weekly.monday.0.open')).toBe(texts.problem.overlap);
    expect(errorOf('maxDaysAhead')).toBe('Use at most 180.');
    expect(document.activeElement).toBe(el('weekly.monday.0.open'));
    await type(el('maxDaysAhead'), '20');
    expect(errorOf('maxDaysAhead')).toBeUndefined();
  });

  it('shows what the contract refuses at the server (BAD_REQUEST) at its field, not as unknown', async () => {
    // The form oRPC gives a refused input: the path as a list, a message and no code.
    stub.set.mockRejectedValueOnce(
      refusal('BAD_REQUEST', {
        issues: [
          { message: 'unknown time zone', path: ['rules', 'timeZone'] },
          { message: 'close before open', path: ['rules', 'weekly', 'monday', 0, 'close'] },
          { message: 'Too big: expected number to be <=180', path: ['rules', 'maxDaysAhead'] },
        ],
      }),
    );
    await render();
    await press();
    expect(errorOf('timeZone')).toBe(texts.problem.timeZone);
    expect(errorOf('weekly.monday.0.close')).toBe(texts.problem.closeBeforeOpen);
    expect(errorOf('maxDaysAhead')).toBe('Use at most 180.');
    expect(document.activeElement).toBe(el('timeZone'));
    expect(text()).not.toContain(texts.notKnown);
    expect(stub.get).toHaveBeenCalledTimes(1);
  });
});

describe('hours', () => {
  it('copies a day to Monday to Friday', async () => {
    await render();
    await type(el('weekly.monday.0.open'), '07:00');
    await click(button(texts.hours.copyAll, day('monday')));
    for (const name of ['tuesday', 'wednesday', 'thursday', 'friday']) {
      expect(times(name), name).toEqual(['07:00', '16:00']);
    }
    expect(times('saturday')).toEqual([]);
    await press();
    expect(sent().rules.weekly.friday).toEqual([{ open: '07:00', close: '16:00' }]);
  });

  it('closes a day, gives its hours back and saves a closed one as no spans', async () => {
    await render();
    await click(closed('monday'));
    expect(times('monday')).toEqual([]);
    await click(closed('monday'));
    expect(times('monday')).toEqual(['09:00', '16:00']);
    await click(button(texts.hours.remove, day('tuesday')));
    expect(closed('tuesday').getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(closed('tuesday'));
    await press();
    expect(sent().rules.weekly.tuesday).toEqual([]);
    expect(sent().rules.weekly.monday).toHaveLength(1);
  });
});

/** The open dialog is on the screen also from right to left: `DialogContent` centres for the other. */
const expectCentred = () =>
  expect(document.querySelector('[role="dialog"]')?.className).toContain('rtl:translate-x-[50%]');

describe('time zone', () => {
  const search = () =>
    document.querySelector<HTMLInputElement>(
      `input[aria-label="${texts.zone.search}"]`,
    ) as HTMLInputElement;
  const found = () =>
    [...document.querySelectorAll<HTMLElement>('[role="dialog"] li button')].map(
      (b) => b.textContent,
    );

  it('is chosen from a searchable list', async () => {
    await render();
    await click(el('timeZone'));
    expect(found()).toContain('UTC');
    expectCentred();
    await type(search(), 'new york');
    expect(found()).toEqual(['America/New_York']);
    await click(button('America/New_York'));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(el<HTMLElement>('timeZone').textContent).toBe('America/New_York');
    await press();
    expect(sent().rules.timeZone).toBe('America/New_York');
  });

  it('says when nothing matches, and Enter takes the first match', async () => {
    await render();
    await click(el('timeZone'));
    // Without a search Enter chooses nothing.
    await act(async () => {
      search().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    expect(el<HTMLElement>('timeZone').textContent).toBe('Europe/Stockholm');
    expect(search()).not.toBeNull();
    await type(search(), 'nowhere at all');
    expect(text()).toContain(texts.zone.none);
    await type(search(), 'tokyo');
    await act(async () => {
      search().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    expect(el<HTMLElement>('timeZone').textContent).toBe('Asia/Tokyo');
    // The keyboard is back at the field.
    expect(document.activeElement).toBe(el('timeZone'));
    expect(stub.set).not.toHaveBeenCalled();
  });
});

describe('save', () => {
  it('sends untouched, for a business that never saved, exactly the server’s own defaults', async () => {
    stub.get.mockResolvedValue(settings({ rules: scheduleRulesSchema.parse({}), version: 0 }));
    await render();
    await press();
    expect(sent()).toEqual({ rules: scheduleRulesSchema.parse({}), expectedVersion: 0 });
  });

  it('sends untouched exactly what is stored, a limit and a member it does not know included', async () => {
    const stored = {
      ...rules({ maxPerDay: 3, minLeadHours: 0, maxDaysAhead: 1, bufferAfterMinutes: 0 }),
      timeZone: 'America/St_Johns',
      weekly: { ...rules().weekly, monday: [], sunday: [{ open: '08:07', close: '23:59' }] },
      cancelHours: 48,
    };
    stub.get.mockResolvedValue(settings({ rules: stored }));
    await render();
    await press();
    expect(sent()).toEqual({ rules: stored, expectedVersion: 3 });
  });

  for (const [where, path] of [
    ['the rules', ['rules']],
    ['the week', ['rules', 'weekly']],
    ['a span of hours', ['rules', 'weekly', 'monday', 0]],
  ] as const) {
    it(`offers what the server has when it refuses a member of ${where} it does not know`, async () => {
      const newer = {
        ...rules(),
        cancelHours: 48,
        weekly: {
          ...rules().weekly,
          holidays: [],
          monday: [{ open: '09:00', close: '16:00', place: 'office' }],
        },
      };
      stub.get.mockResolvedValue(settings({ rules: newer }));
      await render();
      await type(el('meetingMinutes'), '45');
      // An older server answers now: its contract is strict, as oRPC tells it.
      stub.set.mockRejectedValueOnce(
        refusal('BAD_REQUEST', { issues: [{ message: 'Unrecognized key: "x"', path }] }),
      );
      await press();
      expect(sent().rules).toEqual({ ...newer, meetingMinutes: 45 });
      expect(text()).toContain(en.meetings.error.general);
      expect(el('meetingMinutes').value).toBe('45');
      stub.get.mockResolvedValue(settings());
      await click(button(texts.loadNew));
      expect(el('meetingMinutes').value).toBe('60');
      await press();
      expect(sent()).toEqual({ rules: rules(), expectedVersion: 3 });
      expect(text()).toContain(texts.saved);
    });
  }

  it('asks before leaving only for what was typed, not for a member it does not know', async () => {
    stub.get.mockResolvedValue(settings({ rules: { ...rules(), cancelHours: 48 } }));
    await render();
    await leave();
    expect(router.history.location.pathname).toBe('/elsewhere');
  });

  it('sends every rule with the version, "no limit" as null, and says it is saved', async () => {
    await render();
    await click(el('noLimit'));
    await type(el('maxPerDay'), '4');
    await press();
    expect(sent()).toEqual({ rules: rules({ maxPerDay: 4 }), expectedVersion: 3 });
    expect(text()).toContain(texts.saved);
    await click(el('noLimit'));
    expect(text()).not.toContain(texts.saved);
    await press();
    expect(sent()).toEqual({ rules: rules(), expectedVersion: 4 });
  });

  it('at a conflict keeps what was typed, never overwrites, and loads the new values', async () => {
    stub.set.mockRejectedValue(refusal('CONFLICT', { reason: 'schedule_settings_version' }));
    await render();
    await type(el('meetingMinutes'), '45');
    stub.get.mockResolvedValue(settings({ rules: rules({ meetingMinutes: 90 }), version: 4 }));
    await press();
    expect(text()).toContain(texts.conflict);
    expect(el('meetingMinutes').value).toBe('45');
    // A second press sends the old version again.
    await press();
    expect(sent().expectedVersion).toBe(3);
    await click(button(texts.loadNew));
    expect(el('meetingMinutes').value).toBe('90');
    expect(text()).not.toContain(texts.conflict);
    stub.set.mockResolvedValue(settings({ rules: rules({ meetingMinutes: 90 }), version: 5 }));
    await press();
    expect(sent().expectedVersion).toBe(4);
  });

  it('keeps what was typed when the new values cannot be loaded', async () => {
    stub.set.mockRejectedValue(refusal('CONFLICT', { reason: 'schedule_settings_version' }));
    await render();
    await type(el('meetingMinutes'), '45');
    await press();
    stub.get.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await click(button(texts.loadNew));
    expect(text()).toContain(en.meetings.loadFailed);
    expect(el('meetingMinutes').value).toBe('45');
    expect(button(texts.loadNew)).toBeDefined();
  });

  for (const code of ['INTERNAL_SERVER_ERROR', 'TENANT_BUSY', 'SERVICE_UNAVAILABLE']) {
    it(`without an answer (${code}) is saved when the read equals what was sent`, async () => {
      stub.set.mockRejectedValue(refusal(code));
      await render();
      await type(el('meetingMinutes'), '45');
      stub.get.mockResolvedValue(settings({ rules: rules({ meetingMinutes: 45 }), version: 4 }));
      await press();
      expect(stub.get).toHaveBeenCalledTimes(2);
      expect(text()).toContain(texts.saved);
      expect(text()).not.toContain(texts.notKnown);
    });
  }

  it('without an answer is not known when the read differs, and nothing typed is lost', async () => {
    stub.set.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    await render();
    await type(el('meetingMinutes'), '45');
    await press();
    expect(text()).toContain(texts.notKnown);
    expect(el('meetingMinutes').value).toBe('45');
    // Nothing moved on the server: the next save sends the same version.
    await press();
    expect(sent().expectedVersion).toBe(3);
  });

  it('without an answer and without a read is not known', async () => {
    stub.set.mockRejectedValue(new Error('offline'));
    await render();
    await type(el('meetingMinutes'), '45');
    stub.get.mockRejectedValue(new Error('offline'));
    await press();
    expect(text()).toContain(texts.notKnown);
    expect(el('meetingMinutes').value).toBe('45');
  });

  it('says why a refusal was refused', async () => {
    stub.set.mockRejectedValue(refusal('FORBIDDEN'));
    await render();
    await type(el('meetingMinutes'), '45');
    await press();
    expect(text()).toContain(texts.forbidden);
    expect(el('meetingMinutes').value).toBe('45');
    expect(stub.get).toHaveBeenCalledTimes(1);
  });

  it('is no conflict when only the version moved: somebody set the meetings up', async () => {
    await render();
    await type(el('meetingMinutes'), '45');
    stub.set.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'schedule_settings_version' }));
    stub.get.mockResolvedValue(settings({ version: 6 }));
    await press();
    expect(stub.set.mock.calls.map(([input]) => input.expectedVersion)).toEqual([3, 6]);
    expect(sent().rules.meetingMinutes).toBe(45);
    expect(text()).toContain(texts.saved);
    expect(text()).not.toContain(texts.conflict);
  });

  describe('once somebody else is signed in', () => {
    const user = (id: string) => ({ ...stub.me, user: { id }, tenant: { id: 't1' } });
    /** What the first person's calls answer comes only when the test says so. */
    const late = <T,>() => {
      let answer!: (value: T) => void;
      let refuse!: (error: unknown) => void;
      const promise = new Promise<T>((resolve, reject) => {
        [answer, refuse] = [resolve, reject];
      });
      return { promise, answer, refuse };
    };
    const secondSignsIn = () => act(async () => void queryClient.setQueryData(['me'], user('u2')));
    const cached = () => queryClient.getQueryData<{ version: number }>(['schedule', 'settings']);

    beforeEach(() => {
      stub.me = user('u1') as never;
    });

    it('sends no second save after a conflict', async () => {
      await render();
      await type(el('meetingMinutes'), '45');
      stub.set.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'schedule_settings_version' }));
      const read = late<unknown>();
      stub.get.mockReturnValueOnce(read.promise);
      await press();
      await secondSignsIn();
      read.answer(settings({ version: 6 }));
      await settle();
      expect(stub.set).toHaveBeenCalledTimes(1);
      expect(cached()?.version).toBe(3);
    });

    it('asks nothing more after a save without an answer', async () => {
      await render();
      await type(el('meetingMinutes'), '45');
      const save = late<unknown>();
      stub.set.mockReturnValueOnce(save.promise);
      await press();
      await secondSignsIn();
      await settle();
      const asked = stub.requests.length;
      save.refuse(refusal('INTERNAL_SERVER_ERROR'));
      await settle();
      expect(stub.requests.slice(asked)).toEqual([]);
    });

    it('puts no late answer of a save into the cache', async () => {
      await render();
      await type(el('meetingMinutes'), '45');
      const save = late<unknown>();
      stub.set.mockReturnValueOnce(save.promise);
      await press();
      await secondSignsIn();
      await settle();
      save.answer(settings({ version: 9 }));
      await settle();
      expect(cached()?.version).toBe(3);
    });

    it('reads nothing after a late answer of setting up, and keeps nothing of it', async () => {
      stub.get.mockResolvedValue(settings({ binding: { bound: false, issues: [] } }));
      await render();
      const bind = late<unknown>();
      stub.bind.mockReturnValueOnce(bind.promise);
      await click(host.querySelector('[data-slot="set-up"] button') as HTMLElement);
      expect(stub.bind).toHaveBeenCalledTimes(1);
      await secondSignsIn();
      await settle();
      const asked = stub.requests.length;
      bind.answer({ binding: { bound: true, issues: [] } });
      await settle();
      expect(stub.requests.slice(asked)).toEqual([]);
      expect(queryClient.getQueryData(['schedule', 'settings'])).toMatchObject({
        binding: { bound: false },
      });
    });
  });

  it('sends once more only: a second conflict is told', async () => {
    await render();
    await type(el('meetingMinutes'), '45');
    stub.set.mockRejectedValue(refusal('CONFLICT', { reason: 'schedule_settings_version' }));
    stub.get.mockResolvedValue(settings({ version: 6 }));
    await press();
    expect(stub.set).toHaveBeenCalledTimes(2);
    expect(text()).toContain(texts.conflict);
    expect(el('meetingMinutes').value).toBe('45');
  });

  it('does not call its own late save somebody else’s', async () => {
    await render();
    await type(el('meetingMinutes'), '45');
    stub.set.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await press();
    expect(text()).toContain(texts.notKnown);
    // The save arrived after the read.
    const conflict = refusal('CONFLICT', { reason: 'schedule_settings_version' });
    stub.get.mockResolvedValue(settings({ rules: rules({ meetingMinutes: 45 }), version: 4 }));
    stub.set.mockRejectedValueOnce(conflict);
    await press();
    expect(stub.set).toHaveBeenCalledTimes(2);
    expect(text()).toContain(texts.saved);
    expect(text()).not.toContain(texts.conflict);
  });

  it('goes on from its own late save when more was typed since', async () => {
    await render();
    await type(el('meetingMinutes'), '45');
    stub.set.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await press();
    await type(el('meetingMinutes'), '50');
    stub.get.mockResolvedValue(settings({ rules: rules({ meetingMinutes: 45 }), version: 4 }));
    stub.set.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'schedule_settings_version' }));
    await press();
    expect(sent().expectedVersion).toBe(4);
    expect(sent().rules.meetingMinutes).toBe(50);
    expect(text()).toContain(texts.saved);
  });

  it('offline is tried at once and never sent later, after the page was left', async () => {
    await render();
    await type(el('meetingMinutes'), '45');
    stub.set.mockRejectedValue(new Error('offline'));
    stub.get.mockRejectedValue(new Error('offline'));
    onlineManager.setOnline(false);
    try {
      await press();
      expect(stub.set).toHaveBeenCalledTimes(1);
      expect(text()).toContain(texts.notKnown);
      await leave();
      await click(button(texts.leave.leave));
    } finally {
      await act(async () => onlineManager.setOnline(true));
    }
    await settle();
    expect(stub.set).toHaveBeenCalledTimes(1);
  });

  it('keeps the keyboard in the time field it was sent from', async () => {
    await render();
    const open = el('weekly.monday.0.open');
    await type(open, '07:00');
    open.focus();
    await act(async () => host.querySelector('form')?.requestSubmit());
    await settle();
    expect(text()).toContain(texts.saved);
    expect(document.activeElement).toBe(open);
    expect(el('weekly.monday.0.open')).toBe(open);
  });

  it('sends one save for two presses at once', async () => {
    await render();
    await type(el('meetingMinutes'), '45');
    await act(async () => {
      button(texts.save).click();
      button(texts.save).click();
    });
    await settle();
    expect(stub.set).toHaveBeenCalledTimes(1);
    expect(text()).toContain(texts.saved);
    // And the next press goes out again.
    await press();
    expect(stub.set).toHaveBeenCalledTimes(2);
  });

  it('drops a second press while the first is on its way', async () => {
    stub.set.mockReturnValue(new Promise(() => {}));
    await render();
    await press();
    expect(button(texts.save).getAttribute('aria-disabled')).toBe('true');
    await press();
    expect(stub.set).toHaveBeenCalledTimes(1);
  });

  it('is not replaced by a background read while something is typed', async () => {
    await render();
    await type(el('meetingMinutes'), '45');
    stub.get.mockResolvedValue(settings({ rules: rules({ meetingMinutes: 90 }), version: 4 }));
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['schedule', 'settings'] });
    });
    await settle();
    expect(el('meetingMinutes').value).toBe('45');
    await press();
    expect(sent().expectedVersion).toBe(3);
  });
});

describe('the phone', () => {
  it('has labels and buttons a finger can hit, and times that fit their field', async () => {
    await render();
    for (const id of ['weekly.monday-closed', 'noLimit']) {
      expect(host.querySelector(`label[for="scheduling-${id}"]`)?.className).toContain(
        'max-md:min-h-11',
      );
    }
    expect(el('weekly.monday.0.open').className).toContain('max-md:px-2');
    await type(el('meetingMinutes'), '45');
    await leave();
    for (const label of [texts.leave.stay, texts.leave.leave]) {
      expect(button(label).className).toContain('max-md:h-11');
    }
  });

  it('has "Save" at the bottom, above the app’s bottom bar', async () => {
    const bar = document.createElement('div');
    bar.setAttribute('data-slot', 'bottom-nav-area');
    Object.defineProperty(bar, 'offsetHeight', { value: 57 });
    document.body.append(bar);
    await render();
    const save = host.querySelector<HTMLElement>('[data-slot="save-bar"]') as HTMLElement;
    expect(save.style.bottom).toBe('57px');
    expect(save.querySelector('button[type="submit"]')?.textContent).toBe(texts.save);
  });
});

const unload = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
const leave = async () => {
  await act(async () => router.history.push('/elsewhere'));
  await settle();
};
const asked = () => document.querySelector('[role="dialog"]') !== null;

describe('leaving', () => {
  it('asks nothing when nothing changed', async () => {
    await render();
    expect(unload()).toBe(false);
    await leave();
    expect(asked()).toBe(false);
    expect(text()).toContain('Elsewhere');
  });

  it('asks before the app’s navigation and the tab with unsaved changes', async () => {
    await render();
    await type(el('meetingMinutes'), '45');
    el('meetingMinutes').focus();
    expect(unload()).toBe(true);
    await leave();
    expect(asked()).toBe(true);
    expectCentred();
    expect(text()).toContain(texts.leave.title);
    await click(button(texts.leave.stay));
    expect(asked()).toBe(false);
    expect(el('meetingMinutes').value).toBe('45');
    expect(document.activeElement).toBe(el('meetingMinutes'));
    expect(router.history.location.pathname).toBe('/settings/scheduling');
    await leave();
    await click(button(texts.leave.leave));
    expect(text()).toContain('Elsewhere');
  });

  it('asks nothing after a save', async () => {
    await render();
    await type(el('meetingMinutes'), '45');
    await press();
    expect(unload()).toBe(false);
    await leave();
    expect(asked()).toBe(false);
  });
});

describe('setting up', () => {
  const unbound = { bound: false, issues: [] };

  it('binds, keeps what was typed and saves with the version just read, without a conflict', async () => {
    stub.get.mockResolvedValue(settings({ binding: unbound, version: 0 }));
    stub.bind.mockResolvedValue({ binding: { bound: true, issues: [] } });
    await render();
    expect(text()).toContain(texts.notSetUp.text);
    await type(el('meetingMinutes'), '45');
    stub.get.mockResolvedValue(settings({ version: 1 }));
    await click(button(texts.notSetUp.setUp));
    expect(stub.requests.filter((name) => name === 'schedule.settings.bind')).toHaveLength(1);
    expect(stub.bind).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-slot="set-up"]')).toBeNull();
    expect(text()).toContain(texts.notSetUp.done);
    expect(el('meetingMinutes').value).toBe('45');
    await press();
    expect(sent().expectedVersion).toBe(1);
    expect(text()).not.toContain(texts.conflict);
  });

  it('binds once for two presses at once', async () => {
    stub.get.mockResolvedValue(settings({ binding: unbound, version: 0 }));
    stub.bind.mockResolvedValue({ binding: { bound: true, issues: [] } });
    await render();
    await act(async () => {
      button(texts.notSetUp.setUp).click();
      button(texts.notSetUp.setUp).click();
    });
    await settle();
    expect(stub.bind).toHaveBeenCalledTimes(1);
  });

  it('reads the version before saving when it could not be read after binding', async () => {
    stub.get.mockResolvedValue(settings({ binding: unbound, version: 0 }));
    stub.bind.mockResolvedValue({ binding: { bound: true, issues: [] } });
    await render();
    await type(el('meetingMinutes'), '45');
    stub.get.mockRejectedValueOnce(new Error('offline'));
    stub.get.mockResolvedValue(settings({ version: 1 }));
    await click(button(texts.notSetUp.setUp));
    expect(host.querySelector('[data-slot="set-up"]')).toBeNull();
    await press();
    expect(sent().expectedVersion).toBe(1);
  });

  it('does not overwrite another save it first reads before saving, typed or not', async () => {
    stub.get.mockResolvedValue(settings({ binding: unbound, version: 0 }));
    stub.bind.mockResolvedValue({ binding: { bound: true, issues: [] } });
    await render();
    stub.get.mockRejectedValueOnce(new Error('offline'));
    stub.get.mockResolvedValue(settings({ rules: rules({ maxDaysAhead: 30 }), version: 2 }));
    await click(button(texts.notSetUp.setUp));
    await press();
    expect(sent().expectedVersion).toBe(0);
  });

  it('keeps the other save when somebody changed the rules before the bind', async () => {
    stub.get.mockResolvedValue(settings({ binding: unbound, version: 0 }));
    stub.bind.mockResolvedValue({ binding: { bound: true, issues: [] } });
    await render();
    await type(el('meetingMinutes'), '45');
    stub.get.mockResolvedValue(settings({ rules: rules({ maxDaysAhead: 30 }), version: 2 }));
    await click(button(texts.notSetUp.setUp));
    await press();
    expect(sent().expectedVersion).toBe(0);
  });

  it('says in words what is missing when setting up would be refused', async () => {
    stub.get.mockResolvedValue(
      settings({
        binding: {
          bound: false,
          issues: [
            { code: 'schedule_type_missing', key: 'schedule_booking' },
            { code: 'schedule_field_missing', key: 'schedule_booking.title' },
            { code: 'schedule_field_type', key: 'schedule_booking.notes' },
          ],
        },
      }),
    );
    await render();
    expect(text()).toContain('The record type schedule_booking is missing.');
    expect(text()).toContain('The field schedule_booking.title is missing.');
    expect(text()).toContain('The field schedule_booking.notes has the wrong type.');
    expect(button(texts.notSetUp.setUp)).toBeUndefined();
  });

  it('offers setting up again when the stored setup no longer fits', async () => {
    stub.get.mockResolvedValue(
      settings({
        binding: {
          bound: false,
          issues: [{ code: 'schedule_binding_stale', key: 'schedule_booking.title' }],
        },
      }),
    );
    await render();
    expect(text()).toContain(texts.notSetUp.stale);
    expect(button(texts.notSetUp.setUp)).toBeDefined();
  });

  it('shows what a refused bind names', async () => {
    stub.get.mockResolvedValue(settings({ binding: unbound }));
    stub.bind.mockRejectedValue(
      refusal('VALIDATION', {
        issues: [{ path: 'schedule_booking.status', code: 'schedule_field_missing' }],
      }),
    );
    await render();
    stub.get.mockRejectedValueOnce(new Error('offline'));
    await click(button(texts.notSetUp.setUp));
    expect(text()).toContain('The field schedule_booking.status is missing.');
    // Its button is gone: the keyboard is at the card that says why.
    expect(document.activeElement).toBe(host.querySelector('[data-slot="set-up"]'));
  });

  it('names what is missing when setting up a stale setup again is refused', async () => {
    stub.get.mockResolvedValue(
      settings({
        binding: {
          bound: false,
          issues: [{ code: 'schedule_binding_stale', key: 'schedule_booking.title' }],
        },
      }),
    );
    stub.bind.mockRejectedValue(
      refusal('VALIDATION', {
        issues: [{ path: 'schedule_booking', code: 'schedule_type_missing' }],
      }),
    );
    await render();
    await click(button(texts.notSetUp.setUp));
    expect(text()).toContain('The record type schedule_booking is missing.');
  });

  it('says it is not known whether an unanswered bind was done', async () => {
    stub.get.mockResolvedValue(settings({ binding: unbound }));
    stub.bind.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    await render();
    await click(button(texts.notSetUp.setUp));
    expect(text()).toContain(en.meetings.error.no_answer);
    expect(button(texts.notSetUp.setUp)).toBeDefined();
  });
});
