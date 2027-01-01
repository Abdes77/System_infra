// What the script tells of a visit (track TWS3; autobuild/SPEC.md "Contracts of this track", Q45.305,
// Q45.311): the page and version shown, where the visitor came from, which parts were seen, how far
// the page was read, which links were followed, which forms were begun and sent. Only ids the
// document has, places and the closed words of `SiteEvent`; never a text of the page, a value or the
// name of a field. Whether anything may be told is asked again before every message (`allowed`), and
// nothing is watched before the first yes.
import { type Answer, BEACON } from './words.ts';

/** The window a page runs in. Everything of the browser is taken from it, never from a global. */
export type PageWindow = Window & typeof globalThis;

const ADDRESS = '/_s/v';
/** So many events wait at most. */
const WAITING = 20;
/** How long a part has to be visible. */
const SEEN_MS = 1_000;
/** The most a source may take in a message: the server lets 8 kB in. */
const SOURCE_MAX = 6_000;
/** The question and the link to it: what is done there is no part of a visit. */
const OWN = '[data-module="visits"], #visits-link';

/** Where the visitor came from: null from another page of this host. */
function referrerOf({ document, location }: PageWindow): { url?: URL } | null {
  try {
    const url = new URL(document.referrer);
    if (url.host === location.host) return null;
    return /^https?:$/.test(url.protocol) ? { url } : {};
  } catch {
    return {};
  }
}

/**
 * The fields `from` and `ref`. Without advertising the address of this page is its path and its
 * `utm_*` values, and of the referring one only the host is said.
 */
export function sourceOf(view: PageWindow, advertising: boolean): URLSearchParams {
  const { pathname, search } = view.location;
  const url = referrerOf(view)?.url;
  const campaign = new URLSearchParams(
    [...new URLSearchParams(search)].filter(([name]) => /^utm_\w{1,40}$/i.test(name)),
  ).toString();
  const tries = [
    [campaign === '' ? pathname : `${pathname}?${campaign}`, url?.origin],
    [pathname, url?.origin],
  ];
  if (advertising) tries.unshift([pathname + search, url?.href]);
  for (const [from = '', ref] of tries) {
    const source = new URLSearchParams({ from });
    if (ref !== undefined) source.set('ref', ref);
    if (source.toString().length <= SOURCE_MAX) return source;
  }
  return new URLSearchParams();
}

export interface Teller {
  /** Begins, unless it is telling. `view`: this is a new view; else it goes on where it stopped. */
  start(view: boolean): void;
  /** Throws away what waits and is silent. Gives whether it was telling. */
  stop(): boolean;
}

export function teller(
  view: PageWindow,
  options: {
    version: string;
    page: string;
    /** The answer that allows to tell at this moment, or null. */
    allowed(): Answer | null;
    /** The server wants the question asked; the teller has stopped. */
    asked(): void;
  },
): Teller {
  const { document, navigator, location } = view;
  const main = document.querySelector('#main');
  const sections = [...document.querySelectorAll<HTMLElement>('#main > section[id^="s-"]')];
  const sectionOf = (target: EventTarget | null) =>
    sections.find((section) => section.contains(target as Node | null));
  const idOf = (section: HTMLElement): string => section.id.slice(2);

  let active = false;
  let listening = false;
  /** Raised by each start and stop: the reply to an earlier message then says nothing any more. */
  let run = 0;
  let arrived = referrerOf(view) !== null;
  const waiting: string[] = [];
  /** What is told once in a view. */
  const told = new Set<string>();
  let unwatch: (() => void)[] = [];
  let measuring: ReturnType<typeof setTimeout> | undefined;

  const unwatchAll = (): void => {
    for (const end of unwatch) end();
    unwatch = [];
  };
  const stop = (): boolean => {
    const was = active;
    active = false;
    run += 1;
    // Never told, so it may be told when the same view goes on.
    for (const event of waiting.splice(0)) told.delete(event);
    unwatchAll();
    clearTimeout(measuring);
    measuring = undefined;
    return was;
  };
  const message = (events: readonly string[]): URLSearchParams => {
    const body = new URLSearchParams({ v: options.version, p: options.page });
    for (const event of events) body.append('e', event);
    return body;
  };

  const flush = (): void => {
    if (waiting.length === 0) return;
    if (options.allowed() === null) {
      stop();
      return;
    }
    const body = message(waiting.splice(0));
    // A browser without it tells less.
    navigator.sendBeacon?.(ADDRESS, body);
  };
  const tell = (event: string): void => {
    waiting.push(event);
    if (waiting.length >= WAITING) flush();
  };
  const once = (event: string): void => {
    if (!active || told.has(event)) return;
    told.add(event);
    tell(event);
  };

  const tellView = async (answer: Answer): Promise<void> => {
    const mine = run;
    const body = message(['view']);
    const source = arrived;
    if (source) {
      for (const [name, value] of sourceOf(view, answer.what === 'all')) body.append(name, value);
    }
    arrived = false;
    try {
      const response = await view.fetch(ADDRESS, { method: 'POST', body, keepalive: true });
      if (response.status !== 200 || (await response.json()).do !== 'ask' || mine !== run) return;
    } catch {
      return;
    }
    stop();
    // Nothing was kept of this view: after a yes the next one says where the visitor came from.
    arrived = source;
    options.asked();
  };

  /** Each part that was not seen yet, until half of it, or of the window, is filled by it. */
  const watch = (): void => {
    unwatchAll();
    const Observer = view.IntersectionObserver;
    if (Observer === undefined) return;
    for (const section of sections) {
      const event = `seen:${idOf(section)}`;
      if (told.has(event)) continue;
      const least = Math.min(0.5, view.innerHeight / 2 / section.offsetHeight || 0.5);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const observer = new Observer(
        (entries) => {
          clearTimeout(timer);
          const now = entries[entries.length - 1];
          // Some browsers also say "intersecting" of less than the threshold.
          if (!now?.isIntersecting || now.intersectionRatio < least - 0.01) return;
          timer = setTimeout(() => {
            observer.disconnect();
            once(event);
          }, SEEN_MS);
        },
        { threshold: least },
      );
      observer.observe(section);
      unwatch.push(() => {
        observer.disconnect();
        clearTimeout(timer);
      });
    }
  };
  const measure = (): void => {
    measuring = undefined;
    if (main === null || told.has('depth:100')) return;
    const { top, height } = main.getBoundingClientRect();
    const window = view.innerHeight;
    // A pixel more: heights have fractions, places of scrolling often not.
    const read = height <= window ? 1 : (window - top + 1) / height;
    for (const part of [25, 50, 75, 100]) if (read >= part / 100) once(`depth:${part}`);
  };
  /** Looks at what is visible; a page in the background is not looked at. */
  const look = (): void => {
    if (!active || document.hidden) return;
    measure();
    if (active) watch();
  };
  const leave = (): void => {
    unwatchAll();
    if (measuring !== undefined) {
      clearTimeout(measuring);
      measure();
    }
    flush();
  };

  const clicked = (event: MouseEvent): void => {
    // The middle button opens a link too; the right one a menu.
    if (!active || event.button > 1) return;
    const link = (event.target as Partial<Element>).closest?.('a[href]') as
      | HTMLAnchorElement
      | null
      | undefined;
    if (!link || link.closest(OWN) !== null) return;
    const section = sectionOf(link);
    const links = [...(section ?? document).querySelectorAll('a[href]')].filter(
      (one) => section !== undefined || (!sectionOf(one) && one.closest(OWN) === null),
    );
    const place = links.indexOf(link) + 1;
    const { protocol, host, href } = link;
    let to = host === location.host ? 'page' : 'web';
    if (protocol === 'mailto:') to = 'mail';
    if (protocol === 'tel:') to = 'phone';
    if (place <= BEACON.link) tell(`click:${section ? idOf(section) : '-'}.${place}.${to}`);
    const stays = href.split('#')[0] === location.href.split('#')[0];
    if (!stays && (to === 'page' || to === 'web')) flush();
  };

  const listen = (): void => {
    if (listening) return;
    listening = true;
    // While they are captured: no part that stops an event keeps it from here.
    const early = { capture: true, passive: true };
    document.addEventListener('click', clicked, early);
    document.addEventListener('auxclick', clicked, early);
    document.addEventListener(
      'input',
      ({ target }) => {
        const section = sectionOf(target);
        if (section && (target as Element).closest('form')) once(`form:${idOf(section)}`);
      },
      early,
    );
    document.addEventListener(
      'submit',
      ({ target }) => {
        const section = sectionOf(target);
        if (section) once(`sent:${idOf(section)}`);
      },
      early,
    );
    view.addEventListener(
      'scroll',
      () => {
        if (active) measuring ??= setTimeout(measure, 200);
      },
      { passive: true },
    );
    let resized: ReturnType<typeof setTimeout> | undefined;
    view.addEventListener('resize', () => {
      clearTimeout(resized);
      resized = setTimeout(look, 300);
    });
    document.addEventListener('visibilitychange', () => (document.hidden ? leave() : look()));
    // Older browsers leave a page without saying that it is hidden.
    view.addEventListener('pagehide', leave);
  };

  return {
    stop,
    start(isView) {
      if (active) return;
      const answer = options.allowed();
      if (answer === null) return;
      active = true;
      run += 1;
      if (isView) {
        told.clear();
        void tellView(answer);
      }
      listen();
      look();
    },
  };
}
