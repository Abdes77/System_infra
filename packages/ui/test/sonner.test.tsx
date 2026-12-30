// The messages of the app (`sonner.tsx`): the library that draws them comes when the browser is
// idle or with the first message, and no message is lost on the way.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW = '../src/components/ui/toaster-view';
let root: Root;
let idle: (() => void) | undefined;
let loads: number;
let fails: number;
/** What a load waits for. */
let late: Promise<void> | undefined;

/** The module as a fresh page has it. */
async function page() {
  vi.resetModules();
  const real = await vi.importActual<object>(VIEW);
  vi.doMock(VIEW, async () => {
    loads += 1;
    await late;
    if (loads <= fails) throw new Error('no network');
    return real;
  });
  return import('../src/components/ui/sonner');
}
const shown = () => [...document.querySelectorAll('[data-title]')].map((el) => el.textContent);
const draw = (node: React.ReactNode) => act(async () => root.render(node));

beforeEach(() => {
  loads = 0;
  fails = 0;
  late = undefined;
  idle = undefined;
  vi.stubGlobal('requestIdleCallback', (run: () => void) => {
    idle = run;
    return 1;
  });
  vi.stubGlobal('cancelIdleCallback', () => {
    idle = undefined;
  });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  // The library itself is one for the whole file and keeps what is still open.
  const { toast } = await vi.importActual<typeof import('../src/components/ui/toaster-view')>(VIEW);
  await act(async () => void toast.dismiss());
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.doUnmock(VIEW);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('nothing is loaded with the page, and the place for messages is there once it is idle', async () => {
  const { Toaster } = await page();
  await draw(<Toaster />);
  expect(loads).toBe(0);
  expect(document.querySelector('section[aria-live]')).toBeNull();
  await act(async () => idle?.());
  await vi.waitFor(() => expect(document.querySelector('section[aria-live]')).not.toBeNull());
  expect(loads).toBe(1);
});

it('a message before the browser is idle loads the library and is shown, each once', async () => {
  const { Toaster, toast } = await page();
  await draw(<Toaster />);
  await act(async () => {
    toast.error('Nothing was saved', { id: 'one' });
    toast.error('Nothing was saved', { id: 'one' });
    toast.success('Booked');
  });
  await vi.waitFor(() => expect(shown().sort()).toEqual(['Booked', 'Nothing was saved']));
  expect(loads).toBe(1);
});

it('a message from before the page is drawn is shown with it', async () => {
  const { Toaster, toast } = await page();
  toast.error('Too early');
  await vi.waitFor(() => expect(loads).toBe(1));
  await draw(<Toaster />);
  await vi.waitFor(() => expect(shown()).toEqual(['Too early']));
});

it('a page left before it is idle loads nothing', async () => {
  const { Toaster } = await page();
  await draw(<Toaster />);
  await draw(null);
  expect(idle).toBeUndefined();
  expect(loads).toBe(0);
});

/** The messages `Toaster` draws itself, without the library. */
const plain = () =>
  [...document.querySelectorAll('[data-slot="plain-message"]')].map((el) => el.textContent);

it('an idle load that fails draws nothing, and is tried again when the network is back', async () => {
  const missing = vi.fn();
  fails = 1;
  const { Toaster } = await page();
  await draw(<Toaster onMissing={missing} />);
  await act(async () => idle?.());
  await vi.waitFor(() => expect(loads).toBe(1));
  await act(async () => {});
  expect(document.body.textContent).toBe('');
  expect(missing).not.toHaveBeenCalled();
  await act(async () => void window.dispatchEvent(new Event('online')));
  await vi.waitFor(() => expect(document.querySelector('section[aria-live]')).not.toBeNull());
});

it('an error whose library cannot be loaded is drawn plainly', async () => {
  const missing = vi.fn();
  fails = Number.POSITIVE_INFINITY;
  const { Toaster, toast } = await page();
  await draw(<Toaster onMissing={missing} />);
  await act(async () => toast.error('Nothing was saved', { id: 'one' }));
  await vi.waitFor(() => expect(plain()).toEqual(['Nothing was saved']));
  expect(missing).toHaveBeenCalled();
  // The next one of the same id takes its place at once; another stands beside it.
  await act(async () => toast.error('Still not saved', { id: 'one' }));
  expect(plain()).toEqual(['Still not saved']);
  await act(async () => toast.success('Booked'));
  await vi.waitFor(() => expect(plain()).toEqual(['Still not saved', 'Booked']));
});

it('an error on a late network is drawn plainly, and the library takes it over', async () => {
  let arrive = () => {};
  late = new Promise((resolve) => {
    arrive = resolve;
  });
  const { Toaster, toast } = await page();
  await draw(<Toaster />);
  await act(async () => toast.error('Nothing was saved'));
  await vi.waitFor(() => expect(plain()).toEqual(['Nothing was saved']));
  await act(async () => arrive());
  await vi.waitFor(() => expect(shown()).toEqual(['Nothing was saved']));
  expect(plain()).toEqual([]);
});

it('a plain message goes away by itself', async () => {
  fails = Number.POSITIVE_INFINITY;
  vi.useFakeTimers();
  try {
    const { Toaster, toast } = await page();
    await draw(<Toaster />);
    await act(async () => toast.error('Nothing was saved'));
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(plain()).toHaveLength(1);
    await act(async () => vi.advanceTimersByTimeAsync(9_000));
    expect(plain()).toHaveLength(1);
    await act(async () => vi.advanceTimersByTimeAsync(1_100));
    expect(plain()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

/** With the library on its way for good, and the clock in the test's hand. */
async function waitingPage(run: (module: Awaited<ReturnType<typeof page>>) => Promise<void>) {
  late = new Promise(() => {});
  vi.useFakeTimers();
  try {
    const module = await page();
    await draw(<module.Toaster />);
    await run(module);
  } finally {
    vi.useRealTimers();
  }
}
const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

it('a message told again and again is drawn as soon as one told once', async () => {
  await waitingPage(async ({ toast }) => {
    await act(async () => toast.error('Unreachable', { id: 'one' }));
    await pass(400);
    await act(async () => toast.error('Unreachable', { id: 'one' }));
    await pass(150);
    expect(plain()).toEqual(['Unreachable']);
    // It stays ten seconds after the last one.
    await pass(9_000);
    await act(async () => toast.error('Unreachable', { id: 'one' }));
    await pass(9_000);
    expect(plain()).toEqual(['Unreachable']);
    await pass(1_100);
    expect(plain()).toEqual([]);
  });
});

it('a message does not go away while the tab is hidden', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const turn = (is: boolean) =>
    act(async () => {
      hidden.mockReturnValue(is);
      document.dispatchEvent(new Event('visibilitychange'));
    });
  await waitingPage(async ({ toast }) => {
    await act(async () => toast.error('Not booked'));
    await pass(60_000);
    expect(plain()).toEqual(['Not booked']);
    await turn(false);
    await pass(5_000);
    await turn(true);
    await pass(60_000);
    expect(plain()).toEqual(['Not booked']);
    await turn(false);
    await pass(10_100);
    expect(plain()).toEqual([]);
  });
});

it('a message taken away while the library loads is not drawn, before or after', async () => {
  let arrive = () => {};
  late = new Promise((resolve) => {
    arrive = resolve;
  });
  const { Toaster, toast } = await page();
  await draw(<Toaster />);
  await act(async () => {
    toast.error('Away', { id: 'a' });
    toast.error('Stays', { id: 'b' });
    toast.dismiss('a');
  });
  await vi.waitFor(() => expect(plain()).toEqual(['Stays']));
  await act(async () => arrive());
  await vi.waitFor(() => expect(shown()).toEqual(['Stays']));
});

it('is heard beside an open dialog, also when that was opened before the library came', async () => {
  let arrive = () => {};
  late = new Promise((resolve) => {
    arrive = resolve;
  });
  const { Toaster, toast } = await page();
  const { Dialog, DialogContent, DialogTitle } = await import('../src/components/ui/dialog');
  const view = (open: boolean) => (
    <>
      <Toaster />
      <main>page</main>
      <Dialog open={open}>
        <DialogContent showCloseButton={false} aria-describedby={undefined}>
          <DialogTitle>New record</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  );
  await draw(view(false));
  expect(document.querySelector('[data-slot="messages"][aria-live]')).not.toBeNull();
  await draw(view(true));
  expect(document.querySelector('main')?.closest('[aria-hidden="true"]')).not.toBeNull();
  await act(async () => toast.error('Nothing was saved'));
  await vi.waitFor(() => expect(plain()).toEqual(['Nothing was saved']));
  const hiddenFrom = (at: string) =>
    document.querySelector(at)?.closest('[aria-hidden="true"]') ?? null;
  expect(hiddenFrom('[data-slot="plain-message"]')).toBeNull();
  await act(async () => arrive());
  await vi.waitFor(() => expect(shown()).toEqual(['Nothing was saved']));
  expect(hiddenFrom('[data-title]')).toBeNull();
});
