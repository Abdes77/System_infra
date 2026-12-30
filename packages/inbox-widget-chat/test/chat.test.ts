// @vitest-environment node
// The conversation from the first press to an answer, and when a call is made at all.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  answer,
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

/** A visitor who talked, was answered and left: only the storage is left of them. */
async function visitor() {
  const chat = openChat(world);
  await chat.begin();
  await chat.write('Hello');
  await answer(world, 'Good morning');
  await world.advance(3 * SECOND);
  expect(chat.lines()).toEqual(['Hello', 'Good morning']);
  chat.client.stop();
  return chat;
}

describe('the whole way', () => {
  it('from the form to an answered message', async () => {
    const chat = openChat(world, { title: 'Acme help' });
    expect(chat.shown('.panel')).toBe(false);

    await chat.toggle();
    expect(chat.shown('.form')).toBe(true);
    expect(chat.shown('.talk')).toBe(false);
    expect(chat.get('.title').textContent).toBe('Acme help');
    expect(chat.notice()).toBe('');
    chat.type('#name', ` ${NAME} `);
    chat.type('#email', 'nia@example.com');
    await chat.press(texts.start);

    expect(chat.shown('.form')).toBe(false);
    expect(chat.get('.greeting').textContent).toBe('greeting');
    expect(chat.rows()).toEqual([]);
    // The field says what it is for, also when something stands in it.
    expect(chat.get('textarea').getAttribute('aria-label')).toBe(texts.write);
    expect(chat.get('textarea').getAttribute('placeholder')).toBe(texts.write);
    expect(chat.of('session').map(({ body }) => body)).toEqual([
      { key: world.server.key, name: NAME, email: 'nia@example.com' },
    ]);

    chat.type('textarea', '  Is it in stock?\nIn blue? ');
    await chat.press(texts.send);
    const text = 'Is it in stock?\nIn blue?';
    expect(chat.value('textarea')).toBe('');
    expect(chat.rows()).toEqual([{ who: 'You', text, state: '', own: true }]);
    expect(sentTo(world).map(({ body }) => body)).toEqual([text]);

    await answer(world, 'I look it up', 'ai');
    await answer(world, 'Yes, it is');
    await world.advance(3 * SECOND);
    expect(chat.rows()).toEqual([
      { who: 'You', text, state: '', own: true },
      { who: 'AI assistant', text: 'I look it up', state: '', own: false },
      { who: 'Team', text: 'Yes, it is', state: '', own: false },
    ]);
    // The assistant is told apart by more than a word.
    expect(chat.all('.badge').map((badge) => badge.textContent)).toEqual(['AI assistant']);
    const times = chat.all('time');
    expect(times).toHaveLength(3);
    for (const time of times) {
      expect(time.getAttribute('datetime')).toMatch(/^2026-12-22T12:00:0\d/);
      expect(time.textContent).toMatch(/22.*\d{1,2}[:.]00/);
    }
  });

  it('a greeting that is empty takes no place', async () => {
    const chat = openChat(world);
    chat.wire.via = async (kind, go) => {
      const given = await go();
      if (kind !== 'session') return given;
      const body = (await given.json()) as object;
      return { ...given, json: async () => ({ ...body, greeting: '' }) };
    };
    await chat.begin();
    expect(chat.shown('.talk')).toBe(true);
    expect(chat.shown('.greeting')).toBe(false);
  });

  it('messages stand in the order of the list, and what did not change stays the same element', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('one');
    await answer(world, 'two');
    await world.advance(3 * SECOND);
    const [first, second] = chat.all('.message');
    await chat.write('three');
    await answer(world, 'four');
    await world.advance(3 * SECOND);
    expect(chat.lines()).toEqual(['one', 'two', 'three', 'four']);
    expect(chat.all('.message')[0]).toBe(first);
    expect(chat.all('.message')[1]).toBe(second);
    // One of the visitor's own that is not sent yet stands behind what came meanwhile.
    chat.wire.via = (kind, go) => (kind === 'post' ? new Promise(() => {}) : go());
    await chat.write('five');
    await answer(world, 'six');
    await world.advance(3 * SECOND);
    expect(chat.lines()).toEqual(['one', 'two', 'three', 'four', 'six', 'five (Sending…)']);
  });

  it('the list follows what comes, but not while older messages are read', async () => {
    const chat = openChat(world);
    await chat.begin();
    const scroller = chat.get('.scroll');
    let height = 1000;
    let room = 400;
    Object.defineProperties(scroller, {
      // An error below the field takes room from the list: its end is 50 further away.
      scrollHeight: { get: () => height + 50 * chat.errors().length },
      clientHeight: { get: () => room },
    });
    const scrollTo = (top: number) => {
      scroller.scrollTop = top;
      scroller.dispatchEvent(new chat.window.Event('scroll'));
    };
    scrollTo(100);
    // One's own words are always shown.
    await chat.write('mine');
    expect(scroller.scrollTop).toBe(1000);
    scrollTo(100);
    await answer(world, 'theirs');
    await world.advance(3 * SECOND);
    expect(chat.lines()).toEqual(['mine', 'theirs']);
    expect(scroller.scrollTop).toBe(100);
    // Near the end is at the end, and a notice that takes room changes nothing about it.
    scrollTo(570);
    height = 1200;
    room = 300;
    await answer(world, 'more');
    await world.advance(3 * SECOND);
    expect(scroller.scrollTop).toBe(1200);
    chat.type('textarea', 'a'.repeat(2001));
    await chat.key();
    expect(scroller.scrollTop).toBe(1250);
    // A closed panel has no place to keep: it opens at the end.
    scrollTo(100);
    await chat.toggle();
    await chat.toggle();
    expect(scroller.scrollTop).toBe(1250);
  });
});

describe('Enter in the message field', () => {
  it('sends', async () => {
    const chat = openChat(world);
    await chat.begin();
    chat.type('textarea', 'Hello');
    expect(await chat.key()).toBe(true);
    expect(chat.lines()).toEqual(['Hello']);
    expect(chat.value('textarea')).toBe('');
  });

  it.each([
    ['with Shift makes a new line', { shiftKey: true }],
    ['during a composition ends the word', { isComposing: true }],
    ['that ends a composition in Safari ends the word', { keyCode: 229 }],
    ['no: another key', { key: 'a' }],
  ])('%s: it is the browser’s, and nothing is sent', async (_what, init) => {
    const chat = openChat(world);
    await chat.begin();
    chat.type('textarea', 'Hello');
    expect(await chat.key(init)).toBe(false);
    expect(chat.lines()).toEqual([]);
    expect(chat.value('textarea')).toBe('Hello');
    expect(chat.of('post')).toEqual([]);
  });

  it('with nothing written does nothing', async () => {
    const chat = openChat(world);
    await chat.begin();
    chat.type('textarea', ' \n ');
    expect(await chat.key()).toBe(true);
    await chat.press(texts.send);
    expect(chat.of('post')).toEqual([]);
    expect(chat.errors()).toEqual([]);
  });
});

describe('when calls are made', () => {
  it('a closed chat without a token: none, however long the page stays', async () => {
    const chat = openChat(world);
    await chat.online();
    await chat.behind(true);
    await chat.behind(false);
    await world.advance(3600 * SECOND);
    expect(chat.calls).toEqual([]);
    expect(chat.marked()).toBe(false);
  });

  it('no session before the press: opening, typing and closing call nothing', async () => {
    const chat = openChat(world);
    await chat.toggle();
    chat.type('#name', NAME);
    await world.advance(60 * SECOND);
    await chat.toggle();
    await chat.toggle();
    expect(chat.calls).toEqual([]);
    expect(chat.value('#name')).toBe(NAME);
    expect(await world.server.sessions()).toBe(0);
    await chat.press(texts.start);
    expect(await world.server.sessions()).toBe(1);
  });

  it('a closed chat with a token: one look, and no mark where nothing is new', async () => {
    const { storage } = await visitor();
    const chat = openChat(world, { storage });
    await world.settle();
    await chat.online();
    await chat.behind(true);
    await chat.behind(false);
    await world.advance(3600 * SECOND);
    expect(chat.kinds()).toEqual(['list']);
    expect(chat.marked()).toBe(false);
    expect(chat.bubble().getAttribute('aria-label')).toBe(texts.bubble);
  });

  it('something new since: the mark, until the panel is opened', async () => {
    const { storage } = await visitor();
    await answer(world, 'One more thing');
    const chat = openChat(world, { storage });
    await world.settle();
    expect(chat.kinds()).toEqual(['list']);
    expect(chat.marked()).toBe(true);
    expect(chat.bubble().getAttribute('aria-label')).toBe(texts.unread);

    await chat.toggle();
    expect(chat.marked()).toBe(false);
    expect(chat.bubble().getAttribute('aria-label')).toBe(texts.bubble);
    // The look, the session that goes on, its messages until there are no more: no form.
    expect(chat.kinds()).toEqual(['list', 'list', 'session', 'list', 'list']);
    expect(chat.shown('.form')).toBe(false);
    expect(chat.lines()).toEqual(['Hello', 'Good morning', 'One more thing']);
    expect(chat.get('.greeting').textContent).toBe('greeting');
    expect(chat.notice()).toBe('');
    expect(await world.server.sessions()).toBe(1);
    await chat.toggle();
    expect(chat.marked()).toBe(false);
  });

  it('while the look at the opening is under way it says so, without the form', async () => {
    const { storage } = await visitor();
    const chat = openChat(world, { storage });
    await world.settle();
    let go = () => {};
    chat.wire.via = async (_kind, call) => {
      await new Promise<void>((resolve) => {
        go = resolve;
      });
      return call();
    };
    await chat.toggle();
    expect(chat.notice()).toBe(texts.connecting);
    expect(chat.shown('.form')).toBe(false);
    expect(chat.shown('.talk')).toBe(false);
    chat.wire.via = (_kind, call) => call();
    go();
    await world.settle();
    expect(chat.lines()).toEqual(['Hello', 'Good morning']);
    expect(chat.notice()).toBe('');
  });

  it('opened during the look of the page load: that one counts, and one session goes on', async () => {
    const { storage } = await visitor();
    await answer(world, 'One more thing');
    const chat = openChat(world, { storage });
    const marks: boolean[] = [];
    chat.client.onMessages(() => marks.push(chat.marked()));
    await chat.toggle();
    expect(chat.kinds()).toEqual(['list', 'session', 'list', 'list']);
    expect(chat.lines()).toEqual(['Hello', 'Good morning', 'One more thing']);
    // What is new is right there: no mark, not even for a moment.
    expect(marks.length).toBeGreaterThan(2);
    expect(marks).not.toContain(true);
    expect(chat.marked()).toBe(false);
  });

  it('closed again during the look: it does not start, and the mark is right', async () => {
    const { storage } = await visitor();
    await answer(world, 'One more thing');
    const chat = openChat(world, { storage });
    await world.settle();
    chat.bubble().click();
    chat.bubble().click();
    await world.settle();
    expect(chat.kinds()).toEqual(['list', 'list']);
    expect(chat.marked()).toBe(true);
    await chat.toggle();
    expect(chat.lines()).toHaveLength(3);
  });

  it.each(['ended', 'offline'])('%s at the look: no mark, then the form', async (why) => {
    const { storage, token: tokenNow } = await visitor();
    const token = tokenNow();
    await answer(world, 'One more thing');
    if (why === 'ended') world.server.revoke(token);
    else world.server.setOffline(true);
    const chat = openChat(world, { storage });
    await world.settle();
    expect(chat.marked()).toBe(false);
    await chat.toggle();
    expect(chat.of('session')).toEqual([]);
    expect(chat.shown('.form')).toBe(true);
    expect(chat.notice()).toBe('');

    // Pressing start sends the form, with the token that may live after all.
    world.server.setOffline(false);
    chat.type('#name', NAME);
    await chat.press(texts.start);
    expect(chat.of('session')[0]?.body).toMatchObject({ name: NAME, token });
    expect(chat.shown('.talk')).toBe(true);
    expect(chat.lines()).toHaveLength(why === 'ended' ? 0 : 3);
  });

  it('a started chat asks every 3 s while it is open and every 30 s while it is closed', async () => {
    const chat = openChat(world);
    await chat.begin();
    await world.advance(9 * SECOND);
    expect(chat.gaps('list')).toEqual([3, 3, 3]);
    await chat.toggle();
    const asked = chat.of('list').length;
    await world.advance(90 * SECOND);
    expect(chat.gaps('list', asked)).toEqual([30, 30]);
    // Neither the network nor the page coming back makes a closed chat ask.
    await chat.online();
    await chat.behind(true);
    await chat.behind(false);
    expect(chat.of('list')).toHaveLength(asked + 3);
  });

  it('behind another tab an open one counts as not seen; coming back and the network ask at once', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('Hello');
    await chat.behind(true);
    const asked = chat.of('list').length;
    await chat.online();
    expect(chat.of('list')).toHaveLength(asked);
    await world.advance(30 * SECOND);
    expect(chat.of('list')).toHaveLength(asked + 1);
    await chat.behind(false);
    expect(chat.of('list')).toHaveLength(asked + 2);
    await chat.online();
    expect(chat.of('list')).toHaveLength(asked + 3);
  });

  it('opened behind another tab it does not count as seen either', async () => {
    const { storage } = await visitor();
    await answer(world, 'One more thing');
    const chat = openChat(world, { storage });
    await chat.behind(true);
    await chat.toggle();
    expect(chat.lines()).toHaveLength(3);
    chat.client.stop();
    const next = openChat(world, { storage });
    await world.settle();
    expect(next.marked()).toBe(true);
  });

  it('an answer to a closed chat gives the mark without a call of its own; the visitor’s words do not', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('Hello');
    await chat.toggle();
    await storeAll(world);
    await world.advance(30 * SECOND);
    expect(chat.lines()).toEqual(['Hello']);
    expect(chat.marked()).toBe(false);

    await answer(world, 'Good morning');
    const asked = chat.calls.length;
    await world.advance(30 * SECOND);
    // The one that was due, and the client's second one to see that there is no more.
    expect(chat.kinds().slice(asked)).toEqual(['list', 'list']);
    expect(chat.marked()).toBe(true);
    await chat.toggle();
    expect(chat.marked()).toBe(false);
    expect(chat.lines()).toEqual(['Hello', 'Good morning']);
    await chat.press(texts.close);
    expect(chat.shown('.panel')).toBe(false);
    await world.advance(60 * SECOND);
    expect(chat.marked()).toBe(false);
  });

  it('an answer to an open chat gives no mark', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('Hello');
    await answer(world, 'Good morning');
    await world.advance(3 * SECOND);
    expect(chat.lines()).toHaveLength(2);
    expect(chat.marked()).toBe(false);
  });

  it('closed and opened during the look or the start: neither is made twice', async () => {
    const { storage } = await visitor();
    const chat = openChat(world, { storage });
    await world.settle();
    for (let i = 0; i < 3; i++) chat.bubble().click();
    await world.settle();
    expect(chat.kinds()).toEqual(['list', 'list', 'session', 'list', 'list']);
    chat.client.stop();

    // The form was shown, because the look did not come through.
    const next = openChat(world, { storage });
    world.server.setOffline(true);
    await next.toggle();
    world.server.setOffline(false);
    next.type('#name', NAME);
    let go = () => {};
    next.wire.via = async (_kind, call) => {
      await new Promise<void>((resolve) => {
        go = resolve;
      });
      return call();
    };
    await next.press(texts.start);
    const calls = next.calls.length;
    await next.toggle();
    await next.toggle();
    expect(next.calls).toHaveLength(calls);
    expect(next.shown('.form')).toBe(true);
    next.wire.via = (_kind, call) => call();
    go();
    await world.settle();
    expect(next.lines()).toHaveLength(2);
  });

  it('closed while the start is under way it goes on, and as not seen', async () => {
    const chat = openChat(world);
    await chat.toggle();
    chat.type('#name', NAME);
    chat.button(texts.start).click();
    await chat.toggle();
    expect(chat.kinds()).toEqual(['session', 'list']);
    await world.advance(29 * SECOND);
    expect(chat.of('list')).toHaveLength(1);
  });
});
