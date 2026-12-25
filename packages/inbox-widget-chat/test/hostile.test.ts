// @vitest-environment node
// Whatever a person or the server says is text in the panel, and never reaches the page around it.
import { beforeEach, describe, expect, it } from 'vitest';
import { createWorld, openChat, SECOND, type World } from './world.ts';

let world: World;
beforeEach(() => {
  world = createWorld();
});

const HOSTILE = [
  ['markup', '<img src=x onerror="document.title=1"><script>document.title=2</script>'],
  ['the end of its element', '</p></li></ul></section><style>*{display:none}</style>'],
  ['a link', '<a href="javascript:alert(1)">x</a> https://evil.example [x](javascript:1)'],
  ['entities and braces', '&lt;b&gt; {{x}} $& {time} "\'`'],
  ['2,000 characters without a space', 'W'.repeat(2000)],
  ['marks that turn the writing direction', '\u202Egnp.exe\u2066\u200F \u2067abc'],
  ['line breaks', 'a\n\n<b>b</b>\n  c'],
] as const;

describe('hostile text', () => {
  it.each(HOSTILE)('%s stays text', async (_what, text) => {
    const plain = openChat(world);
    const chat = openChat(world);
    for (const [it, say] of [
      [plain, 'x'],
      [chat, text],
    ] as const) {
      it.wire.via = async (kind, go) => {
        const given = await go();
        if (kind !== 'session') return given;
        const body = (await given.json()) as object;
        return { ...given, json: async () => ({ ...body, greeting: say }) };
      };
      await it.begin();
      await it.write(say);
    }
    // To each visitor, by the team and by the assistant.
    const [first, second] = world.server.messages();
    for (const [message, say] of [
      [first, 'x'],
      [second, text],
    ] as const) {
      await world.server.store(message?.id ?? '');
      await world.server.reply(message?.id ?? '', say, 'member', 'sent');
      await world.server.reply(message?.id ?? '', say, 'ai', 'sent');
    }
    await world.advance(3 * SECOND);

    expect(chat.lines()).toEqual([text, text, text]);
    const texts = chat.all('.text');
    expect(texts).toHaveLength(4);
    for (const element of texts) {
      expect(element.textContent).toBe(text);
      expect(element.childNodes).toHaveLength(1);
      expect(element.firstChild?.nodeType).toBe(3);
    }
    // Not one element more than with a harmless text, and none with a style or a handler.
    const elements = (it: typeof chat) => it.all('*').map((e) => `${e.tagName} ${e.className}`);
    expect(elements(chat)).toEqual(elements(plain));
    const names = new Set(chat.all('*').flatMap((e) => e.getAttributeNames()));
    expect([...names].filter((name) => /^(on|style|src|href)/.test(name))).toEqual([]);

    // The page is what it was, but for the one bare element at its end.
    expect(chat.document.title).toBe('Shop');
    chat.document.querySelector('vanyre-chat')?.remove();
    expect(chat.document.documentElement.outerHTML).toBe(chat.before);
  });

  it('in the title and in a failed message too', async () => {
    const [, markup] = HOSTILE[0];
    const chat = openChat(world, { title: markup });
    await chat.begin();
    world.server.answerWith(500);
    await chat.write(markup);
    expect(chat.lines()).toEqual([`${markup} (Not sent.)`]);
    expect(chat.get('.title').textContent).toBe(markup);
    expect(chat.all('img, script, a')).toEqual([]);
  });
});
