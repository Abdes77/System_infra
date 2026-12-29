// A pretended camera for browser tests: `getUserMedia` gives a stream drawn from a picture, so a test
// needs no start option of the browser and no permission. How to use it: `e2e/README.md`, "A camera".
import { crc32, deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { SUPPORTED_FORMATS } from '../packages/ui/src/components/code-reader/formats.ts';
import type { CodeFormat } from '../packages/ui/src/components/code-reader/types.ts';
import {
  drawCode,
  drawEmpty,
  type Pixels,
} from '../packages/ui/test/code-reader/support/pictures.ts';

/** The size of every picture here. */
export const WIDTH = 640;
export const HEIGHT = 480;
/** The reader reads only the part the page shows, and a wide window cuts the picture off. */
const MOST_WIDE = 560;
const MOST_HIGH = 320;
/** Pixels of the narrowest bar or square: fewer cannot be read for sure, more says nothing more. */
const SMALLEST = 2;
const LARGEST = 8;

/** The pixels of `codePicture`, for who needs them otherwise than as a file. */
export function codePixels(text: string, format: CodeFormat): Pixels {
  if (!SUPPORTED_FORMATS.includes(format)) {
    throw new Error(
      `The code reader does not read "${format}", only ${SUPPORTED_FORMATS.join(', ')}`,
    );
  }
  const draw = (module: number) =>
    drawCode({ text, format, module, seed: 1, width: WIDTH, height: HEIGHT });
  // Once with a pixel for each bar or square, to see how many there are: the corner shows the table.
  const { data } = draw(1);
  const table = data[0];
  const extent = (length: number, at: (i: number) => number) => {
    const covered = Array.from({ length }, (_, i) => data[at(i) * 4] !== table);
    return covered.lastIndexOf(true) - covered.indexOf(true) + 1;
  };
  // Along the line and the column through the middle, from white margin to white margin.
  const wide = extent(WIDTH, (x) => (HEIGHT / 2) * WIDTH + x);
  const high = extent(HEIGHT, (y) => y * WIDTH + WIDTH / 2);
  const module = Math.min(LARGEST, Math.floor(Math.min(MOST_WIDE / wide, MOST_HIGH / high)));
  if (module < SMALLEST) throw new Error(`This ${format} is too large for a picture: "${text}"`);
  return draw(module);
}

/** The pixels of a picture without a code. */
export const emptyPixels = (): Pixels =>
  drawEmpty({ shows: 'surface', module: 4, seed: 1, width: WIDTH, height: HEIGHT });

/** A picture as a grey PNG file, for the pretended camera and for a file input. */
export type Picture = Buffer;

/** The picture of a code, in its middle. Throws for a format the reader does not read. */
export const codePicture = (text: string, format: CodeFormat): Picture =>
  pngOf(codePixels(text, format));

export const emptyPicture = (): Picture => pngOf(emptyPixels());

function pngOf({ data, width, height }: Pixels): Picture {
  const chunk = (type: string, content: Buffer) => {
    const named = Buffer.concat([Buffer.from(type, 'latin1'), content]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(content.length);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([length, named, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // Eight bits of grey; compression, filter and interlace have one plain value: 0.
  header[8] = 8;
  // Each line begins with its filter: 0, none.
  const lines = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      lines[y * (width + 1) + 1 + x] = data[(y * width + x) * 4] ?? 0;
    }
  }
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(lines)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export interface PretendedCamera {
  /** Shows this picture from now on, also in a stream that is open. A camera that was refused or taken away is back. */
  show(picture: Picture): Promise<void>;
  /** From now on the camera is refused, as by a person who says no. */
  refuse(): Promise<void>;
  /** The camera is pulled out: an open stream ends, and there is none until the next `show`. */
  takeAway(): Promise<void>;
  /** Whether a stream is open. */
  isOn(): Promise<boolean>;
}

/** What the page has of it. */
interface InPage {
  show(picture: string): Promise<void>;
  refuse(): void;
  takeAway(): void;
  isOn(): boolean;
}
type WithCamera = Window & { __pretendedCamera?: InPage };

/**
 * Call it before `page.goto`. Each load of the page begins anew with `picture`; `show`, `refuse` and
 * `takeAway` hold until the next load. A page whose Permissions-Policy closes the camera is refused, as
 * by a real one; whether the person allowed it is not asked. Sound alone still comes from the browser.
 */
export async function pretendCamera(page: Page, picture: Picture): Promise<PretendedCamera> {
  await page.addInitScript(install, {
    first: picture.toString('base64'),
    width: WIDTH,
    height: HEIGHT,
  });
  const tell = (act: keyof InPage, value = '') =>
    page.evaluate(
      ([act, value]) => {
        const camera = (window as WithCamera).__pretendedCamera;
        if (!camera) throw new Error('pretendCamera: load a page of https or localhost first');
        return camera[act](value);
      },
      [act, value] as const,
    );
  return {
    async show(next) {
      await tell('show', next.toString('base64'));
    },
    async refuse() {
      await tell('refuse');
    },
    async takeAway() {
      await tell('takeAway');
    },
    isOn: async () => (await tell('isOn')) === true,
  };
}

/** Runs in the page, before its own scripts, and so knows nothing of this file. */
function install({ first, width, height }: { first: string; width: number; height: number }) {
  const devices = navigator.mediaDevices;
  // Not a secure address: a page there has no camera, and none is pretended.
  if (!devices) return;
  const real = devices.getUserMedia.bind(devices);
  let image: ImageBitmap | null = null;
  /** The name of the error that asking for the camera gets. */
  let refusal: string | null = null;
  let tracks: MediaStreamTrack[] = [];

  async function load(base64: string) {
    const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
    // Not by an address: the content policy of the page would have a say.
    image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  }
  let loading = load(first);

  function open(): MediaStream {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    const draw = () => {
      if (image) context.drawImage(image, 0, 0, width, height);
    };
    draw();
    const stream = canvas.captureStream();
    const own = stream.getTracks();
    tracks.push(...own);
    // Also when nothing changes: a canvas that is not drawn gives no new picture, and the reader
    // reads only new ones.
    const beat = setInterval(() => {
      if (own.some((track) => track.readyState === 'live')) draw();
      else clearInterval(beat);
    }, 100);
    return stream;
  }

  devices.getUserMedia = async (wanted) => {
    if (!wanted?.video) return real(wanted);
    // Not in the types of TypeScript; only Chromium has it.
    const { featurePolicy } = document as Document & {
      featurePolicy: { allowsFeature(name: string): boolean };
    };
    if (!featurePolicy.allowsFeature('camera')) {
      throw new DOMException('Permission denied', 'NotAllowedError');
    }
    await loading;
    if (refusal) throw new DOMException('Pretended', refusal);
    return open();
  };

  (window as WithCamera).__pretendedCamera = {
    show(base64) {
      refusal = null;
      loading = load(base64);
      return loading;
    },
    refuse() {
      refusal = 'NotAllowedError';
    },
    takeAway() {
      refusal = 'NotFoundError';
      const open = tracks.filter((track) => track.readyState === 'live');
      tracks = [];
      for (const track of open) {
        track.stop();
        // `stop` says nothing; a camera that is gone does.
        track.dispatchEvent(new Event('ended'));
      }
    },
    isOn: () => tracks.some((track) => track.readyState === 'live'),
  };
}
