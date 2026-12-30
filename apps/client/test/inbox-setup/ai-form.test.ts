// The form of the AI's settings (TUI18S08, QU18.12): what is loaded comes back unchanged, a key no
// tab shows survives, a conflict keeps what the person touched and takes the rest, and an issue's
// path finds its field and its tab. The settings are the server's own (`defaultAiSettings`).
import { describe, expect, it } from 'vitest';
import {
  defaultAiSettings,
  parseAiSettings,
} from '../../../../packages/server/src/inbox/ai/settings.ts';
import {
  type AiSettings,
  EDITED_KEYS,
  type EditedKey,
  isDirty,
  keyOfPath,
  merge,
  toForm,
  toSettings,
  touchedKeys,
  type Value,
  withEdit,
} from '../../src/views/settings/inbox-setup/ai/form';
import { TABS, tabOfPath } from '../../src/views/settings/inbox-setup/ai/tabs';

const DEFAULTS = defaultAiSettings() as unknown as AiSettings;

/** Another value for every key the tabs edit. */
const OTHER: Record<EditedKey, Value> = {
  enabled: true,
  'persona.botName': 'Robin',
  'persona.roleTitle': 'office helper',
  'persona.description': 'Short and friendly.',
  'persona.speaksAs': 'business',
  'persona.aiDisclosure': 'when_asked',
  'persona.aiDisclosureWording': 'I am {{bot_name}}.',
  'persona.aiQuestionAnswer': 'I am an AI of {{business_name}}.',
  'business.name': 'Example Roofing',
  'business.description': 'Roofs.',
  'business.languages': ['de'],
  'business.timeZone': 'Europe/Berlin',
  'playbook.trade': 'roofing',
  'playbook.usePriceNorms': true,
  prices: [{ label: 'Inspection', amountMinor: 4900, currency: 'EUR' }],
  'hours.weekly.monday': [{ open: '10:00', close: '11:00' }],
  'hours.weekly.tuesday': [{ open: '10:00', close: '11:00' }],
  'hours.weekly.wednesday': [{ open: '10:00', close: '11:00' }],
  'hours.weekly.thursday': [{ open: '10:00', close: '11:00' }],
  'hours.weekly.friday': [{ open: '10:00', close: '11:00' }],
  'hours.weekly.saturday': [{ open: '10:00', close: '11:00' }],
  'hours.weekly.sunday': [{ open: '10:00', close: '11:00' }],
  'hours.usFederalHolidays': false,
  'hours.holidays': [{ date: '2027-01-01', name: 'New Year', hours: [] }],
  'hours.afterHoursMode': 'silent',
  'hours.afterHoursMessage': 'Closed.',
  'guardrails.unknownAnswer': 'offer_handoff',
  'guardrails.forbiddenTopics': ['roof tiles'],
  'guardrails.competitors': 'differentiators_only',
  'guardrails.diyAdvice': 'none',
  'guardrails.allowedLinkDomains': ['example.org'],
  'guardrails.claimsNeedKnowledge': 'never_discuss',
  'guardrails.extraRules': 'Be kind.',
  'handoff.triggers': ['angry_customer'],
  'handoff.personRequest': 'immediately',
  'handoff.stuckAfterTurns': 4,
  'handoff.calmAttempts': 3,
  'handoff.highValue': { amountMinor: 500, currency: 'USD' },
  'handoff.message': 'Hold on.',
  'handoff.afterHoursMessage': 'Later.',
  'handoff.autoReleaseMinutes': 60,
  'handoff.providerInboxTakeover': false,
  'conversation.replyWaitSeconds': 7,
  'conversation.maxWaitSeconds': 70,
  'conversation.typingIndicator': false,
  'conversation.markAsRead': false,
  'conversation.maxBotReplies': 11,
  'conversation.historyMessages': 21,
  'conversation.offTopic': 'brief_answer_then_redirect',
  'conversation.spam': 'one_polite_reply',
  'conversation.existingCustomerRequests': 'handoff',
  'conversation.otherLanguage': 'handoff',
  'conversation.profanity': 'warn_then_end',
  'optOut.stopWords': ['halt'],
  'optOut.startWords': ['go'],
};
/** A value whose every section differs from the defaults, checked by the server's own schema. */
const CHANGED = parseAiSettings({
  enabled: true,
  business: {
    name: 'Example Roofing',
    description: 'Roofs.',
    languages: ['de'],
    timeZone: 'Europe/Berlin',
  },
  prices: [{ label: 'Inspection', amountMinor: 4900, currency: 'EUR' }],
  persona: {
    botName: 'Robin',
    roleTitle: 'office helper',
    description: 'Short and friendly.',
    speaksAs: 'business',
    aiDisclosure: 'when_asked',
    aiDisclosureWording: 'I am {{bot_name}}.',
    aiQuestionAnswer: 'I am an AI of {{business_name}}.',
  },
  guardrails: {
    unknownAnswer: 'offer_handoff',
    forbiddenTopics: ['prices of others'],
    competitors: 'differentiators_only',
    diyAdvice: 'none',
    allowedLinkDomains: ['example.com'],
    claimsNeedKnowledge: 'never_discuss',
    extraRules: 'Be brief.',
  },
  hours: {
    weekly: {
      monday: [{ open: '09:00', close: '12:00' }],
      tuesday: [],
      wednesday: [],
      thursday: [],
      friday: [],
      saturday: [{ open: '10:00', close: '11:00' }],
      sunday: [{ open: '10:00', close: '11:00' }],
    },
    usFederalHolidays: false,
    holidays: [{ date: '2027-01-01', name: 'New Year', hours: [] }],
    afterHoursMode: 'silent',
    afterHoursMessage: 'Closed.',
  },
  conversation: {
    replyWaitSeconds: 6,
    maxWaitSeconds: 60,
    typingIndicator: false,
    markAsRead: false,
    maxBotReplies: 10,
    historyMessages: 20,
    offTopic: 'brief_answer_then_redirect',
    spam: 'one_polite_reply',
    existingCustomerRequests: 'handoff',
    otherLanguage: 'handoff',
    profanity: 'warn_then_end',
  },
  handoff: {
    triggers: ['legal_threat'],
    personRequest: 'immediately',
    stuckAfterTurns: 3,
    calmAttempts: 2,
    highValue: { amountMinor: 100_000, currency: 'EUR' },
    message: 'One moment.',
    afterHoursMessage: 'Tomorrow.',
    autoReleaseMinutes: null,
    providerInboxTakeover: false,
  },
  optOut: { stopWords: ['halt'], startWords: ['go'] },
  playbook: { trade: 'roofing', usePriceNorms: true },
}) as unknown as AiSettings;

/** The dotted keys of everything below the sections. */
const leaves = (settings: AiSettings): string[] =>
  Object.entries(settings).flatMap(([section, value]) =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? Object.keys(value).map((key) => `${section}.${key}`)
      : [section],
  );
const at = (settings: AiSettings, key: string) =>
  key.split('.').reduce<unknown>((o, step) => (o as Record<string, unknown>)[step], settings);

const edited = (settings: AiSettings, ...keys: EditedKey[]) =>
  keys.reduce((form, key) => withEdit(form, key, OTHER[key]), toForm(settings));

describe('there and back', () => {
  it('gives the defaults and a value with every key changed back as they were', () => {
    // The second value really differs everywhere, so nothing falls back to a default unseen.
    for (const key of leaves(DEFAULTS))
      expect(at(CHANGED, key), key).not.toEqual(at(DEFAULTS, key));
    expect(leaves(CHANGED).sort()).toEqual(leaves(DEFAULTS).sort());
    for (const settings of [DEFAULTS, CHANGED]) {
      expect(toSettings(toForm(settings))).toEqual(settings);
      expect(isDirty(settings, toForm(settings))).toBe(false);
    }
  });

  it('changes only the key that was edited, and does not touch what was loaded', () => {
    const before = structuredClone(DEFAULTS);
    for (const key of EDITED_KEYS) {
      const form = edited(DEFAULTS, key);
      const expected = structuredClone(DEFAULTS);
      const steps = key.split('.');
      const last = steps.pop() as string;
      (steps.length === 0 ? expected : (at(expected, steps.join('.')) as AiSettings))[last] =
        OTHER[key];
      expect(toSettings(form), key).toEqual(expected);
      expect(touchedKeys(DEFAULTS, form)).toEqual([key]);
      expect(isDirty(DEFAULTS, withEdit(form, key, at(DEFAULTS, key) as Value))).toBe(false);
    }
    expect(DEFAULTS).toEqual(before);
  });

  it('sends back a key no tab shows and one it does not know, at the top and in a section', () => {
    const settings: AiSettings = {
      ...CHANGED,
      later: { a: [1, null] },
      persona: { ...(CHANGED.persona as AiSettings), mood: 'calm' },
    };
    const sent = toSettings(edited(settings, 'enabled', 'persona.botName'));
    expect(sent).toEqual(settings);
    expect(toSettings(withEdit(toForm(settings), 'persona.botName', 'Kim'))).toEqual({
      ...settings,
      persona: { ...(settings.persona as AiSettings), botName: 'Kim' },
    });
  });

  it('adds no key the settings do not have', () => {
    expect(toSettings(toForm({ enabled: false }))).toEqual({ enabled: false });
  });

  it('does not take another order of keys for a change', () => {
    const persona = Object.fromEntries(Object.entries(DEFAULTS.persona as AiSettings).reverse());
    expect(isDirty({ ...DEFAULTS, persona }, toForm(DEFAULTS))).toBe(false);
  });
});

describe('merge', () => {
  it('keeps the touched fields and takes every other one, shown or not', () => {
    const form = edited(DEFAULTS, 'enabled', 'persona.botName');
    const fresh = structuredClone(CHANGED);
    (fresh.persona as AiSettings).botName = 'Sam';
    fresh.enabled = false;
    const merged = merge(DEFAULTS, fresh, form);
    expect(toSettings(merged.form)).toEqual({
      ...CHANGED,
      enabled: true,
      persona: { ...(CHANGED.persona as AiSettings), botName: 'Robin' },
    });
    // The name was changed by both; the switch only here.
    expect(merged.kept).toEqual({ enabled: 'yours', 'persona.botName': 'both' });
    expect(touchedKeys(fresh, merged.form)).toEqual(['enabled', 'persona.botName']);
  });

  it('is the fresh settings when nothing was touched, or when both made the same change', () => {
    for (const form of [toForm(DEFAULTS), edited(DEFAULTS, 'persona.speaksAs')]) {
      const merged = merge(DEFAULTS, CHANGED, form);
      expect(toSettings(merged.form)).toEqual(CHANGED);
      expect(merged.kept).toEqual({});
      expect(isDirty(CHANGED, merged.form)).toBe(false);
    }
  });

  it("takes a value put back for the person's own when another one was sent since", () => {
    // Sent with the switch on and the name changed, no answer; the switch was put back since.
    const sent = toSettings(edited(DEFAULTS, 'enabled', 'persona.botName'));
    const form = edited(DEFAULTS, 'persona.botName');
    expect(touchedKeys(DEFAULTS, form)).toEqual(['persona.botName']);
    expect(touchedKeys(DEFAULTS, form, [sent])).toEqual(['enabled', 'persona.botName']);
    // It was stored: only the switch differs from it, and nobody else changed that.
    const merged = merge(DEFAULTS, sent, form, [sent]);
    expect(merged.form.values).toMatchObject({ enabled: false, 'persona.botName': 'Robin' });
    expect(merged.kept).toEqual({ enabled: 'yours' });
    // Somebody else's settings, which are neither what was loaded nor what was sent.
    const theirs = structuredClone(DEFAULTS);
    (theirs.persona as AiSettings).botName = 'Sam';
    expect(merge(DEFAULTS, theirs, form, [sent]).kept).toEqual({ 'persona.botName': 'both' });
  });
});

describe('where an issue stands', () => {
  it('finds the field at the path or above it', () => {
    expect(keyOfPath('settings.enabled')).toBe('enabled');
    expect(keyOfPath('settings.persona.botName')).toBe('persona.botName');
    expect(keyOfPath('settings.persona.botName.0')).toBe('persona.botName');
    for (const path of ['settings', 'settings.persona', 'settings.persona.botNames', 'enabled', ''])
      expect(keyOfPath(path), path).toBeUndefined();
  });

  it('finds the tab, and every edited key has one', () => {
    expect(tabOfPath('settings.enabled')).toBe('onOff');
    expect(tabOfPath('settings.persona.aiQuestionAnswer')).toBe('manner');
    for (const path of ['settings', 'settings.enabledAt', 'persona.botName', 'settings.hours'])
      expect(tabOfPath(path), path).toBeUndefined();
    for (const key of EDITED_KEYS) expect(tabOfPath(`settings.${key}`), key).toBeDefined();
    expect(new Set(TABS.map((tab) => tab.id)).size).toBe(TABS.length);
  });
});
