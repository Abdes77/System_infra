// What the server itself says in the assistant (docs/design/part-46.md 4.1): its catalog, the same
// texts in the namespace `assistant` of `@erp/i18n`, and a title for every action it offers.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../../src/assistant/locales/en.json' with { type: 'json' };
import { allRules } from '../../src/assistant/rules/index.ts';
import { assistantText } from '../../src/assistant/text.ts';

type Catalog = { [key: string]: string | Catalog };

function keysOf(catalog: Catalog, prefix = ''): string[] {
  return Object.entries(catalog).flatMap(([key, value]) =>
    typeof value === 'string' ? [prefix + key] : keysOf(value, `${prefix}${key}.`),
  );
}

describe('the texts of the assistant', () => {
  it('are the same on the server and on the screens', () => {
    const screens = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as Catalog;
    expect(Object.keys(en)).toEqual(['assistant']);
    // `voice` holds the texts of the page of recordings, which the server never says.
    const { voice, ...said } = screens.assistant as Catalog;
    expect(said).toEqual(en.assistant);
    expect(Object.keys(voice as Catalog).sort()).toEqual([
      'keepRecordings',
      'keepRecordingsHelp',
      'page',
    ]);
  });

  it('hold a title for every row that is not never, and for nothing else', () => {
    const offered = [...allRules()].filter(([, rule]) => rule.class !== 'never').map(([p]) => p);
    expect(offered).toContain('records.create');
    expect(keysOf(en.assistant.actions).sort()).toEqual(offered.sort());
    for (const path of offered) {
      expect(assistantText(`assistant.actions.${path}`), path).toMatch(/^[A-Z][^\r\n]*[^\s.]$/);
    }
  });

  it('name both ways of an action that goes both ways', () => {
    // The title stands on the card that asks: `read: false` marks as unread.
    expect(assistantText('assistant.actions.notifications.markRead')).toMatch(/read or unread$/);
  });

  it('are English for a language without a catalog, and throw for a key English lacks', () => {
    expect(assistantText('assistant.actions.records.create')).toBe('Create a record');
    expect(assistantText('assistant.actions.records.create', 'sv')).toBe('Create a record');
    expect(assistantText('assistant.actions.records.create', 'not a tag')).toBe('Create a record');
    for (const key of ['assistant.actions.records.nothing', 'assistant.actions.records', '']) {
      expect(() => assistantText(key), key).toThrow(`assistantText: no text for "${key}"`);
    }
  });
});
