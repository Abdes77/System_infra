// @vitest-environment node
import { expect, it } from 'vitest';
import { pictureWidths, SITE_IMAGE_WIDTHS } from '../../src/index.ts';

it.each([
  [1, [1]],
  [479, [479]],
  [480, [480]],
  [481, [480, 481]],
  [700, [480, 700]],
  [1_920, [480, 960, 1_440, 1_920]],
  [1_921, [480, 960, 1_440, 1_920]],
  [4_000, [480, 960, 1_440, 1_920]],
  [700.9, [480, 700]],
  [0, [1]],
  [-5, [1]],
  [Number.NaN, [1]],
  [Number.POSITIVE_INFINITY, [480, 960, 1_440, 1_920]],
])('a picture %s wide has the files %j', (width, widths) => {
  expect(pictureWidths(width)).toEqual(widths);
});

it('the list is the one of the brief', () => {
  expect(SITE_IMAGE_WIDTHS).toEqual([480, 960, 1_440, 1_920]);
});
