// A browser for the tests of the question and of what is told (TWS3S08): tabs with a real page of an
// example site, one jar of cookies, one set of locks, and a server that answers as
// packages/server/src/sites/consent/routes.ts, visits/route.ts and the door do. Every request is
// written down. The script can write no cookie and open no storage: that throws.
import { Window } from 'happy-dom';
import { vi } from 'vitest';
import { visits } from '../../src/client/consent.ts';
import type { PageWindow } from '../../src/client/visit.ts';
import { ANSWER_COOKIE, VISITOR_COOKIE } from '../../src/client/words.ts';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { renderPage, type SiteDoc } from '../../src/index.ts';
import { testBase } from '../render/read.ts';

export const HOST = 'site.example.test';
export const VERSION = '0190a5b0-7c3e-7000-8000-000000000001';
/** Where the clock of the tests stands. */
export const NOW = Date.UTC(2027, 0, 1, 12);
export const TODAY = '20270101';

export interface Sent {
  method: string;
  address: string;
  body: string;
  credentials: string;
  keepalive: boolean;
  /** `sendBeacon`, not `fetch`. */
  beacon: boolean;
}

/** Lets everything run that waits for no time. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await new Promise((done) => setImmediate(done));
}
export async function pass(ms: number): Promise<void> {
  await settle();
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}

/** What a browser shares between its tabs, and the server behind it. */
export class Browser {
  cookies = new Map<string, string>();
  /** `navigator.globalPrivacyControl`, and with it the header unless `silent`. */
  signal = false;
  /** Only scripts see the signal, as an extension may have it: no header tells the server. */
  silent = false;
  /** What `where` says; `ask` and `track` also say what the law here is. */
  where = 'ask';
  /** Takes the place of the server's answer to a request, or adds a wait before it. */
  instead: ((sent: Sent) => Promise<Response | undefined> | Response | undefined) | undefined;
  /** Every request in order; `where` and tickets too. */
  log: Sent[] = [];
  visitors = new Set<string>();
  locks: boolean;
  private tickets = new Map<string, { door: string; at: number; words?: string; first?: string }>();
  private made = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(nature: { signal?: boolean; where?: string; locks?: boolean; cookie?: string } = {}) {
    this.signal = nature.signal ?? false;
    this.where = nature.where ?? 'ask';
    this.locks = nature.locks ?? true;
    if (nature.cookie !== undefined) this.hold(nature.cookie);
  }
  /** Puts an answer into the jar, with a visitor when it is a yes. */
  hold(answer: string): void {
    this.cookies.set(ANSWER_COOKIE, answer);
    if (answer.endsWith('.no')) this.cookies.delete(VISITOR_COOKIE);
    else if (!this.cookies.has(VISITOR_COOKIE)) this.cookies.set(VISITOR_COOKIE, this.visitor());
  }
  get answer(): string | undefined {
    return this.cookies.get(ANSWER_COOKIE);
  }
  /** Method and address, of everything but what is told of a visit. */
  get asked(): string[] {
    return this.log
      .filter(({ address }) => address !== '/_s/v')
      .map(({ method, address }) => `${method} ${address.replace(/&.*/, '')}`);
  }
  /** What was told, message by message. */
  get told(): string[] {
    return this.log.filter(({ address }) => address === '/_s/v').map(({ body }) => body);
  }
  /** The events told, in order. */
  get events(): string[] {
    return this.told.flatMap((body) => new URLSearchParams(body).getAll('e'));
  }
  private visitor(): string {
    this.made += 1;
    const token = `visitor-${this.made}`;
    this.visitors.add(token);
    return token;
  }
  private refuse(): void {
    this.visitors.delete(this.cookies.get(VISITOR_COOKIE) ?? '');
  }

  /** What the server answers, and the cookies its reply sets when it arrives. */
  private serve({ method, address, body }: Sent): { response: Response; set?: string } {
    const url = new URL(address, `https://${HOST}`);
    const json = (value: object, status = 200, headers = {}): Response =>
      Response.json(value, { status, headers });
    if (url.pathname === '/_s/where') return { response: json({ do: this.where }) };
    if (url.pathname === '/_s/ticket') {
      return { response: json({ ticket: this.ticket(url.searchParams.get('for') ?? '') }) };
    }
    if (url.pathname === '/_s/v') return { response: new Response(null, { status: 204 }) };
    if (url.pathname !== '/_s/c' || method !== 'POST')
      throw new Error(`no such address ${address}`);

    const sent = new URLSearchParams(body);
    const what = sent.get('what');
    const token = this.cookies.get(VISITOR_COOKIE);
    const automatic = url.searchParams.get('for') === 'unasked';
    const rule = automatic ? 'unasked' : token === undefined ? 'consent' : 'consent-back';
    const ticket = this.tickets.get(sent.get('_ticket') ?? '');
    for (const name of ['_ticket', '_version', '_page', '_section']) sent.delete(name);
    const words = sent.toString();
    const young = ticket !== undefined && Date.now() - ticket.at < 2_000 && !automatic;
    if (ticket?.door !== rule || young || (ticket.words ?? words) !== words) {
      const again = { code: 'confirm', ticket: this.ticket(rule), repeat: false };
      return { response: json(again, 200, { 'x-door': 'confirm' }) };
    }
    ticket.words = words;
    const chosen = sent.get('stats') !== '1' ? 'none' : sent.get('ads') === '1' ? 'all' : 'stats';
    const wish = what === 'chosen' ? chosen : what === 'unasked' ? 'all' : what;
    const refusal = { response: json({ do: 'quiet' }), set: `1.${TODAY}.none.no` };
    const header = this.signal && !this.silent;
    if (wish === 'none' || (automatic && header)) {
      this.refuse();
      return refusal;
    }
    if (automatic && this.where !== 'track') return { response: json({ do: 'ask' }, 409) };
    if (token !== undefined && !this.visitors.has(token)) return refusal;
    const over = header || sent.get('signal') === '1';
    const basis = automatic ? 'unasked' : over ? 'over' : 'yes';
    ticket.first ??= token ?? this.visitor();
    return { response: json({ do: 'track' }), set: `1.${TODAY}.${wish}.${basis} ${ticket.first}` };
  }
  private ticket(door: string): string {
    this.made += 1;
    const text = `${door}-${this.made}`;
    this.tickets.set(text, { door, at: Date.now() });
    return text;
  }
  /** One request of a tab, its cookies set when the reply is there. */
  async request(sent: Sent): Promise<Response> {
    this.log.push(sent);
    const other = await this.instead?.(sent);
    if (other !== undefined) return other;
    const { response, set } = this.serve(sent);
    if (set !== undefined) this.keep(set);
    return response;
  }
  /** As `request`, the server's work done and the reply lost. */
  lose(sent: Sent): never {
    this.serve(sent);
    throw new TypeError('Failed to fetch');
  }
  private keep(set: string): void {
    const [answer = '', token] = set.split(' ');
    this.cookies.set(ANSWER_COOKIE, answer);
    if (token === undefined) this.cookies.delete(VISITOR_COOKIE);
    else this.cookies.set(VISITOR_COOKIE, token);
  }
  /** `navigator.locks` of every tab: one after the other. */
  lock = {
    request: <T>(_name: string, _options: object, run: () => Promise<T>): Promise<T> => {
      const next = this.queue.then(run);
      this.queue = next.catch(() => {});
      return next;
    },
  };
}

/** An observer a test speaks for. */
class Watcher {
  section: Element | undefined;
  constructor(
    readonly say: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void,
    readonly options: { threshold: number },
  ) {}
  observe(section: Element): void {
    this.section = section;
  }
  disconnect(): void {
    this.section = undefined;
  }
}

const doc = EXAMPLE_SITES.find(({ key }) => key === 'consultancy')?.doc as SiteDoc;
const HTML = renderPage({
  doc,
  pageKey: 'home',
  language: doc.languages[0] as string,
  data: {},
  base: testBase({
    visits: 'on',
    version: VERSION,
    page: (key, language) => `https://${HOST}/${language}/${key}`,
  }),
});

export interface Nature {
  /** Path and query. */
  path?: string;
  referrer?: string;
  html?: string;
  /** Before the script starts. */
  prepare?: (view: PageWindow) => void;
  /** False: the browser has none. */
  beacons?: boolean;
  observers?: boolean;
  hidden?: boolean;
}

/** One tab with a page of the site on which the script has started. */
export class Tab {
  readonly view: PageWindow;
  readonly page: Document;
  readonly watchers: Watcher[] = [];
  /** The forms sent the ordinary way. */
  readonly plain: string[] = [];
  /** What the window shows: the height of the window, of `main`, and how far it is scrolled. */
  readonly size = { window: 800, main: 4_000, at: 0 };
  hidden: boolean;

  constructor(
    readonly browser: Browser,
    nature: Nature = {},
  ) {
    const made = new Window({
      url: `https://${HOST}${nature.path ?? '/'}`,
      settings: {
        disableCSSFileLoading: true,
        handleDisabledFileLoadingAsSuccess: true,
        navigation: { disableMainFrameNavigation: true, disableChildPageNavigation: true },
      },
    });
    const view = made as unknown as PageWindow;
    this.view = view;
    this.page = view.document;
    this.hidden = nature.hidden ?? false;
    this.page.write(nature.html ?? HTML);
    const fixed = (on: object, name: string, get: () => unknown) =>
      Object.defineProperty(on, name, { configurable: true, get });
    const never = (name: string) => () => {
      throw new Error(`the script uses ${name}`);
    };
    Object.defineProperty(this.page, 'cookie', {
      get: () =>
        [...browser.cookies]
          .filter(([name]) => name === ANSWER_COOKIE)
          .map((c) => c.join('='))
          .join('; '),
      set: never('document.cookie to write'),
    });
    fixed(view, 'localStorage', never('localStorage'));
    fixed(view, 'sessionStorage', never('sessionStorage'));
    fixed(view, 'indexedDB', never('indexedDB'));
    fixed(this.page, 'referrer', () => nature.referrer ?? '');
    fixed(this.page, 'hidden', () => this.hidden);
    fixed(view, 'innerHeight', () => this.size.window);
    fixed(view, 'scrollY', () => this.size.at);
    fixed(view.navigator, 'globalPrivacyControl', () => browser.signal || undefined);
    fixed(view.navigator, 'locks', () => (browser.locks ? browser.lock : undefined));
    fixed(view.navigator, 'sendBeacon', () =>
      nature.beacons === false
        ? undefined
        : (address: string, body: URLSearchParams) => {
            // Nobody hears what becomes of it.
            browser.request(this.sent(address, { method: 'POST', body }, true)).catch(() => {});
            return true;
          },
    );
    fixed(view, 'IntersectionObserver', () =>
      nature.observers === false ? undefined : this.Watcher,
    );
    const main = this.page.querySelector('#main');
    if (main) {
      main.getBoundingClientRect = () =>
        ({ top: 100 - this.size.at, height: this.size.main }) as DOMRect;
    }
    view.fetch = (async (input: string, init: RequestInit = {}) =>
      browser.request(this.sent(input, init, false))) as typeof fetch;
    const { plain } = this;
    view.HTMLFormElement.prototype.submit = function submit(this: HTMLFormElement) {
      const fields = [...new view.FormData(this)].map(([name, value]) => [name, String(value)]);
      plain.push(new URLSearchParams(fields).toString());
    };
    nature.prepare?.(view);
    const question = this.page.querySelector<HTMLElement>('[data-module="visits"]');
    if (question) visits(question);
  }

  private Watcher = ((tab) =>
    class extends Watcher {
      constructor(...args: ConstructorParameters<typeof Watcher>) {
        super(...args);
        tab.watchers.push(this);
      }
    })(this);

  private sent(address: string, init: RequestInit, beacon: boolean): Sent {
    return {
      method: init.method ?? 'GET',
      address: String(address),
      body: init.body === undefined ? '' : String(init.body),
      credentials: init.credentials ?? 'same-origin',
      keepalive: init.keepalive ?? false,
      beacon,
    };
  }

  $<T extends HTMLElement = HTMLElement>(selector: string): T {
    const found = this.page.querySelector<T>(selector);
    if (found === null) throw new Error(`nothing is ${selector}`);
    return found;
  }
  get question(): HTMLElement {
    return this.$('[data-module="visits"]');
  }
  /** Whether the question is there, and which of its sentences. */
  get visible(): string[] | null {
    if (this.question.hidden) return null;
    return [...this.question.querySelectorAll<HTMLElement>('[data-say]')]
      .filter((sentence) => !sentence.hidden)
      .map((sentence) => sentence.dataset.say ?? '');
  }
  event(type: string, init: object = {}): Event {
    const event = new this.view.Event(type, { bubbles: true, cancelable: true });
    for (const [name, value] of Object.entries(init)) {
      Object.defineProperty(event, name, { value });
    }
    return event;
  }
  fire(on: string | EventTarget, type: string, init: object = {}): void {
    (typeof on === 'string' ? this.$(on) : on).dispatchEvent(this.event(type, init));
  }
  /** Touches the question: its ticket is fetched. */
  touch(): void {
    this.fire('#visits-title', 'pointerdown');
  }
  /** Presses a button of the question: `all`, `none` or `chosen`. */
  press(what: string): void {
    this.$(`[data-module="visits"] button[value="${what}"]`).click();
  }
  openByLink(): void {
    this.$('#visits-link').click();
  }
  tick(box: 'stats' | 'ads', on = true): void {
    this.$<HTMLInputElement>(`input[name="${box}"]`).checked = on;
  }
  hide(hidden = true): void {
    this.hidden = hidden;
    this.fire(this.page, 'visibilitychange');
  }
  /** Back from the browser's memory. */
  comeBack(): void {
    this.hidden = false;
    this.fire(this.view, 'pageshow', { persisted: true });
  }
  async scrollTo(at: number): Promise<void> {
    this.size.at = at;
    this.fire(this.page, 'scroll');
    await pass(200);
  }
  /** Says how much of a section is visible, to whoever watches it now. */
  sees(id: string, ratio: number): void {
    for (const watcher of this.watchers) {
      if (watcher.section?.id !== `s-${id}`) continue;
      watcher.say([
        { isIntersecting: ratio >= watcher.options.threshold, intersectionRatio: ratio },
      ]);
    }
  }
}
