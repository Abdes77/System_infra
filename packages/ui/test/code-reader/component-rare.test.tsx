// The rare cases of the component: drawn again, there twice, removed or closing. The number before
// a name is the one of the case in the table of TIP10S10; each test is red without its guard.
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode, StrictMode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import catalog from '../../../i18n/locales/en.json';
import { CodeReader } from '../../src/components/code-reader/index.ts';
import type { OpeningOptions } from '../../src/components/code-reader/open-detector.ts';
import type {
  CodeDetector,
  CodeFormat,
  CodeReaderProps,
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
  settle,
  watch,
  watchConsole,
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
const QR: FoundCode = { text: 'SN-Q', format: 'qr' };
const EAN: FoundCode = { text: '4006381333931', format: 'ean_13' };

/** An `AudioContext` that a tone keeps busy until `ends`. */
interface PretendSound {
  closed: number;
  ends(): void;
}

let i18n: Awaited<ReturnType<typeof initI18n>>;
let host: HTMLElement;
let root: Root;
let onCode: ReturnType<typeof vi.fn<(text: string, format: string) => void>>;
let reported: ReturnType<typeof vi.fn<(error: unknown) => void>>;
let devices: PretendDevices;
let frames: PretendFrames;
let tracks: PretendTrack[];
/** Every reader that was opened, with the formats it was asked for. */
let opened: { formats: readonly CodeFormat[]; detector: PretendDetector }[];
let sounds: PretendSound[];
let refuseSound: boolean;
let visibility: DocumentVisibilityState;
let mediaDevices: PropertyDescriptor | undefined;

beforeAll(async () => {
  i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => catalog }) });
});

beforeEach(() => {
  vi.useFakeTimers();
  watch();
  watchConsole();
  onCode = vi.fn();
  reported = vi.fn();
  vi.stubGlobal('reportError', reported);
  frames = pretendFrames();
  tracks = [];
  devices = new PretendDevices();
  mediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => devices });
  pretendVideoElements();
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  opened = [];
  stand.ways = [way];
  sounds = [];
  refuseSound = false;
  pretendSounds();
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
  expect(timers).toBe(0);
  expect(opened.map((one) => one.detector.closed)).toEqual(opened.map(() => 1));
  await expectNothingLeft();
});

async function way(formats: readonly CodeFormat[]): Promise<CodeDetector> {
  const detector = new PretendDetector();
  opened.push({ formats, detector });
  return detector;
}

function pretendSounds() {
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      currentTime = 0;
      destination = {};
      tones: { onended(): void }[] = [];
      record: PretendSound = {
        closed: 0,
        ends: () => {
          for (const tone of this.tones.splice(0)) tone.onended();
        },
      };
      constructor() {
        sounds.push(this.record);
      }
      async resume() {
        if (refuseSound) throw new DOMException('SECRET resume', 'NotAllowedError');
      }
      async close() {
        this.record.closed += 1;
        if (refuseSound) throw new DOMException('SECRET close', 'InvalidStateError');
      }
      createGain = () => ({ gain: { value: 1 }, connect: () => {} });
      createOscillator() {
        const tone = {
          frequency: { value: 0 },
          onended: () => {},
          connect: (to: unknown) => to,
          start: () => {},
          stop: () => {},
        };
        this.tones.push(tone);
        return tone;
      }
    },
  );
}

const inPage = (node: ReactNode) => <I18nextProvider i18n={i18n}>{node}</I18nextProvider>;
const reader = (more: Partial<CodeReaderProps> = {}) => (
  <CodeReader label="Serial number" onCode={onCode} {...more} />
);
function render(node: ReactNode) {
  act(() => root.render(inPage(node)));
}
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const area = () => dialog() ?? host;
const button = (name: string, where: Element = area()) => {
  const found = [...where.querySelectorAll('button')].find((one) => one.textContent === name);
  if (!found) throw new Error(`No button "${name}"`);
  return found;
};
const press = (name: string, where?: Element) =>
  act(async () => {
    button(name, where).focus();
    button(name, where).click();
  });
const field = (where: Element = area()) =>
  where.querySelector('input:not([type="file"])') as HTMLInputElement;
const said = (where: Element = area()) => where.querySelector('[role="status"]')?.textContent;
const answer = (at = devices.questions.length - 1) =>
  act(async () => {
    const track = new PretendTrack(`camera ${tracks.length}`);
    tracks.push(track);
    devices.questions[at]?.answer(new PretendStream(track));
    await vi.advanceTimersByTimeAsync(0);
  });
const live = () => tracks.map((one) => one.readyState === 'live');
/** The reader that was opened last. */
const last = () => (opened.at(-1) as (typeof opened)[number]).detector;
const codes = () => onCode.mock.calls.map(([text]) => text);

async function openCamera(more: Partial<CodeReaderProps> = {}) {
  render(reader(more));
  await press(texts.scan);
  await answer();
}

/** Types into `input` and presses Enter there, in this step. */
function enter(input: HTMLInputElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  );
}
/**
 * A hand scanner as the browser hears it: every key goes to what has the focus at that moment, and
 * an Enter that nobody stops presses a button.
 */
function scan(text: string) {
  for (const sign of [...text, 'Enter']) {
    const at = document.activeElement ?? document.body;
    const event = new KeyboardEvent('keydown', { key: sign, bubbles: true, cancelable: true });
    at.dispatchEvent(event);
    if (event.defaultPrevented) continue;
    if (sign === 'Enter') {
      if (at instanceof HTMLButtonElement) at.click();
    } else if (at instanceof HTMLInputElement) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        at,
        at.value + sign,
      );
      at.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    }
  }
}

/** A PNG of 2 by 2, as far as its first bytes say. */
const png = () => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(bytes.buffer).setUint32(16, 2);
  new DataView(bytes.buffer).setUint32(20, 2);
  return new File([bytes], 'code.png', { type: 'image/png' });
};
/** The choice the browser's own dialog ends with. */
function chosen(where: Element) {
  const input = where.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: [png()] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
const pick = async (where: Element = area()) => {
  await press(texts.choosePicture, where);
  await act(async () => {
    chosen(where);
    await vi.advanceTimersByTimeAsync(0);
  });
};
/** The next readers that are opened keep their answers back, also when they are closed. */
function holdBack() {
  stand.ways = [
    async (formats: readonly CodeFormat[]) => {
      const detector = (await way(formats)) as PretendDetector;
      detector.held = true;
      detector.failsWhenClosed = false;
      return detector;
    },
  ];
}

/** A style of the page that keeps a closed dialog there for a while, whatever its own style says. */
function fading() {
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
}

/** The style is over: what was closed goes away. */
const faded = async () => {
  act(() => {
    for (const one of document.querySelectorAll('[data-state="closed"]')) {
      one.dispatchEvent(Object.assign(new Event('animationend'), { animationName: 'closed' }));
    }
  });
  await pass(0);
  expect(dialog()).toBeNull();
};

describe('6: the caller draws again', () => {
  it('ten times with a new list of the same formats: nothing is opened again', async () => {
    const callers = Array.from({ length: 11 }, () => vi.fn());
    const lists: CodeFormat[][] = [
      ['qr', 'ean_13'],
      ['ean_13', 'qr'],
      ['qr', 'ean_13', 'qr'],
    ];
    const draw = (at: number) =>
      reader({ formats: [...(lists[at % 3] ?? [])], onCode: callers[at], continuous: true });
    render(draw(0));
    await press(texts.scan);
    await answer();
    for (let at = 1; at <= 10; at += 1) {
      render(draw(at));
      await pass(150);
    }
    expect(devices.questions).toHaveLength(1);
    expect(opened).toHaveLength(1);
    expect(last().closed).toBe(0);
    expect(tracks[0]?.stops).toBe(0);
    last().next.push([QR]);
    await pass(150);
    expect(callers.map((one) => one.mock.calls.length)).toEqual([...Array(10).fill(0), 1]);
  });

  it('with other formats: another reader, the same camera, one loop', async () => {
    await openCamera({ formats: ['qr'], continuous: true });
    await pass(300);
    const old = last();
    render(reader({ formats: ['ean_13'], continuous: true }));
    expect(old.closed).toBe(1);
    expect(said()).toBe(texts.preparing);
    await pass(0);
    expect(said()).toBe('');
    expect(opened.map((one) => one.formats)).toEqual([['qr'], ['ean_13']]);
    const [before, made] = [old.frames.length, frames.made.length];
    last().next.push([EAN], [EAN]);
    await pass(1_500);
    expect(frames.made.length - made).toBe(10);
    expect(old.frames).toHaveLength(before);
    // The frames are counted since the camera was opened.
    expect(last().options[0]).toEqual({ kind: 'camera', attempt: before });
    expect(onCode.mock.calls).toEqual([[EAN.text, 'ean_13']]);
    expect(devices.questions).toHaveLength(1);
    expect(live()).toEqual([true]);
  });

  it.each([false, true])(
    'what the old reader still answers is dropped (it rejects: %s)',
    async (rejects) => {
      holdBack();
      await openCamera({ formats: ['qr'] });
      const old = last();
      old.failsWhenClosed = rejects;
      expect(old.frames).toHaveLength(1);
      stand.ways = [way];
      render(reader({ formats: ['ean_13'] }));
      await act(async () => old.answer([QR]));
      await pass(1_000);
      expect(onCode).not.toHaveBeenCalled();
      expect(live()).toEqual([true]);
      expect(last()).not.toBe(old);
      expect(last().frames.length).toBeGreaterThan(5);
    },
  );

  it('a frame that was being made for the old reader is not given to it', async () => {
    await openCamera({ formats: ['qr'] });
    const old = last();
    let bring = () => {};
    frames.wait = new Promise((resolve) => {
      bring = resolve;
    });
    await pass(150);
    render(reader({ formats: ['ean_13'] }));
    frames.wait = null;
    await act(async () => bring());
    await pass(300);
    expect(old.frames).toHaveLength(1);
    expect(live()).toEqual([true]);
    expect(last().frames.length).toBeGreaterThan(0);
  });

  it('a reader that was still being opened goes on to no other way, and is no failure', async () => {
    const answers: ((detector: CodeDetector | null) => void)[] = [];
    const second = vi.fn(async () => null);
    stand.ways = [() => new Promise((resolve) => answers.push(resolve)), second];
    await openCamera({ formats: ['qr'] });
    render(reader({ formats: ['ean_13'] }));
    render(reader({ formats: ['ean_8'] }));
    expect(answers).toHaveLength(3);
    const late = new PretendDetector([QR]);
    await act(async () => {
      answers[0]?.(null);
      answers[1]?.(late);
    });
    expect(second).not.toHaveBeenCalled();
    expect(late.closed).toBe(1);
    expect(said()).toBe(texts.preparing);
    const mine = new PretendDetector([{ ...EAN, format: 'ean_8' }], [{ ...EAN, format: 'ean_8' }]);
    await act(async () => answers[2]?.(mine));
    await pass(500);
    expect(late.frames).toHaveLength(0);
    expect(onCode.mock.calls).toEqual([[EAN.text, 'ean_8']]);
    expect(mine.closed).toBe(1);
  });

  it('a code that stays in view does not count again for it, one that comes back does', async () => {
    const stays = () => last().next.push(...Array.from({ length: 20 }, () => [QR]));
    await openCamera({ formats: ['qr'], continuous: true });
    stays();
    await pass(1_000);
    expect(codes()).toEqual([QR.text]);
    // The new reader takes 5 s to come: no frame is read, so none was without the code.
    stand.ways = [
      async (formats: readonly CodeFormat[]) => {
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        return way(formats);
      },
    ];
    render(reader({ formats: ['qr', 'ean_13'], continuous: true }));
    expect(said()).toBe(`Code found: ${QR.text}`);
    await pass(4_999);
    expect(opened).toHaveLength(1);
    await pass(1);
    stays();
    await pass(3_000);
    expect(codes()).toEqual([QR.text]);
    await pass(3_000);
    stays();
    await pass(300);
    expect(codes()).toEqual([QR.text, QR.text]);
  });

  it('a code whose format was not wanted for a while stayed in view: it does not count again', async () => {
    const holds = (code: FoundCode[], frames_: number) =>
      last().next.push(...Array.from({ length: frames_ }, () => code));
    await openCamera({ formats: ['qr'], continuous: true });
    holds([QR], 2);
    await pass(300);
    // A label with both: this reader does not look for the QR code, so it tells of none.
    render(reader({ formats: ['ean_13'], continuous: true }));
    holds([EAN], 30);
    await pass(3_000);
    expect(codes()).toEqual([QR.text, EAN.text]);
    render(reader({ formats: ['qr'], continuous: true }));
    holds([QR], 20);
    await pass(3_000);
    expect(codes()).toEqual([QR.text, EAN.text]);
    // Another label, and then the first one again after a while without it.
    holds([{ ...QR, text: 'SN-R' }], 1);
    await pass(3_000);
    holds([QR], 1);
    await pass(300);
    expect(codes()).toEqual([QR.text, EAN.text, 'SN-R', QR.text]);
    // The bar code went away unseen for as long: it stands for one in view until it was looked for.
    render(reader({ formats: ['ean_13'], continuous: true }));
    holds([EAN], 3);
    await pass(3_000);
    expect(codes()).toHaveLength(4);
    holds([EAN], 2);
    await pass(300);
    expect(codes().slice(4)).toEqual([EAN.text]);
  });

  it('the 60 s go on, and a camera that is off opens no reader until it is on again', async () => {
    await openCamera({ formats: ['qr'] });
    await pass(59_000);
    render(reader({ formats: ['ean_13'] }));
    await pass(1_000);
    expect(live()).toEqual([false]);
    expect(said()).toBe(texts.ended);
    render(reader({ formats: ['ean_8'] }));
    await pass(1_000);
    expect(opened).toHaveLength(2);
    expect(said()).toBe(texts.ended);
    await press(texts.again);
    await answer();
    expect(opened.map((one) => one.formats)).toEqual([['qr'], ['ean_13'], ['ean_8']]);
  });

  it('in the step of the press: one reader, for the new formats', async () => {
    render(reader({ formats: ['qr'] }));
    await act(async () => {
      button(texts.scan).click();
      root.render(inPage(reader({ formats: ['ean_13'] })));
    });
    await answer();
    await pass(300);
    expect(opened.map((one) => one.formats)).toEqual([['ean_13']]);
  });

  it.each(['on the page', 'in the dialog'])(
    'while a picture is read %s: it is read for the new formats, not twice for the same',
    async (place) => {
      holdBack();
      render(reader({ formats: ['qr'] }));
      if (place === 'in the dialog') await press(texts.scan);
      await pick();
      const old = last();
      const count = opened.length;
      render(reader({ formats: ['qr'] }));
      await pass(0);
      expect(opened).toHaveLength(count);
      render(reader({ formats: ['ean_13'] }));
      await pass(0);
      expect(old.closed).toBe(1);
      expect(said()).toBe(texts.readingPicture);
      expect(opened).toHaveLength(count + 1);
      await act(async () => old.answer([QR]));
      expect(onCode).not.toHaveBeenCalled();
      await act(async () => last().answer([EAN]));
      expect(onCode.mock.calls).toEqual([[EAN.text, 'ean_13']]);
    },
  );
});

describe('15: two readers on one page', () => {
  const one = vi.fn();
  const two = vi.fn();
  const place = (name: string) => host.querySelector(`[data-place="${name}"]`) as HTMLElement;
  const dialogs = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
  const dialogOf = (name: string) =>
    dialogs().find((at) => at.querySelector('label')?.textContent === name) as HTMLElement;

  /** Both dialogs open, the second `later` ms after the first; each has its camera and reader. */
  async function both(later = 0) {
    one.mockReset();
    two.mockReset();
    // Each `<video>` has a picture of its own here.
    const pictures = new WeakMap<object, unknown>();
    const { prototype } = HTMLMediaElement;
    vi.spyOn(prototype, 'srcObject', 'get').mockImplementation(function (this: object) {
      return (pictures.get(this) ?? null) as MediaStream;
    });
    vi.spyOn(prototype, 'srcObject', 'set').mockImplementation(function (this: object, next) {
      pictures.set(this, next);
    });
    render(
      <>
        <div data-place="one">{reader({ label: 'one', onCode: one, continuous: true })}</div>
        <div data-place="two">{reader({ label: 'two', onCode: two, continuous: true })}</div>
      </>,
    );
    await press(texts.scan, place('one'));
    await answer(0);
    await pass(later);
    await press(texts.scan, place('two'));
    await answer(1);
    expect(dialogs()).toHaveLength(2);
    expect(opened).toHaveLength(2);
  }
  const detectorOf = (at: number) => (opened[at] as (typeof opened)[number]).detector;

  it.each([0, 1])('closing one leaves the other its camera, reader and beat (%s)', async (at) => {
    await both();
    const other = 1 - at;
    const names = ['one', 'two'] as const;
    await press(catalog.common.close, dialogOf(names[at] as string));
    await pass(0);
    expect(dialogs()).toHaveLength(1);
    expect(live()).toEqual([at !== 0, at !== 1]);
    expect(detectorOf(at).closed).toBe(1);
    expect(detectorOf(other).closed).toBe(0);
    expect(sounds.map((sound) => sound.closed)).toEqual(at === 0 ? [1, 0] : [0, 1]);
    expect(dialogOf(names[other] as string).querySelector('video')?.srcObject).not.toBeNull();
    const before = detectorOf(other).frames.length;
    detectorOf(other).next.push([QR]);
    await pass(1_500);
    expect(detectorOf(other).frames.length - before).toBe(10);
    expect([one, two].map((caller) => caller.mock.calls.length)).toEqual(
      at === 0 ? [0, 1] : [1, 0],
    );
  });

  it('each says the same code once, as its own', async () => {
    await both();
    for (const at of [0, 1]) {
      detectorOf(at).next.push(...Array.from({ length: 10 }, () => [QR]));
    }
    await pass(1_500);
    expect(one.mock.calls).toEqual([[QR.text, 'qr']]);
    expect(two.mock.calls).toEqual([[QR.text, 'qr']]);
    expect(said(dialogOf('one'))).toBe(`Code found: ${QR.text}`);
    expect(said(dialogOf('two'))).toBe(`Code found: ${QR.text}`);
  });

  it('each has its own 60 s', async () => {
    await both(30_000);
    await pass(30_000);
    expect(live()).toEqual([false, true]);
    expect(said(dialogOf('two'))).toBe('');
    await pass(30_000);
    expect(live()).toEqual([false, false]);
  });

  it('a picture that one reads goes on when the other opens and closes', async () => {
    holdBack();
    render(
      <>
        <div data-place="one">{reader({ onCode: one })}</div>
        <div data-place="two">{reader({ onCode: two })}</div>
      </>,
    );
    one.mockReset();
    two.mockReset();
    await pick(place('one'));
    await press(texts.scan, place('two'));
    await answer();
    await press(catalog.common.close, dialogs()[0]);
    await pass(0);
    expect(detectorOf(0).closed).toBe(0);
    await act(async () => detectorOf(0).answer([QR]));
    expect(one.mock.calls).toEqual([[QR.text, 'qr']]);
    expect(two).not.toHaveBeenCalled();
  });
});

describe('16: StrictMode mounts twice', () => {
  it('one live track and one reader, none after unmounting', async () => {
    render(<StrictMode>{reader({ continuous: true })}</StrictMode>);
    await press(texts.scan);
    expect(devices.questions).toHaveLength(2);
    await answer(0);
    await answer(1);
    expect(live()).toEqual([false, true]);
    expect(opened.map((one) => one.detector.closed)).toEqual([1, 0]);
    last().next.push([QR], [QR]);
    await pass(300);
    expect(codes()).toEqual([QR.text]);
    act(() => root.render(null));
    expect(live()).toEqual([false, false]);
    expect(last().closed).toBe(1);
    expect(sounds.map((one) => one.closed)).toEqual(sounds.map(() => 0));
    for (const sound of sounds) sound.ends();
    expect(sounds.map((one) => one.closed)).toEqual(sounds.map(() => 1));
  });
});

describe('27: the caller throws', () => {
  it.each([false, true])('for a typed code: told of once (continuous: %s)', async (continuous) => {
    const own = new Error('The form is closed');
    const thrown: unknown[] = [];
    const listen = (event: ErrorEvent) => {
      event.preventDefault();
      thrown.push(event.error);
    };
    window.addEventListener('error', listen);
    onCode.mockImplementationOnce(() => {
      throw own;
    });
    await openCamera({ continuous });
    await act(async () => enter(field(), 'SN-1'));
    window.removeEventListener('error', listen);
    // React's own report of an exception in a handler.
    expect(thrown).toEqual([own]);
    expect(reported).not.toHaveBeenCalled();
    expect(live()).toEqual([continuous]);
    expect(dialog() !== null).toBe(continuous);
    const before = frames.made.length;
    await pass(1_500);
    expect(frames.made.length - before).toBe(continuous ? 10 : 0);
  });

  it('continuous, a code of the camera: the next one still counts', async () => {
    const own = new Error('The form is closed');
    onCode.mockImplementationOnce(() => {
      throw own;
    });
    await openCamera({ continuous: true });
    last().next.push([QR], [EAN], [EAN]);
    await pass(600);
    expect(codes()).toEqual([QR.text, EAN.text]);
    expect(reported.mock.calls).toEqual([[own]]);
  });
});

describe('28: the caller removes the reader', () => {
  it.each([
    ['a code of the camera', false],
    ['a code of the camera', true],
    ['a typed code', false],
    ['a typed code', true],
    ['a picture', false],
    ['a picture', true],
  ] as const)('at %s (continuous: %s): nothing goes on', async (origin, continuous) => {
    onCode.mockImplementation(() => root.render(null));
    await openCamera({ continuous });
    const looked = last();
    looked.next.push(...Array.from({ length: 40 }, () => [QR]));
    if (origin === 'a code of the camera') await pass(150);
    else if (origin === 'a typed code') await act(async () => enter(field(), QR.text));
    else {
      looked.next.length = 0;
      stand.ways = [
        async (formats: readonly CodeFormat[]) => {
          const detector = (await way(formats)) as PretendDetector;
          detector.next.push([QR]);
          return detector;
        },
      ];
      await pick();
    }
    expect(codes()).toEqual([QR.text]);
    expect(host.childElementCount).toBe(0);
    expect(live()).toEqual([false]);
    // The dialog gives the focus back in a timer of its own.
    await pass(1);
    expect(vi.getTimerCount()).toBe(0);
    const before = [frames.made.length, looked.frames.length];
    await pass(5_000);
    expect([frames.made.length, looked.frames.length]).toEqual(before);
    expect(codes()).toEqual([QR.text]);
    expect(looked.closed).toBe(1);
  });
});

describe('30: the sound keeps its device', () => {
  it.each([false, true])('five openings, each let go of (refused: %s)', async (refused) => {
    refuseSound = refused;
    render(reader());
    const closed = () => sounds.map((one) => one.closed);
    await press(texts.scan);
    await press(catalog.common.close);
    expect(closed()).toEqual([1]);
    await press(texts.scan);
    act(() => {
      dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(closed()).toEqual([1, 1]);
    await pass(0);
    await press(texts.scan);
    await act(async () => enter(field(), 'SN-1'));
    expect(closed()).toEqual([1, 1, 1]);
    await pass(0);
    await press(texts.scan);
    await answer();
    last().next.push([QR]);
    await pass(150);
    expect(dialog()).toBeNull();
    // A sound that is being heard ends first.
    expect(closed()).toEqual([1, 1, 1, refused ? 1 : 0]);
    sounds[3]?.ends();
    expect(closed()).toEqual([1, 1, 1, 1]);
    await press(texts.scan);
    expect(closed()).toEqual([1, 1, 1, 1, 0]);
    act(() => root.render(null));
    expect(closed()).toEqual([1, 1, 1, 1, 1]);
  });

  it('two presses in one step leave no sound behind', async () => {
    render(reader());
    await act(async () => {
      button(texts.scan).click();
      button(texts.scan).click();
    });
    expect(sounds.map((one) => one.closed)).toEqual([1, 0]);
    expect(devices.questions).toHaveLength(1);
    await press(catalog.common.close);
    expect(sounds.map((one) => one.closed)).toEqual([1, 1]);
  });
});

describe('35: a picture that answers too late', () => {
  it('after the camera was opened: nobody gets it, its reader is closed once', async () => {
    holdBack();
    render(reader());
    await pick();
    const late = last();
    expect(late.frames).toHaveLength(1);
    stand.ways = [way];
    await press(texts.scan);
    expect(late.closed).toBe(1);
    await answer();
    await act(async () => late.answer([QR]));
    await pass(1_000);
    expect(onCode).not.toHaveBeenCalled();
    expect(live()).toEqual([true]);
    expect(late.closed).toBe(1);
  });

  it('after a code was typed in a dialog that stays open', async () => {
    holdBack();
    await openCamera({ continuous: true });
    await pick();
    const late = last();
    await act(async () => enter(field(), 'SN-T'));
    expect(late.closed).toBe(1);
    await act(async () => late.answer([QR]));
    expect(codes()).toEqual(['SN-T']);
    expect(said()).toBe('Code found: SN-T');
  });

  it('after closing, also while the dialog is still there', async () => {
    fading();
    holdBack();
    await openCamera();
    await pick();
    const late = last();
    expect(late.closed).toBe(0);
    act(() => button(catalog.common.close).click());
    expect(dialog()).not.toBeNull();
    expect(late.closed).toBe(1);
    await act(async () => late.answer([QR]));
    await faded();
    expect(onCode).not.toHaveBeenCalled();
  });

  it('given up at any moment around the opening of its reader: closed once, nothing read', async () => {
    render(reader());
    for (let turns = 0; turns < 25; turns += 1) {
      let come = () => {};
      stand.ways = [
        async (formats: readonly CodeFormat[]) => {
          await new Promise<void>((resolve) => {
            come = resolve;
          });
          return way(formats);
        },
      ];
      await pick();
      await act(async () => {
        come();
        for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
        enter(field(), `SN-${turns}`);
      });
      await pass(0);
      expect(opened.map((one) => one.detector.closed)).toEqual(opened.map(() => 1));
    }
    // Early and late moments were both met.
    expect(opened[0]?.detector.frames).toHaveLength(0);
    expect(opened.at(-1)?.detector.frames).toHaveLength(1);
    expect(codes()).toEqual(Array.from({ length: 25 }, (_, turns) => `SN-${turns}`));
  });
});

describe('36: the choice of a file hides the page', () => {
  it('chosen while the page is still hidden: no "hidden", the picture is read', async () => {
    await openCamera();
    await press(texts.choosePicture);
    const turn = (to: DocumentVisibilityState) =>
      act(async () => {
        visibility = to;
        document.dispatchEvent(new Event('visibilitychange'));
      });
    await turn('hidden');
    expect(said()).toBe('');
    holdBack();
    await act(async () => {
      chosen(area());
      await vi.advanceTimersByTimeAsync(0);
    });
    await turn('visible');
    expect(said()).toBe(texts.readingPicture);
    await act(async () => last().answer([QR]));
    expect(onCode.mock.calls).toEqual([[QR.text, 'qr']]);
  });
});

describe.each([false, true])('42: a dialog that is being closed (it fades: %s)', (fades) => {
  const gone = () =>
    expect(dialog()?.getAttribute('data-state') ?? null).toBe(fades ? 'closed' : null);

  it('two codes in one step: the first counts', async () => {
    if (fades) fading();
    await openCamera();
    const input = field();
    await act(async () => {
      enter(input, 'SN-1');
      enter(input, 'SN-2');
    });
    gone();
    await pass(100);
    expect(onCode.mock.calls).toEqual([['SN-1', 'typed']]);
  });

  it.each(['Close', 'Escape'])('a code after %s, in the same step: none', async (way_) => {
    if (fades) fading();
    await openCamera();
    const input = field();
    await act(async () => {
      if (way_ === 'Close') button(catalog.common.close).click();
      else dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      enter(input, 'SN-1');
    });
    gone();
    await act(async () => enter(input, 'SN-2'));
    await pass(100);
    expect(onCode).not.toHaveBeenCalled();
    expect(live()).toEqual([false]);
  });

  it('a picture chosen after closing: none', async () => {
    if (fades) fading();
    await openCamera();
    const at = dialog() as HTMLElement;
    await press(catalog.common.close);
    stand.ways = [
      async (formats: readonly CodeFormat[]) => {
        const detector = (await way(formats)) as PretendDetector;
        detector.next.push([QR]);
        return detector;
      },
    ];
    await act(async () => {
      chosen(at);
      await settle();
    });
    await pass(100);
    expect(onCode).not.toHaveBeenCalled();
  });
});

describe('43: the next scan of a hand scanner', () => {
  it.each([true, false])(
    'after a code typed in the dialog goes to the page, whole (at once: %s)',
    async (atOnce) => {
      await openCamera();
      act(() => field().focus());
      await act(async () => {
        scan('4006381333931');
        if (atOnce) scan('9780201379624');
      });
      await pass(100);
      expect(document.activeElement).toBe(field(host));
      if (!atOnce) await act(async () => scan('9780201379624'));
      await pass(100);
      expect(codes()).toEqual(['4006381333931', '9780201379624']);
      expect(devices.questions).toHaveLength(1);
      expect(dialog()).toBeNull();
    },
  );

  it('goes to the page too when the caller took the focus away and gave it to nobody', async () => {
    onCode.mockImplementationOnce(() => (document.activeElement as HTMLElement).blur());
    await openCamera();
    act(() => field().focus());
    await act(async () => scan('4006381333931'));
    expect(document.activeElement).toBe(document.body);
    await pass(100);
    expect(document.activeElement).toBe(field(host));
    await act(async () => scan('9780201379624'));
    expect(codes()).toEqual(['4006381333931', '9780201379624']);
    expect(devices.questions).toHaveLength(1);
  });

  it.each(['Enter', 'the button'])(
    'continuous: goes to the field of the dialog, after a code given with %s',
    async (how) => {
      await openCamera({ continuous: true });
      act(() => field().focus());
      if (how === 'Enter') await act(async () => scan('SN-1'));
      else {
        await act(async () => {
          for (const sign of 'SN-1') field().value += sign;
          field().dispatchEvent(new InputEvent('input', { bubbles: true }));
        });
        await press(texts.use);
      }
      await pass(100);
      expect(document.activeElement).toBe(field());
      await act(async () => scan('SN-2'));
      expect(codes()).toEqual(['SN-1', 'SN-2']);
      expect(devices.questions).toHaveLength(1);
      expect(dialog()).not.toBeNull();
    },
  );
});

describe.each([false, true])(
  '44: the caller draws again at the closing (it fades: %s)',
  (fades) => {
    /** As a form does: it keeps the code, and gives a new list and a new function each time. */
    function Form() {
      const [kept, keep] = useState<string[]>([]);
      return (
        <>
          {reader({
            formats: kept.length === 0 ? ['qr'] : ['qr', 'ean_13'],
            onCode: (text, format) => {
              onCode(text, format);
              keep([...kept, text]);
            },
          })}
          <output>{kept.join()}</output>
        </>
      );
    }

    it.each(['a code of the camera', 'a typed code'])('after %s', async (origin) => {
      if (fades) fading();
      render(<Form />);
      await press(texts.scan);
      await answer();
      if (origin === 'a typed code') await act(async () => enter(field(), QR.text));
      else {
        last().next.push([QR]);
        await pass(150);
      }
      expect(host.querySelector('output')?.textContent).toBe(QR.text);
      for (let i = 0; i < 3; i += 1) {
        render(<Form />);
        await pass(50);
      }
      expect(devices.questions).toHaveLength(1);
      expect(opened).toHaveLength(1);
      expect(live()).toEqual([false]);
      expect(codes()).toEqual([QR.text]);
    });

    it('after *Close*, in the same step', async () => {
      if (fades) fading();
      await openCamera();
      await act(async () => {
        button(catalog.common.close).click();
        root.render(inPage(reader({ formats: ['ean_13'] })));
      });
      await pass(100);
      expect(devices.questions).toHaveLength(1);
      expect(opened).toHaveLength(1);
      expect(live()).toEqual([false]);
    });
  },
);
