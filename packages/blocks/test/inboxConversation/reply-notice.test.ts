// The sentence above the reply box by kind of channel (TUI17, QU17.17): none for the kinds of today,
// and none for a kind this version does not know.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { replyNoticeKey } from '../../src/blocks/inboxConversation/reply-notice.ts';

const catalog = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  inbox: Record<string, unknown> & { channel: Record<string, string> };
};
const textOf = (key: string): unknown =>
  key
    .split('.')
    .reduce<unknown>(
      (at, part) => (at as Record<string, unknown> | undefined)?.[part],
      catalog.inbox,
    );

describe('replyNoticeKey', () => {
  it('is null for the six kinds of today', () => {
    const kinds = ['email', 'whatsapp', 'messenger', 'instagram', 'widget', 'test'];
    expect(kinds.map(replyNoticeKey)).toEqual(kinds.map(() => null));
  });

  it('is null for an unknown kind and for none', () => {
    for (const kind of ['fax', '', 'constructor', '__proto__', null]) {
      expect(replyNoticeKey(kind)).toBe(null);
    }
  });

  it('names a text of the catalog wherever it names one', () => {
    for (const kind of Object.keys(catalog.inbox.channel)) {
      const key = replyNoticeKey(kind);
      if (key !== null) expect(textOf(key), kind).toEqual(expect.any(String));
    }
  });
});
