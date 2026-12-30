// The files of the packs as they were imported, in the order of their list, frozen. Nothing has
// checked them, so they are `unknown`: a checked and typed pack comes from `shippedPacks()`.
import { FILES } from '../packs/index.ts';

/** Freezes to the bottom; an object that is frozen already may hold one that is not. */
function frozen(value: unknown): unknown {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) frozen(member);
    Object.freeze(value);
  }
  return value;
}

export const PACKS: readonly unknown[] = Object.freeze(FILES.map(frozen));
