// Pictures of the work, each with a line of its own when it has one: a grid, or a strip to scroll.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { imageField, type SiteImage, textField } from '../../fields.ts';
import { definePart } from '../../part.ts';
import { type KitInput, Picture, SectionTitle, shownText, T } from '../../render/kit.tsx';
import { siteText } from '../../text.ts';
import { css } from './style.ts';

export type GalleryContent = {
  title: Text | null;
  pictures: { picture: SiteImage; caption: Text | null }[];
};

/** The name of the strip for a screen reader; with the title, two strips of a page differ. */
function stripName(input: KitInput, title: Text | null): string {
  const shown = shownText(input, title);
  return shown === null
    ? siteText('gallery.strip', input.language).text
    : siteText('gallery.stripNamed', input.language, { title: shown.text }).text;
}

export const gallery = definePart<GalleryContent>({
  key: 'gallery',
  feature: null,
  entitlement: null,
  variants: ['grid', 'strip'],
  schema: z.strictObject({
    title: textField(120).nullable(),
    pictures: z
      .array(z.strictObject({ picture: imageField(), caption: textField(200).nullable() }))
      .min(1)
      .max(30),
  }),
  data: [],
  script: null,
  css,
  render({ content, variant, ...input }) {
    const pictures = (
      <ul className="pictures">
        {content.pictures.map((item, at) => (
          <li key={at}>
            <figure>
              <Picture input={input} picture={item.picture} sizes="third" first={at === 0} />
              {shownText(input, item.caption) && (
                <figcaption>
                  <T input={input} text={item.caption} />
                </figcaption>
              )}
            </figure>
          </li>
        ))}
      </ul>
    );
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        {variant === 'strip' ? (
          // Who has no pointer scrolls it with the arrow keys, so it takes the focus.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls must be focusable
          <section className="strip" tabIndex={0} aria-label={stripName(input, content.title)}>
            {pictures}
          </section>
        ) : (
          pictures
        )}
      </>
    );
  },
});
