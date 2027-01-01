// Three example sites, for tests and for the preview. Invented companies. `imageIds` names the
// pictures a site shows. Between them they have every variant of every part.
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
  {
    key: 'craftsman',
    doc: craftsman,
    imageIds: [
      'craftsman-anna',
      'craftsman-bench',
      'craftsman-door',
      'craftsman-drawers',
      'craftsman-kitchen',
      'craftsman-mehdi',
      'craftsman-pantry',
      'craftsman-shelves',
      'craftsman-stairs',
      'craftsman-timber',
      'craftsman-tools',
      'craftsman-window',
      'craftsman-workshop',
    ],
  },
  {
    key: 'restaurant',
    doc: restaurant,
    imageIds: [
      'restaurant-grill',
      'restaurant-knafeh',
      'restaurant-meze',
      'restaurant-oven',
      'restaurant-samira',
      'restaurant-table',
    ],
  },
  { key: 'consultancy', doc: consultancy, imageIds: [] },
];
