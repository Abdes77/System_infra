// The form of the AI's settings, pure (no React): what `inbox.ai.settings.get` answered as values a
// person edits, and back. `set` replaces every setting, so what is sent starts from the settings as
// loaded: a key no tab shows, and one this version does not know, goes back unchanged.
import { hashKey } from '@tanstack/react-query';
import type { api } from '../../../../api';

export type AiAnswer = Awaited<ReturnType<typeof api.inbox.ai.settings.get>>;
export type AiSettings = AiAnswer['settings'];
export type Value = AiSettings[string];

/** The settings the tabs edit, by their dotted key. A tab's new input is a new line here. */
export const EDITED_KEYS = [
  'enabled',
  'persona.botName',
  'persona.roleTitle',
  'persona.description',
  'persona.speaksAs',
  'persona.aiDisclosure',
  'persona.aiDisclosureWording',
  'persona.aiQuestionAnswer',
  'business.name',
  'business.description',
  'business.languages',
  'business.timeZone',
  'playbook.trade',
  'playbook.usePriceNorms',
  'prices',
  // One key for each day, so a conflict and a refusal stand at the day they are about.
  'hours.weekly.monday',
  'hours.weekly.tuesday',
  'hours.weekly.wednesday',
  'hours.weekly.thursday',
  'hours.weekly.friday',
  'hours.weekly.saturday',
  'hours.weekly.sunday',
  'hours.usFederalHolidays',
  'hours.holidays',
  'hours.afterHoursMode',
  'hours.afterHoursMessage',
  'guardrails.unknownAnswer',
  'guardrails.forbiddenTopics',
  'guardrails.competitors',
  'guardrails.diyAdvice',
  'guardrails.allowedLinkDomains',
  'guardrails.claimsNeedKnowledge',
  'guardrails.extraRules',
  'handoff.triggers',
  'handoff.personRequest',
  'handoff.stuckAfterTurns',
  'handoff.calmAttempts',
  'handoff.highValue',
  'handoff.message',
  'handoff.afterHoursMessage',
  'handoff.autoReleaseMinutes',
  'handoff.providerInboxTakeover',
  'conversation.replyWaitSeconds',
  'conversation.maxWaitSeconds',
  'conversation.typingIndicator',
  'conversation.markAsRead',
  'conversation.maxBotReplies',
  'conversation.historyMessages',
  'conversation.offTopic',
  'conversation.spam',
  'conversation.existingCustomerRequests',
  'conversation.otherLanguage',
  'conversation.profanity',
  'optOut.stopWords',
  'optOut.startWords',
] as const;
export type EditedKey = (typeof EDITED_KEYS)[number];

export interface AiForm {
  /** The settings the form was made from: `toSettings` starts from them. */
  readonly from: AiSettings;
  /** The value of each edited key; undefined where the settings have none. */
  readonly values: Readonly<Record<EditedKey, Value | undefined>>;
}

const isObject = (value: unknown): value is AiSettings =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function valueAt(settings: AiSettings, key: string): Value | undefined {
  let at: Value | undefined = settings;
  for (const step of key.split('.')) at = isObject(at) ? at[step] : undefined;
  return at;
}

/** `settings` with `value` at the dotted key; what is not on the way there is kept as it is. */
function withValue(settings: AiSettings, [step, ...rest]: string[], value: Value): AiSettings {
  if (step === undefined) return settings;
  const inner = settings[step];
  return {
    ...settings,
    [step]: rest.length === 0 ? value : withValue(isObject(inner) ? inner : {}, rest, value),
  };
}

/** Equal as JSON, whatever the order of an object's keys. */
const same = (a: unknown, b: unknown): boolean => hashKey([a]) === hashKey([b]);

export function toForm(settings: AiSettings): AiForm {
  const values = Object.fromEntries(EDITED_KEYS.map((key) => [key, valueAt(settings, key)]));
  return { from: settings, values: values as AiForm['values'] };
}

export function toSettings(form: AiForm): AiSettings {
  return EDITED_KEYS.reduce((settings, key) => {
    const value = form.values[key];
    return value === undefined ? settings : withValue(settings, key.split('.'), value);
  }, form.from);
}

export const withEdit = (form: AiForm, key: EditedKey, value: Value): AiForm => ({
  ...form,
  values: { ...form.values, [key]: value },
});

/**
 * The keys whose value is no longer the one that was loaded. `sent`: settings sent since, whose
 * answer got lost, so either may be stored; a value put back to the loaded one counts as well.
 */
export const touchedKeys = (
  loaded: AiSettings,
  form: AiForm,
  sent: readonly AiSettings[] = [],
): EditedKey[] =>
  EDITED_KEYS.filter((key) =>
    [loaded, ...sent].some((known) => !same(valueAt(known, key), form.values[key])),
  );

export const isDirty = (loaded: AiSettings, form: AiForm): boolean =>
  touchedKeys(loaded, form).length > 0;

/** Why a field kept its value in a merge: `both` when the stored one changed as well. */
export type Kept = 'yours' | 'both';

/**
 * The form after the settings it was made from (`loaded`) were replaced by `fresh`: a field the
 * person touched keeps what they entered and is named in `kept`; every other setting is `fresh`'s.
 * A field where both hold the same is no longer a difference and is not named. `sent` as in
 * `touchedKeys`.
 */
export function merge(
  loaded: AiSettings,
  fresh: AiSettings,
  form: AiForm,
  sent: readonly AiSettings[] = [],
): { form: AiForm; kept: Partial<Record<EditedKey, Kept>> } {
  let merged = toForm(fresh);
  const kept: Partial<Record<EditedKey, Kept>> = {};
  for (const key of touchedKeys(loaded, form, sent)) {
    const value = form.values[key];
    if (value === undefined || same(value, merged.values[key])) continue;
    const known = [loaded, ...sent].some((s) => same(valueAt(s, key), merged.values[key]));
    kept[key] = known ? 'yours' : 'both';
    merged = withEdit(merged, key, value);
  }
  return { form: merged, kept };
}

/** The edited key an issue's path (`settings.persona.botName`) stands at or below. */
export function keyOfPath(path: string): EditedKey | undefined {
  return EDITED_KEYS.find((key) => `${path}.`.startsWith(`settings.${key}.`));
}
