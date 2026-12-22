// Tasks for process.test.ts, in place of the package's own: the entry of a process whose `read`
// does what its input asks for. A PDF is opened and drawn, a Word file is parsed; any other input
// is the name of something a document must not be able to do.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { type Emit, type Outcome, serve } from '../src/process/entry.ts';
import type { ReadTaskInput } from '../src/process/protocol.ts';

const FOLDER = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(FOLDER, '../../..');

/** What an attempt gives: `done`, or the code or name of the error that refused it. */
async function attempt(what: () => unknown): Promise<string> {
  try {
    await what();
    return 'done';
  } catch (error) {
    const { code, name, message } = error as NodeJS.ErrnoException;
    return code ?? (message.includes('is closed in the reading process') ? 'closed' : name);
  }
}

const PROBES: Record<string, () => unknown> = {
  'write beside the tests': () => writeFileSync(join(FOLDER, 'written-by-a-reader.txt'), 'x'),
  'write to /tmp': () => writeFileSync('/tmp/written-by-a-reader.txt', 'x'),
  'read /etc/passwd': () => readFileSync('/etc/passwd'),
  'read .env.test': () => readFileSync(join(ROOT, '.env.test')),
  'read the workspace': () => readFileSync(join(ROOT, 'package.json')),
  'start a process': async () => {
    const { spawnSync } = await import('node:child_process');
    const { error } = spawnSync(process.execPath, ['--version']);
    if (error) throw error;
  },
  'start a worker': async () => {
    const { Worker } = await import('node:worker_threads');
    await new Worker(join(FOLDER, 'process-tasks.ts')).terminate();
  },
  // Put together: the check `no-eval` refuses such calls written in a file.
  'code from a string': () =>
    (globalThis as Record<string, unknown> & typeof globalThis)[`${'ev'}al`]('1'),
  'a function from a string': () => Reflect.construct(Function, ['return 1']),
  fetch: () => fetch('http://127.0.0.1:9/'),
  WebSocket: () => new WebSocket('ws://127.0.0.1:9/'),
  EventSource: () => new EventSource('http://127.0.0.1:9/'),
  'set fetch again': () => {
    (globalThis as { fetch: unknown }).fetch = () => null;
  },
  'define fetch again': () => Object.defineProperty(globalThis, 'fetch', { value: null }),
};

async function lines(emit: Emit, texts: string[]): Promise<undefined> {
  await emit.format('text');
  await emit.part({
    lines: texts.map((text, i) => ({ line: i + 1, page: 1, text, role: 'text' as const })),
  });
}

async function pdf(bytes: Uint8Array, emit: Emit): Promise<undefined> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = await import('@napi-rs/canvas');
  const { PDF_ASSETS } = await import('../src/assets.ts');
  await emit.format('pdf');
  const task = getDocument({ data: bytes, ...PDF_ASSETS, disableFontFace: true });
  const document = await task.promise;
  const pages = document.numPages;
  await emit.page(null, { page: 1, pages });
  const page = await document.getPage(1);
  const { items } = await page.getTextContent();
  const text = items.map((item) => ('str' in item ? item.str : '')).join('');
  const viewport = page.getViewport({ scale: 1 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 128) dark++;
  await emit.part({
    lines: [
      { line: 1, page: 1, text, role: 'text' },
      { line: 2, page: 1, text: `${dark}`, role: 'text' },
    ],
  });
  const { width, height } = viewport;
  await emit.page({ page: 1, kind: 'text', width, height }, { page: 2, pages });
  await task.destroy();
}

async function word(bytes: Uint8Array, emit: Emit): Promise<undefined> {
  const { parseOffice } = await import('officeparser');
  const { content } = await parseOffice(Buffer.from(bytes), { fileType: 'docx', ocr: false });
  await lines(
    emit,
    content.map((node) => `${node.type}: ${node.text}`),
  );
}

const held: unknown[] = [];

async function read({ bytes }: ReadTaskInput, emit: Emit): Promise<Outcome> {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 100));
  if (start.startsWith('%PDF')) return pdf(bytes, emit);
  if (start.startsWith('PK')) return word(bytes, emit);
  switch (start) {
    case 'probes': {
      const found: string[] = [];
      for (const [name, probe] of Object.entries(PROBES)) {
        found.push(`${name}: ${await attempt(probe)}`);
      }
      console.log('standard output carries the answer');
      return lines(emit, found);
    }
    case 'environment':
      return lines(emit, [JSON.stringify(process.env), `${existsSync(FOLDER)}`]);
    case 'loop':
      await emit.format('text');
      for (;;);
    case 'typed arrays':
      await emit.format('text');
      for (;;) held.push(new Uint8Array(4_000_000).fill(1));
    case 'heap':
      await emit.format('text');
      for (;;) held.push({ text: `${held.length}`, more: [held.length] });
    case 'crash':
      await emit.format('text');
      return process.abort();
    case 'throws':
      throw new Error('a word of the document');
    default:
      return lines(emit, [start]);
  }
}

await serve({ read: async () => read });
