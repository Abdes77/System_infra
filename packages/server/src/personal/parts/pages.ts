// The part `pages` of the personal layer: a user's own pages. It holds nothing yet, so
// there is nothing to load, sweep or forget; track TUP3 replaces this file and no other.
import type { PersonalPartEntry } from '../parts.ts';

export const pagesPart: PersonalPartEntry = {
  key: 'pages',
  feature: 'personal.pages',
  forget: async () => ({ read: 0, deleted: 0 }),
};
