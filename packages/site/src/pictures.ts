// The widths in which a picture exists. The server makes the files with the same function that
// writes `srcset`.

export const SITE_IMAGE_WIDTHS = [480, 960, 1440, 1920] as const;

const WIDEST = SITE_IMAGE_WIDTHS[3];

/** The widths for a picture that is `width` wide: those below it, then its own, at most 1,920. */
export function pictureWidths(width: number): readonly number[] {
  const own = Math.min(Math.max(1, Math.floor(width)) || 1, WIDEST);
  return [...SITE_IMAGE_WIDTHS.filter((w) => w < own), own];
}
