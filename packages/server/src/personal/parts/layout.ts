// The part `layout` of the personal layer: how a user ordered the app and what they hid. It holds nothing yet, so
// there is nothing to load, sweep or forget; track TUP1 replaces this file and no other.
import type { PersonalPartEntry } from '../parts.ts';

export const layoutPart: PersonalPartEntry = {
  key: 'layout',
  feature: 'personal.layout',
  forget: async () => ({ read: 0, deleted: 0 }),
};
