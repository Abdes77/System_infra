// The duties of an approach, once for the guard, the law table, the fixed texts and their hash.
import type { Duty } from '../types.ts';

/** The duties of every approach, calls too. */
export const ALWAYS = ['who', 'postal_address', 'where_found', 'stop_link'] as const;
/** Every duty in the order of the type `Duty`, which is the order of their lines in a letter. */
export const DUTIES = [...ALWAYS, 'is_advertising'] as const satisfies readonly Duty[];
