// The secret of a public link (QU23.21): out of the address before anything reads it, kept under one
// key for this tab only, and what does not count as a token.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepListeners, openInTab, TOKEN_A, TOKEN_B } from './link-support';

const KEY = 'erp.portal.link';
const END = '2030-01-01T12:00:00.000Z';

/** The page is loaded at `path`: the module starts anew, `sessionStorage` stays. */
async function load(path: string) {
  dropListeners();
  dropListeners = keepListeners();
  vi.resetModules();
  window.history.replaceState(null, '', path);
  return import('../src/link-token');
}
const kept = () => sessionStorage.getItem(KEY);

let dropListeners = () => {};
beforeEach(() => sessionStorage.clear());
afterEach(() => {
  dropListeners();
  dropListeners = () => {};
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the first import of the app', () => {
  it('is this module, which imports nothing', () => {
    const importsOf = (file: string) =>
      [...readFileSync(`apps/portal/src/${file}`, 'utf8').matchAll(/^import\b.*$/gm)].map(
        ([line]) => line,
      );
    expect(importsOf('main.tsx')[0]).toBe("import './link-token';");
    expect(importsOf('link-token.ts')).toEqual([]);
  });
});

describe('a link in the address', () => {
  it.each(['/l', '/l/', '/L', '/l?utm=1', '/%6C'])('of %s is taken out and kept', async (path) => {
    const entries = window.history.length;
    const { readToken } = await load(`${path}#${TOKEN_A}`);
    expect(window.location.href).toBe(`${window.location.origin}${path}`);
    expect(window.history.length).toBe(entries);
    expect(readToken()).toEqual({ token: TOKEN_A, expiresAt: null });
    expect(Object.keys(sessionStorage)).toEqual([KEY]);
    expect(localStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });

  it.each([
    ['empty', ''],
    ['too short', TOKEN_A.slice(1)],
    ['too long', `${TOKEN_A}A`],
    ['malformed', `${TOKEN_A.slice(1)}!`],
    ['followed by a line', `${TOKEN_A}%0A`],
    ['an email address', 'email=anna%40alpha.test'],
    ['very long', 'A'.repeat(20_000)],
  ])('that is %s goes too, and is no token', async (_name, hash) => {
    const { readToken } = await load(`/l#${hash}`);
    expect(window.location.href).toBe(`${window.location.origin}/l`);
    expect(readToken()).toBeNull();
    expect(kept()).toBeNull();
  });

  it('that is malformed does not throw the one before away', async () => {
    await load(`/l#${TOKEN_A}`);
    const { readToken } = await load('/l#broken');
    expect(readToken()?.token).toBe(TOKEN_A);
    expect(kept()).not.toContain('broken');
  });

  it('is left alone on every other page', async () => {
    const { readToken } = await load(`/signin#${TOKEN_A}`);
    expect(window.location.hash).toBe(`#${TOKEN_A}`);
    expect(readToken()).toBeNull();
  });
});

describe('what the tab keeps', () => {
  it('is there after a reload, with the end; the same link opened again keeps its end', async () => {
    const first = await load(`/l#${TOKEN_A}`);
    first.setEnd(END);
    const second = await load('/l');
    expect(second.readToken()).toEqual({ token: TOKEN_A, expiresAt: END });
    const third = await load(`/l#${TOKEN_A}`);
    expect(third.readToken()).toEqual({ token: TOKEN_A, expiresAt: END });
  });

  it('goes with another link, its end too', async () => {
    const first = await load(`/l#${TOKEN_A}`);
    first.setEnd(END);
    const { readToken } = await load(`/l#${TOKEN_B}`);
    expect(readToken()).toEqual({ token: TOKEN_B, expiresAt: null });
    expect(kept()).not.toContain(TOKEN_A);
  });

  it('is forgotten when it is told to', async () => {
    const { forgetToken, readToken, setEnd } = await load(`/l#${TOKEN_A}`);
    forgetToken();
    setEnd(END);
    expect(readToken()).toBeNull();
    expect(sessionStorage.length).toBe(0);
    expect((await load('/l')).readToken()).toBeNull();
  });

  it.each([
    ['no JSON', 'x'],
    ['null', 'null'],
    ['a list', '[]'],
    ['a malformed token', JSON.stringify({ token: `${TOKEN_A}A`, expiresAt: END })],
    ['a token that is no text', JSON.stringify({ token: 7 })],
  ])('counts as nothing when it is %s, and goes', async (_name, value) => {
    sessionStorage.setItem(KEY, value);
    const { readToken } = await load('/l');
    expect(readToken()).toBeNull();
    expect(kept()).toBeNull();
  });

  it('has no end when the kept one is no time', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ token: TOKEN_A, expiresAt: 'soon' }));
    expect((await load('/l')).readToken()).toEqual({ token: TOKEN_A, expiresAt: null });
  });

  it('is in memory when the browser refuses the storage', async () => {
    vi.stubGlobal(
      'sessionStorage',
      new Proxy({} as Storage, {
        get() {
          throw new DOMException('refused', 'SecurityError');
        },
      }),
    );
    const { forgetToken, readToken, setEnd } = await load(`/l#${TOKEN_A}`);
    expect(window.location.href).toBe(`${window.location.origin}/l`);
    setEnd(END);
    expect(readToken()).toEqual({ token: TOKEN_A, expiresAt: END });
    forgetToken();
    expect(readToken()).toBeNull();
  });

  it('is not the link before when the new one cannot be written', async () => {
    await load(`/l#${TOKEN_A}`);
    const { sessionStorage: real } = window;
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => real.getItem(key),
      removeItem: (key: string) => real.removeItem(key),
      setItem() {
        throw new DOMException('full', 'QuotaExceededError');
      },
    });
    expect((await load(`/l#${TOKEN_B}`)).readToken()?.token).toBe(TOKEN_B);
    expect(kept()).toBeNull();
  });
});

describe('another link opened in the tab', () => {
  it('takes the place of the first where the browser says only that the hash changed', async () => {
    const { onToken, readToken } = await load(`/l#${TOKEN_A}`);
    const told = vi.fn();
    onToken(told);
    await openInTab(TOKEN_B, false);
    expect(window.location.href).toBe(`${window.location.origin}/l`);
    expect(told).toHaveBeenCalledTimes(1);
    expect(readToken()?.token).toBe(TOKEN_B);
  });

  it('is told once, and nobody after this module sees it in the address', async () => {
    const { onToken, readToken } = await load(`/l#${TOKEN_A}`);
    const told = vi.fn();
    const stop = onToken(told);
    const seen: string[] = [];
    // As the router does, which listens after this module.
    const look = () => seen.push(window.location.href);
    window.addEventListener('popstate', look);
    await openInTab(TOKEN_B);
    window.removeEventListener('popstate', look);
    expect(seen).toEqual([`${window.location.origin}/l`]);
    expect(told).toHaveBeenCalledTimes(1);
    expect(readToken()?.token).toBe(TOKEN_B);
    await openInTab('broken');
    expect(window.location.hash).toBe('');
    expect(told).toHaveBeenCalledTimes(1);
    expect(readToken()?.token).toBe(TOKEN_B);
    stop();
    await openInTab(TOKEN_A);
    expect(told).toHaveBeenCalledTimes(1);
  });
});
