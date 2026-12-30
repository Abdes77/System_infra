// The root view of the portal (QU23.4 to QU23.6), with the app's real modules and `fetch` answered
// here: the company's look, why there is no page, a portal that goes while its page is open, one
// toast however many calls are refused, the quiet line, the line for a new build, an address without
// a page; in English and in the test language, from the cut catalog alone.
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answer,
  BOOTSTRAP,
  buttonOf,
  configOf,
  isBootstrap,
  meOf,
  mountPortal,
  pathOf,
  press,
  refusal,
  SERVER_TEXT,
  settle,
  stubFetch,
  unmountPortal,
} from './support';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What bootstrap answers; a test changes it. */
let portal: () => Response | Promise<Response>;
/** What every other call is answered. */
let other: (request: Request) => Response | Promise<Response>;
let requests: Request[] = [];
const open = (more: object = {}) => Response.json({ ...BOOTSTRAP, ...more });
const page = (): string => document.body.textContent ?? '';
const asked = (): number => requests.filter(isBootstrap).length;
const el = document.documentElement;

/** Nobody is signed in. */
const nobody = () => refusal(401, 'UNAUTHENTICATED');

/** Draws the app with the answers of the test, at the page that needs no session. */
async function mount(path = '/signin', lang?: string) {
  requests = stubFetch((request) => (isBootstrap(request) ? portal() : other(request)));
  return mountPortal(path, lang);
}

// The first import compiles the app, which has the time of a hook.
beforeAll(async () => {
  stubFetch(() => refusal(404, 'NOT_FOUND'));
  await import('../src/router');
  vi.unstubAllGlobals();
}, 120_000);

beforeEach(() => {
  other = nobody;
});

afterEach(async () => {
  // No text of the server is ever shown, whatever the test did.
  const shown = page();
  vi.useRealTimers();
  await unmountPortal();
  vi.unstubAllGlobals();
  document.title = '';
  expect(shown).not.toContain(SERVER_TEXT);
});

describe('the look of the company', () => {
  it('has its logo, title, colours, pack and mode', async () => {
    portal = () =>
      open({
        title: { en: 'Help centre' },
        logoUrl: '/api/portal/logo',
        colors: { primary: '#123456', accent: '#abcdef' },
        design: 'compact-dark-topbar',
        mode: 'light',
      });
    await mount('/signin');
    expect(document.title).toBe('Help centre');
    expect(page()).toContain('Help centre');
    const logo = document.querySelector('img');
    expect(logo?.getAttribute('src')).toBe('/api/portal/logo');
    expect(logo?.alt).toBe('Acme Trading');
    expect(el.style.getPropertyValue('--primary')).toBe('#123456');
    expect(el.style.getPropertyValue('--accent')).toBe('#abcdef');
    expect(el.getAttribute('data-design')).toBe('compact-dark-topbar');
    expect(el.classList.contains('dark')).toBe(false);
    // The pack's own appearance is dark: without a fixed mode it shows.
    await unmountPortal();
    portal = () => open({ design: 'compact-dark-topbar' });
    await mount();
    expect(el.classList.contains('dark')).toBe(true);
    expect(document.title).toBe('Acme Trading');
    expect(page()).toContain('Acme Trading');
  });

  it('does without a hostile colour, an unknown pack and a logo that does not load', async () => {
    portal = () =>
      open({
        logoUrl: '/api/portal/logo',
        colors: { primary: 'url(//elsewhere.example)' },
        design: 'no-such-pack',
      });
    await mount();
    expect(el.style.getPropertyValue('--primary')).toBe('');
    expect(el.getAttribute('data-design')).toBe('default');
    await act(async () => {
      document.querySelector('img')?.dispatchEvent(new Event('error'));
    });
    expect(document.querySelector('img')).toBeNull();
    expect(page()).toContain('Acme Trading');
  });
});

describe('no page to show', () => {
  it('says that there is no portal at this address', async () => {
    portal = () => refusal(404, 'NOT_FOUND');
    await mount();
    expect(document.querySelector('h1')?.textContent).toBe('There is no portal at this address');
    expect(document.title).toBe('There is no portal at this address');
    expect(document.querySelector('button')).toBeNull();
  });

  it('says that it is not available, with the name of the company', async () => {
    portal = () => open({ locked: true });
    await mount('/signin');
    expect(document.querySelector('h1')?.textContent).toBe(
      'The portal is not available at the moment',
    );
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Acme Trading');
  });

  it.each<[string, () => Response]>([
    [
      'no answer',
      () => {
        throw new TypeError('no network');
      },
    ],
    ['429', () => refusal(429, 'RATE_LIMITED', { retryAfterSeconds: 1 })],
    ['503', () => refusal(503, 'SERVICE_UNAVAILABLE')],
  ])('%s: could not be loaded, and "Try again" asks once more', async (_name, fails) => {
    portal = fails;
    await mount();
    expect(document.querySelector('h1')?.textContent).toBe('The portal could not be loaded');
    expect(asked()).toBe(1);
    let give: (answer: Response) => void = () => {};
    portal = () =>
      new Promise((resolve) => {
        give = resolve;
      });
    await press('Try again');
    // A second press while it is asked does nothing.
    await press('Loading…');
    expect(asked()).toBe(2);
    await act(async () => give(open()));
    await settle();
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(page()).toContain('Acme Trading');
  });

  it('says that it loads when bootstrap takes a while', async () => {
    portal = () => new Promise(() => {});
    await mount();
    expect(page()).toBe('');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1050));
    });
    expect(page()).toBe('Loading…');
  });

  it('shows an address without a page as not found, with the way home', async () => {
    portal = () => open();
    other = (request) => answer(pathOf(request) === 'rpc/portal/config' ? configOf() : meOf());
    const { router } = await mount('/no/such/page');
    expect(document.querySelector('h1')?.textContent).toBe('Page not found');
    const home = document.querySelector('a');
    expect(home?.textContent).toBe('Go to the start page');
    expect(home?.getAttribute('href')).toBe('/');
    await act(async () => home?.click());
    await settle();
    expect(router.state.location.pathname).toBe('/');
    expect(document.querySelector('h1')?.textContent).toBe('Hello, Anna Alpha');
  });
});

describe('the portal goes while its page is open', () => {
  it.each<[string, () => Response, string]>([
    ['404', () => refusal(404, 'NOT_FOUND'), 'There is no portal at this address'],
    ['locked', () => open({ locked: true }), 'The portal is not available at the moment'],
    ['a portal', () => open(), 'The portal could not be loaded'],
  ])('bootstrap answers %s', async (_name, now, title) => {
    portal = () => open();
    const { portalApi, onEmpty } = await mount();
    other = () => refusal(404, 'NOT_FOUND');
    const emptied: string[] = [];
    onEmpty(() => {
      emptied.push('session');
      throw new Error('a cache that fails to empty');
    });
    onEmpty(() => emptied.push('runtime'));
    onEmpty(() => emptied.push('taken out'))();
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    let give: () => void = () => {};
    portal = () =>
      new Promise((resolve) => {
        give = () => resolve(now());
      });
    await act(async () => {
      // Both are refused at once, as on a page that polls.
      await Promise.allSettled([portalApi.portal.me(), portalApi.portal.config()]);
    });
    said.mockRestore();
    expect(new Set(emptied)).toEqual(new Set(['session', 'runtime']));
    // The page is gone before bootstrap has answered, and it is asked once.
    expect(document.querySelector('[data-slot="auth-layout"]')).toBeNull();
    expect(asked()).toBe(2);
    await act(async () => give());
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe(title);
  });

  it('comes back with "Try again" when the portal is there after all', async () => {
    portal = () => open();
    const { portalApi } = await mount();
    other = () => refusal(402, 'TENANT_LOCKED');
    await act(async () => {
      await Promise.allSettled([portalApi.portal.me()]);
    });
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe('The portal could not be loaded');
    other = nobody;
    await press('Try again');
    await settle();
    expect(document.querySelector('[data-slot="auth-layout"]')).not.toBeNull();
  });
});

describe('what is said about the whole page', () => {
  const toasts = () =>
    [...document.querySelectorAll('[data-sonner-toast]')].map((toast) => toast.textContent);

  it('says one thing for five calls refused at once, for each kind in its own words', async () => {
    portal = () => open();
    const { portalApi } = await mount();
    const five = (code: string) => {
      other = () => refusal(400, code);
      return act(async () => {
        await Promise.allSettled(
          Array.from({ length: 5 }, () => portalApi.portal.profileSet({ name: 'Anna' })),
        );
      });
    };
    const said: string[] = [];
    for (const code of [
      'RATE_LIMITED',
      'TENANT_READ_ONLY',
      'QUOTA_EXCEEDED',
      'SERVICE_UNAVAILABLE',
    ]) {
      await five(code);
      await settle();
      const now = toasts().filter((text) => !said.includes(text ?? ''));
      expect(now, code).toHaveLength(1);
      said.push(now[0] ?? '');
    }
    expect(said).toEqual([
      'Too many requests: try again in a few seconds.',
      'Nothing can be changed at the moment. Your change was not saved.',
      'Nothing more can be added at the moment. Your change was not saved.',
      'The service is briefly unavailable. Please try again in a minute.',
    ]);
    await five('TENANT_MOVING');
    await settle();
    expect(toasts()).toHaveLength(4);
  });

  it('shows one quiet line after 4 s of waiting, and takes it away with the answer', async () => {
    portal = () => open();
    const { portalApi } = await mount();
    const line = 'This takes a moment, trying again';
    // The toasts of the test before may still be on their way out.
    const before = toasts();
    let ready = false;
    other = () => (ready ? answer({}) : refusal(429, 'RATE_LIMITED', { retryAfterSeconds: 6 }));
    vi.useFakeTimers();
    const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const calls = Promise.allSettled([portalApi.portal.me(), portalApi.portal.config()]);
    await pass(3900);
    expect(page()).not.toContain(line);
    await pass(200);
    const status = document.querySelectorAll('[role="status"]');
    expect(status).toHaveLength(1);
    expect(status[0]?.textContent).toBe(line);
    ready = true;
    await pass(2000);
    await calls;
    expect(page()).not.toContain(line);
    expect(toasts()).toEqual(before);
  });

  it('says that a new version is there, also when the first call hears it', async () => {
    portal = () => refusal(426, 'REFRESH_REQUIRED', { minBuild: 'x' });
    await mount();
    expect(document.querySelectorAll('[data-slot="refresh-line"]')).toHaveLength(1);
    expect(page()).toContain('A new version is there.');
    expect(buttonOf('Load again')).toBeDefined();
  });

  it('is in the test language, from the end to the start', async () => {
    portal = () => refusal(404, 'NOT_FOUND');
    await mount('/signin', 'ar-XB');
    expect(el.dir).toBe('rtl');
    // Every text of the test language stands in these brackets; a missing one would be its key.
    expect(document.querySelector('h1')?.textContent).toMatch(/^⟦.+⟧$/);
    expect(document.querySelector('p.text-muted-foreground')?.textContent).toMatch(/^⟦.+⟧$/);
  });
});
