// TAS9: the browser side of the assistant's files in a real browser. A photo as a phone takes it
// (turned by its Exif mark, with a place, a maker and a thumbnail) is made ready, and the module
// stays out of the first load. No sign-in and no server: the page is answered here.
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';

const ORIGIN = 'http://localhost:4417/';
const FILES = 'packages/runtime/src/assistant/files.ts';
const INDEX = 'packages/runtime/src/index.ts';
const MARKERS = ['Exif', 'MarkerMaker', 'MarkerPlace', 'MarkerThumb'];

test('a photo is sent upright, small and without its marks, by code loaded on demand', async ({
  page,
}) => {
  const module = await build({
    entryPoints: [FILES],
    bundle: true,
    format: 'iife',
    globalName: 'assistantFiles',
    write: false,
  });
  await page.route(`${ORIGIN}**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>files</title>' }),
  );
  await page.goto(ORIGIN);
  await page.addScriptTag({ content: module.outputFiles[0]?.text ?? '' });

  const result = await page.evaluate(async (markers) => {
    const { prepareFile } = (
      window as unknown as {
        assistantFiles: typeof import('../packages/runtime/src/assistant/files');
      }
    ).assistantFiles;
    const jpeg = async (width: number, height: number, colors: string[]) => {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      colors.forEach((color, i) => {
        context.fillStyle = color;
        context.fillRect(
          (i % 2) * (width / 2),
          Math.floor(i / 2) * (height / 2),
          width / 2,
          height / 2,
        );
      });
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
      return new Uint8Array(await blob.arrayBuffer());
    };
    const ascii = (text: string) => Array.from(`${text}\0`, (c) => c.charCodeAt(0));
    const u16 = (n: number) => [n & 255, n >> 8];
    const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
    const entry = (tag: number, type: number, count: number, value: number[]) => [
      ...u16(tag),
      ...u16(type),
      ...u32(count),
      ...value,
      ...[0, 0, 0, 0].slice(value.length),
    ];

    // The thumbnail carries its own mark in a comment segment.
    const small = await jpeg(32, 16, ['red', 'lime', 'blue', 'black']);
    const comment = ascii('MarkerThumb');
    const thumbnail = [
      0xff,
      0xd8,
      0xff,
      0xfe,
      0,
      comment.length + 2,
      ...comment,
      ...small.slice(2),
    ];
    const maker = ascii('MarkerMaker');
    const place = ascii('MarkerPlace');

    // TIFF, little end first: IFD0 (maker, turn mark, GPS), the GPS IFD (map datum), IFD1
    // (thumbnail), then the values the entries point at.
    const ifd0At = 8;
    const gpsAt = ifd0At + 2 + 3 * 12 + 4;
    const ifd1At = gpsAt + 2 + 1 * 12 + 4;
    const makerAt = ifd1At + 2 + 2 * 12 + 4;
    const placeAt = makerAt + maker.length;
    const thumbnailAt = placeAt + place.length;
    const tiff = [
      ...[0x49, 0x49, 42, 0],
      ...u32(ifd0At),
      ...u16(3),
      ...entry(0x010f, 2, maker.length, u32(makerAt)),
      ...entry(0x0112, 3, 1, u16(6)),
      ...entry(0x8825, 4, 1, u32(gpsAt)),
      ...u32(ifd1At),
      ...u16(1),
      ...entry(0x0012, 2, place.length, u32(placeAt)),
      ...u32(0),
      ...u16(2),
      ...entry(0x0201, 4, 1, u32(thumbnailAt)),
      ...entry(0x0202, 4, 1, u32(thumbnail.length)),
      ...u32(0),
      ...maker,
      ...place,
      ...thumbnail,
    ];
    const exif = [...ascii('Exif'), 0, ...tiff];
    // Lying down as stored: red, green over blue, black.
    const stored = await jpeg(3000, 1000, ['red', 'lime', 'blue', 'black']);
    const photo = new File(
      [
        new Uint8Array([0xff, 0xd8, 0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255]),
        new Uint8Array(exif),
        stored.slice(2),
      ],
      'IMG_1.jpeg',
      { type: 'image/jpeg' },
    );

    const latin = async (blob: Blob) =>
      new TextDecoder('windows-1252').decode(await blob.arrayBuffer());
    const found = async (blob: Blob) => {
      const text = await latin(blob);
      return markers.filter((m) => text.includes(m));
    };
    const pixels = async (blob: Blob, points: (w: number, h: number) => number[][]) => {
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      context.drawImage(bitmap, 0, 0);
      const colors = points(bitmap.width, bitmap.height).map(([x = 0, y = 0]) =>
        Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3), (v) =>
          v > 128 ? 1 : 0,
        ).join(''),
      );
      return { width: bitmap.width, height: bitmap.height, colors };
    };

    const prepared = await prepareFile(photo);
    const empty = new OffscreenCanvas(8, 8);
    empty.getContext('2d');
    const clear = await prepareFile(
      new File([await empty.convertToBlob({ type: 'image/png' })], 'clear.png', {
        type: 'image/png',
      }),
    );
    const excel = await prepareFile(new File([new Uint8Array([0x80, 0x3b, 0xe5])], 'a.csv'));
    return {
      before: await found(photo),
      after: await found(prepared.blob),
      name: prepared.name,
      contentType: prepared.contentType,
      picture: await pixels(prepared.blob, (w, h) => [
        [w / 4, h / 4],
        [(3 * w) / 4, h / 4],
        [w / 4, (3 * h) / 4],
        [(3 * w) / 4, (3 * h) / 4],
      ]),
      clear: await pixels(clear.blob, () => [[4, 4]]),
      excel: await excel.blob.text(),
    };
  }, MARKERS);

  expect(result.before).toEqual(MARKERS);
  expect(result.after).toEqual([]);
  expect(result).toMatchObject({ name: 'IMG_1.jpg', contentType: 'image/jpeg' });
  // Turned a quarter clockwise: blue, red over black, green; 1000 x 3000 cut to 2,048 long.
  expect(result.picture).toEqual({
    width: 683,
    height: 2048,
    colors: ['001', '100', '000', '010'],
  });
  expect(result.clear).toEqual({ width: 8, height: 8, colors: ['111'] });
  expect(result.excel).toBe('€;å');

  const { metafile } = await build({
    entryPoints: [INDEX],
    bundle: true,
    format: 'esm',
    splitting: true,
    packages: 'external',
    write: false,
    metafile: true,
    outdir: '.tmp/assistant-files-bundle',
  });
  const outputs = Object.entries(metafile.outputs);
  const entry = outputs.find(([, output]) => output.entryPoint === INDEX)?.[0] ?? '';
  const firstLoad = new Set([entry]);
  for (const path of firstLoad) {
    for (const imported of metafile.outputs[path]?.imports ?? []) {
      if (imported.kind === 'import-statement' && !imported.external) firstLoad.add(imported.path);
    }
  }
  const holds = (path: string) => FILES in (metafile.outputs[path]?.inputs ?? {});
  expect(metafile.outputs[entry]).toBeDefined();
  expect([...firstLoad].filter(holds)).toEqual([]);
  expect(outputs.filter(([path]) => holds(path))).toHaveLength(1);
});
