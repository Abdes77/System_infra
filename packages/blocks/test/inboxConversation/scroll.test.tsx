// The place in the timeline when a message the upper edge of the view cuts becomes higher: a file
// that was being checked is shown as a picture. happy-dom lays nothing out, so the sizes are worked
// out here from `data-h`: what has none is as high as its parts, stacked.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTimelineScroll } from '../../src/blocks/inboxConversation/scroll.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW = 200;
const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const FILE = 50;
const PICTURE = 180;

/** `b` has a text of 40, two files and 10 below them; every other message is 60 high. */
function Messages({ pictures }: { pictures: readonly number[] }) {
  const { view, list, onScroll } = useTimelineScroll({
    ids: IDS,
    attempt: null,
    hasOlder: false,
    loadOlder() {},
  });
  return (
    <div ref={view} data-view="" onScroll={onScroll}>
      <ol ref={list}>
        {IDS.map((id) => (
          <li key={id} data-message-id={id}>
            {id === 'b' ? (
              <>
                <span data-h={1}>for a screen reader</span>
                <p data-h={40}>text</p>
                {[0, 1].map((file) => (
                  <div key={file} data-file={file}>
                    {pictures.includes(file) ? (
                      <img alt="" data-h={PICTURE} />
                    ) : (
                      <p data-h={FILE}>being checked</p>
                    )}
                  </div>
                ))}
                <i data-h={10} />
              </>
            ) : (
              <p data-h={60}>{id}</p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

const heightOf = (el: Element): number =>
  el instanceof HTMLElement && el.dataset.h !== undefined
    ? Number(el.dataset.h)
    : [...el.children].reduce((sum, child) => sum + heightOf(child), 0);
/** From the top of the content. */
const topOf = (el: Element): number => {
  let top = 0;
  for (let at: Element | null = el; at && !isView(at); at = at.parentElement) {
    for (let b = at.previousElementSibling; b; b = b.previousElementSibling) top += heightOf(b);
  }
  return top;
};
const isView = (el: Element): boolean => el.hasAttribute('data-view');

let root: Root;
let host: HTMLElement;
let scrollTop = 0;
let resized: () => void = () => {};
beforeEach(() => {
  scrollTop = 0;
  const proto = HTMLElement.prototype;
  const size =
    (name: 'clientHeight' | 'scrollHeight' | 'offsetHeight' | 'offsetTop') =>
    (of: (el: Element) => number) =>
      vi.spyOn(proto, name, 'get').mockImplementation(function (this: HTMLElement) {
        return of(this);
      });
  size('clientHeight')((el) => (isView(el) ? VIEW : heightOf(el)));
  size('scrollHeight')(heightOf);
  size('offsetHeight')(heightOf);
  size('offsetTop')(topOf);
  vi.spyOn(proto, 'scrollTop', 'get').mockImplementation(() => scrollTop);
  vi.spyOn(proto, 'scrollTop', 'set').mockImplementation(function (this: HTMLElement, to) {
    scrollTop = Math.max(0, Math.min(to, heightOf(this) - VIEW));
  });
  vi.spyOn(proto, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    // The page begins 7 px above the view.
    const top = isView(this) ? 7 : 7 + topOf(this) - scrollTop;
    return new DOMRect(0, top, 100, isView(this) ? VIEW : heightOf(this));
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const draw = (pictures: readonly number[]) =>
  act(async () => root.render(<Messages pictures={pictures} />));
const inView = (of: string) => {
  const el = host.querySelector(of) as HTMLElement;
  return topOf(el) - scrollTop;
};

// `b` begins at 60: its text at 61, the files at 101 and 151, its end at 211.
it.each([
  ['its text', 70, 'p[data-h="40"]'],
  ['the first file', 120, '[data-file="1"]'],
  ['the second file', 170, 'li[data-message-id="c"]'],
  ['what is below the files', 205, 'li[data-message-id="c"]'],
])('what is read stays when the edge cuts %s', async (_, y, holds) => {
  await draw([]);
  await act(async () => {
    scrollTop = y;
    host.querySelector('[data-view]')?.dispatchEvent(new Event('scroll'));
  });
  const before = inView(holds);
  await draw([0]);
  resized();
  expect(inView(holds)).toBe(before);
  await draw([0, 1]);
  resized();
  expect(inView(holds)).toBe(before);
});

it('what is read stays when the message begins in view, and at the end the view follows', async () => {
  await draw([]);
  // At the newest message.
  expect(scrollTop).toBe(heightOf(host.querySelector('ol') as Element) - VIEW);
  await draw([0]);
  resized();
  expect(scrollTop).toBe(heightOf(host.querySelector('ol') as Element) - VIEW);
  await act(async () => {
    scrollTop = 30;
    host.querySelector('[data-view]')?.dispatchEvent(new Event('scroll'));
  });
  await draw([0, 1]);
  resized();
  expect(inView('li[data-message-id="b"]')).toBe(30);
});
