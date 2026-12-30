// The website chat's script against the real routes and database (TUI18S20): what a customer's website
// loads as `/widget/v1/chat.js` sends no credentials, keeps one entry in the page's storage, reads
// nothing of the page, and gives a visitor of workspace A nothing of workspace B. The bytes are those of
// `bundleChat()` (tools/build/widget.mjs), run as text in a window of happy-dom, and only what a
// visitor can do is done: a text typed, a button pressed, a page loaded again. Its import graph
// and its bytes are proven in tools/build/test/chat-bytes.test.ts.
//
//   credentials  every request of every page, the `PUT` to the signed address too
//   storage      one entry of `localStorage`; no cookie, no other store, nothing the page holds, and
//                no other way out: no element or style that loads from an address, no member set
//   tenants      the attacks 8 to 12, 14 and 17 of TINB2 (inbox.test.ts) again, through the script,
//                and a file that was started in the other workspace
//
// The page's `fetch` is `browserFetch` over the real app, so that the CORS rules of a browser apply, and
// its timers run only when a case says so. No global of the process is set; every window is closed
// after its case.
import './faults.ts';
import { performance } from 'node:perf_hooks';
import { runInContext } from 'node:vm';
import { newId } from '@erp/db/id';
import { browserFetch } from '@erp/inbox-widget-client/testing';
import { type Document, type Element, type HTMLElement, type ShadowRoot, Window } from 'happy-dom';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bundleChat } from '../../../../tools/build/widget.mjs';
import texts from '../../../inbox-widget-chat/locales/en.json' with { type: 'json' };
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { queueOutbound } from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { INBOX_REFUSAL_FLOOR_MS, refusalHooks } from '../../src/inbox/refusal.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { generateWidgetKey } from '../../src/inbox/widget/connection.ts';
import {
  peekWidgetToken,
  signWidgetToken,
  WIDGET_TOKEN_TTL_SECONDS,
} from '../../src/inbox/widget/token.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { type InboxTenant, inChange, jobContext, testMessage } from '../inbox/support.ts';
import {
  releaseWidgetRoutes,
  shapeOf,
  type WidgetChannel,
  widgetApp,
  widgetChannel,
} from '../inbox/widget/http-support.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const run = newId().replaceAll('-', '').slice(-10);
/** A site that stands on the lists of both workspaces, as one of an agency that works for both. */
const SHARED = `https://shared-${run}.example.test`;
/** A second site of A alone. */
const SECOND = `https://second-${run}.example.test`;
/** How long a visible chat waits between two looks at its list. */
const PAUSE = 3000;
/** The longest wait between the first signs that a session is gone and the certainty. */
const RECOVERY = 8000;
const DAY = WIDGET_TOKEN_TTL_SECONDS * 1000;
const SESSION = 'POST /api/inbox/widget/session';
const POST = 'POST /api/inbox/widget/messages';
const LIST = 'GET /api/inbox/widget/messages';

/** One workspace with a widget channel of this file. */
interface Side {
  t: Tenant;
  channel: WidgetChannel;
  /** The website that is on its list alone. */
  site: string;
  /** What a visitor on `SHARED` and the team wrote to each other before any case. */
  words: string[];
  /** The ids of that conversation: its session and its messages. */
  ids: string[];
  /** The visitor's token. */
  token: string;
}

let script: string;
let w: World;
let app: TestApp;
let a: Side;
let b: Side;
/** How far the server's clock is ahead. */
let ahead = 0;

// ---------- a visitor's page ----------

/** A browser on one site: its address and what the site has in `localStorage`. */
interface Visitor {
  site: string;
  ip: string;
  entries: Map<string, string>;
}
let visitors = 0;
const visitor = (site: string, entries: Iterable<[string, string]> = []): Visitor => {
  visitors += 1;
  return { site, ip: `203.0.113.${visitors}`, entries: new Map(entries) };
};

/** A request as the script gave it to `fetch`. */
interface Sent {
  /** `METHOD path`. */
  call: string;
  url: string;
  credentials: unknown;
  redirect: unknown;
  headers: Record<string, string>;
  body: string;
}
interface FetchInit {
  method: string;
  headers: Record<string, string>;
  body?: string | Uint8Array;
  credentials: 'omit';
  redirect: string;
  signal: AbortSignal;
}
interface PageAnswer {
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}

/** What only a page or its browser has: one use of any of them is noted. */
const NOT_OURS = [
  ...['sessionStorage', 'indexedDB', 'caches', 'cookieStore', 'navigator', 'location', 'history'],
  ...['name', 'opener', 'parent', 'top', 'frames', 'open', 'postMessage', 'BroadcastChannel'],
  ...['XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'SharedWorker', 'Image', 'Audio'],
  ...['WebTransport', 'RTCPeerConnection'],
];
/**
 * What loads from an address by itself, as an element or as one of its attributes, and what sends
 * something when it is used. The chat draws none of them.
 */
const LOADS =
  /^(img|image|picture|source|video|audio|track|i?frame|embed|object|script|link|base|meta|use|feimage)$|\[(src|srcset|poster|data|ping|background|srcdoc|action|formaction|manifest|xlink:href)\]$/i;
/** A style that names an address: the browser would ask for it, and the address could say anything. */
const STYLE_ADDRESS = /url\s*\(|image-set\s*\(|@import|@font-face|@namespace|\/\//i;

const HTML =
  '<!doctype html><html lang="en"><head><title>Shop</title></head><body><main>Welcome</main></body></html>';

interface PageOptions {
  html?: string;
  /** Stands between the page and the network: the page's owner may change what the script gets. */
  via?: (sent: Sent, go: () => Promise<PageAnswer>) => Promise<PageAnswer>;
}
type Page = Awaited<ReturnType<typeof openPage>>;
const open: Page[] = [];

/** One page view: the script's tag from the workspace `host` with `key`, and the chat it draws. */
async function openPage(
  who: Visitor,
  { host, key }: { host: string; key: string },
  options: PageOptions = {},
) {
  const { site, ip, entries } = who;
  const stray: string[] = [];
  const window = new Window({
    url: `${site}/products?order=77`,
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      fetch: {
        interceptor: {
          beforeAsyncRequest: async ({ request, window: page }) => {
            stray.push(`${request.method} ${request.url}`);
            return new page.Response('', { status: 404 });
          },
        },
      },
    },
  });
  const document: Document = window.document;
  document.write(options.html ?? HTML);
  await window.happyDOM.waitUntilComplete();

  // --- the network
  let underWay = 0;
  const counted = async <T>(work: () => Promise<T>): Promise<T> => {
    underWay += 1;
    try {
      return await work();
    } finally {
      underWay -= 1;
    }
  };
  const requests: Sent[] = [];
  /** What the server answered, whether or not a browser shows it to the page. */
  const answers: { call: string; status: number; text: string; shape: unknown; ms: number }[] = [];
  const handle = async (request: Request): Promise<Response> => {
    const call = `${request.method} ${new URL(request.url).pathname}`;
    const began = performance.now();
    const answer = await app.fetch(request);
    const ms = performance.now() - began;
    const shape = await shapeOf(answer.clone());
    if (request.method !== 'OPTIONS') {
      answers.push({ call, status: answer.status, text: shape.body, shape, ms });
    }
    return answer;
  };
  const net = browserFetch(handle, { origin: site, address: ip });
  const send = async (url: string, init: FetchInit): Promise<PageAnswer> => {
    // What the script said is noted before; with anything but `omit` this network answers nothing,
    // and every case would fail instead of the one that names it.
    if (init.method !== 'PUT') {
      return net(url, { ...init, credentials: 'omit' } as Parameters<typeof net>[1]);
    }
    // The local store stands in for a bucket and has no CORS headers, so the bytes go to it
    // without a browser's rules (those of a `PUT` are proven in packages/inbox-widget-client/test).
    const { method, headers } = init;
    const body = init.body as Uint8Array<ArrayBuffer>;
    const { status } = await handle(new Request(url, { method, headers, body }));
    return { status, headers: { get: () => null }, json: async () => null };
  };

  // --- what the script may use of the page, each use noted
  const used: string[] = [];
  /** Every text the script made a style sheet or a rule of. */
  const styled: string[] = [];
  class Sheet extends window.CSSStyleSheet {
    override replaceSync(text: string): void {
      styled.push(String(text));
      super.replaceSync(text);
    }
    override replace(text: string) {
      styled.push(String(text));
      return super.replace(text);
    }
    override insertRule(rule: string, index?: number): number {
      styled.push(String(rule));
      return super.insertRule(rule, index);
    }
  }
  /** The page is being closed: happy-dom takes its window apart. */
  let left = false;
  /** Every use of `localStorage`: the member and what it was given. */
  const stored: string[][] = [];
  const localStorage = new Proxy(
    {
      getItem: (name: string) => entries.get(name) ?? null,
      setItem: (name: string, value: string) => void entries.set(name, value),
      removeItem: (name: string) => void entries.delete(name),
    } as Record<string | symbol, unknown>,
    {
      get(target, member) {
        const method = target[member];
        if (typeof method !== 'function') {
          stored.push([String(member)]);
          return undefined;
        }
        return (...args: string[]) => {
          stored.push([String(member), ...args.map(String)]);
          return method(...args);
        };
      },
      set(_target, member, value) {
        stored.push(['set', String(member), String(value)]);
        return true;
      },
      has(_target, member) {
        stored.push(['has', String(member)]);
        return false;
      },
      ownKeys() {
        stored.push(['ownKeys']);
        return [];
      },
    },
  );
  const tag = document.createElement('script');
  // Not as an attribute: happy-dom would load it.
  Object.defineProperty(tag, 'src', { value: `https://${host}/widget/v1/chat.js` });
  tag.setAttribute('data-key', key);
  /** The members of `document` the script named, and what it looked for in it. */
  const named = new Set<string>();
  const searched: string[] = [];
  const watched = new Proxy(document, {
    get(target, member) {
      if (typeof member === 'string') named.add(member);
      if (member === 'currentScript') return tag;
      const value: unknown = Reflect.get(target, member, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        if (/^(querySelector|getElement|evaluate)/.test(String(member))) {
          searched.push(String(args[0]));
        }
        return value.apply(target, args);
      };
    },
    set(target, member, value) {
      named.add(`${String(member)} =`);
      return Reflect.set(target, member, value, target);
    },
  });
  /** Every element the script made, drawn or not: on the document itself, as every element leads to it. */
  const made: Element[] = [];
  for (const member of ['createElement', 'createElementNS'] as const) {
    const make = document[member] as unknown as (...args: unknown[]) => Element;
    Object.defineProperty(document, member, {
      configurable: true,
      value: (...args: unknown[]) => {
        const element = make.apply(document, args);
        if (!left) made.push(element);
        return element;
      },
    });
  }
  let nextTimer = 1;
  const timers = new Map<number, { ms: number; run: () => void }>();
  const own: Record<string, unknown> = {
    document: watched,
    localStorage,
    CSSStyleSheet: Sheet,
    // Node's own: the app's `Request` takes no other signal.
    AbortController,
    crypto: {
      subtle: {
        digest: (name: string, bytes: Uint8Array<ArrayBuffer>) =>
          counted(() => crypto.subtle.digest(name, bytes)),
      },
    },
    fetch: (url: unknown, init: FetchInit) =>
      counted(async () => {
        const target = new URL(String(url), `${site}/`);
        const { method = 'GET', headers = {}, body = '', credentials, redirect } = init ?? {};
        const sent: Sent = {
          call: `${method} ${target.pathname}`,
          url: target.href,
          credentials,
          redirect,
          headers: Object.fromEntries(
            Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
          ),
          body: typeof body === 'string' ? body : new TextDecoder().decode(body),
        };
        requests.push(sent);
        const go = () => send(target.href, init);
        const answer = await (options.via ? options.via(sent, go) : go());
        const { status, headers: shown } = answer;
        return { status, headers: shown, json: () => counted(() => answer.json()) };
      }),
    setTimeout: (go: () => void, ms: number) => {
      timers.set(nextTimer, { ms, run: go });
      return nextTimer++;
    },
    clearTimeout: (id: number) => void timers.delete(id),
  };
  for (const [name, value] of Object.entries(own)) {
    Object.defineProperty(window, name, { configurable: true, writable: true, value });
  }
  for (const name of NOT_OURS) {
    const value: unknown = Reflect.get(window, name);
    Object.defineProperty(window, name, {
      configurable: true,
      get: () => {
        if (!left) used.push(name);
        return value;
      },
      // `name = ...` and `location = ...` leave the page as well.
      set: () => {
        if (!left) used.push(`${name} =`);
      },
    });
  }
  // On the document itself: every element leads to it.
  let cookie = `page_cookie=${run}`;
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get: () => {
      used.push('document.cookie');
      return cookie;
    },
    set: (value: string) => {
      used.push('document.cookie =');
      cookie = value;
    },
  });
  const warnings: string[] = [];
  window.console.warn = (...line: unknown[]) => void warnings.push(line.join(' '));

  /** Until no call is under way and none follows. */
  const settle = async (): Promise<void> => {
    for (let quiet = 0; quiet < 6; quiet = underWay === 0 ? quiet + 1 : 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  };

  document.head.appendChild(tag);
  runInContext(script, window);
  await settle();

  const [chat, second] = [...document.querySelectorAll('vanyre-chat')] as HTMLElement[];
  if (!chat?.shadowRoot || second) throw new Error(`the page has no chat: ${warnings.join()}`);
  const root: ShadowRoot = chat.shadowRoot;
  const all = (selector: string) => [...root.querySelectorAll(selector)] as HTMLElement[];
  const seen = (element: HTMLElement) => element.closest('[hidden]') === null;
  const get = (selector: string): HTMLElement => {
    const found = all(selector).filter(seen);
    if (found.length !== 1) throw new Error(`${found.length} elements are ${selector}`);
    return found[0] as HTMLElement;
  };
  const lines = () => all('.message .text').map((line) => line.textContent ?? '');

  const page = {
    window,
    root,
    requests,
    answers,
    used,
    stored,
    named,
    searched,
    settle,
    lines,
    /** Requests that went another way than `fetch`. */
    stray,
    /** Every element the script made or shows, and what is in one, as `tag` and `tag[attribute]`. */
    parts: () => {
      const within = made.flatMap((element) => [element, ...element.querySelectorAll('*')]);
      return [...new Set<Element>([...within, ...all('*')])].flatMap((element) => [
        element.localName,
        ...element.getAttributeNames().map((name) => `${element.localName}[${name}]`),
      ]);
    },
    /** Every style of the chat: its sheets, and what stands in its elements. */
    styles: () => [
      ...styled,
      ...all('style').map((element) => element.textContent ?? ''),
      ...all('[style]').map((element) => element.getAttribute('style') ?? ''),
    ],
    calls: () => requests.map(({ call }) => call),
    shows: (selector: string) => all(selector).some(seen),
    /** What the chat says of the connection; '' for nothing. */
    notice: () => (page.shows('.notice') ? (get('.words').textContent ?? '') : ''),
    /** What stands below the messages that were not sent. */
    faults: () => all('.message .state.failed').map((line) => line.firstChild?.textContent),
    /** All that the chat says, in its texts and in its attributes. */
    drawn: () =>
      JSON.stringify([
        root.textContent,
        all('*').flatMap((e) => e.getAttributeNames().map((name) => e.getAttribute(name))),
      ]),
    /** The answers of the server and all that the chat says, to look for what must not be there. */
    everything: () => JSON.stringify([answers.map(({ text }) => text), page.drawn()]),
    async press(selector: string) {
      get(selector).click();
      await settle();
    },
    type(selector: string, value: string) {
      (get(selector) as unknown as { value: string }).value = value;
    },
    /** The start form, filled in and sent. */
    async start(profile: { name: string; email?: string; phone?: string }) {
      for (const [name, value] of Object.entries(profile)) page.type(`#${name}`, value);
      await page.press('.form .main');
    },
    /** A text typed and sent; the id the server gave it, or '' for none. */
    async write(text: string): Promise<string> {
      const before = answers.length;
      page.type('textarea', text);
      await page.press('.composer .main');
      const answer = answers.slice(before).findLast(({ call }) => call === POST);
      return answer?.status === 200 ? (JSON.parse(answer.text).messageId ?? '') : '';
    },
    /** A file taken in the picker. */
    async choose(name: string, content: string) {
      const input = root.querySelector('input[type="file"]') as HTMLElement;
      const files = [new window.File([content], name)];
      Object.defineProperty(input, 'files', { configurable: true, value: files });
      input.dispatchEvent(new window.Event('change'));
      await settle();
    },
    /** Runs the timers that are due within `ms`, as when that time has passed. */
    async pass(ms: number) {
      for (const [id, timer] of [...timers]) {
        if (timer.ms > ms || !timers.delete(id)) continue;
        timer.run();
      }
      await settle();
    },
    /** The visitor leaves the page. */
    async close() {
      if (open.includes(page)) open.splice(open.indexOf(page), 1);
      timers.clear();
      await settle();
      left = true;
      Object.defineProperty(window, 'document', { configurable: true, value: document });
      await window.happyDOM.close();
      // Of every page of every case, whatever it did: a refusal, a retry and a new session too.
      const wrong = requests.filter(
        (sent) => sent.credentials !== 'omit' || sent.redirect !== 'error',
      );
      expect(
        [
          ...wrong.map(({ call, credentials, redirect }) => [call, credentials, redirect]),
          ...stray,
        ],
        'requests that could take credentials along, follow a redirect or went another way than fetch',
      ).toEqual([]);
    },
  };
  open.push(page);
  return page;
}

// ---------- the two workspaces ----------

const inboxOf = (side: Side) =>
  ({ tenantId: side.t.ids.tenantId, db: side.t.db }) as unknown as InboxTenant;
/** Where a workspace's own page takes the script from, with its key. */
const home = (side: Side) => ({ host: side.t.ids.host, key: side.channel.key });
/** The name of a workspace's entry in the storage of a page that loads the script from `host`. */
const entryName = (host: string, key: string) => `vanyre-widget:https://${host}:${key}`;
const entry = (token: string, seen?: string) =>
  JSON.stringify({ v: 1, token, ...(seen && { seen }) });
const tokenOf = (value: string | undefined): string => JSON.parse(value ?? '{}').token ?? '';
const sidOf = (token: string): string => peekWidgetToken(token)?.sid ?? '';

/** What the ingest job does with a visitor's message. */
const keep = (side: Side, messageId: string) => ingestStaged(jobContext(inboxOf(side), messageId));

/** The team answers in the conversation of `messageId`, and the message is out. */
async function reply(side: Side, messageId: string, text: string): Promise<string> {
  const { tenantId } = side.t.ids;
  const [row] = await asTableOwner(
    tenantId,
    `select conversation_id::text as id from tenant.inbox_messages
      where tenant_id = $1::uuid and message_id = $2::uuid`,
    [tenantId, messageId],
  );
  const { store } = await inboxRecords(tenantId);
  const conversationId = String(row?.id);
  const actor = { userId: null, staffId: null, requestId: 'k1-chat-script' };
  const queued = await queueOutbound(
    side.t.db,
    actor,
    { conversationId, author: 'ai', text },
    store,
  );
  await inChange(side.t.db, (tx) =>
    tx.query(
      `update tenant.inbox_messages set state = 'sent', sent_at = now()
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [tx.tenantId, queued.messageId],
    ),
  );
  return queued.messageId;
}

/** A visitor's session as stored, without what every call moves. */
async function sessionOf(side: Side, token: string) {
  const { tenantId } = side.t.ids;
  const [row] = await asTableOwner(
    tenantId,
    `select id::text, channel_id::text, visitor_id, origin, expires_at, revoked_at, last_message_at,
            pending_files::text[] as pending_files
       from tenant.inbox_widget_sessions where tenant_id = $1::uuid and id = $2::uuid`,
    [tenantId, sidOf(token)],
  );
  return row ?? null;
}

/** A visitor and the team write to each other; the page stays open and shows both messages. */
async function conversation(
  side: Side,
  who: Visitor,
  words: [string, string],
  options?: PageOptions,
) {
  const page = await openPage(who, home(side), options);
  await page.press('.bubble');
  await page.start({ name: 'Ada Example' });
  const asked = await page.write(words[0]);
  await keep(side, asked);
  const answered = await reply(side, asked, words[1]);
  await page.pass(PAUSE);
  expect(page.lines()).toEqual(words);
  const name = entryName(home(side).host, home(side).key);
  const token = tokenOf(who.entries.get(name));
  return { page, name, token, ids: [sidOf(token), asked, answered] };
}

/** What of a workspace's own conversation, or of its data at all, a page got or shows. */
function gotOf(side: Side, page: Page, sent: string[] = []): string[] {
  const text = page.everything();
  return [
    ...[...side.words, ...side.ids, side.channel.id, side.token].filter((x) => text.includes(x)),
    ...leaksOf(text, side.t, sent),
  ];
}

const requestsHold = (page: Page, text: string) =>
  page.requests.some((sent) => JSON.stringify(sent).includes(text));

beforeAll(async () => {
  script = (await bundleChat()).code;
  app = widgetApp({ now: () => new Date(Date.now() + ahead) });
  w = await createWorld(testApp());
  const side = async (t: Tenant, more: string[]): Promise<Side> => {
    const site = `https://${t.sentinel}.example.test`;
    const channel = await widgetChannel(inboxOf({ t } as Side), {
      origins: [site, SHARED, ...more],
    });
    const words = [`${t.sentinel} wants a price`, `${t.sentinel} says forty`];
    return { t, channel, site, words, ids: [], token: '' };
  };
  [a, b] = await Promise.all([side(w.a, [SECOND]), side(w.b, [])]);
  for (const one of [a, b]) {
    const { page, ids, token } = await conversation(
      one,
      visitor(SHARED),
      one.words as [string, string],
    );
    Object.assign(one, { ids, token });
    // Control: what is looked for in every other page is found in this one.
    expect(gotOf(one, page)).toEqual(
      expect.arrayContaining([...one.words, one.token, ...one.ids.slice(1)]),
    );
    await page.close();
  }
}, 120_000);

afterEach(async () => {
  ahead = 0;
  // Every page is closed, also after one that was wrong.
  const wrong: unknown[] = [];
  for (const page of [...open]) await page.close().catch((error: unknown) => wrong.push(error));
  if (wrong.length > 0) throw wrong[0];
});

afterAll(async () => {
  await releaseWidgetRoutes();
});

// ---------- credentials ----------

describe('the chat’s script sends no credentials', () => {
  it('credentials: every request of a whole conversation says omit, the PUT to the signed address too, and only the API gets the token', async () => {
    const who = visitor(SHARED);
    const { page, name } = await conversation(a, who, ['hello', 'good day']);
    await page.choose('notes.txt', 'what I wrote down\n');
    await page.write('see my notes');
    await page.close();
    // The next page view looks, resumes and goes on.
    const back = await openPage(who, home(a));
    await back.press('.bubble');
    await back.write('one more thing');

    const requests = [...page.requests, ...back.requests];
    const calls = requests.map(({ call }) => call.replace(/^PUT .*/, 'PUT'));
    expect(new Set(calls)).toEqual(new Set([SESSION, POST, LIST, 'PUT']));
    expect(requests.map(({ credentials }) => credentials)).toEqual(requests.map(() => 'omit'));
    // A redirect would take the token along.
    expect(requests.map(({ redirect }) => redirect)).toEqual(requests.map(() => 'error'));
    const token = tokenOf(who.entries.get(name));
    expect(token).not.toBe('');
    for (const { call, url, headers, body } of requests) {
      const toList = call === POST || call === LIST;
      expect([call, Object.keys(headers).includes('authorization')]).toEqual([call, toList]);
      expect(Object.keys(headers)).not.toContain('cookie');
      expect(new URL(url).origin).toBe(`https://${a.t.ids.host}`);
      expect(url).not.toContain(token);
      if (call !== SESSION) expect(body).not.toContain(token);
    }
    const put = requests.find(({ call }) => call.startsWith('PUT'));
    expect(put?.body).toBe('what I wrote down\n');
    expect(JSON.stringify(put)).not.toContain(token);
    expect([...page.stray, ...back.stray]).toEqual([]);
  });

  it.each([
    ['as it was signed', {}, 1],
    ['with an authorization header in the answer', { Authorization: 'Bearer x' }, 0],
  ])(
    'credentials: a signed address on another host, %s, gets its own headers and nothing of the visitor',
    async (_what, more, puts) => {
      const bucket = 'https://bucket.files.example/t/file?X-Amz-Signature=abc';
      const signed = { 'content-type': 'text/plain', 'x-amz-checksum-sha256': 'abc' };
      const who = visitor(SHARED);
      const page = await openPage(who, home(a), {
        via: async (sent, go) => {
          if (sent.call.startsWith('PUT')) {
            return { status: 200, headers: { get: () => null }, json: async () => null };
          }
          const answer = await go();
          if (!sent.body.includes('uploadStart')) return answer;
          const body = (await answer.json()) as object;
          const upload = { url: bucket, method: 'PUT', headers: { ...signed, ...more } };
          return { ...answer, json: async () => ({ ...body, upload }) };
        },
      });
      await page.press('.bubble');
      await page.start({ name: 'Ada Example' });
      await page.choose('notes.txt', 'the bytes');
      await page.press('.composer .main');
      const [token] = [...who.entries.values()].map(tokenOf);
      const sent = page.requests.filter(({ call }) => call.startsWith('PUT'));
      expect(sent).toEqual(
        Array.from({ length: puts }, () => ({
          call: 'PUT /t/file',
          url: bucket,
          credentials: 'omit',
          redirect: 'error',
          headers: signed,
          body: 'the bytes',
        })),
      );
      // The other host gets nothing else either, and the token goes to the API alone.
      for (const request of page.requests) {
        if (request.url !== bucket) expect(request.url).toContain(`https://${a.t.ids.host}/api/`);
      }
      expect(requestsHold(page, token as string)).toBe(true);
      expect(page.stray).toEqual([]);
    },
  );
});

// ---------- the page's storage and what the page holds ----------

describe('the chat’s script and what the page keeps', () => {
  const PROFILE = { name: 'Nia Typed', email: 'nia.typed@example.test', phone: '+15125550177' };

  it('storage: one key of localStorage, with v, token and at most seen, at every moment of a conversation', async () => {
    const who = visitor(SHARED, [
      ['cart', '{"order":77}'],
      ['vanyre-widget:other', 'of somebody else'],
    ]);
    const page = await openPage(who, home(a));
    await page.press('.bubble');
    await page.start(PROFILE);
    const id = await page.write('typed words');
    await keep(a, id);
    await page.pass(PAUSE);
    await page.choose('typed-file.txt', 'typed bytes');
    await page.write('typed beside a file');
    await page.close();
    const back = await openPage(who, home(a));
    await back.press('.bubble');
    expect(back.lines()).toContain('typed words');

    const name = entryName(home(a).host, home(a).key);
    const uses = [...page.stored, ...back.stored];
    expect(uses.length).toBeGreaterThan(3);
    // One name, and only the three members that take one.
    expect(new Set(uses.map(([member, of]) => `${member} ${of}`))).toEqual(
      new Set([`getItem ${name}`, `setItem ${name}`]),
    );
    const written = uses.flatMap(([member, , value]) =>
      member === 'setItem' ? [value ?? ''] : [],
    );
    const shapes = new Set<string>();
    for (const value of written) {
      const { v, token, seen, ...rest } = JSON.parse(value);
      expect(rest).toEqual({});
      expect(v).toBe(1);
      expect(sidOf(token)).not.toBe('');
      if (seen !== undefined) expect(seen).toMatch(/^[A-Za-z0-9_-]{1,200}$/);
      shapes.add(Object.keys(JSON.parse(value)).join());
      for (const typed of [...Object.values(PROFILE), 'typed', 'Nia']) {
        expect(value).not.toContain(typed);
        // Nor in the token, which can be read.
        expect(Buffer.from(token.split('.')[0], 'base64url').toString()).not.toContain(typed);
      }
    }
    expect(shapes).toEqual(new Set(['v,token', 'v,token,seen']));
    expect([...who.entries.keys()].sort()).toEqual(['cart', name, 'vanyre-widget:other'].sort());
    expect(who.entries.get('cart')).toBe('{"order":77}');
    expect(who.entries.get('vanyre-widget:other')).toBe('of somebody else');
  });

  it('storage: nothing of sessionStorage, document.cookie, indexedDB or caches, and no other way out of the page', async () => {
    const who = visitor(SHARED);
    const { page } = await conversation(a, who, ['hello', 'good day']);
    await page.press('.header .close');
    await page.close();
    const back = await openPage(who, home(a));
    await back.press('.bubble');
    for (const it of [page, back]) {
      expect(it.used).toEqual([]);
      expect(it.stray).toEqual([]);
      // Of the document only what drawing needs; it looks for its own element and for nothing else.
      const allowed = [
        ...['currentScript', 'readyState', 'documentElement', 'body', 'hidden'],
        ...['createElement', 'createElementNS', 'querySelector', 'addEventListener'],
      ];
      expect([...it.named].filter((member) => !allowed.includes(member))).toEqual([]);
      expect(it.searched).toEqual(['vanyre-chat']);
      // Nothing it made asks any server for anything: no picture, frame or sheet, no address in a style.
      expect(it.parts()).toEqual(expect.arrayContaining(['vanyre-chat', 'button', 'svg', 'path']));
      expect(it.parts().filter((part) => LOADS.test(part))).toEqual([]);
      expect(it.styles().join().length).toBeGreaterThan(1000);
      expect(it.styles().filter((style) => STYLE_ADDRESS.test(style))).toEqual([]);
    }
    // The record sees what it is there for, also by the way over an element.
    const { window, used } = back;
    runInContext(
      `sessionStorage; caches; indexedDB;
       document.querySelector('vanyre-chat').ownerDocument.cookie;
       document.querySelector('main').ownerDocument.defaultView.sessionStorage;
       name = 'for the next page';
       document.querySelector('main').ownerDocument.createElement('p').innerHTML = '<video poster="/p">';
       new CSSStyleSheet().replaceSync('main{background:url(/p)}');`,
      window,
    );
    expect(used).toEqual([
      ...['sessionStorage', 'caches', 'indexedDB', 'document.cookie', 'sessionStorage', 'name ='],
    ]);
    expect(back.parts().filter((part) => LOADS.test(part))).toEqual(['video', 'video[poster]']);
    expect(back.styles().filter((style) => STYLE_ADDRESS.test(style))).toEqual([
      'main{background:url(/p)}',
    ]);
  });

  it('page: what the page holds is in no request and in no entry', async () => {
    const mark = `held-by-the-page-${run}`;
    const who = visitor(SHARED, [['session', `${mark}-storage`]]);
    const page = await openPage(who, home(a), {
      html: `<!doctype html><html lang="en" data-user="${mark}-root"><head>
        <title>${mark}-title</title><meta name="csrf-token" content="${mark}-meta">
        <script type="application/json" id="state">{"user":"${mark}-state"}</script></head>
        <body data-user="${mark}-body"><form><input name="email" value="${mark}-field">
        <input type="password" value="${mark}-password"></form><p>${mark}-text</p></body></html>`,
    });
    await page.press('.bubble');
    await page.start({ name: 'Ada Example' });
    await page.write('hello');
    await page.pass(PAUSE);
    expect(page.calls()).toEqual(expect.arrayContaining([SESSION, POST, LIST]));
    expect(requestsHold(page, mark)).toBe(false);
    expect(requestsHold(page, 'order=77')).toBe(false);
    expect(page.everything()).not.toContain(mark);
    expect(JSON.stringify(page.stored)).not.toContain(mark);
  });
});

// ---------- the other workspace ----------

describe('the chat’s script across tenants', () => {
  /** The start form is there, and no word of any conversation. */
  const expectForm = (page: Page) => {
    expect(page.shows('.form')).toBe(true);
    expect(page.shows('.talk')).toBe(false);
    expect(page.lines()).toEqual([]);
  };

  it("TINB2 attack 8 through the script: with B's key in its tag, A's page gives A's visitor nothing of B, and B nothing of A", async () => {
    const who = visitor(SHARED);
    const words: [string, string] = ['I am a visitor of A', 'A answers its visitor'];
    const first = await conversation(a, who, words);
    await first.page.close();
    const held = who.entries.get(first.name);
    const session = await sessionOf(a, first.token);
    const beforeA = await fingerprint(a.t);

    // On a site both have on their list, with the script of either host.
    for (const [i, host] of [a.t.ids.host, b.t.ids.host].entries()) {
      const page = await openPage(who, { host, key: b.channel.key });
      await page.press('.bubble');
      // A's entry has another name: nothing is known, so nothing is asked.
      expect(page.calls()).toEqual([]);
      expectForm(page);
      await page.start({ name: 'Ada Example' });
      expect(JSON.parse(page.answers[0]?.text ?? '')).toMatchObject({ resumed: false });
      expect(page.lines()).toEqual([]);
      const id = await page.write(`now to B, ${i}`);
      await keep(b, id);
      await page.pass(PAUSE);
      expect(page.lines()).toEqual([`now to B, ${i}`]);
      expect(gotOf(b, page)).toEqual([]);
      expect(requestsHold(page, first.token)).toBe(false);
      for (const text of [...words, ...first.ids]) expect(page.everything()).not.toContain(text);
      const got = peekWidgetToken(tokenOf(who.entries.get(entryName(host, b.channel.key))));
      expect(got).toMatchObject({ tid: b.t.ids.tenantId, cid: b.channel.id });
      await page.close();
    }
    expect(who.entries.get(first.name)).toBe(held);
    expect(await sessionOf(a, first.token)).toEqual(session);
    expect(changed(beforeA, await fingerprint(a.t)), 'what of tenant A changed').toEqual([]);

    // On A's own site, which is not on B's list: refused.
    const beforeB = await fingerprint(b.t);
    const page = await openPage(visitor(a.site), { host: a.t.ids.host, key: b.channel.key });
    await page.press('.bubble');
    await page.start({ name: 'Ada Example' });
    expect(page.answers.map(({ status }) => status)).toEqual([401]);
    expect(page.notice()).toBe(texts.down);
    expectForm(page);
    expect(gotOf(b, page)).toEqual([]);
    expect(changed(beforeB, await fingerprint(b.t)), 'what of tenant B changed').toEqual([]);
  });

  it("TINB2 attack 8 through the script: A's token put into B's entry resumes nothing in B and shows neither's words", async () => {
    const who = visitor(SHARED);
    const words: [string, string] = ['I am a visitor of A', 'A answers its visitor'];
    const first = await conversation(a, who, words);
    await first.page.close();
    const { seen } = JSON.parse(who.entries.get(first.name) ?? '');
    const session = await sessionOf(a, first.token);

    // With the cursor A's entry had, and without one: then the look of the closed chat is answered
    // with all of A's conversation, the visitor's own, and none of it may be drawn.
    const ways = [a.t.ids.host, b.t.ids.host].flatMap((host) =>
      [seen as string, undefined].map((cursor) => ({ host, cursor })),
    );
    for (const { host, cursor } of ways) {
      const name = entryName(host, b.channel.key);
      const poisoned = visitor(SHARED, [[name, entry(first.token, cursor)]]);
      const page = await openPage(poisoned, { host, key: b.channel.key });
      const looked = page.answers.map(({ text }) => text).join();
      expect(looked.includes(words[1]), 'the server answered the look with the words').toBe(
        !cursor,
      );
      for (const text of words) expect(page.drawn()).not.toContain(text);
      await page.press('.bubble');
      // B takes the token for none: a session without a name, thrown away, and the form.
      const asked = page.answers.filter(({ call }) => call === SESSION);
      expect(asked.map(({ text }) => JSON.parse(text).resumed)).toEqual([false]);
      expectForm(page);
      expect(poisoned.entries.size).toBe(0);
      await page.start({ name: 'Ada Example' });
      const id = await page.write('hello B');
      await keep(b, id);
      await page.pass(PAUSE);
      expect(page.lines()).toEqual(['hello B']);
      for (const text of words) expect(page.drawn()).not.toContain(text);
      expect(gotOf(b, page)).toEqual([]);
      const token = tokenOf(poisoned.entries.get(name));
      expect(peekWidgetToken(token)).toMatchObject({ tid: b.t.ids.tenantId, cid: b.channel.id });
      expect(sidOf(token)).not.toBe(sidOf(first.token));
      await page.close();
    }
    const after = await sessionOf(a, first.token);
    expect(after).toEqual(session);
  });

  it("TINB2 attack 8 through the script: a token signed with A's secret that names B is none, in B's entry and in A's", async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const [cid, tid] = [b.channel.id, b.t.ids.tenantId];
    const forged = [a.ids[0], b.ids[0]].flatMap((sid) => [
      signWidgetToken(a.channel.secret, { sid: sid as string, cid, tid, exp }),
      signWidgetToken(a.channel.secret, { sid: sid as string, cid, tid: a.t.ids.tenantId, exp }),
      signWidgetToken(a.channel.secret, { sid: sid as string, cid: a.channel.id, tid, exp }),
    ]);
    const before = await fingerprint(b.t);
    for (const token of forged) {
      for (const side of [a, b]) {
        const name = entryName(home(side).host, home(side).key);
        const who = visitor(SHARED, [[name, entry(token)]]);
        const page = await openPage(who, home(side));
        await page.press('.bubble');
        // Looked at when the page came and when the panel was opened, refused, and nothing more.
        expect(page.answers.map(({ call, status }) => [call, status])).toEqual([
          [LIST, 401],
          [LIST, 401],
        ]);
        expectForm(page);
        expect(page.shows('.mark')).toBe(false);
        await page.close();
      }
    }
    expect(changed(before, await fingerprint(b.t)), 'what of tenant B changed').toEqual([]);

    // Started with one: a session of its own, and nothing of the one the token names.
    const name = entryName(home(b).host, home(b).key);
    const who = visitor(SHARED, [[name, entry(forged[3] as string)]]);
    const page = await openPage(who, home(b));
    await page.press('.bubble');
    await page.start({ name: 'Ada Example' });
    await page.pass(PAUSE);
    expect(sidOf(tokenOf(who.entries.get(name)))).not.toBe('');
    expect(b.ids).not.toContain(sidOf(tokenOf(who.entries.get(name))));
    expect(page.lines()).toEqual([]);
    expect(gotOf(b, page)).toEqual([]);
  });

  it('TINB2 attack 9 through the script: a site that is not on the list gets the one refusal and the one text, with and without a copied entry', async () => {
    const before = await fingerprint(a.t);
    const name = entryName(home(a).host, home(a).key);
    const shapes = new Set<string>();
    for (const site of [
      b.site,
      'https://evil.example.test',
      a.site.replace('https:', 'http:'),
      `${a.site}:8443`,
      a.site.replace('https://', 'https://sub.'),
    ]) {
      for (const entries of [[], [[name, entry(a.token)]]] as [string, string][][]) {
        const page = await openPage(visitor(site, entries), home(a));
        await page.press('.bubble');
        expectForm(page);
        expect(page.notice(), site).toBe('');
        await page.start({ name: 'Ada Example' });
        expect(page.notice(), site).toBe(texts.down);
        expectForm(page);
        expect(page.answers.map(({ status }) => status)).toEqual(
          entries.length > 0 ? [401, 401, 401] : [401],
        );
        for (const { shape } of page.answers) shapes.add(JSON.stringify(shape));
        expect(gotOf(a, page)).toEqual([]);
        await page.close();
      }
    }
    expect(shapes.size).toBe(1);
    expect([...shapes].join()).not.toContain('access-control');
    expect(changed(before, await fingerprint(a.t)), 'what of tenant A changed').toEqual([]);
  });

  it('TINB2 attack 9 through the script: a session stays on the site it began on, and ends when that site leaves the list', async () => {
    const who = visitor(SECOND);
    const words: [string, string] = ['from the second site', 'to the second site'];
    const { page, name, token } = await conversation(a, who, words);

    // The entry copied to another site of the list: a stranger there.
    const copied = visitor(a.site, [[name, entry(token)]]);
    const other = await openPage(copied, home(a));
    await other.press('.bubble');
    expectForm(other);
    await other.start({ name: 'Ada Example' });
    await other.pass(PAUSE);
    expect(other.lines()).toEqual([]);
    expect(sidOf(tokenOf(copied.entries.get(name)))).not.toBe(sidOf(token));
    for (const text of words) expect(other.everything()).not.toContain(text);

    const [row] = await asTableOwner(
      a.t.ids.tenantId,
      'select version from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid',
      [a.t.ids.tenantId, a.channel.id],
    );
    const owner = testApp().as(a.t.owner, a.t.ids.host);
    const setOrigins = async (expectedVersion: number, allowedOrigins: string[]) => {
      const { status, data } = await owner.call('inbox.channels.update', {
        id: a.channel.id,
        expectedVersion,
        settings: { allowedOrigins },
      });
      expect(status, JSON.stringify(data)).toBe(200);
      return Number((data as { version: number }).version);
    };
    const version = await setOrigins(Number(row?.version), [a.site, SHARED]);
    try {
      const from = page.answers.length;
      expect(await page.write('am I still here?')).toBe('');
      for (let i = 0; i < 4; i++) await page.pass(RECOVERY);
      expect(new Set(page.answers.slice(from).map(({ status }) => status))).toEqual(new Set([401]));
      expect(page.faults()).toEqual([texts.failed]);
      expect(page.notice()).toBe(texts.reconnecting);
    } finally {
      await setOrigins(version, [a.site, SHARED, SECOND]);
    }
  });

  /** Each way a session of A ends. */
  const ENDS: [string, (token: string, side: Side) => Promise<void>][] = [
    [
      'attack 10 through the script: by the time in its token',
      async () => {
        ahead = DAY + 120_000;
      },
    ],
    ['attack 10 through the script: by its row', (t, s) => endRow(s, t, `expires_at = now()`)],
    ['attack 11 through the script: revoked', (t, s) => endRow(s, t, `revoked_at = now()`)],
    [
      'attack 11 through the script: by a new secret',
      async (_token, side) => {
        const { status } = await testApp()
          .as(side.t.owner, side.t.ids.host)
          .call('inbox.widget.rotateKey', { id: side.channel.id, expectedVersion: 1 });
        expect(status).toBe(200);
      },
    ],
  ];
  const endRow = (side: Side, token: string, change: string): Promise<void> =>
    inChange(side.t.db, async (tx) => {
      await tx.query(
        `update tenant.inbox_widget_sessions set ${change}
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, sidOf(token)],
      );
    });

  it.each(ENDS)(
    'TINB2 %s, an ended session of A resumes nothing of its words, in A or in B',
    async (_how, end) => {
      // A channel of its own: the last way ends every session of the channel.
      const side: Side = {
        ...a,
        channel: await widgetChannel(inboxOf(a), { origins: [SHARED] }),
      };
      const who = visitor(SHARED);
      const words: [string, string] = ['words of the ended session', 'and what was answered'];
      const { page, name, token } = await conversation(side, who, words);
      const held = who.entries.get(name) ?? '';
      await end(token, side);

      // Each a page view of its own: in A, and in B with A's entry under B's name.
      const inB = entryName(home(b).host, home(b).key);
      const { seen } = JSON.parse(held);
      for (const [where, of, value] of [
        [side, name, held],
        [b, inB, entry(token, seen)],
      ] as const) {
        const next = visitor(SHARED, [[of, value]]);
        const back = await openPage(next, home(where));
        await back.press('.bubble');
        expectForm(back);
        await back.start({ name: 'Ada Example' });
        await back.pass(PAUSE);
        expect(back.lines()).toEqual([]);
        for (const text of words) expect(back.everything()).not.toContain(text);
        expect(sidOf(tokenOf(next.entries.get(of)))).not.toBe(sidOf(token));
        expect(gotOf(b, back)).toEqual([]);
        await back.close();
      }

      // The page that was open all the time: its words go, and a session of its own begins.
      expect(page.lines()).toEqual(words);
      expect(await page.write('is anybody there?')).toBe('');
      for (let i = 0; i < 4; i++) await page.pass(RECOVERY);
      expect(page.lines()).toEqual(['is anybody there?']);
      expect(page.faults()).toEqual([texts.failed]);
      expect(sidOf(tokenOf(who.entries.get(name)))).not.toBe('');
      expect(sidOf(tokenOf(who.entries.get(name)))).not.toBe(sidOf(token));
    },
  );

  it('TINB2 attack 10 through the script: the words of an ended session are in no part of the panel, not in what a screen reader was told either', async () => {
    const who = visitor(SHARED);
    const words: [string, string] = ['words of the ended session', 'and what was answered'];
    const { page, token } = await conversation(a, who, words);
    expect(page.root.querySelector('[role="log"]')?.textContent).toContain(words[1]);
    await endRow(a, token, 'revoked_at = now()');
    await page.write('is anybody there?');
    for (let i = 0; i < 4; i++) await page.pass(RECOVERY);
    expect(page.lines()).toEqual(['is anybody there?']);
    for (const text of words) expect(page.root.textContent).not.toContain(text);
  });

  it("TINB2 attack 12 through the script: a poisoned cursor shows no message of another conversation or of B, only the visitor's own", async () => {
    const one = visitor(SHARED);
    const two = visitor(SHARED);
    const first = await conversation(a, one, ['the first visitor', 'to the first visitor']);
    await first.page.close();
    const second = await conversation(a, two, ['the second visitor', 'to the second visitor']);
    await second.page.close();
    const epoch = '2000-01-01T00:00:00.000000Z';
    for (const id of [second.ids[1], b.ids[1], '00000000-0000-0000-0000-000000000000']) {
      const cursor = Buffer.from(`${epoch}|${id}`).toString('base64url');
      const who = visitor(SHARED, [[first.name, entry(first.token, cursor)]]);
      const page = await openPage(who, home(a));
      // The look of the closed chat went out with it.
      expect(page.requests.map(({ url }) => new URL(url).searchParams.get('after'))).toEqual([
        cursor,
      ]);
      await page.press('.bubble');
      await page.pass(PAUSE);
      expect(page.lines()).toEqual(['the first visitor', 'to the first visitor']);
      expect(gotOf(b, page)).toEqual([]);
      for (const text of ['second visitor', ...second.ids]) {
        expect(page.answers.map((answer) => answer.text).join()).not.toContain(text);
      }
      await page.close();
    }
  });

  it('TINB2 attack 14 through the script: an unknown key, a wrong site and a forged token look the same to the page, and each waits for the real floor', async () => {
    const paused = await widgetChannel(inboxOf(a), { origins: [SHARED], status: 'paused' });
    const { host } = a.t.ids;
    const floorBefore = refusalHooks.floorMs;
    refusalHooks.floorMs = null;
    try {
      const looks: string[] = [];
      const shapes = new Set<string>();
      for (const [site, key] of [
        [SHARED, generateWidgetKey()],
        [SHARED, paused.key],
        ['https://evil.example.test', a.channel.key],
        [a.site, b.channel.key],
      ] as const) {
        const who = visitor(site, [[entryName(host, key), entry('forged.token')]]);
        const page = await openPage(who, { host, key });
        await page.press('.bubble');
        await page.start({ name: 'Ada Example' });
        expect(page.answers.map(({ status }) => status)).toEqual([401, 401, 401]);
        for (const { shape, ms } of page.answers) {
          shapes.add(JSON.stringify(shape));
          expect(ms).toBeGreaterThanOrEqual(INBOX_REFUSAL_FLOOR_MS);
        }
        looks.push(JSON.stringify([page.notice(), page.root.innerHTML, [...who.entries.values()]]));
        await page.close();
      }
      expect(shapes.size).toBe(1);
      expect(new Set(looks).size).toBe(1);
      expect(JSON.parse(looks[0] ?? '')[0]).toBe(texts.down);
    } finally {
      refusalHooks.floorMs = floorBefore;
    }
  });

  it("TINB2 attack 17 through the script: a visitor whose lead has another channel's conversation sees only the chat's own", async () => {
    const { tenantId, inboxChannelId } = a.t.ids;
    const email = `joined.${run}@${a.t.sentinel}.example.test`;
    const onTest = async (text: string) => {
      const staged = await stageInbound(
        a.t.db,
        { id: inboxChannelId, kind: 'test' },
        {
          ...testMessage({ from: `joined-${run}`, email, text }),
          externalAccountId: `${a.t.sentinel}-test-account`,
        },
        { requestId: 'k1-chat-script' },
      );
      await keep(a, staged.messageId);
      return staged.messageId;
    };
    const before = await onTest('on the test channel first');
    const who = visitor(SHARED);
    const page = await openPage(who, home(a));
    await page.press('.bubble');
    await page.start({ name: 'Joined Example', email });
    const id = await page.write('in the chat');
    await keep(a, id);
    const after = await onTest('on the test channel again');
    // One lead holds both conversations.
    const leads = await asTableOwner(
      tenantId,
      `select count(distinct i.lead_id)::int as leads, count(distinct t.conversation_id)::int as talks
         from tenant.inbox_messages m
         join tenant.inbox_threads t
           on t.tenant_id = m.tenant_id and t.conversation_id = m.conversation_id
         join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
        where m.tenant_id = $1::uuid and m.message_id = any($2::uuid[])`,
      [tenantId, [before, id, after]],
    );
    expect(leads).toEqual([{ leads: 1, talks: 2 }]);
    await page.pass(PAUSE);
    const back = await openPage(who, home(a));
    await back.press('.bubble');
    for (const it of [page, back]) {
      expect(it.lines()).toEqual(['in the chat']);
      for (const text of ['on the test channel', before, after]) {
        expect(it.everything()).not.toContain(text);
      }
    }
  });

  it('files: a file started in A cannot be sent in B, and is still A’s visitor’s to send', async () => {
    const fileRow = async (side: Side, id: string) => {
      const { tenantId } = side.t.ids;
      const [row] = await asTableOwner(
        tenantId,
        'select status, name from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid',
        [tenantId, id],
      );
      return row ?? null;
    };
    // In A the bytes arrive, but the message with the file is lost on its way.
    let lost = true;
    const inA = await openPage(visitor(SHARED), home(a), {
      via: async (sent, go) => {
        if (lost && sent.body.includes('"fileId"')) {
          return { status: 429, headers: { get: () => '1' }, json: async () => null };
        }
        return go();
      },
    });
    await inA.press('.bubble');
    await inA.start({ name: 'Ada Example' });
    await inA.choose('of-a.txt', 'the bytes of A');
    expect(await inA.write('my file for A')).toBe('');
    const started = inA.answers.find(({ text }) => text.includes('"fileId"'));
    const { fileId } = JSON.parse(started?.text ?? '');
    expect(await fileRow(a, fileId)).toEqual({ status: 'uploading', name: 'of-a.txt' });

    // In B the page hands the script A's file in the place of the one it began.
    const who = visitor(SHARED);
    let ofB = '';
    const inB = await openPage(who, home(b), {
      via: async (sent, go) => {
        const answer = await go();
        if (!sent.body.includes('uploadStart')) return answer;
        const body = (await answer.json()) as { fileId: string };
        ofB = body.fileId;
        return { ...answer, json: async () => ({ ...body, fileId }) };
      },
    });
    await inB.press('.bubble');
    await inB.start({ name: 'Ada Example' });
    await inB.choose('of-b.txt', 'the bytes of B');
    await inB.write('a file of A for B');
    const last = inB.requests.filter(({ call }) => call === POST).at(-1);
    expect(JSON.parse(last?.body ?? '')).toEqual({ text: 'a file of A for B', fileId });
    expect(inB.answers.filter(({ call }) => call === POST).at(-1)?.status).toBe(401);
    // A refusal cannot be read by a page, so the visitor is told that nobody knows.
    expect(inB.faults()).toEqual([texts.unknown]);
    const session = await sessionOf(b, [...who.entries.values()].map(tokenOf)[0] as string);
    expect(session).toMatchObject({ pending_files: [ofB], last_message_at: null });
    expect(await fileRow(b, fileId)).toBeNull();
    // A's file is as it was, and goes where it was started.
    expect(await fileRow(a, fileId)).toEqual({ status: 'uploading', name: 'of-a.txt' });
    lost = false;
    await inA.pass(1000);
    await inA.press('.message .state.failed .link:first-of-type');
    expect(inA.answers.filter(({ call }) => call === POST).at(-1)?.status).toBe(200);
    expect(await fileRow(a, fileId)).toMatchObject({ status: 'scanning' });
  });
});
