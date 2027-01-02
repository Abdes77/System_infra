// @vitest-environment node
// Two pages of one browser (TWS3S08; autobuild/SPEC.md "Contracts of this track", Q45.303, Q45.304):
// an answer in one holds in the other at once, whatever waits there or is on its way, with and
// without `navigator.locks`; and a page that comes back from the browser's memory.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Browser, NOW, pass, type Sent, settle, Tab, TODAY } from './tab.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.useRealTimers();
  vi.resetModules();
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
});

const YES = `1.${TODAY}.all.yes`;
const NO = `1.${TODAY}.none.no`;
const open = async (browser: Browser): Promise<Tab> => {
  const tab = new Tab(browser);
  await settle();
  return tab;
};
const wishes = (browser: Browser): (string | null)[] =>
  browser.log
    .filter(({ address }) => address.startsWith('/_s/c'))
    .map(({ body }) => new URLSearchParams(body).get('what'));
/** Holds the first request `which` names until `go` is called. */
function held(browser: Browser, which: (sent: Sent) => boolean) {
  let go = (): void => {};
  const wait = new Promise<void>((done) => {
    go = done;
  });
  let first = true;
  browser.instead = async (sent) => {
    if (first && which(sent)) {
      first = false;
      await wait;
    }
    return undefined;
  };
  return { go: () => go() };
}

describe.each([true, false])('two tabs, with locks: %s', (locks) => {
  it('a no in one: what waits in the other never leaves', async () => {
    const browser = new Browser({ cookie: YES, locks });
    const [one, other] = [await open(browser), await open(browser)];
    await other.scrollTo(3_000);
    other.fire('#s-home-contact a[href^="mailto:"]', 'click');
    one.openByLink();
    one.press('none');
    await pass(2_100);
    expect(browser.answer).toBe(NO);
    other.hide();
    other.fire(other.view, 'pagehide');
    other.hide(false);
    await other.scrollTo(3_200);
    other.fire('#s-home-hero a', 'click');
    await pass(5_000);
    other.hide();
    expect(browser.events).toEqual(['view', 'view']);
  });

  it.each([
    ['none', 'all', YES],
    ['all', 'none', NO],
  ])('both answer at once, %s and then %s: the last press holds', async (first, second, held) => {
    const browser = new Browser({ locks });
    const [one, other] = [await open(browser), await open(browser)];
    for (const tab of [one, other]) tab.touch();
    await pass(3_000);
    one.press(first);
    other.press(second);
    await pass(10_000);
    expect(browser.answer).toBe(held);
    expect(browser.visitors.size).toBe(held === YES ? 1 : 0);
    // Without locks the refusal finds the door changed by the yes, and takes the other one.
    const again = !locks && second === 'none' ? ['none', 'none'] : [];
    expect(wishes(browser)).toEqual([first, second, ...again]);
    // A refusal the yes of the other tab overran is not called done.
    const overrun = !locks && second === 'all';
    expect([one.visible, other.visible]).toEqual([overrun ? ['later'] : null, null]);
    expect([one.plain, other.plain]).toEqual([[], []]);
    // Who said no tells nothing, and nobody anything after the last no.
    for (const tab of [one, other]) {
      await tab.scrollTo(3_000);
      tab.hide();
    }
    const views = browser.events.filter((event) => event === 'view').length;
    expect(views).toBe(1);
    expect(browser.told.length).toBe(held === YES ? 2 : 1);
  });

  it.each([
    ['none', 'all', NO],
    ['all', 'none', YES],
  ])(
    '%s is pressed, %s in the other tab, and the first again before its reply: it holds',
    async (first, second, held) => {
      const browser = new Browser({ locks });
      const [one, other] = [await open(browser), await open(browser)];
      for (const tab of [one, other]) tab.touch();
      await pass(3_000);
      browser.instead = async ({ body }) => {
        // The server has it, and the reply takes its time.
        if (body.startsWith(`what=${first}`)) await new Promise((done) => setTimeout(done, 3_000));
        return undefined;
      };
      one.press(first);
      await pass(500);
      other.press(second);
      one.press(first);
      await pass(20_000);
      expect([browser.answer, browser.visitors.size]).toEqual([held, held === YES ? 1 : 0]);
      expect([one.visible, other.visible]).toEqual([null, null]);
    },
  );

  it('a double press is sent once, and the page then tells as after one', async () => {
    const browser = new Browser({ locks });
    const tab = await open(browser);
    tab.touch();
    await pass(3_000);
    const reply = held(browser, ({ body }) => body.startsWith('what=all'));
    tab.press('all');
    await settle();
    tab.press('all');
    await settle();
    reply.go();
    await pass(5_000);
    expect(wishes(browser)).toEqual(['all']);
    expect([browser.answer, tab.visible, browser.events]).toEqual([YES, null, ['view']]);
  });

  it('a double press that the door wants confirmed goes the ordinary way, once', async () => {
    const browser = new Browser({ locks });
    const tab = await open(browser);
    tab.touch();
    await pass(3_000);
    browser.instead = async ({ method }) => {
      if (method !== 'POST') return undefined;
      await new Promise((done) => setTimeout(done, 1_000));
      return Response.json(
        { code: 'confirm', ticket: 'consent-x', repeat: false },
        { headers: { 'x-door': 'confirm' } },
      );
    };
    tab.press('none');
    await pass(3_100);
    tab.press('none');
    await pass(20_000);
    expect(tab.plain.map((form) => new URLSearchParams(form).get('what'))).toEqual(['none']);
  });

  it('a yes that waits for its ticket when the other tab says no', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.stats.yes`, locks });
    const [one, other] = [await open(browser), await open(browser)];
    other.openByLink();
    await pass(3_000);
    one.openByLink();
    one.press('all');
    await pass(500);
    other.press('none');
    await pass(10_000);
    // One after the other with locks; without them the yes is dropped, and says so.
    expect(wishes(browser)).toEqual(locks ? ['all', 'none'] : ['none']);
    expect([browser.answer, browser.visitors.size]).toEqual([NO, 0]);
    expect(one.visible).toEqual(locks ? null : ['later']);
  });

  it('a yes the door asks for once more is not sent again after a no elsewhere', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.stats.yes`, locks });
    const tab = await open(browser);
    tab.openByLink();
    await pass(3_000);
    const yes = held(browser, ({ body }) => body.startsWith('what=all'));
    tab.press('all');
    await settle();
    // On the page `/_s/c`, which has no script and no lock.
    browser.hold(NO);
    yes.go();
    await pass(10_000);
    expect(wishes(browser)).toEqual(['all']);
    expect([browser.answer, tab.visible]).toEqual([NO, ['later']]);
    expect(browser.events).toEqual(['view']);
  });

  it('a yes whose reply was lost is not repeated by itself after a no in the other tab', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.stats.yes`, locks });
    const [one, other] = [await open(browser), await open(browser)];
    browser.instead = (sent) => (sent.body.startsWith('what=all') ? browser.lose(sent) : undefined);
    one.openByLink();
    one.press('all');
    await pass(2_100);
    expect(one.visible).toEqual(['later']);
    browser.instead = undefined;
    other.openByLink();
    other.press('none');
    await pass(2_100);
    one.hide();
    one.hide(false);
    one.comeBack();
    await pass(10_000);
    expect(wishes(browser)).toEqual(['all', 'none']);
    expect([browser.answer, browser.visitors.size]).toEqual([NO, 0]);
  });

  it('two first pages where nobody is asked send it once with locks, and tell both', async () => {
    const browser = new Browser({ where: 'track', locks });
    const tabs = [new Tab(browser), new Tab(browser)];
    await pass(1_000);
    expect(wishes(browser)).toEqual(locks ? ['unasked'] : ['unasked', 'unasked']);
    expect(browser.events).toEqual(['view', 'view']);
    expect(tabs.map((tab) => tab.visible)).toEqual([null, null]);
  });

  it('"not asked" that waits is not sent after a no in the other tab', async () => {
    const browser = new Browser({ where: 'track', locks });
    const ticket = held(browser, ({ address }) => address.includes('for=unasked'));
    await open(browser);
    browser.hold(NO);
    ticket.go();
    await pass(5_000);
    expect(wishes(browser)).toEqual([]);
    expect([browser.answer, browser.told]).toEqual([NO, []]);
  });

  it('the signal takes nothing back that the other tab allowed by hand meanwhile', async () => {
    const browser = new Browser({ signal: true, cookie: YES, locks });
    const tab = await open(browser);
    await pass(1_000);
    browser.hold(`1.${TODAY}.all.over`);
    await pass(5_000);
    expect(wishes(browser)).toEqual([]);
    expect(browser.answer).toBe(`1.${TODAY}.all.over`);
    expect(tab.visible).toBeNull();
  });
});

describe('a slow "where"', () => {
  it.each(['track', 'ask'])('that says %s after a no in the other tab: nothing', async (said) => {
    const browser = new Browser({ where: said });
    const where = held(browser, ({ address }) => address === '/_s/where');
    const tab = await open(browser);
    browser.hold(NO);
    where.go();
    await pass(5_000);
    expect([browser.asked, browser.told, tab.visible]).toEqual([['GET /_s/where'], [], null]);
  });

  it('that says track after a yes in the other tab: the page tells and sends nothing for it', async () => {
    const browser = new Browser({ where: 'track' });
    const where = held(browser, ({ address }) => address === '/_s/where');
    await open(browser);
    browser.hold(YES);
    where.go();
    await pass(1_000);
    expect([browser.asked, browser.events]).toEqual([['GET /_s/where'], ['view']]);
  });

  it('after an answer by hand on this page says nothing any more', async () => {
    const browser = new Browser({ where: 'track' });
    const where = held(browser, ({ address }) => address === '/_s/where');
    const tab = await open(browser);
    tab.openByLink();
    tab.press('none');
    await pass(2_100);
    where.go();
    await pass(5_000);
    expect([wishes(browser), browser.told, browser.answer]).toEqual([['none'], [], NO]);
  });
});

describe('"not asked" in a country that asks', () => {
  it('nothing is sent before "where" answered, then the question is there', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.unasked` });
    const where = held(browser, ({ address }) => address === '/_s/where');
    const tab = await open(browser);
    await tab.scrollTo(3_000);
    tab.hide();
    tab.hide(false);
    await pass(5_000);
    expect(browser.asked).toEqual(['GET /_s/where']);
    expect(browser.told).toEqual([]);
    where.go();
    await settle();
    expect(tab.visible).toEqual([]);
    tab.hide();
    expect(browser.told).toEqual([]);
  });

  it('that the server finds out at the first view: everything stops and the question is there', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.unasked`, where: 'track' });
    browser.instead = ({ address }) =>
      address === '/_s/v' ? Response.json({ do: 'ask' }) : undefined;
    const tab = await open(browser);
    expect(tab.visible).toEqual([]);
    await tab.scrollTo(3_000);
    tab.hide();
    tab.hide(false);
    await pass(5_000);
    expect(browser.events).toEqual(['view']);
    browser.instead = undefined;
    tab.press('all');
    await pass(2_100);
    expect([browser.answer, tab.visible]).toEqual([YES, null]);
    expect(browser.events).toEqual(['view', 'view']);
    // The server kept nothing of the first one, so the second says the source again.
    expect(browser.told.map((body) => new URLSearchParams(body).get('from'))).toEqual(['/', '/']);
  });

  it.each([
    [NO, 1],
    [YES, 2],
  ])('that the server finds out after %s in the other tab: no question', async (answer, views) => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.unasked`, where: 'track' });
    let late = (_answer: Response): void => {};
    browser.instead = ({ address }) => {
      if (address !== '/_s/v') return undefined;
      browser.instead = undefined;
      return new Promise((done) => {
        late = done;
      });
    };
    const tab = await open(browser);
    browser.hold(answer);
    late(Response.json({ do: 'ask' }));
    await pass(5_000);
    expect([tab.visible, browser.told.length]).toEqual([null, views]);
  });
});

describe('a question that is open when the other tab answers', () => {
  it.each([
    [NO, 0],
    [YES, 1],
  ])('%s: it goes when the tab is looked at again', async (answer, views) => {
    const browser = new Browser();
    const tab = await open(browser);
    tab.hide();
    browser.hold(answer);
    tab.hide(false);
    await settle();
    expect([tab.visible, browser.told.length]).toEqual([null, views]);
  });
});

describe('a page from the memory of the browser', () => {
  it('after a no is silent, and what waited is gone', async () => {
    const browser = new Browser({ cookie: YES });
    const tab = await open(browser);
    await tab.scrollTo(3_000);
    browser.hold(NO);
    tab.comeBack();
    await tab.scrollTo(3_200);
    tab.hide();
    await pass(5_000);
    expect([browser.events, browser.asked]).toEqual([['view'], []]);
  });

  it('with a yes is a new view without a source, and what it tells begins anew', async () => {
    const browser = new Browser({ cookie: YES });
    const tab = await open(browser);
    tab.hide();
    tab.comeBack();
    tab.hide();
    await settle();
    expect(browser.told.map((body) => new URLSearchParams(body).has('from'))).toEqual([
      true,
      false,
    ]);
  });

  it('where nobody was asked learns again where it is before it tells', async () => {
    const browser = new Browser({ cookie: `1.${TODAY}.all.unasked`, where: 'track' });
    const tab = await open(browser);
    browser.where = 'ask';
    tab.hide();
    tab.comeBack();
    await settle();
    expect(browser.asked).toEqual(['GET /_s/where', 'GET /_s/where']);
    expect([browser.events, tab.visible]).toEqual([['view'], []]);
  });

  it('a "track" for the view before it, which comes late, says nothing of this one', async () => {
    const browser = new Browser();
    let late = (_answer: Response): void => {};
    browser.instead = () => {
      browser.instead = undefined;
      return new Promise((done) => {
        late = done;
      });
    };
    const tab = await open(browser);
    tab.comeBack();
    await settle();
    late(Response.json({ do: 'track' }));
    await pass(5_000);
    expect(browser.asked).toEqual(['GET /_s/where', 'GET /_s/where']);
    expect([browser.told, tab.visible]).toEqual([[], []]);
  });

  it('with the question open asks again, and an answer on its way is not lost', async () => {
    const browser = new Browser();
    const tab = await open(browser);
    tab.comeBack();
    await settle();
    expect(tab.visible).toEqual([]);
    tab.press('none');
    await pass(1_000);
    tab.comeBack();
    await pass(2_000);
    expect([browser.answer, tab.visible, browser.told]).toEqual([NO, null, []]);
  });

  it('with the question open, answered on the page after it, is one new view', async () => {
    const browser = new Browser();
    const tab = await open(browser);
    tab.fire(tab.view, 'pagehide');
    tab.hide();
    browser.hold(YES);
    // A browser shows the page first, and then says that it came back.
    tab.hide(false);
    tab.comeBack();
    await settle();
    expect([browser.events, tab.visible]).toEqual([['view'], null]);
    // From now on it is looked at as before.
    tab.fire(tab.view, 'pagehide');
    browser.hold(NO);
    tab.comeBack();
    browser.cookies.clear();
    tab.comeBack();
    await settle();
    expect(tab.visible).toEqual([]);
    tab.hide();
    browser.hold(NO);
    tab.hide(false);
    await settle();
    expect(tab.visible).toBeNull();
  });

  it('that was not put there (an ordinary load) changes nothing', async () => {
    const browser = new Browser({ cookie: YES });
    const tab = await open(browser);
    tab.fire(tab.view, 'pageshow', { persisted: false });
    await settle();
    expect(browser.events).toEqual(['view']);
  });
});
