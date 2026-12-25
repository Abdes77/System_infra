// The rows of the card of `settings.module.set` and `settings.module.reset`: the setting by the
// label of its screen, the value in force now and the value after. A reset shows the value that then
// applies (the workspace's preset, else the default), because it can allow what the workspace had
// switched off. `../names.ts` reads the view with the caller's own rights.
import { type FieldDescription, validateSetting } from '@erp/settings-registry';
import { moduleSettingsRegistry } from '../settings-module/index.ts';
import type { CardRow, CardValue } from './rules/index.ts';
import { assistantText, hasAssistantText } from './text.ts';

/** What `settings.module.get` answers of one setting, as far as the card needs it. */
export interface SettingNow {
  key: string;
  value: unknown;
  inherited: { value: unknown };
  tenant: { valid: boolean } | null;
}

interface Words {
  lang: string;
  own(key: string): string;
  /** The name of a member; without one `otherwise`, or the end of the card. */
  person(id: string, otherwise?: string): Promise<string>;
  hide(): never;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A text of the data between others: in quotes when it could pass for more than one name. */
const PLAIN = /^[\p{L}\p{M}\p{N}@._+'’-]+( [\p{L}\p{M}\p{N}@._+'’-]+)*$/u;
const quotedText = (text: string): string => (PLAIN.test(text) ? text : JSON.stringify(text));

/**
 * The texts of the screens that a card says too, in the server's own catalog
 * (`test/assistant/setting-card.test.ts` keeps both equal). `shell:navigation.desktop` stands at
 * `settingTexts.shell.navigation.desktop`.
 */
const textKey = (labelKey: string) => `settingTexts.${labelKey.replace(':', '.')}`;

/**
 * The rows for `key` of `module`, where `now` is what the caller reads of it. `change` holds the
 * value asked for; without it the setting is reset. Ends the card for a setting that is not there or
 * that no workspace changes, and for a value the setting does not take.
 */
export async function settingRows(
  { module, key, now }: { module: string; key: string; now: SettingNow | undefined },
  change: { value: unknown } | undefined,
  words: Words,
): Promise<CardRow[]> {
  const { lang, own, hide } = words;
  const setting = moduleSettingsRegistry().find(module, key);
  if (!setting?.tenantEditable || now === undefined) return hide();
  let after = now.inherited.value;
  if (change) {
    const checked = validateSetting(setting, change.value);
    if (!checked.ok) return hide();
    after = checked.value;
  }

  // A setting that brought no words shows what the input says.
  const known = hasAssistantText(`assistant.card.${textKey(setting.labelKey)}`);
  const said = (labelKey: string, otherwise: string): string =>
    hasAssistantText(`assistant.card.${textKey(labelKey)}`) ? own(textKey(labelKey)) : otherwise;

  /** A value as its screen words it; `past`: a name that is gone does not end the card. */
  async function shown(field: FieldDescription, value: unknown, past: boolean): Promise<CardValue> {
    if (field.kind === 'nullable') {
      return value === null
        ? said(field.nullLabelKey, own('empty'))
        : shown(field.inner, value, past);
    }
    if (field.kind === 'choice') {
      const word = (one: unknown) =>
        said(field.options.find((o) => o.value === one)?.labelKey ?? '', String(one));
      return Array.isArray(value) ? value.map(word) : word(value);
    }
    if (field.kind === 'list') {
      const items: string[] = [];
      for (const each of value as unknown[]) items.push(await inLine(field.item, each, past));
      return items;
    }
    if (field.kind === 'object') return inLine(field, value, past);
    if (field.kind === 'text' && UUID.test(String(value))) {
      return words.person(String(value), past ? own('unknown') : undefined);
    }
    return value as CardValue;
  }

  /** The same as one text, for an item of a list and a member of an object. */
  async function inLine(field: FieldDescription, value: unknown, past: boolean): Promise<string> {
    if (field.kind === 'object') {
      const parts: string[] = [];
      for (const { name, labelKey, field: inner } of field.properties) {
        const text = await inLine(inner, (value as Record<string, unknown>)[name], past);
        parts.push(
          assistantText('assistant.card.part', lang, { label: said(labelKey, name), text }),
        );
      }
      return parts.join(', ');
    }
    if (field.kind === 'nullable' && value !== null) return inLine(field.inner, value, past);
    const one = await shown(field, value, past);
    if (field.kind === 'text') return quotedText(String(one));
    if (typeof one === 'boolean') return own(one ? 'yes' : 'no');
    if (Array.isArray(one)) return one.join(', ');
    return one === null
      ? own('empty')
      : typeof one === 'object'
        ? JSON.stringify(one)
        : String(one);
  }

  const { description } = setting.field;
  const row: CardRow = {
    ...(known
      ? { labelKey: `assistant:card.${textKey(setting.labelKey)}` }
      : { labelKey: 'assistant:card.value' }),
    // A stored value that is not valid: who reads the setting decides what applies, so nobody can
    // say it here (`ai.sends` counts as "off" then).
    old: now.tenant?.valid === false ? own('unknown') : await shown(description, now.value, true),
    value: await shown(description, after, false),
  };
  const name = `settingModules.${module}`;
  const isNamed = hasAssistantText(`assistant.card.${name}`);
  return [
    { labelKey: 'assistant:card.module', value: isNamed ? own(name) : module },
    ...(known ? [] : [{ labelKey: 'assistant:card.key', value: key }]),
    row,
  ];
}
