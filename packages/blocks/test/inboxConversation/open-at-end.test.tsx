// Opening a conversation brings its end into view: the newest message and the reply. happy-dom
// lays nothing out, so the place of the frame is given here; e2e/inbox.spec.ts sees it for real.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useOpenAtEnd } from '../../src/blocks/inboxConversation/open-at-end.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Frame = ({ ready }: { ready: boolean }) => <section ref={useOpenAtEnd(ready)} />;

let root: Root;
let host: HTMLElement;
const scrolled = vi.fn();
beforeEach(() => {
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

const standsAt = (top: number, bottom: number) =>
  vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ top, bottom } as DOMRect);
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
