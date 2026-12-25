// What the company does or sells: a few things as cards, as rows, or as a price list.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { addressField, imageField, type SiteImage, textField } from '../../fields.ts';
import { definePart } from '../../part.ts';
import { Link, Picture, SectionTitle, shownText, T } from '../../render/kit.tsx';
import { css } from './style.ts';

export type ServicesContent = {
  title: Text;
  intro: Text | null;
  items: {
    name: Text;
    text: Text | null;
    price: Text | null;
    picture: SiteImage | null;
    /** The page about it; its name is the link. */
    to: string | null;
  }[];
};

export const services = definePart<ServicesContent>({
  key: 'services',
  feature: null,
  entitlement: null,
  // `prices` shows no pictures.
  variants: ['cards', 'list', 'prices'],
  schema: z.strictObject({
    title: textField(120),
    intro: textField(300).nullable(),
    items: z
      .array(
        z.strictObject({
          name: textField(80),
          text: textField(400).nullable(),
          price: textField(60).nullable(),
          picture: imageField().nullable(),
          to: addressField().nullable(),
        }),
      )
      .min(1)
      .max(24),
  }),
  data: [],
  script: null,
  css,
  render({ content, variant, ...input }) {
    const { items } = content;
    const firstPictured = items.findIndex((item) => item.picture !== null);
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        {shownText(input, content.intro) && (
          <p className="lead">
            <T input={input} text={content.intro} />
          </p>
        )}
        <ul className="items">
          {items.map((item, at) => {
            const picture = variant === 'prices' ? null : item.picture;
            const name = <T input={input} text={item.name} />;
            const looks = [
              'item',
              ...(variant === 'cards' ? ['on-surface'] : []),
              ...(picture === null ? [] : ['pictured']),
            ];
            return (
              <li key={at} className={looks.join(' ')}>
                {picture && (
                  <Picture
                    input={input}
                    picture={picture}
                    sizes={variant === 'cards' ? 'third' : 'thumb'}
                    first={at === firstPictured}
                  />
                )}
                <div className="about">
                  {shownText(input, item.name) && (
                    <h3>
                      {item.to === null ? (
                        name
                      ) : (
                        <Link input={input} to={item.to}>
                          {name}
                        </Link>
                      )}
                    </h3>
                  )}
                  {shownText(input, item.text) && (
                    <p>
                      <T input={input} text={item.text} />
                    </p>
                  )}
                </div>
                {shownText(input, item.price) && (
                  <p className="price">
                    <T input={input} text={item.price} />
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </>
    );
  },
});
