// Three example sites, for tests and for the preview. Invented companies. `imageIds` names the
// pictures a site shows; there are none while the pages have no sections.
import type { SiteDoc } from '../doc.ts';
import { consultancy } from './consultancy.ts';
import { craftsman } from './craftsman.ts';
import { restaurant } from './restaurant.ts';

export { SHOWCASE_DESIGNS, type Showcase, showcaseSite } from './showcase.ts';

export const EXAMPLE_SITES: readonly {
  key: string;
  doc: SiteDoc;
  imageIds: readonly string[];
}[] = [
  { key: 'craftsman', doc: craftsman, imageIds: [] },
  { key: 'restaurant', doc: restaurant, imageIds: [] },
  { key: 'consultancy', doc: consultancy, imageIds: [] },
];
