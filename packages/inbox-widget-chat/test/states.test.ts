// @vitest-environment node
// What a visitor is told when something does not work, and that no typed word is lost by it.
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryStorage } from '../../inbox-widget-client/test/client-world.ts';
import {
  answer,
  type Chat,
  createWorld,
  NAME,
  openChat,
  SECOND,
  sentTo,
  storeAll,
  texts,
  type World,
} from './world.ts';

let world: World;
beforeEach(() => {
  world = createWorld();
});

async function talking(options?: Parameters<typeof openChat>[1]): Promise<Chat> {
  const chat = openChat(world, options);
  await chat.begin();
  return chat;
}

/** Answers calls of this kind with this status, readable as on a page of the API's own origin. */
const answering =
  (kind: string, status: number, wait?: number): Chat['wire']['via'] =>
  async (asked, go) =>
    asked === kind
      ? {
          status,
          headers: { get: (name) => (name === 'retry-after' && wait ? `${wait}` : null) },
          json: async () => ({}),
        }
      : go();

describe('a message', () => {
  it('is "sending" until it is answered, and more can be written meanwhile', async () => {
    const chat = await talking();
    const waiting: (() => void)[] = [];
    chat.wire.via = async (kind, go) => {
      if (kind === 'post') await new Promise<void>((resolve) => waiting.push(resolve));
      return go();
    };
    await chat.write('one');
    await chat.write('two');
    expect(chat.lines()).toEqual(['one (Sending…)', 'two (Sending…)']);
    waiting[0]?.();
    await world.settle();
    expect(chat.lines()).toEqual(['one', 'two (Sending…)']);
    waiting[1]?.();
    await world.settle();
    expect(chat.lines()).toEqual(['one', 'two']);
  });

  it('that failed can be sent again', async () => {
    const chat = await talking();
    world.server.answerWith(503);
    await chat.write('Hello');
    expect(chat.lines()).toEqual(['Hello (Not sent.)']);
    expect(chat.value('textarea')).toBe('');
    world.server.answerWith(null);
    await chat.press(texts.again, '.message');
    expect(chat.lines()).toEqual(['Hello']);
    expect(sentTo(world)).toHaveLength(1);
  });

  it('that failed can be thrown away, alone', async () => {
    const chat = await talking();
    world.server.answerWith(503);
    await chat.write('one');
    await chat.write('two');
    chat.all('.message')[0]?.querySelectorAll('button')[1]?.click();
    await world.settle();
    expect(chat.lines()).toEqual(['two (Not sent.)']);
    expect(chat.of('post')).toHaveLength(2);
  });

  it('whose answer was lost is not told twice', async () => {
    const chat = await talking();
    world.server.loseNextPostAnswer();
    await chat.write('Hello');
    await world.advance(3 * SECOND);
    expect(chat.lines()).toEqual(['Hello']);
  });
});

describe('the connection', () => {
  it('lost in a conversation: it says so, keeps what is written and goes on by itself', async () => {
    const chat = await talking();
    await chat.write('Hello');
    await storeAll(world);
    world.server.setOffline(true);
    await world.advance(10 * SECOND);
    expect(chat.notice()).toBe(texts.reconnecting);
    expect(chat.shown('.talk')).toBe(true);
    expect(chat.lines()).toEqual(['Hello']);
    // What is sent now waits for its turn.
    await chat.write('Still there?');
    expect(chat.lines()).toEqual(['Hello', 'Still there? (Sending…)']);
    chat.type('textarea', 'half a wor');
    world.server.setOffline(false);
    await chat.online();
    await world.advance(6 * SECOND);
    expect(chat.notice()).toBe('');
    await storeAll(world);
    await world.advance(3 * SECOND);
    expect(chat.lines()).toEqual(['Hello', 'Still there?']);
    expect(chat.value('textarea')).toBe('half a wor');
  });

  it.each([
    ['offline', (_chat: Chat) => world.server.setOffline(true)],
    ['a fault of the server', (_chat: Chat) => world.server.answerWith(500)],
    [
      'refused, readable',
      (chat: Chat) => {
        chat.wire.via = answering('session', 401);
      },
    ],
  ])('not there at the start (%s): one text, the form keeps its words', async (_what, breakIt) => {
    const chat = openChat(world);
    breakIt(chat);
    await chat.toggle();
    chat.type('#name', NAME);
    chat.type('#phone', '+1 555 0100');
    await chat.press(texts.start);
    expect(chat.notice()).toBe(texts.down);
    expect(chat.shown('.form')).toBe(true);
    expect(chat.value('#name')).toBe(NAME);
    expect(chat.value('#phone')).toBe('+1 555 0100');
    expect(chat.errors()).toEqual([]);
    // Only the form's own button: one way to go on, and no call without it.
    expect(() => chat.button(texts.again)).toThrow('0 buttons');
    const calls = chat.calls.length;
    await world.advance(60 * SECOND);
    expect(chat.calls).toHaveLength(calls);

    // Another press that calls nothing: the text is about the last one.
    chat.type('#email', 'nobody');
    await chat.press(texts.start);
    expect(chat.errors()).toEqual([texts.errors.email]);
    expect(chat.notice()).toBe('');
    chat.type('#email', '');

    world.server.setOffline(false);
    world.server.answerWith(null);
    chat.wire.via = (_kind, go) => go();
    await chat.press(texts.start);
    expect(chat.notice()).toBe('');
    expect(chat.shown('.talk')).toBe(true);
  });

  it('lost between the look and the start: the form, and the one text', async () => {
    const first = await talking();
    first.client.stop();
    const chat = openChat(world, { storage: first.storage });
    chat.wire.via = answering('session', 503);
    await world.settle();
    await chat.toggle();
    expect(chat.kinds()).toEqual(['list', 'list', 'session']);
    expect(chat.shown('.form')).toBe(true);
    expect(chat.notice()).toBe(texts.down);

    // At the next opening it works. When a name is needed later, the old trouble is forgotten.
    chat.wire.via = (_kind, go) => go();
    await chat.toggle();
    await chat.toggle();
    expect(chat.shown('.talk')).toBe(true);
    world.server.revoke(chat.token());
    await world.advance(20 * SECOND);
    expect(chat.notice()).toBe(texts.nameAgain);
  });

  it('closed for now: the start says so, without a reason, and the form keeps its words', async () => {
    await world.server.setOpen(false);
    const chat = openChat(world);
    await chat.toggle();
    chat.type('#name', NAME);
    await chat.press(texts.start);
    expect(chat.notice()).toBe('The chat is closed right now. Please try again later.');
    expect(chat.shown('.form')).toBe(true);
    expect(chat.value('#name')).toBe(NAME);
    // No network is another thing, and so is what comes after it.
    world.server.setOffline(true);
    await chat.press(texts.start);
    expect(chat.notice()).toBe(texts.down);
    world.server.setOffline(false);
    await chat.press(texts.start);
    expect(chat.notice()).toBe(texts.closed);
    await world.server.setOpen(true);
    await chat.press(texts.start);
    expect(chat.notice()).toBe('');
    expect(chat.shown('.talk')).toBe(true);
  });

  it('closed during a conversation: it says so, the words stay, and "Try again" goes on', async () => {
    const chat = await talking();
    await chat.write('Hello');
    await storeAll(world);
    chat.type('textarea', 'half a wor');
    await world.server.setOpen(false);
    await world.advance(5 * SECOND);
    expect(chat.status()).toBe('closed');
    expect(chat.notice()).toBe(texts.closed);
    expect(chat.lines()).toEqual(['Hello']);
    expect(chat.button(texts.send).disabled).toBe(true);
    await chat.press(texts.again);
    expect(chat.notice()).toBe(texts.closed);
    await world.server.setOpen(true);
    await chat.press(texts.again);
    expect(chat.notice()).toBe('');
    expect(chat.value('textarea')).toBe('half a wor');
    await chat.press(texts.send);
    expect(chat.lines()).toEqual(['Hello', 'half a wor']);
  });

  it('refused in a conversation: the same text, the words stay, and "Try again" goes on', async () => {
    const chat = await talking();
    await chat.write('Hello');
    chat.type('textarea', 'half a wor');
    chat.wire.via = async (_kind, go) => answering(_kind, 401)(_kind, go, undefined);
    await world.advance(3 * SECOND);
    expect(chat.status()).toBe('refused');
    expect(chat.notice()).toBe(texts.down);
    expect(chat.lines()).toEqual(['Hello']);
    // Nothing can be sent, and Enter does not swallow the words.
    expect(chat.button(texts.send).disabled).toBe(true);
    await chat.key();
    expect(chat.value('textarea')).toBe('half a wor');
    // Closing and opening asks nothing by itself.
    const calls = chat.calls.length;
    await chat.toggle();
    await chat.toggle();
    expect(chat.calls).toHaveLength(calls);

    // Still not there: the button stays.
    chat.wire.via = (_kind, go) => go();
    world.server.setOffline(true);
    await chat.press(texts.again, '.notice');
    expect(chat.notice()).toBe(texts.down);
    world.server.setOffline(false);
    await chat.press(texts.again, '.notice');
    expect(chat.notice()).toBe('');
    expect(chat.button(texts.send).disabled).toBe(false);
    await chat.key();
    expect(sentTo(world).map(({ body }) => body)).toEqual(['Hello', 'half a wor']);
  });

  it('says "Connecting" while the form is on its way, and a second press does nothing', async () => {
    const chat = openChat(world);
    let go = () => {};
    chat.wire.via = async (_kind, call) => {
      await new Promise<void>((resolve) => {
        go = resolve;
      });
      return call();
    };
    await chat.toggle();
    chat.type('#name', NAME);
    await chat.press(texts.start);
    expect(chat.notice()).toBe(texts.connecting);
    expect(chat.shown('.form')).toBe(true);
    expect(chat.button(texts.start).disabled).toBe(true);
    chat.get('.form').dispatchEvent(new chat.window.Event('submit', { cancelable: true }));
    await world.settle();
    expect(chat.of('session')).toHaveLength(1);
    chat.wire.via = (_kind, call) => call();
    go();
    await world.settle();
    expect(chat.notice()).toBe('');
  });
});

describe('the session ended and a new one needs a name', () => {
  /** A visitor of an earlier page view, whose name this page does not know. */
  async function comeBack() {
    const first = await talking();
    await first.write('Hello');
    await answer(world, 'Good morning');
    await world.advance(3 * SECOND);
    first.client.stop();
    const chat = openChat(world, { storage: first.storage });
    await chat.toggle();
    expect(chat.lines()).toHaveLength(2);
    return chat;
  }

  it('the form asks for it again, and what waited goes out after it by itself, once', async () => {
    const chat = await comeBack();
    world.server.revoke(chat.token());
    // This one was refused, which a page on another site reads as not sent.
    await chat.write('Are you there?');
    expect(chat.lines().at(-1)).toBe('Are you there? (Not sent.)');
    // This one waits, because the session is being checked.
    let go = () => {};
    chat.wire.via = async (kind, call) => {
      if (kind === 'session') {
        await new Promise<void>((resolve) => {
          go = resolve;
        });
      }
      return call();
    };
    await world.advance(5 * SECOND);
    expect(chat.notice()).toBe(texts.reconnecting);
    await chat.write('Hello again');
    expect(chat.lines().at(-1)).toBe('Hello again (Sending…)');
    chat.type('textarea', 'half a wor');
    chat.wire.via = (_kind, call) => call();
    go();
    await world.settle();
    expect(chat.status()).toBe('profile');
    expect(chat.shown('.form')).toBe(true);
    expect(chat.shown('.talk')).toBe(false);
    expect(chat.notice()).toBe(texts.nameAgain);
    expect(sentTo(world).map(({ body }) => body)).toEqual(['Hello']);

    // Not without a name, and nothing is called for it.
    const calls = chat.calls.length;
    await chat.press(texts.start);
    expect(chat.errors()).toEqual([texts.errors.name]);
    expect(chat.calls).toHaveLength(calls);
    expect(chat.notice()).toBe(texts.nameAgain);
    // Closing and opening leaves it so.
    await chat.toggle();
    await chat.toggle();
    expect(chat.notice()).toBe(texts.nameAgain);
    expect(chat.calls).toHaveLength(calls);

    chat.type('#name', NAME);
    await chat.press(texts.start);
    await world.advance(3 * SECOND);
    expect(chat.shown('.talk')).toBe(true);
    expect(chat.notice()).toBe('');
    expect(chat.value('textarea')).toBe('half a wor');
    const bodies = () => sentTo(world).map(({ body }) => body);
    // The other conversation is out of reach. What waited is out; what was not sent has its button.
    expect(bodies()).toEqual(['Hello', 'Hello again']);
    expect(chat.lines().sort()).toEqual(['Are you there? (Not sent.)', 'Hello again']);
    await chat.press(texts.again, '.message');
    expect(bodies()).toEqual(['Hello', 'Hello again', 'Are you there?']);
    expect(chat.lines().sort()).toEqual(['Are you there?', 'Hello again']);
  });

  it('a start that does not connect then: the one text, and the form stays', async () => {
    const chat = await comeBack();
    world.server.revoke(chat.token());
    await world.advance(20 * SECOND);
    expect(chat.status()).toBe('profile');
    world.server.setOffline(true);
    chat.type('#name', NAME);
    await chat.press(texts.start);
    expect(chat.notice()).toBe(texts.down);
    expect(chat.shown('.form')).toBe(true);
    expect(chat.value('#name')).toBe(NAME);
    world.server.setOffline(false);
    await chat.press(texts.start);
    expect(chat.shown('.talk')).toBe(true);
  });

  it('another tab has begun one meanwhile: opening does not start without the name', async () => {
    const chat = await comeBack();
    world.server.revoke(chat.token());
    await world.advance(20 * SECOND);
    expect(chat.status()).toBe('profile');
    const other = openChat(world, { storage: chat.storage });
    await other.begin();
    await chat.toggle();
    const calls = chat.calls.length;
    await chat.toggle();
    expect(chat.calls).toHaveLength(calls);
    expect(chat.errors()).toEqual([]);
    expect(chat.notice()).toBe(texts.nameAgain);
  });

  it('a name typed in this page view is used without asking', async () => {
    const chat = await talking();
    world.server.revoke(chat.token());
    await world.advance(20 * SECOND);
    expect(chat.status()).toBe('live');
    expect(chat.shown('.talk')).toBe(true);
    expect(chat.of('session')).toHaveLength(2);
  });
});

describe('too many', () => {
  it('messages: the wait is counted down without a call, then the message can go', async () => {
    const chat = await talking();
    await world.server.fillMessages(chat.token(), 30);
    await world.advance(18 * SECOND);
    await chat.write('Hello');
    const wait = (time: string) => texts.wait.replace('{time}', time);
    expect(chat.notice()).toBe(wait('0:42'));
    expect(chat.lines()).toEqual(['Hello (Not sent.)']);
    const posts = chat.of('post').length;
    // Nothing can be sent, by button or key, and the words stay.
    expect(chat.button(texts.send).disabled).toBe(true);
    expect(chat.button(texts.again).disabled).toBe(true);
    chat.type('textarea', 'And?');
    expect(await chat.key()).toBe(true);
    expect(chat.value('textarea')).toBe('And?');
    await world.advance(33 * SECOND);
    expect(chat.notice()).toBe(wait('0:09'));
    await world.advance(8 * SECOND);
    expect(chat.notice()).toBe(wait('0:01'));
    await world.advance(1 * SECOND);
    expect(chat.notice()).toBe('');
    expect(chat.of('post')).toHaveLength(posts);
    await chat.press(texts.again, '.message');
    await chat.key();
    expect(chat.lines()).toEqual(['Hello', 'And?']);
  });

  it('every message that was not sent waits, an older one too, and can go after it', async () => {
    const chat = await talking();
    world.server.answerWith(503);
    await chat.write('one');
    world.server.answerWith(null);
    chat.wire.via = answering('post', 429, 10);
    await chat.write('two');
    const waiting = () =>
      (chat.all('.message .link') as unknown as HTMLButtonElement[])
        .filter(({ textContent }) => textContent === texts.again)
        .map(({ disabled }) => disabled);
    expect(chat.lines()).toEqual(['one (Not sent.)', 'two (Not sent.)']);
    expect(waiting()).toEqual([true, true]);
    await world.advance(10 * SECOND);
    expect(waiting()).toEqual([false, false]);
  });

  it('a message that is sent again: its wait is counted down too', async () => {
    const chat = await talking();
    world.server.answerWith(503);
    await chat.write('one');
    world.server.answerWith(null);
    chat.wire.via = answering('post', 429, 10);
    expect(chat.notice()).toBe('');
    await chat.press(texts.again, '.message');
    expect(chat.notice()).toBe(texts.wait.replace('{time}', '0:10'));
    expect(chat.lines()).toEqual(['one (Not sent.)']);
  });

  it('new sessions: the form keeps its words and its button waits', async () => {
    const address = '203.0.113.7';
    for (let i = 0; i < 10; i++) {
      const other = world.page({ address });
      await other.open({ name: 'x' });
      other.client.stop();
      if (i % 5 === 4) await world.advance(60 * SECOND);
    }
    const chat = openChat(world, { address });
    await chat.begin();
    const wait = (time: string) => texts.waitStart.replace('{time}', time);
    expect(chat.notice()).toBe(wait('58:00'));
    expect(chat.shown('.form')).toBe(true);
    expect(chat.value('#name')).toBe(NAME);
    expect(chat.button(texts.start).disabled).toBe(true);
    chat.get('.form').dispatchEvent(new chat.window.Event('submit', { cancelable: true }));
    await world.advance(58 * 60 * SECOND);
    expect(chat.of('session')).toHaveLength(1);
    // The wait is over: that it did not connect is not true, so nothing is said.
    expect(chat.notice()).toBe('');
    await chat.press(texts.start);
    expect(chat.shown('.talk')).toBe(true);
  });

  it('opened again during the wait: it starts nothing, and after it the form can', async () => {
    const first = await talking();
    first.client.stop();
    const chat = openChat(world, { storage: first.storage });
    await world.settle();
    chat.wire.via = answering('session', 429, 60);
    await chat.toggle();
    expect(chat.notice()).toBe(texts.waitStart.replace('{time}', '1:00'));
    const calls = chat.calls.length;
    await world.advance(10 * SECOND);
    await chat.toggle();
    await chat.toggle();
    expect(chat.calls).toHaveLength(calls);
    expect(chat.notice()).toBe(texts.waitStart.replace('{time}', '0:50'));
    expect(chat.shown('.form')).toBe(true);

    chat.wire.via = (_kind, go) => go();
    await world.advance(50 * SECOND);
    expect(chat.calls).toHaveLength(calls);
    chat.type('#name', NAME);
    await chat.press(texts.start);
    expect(chat.shown('.talk')).toBe(true);
    expect(await world.server.sessions()).toBe(1);
  });

  it('at "Try again" of a conversation: after the wait the button is back', async () => {
    const chat = await talking();
    chat.wire.via = async (kind, go) => answering(kind, 401)(kind, go, undefined);
    await world.advance(3 * SECOND);
    chat.wire.via = answering('session', 429, 5);
    await chat.press(texts.again, '.notice');
    expect(chat.notice()).toBe(texts.waitStart.replace('{time}', '0:05'));
    expect(() => chat.button(texts.again)).toThrow('0 buttons');
    await world.advance(5 * SECOND);
    expect(chat.notice()).toBe(texts.down);
    chat.wire.via = (_kind, go) => go();
    await chat.press(texts.again, '.notice');
    expect(chat.notice()).toBe('');
    // The next wait is one for messages, and says so.
    chat.wire.via = answering('post', 429, 5);
    await chat.write('Hello');
    expect(chat.notice()).toBe(texts.wait.replace('{time}', '0:05'));
  });

  it('a second wait takes the place of the first; two never run', async () => {
    const chat = await talking();
    let wait = 40;
    const waiting: (() => void)[] = [];
    chat.wire.via = async (kind, go) => {
      if (kind !== 'post') return go();
      await new Promise<void>((resolve) => waiting.push(resolve));
      return answering('post', 429, wait)(kind, go, undefined);
    };
    await chat.write('one');
    await chat.write('two');
    waiting[0]?.();
    await world.settle();
    await world.advance(2 * SECOND);
    expect(chat.notice()).toContain('0:38');
    wait = 20;
    waiting[1]?.();
    await world.settle();
    expect(chat.notice()).toContain('0:20');
    await world.advance(5 * SECOND);
    expect(chat.notice()).toContain('0:15');
  });

  it('a computer that slept counts the time it slept; a clock set back does not stop the count', async () => {
    const chat = await talking();
    chat.wire.via = answering('post', 429, 600);
    await chat.write('Hello');
    const time = () => chat.notice().replace(/^.* in |\.$/g, '');
    expect(time()).toBe('10:00');
    world.sleep(500 * SECOND);
    await world.advance(1 * SECOND);
    expect(time()).toBe('1:39');
    world.jump(-7200 * SECOND);
    await world.advance(2 * SECOND);
    expect(time()).toBe('1:37');
    // Past its end it is over, not below nothing.
    world.sleep(8000 * SECOND);
    await world.advance(1 * SECOND);
    expect(chat.notice()).toBe('');
    expect(chat.button(texts.send).disabled).toBe(false);
  });
});

describe('a text that cannot be sent', () => {
  it.each([
    ['2,001 characters', 'a'.repeat(2001)],
    ['a sign the server cannot store', 'a\u0000b'],
  ])('%s: it is said at the field, which keeps it; nothing is called', async (_what, text) => {
    const chat = await talking();
    chat.type('textarea', text);
    await chat.key();
    expect(chat.errors()).toEqual([texts.errors.text]);
    expect(chat.value('textarea')).toBe(text);
    expect(chat.lines()).toEqual([]);
    expect(chat.of('post')).toEqual([]);
    chat.type('textarea', 'shorter');
    expect(chat.errors()).toEqual([]);
  });

  it('2,000 characters go, an emoji counting once', async () => {
    const chat = await talking();
    const text = '👋'.repeat(2000);
    await chat.write(text);
    expect(sentTo(world).map(({ body }) => body)).toEqual([text]);
    expect(chat.errors()).toEqual([]);
  });
});

it('a page that can store nothing: the chat works as long as the page is there', async () => {
  const broken = () => {
    throw new Error('blocked');
  };
  const chat = await talking({
    storage: { ...memoryStorage(), getItem: broken, setItem: broken, removeItem: broken },
  });
  await chat.write('Hello');
  expect(chat.lines()).toEqual(['Hello']);
});
