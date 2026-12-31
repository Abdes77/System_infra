import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import catalog from '../../../i18n/locales/en.json';
import { CodeReader } from '../../src/components/code-reader/index.ts';
import type { OpeningOptions } from '../../src/components/code-reader/open-detector.ts';
import type {
  CodeFormat,
  FoundCode,
  OpenDetector,
} from '../../src/components/code-reader/types.ts';
import {
  expectNothingLeft,
  PretendDetector,
  PretendDevices,
  type PretendFrames,
  PretendStream,
  PretendTrack,
  pretendFrames,
  pretendVideoElements,
  watch,
} from './pretend-camera.ts';

/** The ways the reader of this file goes: stand-ins, given to the real `openDetector`. */
const stand = vi.hoisted(() => ({ ways: [] as unknown[] }));
vi.mock('../../src/components/code-reader/open-detector.ts', async (original) => {
  const real = await original<typeof import('../../src/components/code-reader/open-detector.ts')>();
  return {
    ...real,
    openDetector: (formats: readonly CodeFormat[], _ways: unknown, options: OpeningOptions) =>
      real.openDetector(formats, stand.ways as OpenDetector[], options),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const texts = catalog.common.codeReader;
const CONSOLE = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
const QR: FoundCode = { text: 'https://unit.example.test/a', format: 'qr' };
const BAR: FoundCode = { text: 'SN-1', format: 'code_128' };

let i18n: Awaited<ReturnType<typeof initI18n>>;
let host: HTMLElement;
let root: Root;
let onCode: ReturnType<typeof vi.fn<(text: string, format: string) => void>>;
let written: ReturnType<typeof vi.fn<() => void>>;
let reported: ReturnType<typeof vi.fn<(error: unknown) => void>>;
let devices: PretendDevices;
let detector: PretendDetector;
let track: PretendTrack;
let frames: PretendFrames;
let visibility: DocumentVisibilityState;
let mediaDevices: PropertyDescriptor | undefined;

beforeAll(async () => {
  i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => catalog }) });
});

beforeEach(() => {
  vi.useFakeTimers();
  watch();
  written = vi.fn<() => void>();
  for (const method of CONSOLE) vi.spyOn(console, method).mockImplementation(written);
  onCode = vi.fn();
  reported = vi.fn();
  vi.stubGlobal('reportError', reported);
  frames = pretendFrames();
  devices = new PretendDevices();
  mediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => devices });
  pretendVideoElements();
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  detector = new PretendDetector();
  stand.ways = [async () => detector];
  track = new PretendTrack('back');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await pass(100);
  const timers = vi.getTimerCount();
  host.remove();
  if (mediaDevices) Object.defineProperty(navigator, 'mediaDevices', mediaDevices);
  else Reflect.deleteProperty(navigator, 'mediaDevices');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // In every case of this file: neither the reader nor React wrote anything.
  expect(written).not.toHaveBeenCalled();
  expect(timers).toBe(0);
  await expectNothingLeft();
});

function render(node: ReactNode) {
  act(() => root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>));
}
const reader = (continuous = false) => (
  <CodeReader label="Serial number" onCode={onCode} continuous={continuous} />
);
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const buttons = () => [...document.querySelectorAll('button')];
const button = (name: string) => {
  const found = buttons().find((one) => one.textContent === name);
  if (!found) throw new Error(`No button "${name}"`);
  return found;
};
const press = (name: string) =>
  act(async () => {
    button(name).focus();
    button(name).click();
  });
const inside = () => dialog()?.querySelector('[role="status"]')?.textContent;
const outside = () => host.querySelector('[role="status"]')?.textContent;
const answer = () => act(async () => devices.last.answer(new PretendStream(track)));

/** Opens the dialog, and the camera answers. */
async function openCamera(continuous = false) {
  render(reader(continuous));
  await press(texts.scan);
  await answer();
  await pass(0);
}

function typeInDialog(text: string) {
  return act(async () => {
    const field = dialog()?.querySelector('input') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, text);
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  });
}

describe('the dialog with the camera', () => {
  it('asks for the camera at the press of the button only', async () => {
    const opened = vi.fn(async () => detector);
    stand.ways = [opened];
    render(reader());
    await pass(5000);
    expect(devices.questions).toHaveLength(0);
    expect(opened).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    await press(texts.scan);
    expect(devices.questions).toHaveLength(1);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('has a title, a description, the sentence of its state and the picture', async () => {
    render(reader());
    await press(texts.scan);
    const text = (attribute: string) =>
      document.getElementById(dialog()?.getAttribute(attribute) ?? '')?.textContent;
    expect(text('aria-labelledby')).toBe(texts.title);
    expect(text('aria-describedby')).toBe(texts.aim);
    expect(inside()).toBe(texts.opening);
    const video = dialog()?.querySelector('video') as HTMLVideoElement;
    expect(video.autoplay).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
    await answer();
    await pass(0);
    expect(inside()).toBe('');
    expect(video.srcObject).not.toBeNull();
    expect(dialog()?.querySelector('[data-slot="code-reader-frame"]')).not.toBeNull();
    // Neither light nor another camera: no button for them.
    expect(buttons().map((one) => one.textContent)).toEqual([
      texts.use,
      texts.scan,
      texts.choosePicture,
      texts.use,
      texts.choosePicture,
      catalog.common.close,
    ]);
  });

  it('takes the focus in and gives it back to the button', async () => {
    await openCamera();
    expect(document.activeElement).toBe(dialog());
    await press(catalog.common.close);
    await pass(0);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button(texts.scan));
    expect(outside()).toBe('');
  });

  it.each(['the close button', 'Escape', 'unmounting'])('is off after %s', async (way) => {
    await openCamera();
    const video = dialog()?.querySelector('video') as HTMLVideoElement;
    expect(track.stops).toBe(0);
    if (way === 'unmounting') act(() => root.render(null));
    else if (way === 'Escape') {
      act(() => {
        dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
    } else act(() => button(catalog.common.close).click());
    expect(track.stops).toBe(1);
    expect(track.listeners).toBe(0);
    expect(video.srcObject).toBeNull();
    expect(detector.closed).toBe(1);
    await pass(100);
    expect(vi.getTimerCount()).toBe(0);
    expect(onCode).not.toHaveBeenCalled();
  });

  it('leaves no stream over when StrictMode mounts twice', async () => {
    render(<StrictMode>{reader()}</StrictMode>);
    await press(texts.scan);
    const tracks = devices.questions.map((_, i) => new PretendTrack(`camera ${i}`));
    expect(tracks.length).toBeGreaterThan(1);
    await act(async () => {
      for (const [i, question] of devices.questions.entries()) {
        question.answer(new PretendStream(tracks[i] as PretendTrack));
      }
    });
    await pass(0);
    expect(tracks.map((one) => one.stops)).toEqual(tracks.map((_, i) => (i ? 0 : 1)));
    act(() => button(catalog.common.close).click());
    expect(tracks.map((one) => one.stops)).toEqual(tracks.map(() => 1));
  });

  it('is off when the page is hidden, and on again only by its button', async () => {
    await openCamera();
    visibility = 'hidden';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(track.stops).toBe(1);
    expect(inside()).toBe(texts.hidden);
    visibility = 'visible';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await pass(1000);
    expect(devices.questions).toHaveLength(1);
    await press(texts.again);
    expect(inside()).toBe(texts.opening);
    expect(devices.questions).toHaveLength(2);
    track = new PretendTrack('back');
    await answer();
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(track.stops).toBe(1);
  });

  it('has the light and the change of camera where they are there', async () => {
    devices.names = ['back', 'front'];
    track = new PretendTrack('back', true);
    await openCamera();
    await press(texts.torchOn);
    expect(track.asked).toEqual([{ advanced: [{ torch: true }] }]);
    await press(texts.torchOff);
    const back = track;
    track = new PretendTrack('front');
    await press(texts.changeCamera);
    expect(back.stops).toBe(1);
    await answer();
    await pass(0);
    const names = buttons().map((one) => one.textContent);
    expect(names).toContain(texts.changeCamera);
    expect(names).not.toContain(texts.torchOn);
    expect(names).not.toContain(texts.torchOff);
  });

  it('says why there is no camera, and a code can be typed', async () => {
    render(reader());
    await press(texts.scan);
    await act(async () => devices.last.refuse('NotAllowedError'));
    expect(inside()).toBe(texts.notAllowed);
    expect(document.body.textContent).not.toContain('SECRET');
    await typeInDialog(' SN-9 ');
    expect(dialog()).toBeNull();
    expect(onCode.mock.calls).toEqual([['SN-9', 'typed']]);
    await pass(0);
    expect(outside()).toBe('Code found: SN-9');
  });
});

describe('a code found by the camera', () => {
  it('turns the camera off, closes the dialog, then calls the caller once', async () => {
    detector = new PretendDetector([BAR], [], [BAR], [BAR], [BAR]);
    const seen: unknown[] = [];
    onCode.mockImplementation(() => {
      seen.push([track.stops, dialog()]);
    });
    await openCamera();
    expect(onCode).not.toHaveBeenCalled();
    await pass(300);
    expect(onCode.mock.calls).toEqual([['SN-1', 'code_128']]);
    expect(seen).toEqual([[1, null]]);
    await pass(5000);
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(outside()).toBe('Code found: SN-1');
    expect(document.activeElement).toBe(button(texts.scan));
  });

  it('is said outside only when the dialog no longer hides that place', async () => {
    detector = new PretendDetector([QR]);
    render(reader());
    const region = host.querySelector('[role="status"]') as HTMLElement;
    const hiddenWhenSaid: boolean[] = [];
    const observer = new MutationObserver(() =>
      hiddenWhenSaid.push(region.closest('[aria-hidden="true"]') !== null),
    );
    observer.observe(region, { childList: true, subtree: true });
    await press(texts.scan);
    expect(region.closest('[aria-hidden="true"]')).not.toBeNull();
    await answer();
    await pass(0);
    observer.disconnect();
    expect(region.textContent).toBe(`Code found: ${QR.text}`);
    expect(hiddenWhenSaid).toEqual([false]);
  });

  it('is not said while the dialog fades out; the camera is off by then', async () => {
    // The styles of the app, as far as the dialog asks for them: it goes away with an animation.
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const styles = real(element);
      return new Proxy(styles, {
        get(_, name) {
          if (name === 'animationName') return element.getAttribute('data-state') ?? 'none';
          const value = Reflect.get(styles, name, styles);
          return typeof value === 'function' ? value.bind(styles) : value;
        },
      });
    });
    detector = new PretendDetector([QR]);
    await openCamera();
    await pass(100);
    const fading = dialog() as HTMLElement;
    expect(fading.getAttribute('data-state')).toBe('closed');
    expect(track.stops).toBe(1);
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(outside()).toBe('');
    act(() => {
      for (const one of document.querySelectorAll('[data-state="closed"]')) {
        one.dispatchEvent(Object.assign(new Event('animationend'), { animationName: 'closed' }));
      }
    });
    await pass(0);
    expect(dialog()).toBeNull();
    expect(outside()).toBe(`Code found: ${QR.text}`);
    expect(document.activeElement).toBe(button(texts.scan));
  });

  it.each([false, true])('reports what the caller throws (continuous: %s)', async (continuous) => {
    detector = new PretendDetector([QR]);
    const own = new Error('The form is closed');
    const stops: number[] = [];
    onCode.mockImplementationOnce(() => {
      stops.push(track.stops);
      throw own;
    });
    await openCamera(continuous);
    await pass(2000);
    expect(reported.mock.calls).toEqual([[own]]);
    expect(stops).toEqual([continuous ? 0 : 1]);
    // The camera goes on where the dialog stays open.
    expect(detector.frames.length > 5).toBe(continuous);
  });

  it('leaves the focus where the caller puts it', async () => {
    detector = new PretendDetector([QR]);
    onCode.mockImplementation(() => host.querySelector<HTMLElement>('[data-next]')?.focus());
    render(
      <>
        {reader()}
        <input data-next="" />
      </>,
    );
    await press(texts.scan);
    await answer();
    await pass(1000);
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(host.querySelector('[data-next]'));
  });

  it('continuous: ten frames of one code are one call and one announcement, inside', async () => {
    detector = new PretendDetector(...Array.from({ length: 10 }, () => [BAR]));
    render(reader(true));
    await press(texts.scan);
    const said: string[] = [];
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        for (const node of change.addedNodes) said.push(node.textContent ?? '');
      }
    });
    observer.observe(dialog()?.querySelector('[role="status"]') as HTMLElement, {
      childList: true,
      subtree: true,
    });
    await answer();
    await pass(10 * 150);
    expect(detector.frames.length).toBeGreaterThanOrEqual(10);
    expect(onCode.mock.calls).toEqual([['SN-1', 'code_128']]);
    expect(said.filter((text) => text.startsWith('Code found'))).toEqual(['Code found: SN-1']);
    expect(track.stops).toBe(0);
    // Gone for more than 1.5 s and back: a second time.
    await pass(1500);
    detector.next.push([BAR], [BAR]);
    await pass(300);
    observer.disconnect();
    expect(onCode).toHaveBeenCalledTimes(2);
    expect(outside()).toBe('');
    await press(catalog.common.close);
    await pass(0);
    expect(outside()).toBe('');
  });

  it('continuous: the 60 s count from the last code', async () => {
    await openCamera(true);
    await pass(50_000);
    await typeInDialog('SN-2');
    expect(onCode.mock.calls).toEqual([['SN-2', 'typed']]);
    expect(inside()).toBe('Code found: SN-2');
    await pass(9_000);
    detector.next.push([QR]);
    await pass(150);
    expect(onCode).toHaveBeenCalledTimes(2);
    await pass(59_000);
    expect(track.stops).toBe(0);
    await pass(1_000);
    expect(track.stops).toBe(1);
    expect(inside()).toBe(texts.ended);
  });
});

describe('a second way of reading', () => {
  it.each([
    ['is not there', async () => null],
    ['fails at opening', () => Promise.reject(new Error('SECRET'))],
  ])('is used when the first %s', async (_, first) => {
    detector = new PretendDetector([QR]);
    stand.ways = [first, async () => detector];
    await openCamera();
    expect(onCode.mock.calls).toEqual([[QR.text, 'qr']]);
  });

  it('gets the same frame when the first fails at reading; the camera stays on', async () => {
    const first = new PretendDetector(new Error('SECRET'));
    detector = new PretendDetector([BAR]);
    stand.ways = [async () => first, async () => detector];
    await openCamera();
    expect(detector.frames).toEqual(first.frames);
    expect(first.closed).toBe(1);
    expect(track.stops).toBe(0);
    expect(devices.questions).toHaveLength(1);
    detector.next.push([BAR], [BAR]);
    await pass(1000);
    expect(onCode.mock.calls).toEqual([['SN-1', 'code_128']]);
  });

  it('fails too: the camera is off, the sentence and the field are there', async () => {
    const failing = () => new PretendDetector(new Error('SECRET'));
    stand.ways = [async () => failing(), async () => failing()];
    await openCamera();
    expect(inside()).toBe(texts.readerFailed);
    expect(track.stops).toBe(1);
    expect(frames.made.map((frame) => frame.closed)).toEqual([1]);
    expect(button(texts.again)).toBeTruthy();
    await typeInDialog('SN-3');
    expect(onCode.mock.calls).toEqual([['SN-3', 'typed']]);
  });
});

/** The reader needs `beat` ms for each frame, and every frame holds `codes`. */
function readsEvery(beat: number, codes: FoundCode[]) {
  detector.held = true;
  const detect = detector.detect.bind(detector);
  const close = detector.close.bind(detector);
  let timer: ReturnType<typeof setTimeout> | undefined;
  vi.spyOn(detector, 'detect').mockImplementation((frame, options) => {
    timer = setTimeout(() => detector.answer(codes), beat);
    return detect(frame, options);
  });
  vi.spyOn(detector, 'close').mockImplementation(() => {
    clearTimeout(timer);
    close();
  });
}

describe('the rare cases of the dialog', () => {
  it('3: a reading before closing and one after opening again are no two readings', async () => {
    detector = new PretendDetector([BAR]);
    await openCamera();
    await press(catalog.common.close);
    await pass(0);
    detector = new PretendDetector([BAR]);
    track = new PretendTrack('back');
    await press(texts.scan);
    await answer();
    await pass(300);
    expect(detector.options[0]).toEqual({ kind: 'camera', attempt: 0 });
    expect(onCode).not.toHaveBeenCalled();
    detector.next.push([BAR], [BAR]);
    await pass(300);
    expect(onCode).toHaveBeenCalledTimes(1);
  });

  it('10: a reading before the picture stood still and one after it are no two', async () => {
    detector = new PretendDetector([BAR]);
    await openCamera();
    act(() => track.mute(true));
    await pass(500);
    detector.next.push([BAR]);
    act(() => track.mute(false));
    await pass(300);
    expect(onCode).not.toHaveBeenCalled();
    detector.next.push([BAR]);
    await pass(150);
    expect(onCode).toHaveBeenCalledTimes(1);
  });

  it('10: a code that counted and stays in view does not count twice for it', async () => {
    detector = new PretendDetector(...Array.from({ length: 40 }, () => [BAR]));
    await openCamera(true);
    await pass(300);
    act(() => track.mute(true));
    await pass(1_000);
    act(() => track.mute(false));
    await pass(2_000);
    expect(detector.frames.length).toBeGreaterThan(10);
    expect(onCode).toHaveBeenCalledTimes(1);
  });

  it('10: a camera that stays muted is off, and can be turned on again', async () => {
    await openCamera();
    act(() => track.mute(true));
    await pass(2_000);
    expect(track.stops).toBe(1);
    expect(inside()).toBe(texts.stopped);
    expect(button(texts.again)).toBeTruthy();
    await typeInDialog('SN-3');
    expect(onCode.mock.calls).toEqual([['SN-3', 'typed']]);
  });

  it('12: the permission is taken away: the sentence, and the field works', async () => {
    await openCamera();
    act(() => track.end());
    expect(inside()).toBe(texts.stopped);
    await typeInDialog('SN-3');
    expect(onCode.mock.calls).toEqual([['SN-3', 'typed']]);
  });

  it('13: a chosen camera that is gone leaves the button that asks for any', async () => {
    devices.names = ['back', 'front'];
    await openCamera();
    await press(texts.changeCamera);
    await act(async () => devices.last.refuse('OverconstrainedError'));
    expect(inside()).toBe(texts.stopped);
    await press(texts.again);
    expect(devices.last.constraints).toMatchObject({
      video: { facingMode: { ideal: 'environment' } },
    });
  });

  it('17: closed while its first way opens, the dialog opens no other', async () => {
    const second = vi.fn(async () => new PretendDetector());
    let come: (names: null) => void = () => {};
    stand.ways = [
      () =>
        new Promise((resolve) => {
          come = resolve;
        }),
      second,
    ];
    await openCamera();
    expect(inside()).toBe(texts.preparing);
    await press(catalog.common.close);
    await pass(100);
    // Not even its limit of 25 s is left.
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => come(null));
    expect(second).not.toHaveBeenCalled();
  });

  it('18: an answer after unmounting: no code, nothing said', async () => {
    detector.held = true;
    detector.failsWhenClosed = false;
    await openCamera();
    act(() => root.render(null));
    detector.answer([QR]);
    await pass(100);
    expect(onCode).not.toHaveBeenCalled();
    expect(document.querySelector('[role="status"]')).toBeNull();
  });

  it.each<[string, FoundCode[][], string[]]>([
    ['two QR codes read in turn', [[QR], [{ ...QR, text: 'other' }]], [QR.text, 'other']],
    [
      'two bar codes in changing order',
      [
        [BAR, { ...BAR, text: 'SN-2' }],
        [{ ...BAR, text: 'SN-2' }, BAR],
      ],
      ['SN-2', 'SN-1'],
    ],
  ])('38: continuous, %s: each once, off 60 s after the last', async (_, turns, texts_) => {
    detector.next.push(...Array.from({ length: 900 }, (_, i) => turns[i % 2] ?? []));
    await openCamera(true);
    await pass(1_000);
    expect(onCode.mock.calls.map(([text]) => text)).toEqual(texts_);
    await pass(58_000);
    expect(track.stops).toBe(0);
    await pass(2_000);
    expect(track.stops).toBe(1);
    expect(inside()).toBe(texts.ended);
    expect(detector.frames.length).toBeGreaterThan(390);
    expect(onCode).toHaveBeenCalledTimes(2);
  });

  it('38: continuous, a slow reader that misses a code that lies still: it counts once', async () => {
    // As the package on a slow phone: it reads the code in every fourth frame, 2 s apart.
    let frame = 0;
    detector.held = true;
    const detect = detector.detect.bind(detector);
    vi.spyOn(detector, 'detect').mockImplementation((bitmap, options) => {
      const holds = frame % 4 === 0 ? [QR] : [];
      frame += 1;
      setTimeout(() => detector.answer(holds), 500);
      return detect(bitmap, options);
    });
    await openCamera(true);
    await pass(30_000);
    expect(frame).toBeGreaterThan(50);
    expect(onCode).toHaveBeenCalledTimes(1);
    await pass(32_000);
    expect(track.stops).toBe(1);
    expect(inside()).toBe(texts.ended);
  });

  it('38: continuous, a code that was taken away for 3 s counts again', async () => {
    const gone = Array.from({ length: 20 }, (): FoundCode[] => []);
    detector.next.push([QR], [QR], ...gone, [QR], [QR]);
    await openCamera(true);
    await pass(4_000);
    expect(onCode).toHaveBeenCalledTimes(2);
  });

  it('41: continuous, a QR code that lies still counts once at 2 s a frame', async () => {
    readsEvery(2_000, [QR]);
    await openCamera(true);
    await pass(63_000);
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(track.stops).toBe(1);
  });

  it('39: the frame is what the page shows of the picture', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(240);
    await openCamera();
    expect(frames.parts[0]).toEqual([160, 0, 960, 720]);
  });

  it.each<[string, number, FoundCode, boolean]>([
    ['a bar code at 1.4 s a frame counts', 1_400, BAR, true],
    ['a bar code at 2 s a frame does not', 2_000, BAR, false],
    ['a QR code at 2 s a frame counts', 2_000, QR, true],
  ])('41: a slow reader: %s', async (_name, beat, code, counts) => {
    readsEvery(beat, [code]);
    await openCamera();
    await pass(20_000);
    expect(onCode).toHaveBeenCalledTimes(counts ? 1 : 0);
    expect(track.stops).toBe(counts ? 1 : 0);
  });

  it('41: a slow reader: the field works, and the camera is off after 60 s', async () => {
    readsEvery(2_000, [BAR]);
    await openCamera(true);
    await pass(10_000);
    await typeInDialog('SN-5');
    expect(onCode.mock.calls).toEqual([['SN-5', 'typed']]);
    await pass(59_000);
    expect(track.stops).toBe(0);
    await pass(1_000);
    expect(track.stops).toBe(1);
    expect(onCode).toHaveBeenCalledTimes(1);
  });
});
