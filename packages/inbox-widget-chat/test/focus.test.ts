// @vitest-environment node
// The keyboard: where the focus goes on opening, stays on a phone and returns to on closing, what
// the page hears of the chat's keys, and the errors at their fields.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  answer,
  type Chat,
  createWorld,
  NAME,
  openChat,
  SECOND,
  texts,
  type World,
} from './world.ts';

let world: World;
beforeEach(() => {
  world = createWorld();
});

const focused = (chat: Chat) => chat.root.activeElement;
const name = (chat: Chat) => chat.get('#name');
const message = (chat: Chat) => chat.get('textarea');

describe('opening moves the focus in', () => {
  it('a new visitor: the first field of the form', async () => {
    const chat = openChat(world);
    await chat.toggle();
    expect(focused(chat)).toBe(name(chat));
  });

  it('a conversation: the message field; the start takes it there', async () => {
    const chat = openChat(world);
    await chat.begin();
    expect(focused(chat)).toBe(message(chat));
    await chat.toggle();
    await chat.toggle();
    expect(focused(chat)).toBe(message(chat));
  });

  it('while an earlier visit is looked at it waits in the panel, then goes to the message field', async () => {
    const first = openChat(world);
    await first.begin();
    first.client.stop();
    const chat = openChat(world, { storage: first.storage });
    await world.settle();
    let go = () => {};
    chat.wire.via = async (_kind, call) => {
      await new Promise<void>((resolve) => {
        go = resolve;
      });
      return call();
    };
    await chat.toggle();
    expect(focused(chat)).toBe(chat.get('.panel'));
    chat.wire.via = (_kind, call) => call();
    go();
    await world.settle();
    expect(focused(chat)).toBe(message(chat));
  });

  it('after a look that failed it goes from the panel to the form', async () => {
    const first = openChat(world);
    await first.begin();
    first.client.stop();
    world.server.revoke(first.token());
    const chat = openChat(world, { storage: first.storage });
    await world.settle();
    chat.bubble().click();
    expect(focused(chat)).toBe(chat.get('.panel'));
    await world.settle();
    expect(focused(chat)).toBe(name(chat));
  });

  it('a click on the panel itself is left there when something new comes', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('Hello');
    chat.get('.panel').focus();
    await answer(world, 'Good morning');
    await world.advance(3 * SECOND);
    expect(chat.lines()).toEqual(['Hello', 'Good morning']);
    expect(focused(chat)).toBe(chat.get('.panel'));
  });

  it('a button that is switched off does not lose the focus', async () => {
    const chat = openChat(world);
    await chat.toggle();
    chat.type('#name', NAME);
    chat.wire.via = () => new Promise(() => {});
    chat.button(texts.start).focus();
    chat.button(texts.start).click();
    await world.settle();
    expect(chat.button(texts.start).disabled).toBe(true);
    expect(focused(chat)).toBe(name(chat));
  });

  it('a button that goes away with its message does not lose it either', async () => {
    const chat = openChat(world);
    await chat.begin();
    world.server.setOffline(true);
    await chat.write('Hello');
    chat.button(texts.discard).focus();
    await chat.press(texts.discard);
    expect(focused(chat)).toBe(message(chat));
  });

  it('a change does not take the focus out of the page', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('Hello');
    (focused(chat) as unknown as { blur(): void }).blur();
    await answer(world, 'Good morning');
    await world.advance(3 * SECOND);
    expect(focused(chat)).toBeNull();
  });
});

describe('closing returns it to the bubble', () => {
  it.each([
    ['Escape', (chat: Chat) => void chat.pressKey('Escape')],
    ['the close button', (chat: Chat) => chat.button(texts.close).click()],
    ['the bubble', (chat: Chat) => chat.bubble().click()],
  ])('by %s', async (_what, close) => {
    for (const phone of [false, true]) {
      const chat = openChat(createWorld(), { phone });
      chat.bubble().click();
      expect(focused(chat)).toBe(name(chat));
      close(chat);
      expect(chat.shown('.panel')).toBe(false);
      expect(focused(chat)).toBe(chat.bubble());
    }
  });

  it('Escape on the bubble closes an open panel, and does nothing to a closed one', async () => {
    const chat = openChat(world);
    await chat.toggle();
    chat.bubble().focus();
    chat.pressKey('Escape');
    expect(chat.shown('.panel')).toBe(false);
    chat.pressKey('Escape');
    expect(chat.shown('.panel')).toBe(false);
  });

  it.each([
    ['during a composition', { isComposing: true }],
    ['that ends a composition in Safari', { keyCode: 229 }],
  ])('Escape %s does not close', async (_what, init) => {
    const chat = openChat(world);
    await chat.begin();
    chat.pressKey('Escape', init);
    expect(chat.shown('.panel')).toBe(true);
    expect(focused(chat)).toBe(message(chat));
  });
});

describe('Tab', () => {
  /** The first and the last stop in the panel of a conversation. */
  const ends = (chat: Chat) => [chat.get('.close'), chat.get('.composer .main')] as const;

  it('on a phone it stays in the panel, both ways', async () => {
    const chat = openChat(world, { phone: true });
    await chat.begin();
    const [first, last] = ends(chat);
    expect(chat.get('.panel').getAttribute('aria-modal')).toBe('true');

    last.focus();
    expect(chat.pressKey('Tab')).toBe(true);
    expect(focused(chat)).toBe(first);
    expect(chat.pressKey('Tab', { shiftKey: true })).toBe(true);
    expect(focused(chat)).toBe(last);
    // From the panel itself it goes in, at the end that was asked for.
    chat.get('.panel').focus();
    chat.pressKey('Tab');
    expect(focused(chat)).toBe(first);
    chat.get('.panel').focus();
    chat.pressKey('Tab', { shiftKey: true });
    expect(focused(chat)).toBe(last);
    // Between two stops the browser goes by itself.
    message(chat).focus();
    expect(chat.pressKey('Tab')).toBe(false);
    expect(chat.pressKey('Tab', { shiftKey: true })).toBe(false);
    expect(focused(chat)).toBe(message(chat));
    // The list of messages is a stop too.
    chat.get('.scroll').focus();
    expect(chat.pressKey('Tab')).toBe(false);
    expect(focused(chat)).toBe(chat.get('.scroll'));
  });

  it('what is hidden or switched off is no stop', async () => {
    const chat = openChat(world, { phone: true });
    await chat.toggle();
    // The form: the close button and the start button are its ends.
    chat.get('.form .main').focus();
    chat.pressKey('Tab');
    expect(focused(chat)).toBe(chat.get('.close'));
    chat.pressKey('Tab', { shiftKey: true });
    expect(focused(chat)).toBe(chat.get('.form .main'));
  });

  it('on a wide page it may leave the panel, which is not modal', async () => {
    const chat = openChat(world);
    await chat.begin();
    const [first, last] = ends(chat);
    expect(chat.get('.panel').getAttribute('aria-modal')).toBeNull();
    for (const [element, shiftKey] of [
      [last, false],
      [first, true],
    ] as const) {
      element.focus();
      expect(chat.pressKey('Tab', { shiftKey })).toBe(false);
      expect(focused(chat)).toBe(element);
    }
  });
});

describe('the dialog and the bubble', () => {
  it('say what they are', async () => {
    const chat = openChat(world, { title: 'Acme' });
    const panel = chat.get('.panel');
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(chat.root.getElementById(panel.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(
      'Acme',
    );
    expect(chat.bubble().getAttribute('aria-controls')).toBe(panel.id);
    expect(chat.bubble().getAttribute('aria-label')).toBe('Open the chat');
    expect(chat.bubble().getAttribute('aria-expanded')).toBe('false');
    await chat.toggle();
    expect(chat.bubble().getAttribute('aria-expanded')).toBe('true');
    expect(texts.unread).toBe('Open the chat, new messages');
  });

  it('every text has its own direction, a message too', async () => {
    const chat = openChat(world);
    await chat.begin();
    await chat.write('שלום');
    await answer(world, 'Good morning');
    await world.advance(3 * SECOND);
    const own = [...chat.all('.message .text'), ...chat.all('.greeting'), chat.get('.words')];
    expect(own.length).toBeGreaterThan(3);
    for (const element of [...own, chat.get('textarea'), chat.get('.title')]) {
      expect(element.getAttribute('dir')).toBe('auto');
    }
    // The containers follow the page.
    expect(chat.get('.chat').getAttribute('dir')).toBeNull();
    expect(chat.get('.panel').getAttribute('dir')).toBeNull();
  });
});

describe('the page’s own keys', () => {
  it('a key pressed in the chat does not reach the page; the page’s keys go on', async () => {
    const chat = openChat(world);
    await chat.begin();
    const heard: string[] = [];
    for (const type of ['keydown', 'keypress', 'keyup']) {
      chat.document.addEventListener(type, () => heard.push(type));
      chat.window.addEventListener(type, () => heard.push(type));
    }
    for (const type of ['keydown', 'keypress', 'keyup']) {
      for (const element of [message(chat), chat.bubble()]) {
        element.dispatchEvent(
          new chat.window.KeyboardEvent(type, { key: 's', bubbles: true, composed: true }),
        );
      }
    }
    chat.pressKey('Escape');
    expect(heard).toEqual([]);

    const field = chat.document.getElementById('main') as unknown as typeof chat.document.body;
    const event = new chat.window.KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    field.dispatchEvent(event);
    expect(heard).toEqual(['keydown', 'keydown']);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('an error stands at its field', () => {
  /** What the field says of itself. */
  const said = (chat: Chat, selector: string) => {
    const field = chat.get(selector);
    const id = field.getAttribute('aria-describedby');
    return [
      field.getAttribute('aria-invalid'),
      id ? chat.root.getElementById(id)?.textContent : null,
    ];
  };

  it.each([
    ['#name', '', texts.errors.name],
    ['#email', 'nia', texts.errors.email],
    ['#phone', 'call me', texts.errors.phone],
  ])(
    '%s: named by it, marked, focused, and gone once it is typed in',
    async (selector, value, error) => {
      const chat = openChat(world);
      await chat.toggle();
      expect(said(chat, selector)).toEqual([null, null]);
      chat.type('#name', NAME);
      chat.type(selector, value);
      chat.button(texts.start).focus();
      await chat.press(texts.start);
      expect(said(chat, selector)).toEqual(['true', error]);
      expect(focused(chat)).toBe(chat.get(selector));
      expect(chat.all('[aria-invalid]')).toHaveLength(1);
      chat.type(selector, 'x');
      expect(said(chat, selector)).toEqual([null, null]);
    },
  );

  it('the message field, for a text that cannot be sent', async () => {
    const chat = openChat(world);
    await chat.begin();
    chat.type('textarea', 'a'.repeat(2001));
    chat.button(texts.send).focus();
    await chat.press(texts.send);
    expect(said(chat, 'textarea')).toEqual(['true', texts.errors.text]);
    expect(focused(chat)).toBe(message(chat));
    chat.type('textarea', 'a');
    expect(said(chat, 'textarea')).toEqual([null, null]);
  });

  it('a visitor who has gone back to the page keeps the focus there', async () => {
    const chat = openChat(world);
    await chat.toggle();
    chat.button(texts.start).click();
    (focused(chat) as unknown as { blur(): void }).blur();
    await world.settle();
    expect(said(chat, '#name')).toEqual(['true', texts.errors.name]);
    expect(focused(chat)).toBeNull();
  });
});

describe('older messages', () => {
  async function reading() {
    const chat = openChat(world);
    await chat.begin();
    const scroller = chat.get('.scroll');
    Object.defineProperties(scroller, {
      scrollHeight: { get: () => 1000 },
      clientHeight: { get: () => 400 },
    });
    const scrollTo = (top: number) => {
      scroller.scrollTop = top;
      scroller.dispatchEvent(new chat.window.Event('scroll'));
    };
    const newer = () =>
      chat.all('button').filter((b) => b.textContent === texts.newer && !b.hidden).length;
    return { chat, scroller, scrollTo, newer };
  }
  const reply = async (text: string) => {
    await answer(world, text);
    await world.advance(3 * SECOND);
  };

  it('keep their place when something new comes, with a way down', async () => {
    const { chat, scroller, scrollTo, newer } = await reading();
    await chat.write('Hello');
    scrollTo(100);
    expect(newer()).toBe(0);
    await reply('Good morning');
    expect(scroller.scrollTop).toBe(100);
    expect(newer()).toBe(1);
    await chat.press(texts.newer);
    expect(scroller.scrollTop).toBe(1000);
    expect(newer()).toBe(0);
    expect(focused(chat)).toBe(message(chat));
  });

  it('no way down at the end, for one’s own words, or once scrolled down', async () => {
    const { chat, scrollTo, newer } = await reading();
    await chat.write('Hello');
    await reply('one');
    expect(newer()).toBe(0);
    scrollTo(100);
    await chat.write('mine');
    expect(newer()).toBe(0);
    scrollTo(100);
    await reply('two');
    expect(newer()).toBe(1);
    scrollTo(590);
    expect(newer()).toBe(0);
  });

  it('no way down for one’s own message that arrives while older ones are read', async () => {
    const { chat, scroller, scrollTo, newer } = await reading();
    let go = () => {};
    chat.wire.via = async (kind, call) => {
      if (kind === 'post') {
        await new Promise<void>((resolve) => {
          go = resolve;
        });
      }
      return call();
    };
    await chat.write('mine');
    expect(chat.lines()).toEqual([`mine (${texts.sending})`]);
    scrollTo(100);
    go();
    await world.settle();
    expect(chat.lines()).toEqual(['mine']);
    expect(newer()).toBe(0);
    expect(scroller.scrollTop).toBe(100);
  });

  it('can be reached and read by keyboard', async () => {
    const { chat, scroller } = await reading();
    expect(scroller.getAttribute('tabindex')).toBe('0');
    expect(scroller.getAttribute('aria-label')).toBe(texts.messages);
    expect(chat.get('.scroll').getAttribute('role')).toBe('group');
  });
});
