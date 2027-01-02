// KWS11 (./kws11.mjs): a browser with its jar of cookies, its clock and its pages, in front of the
// real app. A page is the HTML the app sent, in a DOM, with the built script that page names run in
// it. Every request is written down when it leaves, and a reply can be lost, or come late. Time is
// the device's own and passes only when it is told to; what is asked of the server goes on in real
// time meanwhile, and is waited for.
import { AsyncLocalStorage } from 'node:async_hooks';
import { Script } from 'node:vm';
import { Window as DomWindow } from 'happy-dom';
import type { HostKey, Place, Signal } from './kws11-plan.ts';
import type { Tally } from './kws11-tally.ts';

export const ANSWER = '__Host-vs_c';
export const VISITOR = '__Host-vs_v';
const DAY = 86_400_000;

type View = Window & typeof globalThis;

// ---------- time ----------

interface Timer {
  at: number;
  run: () => void;
}
/** The clock of the server; that of the device is `skew` days ahead. */
export class Clock {
  now = Date.now();
  readonly #timers = new Map<number, Timer>();
  #made = 0;
  constructor(readonly skew: number) {}
  get device(): number {
    return this.now + this.skew * DAY;
  }
  set(run: () => void, ms = 0): number {
    this.#made += 1;
    this.#timers.set(this.#made, { at: this.now + Math.max(0, Number(ms) || 0), run });
    return this.#made;
  }
  clear(id: number): void {
    this.#timers.delete(id);
  }
  sleep(ms: number): Promise<void> {
    return new Promise((done) => {
      this.set(done, ms);
    });
  }
  /** Takes the next timer until `end`, and sets the clock to it. */
  next(end: number): Timer | undefined {
    let first: [number, Timer] | undefined;
    for (const one of this.#timers) {
      if (one[1].at <= end && (first === undefined || one[1].at < first[1].at)) first = one;
    }
    if (first === undefined) return undefined;
    this.#timers.delete(first[0]);
    this.now = Math.max(this.now, first[1].at);
    return first[1];
  }
}

// ---------- the device ----------

/** The app, asked in the time of the device that asks. */
export type App = { fetch(request: Request): Response | Promise<Response> };
const scope = new AsyncLocalStorage<Clock>();
/** The clock of the server while it answers a device. */
export const serverNow = (): number => scope.getStore()?.now ?? Date.now();

export interface Sent {
  method: string;
  /** Path and query. */
  path: string;
  body: string;
  cookies: boolean;
  /** The page whose script sent it; null: the browser itself. */
  page: Page | null;
}
/** What becomes of a request. Times in ms of the device's clock. */
export interface Fate {
  /** It reaches the server this much later. */
  late?: number;
  /** Its reply arrives this much later. */
  slow?: number;
  /** The server does its work and the reply never arrives. */
  lost?: boolean;
  /** It reaches the server once more, this much after the first reply; nobody sees the second. */
  again?: number;
}

interface Cookie {
  value: string;
  ends: number;
  httpOnly: boolean;
}

export interface Nature {
  host: HostKey;
  hostname: string;
  place: Place;
  signal: Signal;
  skew: number;
  address: string;
  /** False: a browser from before there were locks. */
  locks?: boolean;
}

/** `Path=/; Secure; SameSite=Lax`, in whatever order, and how long the cookie lives. */
function attributes(line: string): { rest: string; maxAge: number; httpOnly: boolean } {
  const parts = line
    .split(';')
    .slice(1)
    .map((part) => part.trim());
  const age = parts.find((part) => part.startsWith('Max-Age='));
  const rest = parts.filter((part) => part !== age && part !== 'HttpOnly');
  return {
    rest: rest.sort().join('; '),
    maxAge: age === undefined ? Number.NaN : Number(age.slice('Max-Age='.length)),
    httpOnly: parts.includes('HttpOnly'),
  };
}

export class Device {
  readonly clock: Clock;
  readonly jar = new Map<string, Cookie>();
  readonly log: Sent[] = [];
  /** Every visitor's token this browser ever held. */
  readonly tokens = new Set<string>();
  /** Told of each request as it leaves. */
  leaves: (sent: Sent) => void = () => {};
  /** Told of each reply the browser saw, once its cookies are kept. */
  hears: (sent: Sent) => void = () => {};
  /** Decides what becomes of a request; without an answer it goes its way. */
  fate: (sent: Sent) => Fate | undefined = () => undefined;
  #busy = 0;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly app: App,
    readonly tally: Tally,
    readonly nature: Nature,
  ) {
    this.clock = new Clock(nature.skew);
  }

  /** The value of a cookie that has not run out. */
  cookie(name: string): string | undefined {
    const found = this.jar.get(name);
    if (found === undefined) return undefined;
    if (found.ends > this.clock.now) return found.value;
    this.jar.delete(name);
    return undefined;
  }
  cookies(readable = false): string {
    return [...this.jar.keys()]
      .filter((name) => this.cookie(name) !== undefined)
      .filter((name) => !readable || this.jar.get(name)?.httpOnly === false)
      .map((name) => `${name}=${this.jar.get(name)?.value}`)
      .join('; ');
  }
  headers(cookies: string): Headers {
    const { place, signal, address } = this.nature;
    const headers = new Headers({ ...place.forged, 'x-forwarded-for': address });
    if (place.country !== null) headers.set('x-vercel-ip-country', place.country);
    if (place.proxy !== null) headers.set(place.proxy, '198.51.100.7');
    if (signal === 'both' || signal === 'header') headers.set('sec-gpc', '1');
    if (cookies !== '') headers.set('cookie', cookies);
    return headers;
  }
  /** Looks at what the server sets, and keeps it as a browser does. */
  see(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0] ?? '';
      const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
      const { rest, maxAge, httpOnly } = attributes(line);
      const named =
        (name === ANSWER && !httpOnly && /^1\.\d{8}\.(none\.no|(all|stats)\.\w+)$/.test(value)) ||
        (name === VISITOR && httpOnly && (maxAge === 0 || /^[\w-]{43}$/.test(value)));
      const days = maxAge / 86_400;
      const long = name === ANSWER && value.endsWith('.no') ? days === 400 : days === 365;
      const ends = name === VISITOR && maxAge === 0;
      if (!named || !(long || ends) || rest !== 'Path=/; SameSite=Lax; Secure') {
        this.tally.miss('cookies', line.replace(/=[\w-]{43}/, '=<token>'));
      }
      if (name === VISITOR && maxAge > 0) this.tokens.add(value);
      if (maxAge === 0) this.jar.delete(name);
      else this.jar.set(name, { value, httpOnly, ends: this.clock.now + maxAge * 1_000 });
    }
  }

  /** The server's work on a request, which `settle` waits for. */
  async #serve(request: Request): Promise<Response> {
    this.#busy += 1;
    try {
      const response = await scope.run(this.clock, () => this.app.fetch(request));
      if (response.status >= 500) {
        this.tally.miss('broken', `${request.method} ${request.url} gave ${response.status}`);
      }
      return response;
    } finally {
      this.#busy -= 1;
    }
  }
  /** What the product does outside a request, in the time of this device. */
  within<T>(run: () => Promise<T>): Promise<T> {
    return scope.run(this.clock, run);
  }

  /** Asks the app and shows nobody the answer: no cookie is kept and nothing is written down. */
  straight(path: string, init: RequestInit = {}, hostname = this.nature.hostname) {
    const headers = this.headers(this.cookies());
    for (const [name, value] of new Headers(init.headers)) headers.set(name, value);
    if (init.method === 'POST') headers.set('origin', `https://${hostname}`);
    const body = init.body instanceof URLSearchParams ? init.body.toString() : init.body;
    if (init.body instanceof URLSearchParams) {
      headers.set('content-type', 'application/x-www-form-urlencoded');
    }
    return this.#serve(
      new Request(`https://${hostname}${path}`, {
        ...init,
        headers,
        redirect: 'manual',
        ...(body === undefined ? {} : { body }),
      }),
    );
  }

  /** One request of the browser. */
  async request(
    path: string,
    init: {
      method?: string;
      headers?: Record<string, string>;
      body?: URLSearchParams | undefined;
      credentials?: string | undefined;
      signal?: AbortSignal | null | undefined;
    } = {},
    page: Page | null = null,
  ): Promise<Response> {
    const { method = 'GET', body, credentials, signal } = init;
    const cookies = credentials === 'omit' ? '' : this.cookies();
    const headers = this.headers(cookies);
    for (const [name, value] of Object.entries(init.headers ?? {})) headers.set(name, value);
    const url = `https://${this.nature.hostname}`;
    if (method === 'POST') {
      headers.set('origin', url);
      headers.set('content-type', 'application/x-www-form-urlencoded');
    }
    const sent: Sent = {
      method,
      path,
      body: body?.toString() ?? '',
      cookies: cookies !== '',
      page,
    };
    this.log.push(sent);
    this.leaves(sent);
    const fate = this.fate(sent) ?? {};
    const request = new Request(`${url}${path}`, {
      method,
      headers,
      redirect: 'manual',
      ...(body === undefined ? {} : { body: sent.body }),
    });
    const copy = fate.again === undefined ? null : request.clone();
    const work = async (): Promise<Response> => {
      if (fate.late) await this.clock.sleep(fate.late);
      const response = await this.#serve(request);
      if (copy !== null) {
        void this.clock.sleep(fate.again ?? 0).then(() => this.#serve(copy));
      }
      if (fate.slow) await this.clock.sleep(fate.slow);
      if (fate.lost) throw new TypeError('Failed to fetch');
      return response;
    };
    const given = new Promise<never>((_done, fail) => {
      const end = () => fail(new Error('aborted'));
      if (signal?.aborted) end();
      else signal?.addEventListener('abort', end, { once: true });
    });
    // Whoever gave up does not see the reply, nor does the jar.
    const response = await Promise.race([work(), given]);
    this.see(response);
    this.hears(sent);
    return response;
  }

  /** Lets everything run that waits for no time, the server's work included. */
  async settle(): Promise<void> {
    for (let quiet = 0; quiet < 4; quiet += 1) {
      await new Promise((done) => setImmediate(done));
      if (this.#busy > 0) quiet = -1;
    }
  }
  /** Lets so much time pass. */
  async pass(ms: number): Promise<void> {
    const end = this.clock.now + ms;
    for (;;) {
      await this.settle();
      const timer = this.clock.next(end);
      if (timer === undefined) break;
      timer.run();
    }
    this.clock.now = end;
  }

  /** `navigator.locks`: one after the other in all pages, and who waits may give up. */
  readonly locks = {
    request: <T>(_name: string, options: { signal: AbortSignal }, run: () => Promise<T>) => {
      const before = this.#queue;
      const mine = new Promise<T>((done, fail) => {
        let given = false;
        options.signal.addEventListener('abort', () => {
          if (given) return;
          given = true;
          fail(new Error('gave up waiting'));
        });
        void before.then(() => {
          if (given) return;
          given = true;
          run().then(done, fail);
        });
      });
      this.#queue = Promise.all([before, mine.catch(() => {})]);
      return mine;
    },
  };
}

// ---------- a page ----------

const compiled = new Map<string, Script>();
/** The script the page names, as the app sends it. */
async function scriptOf(device: Device, path: string): Promise<Script> {
  let script = compiled.get(path);
  if (script === undefined) {
    const response = await device.straight(path);
    if (response.status !== 200) throw new Error(`${path} gave ${response.status}`);
    script = new Script(await response.text(), { filename: 'site.js' });
    compiled.set(path, script);
  }
  return script;
}

export class Page {
  /** Whether somebody touched the question on this page. */
  touched = false;
  readonly #made: DomWindow;
  readonly view: View;
  readonly page: Document;
  #hidden = false;
  #at = 0;
  readonly #sent: Promise<unknown>[] = [];

  private constructor(
    readonly device: Device,
    html: string,
    path: string,
    referrer: string,
  ) {
    const made = new DomWindow({
      url: `https://${device.nature.hostname}${path}`,
      settings: {
        disableCSSFileLoading: true,
        disableJavaScriptFileLoading: true,
        handleDisabledFileLoadingAsSuccess: true,
        // The built script runs in it, and nothing else does.
        enableJavaScriptEvaluation: true,
        suppressInsecureJavaScriptEnvironmentWarning: true,
        navigation: { disableMainFrameNavigation: true, disableChildPageNavigation: true },
      },
    });
    this.#made = made;
    this.view = made as unknown as View;
    this.page = this.view.document;
    this.page.write(html);
    this.#furnish(referrer);
  }

  /** Puts the browser behind the page: its jar, its clock, its network and its window. */
  #furnish(referrer: string): void {
    const { device, view, page } = this;
    const { clock } = device;
    const fixed = (on: object, name: string, get: () => unknown, set?: (value: unknown) => void) =>
      Object.defineProperty(on, name, { configurable: true, get, set });
    const never = (what: string) => (): never => {
      device.tally.miss('cookies', `the script uses ${what}`);
      throw new Error(`no ${what}`);
    };
    fixed(page, 'cookie', () => device.cookies(true), never('document.cookie to write'));
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore']) {
      fixed(view, name, never(name));
    }
    class DeviceDate extends Date {
      constructor(...args: [] | [number]) {
        super(args.length === 0 ? clock.device : args[0]);
      }
      static override now(): number {
        return clock.device;
      }
    }
    Object.assign(view, {
      Date: DeviceDate,
      setTimeout: (run: () => void, ms?: number) => clock.set(run, ms),
      clearTimeout: (id: number) => clock.clear(id),
      fetch: (path: string, init?: object) => device.request(String(path), init, this),
    });
    // The timer of happy-dom's own would be real.
    Object.assign(view.AbortSignal, {
      timeout: (ms: number) => {
        const ending = new view.AbortController();
        clock.set(() => ending.abort(), ms);
        return ending.signal;
      },
    });
    fixed(page, 'referrer', () => referrer);
    fixed(page, 'hidden', () => this.#hidden);
    fixed(view, 'innerHeight', () => 800);
    fixed(view, 'scrollY', () => this.#at);
    const { navigator } = view;
    const signal = () => device.nature.signal === 'both' || device.nature.signal === 'script';
    fixed(navigator, 'globalPrivacyControl', () => signal() || undefined);
    fixed(navigator, 'locks', () => (device.nature.locks === false ? undefined : device.locks));
    fixed(navigator, 'sendBeacon', () => (path: string, body: URLSearchParams) => {
      // Nobody hears what becomes of it, but for the cookies.
      this.#sent.push(device.request(path, { method: 'POST', body }, this).catch(() => {}));
      return true;
    });
    const main = page.querySelector('#main');
    if (main) {
      main.getBoundingClientRect = () => ({ top: 100 - this.#at, height: 4_000 }) as DOMRect;
    }
    // Every part is in sight from the start.
    fixed(view, 'IntersectionObserver', () => {
      return class {
        #on = true;
        constructor(readonly say: (entries: object[]) => void) {}
        observe(): void {
          clock.set(() => {
            if (this.#on) this.say([{ isIntersecting: true, intersectionRatio: 1 }]);
          }, 10);
        }
        disconnect(): void {
          this.#on = false;
        }
      };
    });
    view.HTMLFormElement.prototype.submit = function submit(this: HTMLFormElement) {
      const fields = [...new view.FormData(this)].map(([name, value]) => [name, String(value)]);
      const body = new URLSearchParams(fields);
      void device.request('/_s/c', { method: 'POST', body, headers: { accept: 'text/html' } });
    };
  }

  /** Goes to an address and starts the script of the page that comes. */
  static async open(device: Device, path: string, referrer: string | null = null): Promise<Page> {
    const response = await device.request(path, { headers: { accept: 'text/html' } });
    if (response.status !== 200) throw new Error(`${path} gave ${response.status}`);
    const html = await response.text();
    const page = new Page(device, html, path, referrer ?? '');
    const address = page.page.querySelector('script[src]')?.getAttribute('src') ?? '';
    const script = await scriptOf(device, address);
    script.runInContext(page.view);
    device.tally.saw('pages');
    return page;
  }

  #fire(on: EventTarget | null, type: string, more: object = {}): void {
    if (on === null) throw new Error(`nothing to ${type}`);
    const event = new this.view.Event(type, { bubbles: true, cancelable: true });
    for (const [name, value] of Object.entries(more)) {
      Object.defineProperty(event, name, { value });
    }
    on.dispatchEvent(event);
  }
  #question(): HTMLElement {
    const found = this.page.querySelector<HTMLElement>('[data-module="visits"]');
    if (found === null) throw new Error('the page has no question');
    return found;
  }
  /** Whether the question is there. */
  get asks(): boolean {
    return !this.#question().hidden;
  }
  /** Whether the page says that the answer could not be saved. */
  get saysLater(): boolean {
    const later = this.page.querySelector<HTMLElement>('[data-say="later"]');
    return this.asks && later?.hidden === false;
  }
  get version(): string {
    return this.page.body.dataset.version ?? '';
  }
  get key(): string {
    return this.page.body.dataset.page ?? '';
  }

  /** Touches the question, which the link in the footer brings when it is not there. */
  touch(): void {
    this.touched = true;
    if (!this.asks) this.page.querySelector<HTMLElement>('#visits-link')?.click();
    this.#fire(this.page.querySelector('#visits-title'), 'pointerdown');
  }
  /** Answers by hand. */
  press(what: 'all' | 'stats' | 'none' | 'ads' | 'neither'): void {
    this.touch();
    const box = (name: string, on: boolean) => {
      const found = this.page.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      if (found) found.checked = on;
    };
    box('stats', what === 'stats');
    box('ads', what === 'ads');
    const button = what === 'all' || what === 'none' ? what : 'chosen';
    this.#question().querySelector<HTMLElement>(`button[value="${button}"]`)?.click();
  }
  /** Reads on: scrolls, follows a link to mail, so that something waits to be told. */
  read(): void {
    this.#at = Math.min(3_300, this.#at + 1_200);
    this.#fire(this.page, 'scroll');
    this.#fire(this.view, 'scroll');
    const link = this.page.querySelector('#main a[href^="mailto:"], #main a[href^="tel:"]');
    if (link) this.#fire(link, 'click', { button: 0 });
  }
  /** Goes to another tab, or leaves: what waits is told now. */
  hide(hidden = true): void {
    this.#hidden = hidden;
    this.#fire(this.page, 'visibilitychange');
  }
  leave(): void {
    this.hide();
    this.#fire(this.view, 'pagehide');
  }
  /** Comes back from the browser's memory. */
  comeBack(): void {
    this.#hidden = false;
    this.touched = false;
    this.#fire(this.view, 'pageshow', { persisted: true });
  }
  async close(): Promise<void> {
    await Promise.all(this.#sent);
    await this.#made.happyDOM.close();
  }
}
