// @vitest-environment node
// The built script on a page of a customer's website: what its tag says, when it draws, and that
// the page is left as it was.
import { createFakeWidgetServer, type FakeWidgetServer } from '@erp/inbox-widget-client/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import texts from '../locales/en.json' with { type: 'json' };
import { APP, KEY, openPage, type Page, SRC, script, sheetOf } from './page.ts';

const NOT_STARTED = 'Chat not started. Check data-key and tags.';

let page: Page;
beforeEach(async () => {
  page = await openPage();
});
afterEach(() => page.close());

const titleOf = () => page.chat().querySelector('.title')?.textContent;
/** The main colour that counts: the last one the sheet sets. */
const colorOf = () =>
  /.*--primary:\s*([^;]+);/s.exec(
    sheetOf(page.chat()).split('@media (prefers-color-scheme')[0] ?? '',
  )?.[1];
const DEFAULT_COLOR = '#1C3D63';

/** Nothing is drawn, and the page is told once, in one text without the key. */
function expectRefused(key = KEY): void {
  expect(page.hosts()).toEqual([]);
  expect(page.warnings).toEqual([NOT_STARTED]);
  if (key) expect(page.warnings[0]).not.toContain(key);
  expect(page.errors).toEqual([]);
}

describe('data-key', () => {
  it('right: the chat stands on the page, and nothing is warned of', async () => {
    await page.load();
    expect(page.hosts()).toHaveLength(1);
    expect(page.warnings).toEqual([]);
    expect(page.errors).toEqual([]);
  });

  it.each([
    ['too short', KEY.slice(0, -1)],
    ['too long', `${KEY}a`],
    ['with another beginning', `wsk_${KEY.slice(4)}`],
    ['with a sign no key has', `${KEY.slice(0, -1)}-`],
    ['with a line break after it', `${KEY}\n`],
    ['empty', ''],
  ])('%s: nothing is drawn', async (_what, key) => {
    await page.load({ 'data-key': key });
    expectRefused(key);
  });

  it('missing: nothing is drawn', async () => {
    await page.load({});
    expectRefused();
  });
});

describe('data-title', () => {
  it.each([
    ['a title', 'Acme help', 'Acme help'],
    ['a title with spaces around it', '  Acme help\n', 'Acme help'],
    ['60 characters', 'a'.repeat(60), 'a'.repeat(60)],
    ['61 characters', 'a'.repeat(61), 'Chat'],
    ['60 characters and spaces around them', ` ${'a'.repeat(60)} `, 'a'.repeat(60)],
    ['nothing', '', 'Chat'],
    ['only spaces', '   ', 'Chat'],
  ])('%s', async (_what, given, shown) => {
    await page.load({ 'data-key': KEY, 'data-title': given });
    expect(titleOf()).toBe(shown);
    expect(page.warnings).toEqual([]);
  });

  it('missing: the catalog’s own', async () => {
    await page.load();
    expect(titleOf()).toBe('Chat');
  });

  it.each([
    '<img src=x onerror="alert(1)">',
    '</h2><script>window.hit = 1</script>',
    '<a href="https://evil.example">x</a>',
    '&lt;b&gt; {{x}} "\'`',
    '\u202Egnp.exe',
  ])('hostile: %s stays text', async (title) => {
    const elements = (of: Page) => [...of.chat().querySelectorAll('*')].map((e) => e.tagName);
    const plain = await openPage();
    await plain.load({ 'data-key': KEY, 'data-title': 'Acme' });
    await page.load({ 'data-key': KEY, 'data-title': title });
    expect(titleOf()).toBe(title);
    expect(page.chat().querySelector('.title')?.childNodes).toHaveLength(1);
    expect(elements(page)).toEqual(elements(plain));
    expect(elements(page).length).toBeGreaterThan(6);
    await plain.close();
    expect(page.run('typeof hit')).toBe('undefined');
    expect(page.calls).toEqual([]);
  });
});

describe('data-color', () => {
  it.each(['#0a7F5c', '#000000'])('%s takes the place of the design’s', async (color) => {
    await page.load({ 'data-key': KEY, 'data-color': color });
    expect(colorOf()).toBe(color);
  });

  it.each([
    'red',
    '#abc',
    '#12345678',
    '0a7f5c',
    '#0a7f5g',
    '#0a7f5c;}*{display:none',
    '#0a7f5c\n',
    '',
  ])('%j: the design’s own', async (color) => {
    await page.load({ 'data-key': KEY, 'data-color': color });
    expect(colorOf()).toBe(DEFAULT_COLOR);
    expect(sheetOf(page.chat())).not.toContain('*');
    expect(page.warnings).toEqual([]);
  });

  it('missing: the design’s own', async () => {
    await page.load();
    expect(colorOf()).toBe(DEFAULT_COLOR);
  });
});

describe('the address of the API', () => {
  it('is the origin of the script, whatever the attributes say', async () => {
    // No call is made yet, so what the client was given is read where it reads its storage key.
    const asked: string[] = [];
    const { URL: Address } = page.window;
    Object.defineProperty(page.window, 'URL', {
      value: class extends Address {
        constructor(url: string) {
          super(url);
          asked.push(url);
        }
      },
    });
    await page.load(
      {
        'data-key': KEY,
        'data-base-url': 'https://evil.example',
        'data-src': 'https://evil.example',
      },
      `${SRC}?v=2#x`,
    );
    expect(page.hosts()).toHaveLength(1);
    // The first is ours, the second the client's own reading of what we gave it.
    expect(asked).toEqual([`${SRC}?v=2#x`, APP]);
  });

  it('that no API can have: nothing is drawn', async () => {
    await page.load(undefined, 'http://acme.app.example/widget/v1/chat.js');
    expectRefused();
  });

  it('a script without one: nothing is drawn', async () => {
    const tag = page.document.createElement('script');
    tag.setAttribute('data-key', KEY);
    tag.textContent = await script();
    page.document.head.appendChild(tag);
    expectRefused();
  });

  it('a page that puts an element of its own in the place of the tag: nothing is drawn', async () => {
    const other = page.document.createElement('img');
    other.setAttribute('data-key', KEY);
    other.setAttribute('src', 'https://evil.example/x');
    Object.defineProperty(page.document, 'currentScript', { value: other });
    await page.load();
    expectRefused();
  });
});

describe('when it draws', () => {
  it('a second copy, with the same key or another: one chat, one warning', async () => {
    await page.load();
    const first = page.chat();
    await page.load();
    await page.load({ 'data-key': `wpk_${'z'.repeat(24)}`, 'data-title': 'Other' });
    expect(page.loads()).toBe(3);
    expect(page.chat()).toBe(first);
    expect(titleOf()).toBe('Chat');
    expect(page.warnings).toEqual([NOT_STARTED, NOT_STARTED]);
  });

  it('before there is a body: it waits for it', async () => {
    const { document } = page;
    const body = document.body;
    const read = page.stillReading();
    body.remove();
    await page.load();
    expect(page.hosts()).toEqual([]);
    expect(page.warnings).toEqual([]);
    document.documentElement.appendChild(body);
    read();
    expect(document.body.lastElementChild).toBe(page.hosts()[0]);
    expect(page.hosts()).toHaveLength(1);
    expect(page.warnings).toEqual([]);
    expect(page.errors).toEqual([]);
  });

  it('while the body is still being read: it stands at its end', async () => {
    const { document } = page;
    const read = page.stillReading();
    await page.load();
    expect(page.hosts()).toEqual([]);
    const last = document.createElement('footer');
    document.body.appendChild(last);
    read();
    expect(last.nextElementSibling).toBe(page.hosts()[0]);
    expect(document.body.lastElementChild).toBe(page.hosts()[0]);
    // Once: the event of another piece of code does not draw again, nor warn.
    document.dispatchEvent(new page.window.Event('DOMContentLoaded'));
    expect(page.hosts()).toHaveLength(1);
    expect(page.warnings).toEqual([]);
  });

  it('two copies that both wait: one chat, one warning', async () => {
    const read = page.stillReading();
    await page.load();
    await page.load();
    expect(page.warnings).toEqual([]);
    read();
    expect(page.hosts()).toHaveLength(1);
    expect(page.warnings).toEqual([NOT_STARTED]);
  });

  it.each([true, false])(
    'in a browser without constructed style sheets (body there: %s): nothing is drawn',
    async (there) => {
      page.run('delete globalThis.CSSStyleSheet');
      Object.defineProperty(page.window, 'CSSStyleSheet', { value: undefined });
      const read = there ? () => {} : page.stillReading();
      await page.load();
      read();
      expectRefused();
    },
  );
});

describe('the styles', () => {
  it('of its element cannot be changed by the page, whose rule wins over any that is not important', async () => {
    await page.load();
    const host = /:host \{([^}]*)\}/.exec(sheetOf(page.chat()))?.[1] ?? '';
    const lines = host.split(';').flatMap((line) => line.trim() || []);
    // First everything the page set or handed down is taken back, then ours is said.
    expect(lines[0]).toBe('all: initial !important');
    expect(lines.length).toBeGreaterThan(4);
    expect(lines.filter((line) => !line.endsWith(' !important'))).toEqual([]);
  });

  it('leave the page what is bare beside the bubble: only the bubble and the panel take the pointer', async () => {
    await page.load();
    const sheet = sheetOf(page.chat());
    const taking = [...sheet.matchAll(/^(.*?) \{[^}]*pointer-events: (\w+)/gm)];
    expect(taking.map(([, rule, value]) => `${rule?.replace(/\s/g, '')} ${value}`)).toEqual([
      ':host none',
      '.bubble,.panel auto',
    ]);
  });

  it('break a word that is longer than its line, everywhere in the panel', async () => {
    await page.load();
    const rules = sheetOf(page.chat()).split('\n');
    const panel = rules.find((rule) => rule.startsWith('.panel {'));
    expect(panel).toContain('overflow-wrap: anywhere;');
    expect(rules.filter((rule) => /overflow-wrap|word-break|nowrap/.test(rule))).toEqual([panel]);
    // Line breaks a person wrote are kept.
    expect(rules).toContain('.text { white-space: pre-wrap; }');
  });

  it('do not follow the page’s font size, and hide what is hidden, as the closed panel', async () => {
    await page.load();
    const sheet = sheetOf(page.chat());
    expect(sheet).not.toMatch(/\d(rem|em)\b/);
    expect(sheet).toMatch(/\.chat \[hidden\] \{ display: none; \}/);
  });
});

/**
 * Remembers the page's globals and every own property of its built-ins and their prototypes; the
 * function it returns names what was added, removed or changed since.
 */
const WATCH = `(() => {
  const { ownKeys, getOwnPropertyDescriptor, getPrototypeOf } = Reflect;
  const kept = new Map();
  const keep = (object, path) => {
    if (object === null || !['object', 'function'].includes(typeof object) || kept.has(object)) return;
    const members = new Map(ownKeys(object).map((k) => [k, getOwnPropertyDescriptor(object, k)]));
    kept.set(object, { path, members });
  };
  // Of the window only what a page can name: under symbols happy-dom keeps its own state.
  const names = Object.getOwnPropertyNames(globalThis);
  const globals = new Map(names.map((k) => [k, getOwnPropertyDescriptor(globalThis, k)]));
  for (const [name, { value }] of globals) {
    if (typeof value === 'function') {
      keep(value, name);
      keep(value.prototype, name + '.prototype');
    } else if (['JSON', 'Math', 'Reflect', 'Atomics', 'Intl'].includes(name)) keep(value, name);
  }
  keep(getPrototypeOf(getPrototypeOf([][Symbol.iterator]())), 'Iterator.prototype');
  keep(getPrototypeOf(async () => {}), 'AsyncFunction.prototype');
  const compare = (was, now, get, path, changes) => {
    for (const key of now) if (!was.has(key)) changes.push('added ' + path + String(key));
    for (const [key, before] of was) {
      const is = get(key);
      const same = is && ['value', 'get', 'set', 'writable', 'enumerable', 'configurable']
        .every((name) => Object.is(is[name], before[name]));
      if (!same) changes.push('changed ' + path + String(key));
    }
  };
  return () => {
    const changes = [];
    compare(globals, Object.getOwnPropertyNames(globalThis),
      (k) => getOwnPropertyDescriptor(globalThis, k), '', changes);
    for (const [object, { path, members }] of kept) {
      compare(members, ownKeys(object), (k) => getOwnPropertyDescriptor(object, k), path + '.', changes);
    }
    return { text: changes.join(), objects: kept.size };
  };
})()`;

describe('the page is left alone', () => {
  it('its own DOM, globals and built-ins are the same before and after', async () => {
    const { document } = page;
    const changes = page.run<() => { text: string; objects: number }>(WATCH);
    const main = document.getElementById('main');
    await page.load({ 'data-key': KEY, 'data-title': 'Acme', 'data-color': '#0a7f5c' });
    (page.chat().querySelector('.bubble') as unknown as { click(): void }).click();
    expect(changes().text).toBe('');
    expect(changes().objects).toBeGreaterThan(500);

    const [host] = page.hosts();
    // One element at the end of the body, without attributes and with nothing the page could see.
    expect(host?.outerHTML).toBe('<vanyre-chat dir="ltr"></vanyre-chat>');
    expect(document.body.lastElementChild).toBe(host);
    expect(document.getElementById('main')).toBe(main);
    host?.remove();
    document.head.querySelector('script')?.remove();
    const before = await openPage();
    expect(document.documentElement.outerHTML).toBe(before.document.documentElement.outerHTML);
    await before.close();
    expect(document.cookie).toBe('');
    expect(document.title).toBe('Shop');

    // The watch sees what it is there for.
    // happy-dom's windows share these classes, so what is taken from one is put back below.
    const prototype = page.run<{ closest: unknown }>('Element.prototype');
    const { closest } = prototype;
    page.run(
      'hit = 1; Array.prototype.last = 1; JSON.parse = () => 1; delete Element.prototype.closest;',
    );
    expect(changes().text.split(',').sort()).toEqual([
      'added Array.prototype.last',
      'added hit',
      'changed Element.prototype.closest',
      'changed JSON.parse',
    ]);
    prototype.closest = closest;
  });

  /** Notes every way out of the page and every use of its storage. */
  const NOTE = `
    made = [];
    for (const [holder, name] of [[globalThis, 'fetch'], [navigator, 'sendBeacon'],
      [XMLHttpRequest.prototype, 'open'], [globalThis, 'WebSocket'], [globalThis, 'Image'],
      [globalThis, 'setInterval'], [Storage.prototype, 'getItem'],
      [Storage.prototype, 'setItem'], [Storage.prototype, 'removeItem']]) {
      const real = holder[name];
      holder[name] = function (...given) { made.push(name); return real.apply(this, given); };
    }`;
  const click = (selector: string) =>
    (page.chat().querySelector(selector) as unknown as { click(): void }).click();

  it('a new visitor: loading, opening and closing call nothing and store nothing', async () => {
    page.run(NOTE);
    await page.load();
    for (let i = 0; i < 3; i++) click('.bubble');
    await page.window.happyDOM.waitUntilComplete();
    expect(page.calls).toEqual([]);
    // It is asked for an earlier visit, and nothing else.
    expect(page.run('[...new Set(made)].join()')).toBe('getItem');
    expect(page.window.localStorage).toHaveLength(0);
    expect(page.document.cookie).toBe('');
    // The list would show one.
    page.run('fetch("/x")');
    expect(page.run('made.at(-1)')).toBe('fetch');
  });

  it('a visitor of before: one look, and another one when the panel is opened', async () => {
    const entry = '{"v":1,"token":"a.b.c"}';
    page.window.localStorage.setItem(`vanyre-widget:${APP}:${KEY}`, entry);
    page.run(NOTE);
    await page.load();
    const LOOK = `GET ${APP}/api/inbox/widget/messages`;
    expect(page.calls).toEqual([LOOK]);
    click('.bubble');
    await page.window.happyDOM.waitUntilComplete();
    expect(page.calls).toEqual([LOOK, LOOK]);
    const form = page.chat().querySelector('.form') as unknown as { hidden: boolean };
    expect(form.hidden).toBe(false);
    expect(page.run('[...new Set(made)].sort().join()')).toBe('fetch,getItem');
    expect(page.window.localStorage.getItem(`vanyre-widget:${APP}:${KEY}`)).toBe(entry);
    expect(page.window.localStorage).toHaveLength(1);
  });
});

describe('the built script with a server', () => {
  const type = (selector: string, value: string) => {
    const field = page.chat().querySelector(selector) as unknown as { value: string };
    field.value = value;
  };
  const press = (selector: string) =>
    (page.chat().querySelector(selector) as unknown as { click(): void }).click();
  const lines = () => [...page.chat().querySelectorAll('.message .text')].map((m) => m.textContent);

  /** The page of a site the fake knows. `via` stands in the way of each call. */
  const siteOf = (server: FakeWidgetServer) => {
    const site = {
      via: (_request: Request, go: () => Promise<Response>): Promise<Response> => go(),
      open: () =>
        openPage(undefined, (request) => {
          const headers = new Headers(request.headers);
          headers.set('origin', server.site);
          return site.via(request, () => server.handle(new Request(request, { headers })));
        }),
    };
    return site;
  };
  const text = (selector: string) => page.chat().querySelector(selector)?.textContent ?? '';
  const shown = (selector: string) =>
    [...page.chat().querySelectorAll(selector)].filter((e) => !e.closest('[hidden]'));
  /** Each message: its file, its words and what stands below, without the buttons. */
  const rows = () =>
    [...page.chat().querySelectorAll('.message')].map((row) =>
      ['.file', '.text', '.state']
        .map((part) => row.querySelector(part)?.firstChild?.textContent ?? '')
        .join('|'),
    );
  const pressNamed = (name: string, within: string) => {
    const found = [...page.chat().querySelectorAll(`${within} button`)].filter(
      (b) => b.textContent === name,
    );
    expect(found).toHaveLength(1);
    (found[0] as unknown as { click(): void }).click();
  };
  const say = (value: string) => {
    type('textarea', value);
    press('.composer .main');
  };
  /** The page asks for the list now instead of in three seconds. */
  const ask = () => page.window.dispatchEvent(new page.window.Event('online'));

  it('a whole conversation, a reload in it, and the page keeps its globals and built-ins', async () => {
    const server = createFakeWidgetServer();
    const site = siteOf(server);
    await page.close();
    page = await site.open();
    const changes = page.run<() => { text: string }>(WATCH);
    await page.load({ 'data-key': server.key });

    // The start form: a name that is missing is said, then the chat begins.
    press('.bubble');
    press('.form .main');
    await vi.waitFor(() =>
      expect(shown('.error').map((e) => e.textContent)).toEqual([texts.errors.name]),
    );
    expect(page.calls).toEqual([]);
    type('#name', 'Nia Example');
    type('#email', 'nia@example.com');
    press('.form .main');
    await vi.waitFor(() => expect(text('.greeting')).toBe('greeting'));
    expect(shown('.form')).toEqual([]);

    // A message and its answer, which a screen reader is told.
    say('Hello');
    await vi.waitFor(() => expect(rows()).toEqual(['|Hello|']));
    await vi.waitFor(() => expect(server.messages()).toHaveLength(1));
    const [first] = server.messages();
    await server.store(first?.id ?? '');
    await server.reply(first?.id ?? '', 'Good morning', 'member', 'sent');
    ask();
    await vi.waitFor(() => expect(rows()).toEqual(['|Hello|', '|Good morning|']));
    expect(text('[role="log"]')).toBe('Team: Good morning');

    // Refused: by the client, which gives the words back, and by the server.
    say('x'.repeat(2001));
    await vi.waitFor(() =>
      expect(shown('.error').map((e) => e.textContent)).toEqual([texts.errors.text]),
    );
    const field = page.chat().querySelector('textarea') as unknown as { value: string };
    expect(field.value).toHaveLength(2001);
    server.answerWith(503);
    say('Lost');
    await vi.waitFor(() => expect(rows()[2]).toBe(`|Lost|${texts.failed}`));
    server.answerWith(null);
    pressNamed(texts.again, '.message');
    await vi.waitFor(() => expect(rows()[2]).toBe('|Lost|'));

    // Too many: the wait is counted down, and nothing goes out in it.
    site.via = async (request, go) =>
      request.method === 'POST'
        ? new Response('{}', { status: 429, headers: { 'retry-after': '2' } })
        : go();
    say('Again');
    const waiting = (time: string) => texts.wait.replace('{time}', time);
    await vi.waitFor(() => expect(text('.words')).toBe(waiting('0:02')));
    expect(rows()[3]).toBe(`|Again|${texts.failed}`);
    const main = page.chat().querySelector('.composer .main') as unknown as { disabled: boolean };
    expect(main.disabled).toBe(true);
    site.via = (_request, go) => go();
    await vi.waitFor(() => expect(text('.words')).toBe(waiting('0:01')), 3000);
    await vi.waitFor(() => expect(main.disabled).toBe(false), 3000);
    expect(shown('.notice')).toEqual([]);
    pressNamed(texts.again, '.message');
    await vi.waitFor(() => expect(rows()[3]).toBe('|Again|'));

    // A file: its bytes arrive as they are, at the address that was signed for them.
    const input = page.chat().querySelector('input[type="file"]') as unknown as EventTarget;
    const file = new page.window.File(['a note\n'], 'note.txt', { type: 'text/plain' });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new page.window.Event('change') as unknown as Event);
    expect(text('.composer > .head')).toBe('note.txt1 KBRemove');
    say('see this');
    await vi.waitFor(() => expect(rows()[4]).toBe('note.txt|see this|'));
    expect(server.uploads()).toMatchObject([{ name: 'note.txt', state: 'sent', stored: true }]);
    expect(server.messages().map(({ body, author }) => `${author} ${body}`)).toEqual([
      'customer Hello',
      'member Good morning',
      'customer Lost',
      'customer Again',
      'customer see this',
    ]);
    expect(changes().text).toBe('');
    expect(page.errors).toEqual([]);

    // A reload: the stored session goes on, and the server has made no second one.
    for (const { id, author } of server.messages()) {
      // The first one is stored already.
      if (author === 'customer' && id !== first?.id) await server.store(id);
    }
    const stored = Object.entries({ ...page.window.localStorage } as Record<string, string>);
    expect(stored).toHaveLength(1);
    const [name = '', entry = ''] = stored[0] ?? [];
    expect(name).toBe(`vanyre-widget:${APP}:${server.key}`);
    expect(Object.keys(JSON.parse(entry)).sort()).toEqual(['seen', 'token', 'v']);
    await page.close();
    page = await site.open();
    page.window.localStorage.setItem(name, entry);
    await page.load({ 'data-key': server.key });
    press('.bubble');
    await vi.waitFor(() =>
      expect(rows().sort()).toEqual(
        ['|Hello|', '|Good morning|', '|Lost|', '|Again|', '|see this|'].sort(),
      ),
    );
    expect(shown('.form')).toEqual([]);
    expect(await server.sessions()).toBe(1);
    expect(page.warnings).toEqual([]);
    expect(page.errors).toEqual([]);
  }, 20_000);

  it('a page whose Object.prototype answers for every short name changes nothing', async () => {
    const server = createFakeWidgetServer();
    const site = siteOf(server);
    await page.close();
    page = await site.open();
    // What the build may call a member of the chat's own objects: one that is absent would be read
    // here, and setting it would throw.
    page.run(`for (const name of 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_$')
      Object.defineProperty(Object.prototype, name, { get: () => 'page' });`);
    expect(page.run('({}).a')).toBe('page');
    await page.load({ 'data-key': server.key });
    press('.bubble');
    type('#name', 'Nia Example');
    press('.form .main');
    await vi.waitFor(() => expect(text('.greeting')).toBe('greeting'));
    say('Hello');
    await vi.waitFor(() => expect(server.messages()).toHaveLength(1));
    const [first] = server.messages();
    await server.store(first?.id ?? '');
    await server.reply(first?.id ?? '', 'Good morning', 'member', 'sent');
    ask();
    await vi.waitFor(() => expect(rows()).toEqual(['|Hello|', '|Good morning|']));
    server.answerWith(503);
    say('Lost');
    await vi.waitFor(() => expect(rows()[2]).toBe(`|Lost|${texts.failed}`));
    server.answerWith(null);
    pressNamed(texts.again, '.message');
    await vi.waitFor(() => expect(rows()[2]).toBe('|Lost|'));
    const input = page.chat().querySelector('input[type="file"]') as unknown as EventTarget;
    const file = new page.window.File(['a note\n'], 'note.txt', { type: 'text/plain' });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new page.window.Event('change') as unknown as Event);
    say('see this');
    await vi.waitFor(() => expect(rows()[3]).toBe('note.txt|see this|'));
    expect(server.uploads()).toMatchObject([{ name: 'note.txt', state: 'sent', stored: true }]);
    expect(page.warnings).toEqual([]);
    expect(page.errors).toEqual([]);
  });

  it('from the form to an answered message, and a new session is never one without a name', async () => {
    const server = createFakeWidgetServer();
    const key = server.key;
    await page.close();
    // The fake knows sites of its own.
    page = await openPage(undefined, async (request) => {
      const headers = new Headers(request.headers);
      headers.set('origin', server.site);
      return server.handle(new Request(request, { headers }));
    });
    await page.load({ 'data-key': key });
    press('.bubble');
    type('#name', 'Nia Example');
    press('.form .main');
    await vi.waitFor(() =>
      expect(page.chat().querySelector('.greeting')?.textContent).toBeTruthy(),
    );
    type('textarea', 'Hello');
    press('.composer .main');
    await vi.waitFor(() => expect(server.messages()).toHaveLength(1));
    const [{ id } = { id: '' }] = server.messages();
    await server.store(id);
    await server.reply(id, 'Good morning', 'ai', 'sent');
    page.window.dispatchEvent(new page.window.Event('online'));
    await vi.waitFor(() => expect(lines()).toEqual(['Hello', 'Good morning']));
    expect(await server.sessions()).toBe(1);

    // The next page view: alive at the look, ended at the start. The new session has no name.
    const [entry] = Object.entries({ ...page.window.localStorage } as Record<string, string>);
    await page.close();
    page = await openPage(undefined, async (request) => {
      const headers = new Headers(request.headers);
      headers.set('origin', server.site);
      if (request.method === 'POST') server.revoke(JSON.parse(entry?.[1] ?? '').token);
      return server.handle(new Request(request, { headers }));
    });
    page.window.localStorage.setItem(entry?.[0] ?? '', entry?.[1] ?? '');
    await page.load({ 'data-key': key });
    press('.bubble');
    await vi.waitFor(() =>
      expect(page.chat().querySelector('.words')?.textContent).toBe(
        'Please tell us your name again.',
      ),
    );
    const form = page.chat().querySelector('.form') as unknown as { hidden: boolean };
    expect(form.hidden).toBe(false);
    expect(page.errors).toEqual([]);
  });
});
