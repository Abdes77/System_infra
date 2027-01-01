// The blocks `print.document` and `email.document` on a page without a record of its own: the code
// that reads the document is loaded once a record is chosen. While it comes the search stays, with
// its focus; when it cannot be loaded that is said in the document's place, and another try works.
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../src/index.ts';
import { deferred, fakeApi, fakePrintApi, previewDoc, row } from './data/helpers.tsx';
import type { MountedBlock } from './mount-block.tsx';

const ACCESS = '../src/data/print/access.ts';
const FEATURES = ['core', 'print.templates', 'print.emails'];
const RECORD = '0190a2c4-0000-7000-8000-000000000007';
const HTML = '<!doctype html><html><head></head><body><p>Hello</p></body></html>';

const loading = vi.hoisted(() => ({ gate: undefined as Promise<void> | undefined }));
let mounted: MountedBlock | undefined;

beforeEach(() => {
  // What was loaded for one block would be there for the next.
  vi.resetModules();
  vi.doMock(ACCESS, async (original) => {
    await loading.gate;
    return original();
  });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.doUnmock(ACCESS);
  vi.resetModules();
});

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
async function until(what: string, check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i++) await wait(10);
  if (!check()) throw new Error(`never: ${what}`);
}

it.each([
  ['print.document', {}, 'The document could not be loaded.', 'Loading the document…'],
  [
    'email.document',
    { subject: { en: 'x' } },
    'The e-mail could not be loaded.',
    'Loading the e-mail…',
  ],
] as const)(
  '%s keeps the search and offers another try',
  async (type, more, failed, wording) => {
    const { mountBlock, typeIdOf } = await import('./mount-block.tsx');
    const typeId = typeIdOf('company');
    const fake = fakeApi([{ ...row(RECORD, {}), typeId }]);
    const print = fakePrintApi();
    const preview = vi.fn(async () => ({ ...previewDoc(), html: HTML }));
    const emailPreview = vi.fn(async () => ({ subject: 'Hello', html: HTML, text: 'Hello' }));
    const api = {
      ...fake.api,
      print: { ...print.print, preview, emailPreview },
    } as unknown as RuntimeApi;
    const gate = deferred<void>();
    loading.gate = gate.promise;
    mounted = await mountBlock({ type, settings: { typeId, ...more }, api, features: FEATURES });
    const { host } = mounted;
    const search = () => host.querySelector<HTMLInputElement>('input[role="combobox"]');
    const field = search() as HTMLInputElement;
    await act(async () => {
      field.focus();
      field.click();
    });
    await until('a record is offered', () => host.querySelector('[role="option"]') !== null);
    await act(async () => host.querySelector<HTMLElement>('[role="option"]')?.click());
    await wait(20);

    expect(search()).toBe(field);
    for (let at: HTMLElement | null = field; at; at = at.parentElement) {
      expect(at.style.display).not.toBe('none');
    }
    expect(host.textContent).toContain(wording);

    gate.reject(new TypeError('Failed to fetch dynamically imported module'));
    await until('the failure is said', () => host.textContent?.includes(failed) === true);
    expect(search()).toBe(field);
    expect(host.querySelector('[data-slot="block-placeholder"]')).toBeNull();
    expect(preview).not.toHaveBeenCalled();
    expect(emailPreview).not.toHaveBeenCalled();

    // A failed load is kept for five seconds (`live/later.ts`).
    loading.gate = undefined;
    await wait(5_100);
    const again = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try again');
    await act(async () => again?.click());
    await until('the document is drawn', () => host.querySelector('iframe') !== null);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(search()).toBe(field);
  },
  20_000,
);
