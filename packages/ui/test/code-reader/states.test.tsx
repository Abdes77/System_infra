// Every state of the reader: its sentence, the field, what can be done, and the camera.
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import arabic from '../../../i18n/locales/ar-XB.json';
import catalog from '../../../i18n/locales/en.json';
import { CodeReader } from '../../src/components/code-reader/index.ts';
import type { FoundCode, OpenDetector } from '../../src/components/code-reader/types.ts';
import { PretendDetector, PretendDevices, PretendStream, PretendTrack } from './pretend-camera.ts';

/** The ways the reader of this file goes: stand-ins, given to the real `openDetector`. */
const stand = vi.hoisted(() => ({ ways: [] as unknown[] }));
vi.mock('../../src/components/code-reader/open-detector.ts', async (original) => {
  const real = await original<typeof import('../../src/components/code-reader/open-detector.ts')>();
  return {
    ...real,
    openDetector: (formats: Parameters<OpenDetector>[0]) =>
      real.openDetector(formats, stand.ways as OpenDetector[]),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const texts = catalog.common.codeReader;
const CONSOLE = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
const GS = '\u001D';
const code = (text: string): FoundCode => ({ text, format: 'code_128' });
const QR: FoundCode = { text: 'SN-1', format: 'qr' };
const LONG = '7'.repeat(2001);

type Lang = 'en' | 'ar-XB';
const languages = {} as Record<Lang, Awaited<ReturnType<typeof initI18n>>>;
let lang: Lang;
let host: HTMLElement;
let root: Root;
let onCode: ReturnType<typeof vi.fn<(text: string, format: string) => void>>;
let written: ReturnType<typeof vi.fn<() => void>>;
let reported: ReturnType<typeof vi.fn<(error: unknown) => void>>;
let devices: PretendDevices;
let detector: PretendDetector;
let track: PretendTrack;
/** The tracks the camera gave. */
let given: PretendTrack[];
let visibility: DocumentVisibilityState;
let mediaDevices: PropertyDescriptor | undefined;

beforeAll(async () => {
  for (const [name, words] of [
    ['en', catalog],
    ['ar-XB', arabic],
  ] as const) {
    languages[name] = await initI18n({
      lang: name,
      fetcher: async (url) => ({
        ok: true,
        json: async () => (url.includes('ar-XB') ? arabic : words),
      }),
    });
  }
});

beforeEach(() => {
  vi.useFakeTimers();
  lang = 'en';
  written = vi.fn<() => void>();
  for (const method of CONSOLE) vi.spyOn(console, method).mockImplementation(written);
  onCode = vi.fn();
  reported = vi.fn();
  vi.stubGlobal('reportError', reported);
  vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
  devices = new PretendDevices();
  mediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => devices });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async () => {});
  let source: unknown = null;
  vi.spyOn(HTMLMediaElement.prototype, 'srcObject', 'get').mockImplementation(
    () => source as MediaStream,
  );
  vi.spyOn(HTMLMediaElement.prototype, 'srcObject', 'set').mockImplementation((next) => {
    source = next;
  });
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  detector = new PretendDetector();
  stand.ways = [async () => detector];
  track = new PretendTrack('back');
  given = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await pass(0);
  host.remove();
  if (mediaDevices) Object.defineProperty(navigator, 'mediaDevices', mediaDevices);
  else Reflect.deleteProperty(navigator, 'mediaDevices');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // In every case of this file: neither the reader nor React wrote anything.
  expect(written).not.toHaveBeenCalled();
});

function render(node: ReactNode) {
  act(() =>
    root.render(
      <I18nextProvider i18n={languages[lang]}>
        <div dir={lang === 'en' ? 'ltr' : 'rtl'}>{node}</div>
      </I18nextProvider>,
    ),
  );
}
const reader = (continuous = false) => (
  <CodeReader label="Serial number" onCode={onCode} continuous={continuous} />
);
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const words = () => (lang === 'en' ? catalog : arabic).common.codeReader;
const closeName = () => (lang === 'en' ? catalog : arabic).common.close;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const area = () => dialog() ?? host;
const names = () => [...area().querySelectorAll('button')].map((one) => one.textContent);
const button = (name: string) => {
  const found = [...area().querySelectorAll('button')].find((one) => one.textContent === name);
  if (!found) throw new Error(`No button "${name}"`);
  return found;
};
const press = (name: string) =>
  act(async () => {
    button(name).focus();
    button(name).click();
  });
const field = () => area().querySelector('input:not([type="file"])') as HTMLInputElement;
const picker = () => area().querySelector('input[type="file"]') as HTMLInputElement;
const status = () => area().querySelector('[role="status"]') as HTMLElement;
const said = () => status().textContent;
const alert = () => area().querySelector('[role="alert"]')?.textContent;
const box = () => dialog()?.querySelector<HTMLElement>('[data-slot="code-reader-picture"]');
const answer = () =>
  act(async () => {
    given.push(track);
    devices.last.answer(new PretendStream(track));
  });

function put(value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field(), value);
  field().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
}
function key(name: string, more: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
    ...more,
  });
  act(() => {
    field().dispatchEvent(event);
  });
  return event;
}
const type = (text: string) =>
  act(async () => {
    put(text);
    field().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  });
function paste(text: string, how: 'paste' | 'drop' = 'paste') {
  const event = new Event(how, { bubbles: true, cancelable: true });
  Object.defineProperty(event, how === 'paste' ? 'clipboardData' : 'dataTransfer', {
    value: { getData: () => text },
  });
  act(() => {
    field().dispatchEvent(event);
  });
  return event;
}

/** A PNG of 2 by 2, as far as its first bytes say. */
const png = (width = 2, height = 2) => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return new File([bytes], 'code.png', { type: 'image/png' });
};
/** The choice the browser's own dialog ends with. */
const choose = (file: File | null = png()) =>
  act(async () => {
    const input = picker();
    Object.defineProperty(input, 'files', { configurable: true, value: file ? [file] : [] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
const pick = async (file?: File | null) => {
  await press(words().choosePicture);
  await choose(file);
};

async function openDialog(continuous = false) {
  render(reader(continuous));
  await press(words().scan);
}
async function openCamera(continuous = false) {
  await openDialog(continuous);
  await answer();
  await pass(0);
}

/** A reader whose answer the test gives. */
class Held extends PretendDetector {
  give: (codes: FoundCode[]) => void = () => {};
  override detect(): Promise<FoundCode[]> {
    return new Promise((resolve) => {
      this.give = resolve;
    });
  }
}

/** The field can be used, keeps what was typed, and reads from left to right. */
function usableField() {
  expect(field().disabled).toBe(false);
  expect(field().readOnly).toBe(false);
  expect(field().dir).toBe('ltr');
}

interface Row {
  sentence(): string;
  /** The buttons of the dialog besides *Use this code* and *Close*. */
  can(): string[];
  /** The camera holds no track. */
  off: boolean;
  reach(): Promise<unknown>;
}

const refuse = (name: string) => async () => {
  await openDialog();
  await act(async () => devices.last.refuse(name));
};
const afterPicture = (codes: FoundCode[] | Error, file?: File) => async () => {
  await openDialog();
  detector.next.push(codes);
  await pick(file ?? png());
};

const ROWS: Record<string, Row> = {
  'camera opening': {
    sentence: () => words().opening,
    can: () => [words().choosePicture],
    off: false,
    reach: () => openDialog(),
  },
  'reader loading': {
    sentence: () => words().preparing,
    can: () => [words().choosePicture],
    off: false,
    reach: async () => {
      stand.ways = [() => new Promise(() => {})];
      await openCamera();
    },
  },
  looking: {
    sentence: () => '',
    can: () => [words().torchOn, words().changeCamera, words().choosePicture],
    off: false,
    reach: async () => {
      devices.names = ['back', 'front'];
      track = new PretendTrack('back', true);
      await openCamera();
    },
  },
  'reading a picture': {
    sentence: () => words().readingPicture,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: async () => {
      stand.ways = [() => new Promise(() => {})];
      await openCamera();
      await pick();
    },
  },
  'no permission or policy': {
    sentence: () => words().notAllowed,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: refuse('NotAllowedError'),
  },
  'no camera': {
    sentence: () => words().noCamera,
    can: () => [words().choosePicture],
    off: true,
    reach: refuse('NotFoundError'),
  },
  'in use elsewhere': {
    sentence: () => words().busy,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: refuse('NotReadableError'),
  },
  'taken away': {
    sentence: () => words().stopped,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: async () => {
      await openCamera();
      act(() => track.say('ended'));
    },
  },
  'other failure': {
    sentence: () => words().failed,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: refuse('AbortError'),
  },
  'after 60 s': {
    sentence: () => words().ended,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: async () => {
      await openCamera();
      await pass(60_000);
    },
  },
  'page hidden': {
    sentence: () => words().hidden,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: async () => {
      await openCamera();
      visibility = 'hidden';
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    },
  },
  'no way of reading left': {
    sentence: () => words().readerFailed,
    can: () => [words().again],
    off: true,
    reach: async () => {
      stand.ways = [async () => null];
      await openCamera();
    },
  },
  'picture without a code': {
    sentence: () => words().noCode,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: afterPicture([]),
  },
  'picture whose code is empty': {
    sentence: () => words().noCode,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: afterPicture([code('')]),
  },
  'picture too large': {
    sentence: () => words().tooLarge,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: afterPicture([], png(20_000, 20_000)),
  },
  'no picture': {
    sentence: () => words().wrongFile,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: afterPicture([], new File(['text'], 'a.txt')),
  },
  'reader failed at a picture': {
    sentence: () => words().readerFailed,
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: afterPicture(new Error('SECRET')),
  },
  'choice cancelled': {
    sentence: () => '',
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: async () => {
      await openCamera();
      await press(words().choosePicture);
      act(() => {
        picker().dispatchEvent(new Event('cancel', { bubbles: true }));
      });
    },
  },
  'no file chosen': {
    sentence: () => '',
    can: () => [words().again, words().choosePicture],
    off: true,
    reach: async () => {
      await openCamera();
      await pick(null);
    },
  },
  'code too long': {
    sentence: () => words().tooLong,
    can: () => [words().choosePicture],
    off: false,
    reach: async () => {
      detector.next.push([code(LONG)]);
      await openCamera();
    },
  },
  'code unusable': {
    sentence: () => words().unusable,
    can: () => [words().choosePicture],
    off: false,
    reach: async () => {
      detector.next.push([code('a\0b')]);
      await openCamera();
    },
  },
};

async function holds(row: Row) {
  await row.reach();
  expect(said()).toBe(row.sentence());
  usableField();
  await act(async () => put('typed so far'));
  expect(field().value).toBe('typed so far');
  expect(names()).toEqual([words().use, ...row.can(), closeName()]);
  // Off is off: every track that was given is ended, and no empty box is drawn.
  expect(given.map((one) => one.readyState)).toEqual(given.map(() => (row.off ? 'ended' : 'live')));
  expect(box()?.style.display).toBe(row.off ? 'none' : '');
  expect(
    document.getElementById(dialog()?.getAttribute('aria-describedby') ?? '')?.textContent,
  ).toBe(words().aim);
  expect(dialog()?.querySelectorAll('[role="status"]')).toHaveLength(1);
  expect(onCode).not.toHaveBeenCalled();
}

describe('the states', () => {
  it('closed: the hint, the field and the three ways', () => {
    render(reader());
    expect(host.textContent).toContain(texts.typeHint);
    usableField();
    expect(names()).toEqual([texts.use, texts.scan, texts.choosePicture]);
    expect(said()).toBe('');
    expect(picker().accept).toBe('image/*');
    expect(devices.questions).toHaveLength(0);
  });

  it.each(Object.keys(ROWS))('%s', async (name) => {
    await holds(ROWS[name] as Row);
  });

  it.each(['looking', 'no permission or policy', 'picture without a code'])(
    'right to left: %s',
    async (name) => {
      lang = 'ar-XB';
      expect(arabic.common.codeReader.noCode).not.toBe(texts.noCode);
      await holds(ROWS[name] as Row);
      await type('123-ABC');
      expect(onCode.mock.calls).toEqual([['123-ABC', 'typed']]);
      await pass(0);
      expect(host.querySelector('[dir="rtl"] bdi')?.getAttribute('dir')).toBe('ltr');
      expect(field().dir).toBe('ltr');
    },
  );

  it('right to left: the fields and the codes in the dialog run from left to right', async () => {
    lang = 'ar-XB';
    await openCamera(true);
    await type('123-ABC');
    expect(field().dir).toBe('ltr');
    expect(status().querySelector('bdi')?.getAttribute('dir')).toBe('ltr');
    await act(async () => button(closeName()).click());
    await pass(0);
    expect(field().dir).toBe('ltr');
  });

  it('a cancelled choice leaves the sentence of a camera that failed, and no box', async () => {
    await (ROWS['no permission or policy'] as Row).reach();
    await pick(null);
    expect(said()).toBe(texts.notAllowed);
    expect(box()?.style.display).toBe('none');
  });

  it('what was typed in the dialog stays when the state changes', async () => {
    await openDialog();
    await act(async () => put('SN-'));
    await answer();
    await pass(0);
    act(() => track.say('ended'));
    expect(said()).toBe(texts.stopped);
    await pick();
    expect(said()).toBe(texts.noCode);
    await press(texts.again);
    expect(said()).toBe(texts.opening);
    expect(field().value).toBe('SN-');
  });
});

describe('a picture', () => {
  it('gives one code after one reading, on the page and in the dialog', async () => {
    detector = new PretendDetector([code('SN-7')]);
    render(reader());
    await pick();
    expect(onCode.mock.calls).toEqual([['SN-7', 'code_128']]);
    expect(said()).toBe('Code found: SN-7');
    expect(detector.frames).toHaveLength(1);
    expect(detector.options).toEqual([{ kind: 'picture' }]);
    expect(detector.closed).toBe(1);
    expect(picker().value).toBe('');
    detector.next.length = 0;
    await press(texts.scan);
    await answer();
    detector.next.length = 0;
    detector.next.push([code('SN-8')]);
    await pick();
    expect(track.stops).toBe(1);
    expect(dialog()).toBeNull();
    expect(onCode).toHaveBeenLastCalledWith('SN-8', 'code_128');
    await pass(0);
    expect(said()).toBe('Code found: SN-8');
    expect(document.activeElement).toBe(button(texts.scan));
  });

  it.each([
    ['tooLong', code(LONG)],
    ['unusable', code('a\0b')],
    ['noCode', code('')],
  ] as const)('on the page refuses a code: %s', async (sentence, found) => {
    detector = new PretendDetector([found]);
    render(reader());
    await pick();
    expect(said()).toBe(texts[sentence]);
    expect(onCode).not.toHaveBeenCalled();
  });

  it('continuous: the code stays said, the camera off, no box', async () => {
    detector = new PretendDetector([], [code('SN-9')]);
    await openCamera(true);
    await pass(10);
    await pick();
    expect(onCode.mock.calls).toEqual([['SN-9', 'code_128']]);
    expect(said()).toBe('Code found: SN-9');
    expect(box()?.style.display).toBe('none');
    expect(names()).toContain(texts.again);
    // A cancelled choice keeps it.
    await press(texts.choosePicture);
    expect(said()).toBe('Code found: SN-9');
  });

  it.each([false, true])('reports once what the caller throws (dialog: %s)', async (inDialog) => {
    const own = new Error('The form is closed');
    onCode.mockImplementation(() => {
      throw own;
    });
    detector = new PretendDetector([code('SN-1')]);
    render(reader());
    if (inDialog) await press(texts.scan);
    await pick();
    expect(reported.mock.calls).toEqual([[own]]);
    // The camera of the dialog never answered here; the dialog is closed all the same.
    expect(dialog()).toBeNull();
  });

  it.each(['unmounting', 'another picture', 'a typed code'])(
    'gives a late answer to nobody after %s',
    async (way) => {
      const first = new Held();
      const second = new PretendDetector([code('SN-B')]);
      const ways = [first, second];
      stand.ways = [async () => ways.shift()];
      render(reader());
      await pick();
      expect(said()).toBe(texts.readingPicture);
      if (way === 'unmounting') act(() => root.render(null));
      else if (way === 'another picture') await pick();
      else await type('SN-T');
      expect(first.closed).toBe(1);
      await act(async () => first.give([code('SN-A')]));
      expect(onCode.mock.calls.map(([text]) => text)).toEqual(
        way === 'unmounting' ? [] : [way === 'a typed code' ? 'SN-T' : 'SN-B'],
      );
      expect(first.closed).toBe(1);
    },
  );

  it.each(['the close button', 'the camera'])('in the dialog ends with %s', async (way) => {
    const held = new Held();
    await openDialog();
    stand.ways = [async () => held];
    await pick();
    await press(way === 'the camera' ? texts.again : catalog.common.close);
    expect(held.closed).toBe(1);
    await act(async () => held.give([code('SN-A')]));
    expect(onCode).not.toHaveBeenCalled();
  });

  it('closes a detector that comes after the dialog was closed', async () => {
    let come: (one: PretendDetector) => void = () => {};
    await openDialog();
    stand.ways = [
      () =>
        new Promise((resolve) => {
          come = resolve;
        }),
    ];
    await pick();
    await press(catalog.common.close);
    const late = new PretendDetector([code('SN-L')]);
    await act(async () => come(late));
    expect(late.closed).toBe(1);
    expect(late.frames).toHaveLength(0);
    expect(onCode).not.toHaveBeenCalled();
  });

  it('is read when the page was hidden by the choice of the file', async () => {
    const held = new Held();
    await openCamera();
    stand.ways = [async () => held];
    await press(texts.choosePicture);
    expect(track.stops).toBe(1);
    for (const state of ['hidden', 'visible'] as const) {
      visibility = state;
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    }
    await choose();
    expect(said()).toBe(texts.readingPicture);
    await act(async () => held.give([code('SN-H')]));
    expect(onCode.mock.calls).toEqual([['SN-H', 'code_128']]);
    await pass(0);
    expect(said()).toBe('Code found: SN-H');
    expect(document.body.textContent).not.toContain(texts.hidden);
  });
});

describe('a code of the camera that cannot be used', () => {
  it('is said once while it stays in view, and the camera goes on', async () => {
    detector = new PretendDetector(...Array.from({ length: 10 }, () => [code(LONG)]));
    await openDialog();
    const heard: string[] = [];
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        for (const node of change.addedNodes) heard.push(node.textContent ?? '');
      }
    });
    observer.observe(status(), { childList: true, subtree: true });
    await answer();
    await pass(10 * 150);
    expect(detector.frames.length).toBeGreaterThanOrEqual(10);
    expect(heard.filter((text) => text === texts.tooLong)).toHaveLength(1);
    expect(onCode).not.toHaveBeenCalled();
    expect(track.stops).toBe(0);
    // Out of view for more than 1.5 s and back: said again.
    await pass(1500);
    detector.next.push([code(LONG)]);
    await pass(150);
    observer.disconnect();
    expect(heard.filter((text) => text === texts.tooLong)).toHaveLength(2);
  });

  it('is said anew after a change of the camera, whose first sentence took its place', async () => {
    devices.names = ['back', 'front'];
    detector = new PretendDetector(...Array.from({ length: 20 }, () => [code(LONG)]));
    await openCamera();
    expect(said()).toBe(texts.tooLong);
    await press(texts.changeCamera);
    expect(said()).toBe(texts.opening);
    track = new PretendTrack('front');
    await answer();
    await pass(300);
    expect(said()).toBe(texts.tooLong);
    expect(track.stops).toBe(0);
  });

  it('a bar code in frames 1 and 3 only is one call', async () => {
    detector = new PretendDetector([code('SN-1')], [], [code('SN-1')]);
    await openCamera();
    await pass(1000);
    expect(onCode.mock.calls).toEqual([['SN-1', 'code_128']]);
  });
});

describe('the three repairs of the field', () => {
  const places: [string, () => unknown][] = [
    ['beside the button', () => render(reader(true))],
    ['in the dialog', () => openDialog(true)],
  ];

  describe.each(places)('%s', (_, open) => {
    it('takes Ctrl+] as U+001D, also in the middle of a text', async () => {
      await open();
      await act(async () => put('A'));
      expect(key(']', { ctrlKey: true }).defaultPrevented).toBe(true);
      await act(async () => put(`${field().value}B`));
      key('Enter');
      expect(onCode).toHaveBeenLastCalledWith(`A${GS}B`, 'typed');
      await act(async () => put('CD'));
      field().setSelectionRange(1, 1);
      const putIn = vi.spyOn(field(), 'setRangeText');
      key(']', { ctrlKey: true });
      expect(field().value).toBe(`C${GS}D`);
      // Where the cursor then stands is the browser's work; happy-dom counts it wrongly.
      expect(putIn.mock.calls).toEqual([[GS, 1, 1, 'end']]);
    });

    it('puts nothing in with Alt, Meta or while a word is composed', async () => {
      await open();
      await act(async () => put('A'));
      for (const more of [{ altKey: true }, { metaKey: true }, { isComposing: true }]) {
        expect(key(']', { ctrlKey: true, ...more }).defaultPrevented).toBe(false);
      }
      expect(key(']').defaultPrevented).toBe(false);
      expect(field().value).toBe('A');
    });

    it('takes a refusal away as typing does', async () => {
      await open();
      await type('a\0b');
      expect(alert()).toBe(texts.unusable);
      key(']', { ctrlKey: true });
      expect(alert()).toBeUndefined();
    });

    it('refuses a pasted text of two lines and leaves what stood there', async () => {
      await open();
      for (const text of ['SN-1\nSN-2', 'SN-1\r\nSN-2']) {
        expect(paste(text).defaultPrevented).toBe(true);
        expect(field().value).toBe('');
        expect(alert()).toBe(texts.unusable);
      }
      await act(async () => put('X'));
      expect(paste('SN-1\rSN-2').defaultPrevented).toBe(true);
      expect(field().value).toBe('X');
      for (const text of ['SN-1\n', '\r\nSN-1\r\n', 'SN-1']) {
        expect(paste(text).defaultPrevented).toBe(false);
      }
      expect(onCode).not.toHaveBeenCalled();
    });

    it('refuses a dropped text of two lines as a pasted one', async () => {
      await open();
      await act(async () => put('X'));
      expect(paste('SN-1\nSN-2', 'drop').defaultPrevented).toBe(true);
      expect(field().value).toBe('X');
      expect(alert()).toBe(texts.unusable);
      expect(paste('SN-1\n', 'drop').defaultPrevented).toBe(false);
      expect(onCode).not.toHaveBeenCalled();
    });

    it('keeps room for the code beside a long name of the button', async () => {
      await open();
      // Nothing is measured here: the field has a width of its own and the row may wrap.
      expect(field().style.inlineSize).toBe('8rem');
      expect(field().style.flex).toBe('1 1 8rem');
      expect(field().parentElement?.className).toContain('flex-wrap');
    });

    it.each(['a  b', '\u3164', '\u115F', '\u034F', '\uFE0F', '\u{E0100}', '\u2800'])(
      'shows every sign of %j and gives it on unchanged',
      async (odd) => {
        await open();
        const text = odd === 'a  b' ? odd : `x${odd}y`;
        await type(text);
        expect(onCode).toHaveBeenLastCalledWith(text, 'typed');
        const shown = status().querySelector('bdi') as HTMLElement;
        expect(shown.textContent).toBe(odd === 'a  b' ? 'a  b' : 'x\uFFFDy');
        expect(shown.className).toContain('whitespace-pre-wrap');
        expect(shown.dir).toBe('ltr');
      },
    );
  });
});

describe('by keyboard', () => {
  it('a typed code in the dialog leaves the focus in the field on the page', async () => {
    await openCamera();
    await type('SN-1');
    await pass(0);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(field());
    // A code of the camera, or closing without one: the button.
    await press(texts.scan);
    await press(catalog.common.close);
    await pass(0);
    expect(document.activeElement).toBe(button(texts.scan));
    detector.next.push([QR]);
    track = new PretendTrack('back');
    await press(texts.scan);
    await answer();
    await pass(200);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button(texts.scan));
  });

  it('the dialog is gone at once, so the next scan goes whole into the field on the page', async () => {
    // The styles of the app, as far as the dialog asks for them: a fading unless its style says no.
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const styles = real(element);
      return new Proxy(styles, {
        get(_, name) {
          if (name === 'animationName') {
            const still = (element as HTMLElement).style.animation === 'none';
            return still ? 'none' : (element.getAttribute('data-state') ?? 'none');
          }
          const value = Reflect.get(styles, name, styles);
          return typeof value === 'function' ? value.bind(styles) : value;
        },
      });
    });
    await openCamera();
    expect(dialog()?.style.animation).not.toBe('none');
    // In the call itself, before any timer: the caller may still move the focus elsewhere.
    const seen: unknown[] = [];
    onCode.mockImplementationOnce(() => seen.push(dialog(), document.activeElement === field()));
    await type('4006381333931');
    expect(seen).toEqual([null, true]);
    await pass(0);
    expect(document.activeElement).toBe(field());
    await type('9780201379624');
    expect(onCode.mock.calls.map(([text]) => text)).toEqual(['4006381333931', '9780201379624']);
  });

  it('a button that goes away leaves the focus in the field of the dialog', async () => {
    devices.names = ['back', 'front'];
    track = new PretendTrack('back', true);
    await openCamera();
    await act(async () => button(texts.torchOn).focus());
    // The light goes with the camera that had it.
    await act(async () => button(texts.changeCamera).click());
    expect(names()).not.toContain(texts.torchOn);
    expect(document.activeElement).toBe(field());
    track = new PretendTrack('front');
    await answer();
    await pass(0);
    await act(async () => button(texts.changeCamera).focus());
    act(() => track.say('ended'));
    expect(document.activeElement).toBe(field());
  });

  it('turning the camera on again leaves the focus on the dialog, not in its field', async () => {
    await openCamera();
    act(() => track.say('ended'));
    await press(texts.again);
    await pass(0);
    expect(said()).toBe(texts.opening);
    expect(document.activeElement).toBe(dialog());
  });

  it('goes through a whole flow: field first, then the buttons, Escape closes', async () => {
    await openCamera();
    const reached = [...(dialog() as HTMLElement).querySelectorAll<HTMLElement>('input, button')]
      .filter((one) => one.tabIndex >= 0 && !(one as HTMLInputElement).hidden)
      .map((one) => (one === field() ? 'field' : one.textContent));
    expect(reached).toEqual(['field', texts.use, texts.choosePicture, catalog.common.close]);
    for (const one of (dialog() as HTMLElement).querySelectorAll<HTMLElement>(
      'input:not([type="file"]), button',
    )) {
      expect(one.style.minBlockSize).toBe('2.75rem');
    }
    act(() => {
      dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await pass(0);
    expect(dialog()).toBeNull();
    expect(track.stops).toBe(1);
  });

  it('nothing zooms for who asked for no motion', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) => ({ matches: query.includes('reduce') }) as MediaQueryList,
    );
    await openDialog();
    expect(dialog()?.style.animation).toBe('none');
  });
});
