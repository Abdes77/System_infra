// Signing in (QU23.7 to QU23.9): both steps, each refusal with its sentence at the field that has the
// focus, one press at a time, the invitation's address, and where a sign-in leads.
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOSTILE_NEXT } from './hostile-next';
import { ANNA, BO, codeInvalid, later, portalServer } from './server';
import {
  BOOTSTRAP,
  buttonOf,
  fieldOf,
  meOf,
  mountPortal,
  press,
  problemOf,
  refusal,
  SERVER_TEXT,
  settle,
  stubFetch,
  type,
  unmountPortal,
} from './support';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const START = 'portal/signin/start';
const VERIFY = 'portal/signin/verify';
const ME = 'rpc/portal/me';
const INVALID =
  'The code is wrong or could not be checked just now. Try it again, or ask for a new one.';
const BUSY = 'Too many tries. Wait a moment, then try again.';
const UNAVAILABLE = 'Signing in is not possible for a moment. Try again in a minute.';
const UNREACHABLE = 'That did not work just now. Check your connection, then try again.';

const page = (): string => document.body.textContent ?? '';
const heading = () => document.querySelector('h1')?.textContent;
const address = (): string =>
  window.location.pathname + window.location.search + window.location.hash;
const pressAnd = async (name: string) => {
  await press(name);
  await settle();
};
const noAnswer = () => {
  throw new TypeError('Failed to fetch');
};

let server: ReturnType<typeof portalServer>;

/** Up to the code field, for `email`. */
async function toCode(email = 'anna@alpha.test') {
  await type('Email', email);
  await pressAnd('Send code');
}

beforeAll(async () => {
  stubFetch(() => refusal(404, 'NOT_FOUND'));
  await import('../src/router');
  vi.unstubAllGlobals();
}, 120_000);

beforeEach(() => {
  server = portalServer();
});

afterEach(async () => {
  const shown = page();
  vi.useRealTimers();
  await unmountPortal();
  vi.unstubAllGlobals();
  expect(shown).not.toContain(SERVER_TEXT);
});

describe('the two steps', () => {
  it('goes from the address to the code to the first page', async () => {
    await mountPortal('/signin');
    expect(heading()).toBe('Sign in');
    expect(fieldOf('Email').autocomplete).toBe('email');
    await toCode(' anna@alpha.test ');
    expect(server.lastBody(START)).toEqual({ email: 'anna@alpha.test' });
    expect(page()).toContain(
      'If anna@alpha.test may sign in here, a code is on its way. It works for 10 minutes.',
    );
    const code = fieldOf('Code');
    expect(document.activeElement).toBe(code);
    expect(code.autocomplete).toBe('one-time-code');
    expect(code.inputMode).toBe('numeric');
    await type('Code', '123 456');
    expect(code.value).toBe('123456');
    const before = server.count(ME);
    await pressAnd('Sign in');
    expect(server.lastBody(VERIFY)).toEqual({
      challengeId: 'challenge-1',
      code: '123456',
      remember: false,
    });
    expect(address()).toBe('/');
    expect(heading()).toBe('Hello, Anna Alpha');
    // Read anew, and once: the first page uses the same answer.
    expect(server.count(ME)).toBe(before + 1);
  });

  it('says the same for an address nobody knows', async () => {
    await mountPortal('/signin');
    await toCode('nobody@else.test');
    expect(page()).toContain('If nobody@else.test may sign in here, a code is on its way.');
  });

  it('takes only digits, also of an Arabic keyboard, and six of them', async () => {
    await mountPortal('/signin');
    await toCode();
    for (const [typed, held] of [
      ['12a-3', '123'],
      ['١٢٣٤٥٦', '123456'],
      ['۱۲۳', '123'],
      ['12345678', '123456'],
    ] as const) {
      await type('Code', typed);
      expect(fieldOf('Code').value).toBe(held);
    }
  });

  it('sends once for a double press, in both steps', async () => {
    await mountPortal('/signin');
    await type('Email', 'anna@alpha.test');
    await act(async () => {
      buttonOf('Send code').click();
      buttonOf('Send code').click();
    });
    await settle();
    expect(server.count(START)).toBe(1);
    await type('Code', '123456');
    const answer = later();
    server.verify = answer.reply;
    await act(async () => {
      buttonOf('Sign in').click();
      buttonOf('Sign in').click();
    });
    await press('Checking…');
    await press('Use another email');
    expect(server.count(VERIFY)).toBe(1);
    expect(fieldOf('Code').value).toBe('123456');
    await act(async () => answer.give(codeInvalid()));
    await settle();
    expect(problemOf('Code')).toBe(INVALID);
  });

  it('goes back to the address with "Use another email"', async () => {
    await mountPortal('/signin');
    await toCode();
    await pressAnd('Use another email');
    expect(fieldOf('Email').value).toBe('anna@alpha.test');
    expect(document.activeElement).toBe(fieldOf('Email'));
    await toCode('bo@beta.test');
    expect(fieldOf('Code').value).toBe('');
    await type('Code', '123456');
    await pressAnd('Sign in');
    expect(heading()).toBe('Hello, Bo Beta');
  });

  it('offers "Stay signed in" when the company does, and sends it', async () => {
    await mountPortal('/signin');
    await toCode();
    const box = document.querySelector<HTMLButtonElement>('[role="checkbox"]');
    expect(document.querySelector(`label[for="${box?.id}"]`)?.textContent).toBe('Stay signed in');
    expect(box?.getAttribute('aria-checked')).toBe('false');
    await act(async () => box?.click());
    await type('Code', '123456');
    await pressAnd('Sign in');
    expect(server.lastBody(VERIFY)).toMatchObject({ remember: true });
  });

  it('does not offer "Stay signed in" otherwise', async () => {
    server.bootstrap = () => Response.json({ ...BOOTSTRAP, remember: false });
    await mountPortal('/signin');
    await toCode();
    expect(document.querySelector('[role="checkbox"]')).toBeNull();
    await type('Code', '123456');
    await pressAnd('Sign in');
    expect(server.lastBody(VERIFY)).toMatchObject({ remember: false });
  });

  it('sends a new code after 30 s, and tells how long that is without saying it aloud', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountPortal('/signin');
    await toCode();
    const button = buttonOf('Send a new code');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    const wait = document.getElementById(button.getAttribute('aria-describedby') ?? '');
    expect(wait?.textContent).toMatch(/^You can ask for a new code in (30|29) seconds\.$/);
    expect(wait?.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    await pressAnd('Send a new code');
    expect(server.count(START)).toBe(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(31_000)));
    expect(button.getAttribute('aria-disabled')).toBe('false');
    expect(button.getAttribute('aria-describedby')).toBeNull();
    await type('Code', '1234');
    await pressAnd('Send a new code');
    expect(server.count(START)).toBe(2);
    expect(page()).toContain('a new code is on its way. Only the newest code works.');
    expect(fieldOf('Code').value).toBe('');
    expect(document.activeElement).toBe(fieldOf('Code'));
    expect(buttonOf('Send a new code').getAttribute('aria-disabled')).toBe('true');
    await type('Code', '123456');
    await pressAnd('Sign in');
    expect(server.lastBody(VERIFY)).toMatchObject({ challengeId: 'challenge-2' });
    expect(heading()).toBe('Hello, Anna Alpha');
  });
});

describe('refusals', () => {
  it.each([
    ['', 'Enter your email address.'],
    ['anna', 'Enter a whole email address, such as name@example.com.'],
  ])('asks for a whole address in place of "%s", and sends nothing', async (typed, sentence) => {
    await mountPortal('/signin');
    await toCode(typed);
    expect(problemOf('Email')).toBe(sentence);
    expect(document.activeElement).toBe(fieldOf('Email'));
    expect(server.count(START)).toBe(0);
  });

  it.each<[string, () => Response, string]>([
    [
      '400',
      () => Response.json({ code: 'BAD_REQUEST' }, { status: 400 }),
      'Enter a whole email address, such as name@example.com.',
    ],
    ['429', () => refusal(429, 'RATE_LIMITED', { retryAfterSeconds: 9 }), BUSY],
    ['429 of a busy company', () => refusal(429, 'TENANT_BUSY'), BUSY],
    ['503', () => refusal(503, 'SERVICE_UNAVAILABLE'), UNAVAILABLE],
    ['503 of a move', () => refusal(503, 'TENANT_MOVING'), UNAVAILABLE],
    ['500', () => new Response('<html>', { status: 500 }), UNREACHABLE],
    ['no answer', noAnswer, UNREACHABLE],
    ['an answer without a challenge', () => Response.json({}), UNREACHABLE],
  ])('%s at the address', async (_name, fails, sentence) => {
    const start = server.start;
    server.start = fails;
    await mountPortal('/signin');
    await toCode();
    expect(problemOf('Email')).toBe(sentence);
    expect(document.activeElement).toBe(fieldOf('Email'));
    // Nothing was tried again by itself, no toast beside the sentence, and the next press goes on.
    expect(server.count(START)).toBe(1);
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(0);
    server.start = start;
    await pressAnd('Send code');
    expect(fieldOf('Code')).toBeDefined();
  });

  it.each<[string, () => Response, string]>([
    ['CODE_INVALID', codeInvalid, INVALID],
    ['429', () => refusal(429, 'RATE_LIMITED'), BUSY],
    ['503', () => refusal(503, 'TENANT_MOVING'), UNAVAILABLE],
    ['no answer', noAnswer, UNREACHABLE],
  ])('%s at the code, which stays typed', async (_name, fails, sentence) => {
    const verify = server.verify;
    server.verify = fails;
    await mountPortal('/signin');
    await toCode();
    await type('Code', '123456');
    await pressAnd('Sign in');
    expect(problemOf('Code')).toBe(sentence);
    expect(document.activeElement).toBe(fieldOf('Code'));
    expect(fieldOf('Code').value).toBe('123456');
    expect(server.count(VERIFY)).toBe(1);
    server.verify = verify;
    await pressAnd('Sign in');
    expect(heading()).toBe('Hello, Anna Alpha');
  });

  // A sign-out does not name its build (`session.test.tsx`); a sign-in still does.
  it('refuses both steps to a page of an old build, and offers the new one', async () => {
    const offer = () => document.querySelector('[data-slot="refresh-line"]')?.textContent;
    await mountPortal('/signin');
    server.minBuild = 'build-test-next';
    await toCode();
    expect(problemOf('Email')).toBe(UNREACHABLE);
    expect(offer()).toContain('A new version is there.');
    server.minBuild = '';
    await pressAnd('Send code');
    await type('Code', '123456');
    server.minBuild = 'build-test-next';
    await pressAnd('Sign in');
    expect(problemOf('Code')).toBe(UNREACHABLE);
    expect(server.cookie).toBeNull();
  });

  it('asks for all six digits, and sends nothing', async () => {
    await mountPortal('/signin');
    await toCode();
    await type('Code', '12345');
    await pressAnd('Sign in');
    expect(problemOf('Code')).toBe('Enter the 6 digits of the code from the email.');
    expect(server.count(VERIFY)).toBe(0);
  });

  it('says that the browser did not keep the sign-in', async () => {
    server.verify = () => Response.json({ ok: true });
    await mountPortal('/signin');
    await toCode();
    await type('Code', '123456');
    await pressAnd('Sign in');
    expect(problemOf('Code')).toBe(
      'Your browser did not keep the sign-in. Allow cookies for this page, then ask for a new code.',
    );
    expect(address()).toBe('/signin');
  });

  it('shows why there is no portal when it went away meanwhile', async () => {
    await mountPortal('/signin');
    server.start = () => refusal(404, 'NOT_FOUND');
    server.bootstrap = () => refusal(404, 'NOT_FOUND');
    await toCode();
    expect(heading()).toBe('There is no portal at this address');
  });

  it('goes on to the page, with "Try again", when only `portal.me` does not answer', async () => {
    await mountPortal('/signin?next=/profile');
    await toCode();
    await type('Code', '123456');
    const me = server.me;
    server.me = noAnswer;
    await pressAnd('Sign in');
    expect(address()).toBe('/profile');
    expect(heading()).toBe('The portal could not be loaded');
    server.me = me;
    await pressAnd('Try again');
    expect(heading()).toBe('Your profile');
  });
});

describe('where it leads', () => {
  const signIn = async () => {
    await toCode();
    await type('Code', '123456');
    await pressAnd('Sign in');
  };

  it('asks who is there before a page, and leads back to it', async () => {
    await mountPortal('/profile');
    expect(address()).toBe('/signin?next=%2Fprofile');
    await signIn();
    expect(address()).toBe('/profile');
    expect(heading()).toBe('Your profile');
  });

  it('leads to the first page without a `next`, and does not name it in the address', async () => {
    await mountPortal('/');
    expect(address()).toBe('/signin');
    await signIn();
    expect(address()).toBe('/');
  });

  it('follows no hostile `next`', async () => {
    await mountPortal('/signin');
    const texts = HOSTILE_NEXT.filter((value) => typeof value === 'string');
    expect(texts.length).toBeGreaterThanOrEqual(30);
    const { router } = await import('../src/router');
    for (const next of texts) {
      const { search } = router.parseLocation({
        ...router.history.location,
        search: `?next=${encodeURIComponent(next)}`,
      });
      const route = router.routesByPath['/signin'];
      const validate = route.options.validateSearch as (s: object) => { next?: string };
      expect(validate(search).next, next).toBeUndefined();
    }
  });

  it.each([
    'https://evil.example/profile',
    '//evil.example',
    '/\\evil.example',
    '/api/portal/signout',
    '/signin?left=1',
  ])('signs in and stays on the portal with next=%s', async (next) => {
    await mountPortal(`/signin?next=${encodeURIComponent(next)}`);
    const { origin } = window.location;
    // It is gone from the address, too.
    expect(address()).toBe('/signin');
    await signIn();
    expect(window.location.href).toBe(`${origin}/`);
    expect(heading()).toBe('Hello, Anna Alpha');
  });
});

describe('an invitation', () => {
  it('puts the address into the field, as a value, and takes it out of the address bar', async () => {
    await mountPortal('/signin#email=a%2Bb%2540%3Cb%3Ex%3C%2Fb%3E%40alpha.test');
    // Decoded once.
    expect(fieldOf('Email').value).toBe('a+b%40<b>x</b>@alpha.test');
    expect(document.querySelector('form b')).toBeNull();
    expect(address()).toBe('/signin');
  });

  it('keeps `next` beside it', async () => {
    await mountPortal('/signin?next=%2Fprofile#email=anna%40alpha.test');
    expect(address()).toBe('/signin?next=%2Fprofile');
    expect(fieldOf('Email').value).toBe('anna@alpha.test');
  });

  it.each(['#email=%E0%A4%A', `#email=${'x'.repeat(250)}%40a.test`, '#token=secret'])(
    'takes nothing from %s, and it leaves the address bar all the same',
    async (hash) => {
      await mountPortal(`/signin${hash}`);
      expect(fieldOf('Email').value).toBe('');
      expect(address()).toBe('/signin');
    },
  );

  it('takes one that is opened while the page is there', async () => {
    const { router } = await mountPortal('/signin#email=anna%40alpha.test');
    await act(async () => {
      window.history.replaceState(null, '', '/signin#email=bo%40beta.test');
      router.history.notify({ type: 'REPLACE' });
    });
    await settle();
    expect(fieldOf('Email').value).toBe('bo@beta.test');
    expect(address()).toBe('/signin');
  });

  it('leads who is signed in to the first page, for their own address or for none', async () => {
    server.cookie = ANNA;
    for (const hash of ['#email=ANNA%40alpha.test', '']) {
      await mountPortal(`/signin${hash}`);
      expect(address(), hash).toBe('/');
      expect(heading()).toBe('Hello, Anna Alpha');
      await unmountPortal();
    }
  });

  it('for another address asks, and "Stay" stays', async () => {
    server.cookie = ANNA;
    await mountPortal('/signin#email=bo%40beta.test');
    expect(page()).toContain('You are signed in as anna@alpha.test');
    expect(server.count('portal/signout')).toBe(0);
    await pressAnd('Stay');
    expect(address()).toBe('/');
    expect(heading()).toBe('Hello, Anna Alpha');
  });

  it('for another address signs out and goes on as the other', async () => {
    server.cookie = ANNA;
    await mountPortal('/signin#email=bo%40beta.test');
    const answer = later();
    const signout = server.signout;
    server.signout = answer.reply;
    await pressAnd('Sign out and go on as bo@beta.test');
    expect(address()).toBe('/signin?left=1');
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Signing you out');
    expect(page()).not.toContain('anna@alpha.test');
    const asked = server.count(ME);
    await act(async () => answer.give(await signout({})));
    await settle();
    expect(address()).toBe('/signin');
    expect(server.count(ME)).toBeLessThanOrEqual(asked + 1);
    expect(fieldOf('Email').value).toBe('bo@beta.test');
    expect(document.activeElement).toBe(fieldOf('Email'));
    await pressAnd('Send code');
    await type('Code', '123456');
    await pressAnd('Sign in');
    expect(heading()).toBe('Hello, Bo Beta');
  });

  it('never leads into the pages of somebody else than who typed the code', async () => {
    // The browser kept the cookie of Anna in place of the new one.
    await mountPortal('/signin');
    await toCode('bo@beta.test');
    server.verify = () => {
      server.cookie = meOf();
      return Response.json({ ok: true });
    };
    await type('Code', '123456');
    await pressAnd('Sign in');
    expect(address()).toBe('/signin');
    expect(page()).toContain('You are signed in as anna@alpha.test');
    expect(buttonOf(`Sign out and go on as ${BO.portalUser.email}`)).toBeDefined();
  });
});
