// The AI replies page (TUI18S08, QU18.12): one save for everything with the rest unchanged, the
// sign of unsaved changes, a conflict that keeps what was entered, unreadable stored settings, an
// issue at its field and its tab, the mode of a channel on its own row, and the rule for whom the
// AI acts. The API is faked at the client's link; everything above it is real, and the settings
// are the server's own defaults.
import { QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultAiSettings } from '../../../../packages/server/src/inbox/ai/settings.ts';
import type { PageMe } from '../../src/page-chunk';
import {
  callsOf,
  describedBy,
  en,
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
const { AiPage, loadData } = await import('../../src/views/settings/inbox-setup/ai/ai-page');

const words = en.channels;
const ai = words.ai;
const ENTRY = SETUP_PAGES[1];
const KINDS = ['inbox.email', 'inbox.widget', 'inbox.test'];
const FEATURES = ['core', 'inbox.core', 'inbox.ai.reply', ...KINDS];

type Settings = Record<string, unknown> & { persona: Record<string, unknown> };
const settingsOf = (persona: Record<string, unknown> = {}, over: object = {}): Settings => {
  const defaults = structuredClone(defaultAiSettings()) as unknown as Settings;
  return { ...defaults, ...over, persona: { ...defaults.persona, ...persona } };
};
const channel = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  kind: 'email',
  name: 'Shop mail',
  status: 'active',
  externalId: 'shop@example.test',
  connectionId: null,
  settings: {},
  secretNames: [],
  lastOkAt: null,
  lastErrorCode: null,
  aiMode: 'off',
  version: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});
const CHAT = channel({ id: 'c2', kind: 'widget', name: 'Shop chat', version: 8 });

/** What the server holds. */
let stored: { settings: Settings; version: number; issues: { path: string; code: string }[] };
let channels: ReturnType<typeof channel>[];

async function open(me: Record<string, unknown> = {}) {
  const who = meOf({ features: FEATURES, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, ENTRY);
  return mount(<AiPage entry={ENTRY} pages={SETUP_PAGES} />);
}

const one = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelectorAll<T>(selector);
  if (found.length !== 1) throw new Error(`${found.length} of ${selector}`);
  return found[0] as T;
};
const has = (selector: string) => document.querySelector(selector) !== null;
const textOf = (slot: string) => document.querySelector(`[data-slot="${slot}"]`)?.textContent;
const pageText = () => document.querySelector('section')?.textContent ?? '';
const isOff = (e: Element) => e.getAttribute('aria-disabled') === 'true';
const save = () => one<HTMLButtonElement>('[data-action="save"]');
const discard = () => one<HTMLButtonElement>('[data-action="discard"]');
const state = () => textOf('save-state');
const field = (key: string) =>
  one<HTMLInputElement>(`[data-setting="persona.${key}"] :is(input:not([type="radio"]), textarea)`);
const mainSwitch = () => one<HTMLButtonElement>('[data-setting="enabled"] [role="switch"]');
const radio = (key: string, value: string) =>
  one<HTMLInputElement>(`[data-setting="persona.${key}"] input[value="${value}"]`);
const kept = (key: string) =>
  document.querySelector(`[data-setting="${key}"] [data-kept]`)?.getAttribute('data-kept') ?? null;
const mode = (value: string, id = 'c1') =>
  one<HTMLButtonElement>(`[data-channel="${id}"] [data-mode="${value}"]`);
const chosen = (id = 'c1') =>
  [...document.querySelectorAll(`[data-channel="${id}"] [aria-pressed="true"]`)].map((b) =>
    b.getAttribute('data-mode'),
  );
const said = (id = 'c1') =>
  document.querySelector(`[data-channel="${id}"] [data-slot="mode-said"]`)?.textContent;
const points = () =>
  [...document.querySelectorAll('[data-point]')].map((p) => p.getAttribute('data-point'));
const sets = () =>
  callsOf('inbox.ai.settings.set').map(
    (c) => c.input as { expectedVersion: number; settings: Settings },
  );

async function pressAndSettle(target: HTMLButtonElement, times = 1) {
  await press(target, times);
  await settle();
}
/** A tab opens when it takes the focus, as with the arrow keys. */
async function toTab(id: 'onOff' | 'manner') {
  await act(async () => one<HTMLButtonElement>(`[data-tab="${id}"]`).focus());
  await settle();
}
const pick = async (input: HTMLInputElement) => {
  await act(async () => input.click());
};

beforeEach(() => {
  queryClient.clear();
  stored = { settings: settingsOf(), version: 4, issues: [] };
  channels = [channel(), CHAT];
  fake.answers['me.get'] = () => meOf({ features: FEATURES });
  fake.answers['inbox.ai.settings.get'] = () => stored;
  fake.answers['inbox.ai.settings.set'] = (input) => {
    const { expectedVersion, settings } = input as typeof stored & { expectedVersion: number };
    if (expectedVersion !== stored.version) throw refusal('CONFLICT');
    stored = { settings, version: stored.version + 1, issues: [] };
    return { settings: stored.settings, version: stored.version };
  };
  fake.answers['inbox.channels.list'] = () => ({ items: channels });
  fake.answers['inbox.channels.update'] = (input) => {
    const { id, expectedVersion, aiMode } = input as Record<string, string | number>;
    const at = channels.find((c) => c.id === id);
    if (at === undefined) throw refusal('NOT_FOUND');
    if (at.version !== expectedVersion) throw refusal('CONFLICT');
    const changed = { ...at, aiMode: String(aiMode), version: at.version + 1 };
    channels = channels.map((c) => (c.id === id ? changed : c));
    return changed;
  };
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
});

describe('one form for everything', () => {
  it('saves changes of several fields and tabs in one call, everything else unchanged', async () => {
    const before = settingsOf({}, { later: { kept: [1, null] } });
    stored.settings = before;
    await open();
    expect(callsOf('inbox.ai.settings.get')).toHaveLength(1);
    expect(state()).toBe(ai.state.clean);
    expect([isOff(save()), isOff(discard())]).toEqual([true, true]);
    expect(describedBy(save())).toContain(ai.state.clean);

    await press(mainSwitch());
    expect(state()).toBe(ai.state.unsaved);
    expect([isOff(save()), isOff(discard())]).toEqual([false, false]);
    await toTab('manner');
    await type(field('botName'), 'Robin');
    await pick(radio('speaksAs', 'business'));
    await pick(radio('aiDisclosure', 'when_asked'));
    // What was entered in one tab is there after a look at the other.
    await toTab('onOff');
    expect(mainSwitch().getAttribute('aria-checked')).toBe('true');

    await pressAndSettle(save(), 2);
    expect(sets()).toEqual([
      {
        expectedVersion: 4,
        settings: {
          ...before,
          enabled: true,
          persona: {
            ...before.persona,
            botName: 'Robin',
            speaksAs: 'business',
            aiDisclosure: 'when_asked',
          },
        },
      },
    ]);
    expect(state()).toBe(ai.state.saved);
    expect(document.activeElement).toBe(save());

    // The next save names the version of the answer.
    await press(mainSwitch());
    await pressAndSettle(save());
    expect(sets()[1]?.expectedVersion).toBe(5);
  });

  it('shows the server’s texts as they are, and takes an unsaved change back', async () => {
    await open();
    await toTab('manner');
    const { persona } = settingsOf();
    for (const key of [
      'botName',
      'roleTitle',
      'description',
      'aiDisclosureWording',
      'aiQuestionAnswer',
    ])
      expect(field(key).value, key).toBe(persona[key]);
    await type(field('roleTitle'), 'helper');
    // What is not saved yet stands out.
    expect(one('[data-slot="save-state"]').className).toContain('font-semibold');
    await press(discard());
    expect(one('[data-slot="save-state"]').className).not.toContain('font-semibold');
    expect(field('roleTitle').value).toBe(persona.roleTitle);
    expect(state()).toBe(ai.state.discarded);
    expect(document.activeElement).toBe(discard());
    // Typed and typed back is no change either.
    await type(field('roleTitle'), 'helper');
    await type(field('roleTitle'), String(persona.roleTitle));
    expect(state()).toBe(ai.state.clean);
    expect(sets()).toEqual([]);
  });

  it('keeps what is typed while a save is on its way, as an unsaved change', async () => {
    await open();
    await toTab('manner');
    const answer = held<void>();
    const answers = fake.answers['inbox.ai.settings.set'];
    fake.answers['inbox.ai.settings.set'] = async (input) => {
      await answer.promise;
      return answers?.(input);
    };
    await type(field('botName'), 'Robin');
    await press(save());
    expect(save().textContent).toBe(words.saving);
    await type(field('roleTitle'), 'helper');
    await press(save());
    answer.release();
    await settle();
    expect(sets()).toHaveLength(1);
    expect([field('botName').value, field('roleTitle').value]).toEqual(['Robin', 'helper']);
    expect(state()).toBe(ai.state.unsaved);
    await pressAndSettle(save());
    expect(sets()[1]).toMatchObject({
      expectedVersion: 5,
      settings: { persona: { botName: 'Robin', roleTitle: 'helper' } },
    });
  });

  it('has the saved settings for the next reader, not those of a reading still on its way', async () => {
    await open();
    const cached = () => queryClient.getQueryData(['inbox', 'ai-settings']);
    const old = stored;
    const late = held<void>();
    fake.answers['inbox.ai.settings.get'] = async () => {
      await late.promise;
      return old;
    };
    await act(async () => void queryClient.invalidateQueries({ queryKey: ['inbox'] }));
    await press(mainSwitch());
    await pressAndSettle(save());
    late.release();
    await settle();
    expect(cached()).toEqual({
      settings: settingsOf({}, { enabled: true }),
      version: 5,
      issues: [],
    });
    expect(mainSwitch().getAttribute('aria-checked')).toBe('true');
    expect(state()).toBe(ai.state.saved);
  });

  it('sends nothing on Enter while there is nothing to save', async () => {
    await open();
    await act(async () => one<HTMLFormElement>('form').requestSubmit());
    await settle();
    expect(sets()).toEqual([]);
    await press(mainSwitch());
    await act(async () => one<HTMLFormElement>('form').requestSubmit());
    await settle();
    expect(sets()).toHaveLength(1);
  });

  it('puts a placeholder where the caret is, or at the end, in the server’s spelling', async () => {
    await open();
    await toTab('manner');
    const insert = (key: string, variable: string) =>
      one<HTMLButtonElement>(`[data-setting="persona.${key}"] [data-variable="${variable}"]`);
    const area = field('aiDisclosureWording');
    const was = area.value;
    // An area nobody has been in has its caret at the start, which nobody chose.
    area.setSelectionRange(0, 0);
    await press(insert('aiDisclosureWording', 'business_name'));
    expect(area.value).toBe(`${was}{{business_name}}`);
    expect(document.activeElement).toBe(area);
    await type(area, 'I am  here');
    area.setSelectionRange(5, 5);
    await press(insert('aiDisclosureWording', 'bot_name'));
    expect(area.value).toBe('I am {{bot_name}} here');
    expect([area.selectionStart, area.selectionEnd]).toEqual([17, 17]);
    // What is selected is replaced.
    area.setSelectionRange(5, 17);
    await press(insert('aiDisclosureWording', 'business_name'));
    expect(area.value).toBe('I am {{business_name}} here');
  });
});

describe('a conflict', () => {
  const theirs = () =>
    settingsOf(
      { botName: 'Sam', roleTitle: 'clerk' },
      { prices: [{ label: 'x', amountMinor: 100, currency: 'EUR' }] },
    );

  it('keeps and marks what was changed, takes the rest, and saves with the new version', async () => {
    await open();
    await press(mainSwitch());
    await toTab('manner');
    await type(field('botName'), 'Robin');
    stored = { settings: theirs(), version: 9, issues: [] };
    await pressAndSettle(save());
    expect(textOf('conflict-note')).toBe(ai.conflict);
    expect([field('botName').value, field('roleTitle').value]).toEqual(['Robin', 'clerk']);
    expect([kept('persona.botName'), kept('persona.roleTitle')]).toEqual(['both', null]);
    expect(describedBy(field('botName'))).toContain(ai.kept.both);
    expect(state()).toBe(ai.state.unsaved);
    await toTab('onOff');
    expect(kept('enabled')).toBe('yours');

    await pressAndSettle(save());
    expect(sets()[1]).toEqual({
      expectedVersion: 9,
      settings: {
        ...theirs(),
        enabled: true,
        persona: { ...theirs().persona, botName: 'Robin' },
      },
    });
    expect(state()).toBe(ai.state.saved);
    expect(has('[data-slot="conflict-note"]')).toBe(false);
    expect(has('[data-kept]')).toBe(false);
  });

  it('that follows another one still names what both changed', async () => {
    await open();
    await toTab('manner');
    await type(field('botName'), 'Robin');
    stored = { settings: theirs(), version: 9, issues: [] };
    await pressAndSettle(save());
    expect(queryClient.getQueryData(['inbox', 'ai-settings'])).toMatchObject({ version: 9 });
    // This time only the version moved, as a binding of the inbox moves it.
    stored = { ...stored, version: 10 };
    await pressAndSettle(save());
    expect(kept('persona.botName')).toBe('both');
    await pressAndSettle(save());
    expect(sets().map((s) => s.expectedVersion)).toEqual([4, 9, 10]);
    expect(stored.settings.persona.botName).toBe('Robin');
  });

  it('holds the save back until the new settings could be read', async () => {
    await open();
    await toTab('manner');
    await type(field('botName'), 'Robin');
    stored = { settings: theirs(), version: 9, issues: [] };
    fake.answers['inbox.ai.settings.get'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await pressAndSettle(save());
    expect(textOf('conflict-note')).toContain(words.conflict.failed);
    expect(isOff(save())).toBe(true);
    await pressAndSettle(save());
    expect(sets()).toHaveLength(1);
    fake.answers['inbox.ai.settings.get'] = () => stored;
    await pressAndSettle(one('[data-slot="conflict-note"] button'));
    expect(textOf('conflict-note')).toBe(ai.conflict);
    expect(field('botName').value).toBe('Robin');
    await pressAndSettle(save());
    expect(sets()[1]?.expectedVersion).toBe(9);
  });

  it('takes newer settings, read for another reason, only into a form nobody changed', async () => {
    await open();
    await toTab('manner');
    const read = async (version: number, botName: string) => {
      stored = { settings: settingsOf({ botName }), version, issues: [] };
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: ['inbox'] });
      });
      await settle();
    };
    await read(5, 'Sam');
    expect(field('botName').value).toBe('Sam');
    await type(field('roleTitle'), 'helper');
    await read(6, 'Kim');
    expect([field('botName').value, field('roleTitle').value]).toEqual(['Sam', 'helper']);
    // The form still names the version it was made from, so nobody's change is lost unseen.
    await pressAndSettle(save());
    expect(sets()[0]?.expectedVersion).toBe(5);
    expect(field('botName').value).toBe('Kim');
  });
});

describe('stored settings that cannot be read', () => {
  const ISSUES = [{ path: 'persona.botName', code: 'too_big' }];
  const question = () => document.querySelector('[role="dialog"]')?.textContent ?? '';
  const answer = (action: 'stay' | 'go') => one<HTMLButtonElement>(`[data-action="${action}"]`);

  it('asks before saving replaces them, and then lets the defaults be saved', async () => {
    stored.issues = ISSUES;
    await open();
    expect(textOf('unreadable')).toBe(ai.unreadable);
    expect(ai.unreadable).toContain('Saving replaces what is stored');
    expect(isOff(save())).toBe(false);
    await pressAndSettle(save());
    expect(sets()).toEqual([]);
    expect(question()).toContain(ai.replace.title);
    expect(question()).toContain(ai.replace.text);
    expect(ai.replace.text).toContain('could not be read');
    // An Enter held a moment too long says no.
    expect(document.activeElement).toBe(answer('stay'));
    expect(ai.replace.text).toContain('everything stored is replaced by what this page shows');
    await pressAndSettle(answer('go'), 2);
    expect(question()).toBe('');
    expect(sets()).toEqual([{ expectedVersion: 4, settings: settingsOf() }]);
    expect(has('[data-slot="unreadable"]')).toBe(false);
    expect(isOff(save())).toBe(true);
    expect(document.activeElement).toBe(save());
    // What is stored can be read from now on: nothing is asked any more.
    await press(mainSwitch());
    await pressAndSettle(save());
    expect(question()).toBe('');
    expect(sets()).toHaveLength(2);
  });

  it('sends nothing and keeps what was entered when the answer is no', async () => {
    stored.issues = ISSUES;
    await open();
    await press(mainSwitch());
    await pressAndSettle(save());
    await pressAndSettle(answer('stay'));
    expect(question()).toBe('');
    expect(sets()).toEqual([]);
    expect(mainSwitch().getAttribute('aria-checked')).toBe('true');
    expect(state()).toBe(ai.state.unsaved);
    expect(document.activeElement).toBe(save());
    expect(isOff(save())).toBe(false);
  });

  it('takes the close button for a no, and gives a focus nothing held to "Save"', async () => {
    stored.issues = ISSUES;
    await open();
    // Pressed without taking the focus, as some browsers do it.
    (document.activeElement as HTMLElement | null)?.blur();
    await act(async () => save().click());
    expect(question()).toContain(ai.replace.title);
    await pressAndSettle(one<HTMLButtonElement>('[role="dialog"] [data-slot="dialog-close"]'));
    expect(question()).toBe('');
    expect(sets()).toEqual([]);
    expect(document.activeElement).toBe(save());
  });

  it('closes on yes also when the save is then refused, and asks again on the next', async () => {
    stored.issues = ISSUES;
    fake.answers['inbox.ai.settings.set'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await open();
    await pressAndSettle(save());
    await pressAndSettle(answer('go'));
    expect(question()).toBe('');
    expect(textOf('failed-call')).toBe(words.errors.SERVICE_UNAVAILABLE);
    await pressAndSettle(save());
    expect(question()).toContain(ai.replace.title);
    expect(sets()).toHaveLength(1);
  });

  it('asks only once what the page itself refuses is put right', async () => {
    stored.issues = ISSUES;
    await open();
    const wait = () => one<HTMLInputElement>('[data-setting="conversation.maxWaitSeconds"] input');
    await type(wait(), 'soon');
    await pressAndSettle(save());
    expect(question()).toBe('');
    expect(wait().getAttribute('aria-invalid')).toBe('true');
    expect(sets()).toEqual([]);
    await type(wait(), '1200');
    await pressAndSettle(save());
    expect(question()).toContain(ai.replace.title);
  });

  it('asks as well when they turn out unreadable after a conflict', async () => {
    await open();
    await press(mainSwitch());
    stored = { settings: settingsOf(), version: 5, issues: ISSUES };
    await pressAndSettle(save());
    expect(question()).toBe('');
    expect(sets()).toHaveLength(1);
    await pressAndSettle(save());
    expect(question()).toContain(ai.replace.text);
    expect(sets()).toHaveLength(1);
    await pressAndSettle(answer('go'));
    expect(sets()[1]?.expectedVersion).toBe(5);
  });

  it('takes the question away when they can be read after all', async () => {
    stored.issues = ISSUES;
    await open();
    await pressAndSettle(save());
    expect(question()).toContain(ai.replace.title);
    stored = { settings: settingsOf({ botName: 'Kim' }), version: 5, issues: [] };
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['inbox'] });
    });
    await settle();
    expect(question()).toBe('');
    // And it does not come back by itself with the next unreadable ones.
    stored = { settings: settingsOf(), version: 6, issues: ISSUES };
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['inbox'] });
    });
    await settle();
    expect(has('[data-slot="unreadable"]')).toBe(true);
    expect(question()).toBe('');
    expect(sets()).toEqual([]);
  });

  it('says nothing of it when there is no issue', async () => {
    await open();
    expect(has('[data-slot="unreadable"]')).toBe(false);
    expect(pageText()).not.toContain('could not be read');
  });
});

describe('a refusal', () => {
  const refuse = (error: Error) => {
    fake.answers['inbox.ai.settings.set'] = () => {
      throw error;
    };
  };
  const shownAt = (key: string) =>
    document.querySelector(`[data-setting="${key}"] [role="alert"]`)?.textContent ?? null;
  const tabIssues = (id: string) =>
    document.querySelector(`[data-tab="${id}"] [data-slot="tab-issues"] .sr-only`)?.textContent ??
    null;

  it('stands at its field and its tab, and the first one takes the focus', async () => {
    await open();
    await press(mainSwitch());
    refuse(
      invalid(
        { path: 'settings.persona.aiQuestionAnswer', code: 'unknown_variable' },
        { path: 'settings.persona.botName', code: 'too_big' },
      ),
    );
    await pressAndSettle(save());
    expect([tabIssues('onOff'), tabIssues('manner')]).toEqual([null, '2 problems']);
    expect(shownAt('persona.botName')).toBe(words.errorsAt.settings_persona_botName.too_big);
    expect(shownAt('persona.aiQuestionAnswer')).toBe(words.errors.unknown_variable);
    expect(document.activeElement).toBe(field('botName'));
    expect(field('botName').getAttribute('aria-invalid')).toBe('true');
    expect(has('[data-slot="failed-call"]')).toBe(false);
    expect(pageText()).not.toContain('server text nobody may read');

    // The reason goes with the value it was about, and nothing that was entered is lost.
    await type(field('botName'), 'Robin');
    expect([shownAt('persona.botName'), tabIssues('manner')]).toEqual([null, '1 problem']);
    await toTab('onOff');
    expect(mainSwitch().getAttribute('aria-checked')).toBe('true');
    // The same refusal again brings the person back to it.
    await pressAndSettle(save());
    expect(document.activeElement).toBe(field('botName'));
  });

  it('of a field changed again while the save was on its way stands beside "Save"', async () => {
    await open();
    await toTab('manner');
    const answer = held<void>();
    fake.answers['inbox.ai.settings.set'] = async () => {
      await answer.promise;
      throw invalid({ path: 'settings.persona.botName', code: 'too_small' });
    };
    await type(field('botName'), '');
    await press(save());
    await type(field('botName'), 'Robin');
    answer.release();
    await settle();
    // The field holds another value by now, but the save failed and says so.
    expect(shownAt('persona.botName')).toBeNull();
    expect(tabIssues('manner')).toBeNull();
    expect(textOf('failed-call')).toBe(words.errorsAt.settings_persona_botName.too_small);
    expect(field('botName').value).toBe('Robin');
    expect(state()).toBe(ai.state.unsaved);
  });

  it('opens the first tab with an issue when several have one', async () => {
    await open();
    await toTab('manner');
    await type(field('botName'), '');
    refuse(
      invalid(
        { path: 'settings.persona.botName', code: 'too_small' },
        { path: 'settings.enabled', code: 'invalid_type' },
      ),
    );
    await pressAndSettle(save());
    expect([tabIssues('onOff'), tabIssues('manner')]).toEqual(['1 problem', '1 problem']);
    expect(document.activeElement).toBe(mainSwitch());
    expect(shownAt('enabled')).toBe(words.errors.invalid_type);
  });

  it('of a choice stands at it, with the focus on what is chosen', async () => {
    await open();
    await toTab('manner');
    await type(field('botName'), 'Robin');
    refuse(invalid({ path: 'settings.persona.speaksAs', code: 'invalid_value' }));
    await pressAndSettle(save());
    expect(shownAt('persona.speaksAs')).toBe(words.errors.invalid_value);
    expect(document.activeElement).toBe(radio('speaksAs', 'team_member'));
  });

  it.each([
    ['too_large', invalid({ path: 'settings', code: 'too_large' }), words.errors.too_large],
    [
      'a setting of no tab',
      invalid({ path: 'settings.handoff', code: 'odd' }),
      'That did not work (odd). Try again.',
    ],
    ['an unknown code', refusal('ODD'), 'That did not work (ODD). Try again.'],
    ['no answer', refusal(), words.noAnswer],
  ])('of the whole stands beside "Save": %s', async (_, error, text) => {
    await open();
    await toTab('manner');
    await type(field('botName'), 'Robin');
    refuse(error);
    await pressAndSettle(save());
    expect(textOf('failed-call')).toBe(text);
    expect(tabIssues('manner')).toBeNull();
    expect(field('botName').value).toBe('Robin');
    expect(state()).toBe(ai.state.unsaved);
  });

  it('goes away with the changes it was about', async () => {
    await open();
    await press(mainSwitch());
    refuse(refusal('ODD'));
    await pressAndSettle(save());
    expect(has('[data-slot="failed-call"]')).toBe(true);
    await press(discard());
    expect(has('[data-slot="failed-call"]')).toBe(false);
    expect(state()).toBe(ai.state.discarded);
  });

  it('has words for every code of the settings, each of its own', () => {
    const codes = [
      'duplicate',
      'unknown_variable',
      'not_storable',
      'currency',
      'time_zone',
      'too_large',
    ];
    const zod = ['too_small', 'too_big', 'invalid_value', 'invalid_type', 'invalid_format'];
    const texts = [...codes, ...zod].map((code) => words.errors[code]);
    for (const text of texts) expect(text).toEqual(expect.any(String));
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe('the mode of a channel', () => {
  it('is saved at once on its own row, and neither it nor the form disturbs the other', async () => {
    await open();
    await press(mainSwitch());
    expect(chosen()).toEqual(['off']);
    const reads = callsOf('inbox.ai.settings.get').length;
    await pressAndSettle(mode('auto'), 2);
    expect(callsOf('inbox.channels.update').map((c) => c.input)).toEqual([
      { id: 'c1', expectedVersion: 3, aiMode: 'auto' },
    ]);
    expect([chosen(), chosen('c2')]).toEqual([['auto'], ['off']]);
    expect([said(), said('c2')]).toEqual([ai.channels.saved, '']);
    expect(document.activeElement).toBe(mode('auto'));
    // The form still has its change, unsaved, and its settings were not read again.
    expect(state()).toBe(ai.state.unsaved);
    expect(mainSwitch().getAttribute('aria-checked')).toBe('true');
    expect(sets()).toEqual([]);
    expect(callsOf('inbox.ai.settings.get')).toHaveLength(reads);

    await pressAndSettle(save());
    expect(sets()).toHaveLength(1);
    expect(callsOf('inbox.channels.update')).toHaveLength(1);
    expect(chosen()).toEqual(['auto']);
    // The next change of the row names the version of its answer; the chosen mode sends nothing.
    await pressAndSettle(mode('auto'));
    await pressAndSettle(mode('draft'));
    expect(callsOf('inbox.channels.update').map((c) => c.input)[1]).toEqual({
      id: 'c1',
      expectedVersion: 4,
      aiMode: 'draft',
    });
  });

  it('says that it is being saved, with every mode of the row off, and tells the blocks', async () => {
    const who = meOf({ features: FEATURES }) as unknown as PageMe;
    queryClient.setQueryData(['me'], who);
    await loadData(who, queryClient, ENTRY);
    // Both were read before the page shows.
    expect(fake.calls.map((c) => c.name).sort()).toEqual([
      'inbox.ai.settings.get',
      'inbox.channels.list',
    ]);
    const runtime = new QueryClient();
    runtime.setQueryData(['inbox', 'of a block'], 1);
    await mount(<AiPage entry={ENTRY} pages={SETUP_PAGES} />, runtime);
    const answer = held<void>();
    const answers = fake.answers['inbox.channels.update'];
    fake.answers['inbox.channels.update'] = async (input) => {
      await answer.promise;
      return answers?.(input);
    };
    await press(mode('auto'));
    expect(said()).toBe(words.saving);
    expect(['off', 'draft', 'auto'].map((m) => isOff(mode(m)))).toEqual([true, true, true]);
    expect(isOff(mode('auto', 'c2'))).toBe(false);
    answer.release();
    await settle();
    expect(said()).toBe(ai.channels.saved);
    expect(isOff(mode('off'))).toBe(false);
    expect(runtime.getQueryState(['inbox', 'of a block'])?.isInvalidated).toBe(true);
  });

  it('still says at the row why it was refused when another tab was opened meanwhile', async () => {
    await open();
    const answer = held<void>();
    fake.answers['inbox.channels.update'] = async () => {
      await answer.promise;
      throw refusal('ODD');
    };
    await press(mode('auto'));
    await toTab('manner');
    await toTab('onOff');
    // It is still on its way: a second press sends nothing.
    await press(mode('draft'));
    await toTab('manner');
    answer.release();
    await settle();
    await toTab('onOff');
    expect(callsOf('inbox.channels.update')).toHaveLength(1);
    expect(said()).toBe('That did not work (ODD). Try again.');
    // It is drawn as a failure; a success after it is not.
    const line = () => one('[data-channel="c1"] [data-slot="mode-said"]').className;
    expect(line()).toContain('text-destructive');
    expect(chosen()).toEqual(['off']);
    fake.answers['inbox.channels.update'] = () => ({ ...channels[0], aiMode: 'auto', version: 9 });
    await pressAndSettle(mode('auto'));
    expect(line()).not.toContain('text-destructive');
  });

  it('stands beside the sentence on the main switch and what each mode means', async () => {
    await open();
    expect(textOf('main-switch-rule')).toBe(ai.enabled.rule);
    expect(ai.enabled.rule).toMatch(/“Answers by itself” sends nothing/);
    for (const value of ['off', 'draft', 'auto'])
      expect(one(`[data-mode-help="${value}"] dd`).textContent).toBe(ai.modes[value]);
  });

  it.each([
    [
      'the plan has no AI replies',
      invalid({ path: 'aiMode', code: 'feature_off' }),
      words.errorsAt.aiMode.feature_off,
    ],
    [
      'the plan lost the kind',
      invalid({ path: 'kind', code: 'feature_off' }),
      words.list.refused.feature_off,
    ],
    ['a conflict', refusal('CONFLICT'), words.list.conflictRead],
    ['an unknown code', refusal('ODD'), 'That did not work (ODD). Try again.'],
  ])('says at the row why it was refused: %s', async (_, error, text) => {
    await open();
    await press(mainSwitch());
    fake.answers['inbox.channels.update'] = () => {
      channels = [channel({ version: 7, aiMode: 'draft' }), CHAT];
      throw error;
    };
    await pressAndSettle(mode('auto'));
    expect(said()).toBe(text);
    expect(state()).toBe(ai.state.unsaved);
    // What may have changed underneath was read again.
    expect(chosen()).toEqual([text.includes('ODD') ? 'off' : 'draft']);
  });

  it('says that a channel is gone, with the focus on the heading', async () => {
    await open();
    channels = [CHAT];
    await pressAndSettle(mode('auto'));
    expect(has('[data-channel="c1"]')).toBe(false);
    expect(textOf('list-said')).toBe(`Shop mail: ${words.list.refused.NOT_FOUND}`);
    expect(document.activeElement?.textContent).toBe(ai.channels.title);
  });

  it('gives a kind that is not in the plan no choice', async () => {
    await open({ features: FEATURES.filter((f) => f !== 'inbox.widget') });
    expect(has('[data-channel="c2"] button')).toBe(false);
    expect(one('[data-channel="c2"]').textContent).toContain(words.list.notInPlan);
    expect(has('[data-channel="c1"] button')).toBe(true);
  });

  it('leaves the form in place when the channels cannot be read, and reads them again', async () => {
    fake.answers['inbox.channels.list'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await open();
    expect(textOf('failed-call')).toContain(words.errors.SERVICE_UNAVAILABLE);
    await press(mainSwitch());
    fake.answers['inbox.channels.list'] = () => ({ items: channels });
    await pressAndSettle(one('[data-slot="failed-call"] button'));
    expect(chosen()).toEqual(['off']);
    expect(state()).toBe(ai.state.unsaved);
  });

  it('says so when there is no channel', async () => {
    channels = [];
    await open();
    expect(textOf('no-channels')).toBe(words.list.empty);
  });
});

describe('for whom the AI acts', () => {
  const MEETINGS = /meeting|appointment|schedul|\bbook/i;
  const withMeetings = [...FEATURES, 'schedule.core'];
  /** Every text a tab may show, whatever is on screen. */
  const texts = (node: unknown): string[] =>
    typeof node === 'string' ? [node] : Object.values(node as object).flatMap(texts);

  it('says the first point always, and without scheduling no word of meetings', async () => {
    await open();
    expect(points()).toEqual(['forged']);
    expect(textOf('for-whom')).toContain(ai.forWhom.forged);
    expect(pageText()).not.toMatch(MEETINGS);
    await toTab('manner');
    expect(pageText()).not.toMatch(MEETINGS);
  });

  it('says all of it with scheduling, an email channel and a website chat', async () => {
    await open({ features: withMeetings });
    expect(points()).toEqual(['forged', 'certain', 'email', 'visitor']);
    for (const point of points()) expect(textOf('for-whom')).toContain(ai.forWhom[point as string]);
    expect(one('[data-mode-help="draft"] dd').textContent).toBe(
      `${ai.modes.draft} ${ai.modes.draftMeetings}`,
    );
    expect(one('[data-mode-help="auto"] dd').textContent).toBe(
      `${ai.modes.auto} ${ai.modes.autoMeetings}`,
    );
    expect(fake.calls.filter((c) => c.name.startsWith('schedule.'))).toEqual([]);
  });

  it.each([
    ['an email channel only', [channel()], ['forged', 'certain', 'email']],
    ['a website chat only', [CHAT], ['forged', 'certain', 'visitor']],
    ['neither', [channel({ kind: 'test' })], ['forged', 'certain']],
  ])('says what fits the channels: %s', async (_, items, expected) => {
    channels = items;
    await open({ features: withMeetings });
    expect(points()).toEqual(expected);
  });

  it('is always in view, before the first choice of a mode: no button opens it', async () => {
    await open({ features: withMeetings });
    const section = one('[data-slot="for-whom"]');
    expect(
      section.compareDocumentPosition(mode('off')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(section.querySelector('button, details, [aria-expanded], [hidden]')).toBeNull();
    expect(section.closest('details, [hidden], [aria-hidden]')).toBeNull();
  });

  it('claims of no mailbox, lead or sender that it is confirmed, and calls no address a proof', () => {
    const all = [...texts(ai), ...texts(words.list.aiMode)];
    expect(all.length).toBeGreaterThan(50);
    for (const text of all) {
      expect(text).not.toMatch(/\b(confirmed|verified|proven|authenticated|trusted)\b/i);
      expect(text.replace(/\bno proof\b/g, '')).not.toMatch(/\bproofs?\b|\bproves?\b/i);
      expect(text).not.toMatch(/gmail|google|outlook|microsoft/i);
    }
    expect(ai.forWhom.email).toMatch(/^An email address is no proof of who is writing/);
  });
});

describe('who may do what', () => {
  it.each([
    ['the feature', { features: FEATURES.filter((f) => f !== 'inbox.ai.reply') }],
    ['the grant', { grants: { customize: false } }],
  ])('is not found without %s, and calls nothing', async (_, me) => {
    const { host } = await open(me);
    expect(host.querySelector('h1')?.textContent).toBe(en.shell.notFoundTitle);
    expect(fake.calls.filter((c) => c.name !== 'me.get')).toEqual([]);
  });

  it('shows a read-only workspace everything and changes nothing, with one sentence why', async () => {
    stored.issues = [{ path: '', code: 'invalid_type' }];
    await open({ stage: 'restricted' });
    expect(document.querySelectorAll('[data-slot="read-only-note"]')).toHaveLength(1);
    for (const off of [save(), mode('auto')]) {
      expect(isOff(off)).toBe(true);
      expect(describedBy(off)).toContain(words.readOnly);
    }
    for (const off of [save(), mode('auto'), mainSwitch()]) {
      expect(off.className.split(' ')).toContain('cursor-not-allowed');
    }
    await pressAndSettle(mainSwitch());
    await pressAndSettle(mode('auto'));
    await toTab('manner');
    expect(field('botName').readOnly).toBe(true);
    await pick(radio('speaksAs', 'business'));
    expect(radio('speaksAs', 'team_member').checked).toBe(true);
    await pressAndSettle(
      one('[data-setting="persona.aiQuestionAnswer"] [data-variable="bot_name"]'),
    );
    await pressAndSettle(save());
    expect(state()).toBe(ai.state.clean);
    expect(fake.calls.filter((c) => /\.(set|update)$/.test(c.name))).toEqual([]);
  });

  it('draws a failed reading with "Try again", and the form after it', async () => {
    fake.answers['inbox.ai.settings.get'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await open();
    expect(textOf('failed-call')).toContain(words.errors.SERVICE_UNAVAILABLE);
    expect(has('[data-action="save"]')).toBe(false);
    fake.answers['inbox.ai.settings.get'] = () => stored;
    await pressAndSettle(one('[data-slot="failed-call"] button'));
    expect(has('[data-action="save"]')).toBe(true);
  });
});

describe('the bar with "Save" on a phone', () => {
  const bar = () => one<HTMLElement>('[data-slot="save-bar"]');

  it('stands above the bottom bar of the app', async () => {
    const nav = document.createElement('div');
    nav.setAttribute('data-slot', 'bottom-nav-area');
    Object.defineProperty(nav, 'offsetHeight', { value: 57 });
    document.body.append(nav);
    try {
      await open();
      expect(bar().style.bottom).toBe('57px');
      expect(bar().contains(save())).toBe(true);
      expect(bar().className).not.toContain('safe-area');
    } finally {
      nav.remove();
    }
  });

  it('keeps the safe area free where the app has none', async () => {
    await open();
    expect(bar().style.bottom).toBe('0px');
    expect(bar().className).toContain('env(safe-area-inset-bottom,0px)');
  });
});

describe('leaving with unsaved changes', () => {
  const dialog = () => document.querySelector('[role="dialog"]');
  const at = () => router.state.location.pathname;
  const go = async (to: string) => {
    await act(async () => void router.navigate({ to }));
    await settle();
  };
  async function visit() {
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
    fake.answers['inbox.settings.get'] = () => ({ bound: true, bindings: {}, issues: [] });
    await mount(<RouterProvider router={router} />, queryClient);
    await go(ENTRY.path);
    await vi.waitFor(async () => {
      await settle();
      expect(has('[data-action="save"]')).toBe(true);
    });
  }
  const closing = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('asks first, stays with everything kept, and leaves when told to', async () => {
    await visit();
    expect(closing()).toBe(false);
    await pressAndSettle(mainSwitch());
    expect(closing()).toBe(true);

    const opener = one<HTMLElement>(`nav a[href="${SETUP_PAGES[0].path}"]`);
    await act(async () => {
      opener.focus();
      opener.click();
    });
    await settle();
    expect(dialog()?.textContent).toContain(ai.leave.title);
    await pressAndSettle(one('[data-action="stay"]'));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(at()).toBe(ENTRY.path);
    expect(mainSwitch().getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(opener);

    await go(SETUP_PAGES[0].path);
    await pressAndSettle(one('[data-action="go"]'));
    await vi.waitFor(async () => {
      await settle();
      expect(document.querySelector('h1')?.textContent).toBe(words.menu.channels);
    });
    expect(at()).toBe(SETUP_PAGES[0].path);
    expect(sets()).toEqual([]);
    expect(closing()).toBe(false);
  });

  it('asks nothing without a change, nor after a save', async () => {
    await visit();
    await pressAndSettle(mainSwitch());
    await pressAndSettle(save());
    expect(sets()).toHaveLength(1);
    await go(SETUP_PAGES[0].path);
    expect(dialog()).toBeNull();
    expect(at()).toBe(SETUP_PAGES[0].path);
  });

  it('asks nothing on the way to the sign-in page: the session is over', async () => {
    await visit();
    await pressAndSettle(mainSwitch());
    await go('/login');
    expect(dialog()).toBeNull();
    // The sign-in page sends this session, which is not over here, on to the start page.
    expect(at()).not.toBe(ENTRY.path);
  });
});
