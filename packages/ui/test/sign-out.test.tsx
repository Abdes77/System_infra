// What stands in the place of every page while the server has not confirmed a sign-out
// (`../src/sign-out.tsx`): when it asks again, that it never stops, and what follows.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askSignOut,
  askSignOutNow,
  type SignOutAnswer,
  SignOutGuard,
  signOutOf,
  stillSignedIn,
  untilSignedOut,
} from '../src/sign-out';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let answer: SignOutAnswer;
let asked: number;
let order: string[];
const ask = async () => {
  asked += 1;
  return answer;
};
const drop = () => void order.push('drop');
let follow: () => unknown;

beforeEach(async () => {
  vi.useFakeTimers();
  answer = 'refused';
  asked = 0;
  order = [];
  follow = () => void order.push('left');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <SignOutGuard text={(key) => key} onLeft={() => follow()}>
        the page
      </SignOutGuard>,
    ),
  );
});
afterEach(async () => {
  answer = 'done';
  await pass(60_000);
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const begin = (first: SignOutAnswer = 'refused') =>
  act(async () => void untilSignedOut(ask, first, drop));
const button = () => host.querySelector('button');

describe('a sign-out that is not confirmed', () => {
  it('asks after 2, 5, 15 and 30 seconds, then every 30 seconds without end', async () => {
    await begin();
    expect(stillSignedIn()).toBe(true);
    expect(host.textContent).not.toContain('the page');
    for (const [ms, n] of [
      [1_999, 0],
      [1, 1],
      [4_999, 1],
      [1, 2],
      [15_000, 3],
      [30_000, 4],
      [3_600_000, 124],
    ] as const) {
      await pass(ms);
      expect(asked).toBe(n);
    }
    expect(host.textContent).toContain('title.refused');
  });

  it.each([
    ['the connection is back', () => window.dispatchEvent(new Event('online'))],
    ['the page is shown again', () => window.dispatchEvent(new Event('pageshow'))],
    ['the tab is looked at', () => document.dispatchEvent(new Event('visibilitychange'))],
    ['the button is pressed', () => button()?.click()],
  ])('asks at once when %s, and begins its waits anew', async (_, happens) => {
    await begin('unknown');
    await pass(30_000);
    const before = asked;
    await act(async () => void happens());
    expect(asked).toBe(before + 1);
    await pass(2_000);
    expect(asked).toBe(before + 2);
  });

  it('asks at once when it is told to, and only while a try is waited for', async () => {
    // No sign-out under way: nothing to ask.
    askSignOutNow();
    expect([asked, stillSignedIn()]).toEqual([0, false]);
    await begin();
    await pass(1_000);
    await act(async () => askSignOutNow());
    expect(asked).toBe(1);
    // The waits begin anew, as after the button.
    await pass(2_000);
    expect(asked).toBe(2);
    answer = 'done';
    await act(async () => askSignOutNow());
    await pass(0);
    expect([asked, stillSignedIn()]).toEqual([3, false]);
    askSignOutNow();
    expect(asked).toBe(3);
  });

  it('confirmed: forgets once more, leads on, and only then draws a page', async () => {
    let arrive = () => {};
    follow = () => {
      order.push('left');
      return new Promise<void>((resolve) => {
        arrive = resolve;
      });
    };
    await begin();
    answer = 'done';
    await pass(2_000);
    expect(order).toEqual(['drop', 'left']);
    expect(stillSignedIn()).toBe(false);
    expect(host.textContent).toBe('');
    await act(async () => arrive());
    expect(host.textContent).toBe('the page');
  });

  it('leads on also when the forgetting fails', async () => {
    const failing = untilSignedOut(ask, 'refused', () => Promise.reject(new Error('no storage')));
    failing.catch(() => {});
    answer = 'done';
    await pass(2_000);
    await expect(failing).rejects.toThrow('no storage');
    expect([order, stillSignedIn()]).toEqual([['left'], false]);
  });

  it('a second sign-out joins the first', async () => {
    const ends: number[] = [];
    await act(async () => {
      void untilSignedOut(ask, 'refused', drop).then(() => ends.push(1));
      void untilSignedOut(ask, 'refused', drop).then(() => ends.push(2));
    });
    answer = 'done';
    await pass(2_000);
    expect([asked, ends]).toEqual([1, [1, 2]]);
  });

  it('says that there is no connection, and puts the focus on its button', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await begin('unknown');
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('text.offline');
    expect(document.activeElement).toBe(button());
  });
});

describe('the answer of the server', () => {
  it('says whose sign-in each try ends, and from the second on how long ago that was asked', async () => {
    const which = signOutOf('u1');
    expect(which()).toEqual({ 'x-erp-sign-out-of': 'u1' });
    await vi.advanceTimersByTimeAsync(7_000);
    expect(which()).toEqual({ 'x-erp-sign-out-of': 'u1', 'x-erp-sign-out-asked-ago': '7000' });
    const unknown = signOutOf(undefined);
    expect(unknown()).toEqual({});
    expect(unknown()).toEqual({ 'x-erp-sign-out-asked-ago': '0' });
  });

  it('is `other` only when it names another sign-in', async () => {
    const said = (body: string) => askSignOut(async () => new Response(body, { status: 409 }));
    expect(await said('{"code":"ANOTHER_SESSION"}')).toBe('other');
    for (const body of ['{"code":"REFRESH_REQUIRED"}', 'null', '', '<html>']) {
      expect(await said(body)).toBe('refused');
    }
  });

  it('is done only with a good status, and nothing after the limit', async () => {
    const status = (n: number) => askSignOut(async () => new Response(null, { status: n }));
    expect(await Promise.all([200, 429, 500, 404].map(status))).toEqual([
      'done',
      'refused',
      'refused',
      'refused',
    ]);
    const hangs = askSignOut(
      (signal) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await hangs).toBe('unknown');
  });
});

// Last: the page this happens in is loaded anew and never used again, so its module keeps that state.
describe('an answer that names another sign-in', () => {
  it('ends the asking: nothing is dropped or drawn, and the page is loaded anew', async () => {
    const anew = vi.fn();
    const ended = vi.fn();
    await act(async () => void untilSignedOut(ask, 'refused', drop, anew).then(ended, ended));
    answer = 'other';
    await pass(2_000);
    expect([asked, anew.mock.calls.length]).toEqual([1, 1]);
    await act(async () => {
      for (const name of ['online', 'pageshow']) window.dispatchEvent(new Event(name));
    });
    await pass(3_600_000);
    expect(asked).toBe(1);
    expect(anew).toHaveBeenCalledTimes(1);
    expect(order).toEqual([]);
    expect(ended).not.toHaveBeenCalled();
    expect(host.textContent).toBe('');
    // Nothing is read for anybody in this page any more.
    expect(stillSignedIn()).toBe(true);
  });
});
