// @vitest-environment node
// What a screen reader is told: counted, with what it is not told.
import { beforeEach, describe, expect, it } from 'vitest';
import { LIST_LIMIT } from '../../inbox-widget-client/src/wire.ts';
import {
  answer,
  type Chat,
  createWorld,
  NAME,
  openChat,
  SECOND,
  storeAll,
  texts,
  type World,
} from './world.ts';

let world: World;
beforeEach(() => {
  world = createWorld();
});

const later = () => world.advance(3 * SECOND);

/** Each text the state was given, in order. */
function heard(chat: Chat): string[] {
  const element = chat.get('[role="status"]');
  const all: string[] = [];
  let value = element.textContent ?? '';
  Object.defineProperty(element, 'textContent', {
    get: () => value,
    set: (text: string) => {
      value = String(text);
      all.push(value);
    },
  });
  return all;
}

describe('new messages', () => {
  it('one log and one state, both in the panel', async () => {
    const chat = openChat(world);
    expect(chat.all('[role="log"]')).toHaveLength(1);
    expect(chat.all('[role="status"]')).toHaveLength(1);
    expect(chat.all('.panel [role="log"], .panel [role="status"]')).toHaveLength(2);
    // The list that is drawn again and again is none of them.
    expect(chat.all('[role="log"] .message, [aria-live] .message')).toEqual([]);
  });

  it('of the team and the assistant are told once, with who wrote them; one’s own are not', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('Hello');
    await later();
    expect(chat.log()).toEqual([]);
    await answer(world, 'I look it up', 'ai');
    await later();
    await answer(world, 'Yes');
    await later();
    await chat.write('Thanks');
    await world.advance(30 * SECOND);
    expect(chat.log()).toEqual(['AI assistant: I look it up', 'Team: Yes']);
  });

  it('are not told again when the list is drawn again after a lost connection', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('Hello');
    await answer(world, 'Good morning');
    await later();
    world.server.setOffline(true);
    await world.advance(60 * SECOND);
    world.server.setOffline(false);
    await chat.online();
    await world.advance(60 * SECOND);
    expect(chat.lines()).toEqual(['Hello', 'Good morning']);
    expect(chat.log()).toEqual(['Team: Good morning']);
  });

  it('of an earlier page view are not told; one that comes after them is', async () => {
    const first = openChat(world);
    await first.begin();
    await first.write('Hello');
    await answer(world, 'Good morning');
    await later();
    first.client.stop();
    await answer(world, 'Since then');

    const chat = openChat(world, { storage: first.storage });
    await world.settle();
    await chat.toggle();
    expect(chat.lines()).toEqual(['Hello', 'Good morning', 'Since then']);
    expect(chat.log()).toEqual([]);
    await answer(world, 'Now');
    await later();
    expect(chat.log()).toEqual(['Team: Now']);
  });

  it('of a history of more than one page none is told; one that comes after it is', async () => {
    const first = openChat(world);
    await first.begin();
    await first.write('Hello');
    const id = await storeAll(world);
    for (let i = 0; i < LIST_LIMIT + 20; i++) {
      await world.server.reply(id, `reply ${i}`, 'member', 'sent');
    }
    first.client.stop();
    const chat = openChat(world, { storage: first.storage });
    await world.settle();
    await chat.toggle();
    await later();
    expect(chat.rows()).toHaveLength(LIST_LIMIT + 21);
    expect(chat.log()).toEqual([]);
    await answer(world, 'Now');
    await later();
    expect(chat.log()).toEqual(['Team: Now']);
  });

  it('after a session that had ended the new conversation is told from its first answer', async () => {
    const first = openChat(world);
    await first.begin();
    first.client.stop();
    world.server.revoke(first.token());
    const chat = openChat(world, { storage: first.storage });
    await world.settle();
    await chat.toggle();
    chat.type('#name', NAME);
    await chat.press(texts.start);
    // The answer of the send is slow, so one's own words and the reply come in one page of the list.
    chat.wire.via = async (kind, go) => {
      const given = await go();
      return kind === 'post' ? new Promise<never>(() => {}) : given;
    };
    await chat.write('Hello again');
    await answer(world, 'Welcome back');
    await later();
    expect(chat.log()).toEqual(['Team: Welcome back']);
  });

  it('of a conversation that ended under way leave the log when the next one is listed', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('Hello');
    await answer(world, 'Words of before');
    await later();
    expect(chat.log()).toEqual(['Team: Words of before']);
    world.server.revoke(chat.token());
    await chat.write('Hello again');
    await world.advance(10 * SECOND);
    // It was refused; the words of before are gone from the panel.
    expect([chat.lines(), chat.log()]).toEqual([[`Hello again (${texts.failed})`], []]);
    await chat.press(texts.again);
    await answer(world, 'Welcome back');
    await later();
    expect(chat.log()).toEqual(['Team: Welcome back']);
  });

  it('that came while the panel was closed are not told, and nothing is told twice after it', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('Hello');
    await answer(world, 'one');
    await later();
    await chat.toggle();
    expect(chat.log()).toEqual([]);
    await answer(world, 'two');
    await world.advance(30 * SECOND);
    expect(chat.log()).toEqual([]);
    await chat.toggle();
    await later();
    expect(chat.lines()).toEqual(['Hello', 'one', 'two']);
    expect(chat.log()).toEqual([]);
    await answer(world, 'three');
    await later();
    expect(chat.log()).toEqual(['Team: three']);
  });

  it.each([
    ['nothing in it yet', 0],
    ['exactly one full page', LIST_LIMIT],
    ['exactly two full pages', 2 * LIST_LIMIT],
  ])(
    'after a reload of a conversation with %s, what the team writes next is told',
    async (_what, count) => {
      const first = openChat(world);
      await first.begin();
      await first.write('Hello');
      if (count > 0) {
        const id = await storeAll(world);
        for (let i = 1; i < count; i++) {
          await world.server.reply(id, `reply ${i}`, 'member', 'sent');
        }
      }
      first.client.stop();

      const chat = openChat(world, { storage: first.storage });
      await world.settle();
      await chat.toggle();
      await later();
      expect(chat.rows()).toHaveLength(count);
      expect(chat.log()).toEqual([]);
      // The visitor reads older messages: only the button says that something came.
      const scroller = chat.get('.scroll');
      for (const [name, value] of [
        ['scrollHeight', 900],
        ['clientHeight', 300],
      ] as const) {
        Object.defineProperty(scroller, name, { configurable: true, get: () => value });
      }
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new chat.window.Event('scroll'));
      await answer(world, 'Now');
      await later();
      expect(chat.log()).toEqual(['Team: Now']);
      expect(chat.shown('.talk > .link')).toBe(true);
    },
  );
});

describe('the states', () => {
  it('a message that was not sent is told, each time it fails', async () => {
    const chat = openChat(world);
    await chat.begin();
    const all = heard(chat);
    chat.wire.via = async (kind, go) => {
      if (kind === 'post') throw new TypeError('lost');
      return go();
    };
    await chat.write('Hello');
    expect(all.filter((text) => text === texts.failed)).toHaveLength(1);
    await later();
    expect(all.filter((text) => text === texts.failed)).toHaveLength(1);
    await chat.press(texts.again);
    expect(all.filter((text) => text === texts.failed)).toHaveLength(2);
  });

  it('a wait is told at its start only, while the countdown goes on in sight', async () => {
    const chat = openChat(world);
    await chat.toggle();
    const all = heard(chat);
    chat.wire.via = async () =>
      new Response('{"error":"rate_limited"}', { status: 429, headers: { 'retry-after': '60' } });
    chat.type('#name', NAME);
    await chat.press(texts.start);
    const wait = texts.waitStart.replace('{time}', '1:00');
    expect(chat.said()).toBe(wait);
    await world.advance(5 * SECOND);
    expect(chat.notice()).toBe(texts.waitStart.replace('{time}', '0:55'));
    expect(all.filter((text) => text.startsWith('Too many'))).toEqual([wait]);
    await world.advance(60 * SECOND);
    expect(chat.said()).toBe('');
  });

  it('a message refused for too many: both are said', async () => {
    const chat = openChat(world);
    await chat.begin();
    chat.wire.via = async (kind, go) =>
      kind === 'post'
        ? new Response('{"error":"rate_limited"}', {
            status: 429,
            headers: { 'retry-after': '60' },
          })
        : go();
    await chat.write('Hello');
    expect(chat.said()).toBe(`${texts.failed} ${texts.wait.replace('{time}', '1:00')}`);
  });

  it('a message that was sent after all, or given up, is no longer said to be not sent', async () => {
    const chat = openChat(world);
    await chat.begin();
    let lost = true;
    chat.wire.via = async (kind, go) => {
      if (kind === 'post' && lost) throw new TypeError('lost');
      return go();
    };
    await chat.write('Hello');
    expect(chat.said()).toBe(texts.failed);
    lost = false;
    await chat.press(texts.again);
    expect(chat.lines()).toEqual(['Hello']);
    expect(chat.said()).toBe('');
    lost = true;
    await chat.write('Thanks');
    expect(chat.said()).toBe(texts.failed);
    await chat.press(texts.discard);
    expect(chat.said()).toBe('');
  });

  it('a lost connection does not take the place of a message that was not sent', async () => {
    const chat = openChat(world);
    await chat.begin();
    world.server.setOffline(true);
    await chat.write('Hello');
    await world.advance(30 * SECOND);
    expect(chat.notice()).toBe(texts.reconnecting);
    expect(chat.said()).toBe(`${texts.failed} ${texts.reconnecting}`);
  });

  it('a message given up during a wait does not tell the countdown again', async () => {
    const chat = openChat(world);
    await chat.begin();
    chat.wire.via = async (kind, go) =>
      kind === 'post'
        ? new Response('{"error":"rate_limited"}', {
            status: 429,
            headers: { 'retry-after': '60' },
          })
        : go();
    await chat.write('Hello');
    const all = heard(chat);
    await world.advance(5 * SECOND);
    await chat.press(texts.discard);
    await world.advance(5 * SECOND);
    expect(chat.notice()).toBe(texts.wait.replace('{time}', '0:50'));
    expect(all).toEqual(['']);
  });

  it('no connection is told once, however often it is drawn', async () => {
    const chat = openChat(world);
    await chat.toggle();
    const all = heard(chat);
    world.server.setOffline(true);
    chat.type('#name', NAME);
    await chat.press(texts.start);
    expect(chat.said()).toBe(texts.down);
    for (let i = 0; i < 3; i++) await chat.behind(i % 2 === 0);
    await world.advance(30 * SECOND);
    expect(all.filter((text) => text === texts.down)).toHaveLength(1);
    // Closed, nothing is left to be said; opened again, the state is said again.
    await chat.toggle();
    expect(chat.said()).toBe('');
    await chat.toggle();
    expect(chat.said()).toBe(texts.down);
  });
});
