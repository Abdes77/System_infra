// Opening a conversation brings its end into view: the newest message and the reply, also when the
// header grows a moment later. happy-dom lays nothing out, so the place of the frame is given here;
// e2e/inbox.spec.ts (a phone) and e2e/a11y/inbox.spec.ts (a desktop) see it for real.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useOpenAtEnd } from '../../src/blocks/inboxConversation/open-at-end.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Frame = ({ ready }: { ready: boolean }) => <section ref={useOpenAtEnd(ready)} />;

let root: Root;
let host: HTMLElement;
/** Where the frame begins and ends on the screen. */
let place = { top: 0, bottom: 0 };
const scrolled = vi.fn(() => {
  place = { top: place.top - place.bottom + 800, bottom: 800 };
});
/** Tells the hook that the frame has another size. */
let resized = () => {};
beforeEach(() => {
  resized = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(tell: () => void) {
        resized = tell;
      }
      observe() {}
      disconnect() {
        resized = () => {};
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => place as DOMRect,
  );
  scrolled.mockClear();
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(scrolled);
  vi.stubGlobal('innerHeight', 800);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const standsAt = (top: number, bottom: number) => {
  place = { top, bottom };
};
/** What stands in the frame becomes `by` higher. */
const grow = (by: number) => {
  place.bottom += by;
  resized();
};
const draw = (ready: boolean) => act(async () => root.render(<Frame ready={ready} />));

it('shows the end once, when everything is drawn', async () => {
  standsAt(116, 1_200);
  await draw(false);
  expect(scrolled).not.toHaveBeenCalled();
  await draw(true);
  expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: 'end' });
  // A later loading of the same conversation moves nothing.
  await draw(false);
  await draw(true);
  expect(scrolled).toHaveBeenCalledTimes(1);
});

it.each([
  ['it fits the screen', 116, 700],
  ['something else stands above it on the page', 600, 1_700],
  ['the member scrolled the page meanwhile', -40, 1_044],
])('leaves the page as it is when %s', async (_, top, bottom) => {
  standsAt(top, bottom);
  await draw(true);
  expect(scrolled).not.toHaveBeenCalled();
});

it('stays at the end while what is read later makes it higher', async () => {
  standsAt(116, 1_200);
  await draw(true);
  grow(58);
  expect(scrolled).toHaveBeenCalledTimes(2);
  expect(place.bottom).toBe(800);
  // Also when it fitted before.
  await act(async () => root.render(null));
  standsAt(116, 790);
  await draw(true);
  expect(scrolled).toHaveBeenCalledTimes(2);
  grow(58);
  expect(scrolled).toHaveBeenCalledTimes(3);
});

it.each(['pointerdown', 'touchstart', 'wheel', 'keydown'])(
  'moves nothing any more after a %s of the member',
  async (type) => {
    standsAt(116, 1_200);
    await draw(true);
    host.dispatchEvent(new Event(type, { bubbles: true }));
    grow(58);
    // Nor when the conversation is loaded again.
    await draw(false);
    await draw(true);
    expect(scrolled).toHaveBeenCalledTimes(1);
  },
);

it('is at the end again when the router puts the page to its top after the drawing', async () => {
  standsAt(116, 1_200);
  await draw(true);
  standsAt(116, 1_200);
  window.dispatchEvent(new Event('scroll'));
  expect(scrolled).toHaveBeenCalledTimes(2);
  expect(place.bottom).toBe(800);
});

it('goes to the end when it is drawn at once, while the page stands where the list was scrolled to', async () => {
  vi.stubGlobal('scrollY', 268);
  standsAt(-152, 1_044);
  await draw(true);
  expect(scrolled).toHaveBeenCalledTimes(1);
  // The router puts the page to its top.
  standsAt(116, 1_312);
  window.dispatchEvent(new Event('scroll'));
  expect(scrolled).toHaveBeenCalledTimes(2);
  expect(place.bottom).toBe(800);
});

it('leaves the page where the member scrolled it while the conversation was read', async () => {
  standsAt(116, 1_312);
  await draw(false);
  vi.stubGlobal('scrollY', 268);
  standsAt(-152, 1_044);
  await draw(true);
  expect(scrolled).not.toHaveBeenCalled();
});

it('leaves a page with much above the conversation, also when the list was scrolled', async () => {
  vi.stubGlobal('scrollY', 700);
  standsAt(-100, 1_000);
  await draw(true);
  expect(scrolled).not.toHaveBeenCalled();
});

it('moves nothing any more after the page was scrolled back by its scroll bar', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(5_000);
  standsAt(116, 1_200);
  await draw(true);
  vi.mocked(Date.now).mockReturnValue(6_001);
  standsAt(0, 1_084);
  window.dispatchEvent(new Event('scroll'));
  grow(58);
  expect(scrolled).toHaveBeenCalledTimes(1);
});
