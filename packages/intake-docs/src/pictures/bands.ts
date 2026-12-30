// The older way to the pictures of a page: they are cut out of the JPEG that `drawPage` gave, which
// is decoded for it. The package gives them no more (`drawCuts` cuts them in the reading process,
// Q40.700); its tests hold the new pictures against these. Both cut by plan.ts.
import type { Image } from '@napi-rs/canvas';
import type { Band, Box, Cut, PageImage } from '../types.ts';
import { cutOut, forget, hasLastRow, pictureOf } from './canvas.ts';
import { DocReadError } from './errors.ts';
import { bandOf, cutPlan, type PlaceToCut } from './plan.ts';
import { checkImage } from './sizes.ts';

export { checkImage } from './sizes.ts';

/** Gives `use` the decoded picture, whose memory is given back after it: for each value of a page
 * one is decoded. */
function withPicture<Result>(image: PageImage, use: (picture: Image) => Result): Result {
  checkImage(image);
  const picture = pictureOf(image.jpeg);
  if (!picture) throw new DocReadError('corrupt');
  try {
    // One that cannot be decoded, or is cut off, would be drawn as white paper.
    if (picture.width !== image.width || picture.height !== image.height || !hasLastRow(picture)) {
      throw new DocReadError('corrupt');
    }
    return use(picture);
  } finally {
    forget(picture);
  }
}

/** The pictures of the plan with their JPEGs. */
const cutAll = (image: PageImage, cut: Cut, places?: PlaceToCut[]) =>
  withPicture(image, (picture) =>
    cutPlan(image, { turn: image.turn, cut, places }).map((planned) => ({
      planned,
      jpeg: cutOut(picture, planned.from, planned.to),
    })),
  );
const cutPieces = (image: PageImage, cut: Cut): Band[] =>
  cutAll(image, cut).map(({ planned, jpeg }) => bandOf(image, planned, jpeg));

/** The page from top to bottom in pieces no model shrinks, each beginning a little over the end of
 * the one before. Throws a `DocReadError` when `image` is not one `drawPage` gave. */
export const cutBands = (image: PageImage): Band[] => cutPieces(image, 'bands');

/** The whole page in one picture. Throws as `cutBands`. */
export const wholeImage = (image: PageImage): Band => cutPieces(image, 'whole')[0] as Band;

/** What stands at a place of the page, with a little around it. `margin` is in fractions of the page
 * too. Whatever `box` is, there is a picture, of a pixel at least. Throws as `cutBands`. */
export function cropPlace(image: PageImage, box: Box, margin?: number): { jpeg: Uint8Array } {
  const [place] = cutAll(image, 'none', [{ box, margin }]);
  return { jpeg: (place as { jpeg: Uint8Array }).jpeg };
}
