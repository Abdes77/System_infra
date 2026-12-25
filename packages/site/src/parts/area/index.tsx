// Where the company works or delivers: the names of the places, and a link to a map.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { addressField, plainField, textField } from '../../fields.ts';
import { isBlank } from '../../limits.ts';
import { definePart } from '../../part.ts';
import { CatalogText, Link, SectionTitle, shownText, T } from '../../render/kit.tsx';
import { isWebLink } from '../contact/index.tsx';
import { css } from './style.ts';

export type AreaContent = {
  title: Text;
  intro: Text | null;
  places: string[];
  /** The area on a map of another site; shown only when it is an `https:` link. */
  map: string | null;
};

export const area = definePart<AreaContent>({
  key: 'area',
  feature: null,
  entitlement: null,
  variants: ['list', 'tags'],
  schema: z.strictObject({
    title: textField(120),
    intro: textField(400).nullable(),
    places: z.array(plainField(80)).min(1).max(60),
    map: addressField().nullable(),
  }),
  data: [],
  script: null,
  css,
  render({ content, variant, ...input }) {
    const places = content.places.filter((place) => !isBlank(place));
    const map = content.map !== null && isWebLink(content.map) ? content.map : null;
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        {shownText(input, content.intro) && (
          <p className="lead">
            <T input={input} text={content.intro} />
          </p>
        )}
        {places.length > 0 && (
          <ul className="places">
            {places.map((place, at) => (
              <li key={at} className={variant === 'tags' ? 'place on-surface' : 'place'}>
                <bdi>{place}</bdi>
              </li>
            ))}
          </ul>
        )}
        {map !== null && (
          <p className="map">
            <Link input={input} to={map}>
              <CatalogText input={input} name="contact.map" />
            </Link>
          </p>
        )}
      </>
    );
  },
});
