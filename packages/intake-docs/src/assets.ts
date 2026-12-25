// The data folders of the installed pdfjs-dist, given to pdf.js as paths so that it reads them from
// disk and fetches nothing (Q40.403). Each path ends in `/`, as pdf.js asks.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')));
const folder = (name: string): string => `${join(root, name)}/`;

/** Spread into the parameters of pdf.js's `getDocument`. */
export const PDF_ASSETS = Object.freeze({
  standardFontDataUrl: folder('standard_fonts'),
  cMapUrl: folder('cmaps'),
  cMapPacked: true,
  wasmUrl: folder('wasm'),
  iccUrl: folder('iccs'),
});
