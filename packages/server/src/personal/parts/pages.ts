// The part `pages` of the personal layer: a user's own pages (autobuild/SPEC.md Q47.305). The start
// of the app gets their ids, titles and order; what is on a page is read when it is opened. No
// `sweep`: a page holds no record data, and what its reader may no longer see is taken out at each
// opening.
import { forgetPages, type OwnPage, ownPages } from '../pages.ts';
import type { PersonalPartEntry } from '../parts.ts';

export const pagesPart: PersonalPartEntry = {
  key: 'pages',
  feature: 'personal.pages',
  load: (tx, who) => ownPages(tx, who),
  own: (loaded) => ({ pages: (loaded as OwnPage[]).map(({ id }) => ({ id })) }),
  forget: (tx, who) => forgetPages(tx, who),
};
