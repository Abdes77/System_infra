// The test implementation of the seam for pictures, on real drawings (TIMPU3S03A): the made-up
// documents of `@erp/intake-docs`, drawn by the real reading process. A page is drawn once for the
// file, in the first test that needs it.
import { crc32, deflateSync } from 'node:zlib';
import type { Band, Box, Turn } from '@erp/intake-docs';
import { documentBytes, madeUpDocuments } from '@erp/intake-docs/testing';
import { describe, expect, it } from 'vitest';
import { PdfWriter, write } from '../../../../intake-docs/test/pdf-write.ts';
import { look, type Pixels } from '../../../../intake-docs/test/pixels.ts';
import { drawnWidth } from '../../../src/intake/documents/picture-pages.ts';
import {
  bandStrips,
  type Cut,
  checkDrawn,
  type DrawInput,
  type DrawnPieces,
  NoPictureError,
  stripOf,
} from '../../../src/intake/documents/pictures.ts';
import { hiddenTextOf, pageSource, photoOf } from './page-source.ts';

const TURNS: Turn[] = [0, 90, 180, 270];
const UNIT: Box = { x0: 0, y0: 0, x1: 1, y1: 1 };
const documents = new Map(madeUpDocuments().map((d) => [d.id, d]));
const made = (id: string) => {
  const document = documents.get(id);
  if (!document) throw new Error(`no made-up document ${id}`);
  return document;
};
const scan05 = pageSource(documentBytes(made('scan-05')));
const photo07 = pageSource(documentBytes(made('photo-07')));

/** Draws and holds what came against what was asked. */
async function drawn(
  source: typeof scan05,
  page: number,
  turn: Turn,
  cut: Cut,
  width = 1_344,
): Promise<DrawnPieces> {
  const asked: DrawInput = { page, turn, width, cut };
  const got = await source.draw(asked);
  expect(checkDrawn(asked, got)).toBe('fits');
  return got;
}

const bytesOf = ({ jpeg }: Band): Buffer => Buffer.from(jpeg);

/** Ink around a place of the upright page, looked for in the piece that shows it. */
function contrastAt(piece: Band, box: Box): number {
  const pixels: Pixels = look(piece.jpeg);
  // The way back from the page into the piece: `toPage` is linear.
  const origin = piece.toPage({ x0: 0, y0: 0, x1: 0, y1: 0 });
  const across = piece.toPage({ x0: 1, y0: 0, x1: 1, y1: 0 });
  const down = piece.toPage({ x0: 0, y0: 1, x1: 0, y1: 1 });
  const [ax, ay] = [across.x0 - origin.x0, across.y0 - origin.y0];
  const [bx, by] = [down.x0 - origin.x0, down.y0 - origin.y0];
  const det = ax * by - bx * ay;
  const inPiece = (x: number, y: number) => ({
    u: ((x - origin.x0) * by - (y - origin.y0) * bx) / det,
    v: ((y - origin.y0) * ax - (x - origin.x0) * ay) / det,
  });
  const one = inPiece(box.x0, box.y0);
  const two = inPiece(box.x1, box.y1);
  const span = (a: number, b: number, side: number): [number, number] => [
    Math.max(0, Math.floor(Math.min(a, b) * side)),
    Math.min(side, Math.ceil(Math.max(a, b) * side)),
  ];
  const [left, right] = span(one.u, two.u, pixels.width);
  const [top, bottom] = span(one.v, two.v, pixels.height);
  let [dark, light] = [255, 0];
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const grey = pixels.data[4 * (y * pixels.width + x)] as number;
      dark = Math.min(dark, grey);
      light = Math.max(light, grey);
    }
  }
  return light - dark;
}

/** The second page of scan-05 lies upside down, and its expected places are those of it set upright:
 * on the page as `toPage` has it, as the file shows it, they are turned by a half. */
const asInTheFile = (box: Box): Box => ({
  x0: 1 - box.x1,
  y0: 1 - box.y1,
  x1: 1 - box.x0,
  y1: 1 - box.y0,
});

/** The first, a middle and the last place of a document's values on this page. */
function placesOn(id: string, page: number): Box[] {
  const boxes = made(id)
    .tables.flatMap(({ places }) => places.flat())
    .flatMap((place) => (place?.page === page && place.box ? [place.box] : []));
  return [boxes[0], boxes[boxes.length >> 1], boxes.at(-1)].filter((box) => box !== undefined);
}

function expectValues(pieces: readonly Band[], boxes: readonly Box[]): void {
  expect(boxes.length).toBeGreaterThan(0);
  for (const box of boxes) {
    const [x, y] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
    const piece = pieces.find((one) => {
      const shown = one.toPage(UNIT);
      return x >= shown.x0 && x <= shown.x1 && y >= shown.y0 && y <= shown.y1;
    });
    expect(piece).toBeDefined();
    expect(contrastAt(piece as Band, box)).toBeGreaterThan(60);
  }
}

/** A PNG of one grey, made here: no canvas is needed for it. */
function png(width: number, height: number): Uint8Array {
  const chunk = (name: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
    const framed = Buffer.alloc(body.length + 8);
    framed.writeUInt32BE(data.length, 0);
    body.copy(framed, 4);
    framed.writeUInt32BE(crc32(body), body.length + 4);
    return framed;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.writeUInt8(8, 8); // bits, then grey (0), packed, filtered and in passes: all 0
  const rows = Buffer.alloc(height * (width + 1), 200);
  for (let row = 0; row < height; row++) rows[row * (width + 1)] = 0;
  return new Uint8Array(
    Buffer.concat([
      Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', new Uint8Array()),
    ]),
  );
}

describe('the source of pictures of the tests', () => {
  it('source: the bands of a scanned page lying upside down', async () => {
    const got = await drawn(scan05, 2, 180, 'bands');
    expect(got.pieces).toHaveLength(bandStrips(got.height).length);
    expect(got.pieces.length).toBeGreaterThan(1);
  });

  it('source: the middle of a value of a scan lies where toPage says', async () => {
    expectValues(
      (await drawn(scan05, 2, 180, 'bands')).pieces,
      placesOn('scan-05', 2).map(asInTheFile),
    );
  });

  it('source: the whole of a scanned page, with its values where toPage says', async () => {
    const got = await drawn(scan05, 2, 180, 'whole');
    expect(got.pieces).toHaveLength(1);
    expectValues(got.pieces, placesOn('scan-05', 2).map(asInTheFile));
  });

  it('source: strips of a scanned page', async () => {
    const strips = [
      { from: 0.1, share: 0.2 },
      { from: 0.5, share: 0.123 },
    ];
    const got = await drawn(scan05, 2, 180, { strips });
    expect(got.pieces).toHaveLength(2);
    for (const [at, piece] of got.pieces.entries()) {
      const shown = stripOf(180, piece.toPage(UNIT));
      expect(shown.from * got.height).toBeCloseTo(Math.round((strips[at]?.from ?? 0) * got.height));
    }
  });

  it('source: the bands of a photo, with its values where toPage says', async () => {
    expectValues((await drawn(photo07, 1, 0, 'bands')).pieces, placesOn('photo-07', 1));
  });

  it('source: the whole of a photo and a strip of it', async () => {
    expectValues((await drawn(photo07, 1, 0, 'whole')).pieces, placesOn('photo-07', 1));
    const strips = [{ from: 0, share: 0.5 }];
    expectValues(
      (await drawn(photo07, 1, 0, { strips })).pieces,
      placesOn('photo-07', 1).slice(0, 1),
    );
  });

  for (const turn of TURNS) {
    it(`source: a strip of a band's rows is its JPEG byte for byte, turned by ${turn}`, async () => {
      const bands = await drawn(photo07, 1, turn, 'bands');
      const strips = bandStrips(bands.height);
      const got = await drawn(photo07, 1, turn, { strips });
      expect(got.pieces.map(bytesOf)).toEqual(bands.pieces.map(bytesOf));
      for (const [at, piece] of got.pieces.entries()) {
        expect(piece.toPage(UNIT)).toEqual(bands.pieces[at]?.toPage(UNIT));
      }
    });
  }

  it('source: stripOf turns the place of a band back into its strip, all four turns', () => {
    const boxes: Record<Turn, Box> = {
      0: { x0: 0, y0: 0.25, x1: 1, y1: 0.75 },
      90: { x0: 0.25, y0: 0, x1: 0.75, y1: 1 },
      180: { x0: 0, y0: 0.25, x1: 1, y1: 0.75 },
      270: { x0: 0.25, y0: 0, x1: 0.75, y1: 1 },
    };
    for (const turn of TURNS)
      expect(stripOf(turn, boxes[turn])).toEqual({ from: 0.25, share: 0.5 });
    const top: Box = { x0: 0, y0: 0, x1: 1, y1: 0.25 };
    expect(stripOf(180, top)).toEqual({ from: 0.75, share: 0.25 });
    expect(stripOf(270, { x0: 0.75, y0: 0, x1: 1, y1: 1 })).toEqual({ from: 0, share: 0.25 });
  });

  it('source: a page that does not exist is never', async () => {
    const asked = { page: 3, turn: 0, width: 1_344, cut: 'whole' } as const;
    const error = await scan05.draw(asked).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(NoPictureError);
    expect((error as NoPictureError).how).toBe('never');
    expect(scan05.drawn.at(-1)).toEqual(asked);
  });

  it('source: an ended signal is again', async () => {
    const signal = AbortSignal.abort();
    await expect(
      photo07.draw({ page: 1, turn: 0, width: 1_344, cut: 'whole', signal }),
    ).rejects.toMatchObject({ how: 'again' });
  });

  it('source: a very tall picture is drawn at drawnWidth and never wider', async () => {
    const source = pageSource(png(1_080, 9_000));
    const width = drawnWidth({ page: 1, kind: 'picture', width: 1_080, height: 9_000 }, 0);
    expect(width).toBe(1_200);
    const got = await drawn(source, 1, 0, 'bands', width as number);
    expect([got.width, got.height]).toEqual([1_200, 10_000]);
    await expect(
      source.draw({ page: 1, turn: 0, width: 1_344, cut: 'bands' }),
    ).rejects.toMatchObject({ how: 'never' });
  });

  it('hidden: the text layer of a scan leaves no trace', async () => {
    expect(await hiddenTextOf(documentBytes(made('scan-07')))).toBe('none');
  });

  it('hidden: near-white text over a scan shows', async () => {
    const writer = new PdfWriter();
    const picture = writer.picture([255, 255, 255]);
    const bytes = writer
      .page(`q 400 0 0 300 0 0 cm /P Do Q\n${write('words for a machine', 40, 150, '0.9 g')}`, {
        resources: `/XObject << /P ${picture} >>`,
      })
      .bytes();
    expect(await hiddenTextOf(bytes)).toBe('some');
  });

  it('hidden: a photo has no text objects, and a photo of a page is one', async () => {
    expect(await hiddenTextOf(documentBytes(made('photo-07')))).toBe('none');
    const photo = await photoOf(documentBytes(made('scan-05')), 2);
    expect(await hiddenTextOf(photo)).toBe('none');
  });

  it('hidden: what is not stated is missing', async () => {
    const asked = { page: 1, turn: 0, width: 1_344, cut: 'whole' } as const;
    expect(await photo07.draw(asked)).not.toHaveProperty('hiddenText');
    const bytes = documentBytes(made('photo-07'));
    expect(await pageSource(bytes, { hiddenText: 'some' }).draw(asked)).toMatchObject({
      hiddenText: 'some',
    });
    const none = await pageSource(bytes, { hiddenText: () => undefined }).draw(asked);
    expect(none).not.toHaveProperty('hiddenText');
  });
});
