// The options a test leaves out. Nothing here reads a clock or a random number.
import type { UnitClass } from '../types.ts';

function neutralClass(key: string, more: Partial<UnitClass>): UnitClass {
  return {
    key,
    pack: null,
    name: { en: key },
    namePlural: { en: `${key}s` },
    measure: null,
    measureUnit: null,
    storable: true,
    retired: false,
    main: null,
    identifiers: ['serial'],
    fields: [],
    required: [],
    publicFields: [],
    ...more,
  };
}

export const DEFAULT_CLASSES: readonly UnitClass[] = [
  neutralClass('general', { measure: 'hours', measureUnit: 'h' }),
  neutralClass('unmeasured', {}),
  neutralClass('checked', { measure: 'count', required: ['model'] }),
];

export const DEFAULT_NOW = '2026-01-15T12:00:00.000Z';

/** Ids in the form of a UUID, counted: in memory only. */
export function countingIds(): () => string {
  let count = 0;
  return () => {
    count += 1;
    return `00000000-0000-4000-8000-${String(count).padStart(12, '0')}`;
  };
}
