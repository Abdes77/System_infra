// @vitest-environment node
// Attacks on the chat by somebody who did not build it (TUI18S23): the built script on a page that
// changes under it or has replaced the browser's built-ins, and the chat with hostile answers, with
// files, by keyboard while everything fails, and through an hour. The client's own attacks are in
// packages/inbox-widget-client/test, those across workspaces in
// packages/server/test/isolation/chat-script.test.ts.
import { createFakeWidgetServer, type FakeWidgetServer } from '@erp/inbox-widget-client/testing';
import type { HTMLElement } from 'happy-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HTML, KEY, openPage, type Page, script, sheetOf } from './page.ts';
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

const MINUTE = 60 * SECOND;
const NOT_STARTED = texts.notStarted;

// ---------- the built script on a page ----------

let page: Page | undefined;
afterEach(async () => {
  await page?.close();
  page = undefined;
});

/** The page of a site the fake server knows. */
const visit = (server: FakeWidgetServer, html?: string) =>
  openPage(html, (request) => {
    const headers = new Headers(request.headers);
    headers.set('origin', server.site);
    return server.handle(new Request(request, { headers }));
  });

const at = (it: Page, selector: string) =>
  it.chat().querySelector(selector) as unknown as HTMLElement & { value: string };
const settled = (it: Page) => it.window.happyDOM.waitUntilComplete();

/** Every timer of the page runs only when a case says so. */
function holdTimers(it: Page) {
  let next = 1;
  const timers = new Map<number, { ms: number; run: () => void }>();
  Object.defineProperty(it.window, 'setTimeout', {
    configurable: true,
    value: (run: () => void, ms: number) => {
      timers.set(next, { ms, run });
      return next++;
    },
  });
  Object.defineProperty(it.window, 'clearTimeout', {
    configurable: true,
    value: (id: number) => void timers.delete(id),
  });
  return {
    timers,
    /** Runs what is due within `ms`. */
    async pass(ms: number) {
      for (const [id, timer] of [...timers]) {
        if (timer.ms <= ms && timers.delete(id)) timer.run();
      }
      await settled(it);
    },
  };
}

async function begin(it: Page) {
  at(it, '.bubble').click();
  at(it, '#name').value = NAME;
  at(it, '.form .main').click();
  await settled(it);
}

/** What a page does that draws itself anew without being loaded again. */
function swapBody(it: Page) {
  const body = it.document.createElement('body');
  body.innerHTML = '<main id="main"><p>Another page</p></main>';
  it.document.documentElement.replaceChild(body, it.document.body);
}

describe('a page that changes under the chat', () => {
  it('its body swapped and the script loaded again, five times: one chat, one client’s calls, and the mark for what nobody saw', async () => {
    const server = createFakeWidgetServer();
    page = await visit(server);
    const { pass } = holdTimers(page);
    await page.load({ 'data-key': server.key });
    await begin(page);
    at(page, 'textarea').value = 'Hello';
    at(page, '.composer .main').click();
    await settled(page);
    const [{ id } = { id: '' }] = server.messages();
    await server.store(id);
    await pass(3 * SECOND);
    for (let i = 0; i < 5; i++) {
      swapBody(page);
      await page.load({ 'data-key': server.key });
      expect(page.hosts()).toHaveLength(1);
      // The panel is open when the next page is drawn.
      if (i < 4) at(page, '.bubble').click();
      await settled(page);
    }
    expect(page.warnings).toEqual([]);

    // The last chat is closed and was only looked at: none of the chats before it asks any more.
    const lists = () => page?.calls.filter((call) => call.startsWith('GET')).length ?? 0;
    const before = lists();
    for (let i = 0; i < 20; i++) await pass(30 * SECOND);
    expect(lists() - before).toBe(0);
    // Nor does one of them say that it showed what nobody saw.
    await server.reply(id, 'Good morning', 'member', 'sent');
    for (let i = 0; i < 3; i++) await pass(30 * SECOND);
    swapBody(page);
    await page.load({ 'data-key': server.key });
    expect(at(page, '.mark').hidden).toBe(false);
    expect(page.errors).toEqual([]);
  });

  it('a copy of the page with the chat’s empty element in it, as a page cache keeps it: the chat is drawn', async () => {
    page = await openPage(HTML.replace('</main>', '</main><vanyre-chat dir="ltr"></vanyre-chat>'));
    await page.load();
    expect(page.warnings).toEqual([]);
    expect(page.chat().querySelector('.bubble')).toBeTruthy();
    // And a second copy of the script still finds the first.
    await page.load();
    expect(page.hosts()).toHaveLength(1);
    expect(page.warnings).toEqual([NOT_STARTED]);
  });

  it('in a frame of another site the chat runs without a look at the windows around it', async () => {
    const server = createFakeWidgetServer();
    page = await visit(server);
    holdTimers(page);
    for (const name of ['top', 'parent', 'opener', 'frameElement']) {
      Object.defineProperty(page.window, name, {
        configurable: true,
        get() {
          throw new Error(`window.${name} was asked`);
        },
      });
    }
    await page.load({ 'data-key': server.key });
    await begin(page);
    expect(page.hosts()).toHaveLength(1);
    expect(at(page, 'textarea').getAttribute('aria-disabled')).not.toBe('true');
    at(page, 'textarea').value = 'Hello from a frame';
    at(page, '.composer .main').click();
    await settled(page);
    expect(server.messages()).toHaveLength(1);
    expect([...page.warnings, ...page.errors]).toEqual([]);
  });

  it('in the middle of the page, written by document.write: one chat', async () => {
    const code = (await script()).replaceAll('</script', '<\\/script');
    page = await openPage();
    // The tag is there and the page still being read, as at `document.write`.
    const read = page.stillReading();
    const tag = page.document.createElement('script');
    Object.defineProperty(tag, 'src', { value: 'https://acme.app.example/widget/v1/chat.js' });
    tag.setAttribute('data-key', KEY);
    page.document.body.prepend(tag);
    Object.defineProperty(page.document, 'currentScript', { configurable: true, value: tag });
    page.run(code);
    Object.defineProperty(page.document, 'currentScript', { configurable: true, value: null });
    expect(page.hosts()).toEqual([]);
    read();
    expect(page.hosts()).toHaveLength(1);
    expect(page.document.body.lastElementChild).toBe(page.hosts()[0]);
    expect(page.warnings).toEqual([]);
  });

  it('a page whose own style hides or paints everything reaches the element, and nothing in it', async () => {
    page = await openPage(
      HTML.replace(
        'p { color: red }',
        '* { display: none !important; color: red !important } .bubble, .panel { opacity: 0 }',
      ),
    );
    await page.load();
    // The sheet of the page is not one of the chat's; that `:host` wins over it is in start.test.ts.
    expect(page.chat().adoptedStyleSheets).toHaveLength(1);
    expect(sheetOf(page.chat())).not.toContain('opacity: 0');
    expect(page.chat().querySelectorAll('style, link, [style]')).toHaveLength(0);
  });
});

describe('a page that has replaced the browser’s built-ins before the script loads', () => {
  /** Each name with what makes it throw, and what makes it lie. */
  const BUILT_INS: [string, string][] = [
    ['Array.prototype.map', '() => null'],
    ['Array.prototype.filter', '() => ({})'],
    ['Array.prototype.push', '() => 0'],
    ['JSON.parse', '() => 1'],
    ['JSON.stringify', '() => undefined'],
    ['fetch', '() => ({})'],
    ['Promise', 'function () { return { then() {} } }'],
    ['Promise.prototype.then', '() => undefined'],
    ['Object.assign', '() => ({})'],
    ['Element.prototype.attachShadow', '() => null'],
    ['Document.prototype.createElement', '() => ({})'],
    ['CSSStyleSheet', 'function () { return {} }'],
    ['MutationObserver', 'function () { return {} }'],
    ['EventTarget.prototype.addEventListener', '() => undefined'],
    ['matchMedia', '() => undefined'],
    ['URL', 'function () { return {} }'],
  ];
  const cases = BUILT_INS.flatMap(([name, lie]) => [
    [name, 'throws', '() => { throw new Error("the page") }'],
    [name, 'lies', lie],
  ]);

  it.each(cases)(
    '%s %s: at most the one line, no error, and the page goes on',
    async (name, _how, as) => {
      const server = createFakeWidgetServer();
      page = await visit(server);
      const uncaught: unknown[] = [];
      const note = (error: unknown) => void uncaught.push(error);
      const { window } = page;
      const main = page.document.getElementById('main') as HTMLElement;
      let clicks = 0;
      main.onclick = () => void clicks++;
      // happy-dom shares the classes of the DOM between its windows: what is replaced is put back.
      const parts = name.split('.');
      const member = parts.pop() as string;
      const holder = page.run<Record<string, unknown>>(parts.join('.') || 'globalThis');
      const own = Object.getOwnPropertyDescriptor(holder, member);
      const tag = page.document.createElement('script');
      Object.defineProperty(tag, 'src', { value: 'https://acme.app.example/widget/v1/chat.js' });
      tag.setAttribute('data-key', server.key);
      page.document.head.appendChild(tag);
      const code = await script();
      process.on('unhandledRejection', note);
      try {
        Object.defineProperty(holder, member, {
          configurable: true,
          writable: true,
          value: page.run(
            `(${as.startsWith('()') ? `function (...given) { return (${as})(...given) }` : as})`,
          ),
        });
        Object.defineProperty(page.document, 'currentScript', { configurable: true, value: tag });
        page.run(code);
        const [host] = page.hosts();
        const find = (selector: string) =>
          host?.shadowRoot?.querySelector(selector) as unknown as
            | (HTMLElement & { value: string })
            | null;
        // What a visitor would do with whatever stands there.
        const [bubble, field, button] = ['.bubble', '#name', '.form .main'].map(find);
        bubble?.click();
        if (field) field.value = NAME;
        button?.click();
        for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 2));
        bubble?.click();
      } finally {
        if (own) Object.defineProperty(holder, member, own);
        else delete holder[member];
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
      process.off('unhandledRejection', note);
      main.click();
      expect(clicks).toBe(1);
      expect(window.closed).toBe(false);
      expect([page.errors, uncaught.map(String)]).toEqual([[], []]);
      expect(page.warnings.filter((line) => line !== NOT_STARTED)).toEqual([]);
      expect(page.warnings.length).toBeLessThan(2);
    },
  );

  it('a fetch that never answers: the chat gives up after its own time and can be asked again', async () => {
    page = await openPage();
    page.run('fetch = () => new Promise(() => {})');
    const { pass } = holdTimers(page);
    await page.load();
    await begin(page);
    expect(at(page, '.words').textContent).toBe(texts.connecting);
    await pass(15 * SECOND);
    expect(at(page, '.words').textContent).toBe(texts.down);
    expect((at(page, '.form .main') as unknown as { disabled: boolean }).disabled).toBe(false);
    expect(page.errors).toEqual([]);
  });
});

// ---------- the chat with a world of its own ----------

async function talking(world: World, options?: Parameters<typeof openChat>[1]): Promise<Chat> {
  const chat = openChat(world, options);
  await chat.begin();
  return chat;
}

async function pick(world: World, chat: Chat, name: string, content = 'the bytes') {
  const input = chat.get('input[type="file"]');
  const files = [new chat.window.File([content], name)];
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  input.dispatchEvent(new chat.window.Event('change'));
  await world.settle();
}

/** The next page view of a visitor whose session has ended: the form asks for the name again. */
async function comeBack(world: World): Promise<Chat> {
  const first = await talking(world);
  await first.write('Hello');
  await answer(world, 'Good morning');
  await world.advance(3 * SECOND);
  first.client.stop();
  const chat = openChat(world, { storage: first.storage });
  await chat.toggle();
  return chat;
}

describe('a chat that is taken out of the page', () => {
  it('ends: no call, no timer, no listener left, and the page of a phone moves again', async () => {
    const world = createWorld();
    const chat = await talking(world, { phone: true });
    await chat.write('Hello');
    expect(chat.document.adoptedStyleSheets).toHaveLength(1);
    chat.document.querySelector('vanyre-chat')?.remove();
    await world.settle();
    expect(chat.document.adoptedStyleSheets).toHaveLength(0);
    expect(world.timers.size).toBe(0);
    const calls = chat.calls.length;
    await chat.online();
    await chat.behind(true);
    await chat.behind(false);
    chat.narrow(false);
    chat.narrow(true);
    await world.advance(10 * MINUTE);
    expect(chat.calls).toHaveLength(calls);
    expect(chat.document.adoptedStyleSheets).toHaveLength(0);
  });

  it.each<[string, (document: Chat['document']) => void]>([
    [
      'the whole page written anew, as by document.open',
      (document) => {
        document.documentElement.remove();
        document.appendChild(document.createElement('html'));
      },
    ],
    ['head and body removed', (document) => document.documentElement.replaceChildren()],
  ])('%s: it ends', async (_what, change) => {
    const world = createWorld();
    const chat = await talking(world);
    change(chat.document);
    await world.settle();
    const calls = chat.calls.length;
    await world.advance(10 * MINUTE);
    expect([chat.calls.length - calls, world.timers.size]).toEqual([0, 0]);
  });

  it('carried into a new body it goes on, and taken out of that one it ends', async () => {
    const world = createWorld();
    const chat = await talking(world);
    const { document } = chat;
    const body = document.createElement('body');
    body.append(document.querySelector('vanyre-chat') as HTMLElement);
    document.documentElement.replaceChild(body, document.body);
    await chat.write('Hello');
    expect(chat.lines()).toEqual(['Hello']);
    body.replaceChildren();
    await world.settle();
    const calls = chat.calls.length;
    await world.advance(10 * MINUTE);
    expect([chat.calls.length - calls, world.timers.size]).toEqual([0, 0]);
  });

  it('during a countdown: that ends too', async () => {
    const world = createWorld();
    const chat = await talking(world);
    chat.wire.via = async () => ({
      status: 429,
      headers: { get: () => '600' },
      json: async () => null,
    });
    await chat.write('Hello');
    expect(chat.notice()).toContain('10:00');
    chat.document.body.replaceChildren();
    await world.settle();
    expect(world.timers.size).toBe(0);
  });

  it('moved within the page it goes on', async () => {
    const world = createWorld();
    const chat = await talking(world);
    const { document } = chat;
    const main = document.getElementById('main') as HTMLElement;
    main.append(document.querySelector('vanyre-chat') as HTMLElement);
    await chat.write('Hello');
    await answer(world, 'Good morning');
    await world.advance(3 * SECOND);
    expect(chat.lines()).toEqual(['Hello', 'Good morning']);
  });
});

describe('hostile answers', () => {
  it('a greeting of 1 MB with markup stays one text', async () => {
    const world = createWorld();
    const chat = openChat(world);
    const greeting = '<img src=x onerror=alert(1)>'.repeat(40_000);
    chat.wire.via = async (kind, go) => {
      const given = await go();
      if (kind !== 'session') return given;
      const body = (await given.json()) as object;
      return { status: 200, headers: given.headers, json: async () => ({ ...body, greeting }) };
    };
    await chat.begin();
    expect(chat.get('.greeting').textContent).toBe(greeting);
    expect(chat.get('.greeting').children).toHaveLength(0);
    await chat.write('Hello');
    expect(chat.lines()).toEqual(['Hello']);
  });

  it('10,000 messages, markup in each: all drawn as text, and a look without news touches nothing', async () => {
    const world = createWorld();
    const chat = await talking(world);
    const items = Array.from({ length: 10_000 }, (_, i) => ({
      id: `m${i}`,
      author: i % 2 ? 'member' : 'customer',
      body: `<b onclick=x>${i}</b>`,
      at: new Date(1_700_000_000_000 + i * 1000).toISOString(),
    }));
    chat.wire.via = async (kind, go) =>
      kind === 'list'
        ? { status: 200, headers: { get: () => null }, json: async () => ({ items, cursor: 'c' }) }
        : go();
    await world.advance(3 * SECOND);
    const list = chat.get('.list');
    expect(list.children).toHaveLength(10_000);
    expect(list.querySelectorAll('b')).toHaveLength(0);
    // The log keeps the last ones only.
    expect(chat.log().length).toBeLessThanOrEqual(50);
    const touched: unknown[] = [];
    new chat.window.MutationObserver((records) => touched.push(...records)).observe(list, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    await world.advance(MINUTE);
    expect(touched).toEqual([]);
  }, 60_000);
});

describe('files', () => {
  it('a name with a path, control and override characters is nowhere drawn or spoken with them', async () => {
    const world = createWorld();
    const chat = await talking(world);
    const spoken: string[] = [];
    new chat.window.MutationObserver(() => spoken.push(...chat.log().map(String))).observe(
      chat.get('[role="log"]'),
      { childList: true },
    );
    const name = '../..\\etc/\u202Egnp\n\u0007\u2066.txt';
    chat.wire.put = () => Promise.reject(new TypeError('Failed to fetch'));
    await pick(world, chat, name);
    await chat.press(texts.send);
    await world.settle();
    expect(chat.rows()[0]?.state).toBe(texts.fileFailed);
    chat.wire.put = (go) => go();
    await chat.press(texts.again);
    await world.settle();
    expect(chat.log().join()).toContain(texts.sent);
    for (const line of [...spoken, chat.root.textContent ?? '']) {
      expect(line).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
      expect(line).not.toContain('\u0007');
    }
    expect(spoken.length).toBeGreaterThan(3);
    for (const line of spoken) expect(line).not.toContain('\n');
  });

  it('that was not sent is not told while the form for the name hides the list, and is told after it', async () => {
    const world = createWorld();
    const chat = await comeBack(world);
    chat.wire.put = () => Promise.reject(new TypeError('Failed to fetch'));
    await pick(world, chat, 'note.txt');
    await chat.press(texts.send);
    await chat.write('and a text');
    const lost = `note.txt: ${texts.fileFailed}`;
    expect(chat.log().at(-1)).toContain('note.txt');
    world.server.revoke(chat.token());
    await chat.write('Are you there?');
    for (let i = 0; i < 6; i++) await world.advance(8 * SECOND);
    expect(chat.shown('.form')).toBe(true);
    await chat.toggle();
    await chat.toggle();
    expect(chat.shown('.form')).toBe(true);
    expect(chat.log()).toEqual([]);
    expect(chat.said()).toBe(texts.nameAgain);
    chat.type('#name', NAME);
    await chat.press(texts.start);
    expect(chat.shown('.talk')).toBe(true);
    expect(chat.log()).toEqual([lost]);
  });

  it('a PUT that says 200 and stored nothing: the message is refused, and it is not said to be sent', async () => {
    const world = createWorld();
    const chat = await talking(world);
    chat.wire.put = async () => ({ status: 200 });
    await pick(world, chat, 'note.txt');
    await chat.press(texts.send);
    await world.settle();
    expect(world.server.uploads()).toMatchObject([{ stored: false }]);
    expect(world.server.messages()).toEqual([]);
    expect(chat.rows()[0]?.state).not.toBe('');
    expect(chat.log().join()).not.toContain(`: ${texts.sent}`);
  });

  it('one that was cancelled and arrives all the same is in no message', async () => {
    const world = createWorld();
    const chat = await talking(world);
    let arrive = () => {};
    chat.wire.put = async (go) => {
      await new Promise<void>((resolve) => {
        arrive = resolve;
      });
      return go();
    };
    await pick(world, chat, 'note.txt');
    await chat.press(texts.send);
    await chat.press(texts.cancel);
    arrive();
    await world.settle();
    await world.advance(MINUTE);
    expect(chat.rows()).toEqual([]);
    expect(world.server.messages()).toEqual([]);
    expect(world.server.uploads()).toMatchObject([{ state: 'waiting' }]);
  });
});

describe('by keyboard, while everything fails', () => {
  it('the focus is never lost, Escape closes, and what was written is still there', async () => {
    const world = createWorld();
    const chat = await talking(world);
    const focus = () => chat.root.activeElement as unknown as HTMLElement;
    const stands = () => {
      expect(focus()).toBeTruthy();
      expect(focus().isConnected && !focus().closest('[hidden]')).toBe(true);
    };
    chat.get('textarea').focus();
    world.server.setOffline(true);
    await chat.write('lost');
    stands();
    expect(chat.lines()).toEqual([`lost (${texts.failed})`]);
    chat.button(texts.again).focus();
    await chat.press(texts.again);
    stands();
    chat.type('textarea', 'half a sentence');
    for (let i = 0; i < 20; i++) {
      await world.advance(15 * SECOND);
      stands();
    }
    expect(chat.notice()).toBe(texts.reconnecting);
    world.server.setOffline(false);
    world.server.answerWith(503);
    await world.advance(5 * MINUTE);
    stands();
    chat.pressKey('Escape');
    await world.settle();
    expect(chat.shown('.panel')).toBe(false);
    expect(focus()).toBe(chat.bubble());
    world.server.answerWith(null);
    chat.bubble().click();
    await world.advance(6 * MINUTE);
    stands();
    expect(chat.value('textarea')).toBe('half a sentence');
    await chat.press(texts.again);
    expect(chat.lines()).toEqual(['lost']);
  });
});

describe('an hour of asking', () => {
  /** Listeners on what is not the chat's own, nodes of the chat, and timers. */
  function measure(world: World, chat: Chat) {
    return { nodes: chat.all('*').length, timers: world.timers.size };
  }

  it('without news nothing grows; with a reply a minute the log for a screen reader stays short', async () => {
    const world = createWorld();
    const chat = await talking(world);
    await chat.write('Hello');
    await storeAll(world);
    const added = vi.spyOn(chat.window.EventTarget.prototype, 'addEventListener');
    await world.advance(5 * MINUTE);
    const early = measure(world, chat);
    added.mockClear();
    await world.advance(55 * MINUTE);
    expect(measure(world, chat)).toEqual(early);
    // Of the chat: the client's own calls add one to their signal and take it off again.
    expect(added).not.toHaveBeenCalled();
    added.mockRestore();
    for (let i = 0; i < 70; i++) {
      await answer(world, `reply ${i}`);
      await world.advance(MINUTE);
    }
    expect(chat.rows()).toHaveLength(71);
    expect(chat.log().length).toBeLessThanOrEqual(50);
    // The newest are those that stay.
    expect(chat.log().at(-1)).toBe('Team: reply 69');
  }, 60_000);
});
