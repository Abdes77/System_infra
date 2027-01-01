// The PDF of the open page (feature `records.pdf`): its renderer is no part of the first load, it
// is loaded when a page is printed (step TUI10S09). The first print gives the file; a renderer that
// cannot be loaded (no network, a chunk of an older build) costs only the print.
import { type BlockProps, createRegistry, useAction } from '@erp/blocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { pdfText } from '../../../blocks/test/print/pdfText.ts';
import {
  button,
  click,
  config,
  fakeApi,
  h1,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  scopeOf,
  testRegistry,
} from './helpers.tsx';

/** How often the renderer was asked for, and whether it can be loaded. */
const renderer = vi.hoisted(() => ({ loads: 0, missing: false }));
vi.mock('../../src/print/printPage.ts', async (original) => {
  renderer.loads += 1;
  if (renderer.missing) throw new Error('Failed to fetch dynamically imported module');
  return original();
});

// The package's index names the renderer's functions too. A build drops what nobody imports; here
// the index would load the renderer with the runtime, and the first load could not be told apart.
vi.mock('../../src/print/index.ts', () => ({}));

const settings = z.object({});
const registry = createRegistry();
for (const def of testRegistry().list()) registry.register(def);
/** Prints the open page, as the blocks detail and calendar do, and has a line of its own in the PDF. */
registry.register({
  type: 'printer',
  version: 1,
  feature: 'core',
  settings,
  migrate: () => ({}),
  print: () => ({ kind: 'text', text: 'A line of the page', style: 'body' }),
  component: async () => ({
    default: (_: BlockProps<z.infer<typeof settings>>) => {
      const { printPage } = useAction();
      return printPage ? (
        <button type="button" onClick={() => printPage()}>
          PDF
        </button>
      ) : (
        <p>no print</p>
      );
    },
  }),
});

const pages = () => {
  const root = node(
    'stack',
    { testId: 'root' },
    {
      children: [
        node('printer'),
        node('scope', {}, { id: 's' }),
        node(
          'button',
          { label: 'Set' },
          { on: { press: { do: 'setVariable', name: 'mode', value: { value: 'on' } } as never } },
        ),
        node(
          'button',
          { label: 'Next' },
          { on: { press: { do: 'openPage', pageId: 'next', params: {} } as never } },
        ),
      ],
    },
  );
  return config(
    [
      page('home', 'Size & more', root, { vars: [{ name: 'mode', type: 'string' } as never] }),
      page('next', 'Next page', node('text', { text: 'next' })),
    ],
    [nav('n', 'Home', 'home')],
  );
};

function api(features: string[]) {
  const made = fakeApi().api;
  const get = made.me.get;
  made.me.get = (async () => ({ ...(await get()), features })) as typeof get;
  return made;
}

let app: MountedApp | undefined;
let files: { blob: Blob; name: string }[] = [];
const unhandled = vi.fn();

beforeEach(() => {
  files = [];
  unhandled.mockClear();
  process.on('unhandledRejection', unhandled);
  let last: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    last = blob as Blob;
    return 'blob:made';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    if (last && this.download) files.push({ blob: last, name: this.download });
  });
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  process.off('unhandledRejection', unhandled);
  vi.restoreAllMocks();
});

const open = async (features: string[]) => {
  app = await mountApp(pages(), '/p/home', { api: api(features), registry });
  return app;
};

// In this order: a module that could not be loaded is asked for again, one that was is kept.
describe('the PDF of the open page', () => {
  it('is not offered without its feature', async () => {
    await open(['core']);
    expect(button('PDF')).toBeUndefined();
    expect(renderer.loads).toBe(0);
  });

  it('breaks nothing else when its renderer cannot be loaded', async () => {
    renderer.missing = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { navigate } = await open(['core', 'records.pdf']);
    await click(button('PDF'));
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(warn.mock.calls[0]?.[0]).toBe('the PDF could not be made');
    expect(files).toEqual([]);
    // The page stands, its variables and its other actions work.
    expect(h1()).toBe('Size & more');
    await click(button('Set'));
    expect(scopeOf('s').vars).toEqual({ mode: 'on' });
    await click(button('Next'));
    expect(navigate).toHaveBeenCalledWith('/p/next');
    expect(h1()).toBe('Next page');
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('loads its renderer with the first print, not with the page, and gives the file', async () => {
    renderer.missing = false;
    renderer.loads = 0;
    await open(['core', 'records.pdf']);
    expect(button('PDF')).toBeDefined();
    expect(renderer.loads).toBe(0);
    await click(button('PDF'));
    await vi.waitFor(() => expect(files).toHaveLength(1), { timeout: 30_000 });
    expect(renderer.loads).toBe(1);
    expect(files[0]?.name).toBe('Size-more.pdf');
    const bytes = Buffer.from(await (files[0] as { blob: Blob }).blob.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdfText(bytes)).toContain('A line of the page');
    // The second print takes the renderer that is there.
    await click(button('PDF'));
    await vi.waitFor(() => expect(files).toHaveLength(2), { timeout: 30_000 });
    expect(renderer.loads).toBe(1);
  }, 60_000);
});
