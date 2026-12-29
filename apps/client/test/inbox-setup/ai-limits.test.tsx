// The tabs "Limits", "Hand-over" and "More" (TUI18S10): each field's limits, the lists typed and
// pasted by keyboard, the amount and the duration, what is said under which feature, and each
// refusal at its field and tab. The server of the tests refuses what the server's own schema refuses.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultAiSettings,
  HANDOFF_TRIGGERS,
  parseAiSettings,
} from '../../../../packages/server/src/inbox/ai/settings.ts';
import type { PageMe } from '../../src/page-chunk';
import { EDITED_KEYS } from '../../src/views/settings/inbox-setup/ai/form';
import { TRIGGERS } from '../../src/views/settings/inbox-setup/ai/HandoffTab';
import type { SetupPage } from '../../src/views/settings/inbox-setup/routes';
import {
  callsOf,
  describedBy,
  en,
  fake,
  i18n,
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
const { queryClient } = await import('../../src/api');
const { SETUP_PAGES } = await import('../../src/views/settings/inbox-setup/routes');
const { AiPage, loadData } = await import('../../src/views/settings/inbox-setup/ai/ai-page');

const words = en.channels;
const ENTRY = SETUP_PAGES[1];
const KNOWLEDGE = SETUP_PAGES[2];
/** The table as it was before the knowledge page: the link must not lead nowhere. */
const WITHOUT = SETUP_PAGES.filter((page) => page !== KNOWLEDGE);
const FEATURES = ['core', 'inbox.core', 'inbox.ai.reply'];

type Settings = ReturnType<typeof defaultAiSettings>;
let stored: { settings: Settings; version: number; issues: never[] };

async function open(
  me: Record<string, unknown> = {},
  pages: readonly SetupPage[] = SETUP_PAGES,
  tab = 'limits',
) {
  const who = meOf({ features: FEATURES, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, ENTRY);
  await mount(<AiPage entry={ENTRY} pages={pages} />);
  await toTab(tab);
}

const all = <T extends Element = HTMLElement>(selector: string): T[] => [
  ...document.querySelectorAll<T>(selector),
];
const one = <T extends Element = HTMLElement>(selector: string): T => {
  const found = all<T>(selector);
  if (found.length !== 1) throw new Error(`${found.length} of ${selector}`);
  return found[0] as T;
};
const isOff = (e: Element) => e.getAttribute('aria-disabled') === 'true';
const sets = () =>
  callsOf('inbox.ai.settings.set').map(
    (c) => c.input as { expectedVersion: number; settings: Settings },
  );
const sent = () => sets().at(-1)?.settings as Settings;

async function click(selector: string, times = 1) {
  await press(one<HTMLButtonElement>(selector), times);
  await settle();
}
const submit = () => click('[data-action="save"]');
const discard = () => click('[data-action="discard"]');
async function toTab(id: string) {
  await act(async () => one<HTMLButtonElement>(`[data-tab="${id}"]`).focus());
  await settle();
}
const openTabNow = () => one('[data-tab][aria-selected="true"]').getAttribute('data-tab');
const issuesOn = (id: string) =>
  document.querySelector(`[data-tab="${id}"] [data-slot="tab-issues"] .sr-only`)?.textContent;
async function choose(select: HTMLSelectElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

const setting = (key: string) => one(`[data-setting="${key}"]`);
const inputOf = (key: string) =>
  one<HTMLInputElement>(`[data-setting="${key}"] :is(input:not([type="radio"]), textarea)`);
const radio = (key: string, value: string) =>
  one<HTMLInputElement>(`[data-setting="${key}"] input[value="${value}"]`);
const pick = async (key: string, value: string) => {
  await act(async () => radio(key, value).click());
};
const toggle = (key: string) => click(`[data-setting="${key}"] [role="switch"]`);
const entry = (key: string) => one<HTMLInputElement>(`[data-entry="${key}"]`);
const entries = (key: string) =>
  all(`[data-setting="${key}"] [data-item] [dir="auto"]`).map((e) => e.textContent);
const addButton = (key: string) => one<HTMLButtonElement>(`[data-add="${key}"]`);
const removeItem = (key: string, i: number) =>
  one<HTMLButtonElement>(`[data-remove-item="${key}.${i}"]`);
async function enter(input: HTMLInputElement) {
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  await act(async () => {
    input.dispatchEvent(event);
  });
  await settle();
  return event;
}
async function addEntry(key: string, text: string) {
  await act(async () => entry(key).focus());
  await type(entry(key), text);
  await enter(entry(key));
}
async function paste(input: HTMLInputElement, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(event, { clipboardData: { getData: () => text } });
  await act(async () => {
    input.dispatchEvent(event);
  });
  return event;
}
const trigger = (id: string) => one<HTMLButtonElement>(`[data-trigger="${id}"] [role="checkbox"]`);
const highAmount = () =>
  one<HTMLInputElement>('[data-setting="handoff.highValue"] [data-field="amount"]');
const highCurrency = () =>
  one<HTMLSelectElement>('[data-setting="handoff.highValue"] [data-field="currency"]');
const duration = () => one<HTMLInputElement>('[data-field="duration"]');
const hasDuration = () => all('[data-field="duration"]').length === 1;
const unit = () => one<HTMLSelectElement>('[data-field="unit"]');
/** The words shown with a field that was refused. */
const why = (field: Element) =>
  field.getAttribute('aria-invalid') === 'true' ? describedBy(field) : null;

/** The server of the tests: the real schema decides what is refused, at the server's paths. */
function serve() {
  queryClient.clear();
  stored = { settings: defaultAiSettings(), version: 4, issues: [] };
  fake.answers['me.get'] = () => meOf({ features: FEATURES });
  fake.answers['inbox.channels.list'] = () => ({ items: [] });
  fake.answers['inbox.ai.settings.get'] = () => stored;
  fake.answers['inbox.ai.settings.set'] = (input) => {
    const { expectedVersion, settings } = input as { expectedVersion: number; settings: Settings };
    if (expectedVersion !== stored.version) throw refusal('CONFLICT');
    try {
      parseAiSettings(settings);
    } catch (error) {
      const { issues } = error as { issues: { path: string; code: string }[] };
      throw invalid(
        ...issues.map(({ path, code }) => ({
          code,
          path: path === '' ? 'settings' : `settings.${path}`,
        })),
      );
    }
    stored = { settings, version: stored.version + 1, issues: [] };
    return { settings: stored.settings, version: stored.version };
  };
}
const refuseWith = (...issues: { path: string; code: string }[]) => {
  fake.answers['inbox.ai.settings.set'] = () => {
    throw invalid(...issues);
  };
};

beforeEach(serve);
afterEach(async () => {
  await unmount();
  queryClient.clear();
  await i18n.changeLanguage('en');
});

/** One change in each of the seven tabs, and what it makes of the settings. */
describe('one save for all seven tabs', () => {
  it('sends one "set" with everything else unchanged', async () => {
    await open();
    await toTab('onOff');
    await toggle('enabled');
    await toTab('manner');
    await type(inputOf('persona.botName'), 'Robin');
    await toTab('business');
    await type(inputOf('business.name'), 'Example Roofing');
    await toTab('hours');
    await pick('hours.afterHoursMode', 'silent');
    await toTab('limits');
    await pick('guardrails.competitors', 'differentiators_only');
    await toTab('handoff');
    await type(inputOf('handoff.calmAttempts'), '3');
    await toTab('more');
    await toggle('conversation.markAsRead');
    await submit();
    const before = defaultAiSettings();
    expect(sets()).toHaveLength(1);
    expect(sets()[0]).toEqual({
      expectedVersion: 4,
      settings: {
        ...before,
        enabled: true,
        persona: { ...before.persona, botName: 'Robin' },
        business: { ...before.business, name: 'Example Roofing' },
        hours: { ...before.hours, afterHoursMode: 'silent' },
        guardrails: { ...before.guardrails, competitors: 'differentiators_only' },
        handoff: { ...before.handoff, calmAttempts: 3 },
        conversation: { ...before.conversation, markAsRead: false },
      },
    });
  });
});

describe('Limits', () => {
  it('saves every choice and the rules, and names the choices', async () => {
    await open();
    await pick('guardrails.unknownAnswer', 'offer_handoff');
    await pick('guardrails.diyAdvice', 'none');
    await pick('guardrails.claimsNeedKnowledge', 'never_discuss');
    await type(inputOf('guardrails.extraRules'), 'Be brief.');
    expect(inputOf('guardrails.extraRules').maxLength).toBe(1500);
    await submit();
    expect(sent().guardrails).toEqual({
      ...defaultAiSettings().guardrails,
      unknownAnswer: 'offer_handoff',
      diyAdvice: 'none',
      claimsNeedKnowledge: 'never_discuss',
      extraRules: 'Be brief.',
    });
  });

  it('adds by Enter, "Add" and leaving the input, and removes by name with the focus kept', async () => {
    await open();
    const key = 'guardrails.forbiddenTopics';
    const before = entries(key);
    expect(entry(key).getAttribute('aria-label')).toBe(words.limits.forbiddenTopics.add);
    await act(async () => entry(key).focus());
    await type(entry(key), '  gutters  ');
    const event = await enter(entry(key));
    expect(event.defaultPrevented).toBe(true);
    expect(sets()).toHaveLength(0);
    expect(entry(key).value).toBe('');
    expect(document.activeElement).toBe(entry(key));
    await type(entry(key), 'solar');
    await click(`[data-add="${key}"]`);
    await act(async () => entry(key).focus());
    await type(entry(key), 'paint');
    await act(async () => entry(key).blur());
    expect(entries(key)).toEqual([...before, 'gutters', 'solar', 'paint']);
    // An empty input adds nothing.
    await enter(entry(key));
    expect(entries(key)).toHaveLength(before.length + 3);

    expect(removeItem(key, 0).getAttribute('aria-label')).toBe(`Remove ${before[0]}`);
    await click(`[data-remove-item="${key}.0"]`);
    expect(document.activeElement).toBe(removeItem(key, 0));
    await click(`[data-remove-item="${key}.${entries(key).length - 1}"]`);
    expect(document.activeElement).toBe(removeItem(key, entries(key).length - 1));
    await submit();
    expect(sent().guardrails.forbiddenTopics).toEqual([...before.slice(1), 'gutters', 'solar']);
  });

  it('leaves a half typed entry alone when the window loses the focus, not the input', async () => {
    await open();
    const key = 'guardrails.forbiddenTopics';
    const before = entries(key);
    await act(async () => entry(key).focus());
    await type(entry(key), 'gut');
    // Another window comes to the front: the input hears "blur" and is still the active one.
    await act(async () => {
      entry(key).dispatchEvent(new FocusEvent('blur'));
      entry(key).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(document.activeElement).toBe(entry(key));
    expect(entries(key)).toEqual(before);
    expect(entry(key).value).toBe('gut');
  });

  it('leaves Enter to the input method while a word is being composed', async () => {
    await open();
    const key = 'guardrails.forbiddenTopics';
    const before = entries(key);
    await type(entry(key), 'やね');
    const init = { key: 'Enter', bubbles: true, cancelable: true, isComposing: true };
    await act(async () => {
      entry(key).dispatchEvent(new KeyboardEvent('keydown', init));
    });
    expect(entries(key)).toEqual(before);
    expect(entry(key).value).toBe('やね');
  });

  it('gives the focus to the input when the last entry goes, and says that the list is empty', async () => {
    stored.settings.guardrails.forbiddenTopics = ['only'];
    await open();
    await click('[data-remove-item="guardrails.forbiddenTopics.0"]');
    expect(document.activeElement).toBe(entry('guardrails.forbiddenTopics'));
    expect(setting('guardrails.forbiddenTopics').textContent).toContain(words.limits.list.empty);
  });

  it('makes entries of pasted lines, and leaves one pasted line to the browser', async () => {
    stored.settings.guardrails.forbiddenTopics = [];
    await open();
    const key = 'guardrails.forbiddenTopics';
    await type(entry(key), 'roof ');
    entry(key).setSelectionRange(5, 5);
    const lines = await paste(entry(key), 'tiles\r\n\r\n  gutters \nsolar');
    expect(lines.defaultPrevented).toBe(true);
    expect(entries(key)).toEqual(['roof tiles', 'gutters', 'solar']);
    expect(entry(key).value).toBe('');
    // What is selected is replaced, as by any paste.
    await type(entry(key), 'old paint');
    entry(key).setSelectionRange(0, 3);
    await paste(entry(key), 'new\nfresh');
    expect(entries(key).slice(3)).toEqual(['new', 'fresh paint']);
    await click(`[data-remove-item="${key}.4"]`);
    await click(`[data-remove-item="${key}.3"]`);
    const single = await paste(entry(key), 'paint');
    expect(single.defaultPrevented).toBe(false);
    expect(entries(key)).toHaveLength(3);
  });

  it('writes a domain in lower case and says at it why it is not one', async () => {
    await open();
    const key = 'guardrails.allowedLinkDomains';
    await addEntry(key, ' Example.COM ');
    await addEntry(key, 'https://example.org/a');
    expect(entries(key)).toEqual(['example.com', 'https://example.org/a']);
    expect(entry(key).maxLength).toBe(253);
    await toTab('onOff');
    await submit();
    expect(openTabNow()).toBe('limits');
    expect(issuesOn('limits')).toBe('1 problem');
    const bad = one(`[data-setting="${key}"] [data-item="1"]`);
    expect(bad.textContent).toContain(
      words.errorsAt.settings_guardrails_allowedLinkDomains.invalid_format,
    );
    expect(why(entry(key))).toContain(
      words.errorsAt.settings_guardrails_allowedLinkDomains.invalid_format,
    );
    expect(document.activeElement).toBe(entry(key));
    expect(
      one(`[data-setting="${key}"] [data-item="0"]`).querySelector('[role="alert"]'),
    ).toBeNull();
  });

  it('takes 40 entries and no 41st, and says at the list what is over it', async () => {
    const key = 'guardrails.forbiddenTopics';
    stored.settings.guardrails.forbiddenTopics = Array.from({ length: 39 }, (_, i) => `t${i}`);
    await open();
    expect(isOff(addButton(key))).toBe(false);
    await addEntry(key, 'last');
    expect(isOff(addButton(key))).toBe(true);
    expect(describedBy(addButton(key))).toBe('40 is the most.');
    await addEntry(key, 'one too many');
    expect(entries(key)).toHaveLength(40);
    expect(entry(key).value).toBe('one too many');
    expect(entry(key).maxLength).toBe(120);
    // Pasted lines are all kept: the server says that they are too many.
    await type(entry(key), '');
    await paste(entry(key), 'x\ny');
    expect(entries(key)).toHaveLength(42);
    await submit();
    expect(why(entry(key))).toContain(words.errorsAt.settings_guardrails_forbiddenTopics.too_big);
  });

  it('shows a double entry at the second, until the list changes', async () => {
    await open();
    const key = 'guardrails.allowedLinkDomains';
    await addEntry(key, 'example.com');
    await addEntry(key, 'example.com');
    await submit();
    const second = one(`[data-setting="${key}"] [data-item="1"]`);
    expect(second.textContent).toContain(words.errors.duplicate);
    await click(`[data-remove-item="${key}.1"]`);
    expect(setting(key).textContent).not.toContain(words.errors.duplicate);
  });

  it('refuses extra rules over the limit at their field', async () => {
    stored.settings.guardrails.extraRules = 'r'.repeat(1501);
    await open();
    await pick('guardrails.competitors', 'differentiators_only');
    await submit();
    expect(why(inputOf('guardrails.extraRules'))).toContain(
      words.errorsAt.settings_guardrails_extraRules.too_big,
    );
  });

  it('says what the AI knows with knowledge in the plan, else without it', async () => {
    await open({ features: [...FEATURES, 'knowledge.core'] });
    const said = () => one('[data-slot="what-ai-knows"]').textContent;
    expect(said()).toBe(words.limits.knows.withKnowledge);
    // Not every fact of that page: an internal one never, and none while nothing may go to the AI.
    expect(said()).toContain(words.knowledge.internal);
    await unmount();
    serve();
    await open();
    expect(said()).toBe(words.limits.knows.without);
  });

  it('links to the knowledge page only when the page exists and is open to the member', async () => {
    const link = () => all<HTMLAnchorElement>('[data-slot="knowledge-link"]');
    const features = [...FEATURES, 'knowledge.core'];
    await open({ features });
    expect(link().map((a) => a.getAttribute('href'))).toEqual(['/settings/knowledge']);
    for (const [me, table] of [
      [{ features }, WITHOUT],
      [{ features: FEATURES }, SETUP_PAGES],
      [{ features }, [...WITHOUT, { ...KNOWLEDGE, feature: 'knowledge.other' }]],
    ] as const) {
      await unmount();
      serve();
      await open(me, table);
      expect(link()).toEqual([]);
    }
  });
});

describe('Hand-over', () => {
  const visit = async (me: Record<string, unknown> = {}) => open(me, SETUP_PAGES, 'handoff');

  it("has a sentence for each of the server's triggers, in its order", async () => {
    expect([...TRIGGERS]).toEqual([...HANDOFF_TRIGGERS]);
    await visit();
    for (const id of HANDOFF_TRIGGERS) {
      expect(one(`[data-trigger="${id}"] label`).textContent).toBe(words.handoff.triggers[id]);
    }
  });

  it('ticks and unticks triggers in the order of the list, and saves the choices', async () => {
    stored.settings.handoff.triggers = ['bot_is_stuck'];
    await visit();
    await act(async () => trigger('customer_asks_for_person').click());
    await pick('handoff.personRequest', 'immediately');
    await type(inputOf('handoff.stuckAfterTurns'), '6');
    await type(inputOf('handoff.message'), 'Coming.');
    await type(inputOf('handoff.afterHoursMessage'), 'Tomorrow.');
    await toggle('handoff.providerInboxTakeover');
    await submit();
    expect(sent().handoff).toEqual({
      ...defaultAiSettings().handoff,
      triggers: ['customer_asks_for_person', 'bot_is_stuck'],
      personRequest: 'immediately',
      stuckAfterTurns: 6,
      message: 'Coming.',
      afterHoursMessage: 'Tomorrow.',
      providerInboxTakeover: false,
    });
  });

  it('keeps a trigger this version does not know when another one is changed', async () => {
    stored.settings.handoff.triggers = ['angry_customer', 'newer_one', 'legal_threat'] as never;
    await visit();
    fake.answers['inbox.ai.settings.set'] = ({ settings }: never) => ({ settings, version: 5 });
    await act(async () => trigger('angry_customer').click());
    await act(async () => trigger('bot_is_stuck').click());
    await submit();
    expect(sent().handoff.triggers).toEqual(['legal_threat', 'bot_is_stuck', 'newer_one']);
  });

  it('says so when no trigger is left, and saves the empty list', async () => {
    stored.settings.handoff.triggers = ['legal_threat'];
    await visit();
    const none = () => all('[data-slot="no-triggers"]');
    expect(none()).toEqual([]);
    await act(async () => trigger('legal_threat').click());
    expect(none()[0]?.textContent).toBe(words.handoff.triggers.none);
    await submit();
    expect(sent().handoff.triggers).toEqual([]);
  });

  it.each([
    ['handoff.stuckAfterTurns', '0', 'too_small'],
    ['handoff.stuckAfterTurns', '7', 'too_big'],
    ['handoff.calmAttempts', '4', 'too_big'],
  ] as const)('refuses %s of %s at its field', async (key, text, code) => {
    await visit();
    await type(inputOf(key), text);
    await submit();
    expect(inputOf(key).value).toBe(text);
    expect(why(inputOf(key))).toContain(words.errorsAt[`settings_${key.replace('.', '_')}`][code]);
    expect(issuesOn('handoff')).toBe('1 problem');
  });

  it('sends nothing while a number is none, and says so at its field', async () => {
    await visit();
    for (const text of ['', '1.5', '-1', 'two']) {
      await type(inputOf('handoff.calmAttempts'), text);
      expect(inputOf('handoff.calmAttempts').value).toBe(text);
    }
    await toTab('onOff');
    await submit();
    expect(sets()).toHaveLength(0);
    expect(openTabNow()).toBe('handoff');
    expect(why(inputOf('handoff.calmAttempts'))).toContain(words.errors.whole_number);
    expect(document.activeElement).toBe(inputOf('handoff.calmAttempts'));
  });

  it('sends no number of replies that is none', async () => {
    await visit();
    await type(inputOf('handoff.stuckAfterTurns'), 'x');
    await submit();
    expect(sets()).toHaveLength(0);
    expect(why(inputOf('handoff.stuckAfterTurns'))).toContain(words.errors.whole_number);
  });

  it('says at the triggers why they were refused, with the focus there', async () => {
    await visit();
    await act(async () => trigger('legal_threat').click());
    await toTab('onOff');
    refuseWith({ path: 'settings.handoff.triggers', code: 'duplicate' });
    await submit();
    expect(why(setting('handoff.triggers'))).toContain(words.errors.duplicate);
    expect(document.activeElement).toBe(setting('handoff.triggers'));
  });

  it('shows a refusal of "until released" at the unit, the only input there is', async () => {
    await visit();
    await choose(unit(), 'never');
    refuseWith({ path: 'settings.handoff.autoReleaseMinutes', code: 'invalid_type' });
    await submit();
    expect(why(unit())).toBeTruthy();
    expect(document.activeElement).toBe(unit());
  });

  it('refuses an empty message and one over 500 characters at its field', async () => {
    await visit();
    await type(inputOf('handoff.message'), '');
    await type(inputOf('handoff.afterHoursMessage'), 'm'.repeat(501));
    await submit();
    expect(why(inputOf('handoff.message'))).toContain(
      words.errorsAt.settings_handoff_message.too_small,
    );
    expect(why(inputOf('handoff.afterHoursMessage'))).toContain(
      words.errorsAt.settings_handoff_afterHoursMessage.too_big,
    );
    expect(issuesOn('handoff')).toBe('2 problems');
  });

  it('takes an amount with its currency, or none', async () => {
    await visit();
    expect([highAmount().value, highCurrency().value]).toEqual(['', 'USD']);
    await choose(highCurrency(), 'EUR');
    expect(highCurrency().value).toBe('EUR');
    await type(highAmount(), '1,250.5');
    expect(highAmount().value).toBe('1,250.5');
    await submit();
    expect(sent().handoff.highValue).toEqual({ amountMinor: 125_050, currency: 'EUR' });
    await choose(highCurrency(), 'USD');
    expect(highAmount().value).toBe('1250.50');
    await type(highAmount(), ' ');
    await submit();
    expect(sent().handoff.highValue).toBeNull();
    expect(highCurrency().value).toBe('USD');
  });

  it('reads the amount in the new currency, and shows a stored one', async () => {
    stored.settings.handoff.highValue = { amountMinor: 500, currency: 'JPY' };
    await visit();
    expect([highAmount().value, highCurrency().value]).toEqual(['500', 'JPY']);
    await choose(highCurrency(), 'USD');
    await submit();
    expect(sent().handoff.highValue).toEqual({ amountMinor: 50_000, currency: 'USD' });
  });

  it.each([
    ['en', 'KWD', '2,500', '.', '2.500', 2500],
    ['en', 'USD', '2,500', '.', '2,500.00', 250_000],
    ['de', 'KWD', '2.500', ',', '2,500', 2500],
    ['de', 'USD', '2.500', ',', '2.500,00', 250_000],
  ])(
    'in %s and %s does not store "%s", which has two readings, and says so',
    async (language, code, twice, sign, once, minor) => {
      await i18n.changeLanguage(language);
      await visit();
      await choose(highCurrency(), code);
      await type(highAmount(), twice);
      await submit();
      expect(sets()).toHaveLength(0);
      expect(why(highAmount())).toContain(en.records.field.twoReadings.replace('{{sign}}', sign));
      expect(highAmount().value).toBe(twice);
      await type(highAmount(), once);
      expect(why(highAmount())).toBeNull();
      await submit();
      expect(sent().handoff.highValue).toEqual({ amountMinor: minor, currency: code });
    },
  );

  it.each(['en', 'de'])('in %s reads a stored amount of yen again as dinars', async (language) => {
    stored.settings.handoff.highValue = { amountMinor: 2500, currency: 'JPY' };
    await i18n.changeLanguage(language);
    await visit();
    expect(highAmount().value).toBe('2500');
    await choose(highCurrency(), 'KWD');
    await submit();
    expect(sent().handoff.highValue).toEqual({ amountMinor: 2_500_000, currency: 'KWD' });
  });

  it('shows a stored currency that is not in the list', async () => {
    stored.settings.handoff.highValue = { amountMinor: 500, currency: 'XTS' };
    await visit();
    expect(highCurrency().value).toBe('XTS');
  });

  it('reads the amount and the time as the language writes them', async () => {
    await i18n.changeLanguage('de');
    await visit();
    await type(highAmount(), '1.250,5');
    await choose(unit(), 'minutes');
    await type(duration(), '2.880');
    await toTab('more');
    await type(inputOf('conversation.maxWaitSeconds'), '1.200');
    await submit();
    expect(sent().handoff.highValue).toEqual({ amountMinor: 125_050, currency: 'USD' });
    expect(sent().handoff.autoReleaseMinutes).toBe(2880);
    expect(sent().conversation.maxWaitSeconds).toBe(1200);
  });

  it('sends no amount that is none, and keeps it as typed over a change of tab', async () => {
    await visit();
    await type(highAmount(), 'a lot');
    await toTab('more');
    await toTab('handoff');
    expect(highAmount().value).toBe('a lot');
    await submit();
    expect(sets()).toHaveLength(0);
    expect(why(highAmount())).toContain(words.errors.amount_invalid);
  });

  it("shows the server's refusal of an amount and of its currency at each", async () => {
    await visit();
    await type(highAmount(), '2');
    refuseWith(
      { path: 'settings.handoff.highValue.amountMinor', code: 'too_big' },
      { path: 'settings.handoff.highValue.currency', code: 'currency' },
    );
    await submit();
    expect(why(highAmount())).toContain(words.errors.too_big);
    expect(why(highCurrency())).toContain(words.errors.currency);
  });

  it.each([
    ['2880', 'minutes'],
    ['48', 'hours'],
    ['2', 'days'],
  ])('sends 2880 minutes for %s %s', async (text, chosen) => {
    await visit();
    await choose(unit(), chosen);
    await type(duration(), text);
    expect([duration().value, unit().value]).toEqual([text, chosen]);
    await submit();
    expect(sent().handoff.autoReleaseMinutes).toBe(2880);
  });

  it.each([
    [1440, '1', 'days'],
    [120, '2', 'hours'],
    [90, '90', 'minutes'],
  ])('shows %i minutes as %s %s', async (minutes, text, chosen) => {
    stored.settings.handoff.autoReleaseMinutes = minutes;
    await visit();
    expect([duration().value, unit().value]).toEqual([text, chosen]);
  });

  it('saves "until released" as none, and comes back from it', async () => {
    await visit();
    await choose(unit(), 'never');
    expect(hasDuration()).toBe(false);
    await submit();
    expect(sent().handoff.autoReleaseMinutes).toBeNull();
    expect([hasDuration(), unit().value]).toEqual([false, 'never']);
    await choose(unit(), 'hours');
    await type(duration(), '3');
    await submit();
    expect(sent().handoff.autoReleaseMinutes).toBe(180);
  });

  it('shows the stored time again after "Discard"', async () => {
    await visit();
    await choose(unit(), 'hours');
    await type(duration(), '7');
    await discard();
    expect([duration().value, unit().value]).toEqual(['1', 'days']);
  });

  it.each([
    ['4', 'minutes', 'too_small'],
    ['8', 'days', 'too_big'],
  ] as const)('refuses %s %s at the field', async (text, chosen, code) => {
    await visit();
    await choose(unit(), chosen);
    await type(duration(), text);
    await submit();
    expect(why(duration())).toContain(words.errorsAt.settings_handoff_autoReleaseMinutes[code]);
  });

  it('sends no duration that is none', async () => {
    await visit();
    await type(duration(), '');
    await submit();
    expect(sets()).toHaveLength(0);
    expect(why(duration())).toContain(words.errors.whole_number);
  });

  it('names the meeting in a sentence only with scheduling in the plan', async () => {
    await visit();
    expect(all('[data-slot="handoff-meeting"]')).toEqual([]);
    await unmount();
    serve();
    await visit({ features: [...FEATURES, 'schedule.core'] });
    expect(one('[data-slot="handoff-meeting"]').textContent).toBe(words.handoff.meeting);
  });
});

describe('More', () => {
  const visit = async (me: Record<string, unknown> = {}) => open(me, SETUP_PAGES, 'more');

  it('saves every switch, number and choice', async () => {
    await visit();
    await type(inputOf('conversation.replyWaitSeconds'), '0');
    await type(inputOf('conversation.maxWaitSeconds'), '1,800');
    expect(inputOf('conversation.maxWaitSeconds').value).toBe('1,800');
    await type(inputOf('conversation.maxBotReplies'), '200');
    await type(inputOf('conversation.historyMessages'), '10');
    await toggle('conversation.typingIndicator');
    await pick('conversation.offTopic', 'brief_answer_then_redirect');
    await pick('conversation.spam', 'one_polite_reply');
    await pick('conversation.existingCustomerRequests', 'handoff');
    await pick('conversation.otherLanguage', 'handoff');
    await pick('conversation.profanity', 'warn_then_end');
    await submit();
    expect(sent().conversation).toEqual({
      replyWaitSeconds: 0,
      maxWaitSeconds: 1800,
      typingIndicator: false,
      markAsRead: true,
      maxBotReplies: 200,
      historyMessages: 10,
      offTopic: 'brief_answer_then_redirect',
      spam: 'one_polite_reply',
      existingCustomerRequests: 'handoff',
      otherLanguage: 'handoff',
      profanity: 'warn_then_end',
    });
  });

  it.each([
    ['replyWaitSeconds', '901', 'too_big'],
    ['maxWaitSeconds', '4', 'too_small'],
    ['maxWaitSeconds', '1801', 'too_big'],
    ['maxBotReplies', '4', 'too_small'],
    ['maxBotReplies', '201', 'too_big'],
    ['historyMessages', '9', 'too_small'],
    ['historyMessages', '31', 'too_big'],
  ] as const)('refuses %s of %s at its field', async (name, text, code) => {
    await visit();
    await type(inputOf(`conversation.${name}`), text);
    await submit();
    expect(why(inputOf(`conversation.${name}`))).toContain(
      words.errorsAt[`settings_conversation_${name}`][code],
    );
    expect(issuesOn('more')).toBe('1 problem');
  });

  it.each(['replyWaitSeconds', 'maxWaitSeconds', 'maxBotReplies', 'historyMessages'])(
    'sends no %s that is none',
    async (name) => {
      await visit();
      await type(inputOf(`conversation.${name}`), 'x');
      await submit();
      expect(sets()).toHaveLength(0);
      expect(why(inputOf(`conversation.${name}`))).toContain(words.errors.whole_number);
    },
  );

  it('shows a refusal across two fields at the field its path names', async () => {
    await visit();
    await type(inputOf('conversation.maxWaitSeconds'), '6');
    refuseWith({ path: 'settings.conversation.maxWaitSeconds', code: 'too_small' });
    await toTab('onOff');
    await submit();
    expect(openTabNow()).toBe('more');
    expect(why(inputOf('conversation.maxWaitSeconds'))).toContain(
      words.errorsAt.settings_conversation_maxWaitSeconds.too_small,
    );
    expect(why(inputOf('conversation.replyWaitSeconds'))).toBeNull();
  });

  it('keeps one stop word and one start word, takes 40, and sends the lists', async () => {
    stored.settings.optOut = { stopWords: ['halt'], startWords: ['go'] };
    await visit();
    const last = removeItem('optOut.stopWords', 0);
    expect(isOff(last)).toBe(true);
    expect(describedBy(last)).toBe(words.limits.list.last);
    await press(last);
    expect(entries('optOut.stopWords')).toEqual(['halt']);
    await addEntry('optOut.stopWords', 'Arrêt');
    await addEntry('optOut.startWords', 'encore');
    await click('[data-remove-item="optOut.startWords.0"]');
    expect(entry('optOut.stopWords').maxLength).toBe(40);
    expect(entry('optOut.startWords').maxLength).toBe(40);
    await submit();
    expect(sent().optOut).toEqual({ stopWords: ['halt', 'Arrêt'], startWords: ['encore'] });
    await paste(
      entry('optOut.stopWords'),
      Array.from({ length: 38 }, (_, i) => `w${i}`).join('\n'),
    );
    expect(isOff(addButton('optOut.stopWords'))).toBe(true);
  });

  it('refuses a double word, an unstorable one and no word at its entry and list', async () => {
    stored.settings.optOut = { stopWords: ['halt'], startWords: [] as never };
    await visit();
    await addEntry('optOut.stopWords', 'HALT');
    await addEntry('optOut.stopWords', 'a\u0000b');
    await submit();
    expect(one('[data-setting="optOut.stopWords"] [data-item="1"]').textContent).toContain(
      words.errors.duplicate,
    );
    expect(why(entry('optOut.startWords'))).toContain(
      words.errorsAt.settings_optOut_startWords.too_small,
    );
    await click('[data-remove-item="optOut.stopWords.1"]');
    await addEntry('optOut.startWords', 'go');
    await submit();
    expect(one('[data-setting="optOut.stopWords"] [data-item="1"]').textContent).toContain(
      words.errors.not_storable,
    );
  });

  it('says what a stop word and a start word do, and calls no email address a proof', async () => {
    await visit();
    expect(one('[data-slot="stop-rule"]').textContent).toBe(words.more.optOut.stop);
    const start = one('[data-slot="start-rule"]').textContent ?? '';
    expect(start).toBe(words.more.optOut.start);
    expect(start).not.toMatch(/address[^.]*(prov|confirm|verif)/i);
    expect(start).toContain('provider');
  });
});

describe('codes, states and names', () => {
  type Words = { label: string; help?: string } & Record<string, { label: string; help: string }>;
  const NEW_KEYS = EDITED_KEYS.filter((key) =>
    /^(guardrails|handoff|conversation|optOut)\./.test(key),
  );
  const wordsOf = (key: string): Words => {
    const [section = '', name = ''] = key.split('.');
    const tab = section === 'guardrails' ? 'limits' : section === 'handoff' ? 'handoff' : 'more';
    const texts = words[tab] as unknown as Record<string, Words>;
    return texts[name === 'autoReleaseMinutes' ? 'autoRelease' : name] as Words;
  };

  it('gives each input its own name, and each choice and field its own sentence', async () => {
    await open();
    expect(NEW_KEYS).toHaveLength(29);
    for (const key of NEW_KEYS) {
      const field = setting(key);
      const own = wordsOf(key);
      expect(field.textContent?.startsWith(own.label), key).toBe(true);
      if (own.help !== undefined) expect(field.textContent, key).toContain(own.help);
      for (const input of field.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
        expect(input.labels?.[0]?.textContent, key).toBe(own[input.value]?.label);
        expect(describedBy(input), key).toBe(own[input.value]?.help);
      }
      // A list is read out by its name.
      const list = field.querySelector('ul');
      if (list) expect(list.getAttribute('aria-label'), key).toBe(own.label);
      const added = field.querySelector('[data-entry]');
      if (added) expect(added.getAttribute('aria-label'), key).toBe(own.add);
    }
    expect(inputOf('guardrails.extraRules').getAttribute('aria-required')).toBeNull();
    expect(inputOf('handoff.message').getAttribute('aria-required')).toBe('true');
    for (const key of ['guardrails.extraRules', 'handoff.message', 'handoff.afterHoursMessage']) {
      expect(inputOf(key).tagName, key).toBe('TEXTAREA');
    }
  });

  it.each([
    ['duplicate', 'guardrails.forbiddenTopics', 'limits', words.errors.duplicate],
    ['not_storable', 'guardrails.extraRules', 'limits', words.errors.not_storable],
    ['unknown_variable', 'handoff.message', 'handoff', words.errors.unknown_variable],
    ['currency', 'handoff.highValue', 'handoff', words.errors.currency],
    ['duplicate', 'handoff.triggers', 'handoff', words.errors.duplicate],
    ['too_big', 'conversation.spam', 'more', words.errors.too_big],
    ['duplicate', 'optOut.startWords', 'more', words.errors.duplicate],
  ])('shows %s of %s at its field and tab', async (code, key, tab, text) => {
    await open();
    await toTab('onOff');
    await toggle('enabled');
    refuseWith({ path: `settings.${key}`, code });
    await submit();
    expect(openTabNow()).toBe(tab);
    expect(issuesOn(tab)).toBe('1 problem');
    expect(setting(key).querySelector('[role="alert"]')?.textContent).toBe(text);
    expect(setting(key).textContent).not.toContain('server text');
  });

  it('says that all settings together are too long', async () => {
    await open();
    await type(inputOf('guardrails.extraRules'), 'x');
    refuseWith({ path: 'settings', code: 'too_large' });
    await submit();
    expect(document.body.textContent).toContain(words.errors.too_large);
    expect(inputOf('guardrails.extraRules').value).toBe('x');
  });

  it('changes nothing in a restricted workspace', async () => {
    await open({ stage: 'restricted' });
    expect(entry('guardrails.forbiddenTopics').readOnly).toBe(true);
    expect(isOff(addButton('guardrails.forbiddenTopics'))).toBe(true);
    await press(removeItem('guardrails.forbiddenTopics', 0));
    await paste(entry('guardrails.forbiddenTopics'), 'a\nb');
    expect(entries('guardrails.forbiddenTopics')).toEqual(
      defaultAiSettings().guardrails.forbiddenTopics,
    );
    await toTab('handoff');
    await act(async () => trigger('legal_threat').click());
    expect(trigger('legal_threat').getAttribute('aria-checked')).toBe('true');
    expect(trigger('legal_threat').getAttribute('aria-disabled')).toBe('true');
    await choose(unit(), 'never');
    await choose(highCurrency(), 'EUR');
    expect([unit().value, highCurrency().value]).toEqual(['days', 'USD']);
    expect([duration().readOnly, highAmount().readOnly]).toEqual([true, true]);
    await toTab('more');
    expect(inputOf('conversation.maxBotReplies').readOnly).toBe(true);
    expect(sets()).toHaveLength(0);
  });

  it('marks what a conflict kept in the new fields', async () => {
    await open();
    await addEntry('guardrails.forbiddenTopics', 'mine');
    await toTab('handoff');
    await act(async () => trigger('legal_threat').click());
    await choose(unit(), 'never');
    await type(highAmount(), '5');
    await toTab('more');
    await type(inputOf('conversation.maxBotReplies'), '9');
    stored = { ...stored, version: 5 };
    await submit();
    for (const key of [
      'guardrails.forbiddenTopics',
      'handoff.triggers',
      'handoff.autoReleaseMinutes',
      'handoff.highValue',
      'conversation.maxBotReplies',
    ]) {
      expect(setting(key).querySelector('[data-slot="kept"]')).not.toBeNull();
    }
    expect(inputOf('conversation.maxBotReplies').value).toBe('9');
  });
});
