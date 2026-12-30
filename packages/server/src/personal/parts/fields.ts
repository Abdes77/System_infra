// The part `fields` of the personal layer: a user's own fields and their values. It holds nothing yet, so
// there is nothing to load, sweep or forget; track TUP2 replaces this file and no other.
import type { PersonalPartEntry } from '../parts.ts';

export const fieldsPart: PersonalPartEntry = {
  key: 'fields',
  feature: 'personal.fields',
  forget: async () => ({ read: 0, deleted: 0 }),
};
