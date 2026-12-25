import type { CodeFormat } from './types.ts';

/** What is in the list: a caller may give a new one at each drawing, in any order. */
export const contentOf = (formats: readonly CodeFormat[]) => [...new Set(formats)].sort().join(' ');
