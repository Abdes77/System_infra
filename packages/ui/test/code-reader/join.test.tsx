// The two ways of reading as the component joins them, with nothing between: the browser's own
// reader, and the package in its worker when that one fails.
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import catalog from '../../../i18n/locales/en.json';
import { CodeReader } from '../../src/components/code-reader/index.ts';
import { PretendDevices, PretendStream, PretendTrack } from './pretend-camera.ts';
import { type PretendBitmaps, PretendWorker, pretendBrowser } from './support/pretend-worker.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const texts = catalog.common.codeReader;
const CONSOLE = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
let i18n: Awaited<ReturnType<typeof initI18n>>;
let host: HTMLElement;
let root: Root;
let onCode: ReturnType<typeof vi.fn<(text: string, format: string) => void>>;
let written: ReturnType<typeof vi.fn<() => void>>;
let devices: PretendDevices;
let bitmaps: PretendBitmaps;
let mediaDevices: PropertyDescriptor | undefined;
/** The frames the browser's own reader was given. */
let native: unknown[];

beforeAll(async () => {
  i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => catalog }) });
});

beforeEach(() => {
  vi.useFakeTimers();
  written = vi.fn<() => void>();
  for (const method of CONSOLE) vi.spyOn(console, method).mockImplementation(written);
  onCode = vi.fn();
  bitmaps = pretendBrowser();
  native = [];
  vi.stubGlobal(
    'BarcodeDetector',
    class {
      static getSupportedFormats = async () => [
        'qr_code',
        'data_matrix',
        'code_128',
        'code_39',
        'ean_13',
        'ean_8',
        'pdf417',
      ];
      // There, and without its service: it fails at the first frame.
      detect(frame: unknown) {
        native.push(frame);
        return Promise.reject(new DOMException('SECRET service', 'NotSupportedError'));
      }
    },
  );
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
  expect(written).not.toHaveBeenCalled();
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const press = (name: string) =>
  act(async () => {
    const found = [...document.querySelectorAll('button')].find((one) => one.textContent === name);
    if (!found) throw new Error(`No button "${name}"`);
    found.click();
  });
const worker = () => PretendWorker.made[0] as PretendWorker;

describe('the two ways joined', () => {
  it('makes no worker before the dialog opens, and the package gets the failed frame', async () => {
    act(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <CodeReader label="Serial number" onCode={onCode} />
        </I18nextProvider>,
      ),
    );
    await pass(5000);
    expect(PretendWorker.made).toHaveLength(0);
    expect(bitmaps.calls).toHaveLength(0);
    await press(texts.scan);
    await act(async () => devices.last.answer(new PretendStream(new PretendTrack('back'))));
    await pass(0);
    expect(native).toHaveLength(1);
    expect(PretendWorker.made).toHaveLength(1);
    await act(async () => worker().answer(0, []));
    await pass(0);
    // The frame the first way failed on, copied for the worker.
    expect(bitmaps.calls.map((call) => call.source)).toContain(native[0]);
    expect(worker().asked).toHaveLength(2);
    await act(async () => worker().answer(1, [{ text: 'SN-1', format: 'qr' }]));
    await pass(0);
    expect(onCode.mock.calls).toEqual([['SN-1', 'qr']]);
    expect(worker().terminated).toBe(1);
  });

  it('makes the worker when a picture is chosen, and ends it afterwards', async () => {
    act(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <CodeReader label="Serial number" onCode={onCode} />
        </I18nextProvider>,
      ),
    );
    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    const asked = vi.spyOn(input, 'click').mockImplementation(() => {});
    await press(texts.choosePicture);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(PretendWorker.made).toHaveLength(0);
    const bytes = new Uint8Array(33);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
    new DataView(bytes.buffer).setUint32(16, 8);
    new DataView(bytes.buffer).setUint32(20, 6);
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [new File([bytes], 'a.png')] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(0);
    });
    await pass(0);
    expect(PretendWorker.made).toHaveLength(1);
    await act(async () => worker().answer(0, []));
    await pass(0);
    await act(async () => worker().answer(1, [{ text: 'SN-2', format: 'code_128' }]));
    await pass(0);
    expect(onCode.mock.calls).toEqual([['SN-2', 'code_128']]);
    expect(worker().terminated).toBe(1);
    expect(bitmaps.allEnded()).toBe(true);
  });
});
