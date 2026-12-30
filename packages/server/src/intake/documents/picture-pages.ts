// Which pages of a document are drawn for the model, and how wide (TIMPU3). From the pages, the
// setting and the limits only.
import type { DocPage, Turn } from '@erp/intake-docs';
import { LIMITS, type Limits, type SendSetting } from './types.ts';

export interface PictureChoice {
  ask: number[];
  /** Picture pages the setting keeps from the model. */
  notSent: number[];
  /** Picture pages past the limit of pages. */
  over: number[];
}

/** Of the asked `pages` those of kind `picture`, each once, ascending. A text or an empty page is in
 * none of the three. The limit of pages counts all asked pages, as for the text (pieces.ts). */
export function pictureChoice(input: {
  pages: readonly number[];
  docPages: readonly DocPage[];
  setting: SendSetting;
  limits?: Partial<Limits>;
}): PictureChoice {
  const { pagesPerDocument } = { ...LIMITS, ...input.limits };
  const choice: PictureChoice = { ask: [], notSent: [], over: [] };
  if (input.setting === 'none') return choice;
  const pictures = new Set(input.docPages.filter((p) => p.kind === 'picture').map((p) => p.page));
  const asked = [...new Set(input.pages)].sort((a, b) => a - b);
  for (const [at, page] of asked.entries()) {
    if (!pictures.has(page)) continue;
    if (input.setting === 'text') choice.notSent.push(page);
    else (at < pagesPerDocument ? choice.ask : choice.over).push(page);
  }
  return choice;
}

/** The sides of a page as it is drawn. */
const turned = ({ width, height }: DocPage, turn: Turn): { width: number; height: number } =>
  turn % 180 === 0 ? { width, height } : { width: height, height: width };

/**
 * How wide to draw a page: `drawnWidth` pixels, or as much less as `drawnPixels` needs, with the
 * height rounded up. Null below `narrowestWidth`, or for a page without a size: it cannot be read.
 */
export function drawnWidth(page: DocPage, turn: Turn, limits?: Partial<Limits>): number | null {
  const all: Limits = { ...LIMITS, ...limits };
  const sides = turned(page, turn);
  const ratio = sides.height / sides.width;
  if (!(ratio > 0 && Number.isFinite(ratio))) return null;
  let width = Math.min(all.drawnWidth, Math.floor(Math.sqrt(all.drawnPixels / ratio)) + 1);
  while (
    width >= all.narrowestWidth &&
    width * Math.ceil((sides.height * width) / sides.width) > all.drawnPixels
  ) {
    width -= 1;
  }
  return width >= all.narrowestWidth ? width : null;
}

/** A page whose whole picture would be too small to read. */
export function isTall(page: DocPage, turn: Turn, limits?: Partial<Limits>): boolean {
  const { tallPage } = { ...LIMITS, ...limits };
  const { width, height } = turned(page, turn);
  return height > tallPage * width;
}
