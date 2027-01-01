// @vitest-environment node
// What the script tells of a visit (TWS3S08; autobuild/SPEC.md "Contracts of this track", Q45.305,
// Q45.311): the exact bytes of each kind, when they leave, that nothing is told twice, and that no
// word a person typed, no text of the page and no address of a link is in any request.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventOf } from '../../src/client/words.ts';
import { Browser, HOST, type Nature, NOW, pass, settle, Tab, TODAY, VERSION } from './tab.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.useRealTimers();
  vi.resetModules();
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
});

const START = `v=${VERSION}&p=home`;
const open = async (nature: Nature = {}, cookie = `1.${TODAY}.all.yes`): Promise<Tab> => {
  const tab = new Tab(new Browser({ cookie }), nature);
  await settle();
  return tab;
};
/** What was told beside the view. */
const rest = (tab: Tab): string[] => tab.browser.told.slice(1);

describe('the view', () => {
  const PATH = '/en/home?utm_source=mail&gclid=c1&who=anna%40b.example.test&UTM_Term=x%20y#s-team';
  const FROM = 'https://search.example.test/find?q=my+name';
  it.each<[string, string, string, string]>([
    [
      'with advertising, from elsewhere',
      'all.yes',
      FROM,
      '&from=%2Fen%2Fhome%3Futm_source%3Dmail%26gclid%3Dc1%26who%3Danna%2540b.example.test%26UTM_Term%3Dx%2520y' +
        '&ref=https%3A%2F%2Fsearch.example.test%2Ffind%3Fq%3Dmy%2Bname',
    ],
    [
      'with statistics alone, from elsewhere: no click id, no other value, of the other page its host',
      'stats.yes',
      FROM,
      '&from=%2Fen%2Fhome%3Futm_source%3Dmail%26UTM_Term%3Dx%2By&ref=https%3A%2F%2Fsearch.example.test',
    ],
    [
      'with statistics alone, from nowhere',
      'stats.yes',
      '',
      '&from=%2Fen%2Fhome%3Futm_source%3Dmail%26UTM_Term%3Dx%2By',
    ],
    [
      'from an app, which is no address',
      'stats.yes',
      'android-app://com.example.mail/',
      '&from=%2Fen%2Fhome%3Futm_source%3Dmail%26UTM_Term%3Dx%2By',
    ],
    ['from another page of the site', 'all.yes', `https://${HOST}/en/team?a=b`, ''],
  ])('%s', async (_name, answer, referrer, source) => {
    const tab = await open({ path: PATH, referrer }, `1.${TODAY}.${answer}`);
    expect(tab.browser.log).toEqual([
      {
        method: 'POST',
        address: '/_s/v',
        body: `${START}&e=view${source}`,
        credentials: 'same-origin',
        keepalive: true,
        beacon: false,
      },
    ]);
  });

  it('an address too long for a message is told shorter, never not at all', async () => {
    for (const [query, told] of [
      [`?utm_source=a&gclid=${'x'.repeat(7_000)}`, '/?utm_source=a'],
      [`?utm_source=${'x'.repeat(7_000)}`, '/'],
    ] as const) {
      const tab = await open({ path: `/${query}` });
      expect(new URLSearchParams(tab.browser.told[0]).get('from')).toBe(told);
    }
  });

  it.each<[string, () => Response]>([
    ['an error', () => new Response('no', { status: 503 })],
    ['a cap', () => new Response(null, { status: 403 })],
    ['an unknown word', () => Response.json({ do: 'dance' })],
    ['no JSON', () => new Response('<h1>a</h1>')],
    [
      'no network',
      () => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])('answered with %s is let go, and the page goes on', async (_name, answer) => {
    const tab = await open();
    tab.browser.instead = answer;
    tab.comeBack();
    await settle();
    expect(tab.visible).toBeNull();
    await tab.scrollTo(1_000);
    tab.hide();
    expect(tab.browser.events).toEqual(['view', 'view', 'depth:25']);
  });
});

describe('how far the page was read', () => {
  it('each quarter once, in one message when the page is hidden', async () => {
    const tab = await open();
    // 800 of 4,000 px are below the header: less than a quarter.
    await tab.scrollTo(300);
    await tab.scrollTo(200);
    await tab.scrollTo(2_300);
    await tab.scrollTo(0);
    expect(rest(tab)).toEqual([]);
    tab.hide();
    expect(tab.browser.log.at(-1)).toEqual({
      method: 'POST',
      address: '/_s/v',
      body: `${START}&e=depth%3A25&e=depth%3A50&e=depth%3A75`,
      credentials: 'same-origin',
      keepalive: false,
      beacon: true,
    });
    tab.hide(false);
    await tab.scrollTo(3_299.5);
    tab.hide();
    expect(rest(tab).slice(1)).toEqual([`${START}&e=depth%3A100`]);
  });

  it('a page shorter than the window is read at once', async () => {
    const tab = await open({
      prepare: ({ document }) => {
        const main = document.querySelector('#main') as HTMLElement;
        main.getBoundingClientRect = () => ({ top: 100, height: 790 }) as DOMRect;
      },
    });
    tab.hide();
    expect(rest(tab)).toEqual([`${START}&e=depth%3A25&e=depth%3A50&e=depth%3A75&e=depth%3A100`]);
  });

  it('the last piece before the page is left counts, and a page nobody looked at does not', async () => {
    const tab = await open();
    tab.size.at = 1_300;
    tab.fire(tab.page, 'scroll');
    tab.fire(tab.view, 'pagehide');
    expect(rest(tab)).toEqual([`${START}&e=depth%3A25&e=depth%3A50`]);
    const behind = await open({ hidden: true });
    behind.size.at = 3_300;
    behind.fire(behind.view, 'pagehide');
    await pass(5_000);
    expect([rest(behind), behind.watchers]).toEqual([[], []]);
    behind.hide(false);
    behind.hide();
    expect(rest(behind).length).toBe(1);
  });
});

describe('which parts were seen', () => {
  it('after a second of half of it, once', async () => {
    const tab = await open();
    tab.sees('home-hero', 0.5);
    await pass(999);
    tab.sees('home-hero', 0.3);
    await pass(5_000);
    tab.hide();
    expect(rest(tab)).toEqual([]);
    tab.hide(false);
    tab.sees('home-hero', 0.6);
    tab.sees('home-team', 1);
    await pass(1_000);
    tab.hide();
    expect(rest(tab)).toEqual([`${START}&e=seen%3Ahome-hero`]);
    tab.hide(false);
    tab.sees('home-hero', 1);
    await pass(2_000);
    tab.hide();
    expect(rest(tab).length).toBe(1);
  });

  it('a second that is cut by leaving the tab does not count', async () => {
    const tab = await open();
    tab.sees('home-hero', 1);
    await pass(600);
    tab.hide();
    await pass(600);
    tab.hide(false);
    await pass(600);
    tab.hide();
    expect(rest(tab)).toEqual([]);
  });

  it('of a part higher than the window as much as fills half the window, also after a turn', async () => {
    const tab = await open({
      prepare: ({ document }) => {
        const part = document.querySelector('#s-home-hero');
        Object.defineProperty(part, 'offsetHeight', { value: 4_000 });
      },
    });
    const of = () =>
      tab.watchers.filter(({ section }) => section?.id === 's-home-hero').map((w) => w.options);
    expect(of()).toEqual([{ threshold: 0.1 }]);
    tab.size.window = 400;
    tab.fire(tab.view, 'resize');
    await pass(300);
    expect(of()).toEqual([{ threshold: 0.05 }]);
    tab.sees('home-hero', 0.05);
    await pass(1_000);
    tab.hide();
    expect(rest(tab)).toEqual([`${START}&e=seen%3Ahome-hero`]);
  });
});

describe('which links were followed', () => {
  const click = (tab: Tab, selector: string, init: object = {}) =>
    tab.fire(selector, 'click', { button: 0, ...init });
  const LINKS = `
    <a href="mailto:anna.berg@private.example.test?subject=Secret">Anna</a>
    <a href="tel:+46701234567">Call Anna</a>
    <a href="https://other.example.test/anna.berg@private.example.test"><b id="deep">Other</b></a>
    <a href="/en/team">Team</a><a href="#s-home-services">Down</a><a>None</a>
    <a href="whatsapp://send?text=Secret">Chat</a>`;
  const withLinks: Nature = {
    prepare: ({ document }) => {
      const part = document.querySelector('#s-home-hero') as HTMLElement;
      part.innerHTML = LINKS;
    },
  };

  it('by the section, the place and the kind, never by the address', async () => {
    const tab = await open(withLinks);
    click(tab, '#s-home-hero a:not([href])');
    for (const href of ['mailto', 'tel', '#s-home']) click(tab, `#s-home-hero a[href^="${href}"]`);
    expect(rest(tab)).toEqual([]);
    // These leave the page, as far as anybody can tell, so what waits goes before them.
    click(tab, '#deep');
    click(tab, '#s-home-hero a[href^="whatsapp"]');
    click(tab, '#s-home-hero a[href="/en/team"]');
    const link = (ref: string) => `&e=click%3Ahome-hero.${ref}`;
    expect(rest(tab)).toEqual([
      START + link('1.mail') + link('2.phone') + link('5.page') + link('3.web'),
      START + link('6.web'),
      START + link('4.page'),
    ]);
    expect(tab.browser.log.slice(1).every(({ beacon }) => beacon)).toBe(true);
    expect(JSON.stringify(tab.browser.log)).not.toMatch(/anna|berg|private|4670|secret|other/i);
    for (const event of tab.browser.events) expect(eventOf(event)).not.toBeNull();
  });

  it('a link of the frame has no section, and its place does not count the question', async () => {
    const tab = await open();
    const frame = [...tab.page.querySelectorAll('a[href]')].filter(
      (a) => !a.closest('#main > section, .visits') && a.id !== 'visits-link',
    );
    click(tab, '.skip');
    click(tab, '.site-footer a');
    const place = frame.indexOf(tab.$('.site-footer a')) + 1;
    expect(rest(tab)).toEqual([`${START}&e=click%3A-.1.page&e=click%3A-.${place}.page`]);
  });

  it('the middle button follows a link too, the right one does not', async () => {
    const tab = await open(withLinks);
    tab.fire('#deep', 'auxclick', { button: 2 });
    expect(rest(tab)).toEqual([]);
    tab.fire('#deep', 'auxclick', { button: 1 });
    expect(rest(tab)).toEqual([`${START}&e=click%3Ahome-hero.3.web`]);
  });

  it('a part that stops the event does not keep it', async () => {
    const tab = await open(withLinks);
    tab.$('#s-home-hero').addEventListener('click', (event) => event.stopPropagation());
    click(tab, '#deep');
    expect(rest(tab).length).toBe(1);
  });

  it('what is done in the question and at its link is not told', async () => {
    const tab = await open();
    tab.openByLink();
    const more = tab.page.createElement('a');
    more.href = '/en/privacy';
    tab.question.append(more);
    click(tab, '.visits a');
    tab.fire('.visits input[name="stats"]', 'input');
    tab.fire('.visits details', 'click');
    tab.hide();
    expect(rest(tab)).toEqual([]);
  });

  it('100 clicks are five messages of 20, and a link beyond the 50th is not told', async () => {
    const tab = await open({
      prepare: ({ document }) => {
        const part = document.querySelector('#s-home-hero') as HTMLElement;
        part.innerHTML = Array.from(
          { length: 51 },
          (_, i) => `<a id="l${i + 1}" href="#a">a</a>`,
        ).join('');
      },
    });
    for (let i = 0; i < 100; i++) click(tab, '#l50');
    click(tab, '#l51');
    tab.hide();
    expect(rest(tab)).toEqual(
      Array.from({ length: 5 }, () => START + '&e=click%3Ahome-hero.50.page'.repeat(20)),
    );
  });
});

describe('forms', () => {
  const FORM = `<form id="f" name="zq7form" action="/_s/form" method="post">
      <label>zq7label <input id="name" name="closest" value="zq7value"></label>
      <textarea id="text" name="zq7field"></textarea>
      <select id="pick" name="contains"><option>zq7option</option></select>
      <button id="go" value="zq7button">zq7go</button></form>
    <input id="alone">`;
  const withForm: Nature = {
    prepare: ({ document }) => {
      (document.querySelector('#s-home-contact') as HTMLElement).innerHTML = FORM;
    },
  };

  it('begun and sent are told once, and not a letter of what was typed', async () => {
    const tab = await open(withForm);
    tab.fire('#alone', 'input');
    for (const letter of 'zq7secret') {
      tab.$<HTMLInputElement>('#name').value += letter;
      tab.$<HTMLTextAreaElement>('#text').value += letter;
      for (const type of ['keydown', 'input', 'keyup', 'change']) {
        tab.fire('#name', type, { key: letter, data: letter });
        tab.fire('#text', type, { key: letter, data: letter });
      }
    }
    // A part that takes the sending into its own hands.
    tab.$('#f').addEventListener('submit', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    tab.fire('#f', 'submit');
    tab.fire('#f', 'submit');
    tab.hide();
    expect(rest(tab)).toEqual([`${START}&e=form%3Ahome-contact&e=sent%3Ahome-contact`]);
    expect(JSON.stringify(tab.browser.log)).not.toMatch(/zq7/i);
  });

  it('an answer given after a form was filled holds none of it either', async () => {
    const tab = new Tab(new Browser(), withForm);
    await settle();
    tab.$<HTMLInputElement>('#name').value = 'zq7secret';
    tab.fire('#name', 'input');
    tab.press('all');
    await pass(2_100);
    tab.fire('#name', 'input');
    tab.hide();
    // What was begun before the yes is not told; what goes on after it is.
    expect(tab.browser.events).toEqual(['view', 'form:home-contact']);
    expect(JSON.stringify(tab.browser.log)).not.toMatch(/zq7/i);
  });
});

it('hidden and shown three times: nothing is told twice', async () => {
  const tab = await open();
  for (let i = 0; i < 3; i++) {
    await tab.scrollTo(1_300);
    tab.sees('home-hero', 1);
    await pass(1_000);
    tab.hide();
    tab.fire(tab.view, 'pagehide');
    tab.hide(false);
  }
  expect(tab.browser.events).toEqual(['view', 'depth:25', 'depth:50', 'seen:home-hero']);
  expect(tab.browser.told.length).toBe(2);
});

it('20 that wait leave at once', async () => {
  const tab = await open();
  const click = () => tab.fire('#s-home-contact a[href^="tel:"]', 'click', { button: 0 });
  for (let i = 0; i < 19; i++) click();
  expect(rest(tab)).toEqual([]);
  click();
  expect(rest(tab).length).toBe(1);
});

it.each<[string, Nature, string[]]>([
  ['sendBeacon', { beacons: false }, ['view']],
  ['IntersectionObserver', { observers: false }, ['view', 'depth:25', 'depth:50']],
])('without %s there is no error, and less is told', async (_name, nature, told) => {
  const tab = await open(nature);
  tab.sees('home-hero', 1);
  await tab.scrollTo(1_300);
  tab.hide();
  tab.fire('#s-home-hero a', 'click', { button: 0 });
  tab.hide(false);
  expect(tab.browser.events.filter((event) => !event.startsWith('click'))).toEqual(told);
});

it('the text of the page is in no request', async () => {
  const tab = await open();
  for (const { id } of tab.page.querySelectorAll('#main > section')) tab.sees(id.slice(2), 1);
  await pass(1_000);
  await tab.scrollTo(4_000);
  for (const link of tab.page.querySelectorAll('a[href]:not(#visits-link)')) {
    tab.fire(link, 'click', { button: 0 });
  }
  tab.hide();
  const shape = new RegExp(`^${START}(&e=[a-z]+(%3A[A-Za-z0-9.-]+)?)+(&from=%2F)?$`);
  for (const body of tab.browser.told) expect(body).toMatch(shape);
  for (const event of tab.browser.events) expect(eventOf(event)).not.toBeNull();
});
