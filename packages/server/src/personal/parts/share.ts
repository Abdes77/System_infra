// The part `share` of the personal layer: own pages shown to colleagues. It holds nothing yet, so
// there is nothing to load, sweep or forget; track TUP4 replaces this file and no other.
import type { PersonalPartEntry } from '../parts.ts';

export const sharePart: PersonalPartEntry = {
  key: 'share',
  feature: 'personal.share',
  forget: async () => ({ read: 0, deleted: 0 }),
};
