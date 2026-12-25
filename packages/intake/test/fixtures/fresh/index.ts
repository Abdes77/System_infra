// The fresh tables: the independent proof of the proposal by rules. They stand apart from
// `FIXTURES`: made without sight of the code, and unchanged once they have been measured.
import type { FixtureTable } from '../types.ts';
import { ENGLISH_FRESH } from './english.ts';
import { MIXED_FRESH } from './mixed.ts';
import { SWEDISH_FRESH } from './swedish.ts';

export const FRESH: FixtureTable[] = [...ENGLISH_FRESH, ...SWEDISH_FRESH, ...MIXED_FRESH];
