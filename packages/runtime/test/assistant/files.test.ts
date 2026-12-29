// @vitest-environment node
// TAS9: the browser side of the assistant's files, with a fake canvas and a fake client.
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AssistantFilesClient,
  FileNotPreparedError,
  prepareFile,
  sendFile,
} from '../../src/assistant/files.ts';

const MB = 1024 * 1024;

interface Drawn {
  calls: unknown[][];
  canvas: { width: number; height: number };
  closed: boolean;
}

let drawn: Drawn;
let source: { width: number; height: number };
let jpeg: Blob | null;

beforeEach(() => {
  source = { width: 4032, height: 3024 };
  jpeg = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
  drawn = { calls: [], canvas: { width: 0, height: 0 }, closed: false };
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({
      ...source,
      close: () => {
        drawn.closed = true;
      },
    })),
  );
  const context = {
    set fillStyle(value: string) {
      drawn.calls.push(['fillStyle', value]);
    },
    set imageSmoothingQuality(_value: string) {},
    fillRect: (...args: number[]) => drawn.calls.push(['fillRect', ...args]),
    drawImage: (_bitmap: unknown, ...args: number[]) => drawn.calls.push(['drawImage', ...args]),
  };
  const canvas = Object.assign(drawn.canvas, {
    getContext: () => context,
    toBlob: (done: (b: Blob | null) => void, type: string, quality: number) => {
      drawn.calls.push(['toBlob', canvas.width, canvas.height, type, quality]);
      done(jpeg);
    },
  });
  vi.stubGlobal('document', { createElement: () => canvas });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const file = (bytes: string | number[], name: string, type = ''): File =>
  new File([typeof bytes === 'string' ? bytes : new Uint8Array(bytes)], name, { type });

/** A file that only claims a size, and whose bytes must not be read. */
function sized(size: number, name: string, type = ''): { file: File; read: () => number } {
  const f = file('x', name, type);
  const arrayBuffer = vi.fn(f.arrayBuffer.bind(f));
  Object.defineProperties(f, { size: { value: size }, arrayBuffer: { value: arrayBuffer } });
  return { file: f, read: () => arrayBuffer.mock.calls.length };
}

const bytesOf = async (blob: Blob): Promise<number[]> =>
  Array.from(new Uint8Array(await blob.arrayBuffer()));
const textOf = async (blob: Blob): Promise<string> =>
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await blob.arrayBuffer());
const sha = async (blob: Blob) =>
  createHash('sha256')
    .update(new Uint8Array(await blob.arrayBuffer()))
    .digest('hex');
const refused = (promise: Promise<unknown>, code: string) =>
  expect(promise).rejects.toMatchObject({ name: 'FileNotPreparedError', code });

describe('pictures', () => {
  it('are drawn upright on white, 2,048 long, as JPEG, and released', async () => {
    const photo = file('photo', 'IMG_0001.HEIC', 'image/heic');
    const prepared = await prepareFile(photo);
    expect(createImageBitmap).toHaveBeenCalledWith(photo, { imageOrientation: 'from-image' });
    expect(drawn.calls).toEqual([
      ['fillStyle', 'white'],
      ['fillRect', 0, 0, 2048, 1536],
      ['drawImage', 0, 0, 2048, 1536],
      ['toBlob', 2048, 1536, 'image/jpeg', 0.85],
    ]);
    expect(prepared).toEqual({
      blob: jpeg,
      name: 'IMG_0001.jpg',
      contentType: 'image/jpeg',
      sha256: await sha(jpeg as Blob),
    });
    expect(drawn.closed).toBe(true);
    expect(drawn.canvas).toMatchObject({ width: 0, height: 0 });
  });

  it.each([
    [1000, 3000, 683, 2048],
    [640, 480, 640, 480],
    [2048, 2048, 2048, 2048],
    [9000, 1, 2048, 1],
  ])('of %i x %i become %i x %i, never larger', async (w, h, width, height) => {
    source = { width: w, height: h };
    await prepareFile(file('p', 'a.png', 'image/png'));
    expect(drawn.calls).toContainEqual(['toBlob', width, height, 'image/jpeg', 0.85]);
  });

  it.each(['jpg', 'JPEG', 'png', 'gif', 'webp', 'heic', 'heif'])(
    'are known by the extension %s when the browser gives no type',
    async (extension) => {
      const prepared = await prepareFile(file('p', `a.${extension}`));
      expect(prepared).toMatchObject({ name: 'a.jpg', contentType: 'image/jpeg' });
    },
  );

  it('keep a name files.uploadStart takes', async () => {
    const name = async (from: string) => (await prepareFile(file('p', from, 'image/png'))).name;
    expect(await name('photo')).toBe('photo.jpg');
    expect(await name('a.b.png')).toBe('a.b.jpg');
    expect(await name('.png')).toBe('picture.jpg');
    expect(await name(' . .png')).toBe('picture.jpg');
    expect(await name(`${'å'.repeat(3000)}.png`)).toBe(`${'å'.repeat(200)}.jpg`);
  });

  it('are taken however large the original is', async () => {
    const big = sized(40 * MB, 'big.jpg', 'image/jpeg');
    await expect(prepareFile(big.file)).resolves.toMatchObject({ name: 'big.jpg' });
    expect(big.read()).toBe(0);
  });

  it('that cannot be opened are picture_not_openable', async () => {
    vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error('decode'));
    await refused(prepareFile(file('p', 'a.heic', 'image/heic')), 'picture_not_openable');
  });

  it('that cannot be drawn or saved are picture_not_openable, and released', async () => {
    jpeg = null;
    await refused(prepareFile(file('p', 'a.png', 'image/png')), 'picture_not_openable');
    expect(drawn.closed).toBe(true);
    expect(drawn.canvas).toMatchObject({ width: 0, height: 0 });
    drawn.closed = false;
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    await refused(prepareFile(file('p', 'a.png', 'image/png')), 'picture_not_openable');
    expect(drawn.closed).toBe(true);
  });
});

describe('text', () => {
  it.each([
    ['a.csv', 'application/vnd.ms-excel', 'text/csv'],
    ['a.CSV', '', 'text/csv'],
    ['a.txt', '', 'text/plain'],
    ['a.text', '', 'text/plain'],
    ['a.log', '', 'text/plain'],
    ['a.md', 'text/markdown', 'text/plain'],
  ])('%s given as "%s" is %s', async (name, type, contentType) => {
    const prepared = await prepareFile(file('a;b', name, type));
    expect(prepared).toMatchObject({ name, contentType });
  });

  it.each([
    ['.csv', 'text.csv'],
    [' .MD', 'text.md'],
    ['\u202e.log', 'text.log'],
  ])('named only "%s" gets a name files.uploadStart takes', async (from, name) => {
    expect((await prepareFile(file('a;b', from))).name).toBe(name);
  });

  it('in UTF-8 passes byte for byte, with its mark', async () => {
    const original = file([0xef, 0xbb, 0xbf, 0xc3, 0xa5, 0x0d, 0x0a], 'a.csv');
    const prepared = await prepareFile(original);
    expect(prepared.blob).toBe(original);
    expect(prepared.sha256).toBe(await sha(original));
  });

  it.each([
    ['Windows-1252', [0x52, 0xe4, 0x6b, 0x3b, 0x80], 'Räk;€'],
    ['UTF-16 little end first', [0xff, 0xfe, 0xe5, 0x00, 0x3b, 0x00], 'å;'],
    ['UTF-16 big end first', [0xfe, 0xff, 0x00, 0xe5, 0x00, 0x3b], 'å;'],
  ])('in %s is written again as UTF-8', async (_, bytes, text) => {
    const prepared = await prepareFile(file(bytes, 'a.csv'));
    expect(await textOf(prepared.blob)).toBe(text);
    expect(prepared.sha256).toBe(await sha(prepared.blob));
  });

  it('that is neither stays as it is', async () => {
    const prepared = await prepareFile(file([0xe5, 0x00, 0x41], 'a.txt'));
    expect(await bytesOf(prepared.blob)).toEqual([0xe5, 0x00, 0x41]);
  });

  it('that grows over 25 MB as UTF-8 is file_size', async () => {
    const bytes = new Uint8Array(13 * MB).fill(0xe5);
    await refused(prepareFile(new File([bytes], 'a.txt')), 'file_size');
  });
});

describe('other kinds and sizes', () => {
  it('pass unchanged', async () => {
    const original = file([0xff, 0x00, 0x01], 'a.pdf', 'application/pdf');
    const prepared = await prepareFile(original);
    expect(prepared).toEqual({
      blob: original,
      name: 'a.pdf',
      contentType: 'application/pdf',
      sha256: await sha(original),
    });
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'a.pdf', 'application/pdf'],
    [0, 'a.png', 'image/png'],
    [0, 'a.csv', ''],
    [25 * MB + 1, 'a.pdf', 'application/pdf'],
    [25 * MB + 1, 'a.csv', ''],
  ])('of %i bytes (%s) are file_size before a byte is read', async (size, name, type) => {
    const wrong = sized(size, name, type);
    await refused(prepareFile(wrong.file), 'file_size');
    expect(wrong.read()).toBe(0);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it('of exactly 25 MB are taken', async () => {
    const full = sized(25 * MB, 'a.pdf', 'application/pdf');
    await expect(prepareFile(full.file)).resolves.toMatchObject({ name: 'a.pdf' });
  });
});

describe('sendFile', () => {
  const upload = {
    url: 'https://store.example/key?signature=secret',
    method: 'PUT' as const,
    headers: { 'content-type': 'application/pdf', 'x-check': '1' },
  };
  const pdf = () => file('%PDF-', 'a.pdf', 'application/pdf');

  function setup(failing?: string) {
    const order: string[] = [];
    const step = <T>(name: string, answer: T) =>
      vi.fn(async (..._args: unknown[]) => {
        order.push(name);
        if (name === failing) throw new Error(`${name} failed`);
        return answer;
      });
    const uploadStart = step('uploadStart', { fileId: 'f1', upload, expiresAt: '' });
    const put = step('put', new Response(null, { status: failing === 'status' ? 403 : 200 }));
    const uploadComplete = step('uploadComplete', { fileId: 'f1', status: 'scanning' });
    const add = step('add', { state: 'waiting', kind: 'document' });
    vi.stubGlobal('fetch', put);
    const client = {
      files: { uploadStart, uploadComplete },
      assistantFiles: { add },
    } as unknown as AssistantFilesClient;
    return { order, client, uploadStart, put, uploadComplete, add };
  }

  it('starts, uploads with exactly what was answered, completes and adds', async () => {
    const t = setup();
    const original = pdf();
    await expect(sendFile(t.client, original)).resolves.toEqual({
      fileId: 'f1',
      state: 'waiting',
      kind: 'document',
    });
    expect(t.order).toEqual(['uploadStart', 'put', 'uploadComplete', 'add']);
    expect(t.uploadStart).toHaveBeenCalledWith({
      name: 'a.pdf',
      size: 5,
      contentType: 'application/pdf',
      sha256: await sha(original),
    });
    expect(t.put.mock.calls[0]).toEqual([
      upload.url,
      { method: 'PUT', headers: upload.headers, body: original },
    ]);
    expect(t.uploadComplete).toHaveBeenCalledWith({ fileId: 'f1' });
    expect(t.add).toHaveBeenCalledWith({ fileId: 'f1' });
  });

  it.each([
    ['uploadStart', ['uploadStart']],
    ['put', ['uploadStart', 'put']],
    ['uploadComplete', ['uploadStart', 'put', 'uploadComplete']],
    ['add', ['uploadStart', 'put', 'uploadComplete', 'add']],
  ])('stops at a failing %s and throws its error', async (failing, order) => {
    const t = setup(failing);
    await expect(sendFile(t.client, pdf())).rejects.toThrow(`${failing} failed`);
    expect(t.order).toEqual(order);
  });

  it('throws on an error status, without the link', async () => {
    const t = setup('status');
    const error = await sendFile(t.client, pdf()).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('The upload was refused (403)');
    expect(t.order).toEqual(['uploadStart', 'put']);
  });

  it('calls nothing for a file that cannot be made ready', async () => {
    const t = setup();
    await expect(sendFile(t.client, file('', 'a.pdf'))).rejects.toBeInstanceOf(
      FileNotPreparedError,
    );
    expect(t.order).toEqual([]);
  });
});
