// "Where you are signed in" of the account page, and the words for a browser.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserName } from '../src/views/account/browser-name.ts';
import {
  CHROME,
  device,
  en,
  expectText,
  fake,
  open,
  reset,
  unmount,
  until,
} from './account-harness.ts';

vi.mock('@orpc/client', async () => {
  const { fakeApi } = await import('./account-harness.ts');
  return { createORPCClient: () => fakeApi() };
});
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => true,
}));

const T = en.auth.account.signIns;

const words = { unknown: 'Unknown browser', on: (b: string, s: string) => `${b} on ${s}` };
const M = 'Mozilla/5.0';
const WEBKIT = 'AppleWebKit/537.36 (KHTML, like Gecko)';

describe('browserName', () => {
  it.each([
    [CHROME, 'Chrome on Windows'],
    [
      `${M} (Windows NT 10.0; Win64; x64) ${WEBKIT} Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86`,
      'Edge on Windows',
    ],
    [
      `${M} (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0`,
      'Firefox on Windows',
    ],
    [
      `${M} (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15`,
      'Safari on macOS',
    ],
    [
      `${M} (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1`,
      'Safari on iPhone',
    ],
    [
      `${M} (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1`,
      'Chrome on iPad',
    ],
    [
      `${M} (Linux; Android 10; K) ${WEBKIT} Chrome/131.0.0.0 Mobile Safari/537.36`,
      'Chrome on Android',
    ],
    [
      `${M} (Linux; Android 14; SM-S921B) ${WEBKIT} SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36`,
      'Samsung Internet on Android',
    ],
    [`${M} (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0`, 'Firefox on Linux'],
    [
      `${M} (X11; CrOS x86_64 14541.0.0) ${WEBKIT} Chrome/131.0.0.0 Safari/537.36`,
      'Chrome on ChromeOS',
    ],
    [
      `${M} (Macintosh; Intel Mac OS X 10_15_7) ${WEBKIT} Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0`,
      'Opera on macOS',
    ],
    [
      `${M} (iPhone; CPU iPhone OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15`,
      'Firefox on iPhone',
    ],
    ['curl/8.5.0', 'Unknown browser'],
    [null, 'Unknown browser'],
  ])('%s', (text, said) => {
    expect(browserName(text, words)).toBe(said);
  });

  it('shows nothing of a hostile text, however long', () => {
    const hostile = `<img src=x onerror=alert(1)> ${'Version/1 '.repeat(100_000)}`;
    expect(browserName(hostile, words)).toBe('Unknown browser');
    expect(browserName('<script>x</script> Chrome/1 <b>', words)).toBe('Chrome');
  });
});

describe('where you are signed in', () => {
  beforeAll(async () => {
    reset();
    await import('../src/router.tsx');
    await import('../src/views/account/index.tsx');
    await unmount();
  }, 30_000);
  beforeEach(reset);
  afterEach(unmount);

  const rows = () =>
    [...document.querySelectorAll('li[data-current]')].map((li) => li.textContent ?? '');
  const three = () => [
    device(),
    device({
      id: 's2',
      workspace: 'Acme',
      lastActiveAt: '2026-12-05T10:00:00.000Z',
      methods: ['password', 'totp'],
      userAgent: 'curl/8',
      current: false,
    }),
    device({ id: 's3', lastActiveAt: '2026-11-01T10:00:00.000Z', current: false }),
  ];

  it('lists sign-ins, the newest use first, with browser, times, how, and "This one"', async () => {
    fake.devices = three();
    const app = await open();
    await until(() => expect(rows()).toHaveLength(3));
    expectText(app, T.note);
    const [first, second] = rows();
    expect(first).toContain('Acme');
    expect(first).toContain(T.unknownBrowser);
    expect(first).toContain('With a password and an authenticator app');
    expect(first).toContain('Signed in on Dec 1, 2026');
    expect(first).toContain('Last used on Dec 5, 2026');
    expect(first).not.toContain(T.current);
    expect(second).toContain(T.account);
    expect(second).toContain('Chrome on Windows');
    expect(second).toContain(T.current);
    expect(
      app.button(en.auth.signOut, document.querySelector('li[data-current="true"]') ?? document),
    ).toBeDefined();
  });

  it('ends one; one that is gone already is read again without an error', async () => {
    fake.devices = three();
    const app = await open();
    await until(() => expect(rows()).toHaveLength(3));
    fake.devices = fake.devices.filter((d) => d.id !== 's3');
    await app.press('End the sign-in: Your account, Chrome on Windows');
    await until(() => expect(rows()).toHaveLength(2));
    expect(fake.called.find(([n]) => n === 'signin.deviceEnd')?.[1]).toEqual({ sessionId: 's3' });
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('ends all others after the question that names the workspaces of this browser', async () => {
    fake.devices = three();
    const app = await open();
    await until(() => expect(rows()).toHaveLength(3));
    await app.press(T.endOthers);
    expect(app.dialog()?.textContent).toContain(T.endOthersText);
    expect(fake.called.map(([n]) => n)).not.toContain('signin.devicesEndOthers');
    await app.press(T.endOthers);
    await until(() => expect(rows()).toHaveLength(1));
    expectText(app, T.onlyThis);
    expect(app.button(T.endOthers)).toBeUndefined();
  });

  it('says in a support session that this is not available', async () => {
    fake.errors['signin.devices'] = 'FORBIDDEN';
    const app = await open();
    await until(() => expectText(app, en.auth.account.problem.support));
  });

  it('says that the list could not be read, and tries again', async () => {
    fake.errors['signin.devices'] = 'INTERNAL_SERVER_ERROR';
    const app = await open();
    await until(() => expectText(app, en.auth.account.failed));
    fake.errors = {};
    await app.press(en.auth.secondFactor.tryAgain);
    await until(() => expect(rows()).toHaveLength(1));
  });
});
