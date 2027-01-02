// The question on visits (track TWS3; autobuild/SPEC.md "Contracts of this track", Q45.302, Q45.303,
// Q45.314): whether this page may tell of a visit, the question where the law asks, and the answer. It
// starts on the hidden section of `render/consent.tsx`, which holds every word it can show.
//
// Nothing is kept in the browser but by the server's cookies, and nothing is read but the answer's
// cookie, the language of the page and the browser's refusal signal. Before somebody touches the
// question the only request is `GET /_s/where`, without cookies. What an answer of the server, or a
// wait, was about may be over when it arrives: the cookie and the signal are read again each time.
import { type DoorAnswer, type DoorClient, doorClient } from './ticket.ts';
import { type PageWindow, sourceOf, teller } from './visit.ts';
import {
  ANSWER_SECTION,
  type Answer,
  readAnswer,
  type Standing,
  standing,
  writeAnswer,
} from './words.ts';

const WHERE = '/_s/where';
const ADDRESS = '/_s/c';
/** One name for all tabs of a site: their answers go one after the other. */
const LOCK = 'visits';
/** The longest an answer waits for those of other tabs, one of which may be asleep. */
const LOCK_MS = 30_000;
/** The longest an answer waits for the server. */
const SEND_MS = 20_000;

type Door = 'consent' | 'consent-back' | 'unasked';
/** What the person wishes, as the answer's cookie says it. */
type Wish = Answer['what'];

/** `AbortSignal.timeout`, which is younger than the locks. */
function after(ms: number): AbortSignal {
  const ending = new AbortController();
  setTimeout(() => ending.abort(), ms);
  return ending.signal;
}

const today = (): string => new Date().toISOString().slice(0, 10).replace(/-/g, '');

/** What the server says to do, or undefined when it says nothing of the kind. */
async function toDo(answer: DoorAnswer): Promise<string | undefined> {
  return answer.state === 'answered' ? (await answer.response.json()).do : undefined;
}

/** Whether the browser asks websites not to track its owner, as scripts see it. */
const signalOf = (view: Window): boolean =>
  (view.navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;

/**
 * Says with a form that goes the ordinary way that the signal was seen: the server may not hear of it,
 * and the next page would take a yes back. It marks a yes by hand and nothing else.
 */
function tellSignal(form: HTMLFormElement): void {
  const page = form.ownerDocument;
  if (!page.defaultView || !signalOf(page.defaultView)) return;
  // The door's question brings the field along.
  if (form.querySelector('input[name="signal"]') !== null) return;
  const input = page.createElement('input');
  input.type = 'hidden';
  input.name = 'signal';
  input.value = '1';
  form.append(input);
}

/** The page `/_s/c`: its forms are sent by the browser, this only adds the signal to them. */
export function answers(element: HTMLElement): void {
  element.addEventListener('submit', ({ target }) => tellSignal(target as HTMLFormElement));
}

export function visits(section: HTMLElement): void {
  const page = section.ownerDocument;
  const view = page.defaultView as PageWindow | null;
  const { version, page: key } = page.body.dataset;
  // Without them no answer and no visit has a place; the footer link stays an ordinary one.
  if (view === null || !version || !key) return;
  const link = page.querySelector<HTMLElement>('#visits-link');

  // ---------- what may be told ----------

  /** What `where` said to this view of the page. */
  let here: string | undefined;
  /** Raised by each answer and each new view: what was begun before it is over. */
  let turn = 0;

  const read = (): { answer: Answer | null; signal: boolean; now: Standing } => {
    const answer = readAnswer(page.cookie);
    const signal = signalOf(view);
    return { answer, signal, now: standing(answer, today(), signal) };
  };
  /** Whether the signal takes back what the cookie holds: all but a yes given by hand over it. */
  const overruled = (): boolean => {
    const { answer, signal } = read();
    return signal && (answer?.basis === 'yes' || answer?.basis === 'unasked');
  };
  const allowed = (): Answer | null => {
    const { answer, now } = read();
    if (now !== 'track' || (answer?.basis === 'unasked' && here !== 'track')) return null;
    return answer;
  };
  const visit = teller(view, {
    version,
    page: key,
    allowed,
    asked: () => {
      here = 'ask';
      // Another tab may have answered since the view was told.
      void go();
    },
  });

  // ---------- sending ----------

  /** Asked before every sending, also one that `doorClient` repeats by itself. */
  let holds = (): boolean => true;
  const clients = new Map<Door, DoorClient>();
  const clientOf = (door: Door): DoorClient => {
    let client = clients.get(door);
    if (client === undefined) {
      const automatic = door === 'unasked';
      client = doorClient({
        action: automatic ? `${ADDRESS}?for=unasked` : ADDRESS,
        door,
        place: { versionId: version, pageKey: key, sectionId: ANSWER_SECTION },
        fetch: async (input, init) => {
          if (init?.method !== 'POST') return view.fetch(input, init);
          if (!holds()) throw new Error('the answer is out of date');
          return view.fetch(input, { ...init, keepalive: true, signal: after(SEND_MS) });
        },
        // This door alone takes a ticket at once.
        ...(automatic ? { wait: async () => {} } : {}),
      });
      clients.set(door, client);
    }
    return client;
  };
  const doorNow = (): Door => {
    const answer = readAnswer(page.cookie);
    return answer === null || answer.what === 'none' ? 'consent' : 'consent-back';
  };

  let last: Promise<unknown> = Promise.resolve();
  /** One after the other: in this page always, among the tabs where the browser has locks. */
  const inTurn = <T>(send: () => Promise<T>): Promise<T> => {
    const { locks } = view.navigator as { locks?: LockManager };
    const next = last.then(async () =>
      locks ? await locks.request(LOCK, { signal: after(LOCK_MS) }, send) : await send(),
    );
    last = next.catch(() => {});
    return next;
  };

  /** Whether nothing was typed and the first screen never left. */
  let fresh = true;
  const scrolled = (): void => {
    if (fresh && view.scrollY > view.innerHeight) fresh = false;
  };
  view.addEventListener('scroll', scrolled, { passive: true });
  page.addEventListener(
    'input',
    ({ target }) => {
      if (!section.contains(target as Node)) fresh = false;
    },
    true,
  );
  /** The fields of an answer. A refusal says nothing of the visit. */
  const fieldsOf = (what: string, wish: Wish): URLSearchParams => {
    const values = new URLSearchParams({ what, language: page.documentElement.lang, _more: '' });
    if (wish === 'none') return values;
    scrolled();
    if (fresh) values.set('fresh', '1');
    for (const [name, value] of sourceOf(view, wish === 'all')) values.set(name, value);
    return values;
  };

  // ---------- the section ----------

  /** Whether the question is there by itself (`asked`) or by the link in the footer. */
  let shown: 'asked' | 'opened' | undefined;
  let touched = false;
  /** Who gets the focus back. */
  let back: HTMLElement | null = null;
  /** The answer that is being saved. */
  let saving: string | undefined;

  const say = (what?: 'saving' | 'later'): void => {
    const { signal, now } = read();
    for (const sentence of section.querySelectorAll<HTMLElement>('[data-say]')) {
      const { say: name } = sentence.dataset;
      sentence.hidden = name === 'signal' ? !signal || now === 'track' : name !== what;
      // On a low window the section is scrolled, and this stands at its end.
      if (name === what) sentence.scrollIntoView?.({ block: 'nearest' });
    }
  };
  /** Ticks what a person allowed and still holds, never "not asked" nor what a browser remembers. */
  const tick = (): void => {
    const { answer, now } = read();
    const given = now === 'track' && answer?.basis !== 'unasked' ? answer?.what : undefined;
    for (const box of section.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      box.checked = given === 'all' || (given === 'stats' && box.name === 'stats');
    }
    const choice = section.querySelector('details');
    if (choice) choice.open = given !== undefined;
  };
  const show = (how: 'asked' | 'opened' = 'asked'): void => {
    if (shown === undefined) {
      touched = false;
      back = null;
      tick();
      say(saving === undefined ? undefined : 'saving');
    }
    if (shown !== 'opened') shown = how;
    section.hidden = false;
  };
  const close = (): void => {
    if (shown === undefined) return;
    const { activeElement } = page;
    const inside = activeElement === page.body || section.contains(activeElement);
    shown = undefined;
    section.hidden = true;
    if (inside) back?.focus();
  };
  const touch = (): void => {
    if (shown === undefined || touched) return;
    touched = true;
    clientOf(doorNow()).touch();
  };

  section.addEventListener('pointerdown', touch);
  section.addEventListener('pointermove', touch);
  section.addEventListener('focusin', (event) => {
    const from = event.relatedTarget as HTMLElement | null;
    if (from !== null && !section.contains(from)) back ??= from;
    touch();
  });
  page.addEventListener('keydown', ({ key: pressed, target }) => {
    const ours = target === page.body || section.contains(target as Node);
    if (pressed === 'Escape' && ours) close();
  });
  link?.addEventListener('click', (event) => {
    // Another tab or window was asked for: there it is a page of its own.
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    show('opened');
    back = link;
    section.querySelector('h2')?.focus();
    touch();
  });

  // ---------- an answer by hand ----------

  /** An answer without a reply: the same words go out again, so that they are stored once. */
  let tried: { name: string; values: URLSearchParams } | undefined;
  /** The last answer the server took, and the cookie set by it: pressed twice it is sent once. */
  let done: { name: string; cookie: string | null; said: string | undefined } | undefined;
  /** Telling stopped for an answer; after a yes it goes on in the same view. */
  let paused = false;

  const answer = async (form: HTMLFormElement, what: string): Promise<void> => {
    // The server may not hear of the signal: an extension can set it for scripts alone. A yes says
    // itself that it was given in spite of it, else the next page would take it back.
    const over = read().signal;
    const ticked = (name: string): boolean =>
      what === 'chosen' &&
      form.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.checked === true;
    const stats = ticked('stats');
    const ads = ticked('ads');
    // Advertising without statistics counts as neither.
    const some = ads ? 'all' : 'stats';
    const wish: Wish = what === 'all' ? 'all' : stats ? some : 'none';
    const name = [what, stats, ads, over].join();
    // Still on its way, and another tab may have answered since this was pressed first: then the
    // second press is the last word, and goes behind that one.
    const again = saving === name;
    saving = name;
    turn += 1;
    const mine = turn;
    if (tried?.name !== name) {
      const values = fieldsOf(what, wish);
      if (stats) values.set('stats', '1');
      if (ads) values.set('ads', '1');
      if (over && wish !== 'none') values.set('signal', '1');
      tried = { name, values };
    }
    const { values } = tried;
    const may = allowed() !== null;
    paused = (visit.stop() || paused) && may;
    say('saving');

    let plain = false;
    let said: string | undefined;
    try {
      await inTurn(async () => {
        const cookie = (): string | null => {
          const given = readAnswer(page.cookie);
          return given && writeAnswer(given);
        };
        if (again && done?.name === name && done.cookie === cookie()) {
          said = done.said;
          return;
        }
        const text = (): string | null =>
          readAnswer(page.cookie)?.what === 'none' ? cookie() : null;
        const before = text();
        // A newer answer of this page wins; and a refusal given elsewhere meanwhile over this yes.
        holds = () => {
          const refused = text();
          return mine === turn && (wish === 'none' || refused === null || refused === before);
        };
        if (!holds()) return;
        // A yes after a refusal that went through first is a new visitor, and so a new view.
        if (before !== null) paused = false;
        const door = doorNow();
        let got = await clientOf(door).send(values);
        // Without locks another tab may have changed the door meanwhile: then the other one.
        if (got.state === 'plain' && doorNow() !== door)
          got = await clientOf(doorNow()).send(values);
        plain = got.state === 'plain' && holds();
        said = await toDo(got);
        // Only what the server answered: what goes the ordinary way was not saved yet.
        if (got.state === 'answered') done = { name, cookie: cookie(), said };
      });
    } catch {
      // No answer came: said below.
    }
    if (mine !== turn) return;
    saving = undefined;
    if (plain) {
      // The button is no part of a form that a script sends, and the form knows of no signal.
      const added = [['what', what], ...(values.has('signal') ? [['signal', '1']] : [])].map(
        ([field = '', value = '']) => {
          const input = page.createElement('input');
          input.type = 'hidden';
          input.name = field;
          input.value = value;
          return input;
        },
      );
      form.append(...added);
      form.submit();
      for (const input of added) input.remove();
      return;
    }
    // Only what the browser now holds was saved; and a yes only when this page may go by it: a device
    // whose clock is wrong by a year, or a signal that came meanwhile, would end it on the next page.
    const { answer: kept, now } = read();
    const saved = kept?.what === wish && (wish === 'none' || now === 'track');
    if (!saved || said !== (wish === 'none' ? 'quiet' : 'track')) {
      show(shown ?? 'opened');
      say('later');
      return;
    }
    tried = undefined;
    close();
    if (wish !== 'none') visit.start(!paused);
    paused = false;
  };
  section.addEventListener('submit', (event) => {
    const button = event.submitter as HTMLButtonElement | null;
    // A browser that does not say which button was pressed sends the form itself.
    if (!button?.value) {
      tellSignal(event.target as HTMLFormElement);
      return;
    }
    event.preventDefault();
    void answer(event.target as HTMLFormElement, button.value);
  });

  // ---------- by itself ----------

  let takenBack = false;
  /** The browser's signal takes back what was not given over it. */
  const takeBack = async (): Promise<void> => {
    if (takenBack) return;
    takenBack = true;
    const mine = turn;
    await inTurn(async () => {
      holds = () => mine === turn && overruled();
      if (holds()) await clientOf('consent-back').send(fieldsOf('none', 'none'));
    }).catch(() => {});
  };
  /** Nobody is asked here: says so to the server, and then tells. */
  const sendUnasked = async (): Promise<void> => {
    const mine = turn;
    let said: string | undefined;
    await inTurn(async () => {
      holds = () => mine === turn && read().now === 'none';
      if (holds()) said = await toDo(await clientOf('unasked').send(fieldsOf('unasked', 'all')));
    }).catch(() => {});
    if (mine !== turn) return;
    if (said === 'ask') {
      here = said;
      await go();
    } else visit.start(true);
  };

  /** Tells, asks or is silent, by what the cookie, the signal and `where` say now. */
  const go = async (): Promise<void> => {
    const { now } = read();
    if (overruled()) await takeBack();
    else if (allowed() !== null) {
      if (shown === 'asked') close();
      visit.start(true);
    } else if (now === 'quiet') {
      if (shown === 'asked') close();
    } else if (here === undefined) {
      const mine = turn;
      let said = 'nothing';
      try {
        said = String((await (await view.fetch(WHERE, { credentials: 'omit' })).json()).do);
      } catch {
        // No answer: nothing is asked and nothing told.
      }
      if (mine !== turn) return;
      here = said;
      await go();
    } else if (here === 'ask') show();
    else if (here === 'track' && now === 'none') await sendUnasked();
  };

  /** The page was left. Should it come back, `pageshow` says so, after it is visible again. */
  let left = false;
  view.addEventListener('pagehide', () => {
    left = true;
  });
  page.addEventListener('visibilitychange', () => {
    // Another tab may have answered meanwhile.
    if (!left && !page.hidden && shown === 'asked' && saving === undefined) void go();
  });
  view.addEventListener('pageshow', ({ persisted }) => {
    left = false;
    // An answer that is still on its way ends as it would have.
    if (!persisted || saving !== undefined) return;
    turn += 1;
    here = undefined;
    takenBack = false;
    paused = false;
    visit.stop();
    close();
    void go();
  });
  // A page the browser makes ready in advance was not shown to anybody yet.
  if ((page as { prerendering?: boolean }).prerendering === true) {
    page.addEventListener('prerenderingchange', () => void go(), { once: true });
  } else void go();
}
