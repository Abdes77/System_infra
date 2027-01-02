// @vitest-environment node
// The question on visits in the script (TWS3S08; autobuild/SPEC.md "Contracts of this track", Q45.302,
// Q45.303, Q45.314): what it asks the server, when it shows the question, what an answer sends, and
// that nothing leaves the browser before a yes where the law asks.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers } from '../../src/client/consent.ts';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { renderConsentPage, type SiteDoc } from '../../src/index.ts';
import { testBase } from '../render/read.ts';
import { Browser, type Nature, NOW, pass, type Sent, settle, Tab, TODAY, VERSION } from './tab.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.useRealTimers();
  vi.resetModules();
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
});

const PLACE = `_version=${VERSION}&_page=home&_section=consent`;
const WHERE: Sent = {
  method: 'GET',
  address: '/_s/where',
  body: '',
  credentials: 'omit',
  keepalive: false,
  beacon: false,
};
const ticket = (door: string): Sent => ({
  ...WHERE,
  address: `/_s/ticket?for=${door}&version=${VERSION}&page=home&section=consent`,
  credentials: 'same-origin',
});
/** What is posted; the ticket is taken from the request that was sent. */
const post = (address: string, body: string): Sent => ({
  method: 'POST',
  address,
  body,
  credentials: 'same-origin',
  keepalive: true,
  beacon: false,
});
/** The requests with the made-up ticket in them named `T`. */
const requests = (browser: Browser): Sent[] =>
  browser.log.map((sent) => ({ ...sent, body: sent.body.replace(/_ticket=[^&]*/, '_ticket=T') }));
const VIEW = post('/_s/v', `v=${VERSION}&p=home&e=view&from=%2F`);
const open = async (browser: Browser, nature?: Nature): Promise<Tab> => {
  const tab = new Tab(browser, nature);
  await settle();
  return tab;
};
const broken = (): never => {
  throw new TypeError('Failed to fetch');
};

/** Each standing and basis, as the cookie holds it on 1 January 2027. */
const COOKIES = {
  'no answer': undefined,
  'no cookie of ours': '1.20270101.all.yes.x',
  'yes to all': '1.20261231.all.yes',
  'yes to statistics': '1.20261231.stats.yes',
  'yes over the signal': '1.20261231.all.over',
  'not asked': '1.20261231.all.unasked',
  'yes of a year ago': '1.20260101.all.yes',
  'yes over the signal of a year ago': '1.20260101.all.over',
  'not asked a year ago': '1.20260101.all.unasked',
  'yes to another wording': '2.20261231.all.yes',
  'yes of next year': '1.20280101.all.yes',
  no: '1.20261231.none.no',
  'no of half a year ago': '1.20260601.none.no',
  'no to another wording': '2.20261231.none.no',
  'no of next year': '1.20280101.none.no',
} as const;
type Cookie = keyof typeof COOKIES;

/** What `where` can say; the last four are no answer. */
const WHERES: Record<string, () => Response> = {
  ask: () => Response.json({ do: 'ask' }),
  track: () => Response.json({ do: 'track' }),
  nothing: () => Response.json({ do: 'nothing' }),
  'an unknown word': () => Response.json({ do: 'dance' }),
  'an empty object': () => Response.json({}),
  'an error': () => new Response('<h1>500</h1>', { status: 500 }),
  'no network': broken,
};

/**
 * What a page does by itself. `tells`: at once, with no question to the server. `where`: that one
 * request, then the question, the sending of "not asked", telling, or nothing.
 */
type Does = 'tells' | 'silent' | 'takes back' | { ask: string; track: string };
const ASKED_AGAIN = { ask: 'question', track: 'silent' };
const OPEN = { ask: 'question', track: 'unasked' };
const WITHOUT_SIGNAL: Record<Cookie, Does> = {
  'no answer': OPEN,
  'no cookie of ours': OPEN,
  'yes to all': 'tells',
  'yes to statistics': 'tells',
  'yes over the signal': 'tells',
  'not asked': { ask: 'question', track: 'tells' },
  'yes of a year ago': OPEN,
  'yes over the signal of a year ago': OPEN,
  'not asked a year ago': OPEN,
  'yes to another wording': OPEN,
  'yes of next year': OPEN,
  no: 'silent',
  'no of half a year ago': ASKED_AGAIN,
  'no to another wording': ASKED_AGAIN,
  'no of next year': ASKED_AGAIN,
};
const WITH_SIGNAL: Record<Cookie, Does> = {
  'no answer': 'silent',
  'no cookie of ours': 'silent',
  'yes to all': 'takes back',
  'yes to statistics': 'takes back',
  'yes over the signal': 'tells',
  'not asked': 'takes back',
  'yes of a year ago': 'takes back',
  'yes over the signal of a year ago': 'silent',
  'not asked a year ago': 'takes back',
  'yes to another wording': 'takes back',
  'yes of next year': 'takes back',
  no: 'silent',
  'no of half a year ago': 'silent',
  'no to another wording': 'silent',
  'no of next year': 'silent',
};
const UNASKED = post(
  '/_s/c?for=unasked',
  `what=unasked&language=en&_more=&fresh=1&from=%2F&_ticket=T&${PLACE}`,
);
const REFUSAL = post('/_s/c', `what=none&language=en&_more=&_ticket=T&${PLACE}`);

describe.each([
  [false, WITHOUT_SIGNAL],
  [true, WITH_SIGNAL],
] as const)('a page by itself, with the signal: %s', (signal, table) => {
  describe.each(Object.entries(table) as [Cookie, Does][])('and %s', (cookie, does) => {
    it.each(Object.keys(WHERES))('where the server says: %s', async (said) => {
      const browser = new Browser({ signal, where: said, cookie: COOKIES[cookie] });
      const answer = WHERES[said] as () => Response;
      browser.instead = ({ address }) => (address === '/_s/where' ? answer() : undefined);
      const tab = await open(browser);
      await pass(10_000);

      const then =
        typeof does === 'string' ? does : said === 'ask' || said === 'track' ? does[said] : '';
      const asks = typeof does === 'string' ? [] : [WHERE];
      const more: Record<string, Sent[]> = {
        tells: [VIEW],
        unasked: [ticket('unasked'), UNASKED, VIEW],
        'takes back': [ticket('consent-back'), REFUSAL],
      };
      expect(requests(browser)).toEqual([...asks, ...(more[then] ?? [])]);
      expect(tab.visible).toEqual(then === 'question' ? [] : null);
      const now = { unasked: `1.${TODAY}.all.unasked`, 'takes back': `1.${TODAY}.none.no` }[then];
      expect(browser.answer).toBe(now ?? COOKIES[cookie]);
    });
  });
});

describe('nobody is asked', () => {
  it('the time from "track" to what is sent is one ticket and no pause', async () => {
    const browser = new Browser({ where: 'track' });
    await open(browser);
    // No timer ran.
    expect(Date.now()).toBe(NOW);
    expect(requests(browser)).toEqual([WHERE, ticket('unasked'), UNASKED, VIEW]);
  });

  it.each<[string, () => Response, string[] | null]>([
    ['quiet', () => Response.json({ do: 'quiet' }), null],
    ['ask', () => Response.json({ do: 'ask' }, { status: 409 }), []],
    ['an unknown word', () => Response.json({ do: 'dance' }), null],
    ['track without a cookie', () => Response.json({ do: 'track' }), null],
    [
      'too many',
      () => Response.json({ code: 'too_many' }, { status: 429, headers: { 'x-door': 'too_many' } }),
      null,
    ],
    ['another refusal', () => Response.json({ code: 'bad_request' }, { status: 400 }), null],
    ['an error', () => new Response('Unavailable', { status: 503 }), null],
    ['no network', broken, null],
  ])('and the answer is %s: nothing is told', async (_name, answer, visible) => {
    const browser = new Browser({ where: 'track' });
    browser.instead = ({ method }) => (method === 'POST' ? answer() : undefined);
    const tab = await open(browser);
    await pass(60_000);
    expect(requests(browser)).toEqual([WHERE, ticket('unasked'), UNASKED]);
    expect(tab.visible).toEqual(visible);
  });

  it('a second page asks where it is, sends nothing again and tells', async () => {
    const browser = new Browser({ where: 'track' });
    await open(browser);
    browser.log = [];
    await open(browser);
    expect(requests(browser)).toEqual([WHERE, VIEW]);
  });
});

describe('the law asks', () => {
  it('before somebody touches the question the page asks only where it is', async () => {
    const browser = new Browser();
    const tab = await open(browser, { referrer: 'https://search.example.test/?q=a' });
    expect(tab.visible).toEqual([]);
    // A page that is read, a part that is followed, a tab that is left.
    await tab.scrollTo(3_000);
    tab.fire('#s-home-hero a', 'click');
    tab.fire(tab.page, 'pointerdown');
    tab.hide();
    tab.fire(tab.view, 'pagehide');
    tab.hide(false);
    await pass(10_000);
    expect(requests(browser)).toEqual([WHERE]);
    expect(tab.visible).toEqual([]);
    // The focus stays where it was, and nothing is ticked.
    expect(tab.page.activeElement).toBe(tab.page.body);
    expect(tab.page.querySelectorAll('input:checked').length).toBe(0);
  });

  it.each(['pointerdown', 'pointermove', 'focusin'])(
    'the first %s fetches one ticket',
    async (type) => {
      const browser = new Browser();
      const tab = await open(browser);
      for (let i = 0; i < 3; i++) tab.fire('[data-module="visits"] button', type);
      await pass(5_000);
      tab.fire('[data-module="visits"] button', type);
      await settle();
      expect(requests(browser)).toEqual([WHERE, ticket('consent')]);
    },
  );

  it('a section another script shows fetches no ticket', async () => {
    const browser = new Browser({ where: 'nothing' });
    const tab = await open(browser);
    tab.question.hidden = false;
    tab.touch();
    await settle();
    expect(requests(browser)).toEqual([WHERE]);
  });

  it('a no sends that alone, and nothing is told, on this page and the next', async () => {
    const browser = new Browser();
    const tab = await open(browser, {
      path: '/?gclid=a',
      referrer: 'https://search.example.test/',
    });
    tab.touch();
    await settle();
    tab.press('none');
    await settle();
    expect(tab.visible).toEqual(['saving']);
    await pass(2_100);
    const sent = [WHERE, ticket('consent'), REFUSAL];
    expect(requests(browser)).toEqual(sent);
    expect(tab.visible).toBeNull();
    expect(browser.answer).toBe(`1.${TODAY}.none.no`);
    await tab.scrollTo(3_000);
    tab.hide();
    await open(browser);
    await pass(5_000);
    expect(requests(browser)).toEqual(sent);
  });

  it.each([
    ['all', [], 'what=all&language=en&_more=&fresh=1', true, 'all'],
    ['chosen', ['stats'], 'what=chosen&language=en&_more=&fresh=1', false, 'stats'],
    ['chosen', ['stats', 'ads'], 'what=chosen&language=en&_more=&fresh=1', true, 'all'],
  ] as const)(
    'a yes (%s %s) says what the contract wants, then the page tells',
    async (what, boxes, start, ads, held) => {
      const browser = new Browser();
      const tab = await open(browser, {
        path: '/?utm_source=News+Letter&gclid=c1&email=a%40b.example.test',
        referrer: 'https://search.example.test/find?q=mine',
      });
      tab.touch();
      for (const box of boxes) tab.tick(box);
      tab.press(what);
      await pass(2_100);
      const from = ads
        ? 'from=%2F%3Futm_source%3DNews%2BLetter%26gclid%3Dc1%26email%3Da%2540b.example.test' +
          '&ref=https%3A%2F%2Fsearch.example.test%2Ffind%3Fq%3Dmine'
        : 'from=%2F%3Futm_source%3DNews%2BLetter&ref=https%3A%2F%2Fsearch.example.test';
      const ticked = boxes.map((box) => `&${box}=1`).join('');
      expect(requests(browser)).toEqual([
        WHERE,
        ticket('consent'),
        post('/_s/c', `${start}&${from}${ticked}&_ticket=T&${PLACE}`),
        post('/_s/v', `v=${VERSION}&p=home&e=view&${from}`),
      ]);
      expect(browser.answer).toBe(`1.${TODAY}.${held}.yes`);
      expect(tab.visible).toBeNull();
    },
  );

  it('advertising alone is a refusal, and is sent as what was chosen', async () => {
    const browser = new Browser();
    const tab = await open(browser);
    tab.tick('ads');
    tab.press('chosen');
    await pass(2_100);
    expect(requests(browser).at(-1)?.body).toBe(
      `what=chosen&language=en&_more=&ads=1&_ticket=T&${PLACE}`,
    );
    expect([browser.answer, tab.visible, browser.told]).toEqual([`1.${TODAY}.none.no`, null, []]);
  });

  it.each<[string, (tab: Tab) => unknown, boolean]>([
    ['nothing was done', () => {}, true],
    ['half a screen was scrolled', (tab) => tab.scrollTo(400), true],
    [
      'the first screen was left, and the page is at its top again',
      async (tab) => {
        await tab.scrollTo(900);
        await tab.scrollTo(0);
      },
      false,
    ],
    ['a field was typed in', (tab) => tab.fire('#typed', 'input'), false],
    ['a box of the question was ticked', (tab) => tab.fire('input[name="stats"]', 'input'), true],
  ])('"fresh" when %s', async (_name, act, fresh) => {
    const browser = new Browser();
    const tab = await open(browser, {
      prepare: ({ document }) => {
        const field = document.createElement('input');
        field.id = 'typed';
        document.querySelector('#s-home-hero')?.append(field);
      },
    });
    await act(tab);
    tab.press('all');
    await pass(2_100);
    const body = new URLSearchParams(browser.log.find(({ address }) => address === '/_s/c')?.body);
    expect(body.get('fresh')).toBe(fresh ? '1' : null);
  });
});

const json = (value: object, status = 200): Response => Response.json(value, { status });
const ANSWERS: Record<string, () => Response> = {
  'quiet without a cookie': () => json({ do: 'quiet' }),
  'track without a cookie': () => json({ do: 'track' }),
  ask: () => json({ do: 'ask' }, 409),
  'an unknown word': () => json({ do: 'dance' }),
  refused: () => json({ code: 'site_presentation_only' }, 403),
  'refused by the door': () =>
    Response.json({ code: 'too_many' }, { status: 429, headers: { 'x-door': 'too_many' } }),
  'an error': () => new Response('Unavailable', { status: 503 }),
  'no network': broken,
};

describe('an answer that was not saved', () => {
  describe.each([false, true])('with the signal: %s', (signal) => {
    describe.each(['all', 'chosen', 'none'])('%s', (what) => {
      it.each(Object.keys(ANSWERS))('the server says: %s', async (said) => {
        const browser = new Browser({ signal });
        const answer = ANSWERS[said] as () => Response;
        browser.instead = ({ method }) => (method === 'POST' ? answer() : undefined);
        const tab = await open(browser);
        tab.openByLink();
        if (what === 'chosen') tab.tick('stats');
        tab.press(what);
        await pass(2_100);
        // It stays, says so, and nothing is told; a refusal is never called done.
        expect(tab.visible).toEqual(signal ? ['signal', 'later'] : ['later']);
        expect(browser.asked).toEqual([
          ...(signal ? [] : ['GET /_s/where']),
          'GET /_s/ticket?for=consent',
          'POST /_s/c',
        ]);
        expect([browser.told, browser.answer]).toEqual([[], undefined]);
        // The same again goes through later.
        browser.instead = undefined;
        tab.press(what);
        await pass(4_200);
        expect(tab.visible).toBeNull();
        expect(browser.told.length).toBe(what === 'none' ? 0 : 1);
      });
    });
  });

  it('an answer that never comes ends after 20 s as one that was not saved', async () => {
    const browser = new Browser();
    const tab = await open(browser);
    tab.view.fetch = (async (_input: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? new Promise((_done, fail) => {
            init.signal?.addEventListener('abort', () => fail(new Error('ended')));
          })
        : Response.json({ ticket: 't' })) as typeof fetch;
    tab.press('none');
    await pass(2_100);
    await pass(19_000);
    expect(tab.visible).toEqual(['saving']);
    await pass(1_000);
    expect(tab.visible).toEqual(['later']);
  });

  it('a lost reply: the same words go out with the same ticket, whatever was scrolled since', async () => {
    const browser = new Browser();
    const tab = await open(browser);
    browser.instead = (sent) => (sent.address === '/_s/c' ? browser.lose(sent) : undefined);
    tab.press('all');
    await pass(2_100);
    expect(tab.visible).toEqual(['later']);
    browser.instead = undefined;
    await tab.scrollTo(2_000);
    tab.press('all');
    await pass(0);
    const [first, second] = browser.log.filter(({ address }) => address === '/_s/c');
    expect(second).toEqual(first);
    expect(browser.visitors.size).toBe(1);
    expect(browser.events[0]).toBe('view');
  });

  it('a yes this browser does not go by, because only the script sees its signal, is not called saved', async () => {
    const browser = new Browser({ signal: true });
    browser.instead = ({ address }) => {
      if (address !== '/_s/c') return undefined;
      browser.hold(`1.${TODAY}.all.yes`);
      return json({ do: 'track' });
    };
    const tab = await open(browser);
    tab.openByLink();
    tab.press('all');
    await pass(2_100);
    expect([tab.visible, browser.told]).toEqual([['signal', 'later'], []]);
  });

  it('less than before that was not saved: nothing more is told', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.yes` });
    const tab = await open(browser);
    await tab.scrollTo(1_000);
    browser.instead = ({ address }) => (address === '/_s/c' ? json({ do: 'quiet' }) : undefined);
    tab.openByLink();
    tab.tick('ads', false);
    tab.press('chosen');
    await pass(2_100);
    expect(tab.visible).toEqual(['later']);
    await tab.scrollTo(3_000);
    tab.hide();
    expect(browser.events).toEqual(['view']);
  });

  it('without the means for a proof the form goes the ordinary way, once', async () => {
    const { crypto } = globalThis;
    vi.stubGlobal('crypto', { ...crypto, subtle: undefined });
    try {
      const browser = new Browser();
      const tab = await open(browser);
      tab.press('none');
      await settle();
      expect(tab.plain).toEqual([
        `language=en&_version=${VERSION}&_page=home&_section=consent&_more=&what=none`,
      ]);
      expect(tab.page.querySelectorAll('input[name="what"]').length).toBe(0);
      expect([browser.asked, browser.told]).toEqual([['GET /_s/where'], []]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('two presses', () => {
  it('of the same button send one answer', async () => {
    const browser = new Browser();
    const tab = await open(browser);
    tab.press('all');
    tab.press('all');
    await pass(6_000);
    expect(browser.asked).toEqual(['GET /_s/where', 'GET /_s/ticket?for=consent', 'POST /_s/c']);
  });

  it.each([
    ['all', 'none'],
    ['none', 'all'],
  ])('%s, then %s before it left: the last one holds', async (first, second) => {
    const browser = new Browser();
    const tab = await open(browser);
    tab.press(first);
    await pass(1_000);
    tab.press(second);
    await pass(6_000);
    const sent = browser.log.filter(({ address }) => address === '/_s/c');
    expect(sent.map(({ body }) => new URLSearchParams(body).get('what'))).toEqual([second]);
    expect(browser.answer).toBe(`1.${TODAY}.${second === 'all' ? 'all.yes' : 'none.no'}`);
    expect(browser.told.length).toBe(second === 'all' ? 1 : 0);
    expect(tab.visible).toBeNull();
  });

  it('a yes after a no that had already left is a new visitor, whose view is told', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.yes` });
    const tab = await open(browser);
    let arrive = (): void => {};
    browser.instead = async ({ address }) => {
      if (address !== '/_s/c') return undefined;
      browser.instead = undefined;
      await new Promise<void>((done) => {
        arrive = done;
      });
      return undefined;
    };
    tab.openByLink();
    tab.press('none');
    await pass(2_100);
    tab.press('all');
    await settle();
    arrive();
    await pass(6_000);
    expect([browser.answer, browser.visitors.size]).toEqual([`1.${TODAY}.all.yes`, 1]);
    expect(browser.events).toEqual(['view', 'view']);
  });
});

describe('the signal of the browser', () => {
  it('nothing by itself; by the link and "Accept" the visit is told, also on the next page', async () => {
    const browser = new Browser({ signal: true });
    const tab = await open(browser);
    await pass(5_000);
    expect([browser.log, tab.visible]).toEqual([[], null]);
    tab.openByLink();
    expect(tab.visible).toEqual(['signal']);
    tab.press('all');
    await pass(2_100);
    expect(browser.answer).toBe(`1.${TODAY}.all.over`);
    expect(browser.events).toEqual(['view']);
    const next = await open(browser);
    expect(browser.events).toEqual(['view', 'view']);
    expect(browser.asked).toEqual(['GET /_s/ticket?for=consent', 'POST /_s/c']);
    // And the sentence that nothing is kept is not said of it.
    next.openByLink();
    expect(next.visible).toEqual([]);
  });

  it('that only scripts see: a yes by hand says so and holds, a refusal says nothing of it', async () => {
    const browser = new Browser({ signal: true });
    browser.silent = true;
    const signals = () =>
      browser.log
        .filter(({ address }) => address === '/_s/c')
        .map(({ body }) => new URLSearchParams(body).get('signal'));
    const tab = await open(browser);
    for (const [what, kept] of [
      ['all', `1.${TODAY}.all.over`],
      ['none', `1.${TODAY}.none.no`],
      ['chosen', `1.${TODAY}.stats.over`],
    ] as const) {
      tab.openByLink();
      if (what === 'chosen') tab.tick('stats');
      tab.press(what);
      await pass(4_200);
      expect([tab.visible, browser.answer]).toEqual([null, kept]);
    }
    expect(signals()).toEqual(['1', null, '1']);
    // The next page goes on with it and takes nothing back.
    const before = browser.events.length;
    await open(browser);
    await pass(5_000);
    expect(browser.events.slice(before)).toEqual(['view']);
    expect([signals().length, browser.answer]).toEqual([3, `1.${TODAY}.stats.over`]);
  });

  it('that only scripts see is told by the form too when it goes the ordinary way', async () => {
    const { crypto } = globalThis;
    vi.stubGlobal('crypto', { ...crypto, subtle: undefined });
    try {
      const tab = await open(new Browser({ signal: true }));
      tab.openByLink();
      for (const what of ['all', 'none']) {
        tab.press(what);
        await settle();
      }
      const form = `language=en&_version=${VERSION}&_page=home&_section=consent&_more=`;
      expect(tab.plain).toEqual([`${form}&what=all&signal=1`, `${form}&what=none`]);
      expect(tab.page.querySelectorAll('input[name="signal"]').length).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('on the page /_s/c, whose forms the browser sends', () => {
    const doc = EXAMPLE_SITES.find(({ key }) => key === 'consultancy')?.doc as SiteDoc;
    const pageOf = (asks?: Parameters<typeof renderConsentPage>[0]['asks']) =>
      renderConsentPage({
        doc,
        language: 'en',
        answer: null,
        today: TODAY,
        signal: false,
        base: testBase({ visits: 'on', version: VERSION }),
        asks,
      });
    /** What each form of the page holds as `signal` when its button is pressed, twice. */
    const signalsOf = async (signal: boolean, html: string) => {
      const tab = await open(new Browser({ signal }), { html });
      answers(tab.$('[data-module="answers"]'));
      const forms = [...tab.page.querySelectorAll<HTMLFormElement>('form')];
      for (const form of [...forms, ...forms]) {
        const event = tab.event('submit', { bubbles: true, cancelable: true });
        form.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
      }
      expect(tab.browser.log).toEqual([]);
      return forms.map((form) => new tab.view.FormData(form).getAll('signal'));
    };

    it('each form says the signal once, and nothing without it', async () => {
      expect(await signalsOf(true, pageOf())).toEqual([['1'], ['1']]);
      expect(await signalsOf(false, pageOf())).toEqual([[], []]);
    });

    it('the question of the door, which brings the field along, has it once', async () => {
      const asks = (body: Record<string, string[]>) =>
        pageOf({
          why: 'confirm',
          ticket: 'T',
          place: { versionId: VERSION, pageKey: 'home', sectionId: 'consent' },
          body,
        });
      expect(await signalsOf(true, asks({ what: ['all'], signal: ['1'] }))).toEqual([['1']]);
      expect(await signalsOf(true, asks({ what: ['all'] }))).toEqual([['1']]);
    });
  });

  it('that only scripts see, where the browser does not name the button: the form says it too', async () => {
    const tab = await open(new Browser({ signal: true }));
    const form = tab.question.querySelector('form') as HTMLFormElement;
    const event = tab.event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(new tab.view.FormData(form).getAll('signal')).toEqual(['1']);
  });

  it('takes a yes from before it back, once and not again', async () => {
    const browser = new Browser({ signal: true, cookie: `1.${TODAY}.all.yes` });
    await open(browser);
    await pass(2_100);
    const sent = [ticket('consent-back'), REFUSAL];
    expect(requests(browser)).toEqual(sent);
    expect([browser.answer, browser.visitors.size]).toEqual([`1.${TODAY}.none.no`, 0]);
    const tab = await open(browser);
    tab.comeBack();
    await pass(5_000);
    expect(requests(browser)).toEqual(sent);
  });

  it('a taking back that failed is tried by the next page, not by this one', async () => {
    const browser = new Browser({ signal: true, cookie: `1.${TODAY}.all.yes` });
    browser.instead = ({ method }) => (method === 'POST' ? broken() : undefined);
    const tab = await open(browser);
    await pass(2_100);
    tab.hide();
    tab.hide(false);
    await pass(5_000);
    expect([browser.asked.length, browser.told]).toEqual([2, []]);
    browser.instead = undefined;
    await open(browser);
    await pass(2_100);
    expect(browser.answer).toBe(`1.${TODAY}.none.no`);
  });

  it('a yes by hand, given while it is about to take back, stands', async () => {
    const browser = new Browser({ signal: true, cookie: `1.${TODAY}.stats.yes` });
    const tab = await open(browser);
    await pass(1_000);
    tab.openByLink();
    tab.press('all');
    await pass(6_000);
    const sent = browser.log.filter(({ address }) => address === '/_s/c');
    expect(sent.map(({ body }) => new URLSearchParams(body).get('what'))).toEqual(['all']);
    expect([browser.answer, browser.events]).toEqual([`1.${TODAY}.all.over`, ['view']]);
  });

  it('that comes while a page is open ends the telling', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.yes` });
    const tab = await open(browser);
    await tab.scrollTo(3_000);
    browser.signal = true;
    tab.hide();
    expect(browser.events).toEqual(['view']);
  });
});

describe('the link in the footer', () => {
  it('opens the section in place, with the focus on its heading; Escape gives it back', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.none.no` });
    const tab = await open(browser);
    tab.$('#visits-link').focus();
    tab.openByLink();
    await settle();
    expect(tab.visible).toEqual([]);
    expect(tab.page.activeElement?.id).toBe('visits-title');
    // In the section the link opened the ticket is fetched at once.
    expect(browser.asked).toEqual(['GET /_s/ticket?for=consent']);
    tab.fire('#visits-title', 'keydown', { key: 'a' });
    expect(tab.visible).toEqual([]);
    tab.fire('#visits-title', 'keydown', { key: 'Escape' });
    expect(tab.visible).toBeNull();
    expect(tab.page.activeElement?.id).toBe('visits-link');
  });

  it.each([
    [`1.${TODAY}.all.yes`, ['stats', 'ads']],
    [`1.${TODAY}.stats.yes`, ['stats']],
    [`1.${TODAY}.all.over`, ['stats', 'ads']],
    // Nobody said that.
    [`1.${TODAY}.all.unasked`, []],
    [`1.${TODAY}.none.no`, []],
    ['1.20250101.all.yes', []],
  ])('%s: ticks %s', async (cookie, ticked) => {
    const tab = await open(new Browser({ cookie, where: 'nothing' }), {
      // As a browser that remembers a form does.
      prepare: ({ document }) => {
        for (const box of document.querySelectorAll<HTMLInputElement>('[type="checkbox"]')) {
          box.checked = true;
        }
      },
    });
    tab.openByLink();
    const names = [...tab.question.querySelectorAll<HTMLInputElement>('input:checked')];
    expect(names.map(({ name }) => name)).toEqual(ticked);
    expect(tab.$<HTMLDetailsElement>('.visits details').open).toBe(ticked.length > 0);
  });

  it('an answer closes it and gives the focus back, unless the person went on meanwhile', async () => {
    for (const on of [false, true]) {
      const tab = await open(new Browser({ cookie: `1.${TODAY}.all.yes` }));
      tab.openByLink();
      tab.press('none');
      if (on) tab.$('#s-home-hero a').focus();
      await pass(2_100);
      expect(tab.visible).toBeNull();
      expect(tab.page.activeElement?.id).toBe(on ? '' : 'visits-link');
    }
  });

  it('closed while it saves, it comes back to say that it could not', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.yes` });
    browser.instead = ({ address }) => (address === '/_s/c' ? broken() : undefined);
    const tab = await open(browser);
    tab.openByLink();
    tab.press('none');
    tab.fire('#visits-title', 'keydown', { key: 'Escape' });
    expect(tab.visible).toBeNull();
    tab.openByLink();
    expect(tab.visible).toEqual(['saving']);
    tab.fire('#visits-title', 'keydown', { key: 'Escape' });
    await pass(2_100);
    expect(tab.visible).toEqual(['later']);
  });

  it('leaves a click for another tab, and a page without the section, to the browser', async () => {
    const tab = await open(new Browser({ where: 'nothing' }));
    for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
      const click = tab.event('click', { button: 0, [key]: true });
      tab.$('#visits-link').dispatchEvent(click);
      expect([key, click.defaultPrevented, tab.visible]).toEqual([key, false, null]);
    }
    const browser = new Browser();
    const without = new Tab(browser, {
      html: '<body data-page="home" data-version="v"><a id="visits-link" href="/_s/c">a</a></body>',
    });
    const click = without.event('click', { button: 0 });
    without.$('#visits-link').dispatchEvent(click);
    await settle();
    expect([click.defaultPrevented, browser.log]).toEqual([false, []]);
  });
});

describe('a change of an answer', () => {
  it('from all to statistics goes on in the same view and tells no second one', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.yes` });
    const tab = await open(browser);
    tab.openByLink();
    tab.tick('ads', false);
    tab.press('chosen');
    await pass(2_100);
    expect(browser.asked).toEqual(['GET /_s/ticket?for=consent-back', 'POST /_s/c']);
    expect([browser.answer, tab.visible]).toEqual([`1.${TODAY}.stats.yes`, null]);
    await tab.scrollTo(1_000);
    tab.hide();
    expect(browser.events).toEqual(['view', 'depth:25']);
  });

  it('what waited when less was allowed is told in the same view', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.yes` });
    const tab = await open(browser);
    await tab.scrollTo(1_000);
    tab.openByLink();
    tab.tick('ads', false);
    tab.press('chosen');
    tab.hide();
    tab.hide(false);
    expect(browser.events).toEqual(['view']);
    await pass(2_100);
    tab.hide();
    expect(browser.events).toEqual(['view', 'depth:25']);
  });

  it('what waited when a no was pressed never leaves', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.yes` });
    const tab = await open(browser);
    await tab.scrollTo(1_000);
    tab.openByLink();
    tab.press('none');
    tab.hide();
    await pass(2_100);
    tab.fire(tab.view, 'pagehide');
    expect(browser.events).toEqual(['view']);
    expect(browser.answer).toBe(`1.${TODAY}.none.no`);
  });
});

it('a page made ready in advance does nothing until it is shown', async () => {
  const browser = new Browser({ where: 'track' });
  const tab = await open(browser, {
    prepare: ({ document }) => {
      Object.defineProperty(document, 'prerendering', { value: true });
    },
  });
  expect(browser.log).toEqual([]);
  tab.fire(tab.page, 'prerenderingchange');
  await settle();
  expect(browser.events).toEqual(['view']);
});

it.each(['data-page', 'data-version'])('a page without %s does nothing', async (name) => {
  const browser = new Browser();
  await open(browser, {
    html: '<body data-page="home" data-version="v"><section data-module="visits" hidden></section></body>'.replace(
      new RegExp(`${name}="[^"]*"`),
      '',
    ),
  });
  expect(browser.log).toEqual([]);
});
